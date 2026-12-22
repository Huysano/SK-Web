const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const prod=read('produccion/app.js'),sat=read('desmin/app.js'),wh=read('produccion/warehouse.js');
const gate=wh.slice(wh.indexOf(' async function prepareUpdate('),wh.indexOf(' function leaveCurrent('));
const factory=()=>{
 const user={document:'empleado',role:'admin'},session={user},events=[];
 const data={pending:[],countQueue:[],incomeChanges:[]},warehouseData={pending:[]};
 const field=()=>({value:'',dataset:{}}),fields={assetId:field(),responsableId:field(),fechaISO:field()};
 const incomeForm={elements:{cantidad:field(),partId:field(),search:field(),fechaISO:field()}};
 const nodes={updateProduction:{setAttribute(){},removeAttribute(){}},incomeEditDialog:{open:false}};
 const reg={scope:'https://inventario.test/desmin/',async update(){events.push('worker');if(ctx.onCheck)ctx.onCheck()}};
 const ctx=vm.createContext({window:{},navigator:{onLine:true,serviceWorker:{getRegistration:async()=>reg}},session,activeSync:null,
  saving:false,savingMovement:false,warehouseDirty:false,draft:[],manualShift:false,fields,incomeForm,
  canSync:()=>true,permits:()=>true,today:()=>'',displayDate:()=>'',warehouseApp:{name:'DESMIN'},
  byId:id=>nodes[id],store:{read:async()=>structuredClone(warehouseData)},
  changeState:async()=>structuredClone(data),synchronize:async()=>{
   events.push('bodega');warehouseData.pending=warehouseData.pending.filter(row=>row.syncRejected);
  },sync:async chooseMechanic=>{
   assert.equal(chooseMechanic,true);events.push('mecánica');data.pending=data.pending.filter(row=>row.syncRejected);data.countQueue.shift();data.incomeChanges=[];
  },location:{href:reg.scope,reload:()=>events.push('reload'),replace:()=>events.push('reload')},
  workerRegistration:Promise.resolve(reg),URL,Date,setTimeout,clearTimeout,
  fetch:async()=>{events.push('fetch');return {ok:true}},
  status(){},console});
 vm.runInContext(gate,ctx);
 ctx.window.SKProductionWarehouse={prepareUpdate:ctx.prepareUpdate,permits:(user,scope)=>ctx.permits(user,scope)};
 ctx.window.SKEntry={activateUpdate:async()=>{events.push('activate');return !ctx.refuse}};
 return {ctx,events,data,warehouseData,async send(){await nodes.updateProduction.onclick({currentTarget:nodes.updateProduction})}};
};
function prepare(f,production){
 const code=production?prod.slice(prod.indexOf('function hasMechanicDraft()')):
  sat.slice(sat.indexOf('window.SKPrepareUpdate='),sat.indexOf("window.addEventListener('DOMContentLoaded'"));
 vm.runInContext(code,f.ctx);
}
test('Producción vacía Mecánica y Bodega antes de buscar la versión, aunque Bodega sea la pestaña visible',async()=>{
 const f=factory();f.ctx.window.SKProductionWarehouse.module='warehouse';prepare(f,true);
 f.data.pending.push({id:'a'});f.data.countQueue.push({id:'x'},{id:'y'});f.warehouseData.pending.push({id:'b'});
 await f.send();
 assert.deepEqual(f.events,['mecánica','mecánica','bodega','fetch','worker','activate','reload']);
});
test('Producción mantiene versión al faltar permiso, quedar un rechazo o editar un formulario',async()=>{
 for(const reason of ['sin permiso','rechazado','formulario']){
  const f=factory();prepare(f,true);
  f.data.pending.push({id:'a',syncRejected:reason==='rechazado'});
  if(reason==='formulario')f.ctx.draft.push({id:'a'});
  if(reason==='sin permiso')f.ctx.permits=(_user,scope)=>scope==='warehouse';
  f.warehouseData.pending.push({id:'b'});
  await f.send();assert.ok(!f.events.includes('fetch'));assert.ok(!f.events.includes('activate'));assert.ok(!f.events.includes('reload'));
  assert.equal(f.data.pending.length,1);
 }
});
test('Producción y las receptoras detectan una cola nueva durante la descarga o la pérdida de sesión',async()=>{
 for(const production of [true,false])for(const reason of ['rechazo','cambio de sesión','activación aplazada']){
  const f=factory();prepare(f,production);
  f.warehouseData.pending.push({id:'b'});
  f.ctx.onCheck=()=>{
   if(reason==='rechazo')f.warehouseData.pending.push({id:'nuevo',syncRejected:true});
   if(reason==='cambio de sesión')f.ctx.session=null;
   if(reason==='activación aplazada')f.ctx.refuse=true;
  };
  await f.send();assert.equal(f.events[0],'bodega');assert.ok(f.events.includes('worker'));
  assert.ok(!f.events.includes('reload'));assert.equal(f.events.includes('activate'),reason==='activación aplazada');
 }
});
test('Un guardado y una sincronización en vuelo terminan antes de decidir; sin sesión o con borrador la bodega aplaza',async()=>{
 const f=factory();prepare(f,false);
 let finish;f.ctx.activeSync=new Promise(resolve=>{finish=resolve});f.ctx.savingMovement=true;
 const pending=f.ctx.window.SKPrepareUpdate();
 f.warehouseData.pending.push({id:'a'});f.ctx.savingMovement=false;finish();f.ctx.activeSync=null;
 assert.equal(await pending,true);
 f.ctx.warehouseDirty=true;assert.equal(await f.ctx.window.SKPrepareUpdate(),false);
 f.ctx.warehouseDirty=false;f.ctx.session=null;assert.equal(await f.ctx.window.SKPrepareUpdate(),false);
});
