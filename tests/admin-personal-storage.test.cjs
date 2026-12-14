// Run with npm ci && node --test tests/admin-personal*.test.cjs.
// Real IndexedDB transaction semantics are simulated; no production data is used.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path'),{webcrypto}=require('node:crypto');
const {IDBFactory}=require('fake-indexeddb');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8'),clone=value=>JSON.parse(JSON.stringify(value));
const date='2026-10-20T15:40:00.000Z';
const person=(id,extra={})=>({id,documento:'TEST-100',nombre:'Persona Prueba',empresa:'SK 3.7',area:'Producción',cargo:'Operador minero',telefono:'555',createdAt:date,updatedAt:date,syncState:'pending',...extra});
function backend(initial={},role='assistant'){
 let cloud={updatedAt:date,personal:[],assets:[],inventoryCriteria:[],inventoryStock:[],blendingIncomes:[],blendingDeliveries:[],...clone(initial)};
 const ctx=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
 vm.runInContext(read('backend/apps-script/Code.gs'),ctx);
 ctx.findFile_=()=> 'test';ctx.readFile_=()=>clone(cloud);ctx.writeFile_=(_,value)=>{cloud=clone(value)};ctx.json_=clone;ctx.verifyToken_=()=>({document:'TEST-OPERATOR',role:'plaza_operator'});
 ctx.adminProductionBalances_=()=>({protocol:'production-balances-v1',enabled:false,sampledAt:date,count:0,rows:[],removed:[]});
 return{sync:q=>ctx.adminSyncAuthorized_(q.data,q.since,{role,username:'test'},q.productionBalanceVersions),cloud:()=>clone(cloud),plaza:()=>ctx.plazaSync_({token:'test',data:{}})};
}
async function client({respond,initialCloud,role='assistant'}={}){
 const b=backend(initialCloud,role),storage=new Map([['skWebServerUpdatedAt',date]]),states=[],events=[],requests=[],scheduled=new Map();
 const status={textContent:''};let timer=0;
 const window={SK_SYNC_CONFIG:{apiUrl:'https://script.google.com/macros/s/test/exec'},SKAdminAuth:{ready:()=>true,token:()=> 'test'},SKAdminSyncUI:{setState:value=>states.push(value)},addEventListener(){},dispatchEvent:event=>events.push(event)};
 const ctx=vm.createContext({window,indexedDB:new IDBFactory(),crypto:webcrypto,document:{querySelector:selector=>selector==='#syncStatus'?status:null},navigator:{onLine:true},
 localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
 setTimeout:(fn,delay)=>{scheduled.set(++timer,{fn,delay});return timer},clearTimeout:id=>scheduled.delete(id),AbortController,
 CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},Event:class{constructor(type){this.type=type}},console:{error(){}},alert(){},
 refresh:async()=>{},seedParts:async()=>{},fetch:async(_,options)=>{const q=JSON.parse(options.body);requests.push(q);return{ok:true,json:async()=>respond?respond(q,requests.length,ctx,b):b.sync(q)}}});
 vm.runInContext(read('app.js').split('const PARTS=')[0],ctx);await ctx.openDB();
 vm.runInContext(read('sync-latest.js'),ctx);vm.runInContext(read('sync-api.js'),ctx);
 const db=vm.runInContext('db',ctx);
 const raw=row=>new Promise((resolve,reject)=>{const tx=db.transaction('personal','readwrite');tx.objectStore('personal').put(clone(row));tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
 return{ctx,db,raw,b,states,events,requests,scheduled,status,storage,rows:async()=>clone(await ctx.all('personal')),sync:()=>window.skSyncApi.sync({silent:true})};
}
test('repara la clave vacía una sola vez y conserva los datos completos para reenviarlos',async()=>{
 const c=await client(),old=person('',{syncState:'synced',telefono:'555-RECUPERAR'});await c.raw(old);
 assert.equal(await c.ctx.repairPersonalIds(),1);const [fixed]=await c.rows();assert.ok(fixed.id);assert.equal(fixed.telefono,old.telefono);assert.equal(fixed.createdAt,old.createdAt);assert.equal(fixed.syncState,'pending');
 assert.equal(await c.ctx.repairPersonalIds(),0);assert.equal((await c.rows())[0].id,fixed.id);
 assert.equal(await c.sync(),true);assert.equal(c.b.plaza().data.personal[0].id,fixed.id);assert.equal(c.b.plaza().data.personal[0].telefono,old.telefono);
});
test('si se cancela la reparación, la transacción conserva el registro con su clave original',async()=>{
 const c=await client();await c.raw(person(''));
 const original=c.db.transaction.bind(c.db);c.db.transaction=(...args)=>{const tx=original(...args);if(args[1]==='readwrite'){const store=tx.objectStore('personal'),put=store.put.bind(store);store.put=value=>{const request=put(value);tx.abort();return request};tx.objectStore=()=>store}return tx};
 await assert.rejects(c.ctx.repairPersonalIds());c.db.transaction=original;assert.equal((await c.rows())[0].id,'');assert.equal((await c.rows())[0].nombre,'Persona Prueba');
});
test('la escritura local también protege altas de otros formularios que entreguen una clave vacía',async()=>{
 const c=await client();await c.ctx.put('personal',person(''));await c.ctx.put('personal',person('',{documento:'TEST-200'}));const rows=await c.rows();assert.equal(rows.length,2);assert.ok(rows.every(row=>row.id));assert.notEqual(rows[0].id,rows[1].id);
});
test('el registro recuperado no se duplica si su documento ya existe en la base central',async()=>{
 const c=await client({initialCloud:{personal:[person('central',{updatedAt:'2026-10-19T00:00:00Z',syncState:'synced'})]}});await c.raw(person(''));assert.equal(await c.sync(),true);
 assert.equal((await c.rows()).length,1);assert.equal((await c.rows())[0].id,'central');assert.equal(c.b.plaza().data.personal.length,1);
});
test('las altas de personal exigen una respuesta completa y confirmación del colaborador',async()=>{
 const c=await client();await c.ctx.put('personal',person('new'));assert.equal(await c.sync(),true);assert.equal(c.requests[0].since,'');assert.equal((await c.rows())[0].syncState,'synced');
});
test('una respuesta exitosa que omite al funcionario no borra el registro ni anuncia sincronización',async()=>{
 const c=await client({respond:()=>({ok:true,updatedAt:'new-cursor',data:{personal:[],assets:[]}})});await c.ctx.put('personal',person('missing'));assert.equal(await c.sync(),false);
 assert.equal((await c.rows())[0].syncState,'pending');assert.equal(c.storage.get('skWebServerUpdatedAt'),date);assert.match(c.status.textContent,/no confirmó al colaborador/);assert.ok(!c.states.includes('synced'));
});
test('una confirmación general sin ficha no se toma como aceptación individual del funcionario',async()=>{
 const c=await client({respond:()=>({ok:true,acknowledged:true,updatedAt:'new-cursor'})});await c.ctx.put('personal',person('new'));assert.equal(await c.sync(),false);assert.equal((await c.rows())[0].syncState,'pending');assert.equal(c.storage.get('skWebServerUpdatedAt'),date);
});
test('un alta durante la descarga se conserva pendiente y se envía en el siguiente ciclo',async()=>{
 const c=await client({respond:async(q,n,ctx,b)=>{const result=b.sync(q);if(n===1)await ctx.put('personal',person('second',{documento:'TEST-200'}));return result}});await c.ctx.put('personal',person('first'));
 assert.equal(await c.sync(),false);assert.equal((await c.rows()).length,2);assert.equal((await c.rows()).find(row=>row.id==='second').syncState,'pending');assert.match(c.status.textContent,/parcial/);assert.ok(!c.states.includes('synced'));
 assert.ok([...c.scheduled.values()].some(timer=>timer.delay===300));
 assert.equal(await c.sync(),true);assert.equal(c.b.plaza().data.personal.length,2);
});
test('una edición durante el envío sobrevive aunque conserve la misma fecha de actualización',async()=>{
 const c=await client({respond:async(q,n,ctx,b)=>{const result=b.sync(q);if(n===1)await ctx.put('personal',person('p',{telefono:'EDITADO'}));return result}});await c.ctx.put('personal',person('p'));
 assert.equal(await c.sync(),false);assert.equal((await c.rows())[0].telefono,'EDITADO');assert.equal((await c.rows())[0].syncState,'pending');assert.equal(await c.sync(),true);assert.equal(c.b.plaza().data.personal[0].telefono,'EDITADO');
});
test('una pestaña antigua que guarda una clave vacía durante el envío tampoco pierde el alta',async()=>{
 let c;c=await client({respond:async(q,n,ctx,b)=>{const result=b.sync(q);if(n===1)await c.raw(person('',{documento:'TEST-LEGACY'}));return result}});await c.ctx.put('personal',person('p'));
 assert.equal(await c.sync(),false);assert.equal((await c.rows()).length,2);assert.ok((await c.rows()).every(row=>row.id));assert.equal(await c.sync(),true);assert.equal(c.b.plaza().data.personal.length,2);
});
test('una respuesta sin cambios tampoco oculta un alta guardada mientras se consulta',async()=>{
 const c=await client({respond:async(q,n,ctx,b)=>{if(n===1){await ctx.put('personal',person('new'));return{ok:true,notModified:true,updatedAt:date}}return b.sync(q)}});
 assert.equal(await c.sync(),false);assert.equal((await c.rows())[0].syncState,'pending');assert.ok(!c.states.includes('synced'));assert.equal(await c.sync(),true);
});
test('una falla de servicio conserva el ID reparado para reintentar sin duplicar',async()=>{
 const c=await client({respond:(q,n,ctx,b)=>n===1?{ok:false,error:'Servicio temporalmente no disponible'}:b.sync(q)});await c.raw(person(''));
 assert.equal(await c.sync(),false);const id=(await c.rows())[0].id;assert.ok(id);assert.equal(await c.sync(),true);assert.equal(c.requests[1].data.personal[0].id,id);assert.equal(c.b.plaza().data.personal.length,1);
});
test('la recuperación conserva las eliminaciones y no inventa registros que ya no existen localmente',async()=>{
 const c=await client({role:'admin'});c.ctx.window.SKAdminAuth.isAdmin=()=>true;assert.equal(await c.ctx.repairPersonalIds(),0);assert.deepEqual(await c.rows(),[]);await c.raw(person('',{deleted:true}));await c.ctx.repairPersonalIds();assert.equal((await c.rows())[0].deleted,true);assert.equal(await c.sync(),true);assert.equal(c.b.plaza().data.personal[0].deleted,true);
});
test('los demás registros aceptan confirmación rápida, pero primero negocian revisiones fiables',async()=>{
 const c=await client({respond:()=>({ok:true,acknowledged:true,updatedAt:'new-cursor'})});await c.ctx.put('actas',{id:'acta-test',updatedAt:date,syncState:'pending'});
 assert.equal(await c.sync(),true);assert.equal(c.requests[0].since,'');assert.equal((await c.ctx.all('actas'))[0].syncState,'synced');assert.equal(c.storage.get('skWebServerUpdatedAt'),'new-cursor');
});

for(const table of ['inventoryCriteria','inventoryStock','incomes']){
 test(table+': conserva altas y ediciones hechas durante la descarga, incluso con igual fecha',async()=>{
  const row={id:'test-'+table,name:'Original',quantity:5,updatedAt:date,syncState:'pending'};
  const c=await client({role:'owner',initialCloud:{[table]:[]},respond:async(q,n,ctx,b)=>{const result=b.sync(q);if(n===1){await ctx.put(table,{...row,name:'Editado',quantity:8});await ctx.put(table,{...row,id:'second'});}return result}});
  await c.ctx.put(table,row);assert.equal(await c.sync(),false);
  const rows=await c.ctx.all(table);assert.equal(rows.length,2);assert.ok(rows.every(r=>r.syncState==='pending'));assert.equal(rows.find(r=>r.id===row.id).quantity,8);
  assert.equal(await c.sync(),true);assert.equal(c.b.cloud()[table].length,2);assert.equal(c.b.cloud()[table].find(r=>r.id===row.id).name,'Editado');
 });
 test(table+': una respuesta que omite el registro no lo elimina ni lo confirma',async()=>{
  const c=await client({respond:()=>({ok:true,data:{assets:[],[table]:[]}})});await c.ctx.put(table,{id:'local',updatedAt:date,syncState:'pending'});
  assert.equal(await c.sync(),false);assert.equal((await c.ctx.all(table))[0].syncState,'pending');assert.ok(!c.states.includes('synced'));
 });
}
test('confirmación rápida conserva una edición de saldo realizada durante el envío con la misma fecha',async()=>{
 const row={id:'stock-test',quantity:3,updatedAt:date,syncState:'pending'};
 const c=await client({respond:async(q,n,ctx)=>{if(n===1)await ctx.put('inventoryStock',{...row,quantity:9});return{ok:true,acknowledged:true}}});
 await c.ctx.put('inventoryStock',row);assert.equal(await c.sync(),false);assert.equal((await c.ctx.all('inventoryStock'))[0].syncState,'pending');
 assert.equal(await c.sync(),true);assert.equal(c.requests[1].data.inventoryStock[0].quantity,9);
});
test('offline y falla de servicio conservan criterio y saldo; al reconectar llegan sin duplicados',async()=>{
 const c=await client({role:'owner',respond:(q,n,ctx,b)=>n===1?{ok:false,error:'Servicio temporalmente no disponible'}:b.sync(q)});
 await c.ctx.put('inventoryCriteria',{id:'item-test',name:'Guantes',updatedAt:date,syncState:'pending'});
 await c.ctx.put('inventoryStock',{id:'stock-test',itemId:'item-test',quantity:12,updatedAt:date,syncState:'pending'});
 c.ctx.navigator.onLine=false;assert.equal(await c.sync(),false);assert.equal(c.requests.length,0);
 c.ctx.navigator.onLine=true;assert.equal(await c.sync(),false);assert.equal((await c.ctx.all('inventoryStock'))[0].quantity,12);assert.equal((await c.ctx.all('inventoryCriteria'))[0].syncState,'pending');
 assert.equal(await c.sync(),true);assert.equal(await c.sync(),true);assert.equal(c.b.cloud().inventoryCriteria.length,1);assert.equal(c.b.plaza().data.inventoryStock[0].quantity,12);
});
test('el contador mantiene el número pendiente sin conexión, con error y durante el envío',async()=>{
 const c=await client(),badge={},doc=c.ctx.document;c.ctx.navigator.onLine=false;
 doc.querySelector=s=>s==='#adminSyncBadge'?badge:null;
 vm.runInContext(read('offline-navigation.js'),c.ctx);
 await c.ctx.put('inventoryCriteria',{id:'item',syncState:'pending'});await c.ctx.put('inventoryStock',{id:'stock',quantity:4,syncState:'pending'});
 await c.ctx.window.SKAdminSyncUI.refresh();assert.equal(badge.textContent,'2');assert.equal(badge.hidden,false);assert.match(badge.title,/sin conexión/);
 for(const state of ['error','syncing']){c.ctx.window.SKAdminSyncUI.setState(state);await c.ctx.window.SKAdminSyncUI.refresh();assert.equal(badge.textContent,'2');assert.equal(badge.hidden,false);}
});

test('Inicio muestra la causa de un fallo silencioso con cola vacía hasta confirmar el siguiente envío',async()=>{
 const c=await client({respond:(_request,attempt)=>({
  ok:true,notModified:true,updatedAt:date,
  ...(attempt===1?{}:{productionBalances:{protocol:'production-balances-v1',enabled:true,sampledAt:date,count:0,rows:[],removed:[]}})
 })});
 c.ctx.window.SKAdminAuth.isAdmin=()=>true;
 const issue={hidden:true,textContent:''},badge={};
 const nodes={'#adminSyncIssue':issue,'#syncStatus':c.status,'#adminSyncBadge':badge};
 c.ctx.document.querySelector=selector=>nodes[selector]||null;
 vm.runInContext(read('offline-navigation.js'),c.ctx);

 const background=c.sync();
 const manual=c.ctx.window.skSyncApi.sync({silent:false});
 assert.deepEqual(await Promise.all([background,manual]),[false,false]);
 await c.ctx.window.SKAdminSyncUI.refresh();
 assert.equal(c.requests.length,1);
 assert.equal(badge.textContent,'!');
 assert.equal(issue.hidden,false);
 assert.match(issue.textContent,/saldos de Producción/i);
 assert.match(issue.textContent,/Code\.gs/);

 const detail=issue.textContent;
 const retry=c.sync();
 assert.equal(issue.hidden,false);
 assert.equal(issue.textContent,detail);
 assert.equal(await retry,true);
 await c.ctx.window.SKAdminSyncUI.refresh();
 assert.equal(badge.textContent,'✓');
 assert.equal(issue.hidden,true);
});

test('sincronización general descarga saldos por lote, conserva ceros y elimina retirados sin tocar Plaza ni los ajustes pendientes',async()=>{
 let turn=0;const moment=n=>'2026-11-22T10:00:0'+n+'.000Z';
 const c=await client({respond:q=>{
  const versions=q.productionBalanceVersions;turn++;
  const common={ok:true,updatedAt:date,notModified:true,productionBalances:{protocol:'production-balances-v1',enabled:true,sampledAt:moment(turn),count:1,rows:[],removed:[]}};
  if(turn===1){assert.deepEqual(versions,[]);common.productionBalances.rows=[{itemId:'pin',quantity:0,updatedAt:'0|0'}];}
  if(turn===2){assert.deepEqual(versions,[['pin','0|0']]);common.productionBalances.rows=[{itemId:'pin',quantity:3,updatedAt:'1|3'}];}
  if(turn===3){common.productionBalances.count=0;common.productionBalances.removed=['pin'];}
  if(turn===4)delete common.productionBalances;
  return common;
 }});
 c.ctx.window.SKAdminAuth.isAdmin=()=>true;
 await c.ctx.put('inventoryStock',{id:'plaza-pin',itemId:'pin',quantity:12});
 assert.equal(await c.sync(),true);assert.equal((await c.ctx.all('productionQuantityCache')).find(row=>row.itemId==='pin').quantity,0);
 assert.equal(await c.sync(),true);assert.equal((await c.ctx.all('productionQuantityCache')).find(row=>row.itemId==='pin').quantity,3);
 await c.ctx.put('inventoryQuantityAdjustments',{id:['production','pin'],itemId:'pin',warehouse:'production',quantity:8,syncState:'pending'});
 assert.equal(await c.sync(),false);
 assert.equal((await c.ctx.all('productionQuantityCache')).some(row=>row.itemId==='pin'),false);
 assert.equal((await c.ctx.all('inventoryQuantityAdjustments')).length,1);
 assert.equal((await c.ctx.all('inventoryStock'))[0].quantity,12);
 await c.ctx.clearStore('inventoryQuantityAdjustments');assert.equal(await c.sync(),false);assert.match(c.status.textContent,/Saldos de Producción pendientes/);
 assert.equal(c.requests.length,4);
});

test('la base central reserva la eliminación al administrador y protege el historial en reintentos',()=>{
 const central=person('original',{syncState:'synced',pinHash:'test',plazaEnabled:true});
 const delivery={id:'delivery',recipientId:'original',recipientName:central.nombre};
 const initial={personal:[central],blendingDeliveries:[delivery]};
 const deletion=person('original',{deleted:true,nombre:'Edición desactualizada'});
 const request={data:{personal:[deletion]}};
 const limited=backend(initial,'assistant');
 assert.throws(()=>limited.sync(request),/Administrador/);
 assert.deepEqual(limited.cloud().personal,[central]);
 for(const role of ['admin','owner']){
  const b=backend(initial,role);
  b.sync(request);
  const [removed]=b.cloud().personal;
  assert.equal(removed.deleted,true);
  assert.equal(removed.nombre,central.nombre);
  assert.equal(removed.deletedBy,'test');
  assert.equal(removed.plazaEnabled,undefined);
  b.sync(request);
  b.sync({data:{personal:[person('original',{updatedAt:'2099-03-20T00:00:00Z'})]}});
  assert.deepEqual(b.cloud().personal,[removed]);
  b.sync({data:{personal:[person('new-id')]}});
  assert.deepEqual(b.cloud().personal.filter(p=>!p.deleted).map(p=>p.id),['new-id']);
  assert.deepEqual(b.cloud().blendingDeliveries,[delivery]);
 }
});

test('una eliminación espera al administrador o al servidor actualizado y permite sincronizar otras fichas',async()=>{
 for(const admin of [false,true]){
  const c=await client({respond(q,n,ctx,b){
   if(q.action==='syncPersonDeletion')return {ok:false,error:'Solicitud no válida'};
   assert.ok(!q.data.personal.some(row=>row.deleted));return b.sync(q);
  }});
  c.ctx.window.SKAdminAuth.isAdmin=()=>admin;
  await c.raw(person('deleted',{deleted:true}));
  await c.raw(person('other',{documento:'TEST-2'}));
  assert.equal(await c.sync(),false);
  assert.equal((await c.rows()).find(p=>p.id==='deleted').syncState,'pending');
  assert.equal(c.b.cloud().personal[0].id,'other');
  assert.equal(c.requests.some(q=>q.action==='syncPersonDeletion'),admin);
  assert.match(c.status.textContent,admin?/Apps Script/:/administrador/);
 }
});

test('una ficha activa en la respuesta no confirma su eliminación',async()=>{
 const c=await client({role:'admin',respond:()=>({ok:true,data:{personal:[person('p',{syncState:'synced'})]}})});
 c.ctx.window.SKAdminAuth.isAdmin=()=>true;
 await c.raw(person('p',{deleted:true}));
 assert.equal(await c.sync(),false);
 assert.equal((await c.rows())[0].syncState,'pending');
});
