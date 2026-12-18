const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const vm=require('node:vm');
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'});
const now=new Date().toISOString(),central='sk-web-central.json',desmin='sk-web-desmin.json',production='sk-web-production.json';
function fixture(){
 const person={id:'p1',documento:'100',nombre:'Ana Prueba',empresa:'SK',area:'Producción',cargo:'Bodeguero',active:true};
 const files=new Map([[central,{
  personal:[person,{...person,id:'p2',nombre:'Luis Ejemplo',documento:'200',empresa:'DESMIN',cargo:'Supervisor'}],
  inventoryCriteria:[{id:'item',name:'Perno',allowLoan:true,unit:'Unidad'},{id:'fixed',name:'Pulidora',isFixedAsset:true,allowLoan:true},
   {id:'gloves',name:'Guantes',isEpp:'Sí'},{id:'yt',name:'Repuesto YT',spareEquipment:'YT 29',isYtSpare:true},{id:'col',name:'Repuesto Columna',spareEquipment:'Columna 29',isYtSpare:'true'}],
  assets:[{id:'af',clase:'Pulidora',serial:'P0001',numeroClase:'17',estado:'Operativo/a',ubicacion:'Bodega de Superficie',mina:'Sandra K',productionMovementRevision:91}],
  inventoryStock:['item','gloves','yt','col'].map(itemId=>({id:'stock-'+itemId,itemId,quantity:10})),
  blendingDeliveries:[],blendingIncomes:[],updatedAt:now
 }]]);
 const keys=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:'2020-01-01'})]]);
 const props={getProperty:k=>keys.get(k),setProperty:(k,v)=>keys.set(k,v),deleteProperty:k=>keys.delete(k),getProperties:()=>Object.fromEntries(keys)};
 let held=false,fail='';
 const lock={waitLock(){assert.equal(held,false);held=true},releaseLock(){held=false},hasLock:()=>held};
 function write(id,body){
  if(fail===id){fail='';throw Error('Simulated Drive failure')}
  files.set(id,JSON.parse(body));
 }
 const file=id=>({getId:()=>id,getName:()=>id,getBlob:()=>({getDataAsString:()=>JSON.stringify(files.get(id))}),setContent:body=>write(id,body)});
 const c=vm.createContext({console,PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>lock},
  Utilities:{getUuid:randomUUID,formatDate:d=>day.format(d),base64EncodeWebSafe:s=>Buffer.from(s).toString('base64url'),
   base64DecodeWebSafe:s=>Buffer.from(s,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})},
  DriveApp:{getFileById:file,createFile:(id,body)=>{write(id,body);return file(id)},getFilesByName:id=>{
   let exists=files.has(id);return {hasNext:()=>exists,next:()=>{exists=false;return file(id)}};
  }},MimeType:{PLAIN_TEXT:'text/plain'},CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})}});
 vm.runInContext(readFileSync('backend/apps-script/Code.gs','utf8'),c);
 const digest=s=>createHash('sha256').update(s).digest('hex');
 Object.assign(c,{findFile_:()=>central,completePendingAssetMarks_:()=>false,json_:structuredClone,invitationKey_:s=>'SK_INVITE_'+digest(s),
  hashPin_:(d,p)=>digest(d+'|'+p),sign_:digest,verifyToken_:()=>({document:'100',role:'plaza_operator'})});
 function call(action,body={}){return c.doPost({postData:{contents:JSON.stringify({action,...body})}})}
 const credentials={document:'100',password:'local-test'};
 const invite=c.accessInvitationCreate_({scope:'desmin',personId:'p1',desminRole:'warehouse'});
 const claim=()=>c.accessInvitationAccept_({...credentials,invitation:invite.token,expectedScope:'desmin'});
 claim();
 c.saveProductionAccess_(person,digest('100|local-test'),'warehouse');
 const token=call('desminLogin',credentials).token,prodToken=call('productionLogin',credentials).token;
 const sync=(shiftMovements=[],extra={})=>call('desminWarehouseSync',{token,shiftMovements,...extra});
 const plaza=(...rows)=>call('plazaSync',{syncProtocol:'plaza-receipts-v1',data:{blendingDeliveries:rows}});
 return {c,call,claim,credentials,files,keys,plaza,sync,token,prodToken,fail:id=>{fail=id}};
}
const transfer=(changes={})=>({id:randomUUID(),exitKind:'warehouse',destinationWarehouseId:'desmin',deliveryType:'TRASLADO A BODEGAS',
 itemId:'item',recipientId:'p2',recipientName:'Luis Ejemplo',recipientCompany:'DESMIN',quantity:4,syncState:'pending',
 shiftKeeperDocument:'100',operatorDocument:'100',createdAt:now,updatedAt:now,...changes});
const op=(kind,quantity=1,extra={})=>({id:randomUUID(),kind,itemId:'item',quantity,personId:'p2',recordedBy:'100',shiftKeeperId:'p1',
 fechaISO:day.format(new Date()),createdAt:now,destination:'Nivel 5',...extra});
const balance=(r,id='item')=>r.balances.find(x=>x.itemId===id).quantity;

test('Plaza descuenta una vez y DESMIN importa una vez, sin mezclar Producción ni entregas a la empresa',()=>{
 const r=fixture(),row=transfer(),prod=transfer({destinationWarehouseId:'production',quantity:2});
 const normal=transfer({destinationWarehouseId:'',exitKind:'delivery',deliveryType:'',quantity:1});
 const first=r.plaza(row,normal,prod);
 assert.equal(first.capabilities.desminWarehouseV1,true);
 assert.deepEqual(first.acknowledgements.blendingDeliveries.map(x=>x.status),['accepted','accepted','accepted']);
 assert.equal(first.data.inventoryStock[0].quantity,3);
 assert.equal(r.plaza(row).acknowledgements.blendingDeliveries[0].status,'already-applied');
 const result=r.sync();
 assert.equal(result.protocol,'desmin-warehouse-v1');assert.equal(balance(result),4);assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].sourceDeliveryId,row.id);assert.equal(result.rows[0].shiftKeeperName,'Ana Prueba');
 assert.equal(r.sync([],{cursor:result.cursor}).rows.length,0);
 assert.equal(r.files.get(desmin).warehouseMovements.length,1);
 assert.equal(balance(r.call('productionWarehouseSync',{token:r.prodToken})),2);
 assert.equal(r.files.get(production).warehouseMovements.length,1);
 assert.equal(r.files.get(central).inventoryStock[0].quantity,3);
 assert.throws(()=>r.c.adminReverseMovement_({type:'delivery',id:row.id,movementId:row.id,reversalRequestedBy:'Prueba'}),/DESMIN/);
});
test('DESMIN rechaza EPP y repuestos en Plaza, catálogo y solicitudes directas',()=>{
 const r=fixture();
 assert.deepEqual(r.sync().catalog.criteria.map(x=>x.id),['item','fixed']);
 for(const itemId of ['gloves','yt','col']){
  const row=transfer({itemId});
  assert.equal(r.plaza(row).acknowledgements.blendingDeliveries[0].status,'rejected');
  assert.equal(r.sync([op('income',1,{itemId})]).receipts[0].status,'rejected');
 }
 assert.ok(r.files.get(central).inventoryStock.every(x=>x.quantity===10));
 assert.equal(r.sync().rows.length,0);
});
test('Las sesiones y credenciales de DESMIN son independientes, incluso al revocar y cambiar roles',()=>{
 const r=fixture();
 assert.throws(r.claim,/válido/);
 assert.throws(()=>r.c.accessInvitationCreate_({scope:'desmin',personId:'p1',desminRole:'mechanic'}),/DESMIN/);
 assert.equal(r.sync([],{token:r.prodToken}).ok,false);
 for(const action of ['productionWarehouseSync','productionSync'])assert.equal(r.call(action,{token:r.token}).ok,false);
 assert.equal(r.call('desminUsers',{token:r.token}).ok,false);
 const change=r.c.changeAppActiveRole_({scope:'desmin',personId:'p1',role:'assistant',previousRole:'warehouse'});
 assert.equal(change.role,'assistant');assert.equal(r.sync().ok,false);
 assert.equal(r.call('desminLogin',r.credentials).user.role,'assistant');
 r.c.productionAccessAdmin_({action:'desminDisable',document:'100'},'desmin');
 assert.equal(r.call('desminLogin',r.credentials).ok,false);
 assert.equal(r.call('productionWarehouseSync',{token:r.prodToken}).ok,true);
});
test('Préstamos, reintegro parcial, entrega y regreso a Plaza se validan contra DESMIN',()=>{
 const r=fixture();r.plaza(transfer());const loan=op('loan',3);
 assert.equal(balance(r.sync([loan])),1);
 assert.equal(balance(r.sync([op('return',2,{loanId:loan.id})])),3);
 assert.equal(r.sync([op('return',2,{loanId:loan.id})]).receipts[0].status,'rejected');
 assert.equal(balance(r.sync([op('delivery')])),2);
 const back=op('transfer_out',2);r.fail(central);
 assert.equal(r.sync([back]).ok,false);assert.equal(r.keys.get('SK_DESMIN_BRIDGE'),'pending');
 const retry=r.sync([back]);assert.equal(retry.receipts[0].status,'already-applied');assert.equal(balance(retry),0);
 const cloud=r.files.get(central);assert.equal(cloud.inventoryStock[0].quantity,8);
 assert.equal(cloud.blendingIncomes.length,1);assert.equal(cloud.blendingIncomes[0].sourceWarehouseId,'desmin');
 assert.equal(r.sync([op('delivery')]).receipts[0].status,'rejected');
 assert.equal(r.files.has(production),false);
});
test('Un activo fijo cambia de ubicación con la misma ficha y una revisión distinta a la de Producción',()=>{
 const r=fixture(),fixed={itemId:'fixed',assetId:'af',quantity:1};
 assert.equal(r.plaza(transfer(fixed)).acknowledgements.blendingDeliveries[0].status,'accepted');
 assert.equal(balance(r.sync(),'fixed'),1);
 assert.equal(balance(r.call('productionWarehouseSync',{token:r.prodToken}),'fixed'),0);
 const back=op('transfer_out',1,fixed);
 assert.equal(balance(r.sync([back]),'fixed'),0);
 const [asset]=r.files.get(central).assets;
 assert.equal(asset.ubicacion,'Bodega de Superficie');assert.equal(asset.productionMovementRevision,91);
 assert.equal(asset.desminMovementRevision,2);assert.equal(r.files.get(central).assets.length,1);
});
test('IndexedDB de DESMIN conserva pendientes separados del mismo usuario en Producción',async()=>{
 const {IDBFactory}=require('fake-indexeddb'),indexedDB=new IDBFactory();
 function open(scope){
  const window={SKWarehouseScope:scope};
  vm.runInNewContext(readFileSync('produccion/warehouse-store.js','utf8'),{window,indexedDB});
  return window.SKProductionWarehouseStore;
 }
 const a=open('production'),b=open('desmin'),row=op('income');
 await a.queue('100',op('delivery'));await b.queue('100',row);
 assert.equal((await open('desmin').read('100')).pending[0].id,row.id);
 const reply=fixture().sync([row]);
 await assert.rejects(b.reconcile('100',{...reply,protocol:'production-warehouse-v1'},[row]));
 assert.equal((await b.read('100')).pending.length,1);
 await b.reconcile('100',reply,[row]);assert.equal((await b.read('100')).pending.length,0);
 assert.equal((await a.read('100')).pending.length,1);
});

test('El administrador principal opera DESMIN y ajusta saldos solamente desde SK Web',()=>{
 const r=fixture();
 r.keys.set('SK_ADMIN_USERS',JSON.stringify([{id:'owner',enabled:true,role:'owner',username:'owner'}]));
 r.keys.set('SK_ENTRY_PRINCIPAL',JSON.stringify({ownerId:'owner',personId:'p1',document:'100',revision:'rev',passwordHash:r.c.hashPin_('principal:admin','local-pass')}));
 const login=r.call('desminLogin',{document:'admin',password:'local-pass'});
 assert.equal(login.scope,'desmin');assert.equal(login.user.role,'admin');
 assert.equal(r.call('productionWarehouseSync',{token:login.token}).ok,false);
 r.plaza(transfer());
 const opening=op('opening',3);
 assert.equal(r.sync([opening]).receipts[0].status,'rejected');
 const first=r.sync([opening],{token:login.token});
 assert.equal(first.receipts[0].status,'rejected');assert.match(first.receipts[0].error,/SK Web/);assert.equal(balance(first),4);
 const auth={role:'owner',username:'owner'},stock=r.c.adminWarehouseQuantity_({warehouse:'desmin',mode:'get',itemId:'item'},auth).stock;
 const adjustment={warehouse:'desmin',mode:'set',itemId:'item',quantity:7,observedQuantity:stock.quantity,stockRevision:stock.updatedAt,operationId:randomUUID()};
 assert.equal(r.c.adminWarehouseQuantity_(adjustment,auth).status,'accepted');
 assert.equal(r.c.adminWarehouseQuantity_(adjustment,auth).status,'already-applied');
 assert.equal(r.sync([op('opening',9)],{token:login.token}).receipts[0].status,'rejected');
 assert.equal(balance(r.sync()),7);
});
test('La app usa una caché independiente y precarga los archivos necesarios para arrancar sin red',()=>{
 const files=vm.runInNewContext(readFileSync('desmin/sw.js','utf8')+';files',{self:{addEventListener(){}}});
 const root=new URL('https://test.example/SK-Web/desmin/');
 const paths=files.map(s=>new URL(s,root).href);
 assert.equal(paths.length,new Set(paths).size);
 for(const [,link] of readFileSync('desmin/index.html','utf8').matchAll(/(?:src|href)="([^"]+)"/g)){
  assert.ok(paths.includes(new URL(link,root).href),link);
  assert.ok(require('node:fs').existsSync('desmin/'+link.split('?')[0]),link);
 }
 const manifest=JSON.parse(readFileSync('desmin/manifest.webmanifest','utf8'));
 for(const {src,sizes} of manifest.icons){
  assert.ok(paths.includes(new URL(src,root).href),src);
  const png=readFileSync('desmin/'+src.split('?')[0]);
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),sizes);
 }
});

test('Los enlaces de Admin y la instalación abren la misma bodega para Producción y DESMIN',()=>{
 const base=new URL('https://test.example/SK-Web/index.html?source=pwa');
 const menu=readFileSync('index.html','utf8').split('<dialog id="skLinksDialog"')[1].split('</dialog>')[0];
 const rows=[...menu.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match=>match[1]);
 for(const [name,dir] of [['Producción','produccion'],['DESMIN','desmin']]){
  const matches=rows.filter(row=>row.includes('<summary>'+name+'</summary>'));
  assert.equal(matches.length,1,name);
  const url=new URL(matches[0].match(/<a\b[^>]*href="([^"]+)"/)[1],base);
  assert.equal(url.href,base.origin+'/SK-Web/'+dir+'/');
  assert.ok(matches[0].includes('aria-label="Copiar enlace de '+name+'"'));
  const html=readFileSync(dir+'/index.html','utf8');
  const source=new URL(html.match(/<link rel="manifest" href="([^"]+)"/)[1],url);
  assert.equal(source.pathname,url.pathname+'manifest.webmanifest');
  const manifest=JSON.parse(readFileSync(dir+'/manifest.webmanifest','utf8'));
  assert.equal(manifest.short_name,name);
  // El identificador se resuelve desde el origen, a diferencia de start_url y scope.
  assert.equal(new URL(manifest.id,url.origin).href,url.href);
  for(const key of ['start_url','scope'])assert.equal(new URL(manifest[key],source).href,url.href);
 }
});

function obrasFixture(){
 const r=fixture();
 const invite=r.c.accessInvitationCreate_({scope:'obras',personId:'p1',obrasRole:'warehouse'});
 assert.equal(invite.obrasRole,'warehouse');
 assert.throws(()=>r.c.accessInvitationAccept_({...r.credentials,invitation:invite.token,expectedScope:'desmin'}),/no corresponde/);
 assert.equal(r.c.accessInvitationAccept_({...r.credentials,invitation:invite.token,expectedScope:'obras'}).scope,'obras');
 const token=r.call('obrasLogin',r.credentials).token;
 assert.ok(token);
 const sync=(shiftMovements=[],extra={})=>r.call('obrasWarehouseSync',{token,protocol:'obras-warehouse-v1',shiftMovements,...extra});
 const send=(extra={})=>transfer({destinationWarehouseId:'obras',...extra});
 return {...r,obrasToken:token,syncObras:sync,send};
}
test('Sostenimiento recibe solo su traslado confirmado, una vez, con inventario aislado',()=>{
 const r=obrasFixture(),row=r.send({quantity:2});
 const first=r.plaza(transfer(),row,transfer({destinationWarehouseId:'production',quantity:1}));
 assert.equal(first.capabilities.obrasWarehouseV1,true);
 assert.deepEqual(first.acknowledgements.blendingDeliveries.map(x=>x.status),['accepted','accepted','accepted']);
 assert.equal(first.data.inventoryStock[0].quantity,3);
 assert.equal(r.plaza(row).acknowledgements.blendingDeliveries[0].status,'already-applied');
 const next=r.syncObras();
 assert.equal(next.protocol,'obras-warehouse-v1');assert.equal(balance(next),2);assert.equal(next.rows.length,1);
 assert.equal(next.rows[0].destination,'Bodega Sostenimiento');assert.equal(next.rows[0].sourceDeliveryId,row.id);
 assert.equal(r.syncObras([],{cursor:next.cursor}).rows.length,0);
 assert.equal(balance(r.sync()),4);assert.equal(balance(r.call('productionWarehouseSync',{token:r.prodToken})),1);
 assert.throws(()=>r.c.adminReverseMovement_({type:'delivery',id:row.id,movementId:row.id,reversalRequestedBy:'Prueba'}),/Sostenimiento/);
 for(const itemId of ['gloves','yt','col']){
  assert.equal(r.plaza(r.send({itemId})).acknowledgements.blendingDeliveries[0].status,'rejected');
  assert.equal(r.syncObras([op('income',1,{itemId})]).receipts[0].status,'rejected');
 }
 const back=op('transfer_out',2);r.fail(central);
 assert.equal(r.syncObras([back]).ok,false);assert.equal(r.keys.get('SK_OBRAS_BRIDGE'),'pending');
 const retry=r.syncObras([back]);
 assert.equal(retry.receipts[0].status,'already-applied');assert.equal(balance(retry),0);
 const cloud=r.files.get(central);
 assert.equal(cloud.inventoryStock[0].quantity,5);
 assert.equal(cloud.blendingIncomes.length,1);assert.equal(cloud.blendingIncomes[0].sourceWarehouseId,'obras');
});
test('Los activos de Sostenimiento conservan la ficha y las demás bodegas no pueden ingresarlos',()=>{
 const r=obrasFixture(),fixed={itemId:'fixed',assetId:'af',quantity:1};
 assert.equal(r.plaza(r.send(fixed)).acknowledgements.blendingDeliveries[0].status,'accepted');
 assert.equal(balance(r.syncObras(),'fixed'),1);assert.equal(balance(r.sync(),'fixed'),0);
 assert.match(r.sync([op('income',1,fixed)]).receipts[0].error,/otra bodega/);
 const cloud=r.files.get(central);
 assert.equal(cloud.assets[0].ubicacion,'Bodega Sostenimiento');
 assert.throws(()=>r.c.receivePlazaAsset_({},cloud.assets[0],cloud),/ENVIAR A PLAZA/);
 assert.equal(balance(r.syncObras([op('transfer_out',1,fixed)]),'fixed'),0);
 const [asset]=r.files.get(central).assets;
 assert.equal(asset.ubicacion,'Bodega de Superficie');assert.equal(asset.obrasMovementRevision,2);
 assert.equal(asset.productionMovementRevision,91);assert.equal(r.files.get(central).assets.length,1);
});
test('Sostenimiento usa accesos aislados y conserva sus pendientes con un protocolo propio',async()=>{
 const r=obrasFixture();
 assert.equal(r.syncObras([],{token:r.token}).ok,false);
 assert.equal(r.syncObras([],{token:r.prodToken}).ok,false);
 assert.equal(r.syncObras([],{protocol:'desmin-warehouse-v1'}).ok,false);
 assert.equal(r.call('desminWarehouseSync',{token:r.obrasToken}).ok,false);
 assert.equal(r.call('obrasUsers',{token:r.obrasToken}).ok,false);
 assert.deepEqual(r.c.appRolesForPerson_({personId:'p1'}).roles.obras,['warehouse']);
 r.c.productionAccessAdmin_({action:'obrasDisable',document:'100'},'obras');
 assert.equal(r.call('obrasLogin',r.credentials).ok,false);
 assert.equal(r.sync().ok,true);
 const {IDBFactory}=require('fake-indexeddb'),indexedDB=new IDBFactory();
 const open=scope=>{
  const window={SKWarehouseScope:scope};
  vm.runInNewContext(readFileSync('produccion/warehouse-store.js','utf8'),{window,indexedDB});
  return window.SKProductionWarehouseStore;
 };
 const pending=op('income'),a=open('desmin'),b=open('obras');
 await a.queue('100',op('delivery'));await b.queue('100',pending);
 await assert.rejects(b.reconcile('100',r.sync(),[pending]),/incompleta/);
 assert.equal((await open('obras').read('100')).pending[0].id,pending.id);
 assert.equal((await a.read('100')).pending.length,1);
});
for(const [id,dir,name] of [['obras','obras-civiles/','Sostenimiento'],['selectivos','selectivos/','Selectivos']])
test(name+' tiene su propia identidad instalable y todos los recursos para abrir offline',()=>{
 const root=new URL('https://example.test/SK-Web/'+dir);
 const js=readFileSync(dir+'sw.js','utf8');
 const {files,CACHE}=vm.runInNewContext(js+';({files,CACHE})',{self:{addEventListener(){}}});
 assert.ok(CACHE.startsWith('sk-'+id+'-shell-'));
 assert.doesNotMatch(js,/sk-desmin-shell/);
 const paths=new Set(files.map(s=>new URL(s,root).href));
 const html=readFileSync(dir+'index.html','utf8');
 assert.ok(html.includes('data-warehouse="'+id+'"'));
 for(const [,link] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
  assert.ok(paths.has(new URL(link,root).href),link);
  assert.ok(require('node:fs').existsSync(dir+link.split('?')[0]),link);
 }
 const manifest=JSON.parse(readFileSync(dir+'manifest.webmanifest','utf8'));
 assert.equal(manifest.id,'/SK-Web/'+dir);
 assert.equal(new URL(manifest.start_url,root).href,root.href);
 for(const {src,sizes} of manifest.icons){
  assert.ok(paths.has(new URL(src,root).href),src);
  const png=readFileSync(dir+src.split('?')[0]);
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),sizes);
 }
 const publicDir=id==='obras'?'sostenimiento/':dir;
 assert.ok(readFileSync('index.html','utf8').includes('href="'+publicDir+'"'));
 assert.equal(manifest.short_name,name);
 if(publicDir!==dir){
  const page=readFileSync(publicDir+'index.html','utf8');
  const source=page.match(/<script>([\s\S]+?)<\/script>/)[1];
  const url=new URL(publicDir+'?app=obras#inicio',new URL('../',root));
  let opened;
  vm.runInNewContext(source,{URL,location:{href:url.href,search:url.search,hash:url.hash,replace:value=>{opened=value;}}});
  assert.equal(opened,new URL('?app=obras#inicio',root).href);
 }
 assert.ok(readFileSync('plaza/index.html','utf8').includes('data-exit-view="'+id+'Transfer"'));
});

function selectivosFixture(){
 const r=obrasFixture();
 const invite=r.c.accessInvitationCreate_({scope:'selectivos',personId:'p1',selectivosRole:'warehouse'});
 assert.equal(invite.selectivosRole,'warehouse');
 assert.throws(()=>r.c.accessInvitationAccept_({...r.credentials,invitation:invite.token,expectedScope:'obras'}),/no corresponde/);
 r.c.accessInvitationAccept_({...r.credentials,invitation:invite.token,expectedScope:'selectivos'});
 const token=r.call('selectivosLogin',r.credentials).token;
 assert.ok(token);
 const syncSelectivos=(shiftMovements=[],extra={})=>r.call('selectivosWarehouseSync',{token,protocol:'selectivos-warehouse-v1',shiftMovements,...extra});
 return {...r,selectivosToken:token,syncSelectivos,toSelectivos:extra=>transfer({destinationWarehouseId:'selectivos',...extra})};
}
test('Selectivos recibe de Plaza y devuelve la misma ficha, sin duplicados incluso ante fallas de Drive',()=>{
 const r=selectivosFixture(),fixed={itemId:'fixed',assetId:'af',quantity:1};
 const send=r.toSelectivos(fixed),other=r.toSelectivos({quantity:2});
 const first=r.plaza(send,other);
 assert.equal(first.capabilities.selectivosWarehouseV1,true);
 assert.deepEqual(first.acknowledgements.blendingDeliveries.map(x=>x.status),['accepted','accepted']);
 assert.equal(r.plaza(send).acknowledgements.blendingDeliveries[0].status,'already-applied');
 assert.equal(r.files.get(central).inventoryStock[0].quantity,8);
 const data=r.syncSelectivos();
 assert.equal(data.protocol,'selectivos-warehouse-v1');
 assert.equal(balance(data,'fixed'),1);
 assert.equal(balance(data),2);
 assert.equal(data.rows.length,2);
 assert.equal(r.syncSelectivos([],{cursor:data.cursor}).rows.length,0);
 assert.equal(r.files.get(central).assets[0].ubicacion,'Bodega Selectivos');
 for(const read of [r.sync,r.syncObras,m=>r.call('productionWarehouseSync',{token:r.prodToken,shiftMovements:m})]){
  assert.equal(balance(read([]),'fixed'),0);
  assert.match(read([op('income',1,fixed)]).receipts[0].error,/otra bodega/);
 }
 assert.throws(()=>r.c.adminReverseMovement_({type:'delivery',movementId:send.id,reversalRequestedBy:'Prueba'}),/Selectivos/);
 const back=op('transfer_out',1,fixed);r.fail(central);
 assert.equal(r.syncSelectivos([back]).ok,false);
 assert.equal(r.keys.get('SK_SELECTIVOS_BRIDGE'),'pending');
 assert.equal(r.syncSelectivos([back]).receipts[0].status,'already-applied');
 const book=r.files.get(central);
 assert.equal(book.assets.length,1);assert.equal(book.assets[0].id,'af');
 assert.equal(book.assets[0].ubicacion,'Bodega de Superficie');
 assert.equal(book.assets[0].selectivosMovementRevision,3);
 assert.equal(book.blendingIncomes.length,1);
 assert.equal(book.blendingIncomes[0].sourceWarehouseId,'selectivos');
 assert.equal(balance(r.syncSelectivos(),'fixed'),0);
 assert.equal(r.plaza(r.send(fixed)).acknowledgements.blendingDeliveries[0].status,'accepted');
 assert.equal(balance(r.syncObras(),'fixed'),1);
 assert.equal(balance(r.syncSelectivos(),'fixed'),0);
});
test('Selectivos separa las cuentas, roles, sesiones y pendientes de las otras bodegas',async()=>{
 const r=selectivosFixture();
 assert.deepEqual(r.c.appRolesForPerson_({personId:'p1'}).roles.selectivos,['warehouse']);
 assert.equal(r.syncSelectivos([],{token:r.obrasToken}).ok,false);
 assert.equal(r.syncSelectivos([],{protocol:'obras-warehouse-v1'}).ok,false);
 assert.equal(r.syncObras([],{token:r.selectivosToken}).ok,false);
 assert.equal(r.call('selectivosUsers',{token:r.selectivosToken}).ok,false);
 assert.equal(r.c.productionAccessAdmin_({action:'selectivosUsers'},'selectivos').users.length,1);
 const admin={role:'admin',username:'web'};
 const role=r.c.changeAppActiveRole_({scope:'selectivos',personId:'p1',role:'assistant',previousRole:'warehouse'},admin);
 assert.equal(role.role,'assistant');
 assert.equal(r.syncSelectivos().ok,false);
 assert.equal(r.call('selectivosLogin',r.credentials).user.role,'assistant');
 r.c.productionAccessAdmin_({action:'selectivosDisable',document:'100'},'selectivos');
 assert.equal(r.call('selectivosLogin',r.credentials).ok,false);
 assert.equal(r.syncObras().ok,true);assert.equal(r.sync().ok,true);
 const {IDBFactory}=require('fake-indexeddb'),indexedDB=new IDBFactory();
 const open=scope=>{
  const window={SKWarehouseScope:scope};
  vm.runInNewContext(readFileSync('produccion/warehouse-store.js','utf8'),{window,indexedDB});
  return window.SKProductionWarehouseStore;
 };
 const store=open('selectivos'),pending=op('income');
 await store.queue('100',pending);
 assert.equal((await open('obras').read('100')).pending.length,0);
 await assert.rejects(store.reconcile('100',r.syncObras(),[pending]),/incompleta/);
 assert.equal((await open('selectivos').read('100')).pending[0].id,pending.id);
});
test('Admin ajusta el mismo elemento en las cinco bodegas con revisión independiente y reintentos seguros',()=>{
 const r=selectivosFixture(),admin={role:'admin',username:'ana',name:'Ana Prueba'};
 const quantity=(q,auth=admin)=>r.c.adminWarehouseQuantity_(q,auth);
 const read=warehouse=>quantity({warehouse,mode:'get',itemId:'item'}).stock;
 r.plaza(r.toSelectivos({quantity:2}),r.send({quantity:1}),transfer({quantity:2}));
 const warehouses=['plaza','production','desmin','obras','selectivos'];
 assert.deepEqual(warehouses.map(k=>read(k).quantity),[5,0,2,1,2]);
 for(const [i,warehouse] of warehouses.entries()){
  const stock=read(warehouse),initial=warehouses.map(k=>read(k).quantity);
  const req={warehouse,itemId:'item',mode:'set',quantity:21+i,operationId:randomUUID(),observedQuantity:stock.quantity,stockRevision:stock.updatedAt};
  const set=quantity(req);
  assert.equal(set.status,'accepted');assert.equal(set.stock.quantity,req.quantity);
  assert.equal(quantity(req).status,'already-applied');
  assert.throws(()=>quantity({...req,operationId:randomUUID()}),/cantidad cambió/);
  assert.throws(()=>quantity({...req,quantity:200}),/identificador/);
  initial[i]=req.quantity;
  assert.deepEqual(warehouses.map(k=>read(k).quantity),initial);
  assert.throws(()=>quantity({...req,itemId:'fixed'}),/no permite/);
  if(i<2)continue;
  const list=quantity({warehouse,mode:'list'});
  assert.equal(list.protocol,warehouse+'-balances-v1');
  assert.equal(list.rows.length,1);assert.equal(list.rows[0].quantity,req.quantity);
  assert.equal(list.rows[0].updatedAt,set.stock.updatedAt);
  assert.deepEqual(quantity({warehouse,mode:'list'},{role:'assistant'}).rows,list.rows);
  assert.throws(()=>quantity(req,{role:'assistant'}),/rol/);
  for(const itemId of ['gloves','yt','col'])assert.throws(()=>quantity({...req,itemId}),/no permite/);
  assert.throws(()=>quantity({...req,operationId:randomUUID(),quantity:2.5}),/entera/);
  const rows=r.files.get('sk-web-'+warehouse+'.json').warehouseMovements.filter(x=>x.kind==='quantity_adjustment');
  assert.equal(rows.length,1);assert.equal(rows[0].recordedBy,'ana');
  assert.equal(rows[0].balanceBefore,stock.quantity);assert.equal(rows[0].balanceAfter,req.quantity);
 }
 assert.equal(balance(r.syncSelectivos()),25);assert.equal(balance(r.syncObras()),24);assert.equal(balance(r.sync()),23);
 assert.throws(()=>quantity({warehouse:'otro',mode:'list'}),/no válida/);
});
test('El primer ajuste de Selectivos verifica los traslados de Plaza antes de aceptar la cantidad',()=>{
 const r=selectivosFixture(),admin={role:'owner',username:'ana'};
 const call=q=>r.c.adminWarehouseQuantity_({warehouse:'selectivos',...q},admin);
 assert.equal(call({mode:'list'}).count,0);
 const initial={mode:'set',quantity:9,itemId:'item',operationId:randomUUID(),observedQuantity:0,stockRevision:'0|0'};
 r.plaza(r.toSelectivos({quantity:2}));
 assert.throws(()=>call(initial),/cantidad cambió/);
 assert.equal(call({mode:'list'}).rows[0].quantity,2);
 assert.equal(balance(r.syncSelectivos()),2);
 for(const itemId of ['gloves','yt','col']){
  assert.equal(r.plaza(r.toSelectivos({itemId})).acknowledgements.blendingDeliveries[0].status,'rejected');
  assert.equal(r.syncSelectivos([op('income',1,{itemId})]).receipts[0].status,'rejected');
 }
});

test('La apertura indicada desde SK Web no se vuelve a sumar al usar la cuenta principal en Selectivos',()=>{
 const r=selectivosFixture();
 r.keys.set('SK_ADMIN_USERS',JSON.stringify([{id:'owner',enabled:true,role:'owner',username:'owner'}]));
 r.keys.set('SK_ENTRY_PRINCIPAL',JSON.stringify({ownerId:'owner',personId:'p1',document:'100',revision:'rev',passwordHash:r.c.hashPin_('principal:admin','local-pass')}));
 const login=r.call('selectivosLogin',{document:'admin',password:'local-pass'});
 assert.equal(login.scope,'selectivos');assert.equal(login.user.role,'admin');
 const admin=r.call('adminLogin',{username:'admin',password:'local-pass'});
 const adjust=r.call('adminWarehouseQuantityV1',{token:admin.token,warehouse:'selectivos',mode:'set',quantity:9,itemId:'item',operationId:'opening-'+randomUUID(),observedQuantity:0,stockRevision:'0|0'});
 assert.equal(adjust.status,'accepted',adjust.error);
 assert.equal(r.call('selectivosUsers',{token:admin.token}).users.length,1);
 const retry=r.syncSelectivos([op('opening',9)],{token:login.token});
 assert.equal(retry.receipts[0].status,'rejected');assert.match(retry.receipts[0].error,/SK Web/);
 assert.equal(balance(retry),9);
});
