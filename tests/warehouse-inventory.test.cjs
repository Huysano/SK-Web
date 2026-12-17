const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {randomUUID,createHash}=require('node:crypto');
const source=readFileSync('backend/apps-script/Code.gs','utf8');
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
const now=new Date().toISOString();
const auth={role:'admin',username:'administrador',name:'Administrador'};
const fileNames={plaza:'sk-web-central.json',production:'sk-web-production.json',desmin:'sk-web-desmin.json',obras:'sk-web-obras.json',selectivos:'sk-web-selectivos.json'};
function service(){
 const central={updatedAt:now,personal:[{id:'person',documento:'123',nombre:'Operador',active:true}],assets:[{id:'machine',clase:'YT'}],
  inventoryCriteria:[{id:'common',name:'Pernos',unit:'Unidad'},
   {id:'decimal',name:'Manguera',unit:'Metro',fractionable:true},
   {id:'fixed',name:'Taladro',isFixedAsset:true},{id:'epp',name:'Guantes',isEpp:true},
   {id:'spare',name:'Repuesto YT29',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'10',spareItemName:'Pieza',productionPartId:'part'},
   {id:'alias',name:'Copia de pieza',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'10',spareItemName:'Pieza',productionPartId:'part'}],
  parts:[{id:'part',clase:'YT',detalle:'29',numero:'10',nombre:'Pieza'}],
  inventoryStock:[{id:'stock-common',itemId:'common',quantity:10,updatedAt:now},
   {id:'stock-decimal',itemId:'decimal',quantity:0.1+0.2,updatedAt:now}],blendingDeliveries:[],blendingIncomes:[]};
 const books=new Map([[fileNames.plaza,central],...Object.entries(fileNames).filter(([k])=>k!=='plaza').map(([,file])=>[file,{consumptions:[],incomes:[],warehouseMovements:[]}])]);
 const props=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:'2020-01-01T00:00:00Z'})]]);
 let held=false,failure='',afterWrite=false,writes=0;
 const lock={hasLock:()=>held,waitLock(){assert.equal(held,false);held=true},releaseLock(){assert.equal(held,true);held=false}};
 const write=(id,body)=>{
  assert.equal(held,true);
  if(failure===id&&!afterWrite){failure='';throw Error('Drive unavailable')}
  books.set(id,JSON.parse(body));writes++;
  if(failure===id){failure='';throw Error('Response lost after commit')}
 };
 const file=id=>({getId:()=>id,getBlob:()=>({getDataAsString:()=>JSON.stringify(books.get(id))}),setContent:body=>write(id,body)});
 const c=vm.createContext({Date,console,LockService:{getScriptLock:()=>lock},MimeType:{PLAIN_TEXT:'text/plain'},
  DriveApp:{getFileById:file,createFile:(id,body)=>{write(id,body);return file(id)},getFilesByName:id=>{let available=books.has(id);return {hasNext:()=>available,next:()=>{available=false;return file(id)}}}},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key),getProperties:()=>Object.fromEntries(props),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  Utilities:{formatDate:()=>day,getUuid:randomUUID,computeDigest:(_,value)=>Array.from(createHash('sha256').update(value).digest()),DigestAlgorithm:{SHA_256:'SHA-256'},Charset:{UTF_8:'utf8'}},
  CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})}});
 vm.runInContext(source,c);
 Object.assign(c,{json_:value=>value,findFile_:()=>fileNames.plaza,completePendingAssetMarks_:()=>false,
  verifyProductionToken_:token=>({personId:'person',document:'123',role:token||'admin'}),adminUsers_:()=>[auth],
  verifyAdminToken_:token=>{if(token==='production')throw Error('Sesión no válida');return token==='assistant'?{role:'assistant',username:'auxiliar'}:auth;}});
 const inventory=(q,actor=auth)=>c.adminWarehouseInventory_(q,actor);
 const snapshot=warehouse=>inventory({mode:'get',warehouse});
 const request=(snap,values)=>({mode:'save',warehouse:snap.warehouse,operationId:randomUUID(),sampledAt:snap.sampledAt,
  rows:Object.entries(values).map(([itemId,quantity])=>{const row=snap.rows.find(x=>x.itemId===itemId);assert.ok(row,itemId);return {itemId,quantity,observedQuantity:row.quantity,stockRevision:row.stockRevision}})});
 const quantity=(warehouse,itemId='common')=>c.adminWarehouseQuantity_({mode:'get',warehouse,itemId},auth).stock;
 return {c,books,inventory,snapshot,request,quantity,get writes(){return writes},fail:(warehouse,after=false)=>{failure=fileNames[warehouse];afterWrite=after}};
}

test('solo los administradores de SK Web consultan y guardan inventarios o ajustes',()=>{
 const r=service();
 for(const warehouse of Object.keys(fileNames)){
  for(const role of ['assistant','plaza_admin','plaza_operator','warehouse']){
   for(const mode of ['get','history','save'])assert.throws(()=>r.inventory({warehouse,mode},{role}),/Administrador/);
   assert.throws(()=>r.c.adminWarehouseQuantity_({warehouse,mode:'get',itemId:'common'},{role}),/rol/);
  }
 }
 const response=r.c.doPost({postData:{contents:JSON.stringify({action:'adminWarehouseInventoryV1',mode:'get',warehouse:'plaza',token:'production',role:'owner'})}});
 assert.equal(response.ok,false);assert.match(response.error,/Sesión/);assert.equal(r.writes,0);
});

test('el inventario central conserva cada bodega y deduplica aliases del mismo repuesto',()=>{
 const r=service();
 for(const warehouse of Object.keys(fileNames)){
  const snap=r.snapshot(warehouse),ids=Array.from(snap.rows,row=>row.itemId);
  assert.equal(snap.protocol,'warehouse-inventory-v1');assert.equal(ids.includes('fixed'),false);
  assert.equal(ids.includes('epp'),warehouse==='plaza');
  assert.equal(ids.includes('spare'),['plaza','production'].includes(warehouse));
  if(warehouse==='production')assert.equal(ids.includes('alias'),false);
  const result=r.inventory(r.request(snap,{common:5,decimal:1.25}));
  assert.equal(result.inventory.rows.length,2);assert.equal(result.inventory.recordedBy,'administrador');
  assert.equal(result.inventory.totalDifferences,2);assert.equal(r.quantity(warehouse).quantity,5);
  assert.equal(r.quantity(warehouse,'decimal').quantity,1.25);
  const history=r.inventory({mode:'history',warehouse,id:result.operationId});
  assert.equal(history.inventory.rows[0].physical,5);assert.equal(history.history.length,1);
 }
 assert.equal(r.books.get(fileNames.plaza).warehouseInventories.length,1);
});

test('un lote se rechaza completo cuando cambia una sola fila; cero se guarda como conteo',()=>{
 const r=service(),snap=r.snapshot('plaza'),q=r.request(snap,{common:0,decimal:2});
 r.books.get(fileNames.plaza).inventoryStock[1].updatedAt='another-revision';
 assert.throws(()=>r.inventory(q),/cantidad cambió/);
 assert.equal(r.quantity('plaza').quantity,10);assert.equal(r.writes,0);
 const saved=r.inventory(r.request(r.snapshot('plaza'),{common:0,decimal:2}));
 assert.equal(saved.inventory.rows[0].physical,0);assert.equal(saved.inventory.rows[0].difference,-10);
 assert.equal(r.writes,1);assert.equal(r.books.get(fileNames.plaza).warehouseQuantityHistory.length,2);
});

test('las cantidades decimales toleran redondeo binario sin aceptar diferencias materiales',()=>{
 const r=service(),snap=r.snapshot('plaza'),q=r.request(snap,{decimal:0.6});
 q.rows[0].observedQuantity=0.3;
 assert.equal(r.inventory(q).status,'accepted');
 const wrong=r.request(r.snapshot('plaza'),{decimal:0.7});wrong.rows[0].observedQuantity+=0.001;
 assert.throws(()=>r.inventory(wrong),/cantidad cambió/);
 for(const value of [NaN,Infinity,-1,'2']){
  const invalid=r.request(r.snapshot('plaza'),{decimal:value});assert.throws(()=>r.inventory(invalid),/no es válido/);
 }
 assert.throws(()=>r.inventory(r.request(r.snapshot('production'),{spare:1.5})),/entera/);
});

test('respuestas perdidas y movimientos posteriores no duplican ni sobreescriben inventarios',()=>{
 const r=service(),q=r.request(r.snapshot('desmin'),{common:7});
 r.fail('desmin',true);assert.throws(()=>r.inventory(q),/lost/);
 assert.equal(r.quantity('desmin').quantity,7);
 const book=r.books.get(fileNames.desmin);book.warehouseMovements.push({id:'later',itemId:'common',revision:2,delta:-2});book.warehouseRevision=2;
 const retry=r.inventory(q);
 assert.equal(retry.status,'already-applied');assert.equal(retry.inventory.rows[0].physical,7);
 assert.equal(r.quantity('desmin').quantity,5);assert.equal(book.warehouseInventories.length,1);
 assert.throws(()=>r.inventory({...q,rows:[{...q.rows[0],quantity:9}]}),/identificador/);
});

test('fallar antes de escribir mantiene todas las filas intactas y permite reintentar',()=>{
 const r=service(),q=r.request(r.snapshot('production'),{common:4,spare:8});
 r.fail('production');assert.throws(()=>r.inventory(q),/Drive/);
 assert.equal(r.quantity('production').quantity,0);assert.equal(r.quantity('production','spare').quantity,0);
 assert.equal(r.inventory(q).status,'accepted');assert.equal(r.quantity('production','spare').quantity,8);
 assert.equal(r.books.get(fileNames.production).incomes.length,1);
 assert.equal(r.inventory(q).status,'already-applied');assert.equal(r.books.get(fileNames.production).incomes.length,1);
});

test('los alias de un repuesto no permiten contar dos veces el mismo saldo',()=>{
 const r=service(),snap=r.snapshot('production'),q=r.request(snap,{spare:6});
 q.rows.push({...q.rows[0],itemId:'alias'});
 assert.throws(()=>r.inventory(q),/repetidos/);assert.equal(r.writes,0);
});

test('un saldo corrupto se informa y no desaparece del inventario',()=>{
 const r=service();r.books.get(fileNames.plaza).inventoryStock[0].quantity='mal';
 assert.throws(()=>r.snapshot('plaza'),/Pernos.*saldo.*válido/);
 r.books.get(fileNames.desmin).warehouseMovements.push({id:'bad',itemId:'common',delta:'mal',revision:1});
 assert.throws(()=>r.snapshot('desmin'),/Pernos.*saldo.*válido/);
});

test('el adaptador anterior de Plaza comparte recibo y reconoce reintentos después de una entrega',()=>{
 const r=service(),before=r.quantity('plaza'),q={itemId:'common',quantity:8,stockRevision:before.updatedAt,recordedAt:now};
 const first=r.c.adminSetInventoryQuantity_(q,auth);assert.equal(first.status,'accepted');
 const stock=r.books.get(fileNames.plaza).inventoryStock[0];stock.quantity=6;stock.updatedAt='later';
 const retry=r.c.adminSetInventoryQuantity_(q,auth);
 assert.equal(retry.status,'already-applied');assert.equal(retry.stock.quantity,6);assert.equal(retry.adjustment.balanceAfter,8);
 assert.equal(r.books.get(fileNames.plaza).warehouseQuantityHistory.length,1);
 assert.throws(()=>r.c.adminSetInventoryQuantity_(q,{role:'assistant',username:'auxiliar'}),/rol/);
});

test('aperturas antiguas confirmadas reciben su recibo; las nuevas se rechazan sin bloquear ingresos',()=>{
 const r=service(),old={id:randomUUID(),kind:'opening',itemId:'common',quantity:3,fechaISO:day,personId:'person'};
 const book=r.books.get(fileNames.production);
 book.warehouseMovements.push({...old,revision:1,delta:3,requestSignature:JSON.stringify(old)});book.warehouseRevision=1;
 const incoming={id:randomUUID(),kind:'income',itemId:'common',quantity:2,fechaISO:day,personId:'person'};
 const reply=r.c.productionWarehouseSync_({token:'admin',pending:[old,{...old,id:randomUUID()},incoming]});
 assert.deepEqual(Array.from(reply.receipts,row=>row.status),['already-applied','rejected','accepted']);
 assert.equal(reply.balances.find(row=>row.itemId==='common').quantity,5);
});

test('Mecánica confirma pendientes aplicados y rechaza nuevos ajustes junto a consumos válidos',()=>{
 const r=service(),initial={id:randomUUID(),kind:'initial',partId:'part',origen:'YT29',cantidad:10,fechaISO:day};
 r.books.get(fileNames.production).incomes.push(initial);
 const consumption={id:randomUUID(),partId:'part',origen:'YT29',cantidad:2,fechaISO:day,tipoEquipo:'YT',assetId:'machine',responsableId:'person'};
 const reply=r.c.productionSync_({token:'admin',syncProtocol:'production-receipts-v1',warehouseV1:true,
  pending:[initial,{...initial,id:randomUUID(),kind:'adjustment',cantidad:6,baseQuantity:10},consumption]});
 assert.deepEqual(Array.from(reply.acknowledgements,row=>row.status),['already-applied','rejected','accepted']);
 assert.equal(reply.incomes.length,1);assert.equal(reply.stockAdjustmentLocalV1,true);assert.equal(reply.openingDateV1,true);
 assert.equal(r.quantity('production','spare').quantity,8);
 const correction=r.c.productionSync_({token:'admin',syncProtocol:'production-receipts-v1',warehouseV1:true,pending:[{...initial,correctionId:randomUUID(),cantidad:100}]});
 assert.equal(correction.acknowledgements[0].status,'rejected');assert.equal(r.quantity('production','spare').quantity,8);
});

test('los cierres anteriores siguen consultables y una aprobación confirmada es idempotente',()=>{
 const r=service(),closed={id:randomUUID(),status:'closed',origin:'YT29',date:day,closedAt:now,rows:[{partId:'part',physical:12}]};
 r.books.get(fileNames.production).inventoryCounts=[closed];
 const call=inventoryRequest=>r.c.productionSync_({token:'admin',pending:[],warehouseV1:true,inventoryRequest}).inventoryResult;
 assert.equal(call({action:'history',id:closed.id}).report.id,closed.id);
 assert.equal(call({action:'approve',id:closed.id}).count.status,'closed');
 assert.match(call({action:'save',id:randomUUID()}).error,/SK Web/);
 assert.equal(r.books.get(fileNames.production).inventoryCounts.length,1);
});

test('solo un conteo completo de repuestos crea un corte de informe, sin reiniciar el saldo',()=>{
 const r=service(),central=r.books.get(fileNames.plaza);
 central.parts.push({id:'part2',clase:'YT',detalle:'29',numero:'20',nombre:'Tuerca'});
 central.inventoryCriteria.push({id:'spare2',name:'Tuerca YT29',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'20',spareItemName:'Tuerca',productionPartId:'part2'});
 const partial=r.inventory(r.request(r.snapshot('production'),{spare:4}));
 assert.equal(partial.inventory.referenceCuts.length,0);
 const full=r.inventory(r.request(r.snapshot('production'),{spare:6,spare2:0}));
 assert.deepEqual(Array.from(full.inventory.referenceCuts,row=>row.origin),['YT29']);
 const cut=full.inventory.referenceCuts[0];assert.equal(cut.closedAt,full.inventory.recordedAt);
 assert.equal(cut.date,day);assert.equal(cut.source,'sk-web');
 const response=r.c.productionSync_({token:'admin',pending:[],warehouseV1:true});
 assert.equal(response.inventoryClosures.length,1);assert.equal(response.inventoryClosures[0].id,cut.id);
 assert.equal(response.inventoryLatest.length,0);assert.equal(response.inventoryCounts.length,0);
 assert.equal(r.quantity('production','spare').quantity,6);assert.equal(r.quantity('production','spare2').quantity,0);
 assert.equal(r.inventory(r.request(r.snapshot('production'),{common:12})).inventory.referenceCuts.length,0);
});

test('el auxiliar consulta los saldos de cada bodega con su sesión SK Web y no puede modificarlos',()=>{
 const r=service();
 const call=(warehouse,mode,token='assistant')=>r.c.doPost({postData:{contents:JSON.stringify({action:'adminWarehouseQuantityV1',warehouse,mode,token})}});
 for(const warehouse of ['production','obras','desmin','selectivos']){
  assert.equal(call(warehouse,'list').ok,true);
  assert.match(call(warehouse,'set').error,/rol/);
  assert.match(call(warehouse,'list','production').error,/Sesión/);
 }
});
