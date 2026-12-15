const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../history-client.js'),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const at='2026-12-13T12:00:00.000Z';
const event=(id,extra={})=>({series:'novelties',confirmed:true,row:{id,fechaNovedad:'2026-12-13',descripcion:'Prueba',...extra}});
const reply=(q,rows,total=rows.length)=>({ok:true,protocol:'history-v1',rows,total,offset:q.offset,hasMore:q.offset+rows.length<total,archivedAt:at});
function client(respond,local={}){
 let token='first',user={username:'admin',role:'admin'},ready=true;
 const calls=[],events=new Map(),navigator={onLine:true};
 const window={SKAdminAuth:{user:()=>user,token:()=>token,ready:()=>ready,isAdmin:()=>['admin','owner'].includes(user.role),canView:()=>ready,request:async(action,q)=>{calls.push({action,q:clone(q)});return respond(q,calls.length,action);}},addEventListener:(name,fn)=>events.set(name,fn)};
 const ctx=vm.createContext({window,navigator,console,URL,Intl,Date,Blob,setTimeout,document:{},all:async name=>clone(local[name]||[]),put:()=>{throw new Error('No se debe escribir el historial SQL');}});
 vm.runInContext(source,ctx);
 return {api:window.SKHistoryClient,calls,navigator,ctx,window,events,session:(value,name='admin')=>{token=value;user={...user,username:name}},logout:()=>{ready=false;},role:value=>{user={...user,role:value}}};
}
const q={warehouse:'plaza',series:['novelties']};
test('consulta paginada usa el protocolo y conserva la caché solo en la sesión y filtro actuales',async()=>{
 const c=client(query=>reply(query,[event(query.search||'one')]));
 const a=await c.api.page(q);a.rows[0].row.descripcion='Editada';
 assert.equal((await c.api.page(q)).rows[0].row.descripcion,'Prueba');assert.equal(c.calls.length,1);assert.equal(c.calls[0].action,'historyQueryV1');
 await c.api.page({...q,search:'otra'});assert.equal(c.calls.length,2);
 c.session('second','otro');await c.api.page(q);assert.equal(c.calls.length,3);
 c.role('assistant');await c.api.page(q);assert.equal(c.calls.length,4);
});
test('una lectura rechazada no llena la caché y puede reintentarse',async()=>{
 const c=client((query,n)=>n===1?{ok:true,protocol:'otro',rows:[]}:reply(query,[event('one')]));
 await assert.rejects(c.api.page(q),/historial completo/);assert.equal((await c.api.page(q)).total,1);assert.equal(c.calls.length,2);
});
test('exporta todas las páginas sin escribir registros históricos en IndexedDB',async()=>{
 const all=Array.from({length:451},(_,i)=>event('row-'+i)),progress=[];
 const c=client(query=>reply(query,all.slice(query.offset,query.offset+query.limit),all.length));
 const rows=await c.api.collect(q,(n,total)=>progress.push([n,total]));
 assert.equal(rows.length,451);assert.deepEqual(c.calls.map(call=>call.q.offset),[0,200,400]);assert.deepEqual(progress,[[200,451],[400,451],[451,451]]);
});
test('una falla entre páginas rechaza la exportación completa',async()=>{
 const c=client((query,n)=>{if(n===2)throw new Error('Sin conexión');return reply(query,Array.from({length:200},(_,i)=>event('row-'+i)),201);});
 await assert.rejects(c.api.collect(q),/Sin conexión/);assert.equal(c.calls.length,2);
});
test('un desplazamiento inconsistente, una página vacía con más datos o duplicados no se aceptan',async()=>{
 for(const build of [query=>({...reply(query,[event('a')]),offset:9}),query=>reply(query,[],1),query=>reply(query,[event('a'),event('a')],2)]){
  const c=client(build);await assert.rejects(c.api.page(q),/historial|página/);
 }
});
test('detecta movimientos de páginas o cambios del corte durante la exportación',async()=>{
 for(const kind of ['repeat','total','archive','revision']){
  const c=client((query,n)=>n===1?reply(query,Array.from({length:200},(_,i)=>event('row-'+i)),201):{
   ...reply(query,[event(kind==='repeat'?'row-0':'last')],kind==='total'?202:201),...(kind==='archive'?{archivedAt:'2026-12-13T13:00:00.000Z'}:{}),...(kind==='revision'?{revision:'new-content'}:{})});
  await assert.rejects(c.api.collect(q),/cambió|incompleta/);
 }
});
test('una respuesta tardía no cruza el cambio de usuario',async()=>{
 let resolve;const c=client(query=>new Promise(ok=>resolve=()=>ok(reply(query,[event('private')]))));
 const task=c.api.page(q);c.session('other','auxiliar');resolve();await assert.rejects(task,/consulta cambió/);
});
test('sin conexión conserva consultas locales recientes y pendientes, separadas de Producción',async()=>{
 const c=client(()=>{throw new Error('No debería enviar');},{novelties:[{id:'confirmed',assetId:'a',fechaNovedad:'2026-12-11',syncState:'synced'},{id:'pending',assetId:'a',fechaNovedad:'2026-12-13',syncState:'pending'},{id:'deleted',deleted:true}]});
 c.navigator.onLine=false;
 await assert.rejects(c.api.page(q),/Sin conexión/);
 const local=await c.api.localPage({...q,assetId:'a',from:'2026-12-12'},{pendingOnly:true});assert.equal(local.total,1);assert.equal(local.rows[0].row.id,'pending');
 assert.equal((await c.api.localPage({...q,warehouse:'produccion'})).total,0);assert.equal(c.calls.length,0);
});
test('un corte nuevo invalida la caché; metadata atrasada no revive el corte anterior',async()=>{
 const c=client(query=>reply(query,[event('one')]));
 const state={version:1,epoch:1,compactedAt:at,cutoffAt:'2026-12-06T12:00:00.000Z'};
 assert.equal(c.api.applyState(state,[{id:'doc',consecutivo:80}]),true);await c.api.page(q);
 assert.equal(c.api.applyState({...state,epoch:2}),true);await c.api.page(q);assert.equal(c.calls.length,2);
 assert.equal(c.api.applyState(state),false);assert.equal(c.api.state().epoch,2);assert.equal(c.api.documentIndex()[0].consecutivo,80);
});
test('CSV mantiene ceros, escapa fórmulas y desglosa las filas del inventario',()=>{
 const c=client(()=>{}),text=c.api.csv([event('one',{quantity:0,notes:'=SUM(A1:A2)'}),{series:'warehouseInventories',row:{id:'inv',recordedAt:at,rows:[{itemId:'pin',expected:4,physical:0,difference:-4}]}}]);
 assert.match(text,/"0"/);assert.match(text,/"'=SUM\(A1:A2\)"/);assert.match(text,/Detalle de inventario/);assert.match(text,/Diferencia: -4/);
});
test('la ficha materializada conserva su estado aunque el historial reciente sea incompleto',()=>{
 const c=client(()=>{});c.ctx.document.addEventListener=()=>{};c.window.SKAssetHistory=require('../asset-history.js');
 c.api.applyState({version:1,epoch:1,compactedAt:at,cutoffAt:'2026-12-06T12:00:00.000Z'});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../asset-history-ui.js'),'utf8'),c.ctx);
 const asset={id:'a',estado:'En reparación',ubicacion:'Taller',asignadaId:'person',areaAsignada:'Producción',descripcionNovedad:'Estado central'};
 const projected=c.window.SKAssetHistoryUI.project(asset,{personal:[{id:'person',nombre:'Persona vigente'}],blendingIncomes:[{id:'old',assetId:'a',createdAt:'2020-01-01T12:00:00Z',receivedState:'Operativo/a'}]});
 assert.deepEqual(clone(projected.asset),asset);assert.equal(projected.assigned.name,'Persona vigente');assert.equal(projected.events.length,1);
});
test('última novedad combina la ficha compactada con eventos vigentes por fecha efectiva',()=>{
 const c=client(()=>{throw new Error('La lista debe funcionar sin conexión')});c.navigator.onLine=false;
 c.ctx.document.addEventListener=()=>{};c.window.SKAssetHistory=require('../asset-history.js');
 c.api.applyState({version:1,epoch:1,compactedAt:at,cutoffAt:'2026-12-06T12:00:00.000Z'});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../asset-history-ui.js'),'utf8'),c.ctx);
 const ui=c.window.SKAssetHistoryUI;
 const latest=(asset,data={})=>clone(ui.latestNovelty(ui.project({id:'a',...asset},data)));
 const ficha={currentNoveltyId:'archived',fechaNovedad:'2026-12-12',horaNovedad:'08:30',descripcionNovedad:'Revista'};
 const old={id:'old',assetId:'a',descripcion:'Anterior',fechaNovedad:'2026-12-10',horaNovedad:'08:00',updatedAt:'2026-12-15T19:00:00Z'};
 const pending={...old,id:'pending',descripcion:'Visita',fechaNovedad:'2026-12-13',syncState:'pending'};
 const summary={date:'2026-12-12',time:'08:30',title:'Revista'};
 assert.deepEqual(latest(ficha,{novelties:[old]}),summary);
 assert.deepEqual(latest(ficha,{novelties:[{...pending,historyOnly:true}]}),summary);
 assert.deepEqual(latest(ficha,{novelties:[old,pending]}),{date:'2026-12-13',time:'08:00',title:'Visita'});
 for(const flags of [{reversed:true},{deleted:true},{syncRejected:true},{status:'rejected'},{syncState:'conflict'}]){
  assert.deepEqual(latest(ficha,{novelties:[{...pending,...flags}]}),summary);
 }
 const income={id:'in',assetId:'a',createdAt:'2026-12-15T03:45:00Z'};
 assert.deepEqual(latest(ficha,{blendingIncomes:[income]}),{date:'2026-12-14',time:'22:45',title:'Ingreso a bodega'});
 assert.deepEqual(latest(ficha,{blendingIncomes:[{...income,reversalOf:'original'}]}),summary);
 assert.deepEqual(latest({descripcionNovedad:'Revisión sin fecha'}),{date:'',time:'',title:'Revisión sin fecha'});
 assert.deepEqual(latest({descripcionNovedad:'Revisión sin fecha'},{novelties:[pending]}),{date:'2026-12-13',time:'08:00',title:'Visita'});
 assert.deepEqual(latest({},{novelties:[{...old,horaNovedad:''}]}),{date:'2026-12-10',time:'',title:'Anterior'});
 assert.deepEqual(latest({},{novelties:[{...old,historyOnly:true}]}),{date:'2026-12-10',time:'08:00',title:'Anterior'});
 assert.equal(latest({},{}),null);assert.equal(c.calls.length,0);
});
test('con servidor anterior Producción conserva la consulta completa en memoria y avisa de la actualización',async()=>{
 const records=Array.from({length:231},(_,i)=>({id:'legacy-'+i,date:'2026-12-13',timestamp:at,type:i%2?'Ingreso':'Consumo',item:'Repuesto',quantity:1}));
 const c=client((query,n,action)=>{
  if(action==='historyQueryV1')throw new Error('Solicitud no válida');
  assert.equal(action,'adminProductionMovements');return {ok:true,rows:records.slice(query.offset,query.offset+100),more:query.offset+100<records.length};
 });
 const query={warehouse:'produccion',series:['consumptions'],from:'2026-12-01',to:'2026-12-13'};
 const result=await c.api.page(query);assert.equal(result.source,'legacy');assert.equal(result.total,116);
 assert.equal((await c.api.collect(query)).length,116);assert.equal(c.calls.filter(row=>row.action==='adminProductionMovements').length,6);
 assert.equal(c.api.productionRow(result.rows[0]).item,'Repuesto');
});
test('con corte activo nunca sustituye SQL por un subconjunto operativo; informa el servicio pendiente',async()=>{
 const c=client(()=>{throw new Error('Instala el módulo de historial en el servicio central.');});
 c.api.applyState({version:1,epoch:1,compactedAt:at,cutoffAt:'2026-12-06T12:00:00.000Z'});
 await assert.rejects(c.api.page({warehouse:'produccion',series:['consumptions'],from:'2026-12-01',to:'2026-12-13'}),/Actualiza el servicio central/);
 assert.equal(c.calls.length,1);
});
test('las acciones usan solo el original seleccionado confirmado sin guardarlo como una fila local',async()=>{
 const selected={id:'archived',assetId:'a',descripcion:'Anterior',updatedAt:at};
 const c=client(query=>reply(query,[{series:'novelties',row:selected,confirmed:true}]));
 const edits=[];c.window.SKNoveltyEdit={open:async(id,row)=>edits.push({id,row:clone(row)})};
 await c.api.act({...q,id:selected.id},'edit');assert.equal(edits.length,1);assert.equal(edits[0].row.syncState,'synced');assert.equal(edits[0].row.id,selected.id);
 c.role('assistant');await assert.rejects(c.api.act({...q,id:selected.id},'edit'),/no permite/);assert.equal(edits.length,1);
});
test('el archivo muestra rechazo e incertidumbre sin habilitar acciones ni convertir filas en confirmadas',async()=>{
 for(const extra of [{confirmed:false,row:{}},{confirmed:false,row:{syncState:'pending'}},{confirmed:false,row:{syncRejected:true}}]){
  const entry={...event('archived'),confirmed:extra.confirmed,row:{...event('archived').row,...extra.row}};
  const c=client(query=>reply(query,[entry]));let opened=false;c.window.SKNoveltyEdit={open:()=>{opened=true}};
  assert.equal(c.api.actions(entry,'plaza').length,0);assert.notEqual(c.api.describe(entry).confirmation,'Confirmado');
  await assert.rejects(c.api.act({...q,id:'archived'},'edit'),/no permite/);assert.equal(opened,false);
  await assert.rejects(c.api.record({...q,id:'archived'}),/no está confirmado/);
  assert.doesNotMatch(c.api.csv([entry]),/"Confirmado"/);
 }
});
test('un documento del archivo conserva la entrada al editor y la reversión queda restringida a movimientos válidos',async()=>{
 const doc={series:'actas',confirmed:true,row:{id:'document',tipo:'ACTA',consecutivo:8}};
 const c=client(query=>reply(query,[doc])),opened=[];c.window.SKActasAdmin={edit:async(id,row)=>opened.push(row)};
 await c.api.act({warehouse:'plaza',series:['actas'],id:'document'},'document');assert.equal(opened.length,1);assert.equal(opened[0].consecutivo,8);
 const movement={series:'blendingDeliveries',confirmed:true,row:{id:'delivery',quantity:1}};
 assert.equal(c.api.actions(movement,'plaza')[0].id,'movement');assert.equal(c.api.actions({...movement,row:{...movement.row,assetId:'fixed'}},'plaza').length,0);assert.equal(c.api.actions(movement,'produccion').length,0);
});
test('una transferencia del 13 importada el 15 muestra su fecha original sin cambiar los datos operativos',()=>{
 const c=client(()=>{});
 for(const link of [{kind:'transfer_in'},{kind:'income',sourceDeliveryId:'delivery-original'}])for(const sourceCreatedAt of ['2026-12-14T03:30:00Z','2026-12-13T03:30:00']){
  const row=Object.freeze({id:'transfer',...link,sourceCreatedAt,fechaISO:'2026-12-15',createdAt:'2026-12-15T12:00:00Z',quantity:4,balanceAfter:19});
  const before=clone(row),entry={series:'warehouseMovements',confirmed:true,row};
  assert.equal(c.api.describe(entry).date,'2026-12-13');assert.equal(c.api.productionRow(entry).date,'2026-12-13');assert.match(c.api.csv([entry]),/"2026-12-13"/);
  assert.deepEqual(row,before);
 }
 const ordinary={series:'incomes',confirmed:true,row:{id:'income',kind:'income',sourceCreatedAt:'2026-12-13T12:00:00Z',fechaISO:'2026-12-15',quantity:4}};
 assert.equal(c.api.describe(ordinary).date,'2026-12-15');
});
