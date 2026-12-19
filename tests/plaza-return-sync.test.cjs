const {entry}=require('./session-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {readFileSync}=require('node:fs'),{join}=require('node:path');
const read=file=>readFileSync(join(__dirname,'..',file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
function harness(){
 let persisted;
 const storage=new Map(),alerts=[],errors=[],nodes=new Map();
 const node=()=>({value:'',hidden:false,textContent:'',dataset:{},classList:{add(){},remove(){}},addEventListener(){},setAttribute(){},removeAttribute(){}});
 const document={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector)}};
 const ctx=vm.createContext({document,alert:message=>alerts.push(message),window:{SKEntry:entry,alert:message=>alerts.push(message),addEventListener(){},dispatchEvent(){},SKPlazaReturns:{setSyncError:message=>errors.push(message)}},sessionStorage:{getItem:key=>key==='skPlazaToken'?'test':key==='skPlazaUser'?JSON.stringify({id:'operator',documento:'operator'}):null},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},navigator:{onLine:true},console,crypto:{},setTimeout(){return 1},clearTimeout(){},Event:class Event{}});
 ctx.window.SKPlazaLocal={write:async next=>{persisted=JSON.stringify(next)}};
 const source=read('plaza/plaza.js').split('  injectItemSearchStyle();setupDeliveryForm();')[0];
 vm.runInContext(read('spare-groups.js'),ctx);vm.runInContext(read('asset-history.js'),ctx);
 vm.runInContext(source+`\nrender=()=>{};window.testing={sync,deliveryCatalog,currentDeliveryItem,mode:value=>{deliveryMode=value},get:()=>data,set:value=>{data=value;appReady=true;window.SKPlazaLocal.write(value)},post:fn=>{post=fn},storage:next=>{data=next;appReady=true;window.SKPlazaLocal.write(next)}};})();`,ctx);
 return {api:ctx.window.testing,storage,persisted:()=>persisted,alerts,errors,ctx,nodes};
}
const pending=()=>({personal:[],assets:[{id:'asset',ubicacion:'Bodega de Superficie',syncState:'pending'}],blendingIncomes:[],blendingDeliveries:[{id:'return',syncEventId:'return',movementType:'DEVOLUCIÓN',loanId:'loan',assetId:'asset',syncState:'pending'}]});

test('servidor anterior: solo consulta capacidades, conserva la devolución y muestra el motivo',async()=>{
 const h=harness(),data=pending(),calls=[];h.api.set(data);
 h.api.post(async q=>{calls.push(clone(q));return{ok:true,data:{},capabilities:{externalIncomeV1:true}}});
 assert.equal(await h.api.sync(false),false);
 assert.equal(calls.length,1);assert.deepEqual(calls[0].data,{});
 assert.equal(h.api.get().blendingDeliveries[0].syncState,'pending');
 assert.match(h.errors[0],/Falta actualizar el servicio central/);assert.match(h.alerts[0],/registro está guardado/);
});
test('sin internet no envía solicitudes y conserva registros locales',async()=>{
 const h=harness();h.api.set(pending());h.ctx.navigator.onLine=false;let calls=0;h.api.post(async()=>{calls++});
 assert.equal(await h.api.sync(true),false);assert.equal(calls,0);assert.equal(h.api.get().blendingDeliveries[0].syncState,'pending');
});
test('servidor actualizado confirma la devolución sin perder otra guardada durante el envío',async()=>{
 const h=harness(),data=pending();h.api.set(data);let calls=0;
 h.api.post(async q=>{
  calls++;
  if(calls===1)return{ok:true,capabilities:{inventoryLoansV1:true}};
  assert.equal(q.data.blendingDeliveries[0].id,'return');
  data.blendingDeliveries.push({id:'return2',syncEventId:'return2',movementType:'DEVOLUCIÓN',loanId:'loan2',syncState:'pending'});
  return{ok:true,capabilities:{inventoryLoansV1:true},data:{inventoryCriteria:[],inventoryStock:[],personal:[],assets:[{id:'asset',ubicacion:'Bodega de Superficie',syncState:'synced'}],blendingIncomes:[],blendingDeliveries:[{...clone(q.data.blendingDeliveries[0]),syncState:'synced'}]}};
 });
 assert.equal(await h.api.sync(true),false);assert.equal(calls,2);
 const rows=h.api.get().blendingDeliveries;assert.equal(rows.length,2);assert.equal(rows[0].syncState,'synced');assert.equal(rows[1].syncState,'pending');
 assert.equal(JSON.parse(h.persisted()).blendingDeliveries.length,2);
});
test('el formulario conserva el préstamo si falla el almacenamiento y evita doble devolución',async()=>{
 const nodes=new Map(),alerts=[];const button={disabled:false};
 const form={hidden:false,reset(){},querySelector(){return button},elements:{returnedBy:{value:'123 · Persona'},returnedAt:{value:'2026-10-08T10:00:00Z'},notes:{value:'Completo'}}};
 nodes.set('#assetReturnForm',form);nodes.set('#assetReturnFilter',{value:'PENDIENTE'});nodes.set('#assetReturnSearch',{value:''});
 let data={personal:[{id:'person',documento:'123',nombre:'Persona'}],assets:[{id:'asset',ubicacion:'Operación'}],blendingDeliveries:[{id:'loan',assetId:'asset',itemId:'item',quantity:1,deliveryType:'PRÉSTAMO',recipientId:'person',destination:'Operación',createdAt:'2026-10-01T00:00:00Z'}]},fail=true,syncs=0;
 const app={movementTimes:()=>({createdAt:'2026-10-08T10:00:00.000Z',recordedAt:'2026-10-08T10:00:00.000Z',updatedAt:'2026-10-08T10:00:00.000Z'}),movementShift:()=>({shiftKeeperId:'keeper',shiftKeeperDocument:'2',shiftKeeperName:'Bodeguera de turno'}),getData:()=>data,getUser:()=>({id:'operator',nombre:'Bodeguera'}),saveData(next){if(fail)throw Error('Sin espacio');data=next},refreshDelivery(){},updatePendingBadge(){},renderRecentQueries(){},sync(){syncs++}};
 const ctx=vm.createContext({window:{SKPlaza:app,addEventListener(){}},document:{querySelector(selector){if(!nodes.has(selector))nodes.set(selector,{});return nodes.get(selector)}},crypto:{randomUUID:()=> 'return'},alert:message=>alerts.push(message)});
 vm.runInContext(read('asset-history.js'),ctx);
 const source=read('plaza/asset-returns.js').replace(/\}\)\(\);\s*$/,'window.testing={save,select:id=>{selectedId=id}};})();');vm.runInContext(source,ctx);
 ctx.window.testing.select('loan');await ctx.window.testing.save({preventDefault(){},currentTarget:form});
 assert.equal(data.blendingDeliveries.length,1);assert.equal(data.assets[0].ubicacion,'Operación');assert.equal(form.hidden,false);assert.equal(syncs,0);
 assert.equal(button.disabled,false);
 nodes.get('#assetReturnSearch').value='Herramienta';
 fail=false;const saving=ctx.window.testing.save({preventDefault(){},currentTarget:form});
 assert.equal(button.disabled,true);
 await ctx.window.testing.save({preventDefault(){},currentTarget:form});
 await saving;
 const confirmations=alerts.length;
 await ctx.window.testing.save({preventDefault(){},currentTarget:form});
 assert.equal(button.disabled,true);assert.equal(alerts.length,confirmations);
 assert.equal(nodes.get('#assetReturnSearch').value,'');
 assert.equal(data.blendingDeliveries.length,2);assert.equal(data.blendingDeliveries[1].shiftKeeperName,'Bodeguera de turno');assert.equal(data.assets[0].ubicacion,'Bodega de Superficie');assert.equal(syncs,1);assert.equal(form.hidden,true);
});
test('Prestar filtra por el permiso existente y Entregas excluye activos fijos',()=>{
 const h=harness();h.api.set({inventoryCriteria:[{id:'fixed',isFixedAsset:true,allowLoan:true},{id:'quantity',allowLoan:true},{id:'no',allowLoan:false},{id:'unspecified'},{id:'inactive',allowLoan:true,active:false},{id:'chain',name:'CADENA 3 / 8 PARA MOTOSIERRA',allowLoan:true}]});
 h.api.mode('loan');assert.deepEqual(Array.from(h.api.deliveryCatalog(),row=>row.id).sort(),['fixed','quantity']);
 h.api.mode('assignment');assert.deepEqual(Array.from(h.api.deliveryCatalog(),row=>row.id).sort(),['no','quantity','unspecified']);
 h.api.mode('warehouse');assert.ok(h.api.deliveryCatalog().some(item=>item.id==='chain'));
});
test('el modo determina préstamo o asignación sin selector y controla cantidades fraccionadas',()=>{
 const h=harness(),criterion={id:'fixed',name:'Pulidora',isFixedAsset:true,allowLoan:true};
 const data={inventoryCriteria:[criterion,{id:'quantity',name:'Herramienta',allowLoan:true}],assets:[{id:'asset',clase:'Pulidora',ubicacion:'Bodega de Superficie'}],inventoryStock:[{id:'stock',itemId:'quantity',quantity:10}]};
 h.api.set(data);const fields={itemId:{value:'fixed'},assetId:{value:'asset'},quantity:{value:'2'},destination:{value:'Inventario de Producción',dataset:{}},areaActual:{value:''},destinationLevel:{value:''},notes:{value:''}};h.nodes.set('#deliveryForm',{elements:fields});
 h.api.mode('assignment');assert.equal(h.api.currentDeliveryItem(),null);
 fields.destination.value='Operación';h.api.mode('loan');assert.equal(h.api.currentDeliveryItem().deliveryType,'PRÉSTAMO');
 criterion.allowLoan=false;assert.equal(h.api.currentDeliveryItem(),null);
 fields.itemId.value='quantity';fields.quantity.value='2.5';assert.equal(h.api.currentDeliveryItem(),null);
 data.inventoryCriteria[1].fractionable=true;const row=h.api.currentDeliveryItem();assert.equal(row.quantity,2.5);assert.equal(row.assetId,'');assert.equal(row.deliveryType,'PRÉSTAMO');
 fields.quantity.value='11';assert.equal(h.api.currentDeliveryItem(),null);
});
test('Hacer registros muestra los ingresos, las tres salidas y después los préstamos',()=>{
 const html=read('plaza/index.html');
 const menu=html.slice(html.indexOf('id="plazaRegisterMenu"'),html.indexOf('<section id="warehouses"'));
 const cards=Array.from(menu.matchAll(/<section class="registerMenuCard"[^>]*>([\s\S]*?)<\/section>/g),match=>match[1]);
 const routes=card=>Array.from(card.matchAll(/data-register-view="([^"]+)"/g),match=>match[1]);
 assert.equal(cards.length,2);
 assert.match(cards[0],/<h3[^>]*>Ingresos-Entregas<\/h3>/);
 assert.match(cards[0],/<h4[^>]*>REGISTRAR SALIDAS<\/h4>/);
 assert.deepEqual(routes(cards[0]),['income','delivery','warehouses','mineExit']);
 assert.match(cards[1],/<h3[^>]*>PRÉSTAMOS<\/h3>/);
 assert.deepEqual(routes(cards[1]),['loan','assetReturns']);
 assert.doesNotMatch(html,/id="exits"|data-view="exits"/);
});
test('una devolución por cantidad creada durante la sincronización conserva el saldo local pendiente',async()=>{
 const h=harness();h.api.set({assets:[],personal:[],inventoryStock:[{id:'stock',itemId:'tool',quantity:5}],blendingDeliveries:[],blendingIncomes:[]});
 h.api.post(async()=>{
  h.api.get().blendingDeliveries.push({id:'return-quantity',itemId:'tool',quantity:3,movementType:'DEVOLUCIÓN',syncState:'pending'});
  return{ok:true,data:{inventoryCriteria:[],assets:[],personal:[],inventoryStock:[{id:'stock',itemId:'tool',quantity:5}],blendingDeliveries:[],blendingIncomes:[]}};
 });
 assert.equal(await h.api.sync(true),false);assert.equal(h.api.get().inventoryStock[0].quantity,8);assert.equal(h.api.get().blendingDeliveries.length,1);
});

