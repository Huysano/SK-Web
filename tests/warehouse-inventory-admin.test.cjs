const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const spareGroups=fs.readFileSync('spare-groups.js','utf8');
const source=fs.readFileSync('warehouse-inventory-admin.js','utf8').replace('window.SKWarehouseInventory={mount,open,warehouses};',
 'window.SKWarehouseInventory={mount,open,warehouses,parseCount,requestRows,prepareRequest,acknowledged,save,loadSnapshot,restore,key,state:()=>({draft,report,busy})};');
const plain=value=>JSON.parse(JSON.stringify(value));
const protocol='warehouse-inventory-v1';
const sample={itemId:'item-1',name:'Brocas',unit:'Unidad',quantity:8,stockRevision:'revision-1',integerOnly:true};
const snapshot={ok:true,protocol,warehouse:'plaza',sampledAt:'2026-12-13T18:00:00Z',rows:[sample],history:[]};
function app(response){
 const data=new Map(),nodes=new Map(),requests=[],events=[];
 function node(selector){
  if(!nodes.has(selector))nodes.set(selector,{
   value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,children:[],
   setAttribute(name,value){this[name]=value},addEventListener(type,handler){this['on'+type]=handler},append(){},focus(){},
   querySelector:child=>node(selector+' '+child)
  });
  return nodes.get(selector);
 }
 const section={querySelector:node,querySelectorAll:selector=>selector==='[data-count-item]'?[node(selector)]:[]};
 let username='admin',admin=true,storageFailure=false;
 const window={addEventListener(){},confirm:()=>true,dispatchEvent:event=>events.push(event.type),skSyncApi:{schedule:()=>events.push('sync')},SKAdminAuth:{
  requireActive(){},user:()=>({username}),isAdmin:()=>admin,request:async(action,body)=>{requests.push({action,...plain(body)});return response?response(body):plain(snapshot)}
 }};
 const localStorage={getItem:key=>data.get(key)||null,setItem:(key,value)=>{if(storageFailure)throw Error('Almacenamiento lleno');data.set(key,value)},removeItem:key=>data.delete(key)};
 const ctx=vm.createContext({window,document:{createElement:()=>section,querySelector:node,addEventListener(){}},localStorage,navigator:{onLine:true},crypto:webcrypto,Event:class{constructor(type){this.type=type}}});
 vm.runInContext(spareGroups,ctx);
 vm.runInContext(source,ctx);
 return {api:window.SKWarehouseInventory,window,ctx,data,node,requests,events,user:value=>{username=value},admin:value=>{admin=value},storageFailure:value=>{storageFailure=value}};
}
function receipt(request,status='accepted'){
 return {ok:true,protocol,warehouse:request.warehouse,operationId:request.operationId,status,inventory:{id:request.operationId,recordedAt:'2026-12-13T18:30:00Z',recordedByName:'Administrador',
  rows:request.rows.map(row=>({itemId:row.itemId,name:'Brocas',expected:row.observedQuantity,physical:row.quantity,difference:row.quantity-row.observedQuantity}))}};
}
test('la cantidad física determina la diferencia y un campo vacío no equivale a cero',()=>{
 const {api}=app();
 assert.equal(api.parseCount(sample,undefined),null);
 assert.equal(api.parseCount(sample,{raw:'',mode:'physical'}),null);
 assert.deepEqual(plain(api.parseCount(sample,{raw:'0',mode:'physical'})),{physical:0,difference:-8});
 assert.deepEqual(plain(api.parseCount(sample,{raw:'5'})),{physical:5,difference:-3});
 assert.deepEqual(plain(api.parseCount(sample,{raw:'12'})),{physical:12,difference:4});
 assert.throws(()=>api.parseCount(sample,{raw:'-1'}),/cero/);
 assert.throws(()=>api.parseCount(sample,{raw:'1.5',mode:'physical'}),/enteras/);
 assert.throws(()=>api.parseCount(sample,{raw:'',bad:true,mode:'physical'}),/cero/);
 assert.throws(()=>api.parseCount(sample,{raw:'Infinity',mode:'physical'}),/cero/);
 assert.throws(()=>api.parseCount({...sample,integerOnly:false},{raw:String(Number.MAX_SAFE_INTEGER+1),mode:'physical'}),/cero/);
 assert.equal(api.parseCount({...sample,integerOnly:false},{raw:String(Number.MAX_SAFE_INTEGER),mode:'physical'}).physical,Number.MAX_SAFE_INTEGER);
 assert.equal(api.parseCount({...sample,integerOnly:false},{raw:'8.25'}).difference,0.25);
});
test('solo envía las filas contadas, incluidos cero y una diferencia de cero',()=>{
 const {api}=app();
 const value={rows:[sample,{...sample,itemId:'blank'},{...sample,itemId:'equal'}],values:{'item-1':{raw:'0'},blank:{raw:''},equal:{raw:'8'}}};
 assert.deepEqual(plain(api.requestRows(value)).map(row=>[row.itemId,row.quantity]),[['item-1',0],['equal',8]]);
 assert.throws(()=>api.requestRows({...value,values:{}}),/al menos/);
});
test('al recuperar diferencias de un borrador anterior se usa su saldo de referencia y se conserva el envío pendiente',async()=>{
 const a=app();await a.api.open();
 const draft=a.api.state().draft;
 draft.mode='difference';
 draft.values['item-1']={raw:'-3',mode:'difference'};
 assert.equal(a.api.requestRows(draft)[0].quantity,5);
 assert.deepEqual(plain(a.api.parseCount(sample,{raw:'4',mode:'difference'})),{physical:12,difference:4});
 assert.throws(()=>a.api.parseCount(sample,{raw:String(Number.MAX_SAFE_INTEGER),mode:'difference'}),/cero/);
 const sent={mode:'save',warehouse:draft.warehouse,sampledAt:draft.sampledAt,operationId:draft.operationId,
  rows:[{itemId:'item-1',quantity:5,observedQuantity:8,stockRevision:'revision-1'}]};
 draft.attempt=plain(sent);
 a.data.set(a.api.key('admin','plaza'),JSON.stringify(draft));
 await a.api.open();
 const restored=a.api.state().draft;
 assert.equal(a.api.parseCount(restored.rows[0],restored.values['item-1']).physical,5);
 assert.deepEqual(plain(a.api.prepareRequest(restored)),sent);
 assert.deepEqual(plain(restored.attempt),sent);
});
test('el borrador se recupera por usuario y bodega y puede editarse sin conexión',async()=>{
 const a=app();await a.api.open();
 const saved=a.api.state().draft;saved.values['item-1']={raw:'6',mode:'physical'};
 a.data.set(a.api.key('admin','plaza'),JSON.stringify(saved));
 a.ctx.navigator.onLine=false;await a.api.open();
 assert.equal(a.api.state().draft.values['item-1'].raw,'6');assert.equal(a.requests.length,1);
 assert.equal(a.api.restore('otro','plaza'),null);assert.equal(a.api.restore('admin','desmin'),null);
 a.user('otro');await a.api.open();assert.equal(a.api.state().draft,null);
 assert.ok(a.data.has(a.api.key('admin','plaza')));
});
test('sin metadatos locales la carpeta muestra solo sus repuestos, por número de ítem',async()=>{
 const spare=(id,equipment,number,name)=>({...sample,itemId:id,spareEquipment:equipment,name:'Repuesto '+equipment+' - Ítem '+number+' - '+name});
 const rows=[sample,spare('p10','YT 29',10,'Resorte'),spare('p2','YT 29',2,'Pistón'),spare('c2','Columna 29',2,'Anillo')];
 const a=app(({warehouse})=>({...snapshot,warehouse,rows}));
 await a.api.open({warehouse:'production'});
 const list=a.node('#warehouseInventoryRows');
 assert.match(list.innerHTML,/data-spare-group="YT 29"/);
 assert.match(list.innerHTML,/Brocas/);
 assert.doesNotMatch(list.innerHTML,/data-inventory-item="p10"/);
 list.onclick({target:{closest:selector=>selector==='[data-spare-group]'?{dataset:{spareGroup:'YT 29'}}:null}});
 assert.match(list.innerHTML,/2 · Pistón[\s\S]+10 · Resorte/);
 assert.doesNotMatch(list.innerHTML,/data-inventory-item="(?:c2|item-1)"/);
 await a.api.open({warehouse:'desmin'});
 assert.match(list.innerHTML,/Brocas/);
 assert.doesNotMatch(list.innerHTML,/data-spare-group|data-inventory-item="(?:p2|p10|c2)"/);
});
test('respuesta perdida conserva el mismo identificador y el mismo payload hasta confirmar',async()=>{
 let attempts=0;const a=app(request=>{if(request.mode==='get')return plain(snapshot);if(++attempts===1)throw Error('Respuesta perdida');return receipt(request,'already-applied')});
 await a.api.open();a.api.state().draft.values['item-1']={raw:'5',mode:'physical'};
 await a.api.save();
 const pending=a.api.state().draft;assert.ok(pending.attempt);assert.equal(pending.attempt.rows[0].quantity,5);
 assert.ok(a.data.has(a.api.key('admin','plaza')));assert.match(a.node('#warehouseInventoryStatus').textContent,/conserva/);
 pending.values['item-1']={raw:'99',mode:'physical'};
 await a.api.save();
 assert.deepEqual(a.requests[1],a.requests[2]);
 assert.equal(a.api.state().draft,null);assert.equal(a.api.state().report.rows[0].physical,5);
 assert.equal(a.data.has(a.api.key('admin','plaza')),false);assert.ok(a.events.includes('sync'));
});
test('doble toque solo envía una solicitud de guardado',async()=>{
 let finish;const a=app(request=>request.mode==='get'?plain(snapshot):new Promise(resolve=>{finish=()=>resolve(receipt(request))}));
 await a.api.open();a.api.state().draft.values['item-1']={raw:'0',mode:'physical'};
 const first=a.api.save();await a.api.save();assert.equal(a.requests.filter(row=>row.mode==='save').length,1);
 finish();await first;assert.equal(a.api.state().report.rows[0].physical,0);
});
test('un conflicto conserva el conteo para revisar saldos y no confirma el inventario',async()=>{
 let balance=8;const a=app(request=>{if(request.mode==='get')return {...plain(snapshot),rows:[{...sample,quantity:balance,stockRevision:'revision-'+balance}]};throw Error('La cantidad cambió en la base central.');});
 await a.api.open();a.api.state().draft.values['item-1']={raw:'5',mode:'physical'};
 const oldId=a.api.state().draft.operationId;await a.api.save();
 assert.equal(a.api.state().draft.attempt,undefined);assert.notEqual(a.api.state().draft.operationId,oldId);
 assert.equal(a.api.state().draft.values['item-1'].raw,'5');assert.equal(a.api.state().report,null);
 balance=10;await a.api.loadSnapshot(true);
 const next=a.api.state().draft;assert.equal(next.rows[0].quantity,10);assert.equal(next.values['item-1'].raw,'5');
 assert.equal(a.api.parseCount(next.rows[0],next.values['item-1']).difference,-5);
});
test('respuesta genérica o de otro inventario deja el borrador pendiente',async()=>{
 const a=app(request=>request.mode==='get'?plain(snapshot):{...receipt(request),operationId:'another-operation'});
 await a.api.open();a.api.state().draft.values['item-1']={raw:'4',mode:'physical'};await a.api.save();
 assert.ok(a.api.state().draft.attempt);assert.equal(a.api.state().report,null);assert.ok(!a.events.includes('sync'));
});
test('sin espacio para persistir el envío no sale ninguna solicitud',async()=>{
 const a=app();await a.api.open();a.api.state().draft.values['item-1']={raw:'6',mode:'physical'};a.storageFailure(true);await a.api.save();
 assert.equal(a.requests.length,1);assert.equal(a.api.state().draft.values['item-1'].raw,'6');
 assert.equal(a.api.state().draft.attempt,undefined);
 assert.equal(a.node('[data-count-item]').disabled,false);
 assert.match(a.node('#warehouseInventoryStatus').textContent,/Almacenamiento/);
});
test('un error de almacenamiento al reintentar conserva un envío de resultado incierto',async()=>{
 const a=app(request=>request.mode==='get'?plain(snapshot):Promise.reject(Error('Respuesta perdida')));
 await a.api.open();a.api.state().draft.values['item-1']={raw:'6',mode:'physical'};await a.api.save();
 const attempt=plain(a.api.state().draft.attempt);a.storageFailure(true);await a.api.save();
 assert.equal(a.requests.length,2);assert.deepEqual(plain(a.api.state().draft.attempt),attempt);
 assert.equal(a.node('[data-count-item]').disabled,true);
});
test('actualizar el catálogo no descarta conteos válidos o inválidos de elementos retirados',async()=>{
 for(const input of [{raw:'0',mode:'physical'},{raw:'5',mode:'physical'},{raw:'',bad:true,mode:'physical'}]){
  let removed=false;const a=app(()=>({...plain(snapshot),rows:removed?[]:[sample]}));
  await a.api.open();a.api.state().draft.values['item-1']=input;
  const original=plain(a.api.state().draft);a.data.set(a.api.key('admin','plaza'),JSON.stringify(original));
  removed=true;await a.api.loadSnapshot(true);
  assert.deepEqual(plain(a.api.state().draft),original);
  assert.deepEqual(JSON.parse(a.data.get(a.api.key('admin','plaza'))),original);
  assert.match(a.node('#warehouseInventoryStatus').textContent,/Revisa o limpia.*Brocas/);
 }
});
test('auxiliar no descarga ni guarda inventarios; permisos y menú retiran los ajustes',async()=>{
 const a=app();a.admin(false);await a.api.open();assert.equal(a.requests.length,0);
 const auth=fs.readFileSync('admin-auth.js','utf8'),nav=fs.readFileSync('admin-home-navigation.js','utf8');
 assert.doesNotMatch(auth.match(/const assistantViews=([^;]+)/)[1],/inventoryQuantities|warehouseInventory/);
 assert.doesNotMatch(nav.match(/const buttons=limited\?`([^`]+)`/)[1],/inventoryQuantities|warehouseInventory/);
 assert.match(nav,/data-open="warehouseInventory"/);
});
