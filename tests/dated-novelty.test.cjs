const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const history=require('../asset-history.js');
const read=name=>readFileSync(path.join(__dirname,'..',name),'utf8');
const source=read('backend/apps-script/Code.gs');
const copy=value=>JSON.parse(JSON.stringify(value));
const yt={id:'yt',clase:'YT',serial:'YT-test',fechaNovedad:'2026-11-15',horaNovedad:'09:30',descripcionNovedad:'Reparada',estado:'Operativo/a',ubicacion:'Socavón',nombreResponsable:'Luis',areaAsignada:'',updatedAt:'2026-11-15T15:00:00Z'};
function event(id,day,time,details={}){
 return {id,assetId:yt.id,datedNovelty:true,fechaNovedad:day,horaNovedad:time,descripcion:'Revista física',
  syncState:'pending',createdAt:'2026-11-21T18:00:00Z',updatedAt:'2026-11-21T18:00:00Z',...details};
}
function service(extra={}){
 let cloud={assets:[copy(yt)],novelties:[],...extra};
 const api=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
 vm.runInContext(source,api);
 Object.assign(api,{findFile_:()=> 'file',readFile_:()=>copy(cloud),writeFile_:(_,data)=>cloud=copy(data),json_:copy});
 return {get:()=>cloud,edit:(request,role='admin')=>api.adminEditNovelty_(copy(request),{role,username:'editor',name:'Ana'}),sync:(rows,role='owner',assets=[],username='test')=>api.adminSyncAuthorized_(copy({novelties:rows,assets}),'',{username,role})};
}
test('el navegador y el servicio ejecutan el mismo cálculo de la ficha',()=>{
 const module=read('asset-history.js').split('function createAssetHistory()')[1].split('\nif(typeof module')[0].trim();
 assert.equal(source.split('function createAssetHistory()').at(-1).trim(),module);
});
for(const role of ['owner','admin','assistant'])test(role+' conserva toda la ficha en fechas anteriores y empates, incluidos los campos vacíos',()=>{
 const server=service();
 const older=event('old','2026-11-10','23:59',{estado:'Averiado/a',ubicacion:'Taller',areaAsignada:'Producción'});
 const tie=event('tie','2026-11-15','09:30',{estado:'Extraviado/a',areaAsignada:'Producción'});
 const earlierToday=event('early','2026-11-15','09:29',{estado:'Averiado/a'});
 server.sync([older,tie,earlierToday],role);
 assert.deepEqual(server.get().assets[0],yt);
 const result=history.project(server.get().assets[0],server.get());
 assert.equal(result.asset.areaAsignada,'');assert.equal(result.asset.ubicacion,'Socavón');assert.equal(result.asset.descripcionNovedad,'Reparada');
 assert.equal(result.events.length,3);assert.ok(server.get().novelties.every(row=>row.historyOnly));
 const newer=event('new','2026-11-15','09:31',{estado:'En reparación',ubicacion:' ',areaAsignada:'',bodegueroNombre:'Ana'});
 server.sync([newer],role);server.sync([newer],role);
 const latest=server.get().assets[0];
 assert.equal(latest.estado,'En reparación');assert.equal(latest.ubicacion,'Socavón');assert.equal(latest.nombreResponsable,'Luis');assert.equal(latest.nombreBodeguero,'Ana');
 assert.equal(latest.horaNovedad,'09:31');assert.equal(server.get().novelties.length,4);
});
test('dos dispositivos sin conexión: el segundo compara de nuevo y no reemplaza el evento vigente',()=>{
 const s=service();
 const older=event('out-of-order','2026-11-16','15:00',{estado:'Averiado/a',areaAsignada:'Área antigua'});
 const later=event('latest','2026-11-17','01:00',{estado:'Operativo/a'});
 assert.equal(history.project(yt,{novelties:[older]}).asset.estado,'Averiado/a');
 s.sync([later],'assistant');s.sync([older],'admin');
 assert.equal(s.get().assets[0].estado,'Operativo/a');assert.equal(s.get().assets[0].areaAsignada,'');
 assert.equal(s.get().novelties.find(row=>row.id===older.id).historyOnly,true);
});
test('la fecha visible de Plaza y la de una novedad anterior a esta versión protegen la ficha',()=>{
 for(const extra of [{blendingIncomes:[{assetId:yt.id,id:'income',createdAt:'2026-11-18T15:30:05Z'}]},
   {novelties:[{assetId:yt.id,id:'legacy',descripcion:'Revisión',fechaNovedad:'2026-11-18',horaNovedad:'10:30'}]}]){
  const s=service(extra),tied=event('old','2026-11-18','10:30',{estado:'Averiado/a'});
  s.sync([tied]);assert.deepEqual(s.get().assets[0],yt);assert.equal(s.get().novelties.at(-1).historyOnly,true);
 }
});
test('la primera novedad fecha una ficha sin novedad previa y no inventa datos',()=>{
 const a={id:'yt',estado:'Operativo/a',updatedAt:'2026-11-21T18:00:00Z'};
 const s=service({assets:[a]});s.sync([event('first','2020-01-10','03:00')]);
 const result=s.get().assets[0];assert.equal(result.fechaNovedad,'2020-01-10');assert.equal(result.estado,'Operativo/a');assert.equal(result.ubicacion,undefined);
});
test('las copias antiguas de ficha que acompañan novedades retroactivas tampoco modifican su estado',()=>{
 const s=service(),old=event('legacy','2026-11-10','23:59',{estado:'Averiado/a',ubicacion:'Taller'});delete old.datedNovelty;
 s.sync([old],'assistant',[{...yt,estado:old.estado,ubicacion:old.ubicacion,updatedAt:old.updatedAt,syncState:'pending'}]);
 assert.equal(s.get().assets[0].estado,yt.estado);assert.equal(s.get().assets[0].ubicacion,yt.ubicacion);assert.equal(s.get().novelties[0].historyOnly,true);
});
test('guardar desde el formulario sin conexión conserva los empates, los vacíos y los cambios entre pestañas',async()=>{
 const {IDBFactory}=require('fake-indexeddb'),indexedDB=new IDBFactory();
 const form={querySelector:()=>null,reset(){}},status={},alerts=[];
 async function tab(){
  const window={SKAssetHistory:history,SKAdminAuth:{canView:()=>true},dispatchEvent(){}};
  const ctx=vm.createContext({window,indexedDB,document:{querySelector:()=>status},Event:class{},alert:m=>alerts.push(m)});
  vm.runInContext(read('app.js').split('const PARTS=')[0],ctx);await ctx.openDB();
  Object.assign(ctx,{refresh:async()=>{},update:async()=>{},saving:false,selectedAsset:null,noveltyText:x=>x,requiresActa:()=>false,isRetiredState:()=>false,isVisorChange:()=>false});
  const src=read('novelty-form.js');
  vm.runInContext(src.slice(src.indexOf('async function save(event)'),src.indexOf('\nfunction installAssetPicker')),ctx);
  const save=async row=>{
   ctx.FormData=class{entries(){return Object.entries(row)}};ctx.mark=()=>({id:row.id,createdAt:row.createdAt,updatedAt:row.updatedAt,syncState:'pending'});
   await ctx.save({preventDefault(){},target:form});assert.deepEqual(alerts,[]);
  };
  return {ctx,save};
 }
 const a=await tab(),b=await tab();await a.ctx.put('assets',{...yt,syncState:'synced'});
 await a.save(event('past','2026-11-14','23:59',{estado:'Averiado/a',areaAsignada:'Taller'}));
 assert.match(status.textContent,/solo en el historial/);
 await a.save(event('current','2026-11-15','09:31',{estado:'En reparación',ubicacion:'',areaAsignada:''}));
 await b.save(event('tie','2026-11-15','09:31',{estado:'Extraviado/a',areaAsignada:'Otra'}));
 const [visible]=await b.ctx.all('assets');assert.equal(visible.estado,'En reparación');assert.equal(visible.ubicacion,'Socavón');assert.equal(visible.areaAsignada,'');
 const rows=await b.ctx.all('novelties');
 assert.equal(rows.length,3);assert.equal(rows.find(r=>r.id==='tie').historyOnly,true);assert.equal('ubicacion' in rows.find(r=>r.id==='current'),false);
 const saved=(await a.ctx.storedRows('assets'))[0];assert.equal(saved.estado,yt.estado);assert.equal(saved.syncState,'synced');
 await b.ctx.put('assets',{...visible,observaciones:'Edición independiente',syncState:'pending'});
 const [rawEdit]=await a.ctx.storedRows('assets');assert.equal(rawEdit.estado,yt.estado);assert.equal(rawEdit.observaciones,'Edición independiente');
 assert.equal((await b.ctx.all('assets'))[0].estado,'En reparación');
});

function cancel(row,kind='revert',id='undo-'+row.id){
 return {...copy(row),updatedAt:'2026-11-21T20:00:00Z',syncState:'pending',
  noveltyAction:{id,kind,status:'pending',requestedAt:'2026-11-21T20:00:00Z'}};
}
for(const kind of ['revert','delete'])test(kind+' restaura todos los campos informados y el evento anterior en una sola sincronización',()=>{
 const initial={...yt,estadoVisor:'Azul',documentoResponsable:'100',nombreBodeguero:'Ana',documentoBodeguero:'200'};
 const s=service({assets:[initial]});
 s.sync([event('wrong-date','2026-11-21','12:00',{estado:'Averiado/a',ubicacion:'Taller',areaAsignada:'Producción',responsableNombre:'Otro',documentoResponsable:'300',bodegueroNombre:'Otra',documentoBodeguero:'400'})]);
 const row=s.get().novelties[0];assert.equal(row.assetBefore.estado,'Operativo/a');assert.equal(row.assetAfter.estado,'Averiado/a');
 const action=cancel(row,kind);s.sync([action]);
 for(const field of ['fechaNovedad','horaNovedad','descripcionNovedad','estado','ubicacion','areaAsignada','nombreResponsable','documentoResponsable','nombreBodeguero','documentoBodeguero','estadoVisor'])
  assert.equal(s.get().assets[0][field],initial[field],field);
 assert.equal(s.get().novelties[0][kind==='delete'?'deleted':'reversed'],true);
 const restored=history.project(s.get().assets[0],s.get()).asset;assert.equal(restored.estado,'Operativo/a');assert.equal(restored.fechaNovedad,yt.fechaNovedad);
 const after=copy(s.get().assets[0]);s.sync([action]);assert.deepEqual(s.get().assets[0],after);
 s.sync([{...row,updatedAt:'2030-01-01T00:00:00Z',syncState:'pending'}]);
 assert.equal(s.get().novelties[0][kind==='delete'?'deleted':'reversed'],true);
});
test('revertir una novedad anterior conserva los datos expresos de una posterior; al revertir ambas recupera la ficha original',()=>{
 const s=service();
 s.sync([event('a','2026-11-16','10:00',{estado:'Averiado/a',ubicacion:'Taller',areaAsignada:'Producción'})]);
 s.sync([event('b','2026-11-17','10:00',{estado:'Averiado/a',responsableNombre:'Pedro'})]);
 s.sync([cancel(s.get().novelties.find(r=>r.id==='a'))]);
 assert.equal(s.get().assets[0].estado,'Averiado/a');assert.equal(s.get().assets[0].ubicacion,'Socavón');
 assert.equal(s.get().assets[0].nombreResponsable,'Pedro');assert.equal(s.get().assets[0].fechaNovedad,'2026-11-17');
 s.sync([cancel(s.get().novelties.find(r=>r.id==='b'))]);
 const current=s.get().assets[0];assert.equal(current.estado,yt.estado);assert.equal(current.ubicacion,yt.ubicacion);
 assert.equal(current.areaAsignada,yt.areaAsignada);assert.equal(current.nombreResponsable,yt.nombreResponsable);
 assert.equal(current.fechaNovedad,yt.fechaNovedad);
});
test('eliminar después de revertir conserva la ficha restaurada y oculta el registro',()=>{
 const s=service();s.sync([event('a','2026-11-16','10:00',{estado:'Averiado/a'})]);
 s.sync([cancel(s.get().novelties[0])]);const restored=copy(s.get().assets[0]);
 s.sync([cancel(s.get().novelties[0],'delete','delete-a')]);
 assert.deepEqual(s.get().assets[0],restored);assert.equal(history.timeline(s.get(),yt.id).length,0);
});
test('una novedad histórica se puede eliminar sin mover la ficha y una posterior de Plaza conserva su ubicación',()=>{
 const s=service();s.sync([event('old','2020-11-16','10:00',{estado:'Averiado/a'})]);
 s.sync([cancel(s.get().novelties[0],'delete')]);assert.deepEqual(s.get().assets[0],yt);
 s.sync([event('wrong','2026-11-16','10:00',{estado:'Averiado/a',ubicacion:'Taller'})]);
 s.get().blendingIncomes=[{id:'income',assetId:yt.id,createdAt:'2026-11-17T12:00:00Z'}];
 s.get().assets[0].ubicacion='Bodega de Superficie';
 s.sync([cancel(s.get().novelties.find(r=>r.id==='wrong'))]);
 const current=history.project(s.get().assets[0],s.get()).asset;
 assert.equal(current.estado,yt.estado);assert.equal(current.ubicacion,'Bodega de Superficie');assert.equal(current.fechaNovedad,'2026-11-17');
});
test('los registros antiguos sin copia de la ficha recuperan los valores conocidos de la novedad anterior',()=>{
 const previous={...event('before','2026-11-10','10:00',{estado:'Operativo/a',ubicacion:'Socavón',responsableNombre:'Luis'}),datedNovelty:false,syncState:'synced'};
 const bad={...event('wrong','2026-11-21','10:00',{estado:'Averiado/a',ubicacion:'Taller',responsableNombre:'Pedro'}),datedNovelty:false,syncState:'synced'};
 const s=service({novelties:[previous,bad],assets:[{...yt,estado:'Averiado/a',ubicacion:'Taller',nombreResponsable:'Pedro',fechaNovedad:'2026-11-21',horaNovedad:'10:00',descripcionNovedad:'Revista física'}]});
 s.sync([cancel(bad)]);
 const current=history.project(s.get().assets[0],s.get()).asset;
 assert.equal(current.estado,'Operativo/a');assert.equal(current.ubicacion,'Socavón');assert.equal(current.nombreResponsable,'Luis');assert.equal(current.fechaNovedad,'2026-11-10');
});
test('un auxiliar no puede revertir ni eliminar y una acción cancelada aún sin enviar nunca modifica la ficha central',()=>{
 const s=service(),row=event('offline','2026-11-21','12:00',{estado:'Averiado/a'});
 assert.throws(()=>s.sync([cancel(row)],'assistant'),/Administrador/);assert.equal(s.get().novelties.length,0);
 s.sync([cancel(row)]);assert.deepEqual(s.get().assets[0],yt);assert.equal(s.get().novelties[0].reversed,true);
});
async function localReversals(){
 const {IDBFactory}=require('fake-indexeddb'),{webcrypto}=require('node:crypto'),status={};
 const window={SKAssetHistory:history,SKAdminAuth:{isAdmin:()=>true,user:()=>({username:'test'})},addEventListener(){},dispatchEvent(){}};
 const ctx=vm.createContext({window,indexedDB:new IDBFactory(),crypto:webcrypto,confirm:()=>true,alert:message=>{throw new Error(message)},
  document:{querySelector:()=>status,addEventListener(){}},Event:class{},refresh:async()=>{}});
 vm.runInContext(read('app.js').split('const PARTS=')[0],ctx);await ctx.openDB();
 vm.runInContext(read('asset-history-ui.js'),ctx);
 return {ctx,ui:window.SKAssetHistoryUI,status,db:vm.runInContext('db',ctx)};
}
test('revertir una novedad local y eliminarla después corrige la ficha visible sin enviar una copia de activo',async()=>{
 const c=await localReversals();await c.ctx.put('assets',{...yt,syncState:'synced'});
 const first=event('local','2026-11-21','12:00',{estado:'Averiado/a'});
 await c.ctx.put('novelties',first);assert.equal((await c.ctx.all('assets'))[0].estado,'Averiado/a');
 await c.ui.changeNovelty(first.id,'revert');assert.equal((await c.ctx.all('assets'))[0].estado,yt.estado);
 assert.equal((await c.ctx.all('novelties'))[0].reversed,true);assert.equal((await c.ctx.storedRows('assets'))[0].syncState,'synced');
 await c.ui.changeNovelty(first.id,'delete');assert.equal((await c.ctx.all('novelties'))[0].deleted,true);
 assert.equal((await c.ctx.all('assets'))[0].estado,yt.estado);assert.match(c.status.textContent,/eliminada/);
});
test('reversión local de un registro confirmado restaura los campos y tolera la doble proyección de la consulta',async()=>{
 const s=service();s.sync([event('saved','2026-11-21','12:00',{estado:'Averiado/a',ubicacion:'Taller'})]);
 const c=await localReversals();await c.ctx.put('assets',s.get().assets[0]);await c.ctx.put('novelties',s.get().novelties[0]);
 await c.ui.changeNovelty('saved','revert');
 const [current]=await c.ctx.all('assets'),data={novelties:await c.ctx.all('novelties')};
 assert.equal(current.estado,yt.estado);assert.equal(current.ubicacion,yt.ubicacion);
 assert.equal(history.project(current,data).asset.estado,yt.estado);
 s.sync(data.novelties);assert.equal(s.get().assets[0].estado,yt.estado);
});
test('revertir una novedad seleccionada del archivo encola solo esa acción sin cargar las demás',async()=>{
 const s=service();s.sync([event('archived','2026-11-21','12:00',{estado:'Averiado/a'})]);
 const original=s.get().novelties[0],c=await localReversals();await c.ctx.put('assets',s.get().assets[0]);
 assert.equal((await c.ctx.all('novelties')).length,0);
 await c.ui.changeNovelty(original.id,'revert',original);
 const [pending]=await c.ctx.all('novelties');assert.equal(pending.id,original.id);assert.equal(pending.syncState,'pending');assert.equal(pending.noveltyAction.localOnly,false);
 assert.equal((await c.ctx.all('assets'))[0].estado,yt.estado);
 await assert.rejects(c.ui.changeNovelty(original.id,'delete',original),/cambios pendientes/);
});
test('una confirmación cancelada o una transacción fallida no altera el registro ni su efecto',async()=>{
 const c=await localReversals();await c.ctx.put('assets',{...yt,syncState:'synced'});await c.ctx.put('novelties',event('a','2026-11-21','12:00',{estado:'Averiado/a'}));
 c.ctx.confirm=()=>false;assert.equal(await c.ui.changeNovelty('a','delete'),false);assert.equal((await c.ctx.all('novelties'))[0].deleted,undefined);
 c.ctx.confirm=()=>true;
 const transaction=c.db.transaction.bind(c.db);
 c.db.transaction=(...args)=>{
  const tx=transaction(...args);if(args[1]==='readwrite'){const table=tx.objectStore('novelties'),put=table.put.bind(table);table.put=row=>{const result=put(row);tx.abort();return result;};}return tx;
 };
 await assert.rejects(c.ui.changeNovelty('a','revert'));c.db.transaction=transaction;
 assert.equal((await c.ctx.all('novelties'))[0].reversed,undefined);assert.equal((await c.ctx.all('assets'))[0].estado,'Averiado/a');
});
test('la respuesta de un envío en curso mantiene la reversión local y usa la copia anterior confirmada',async()=>{
 const s=service(),a=event('a','2026-11-16','12:00',{estado:'Averiado/a'}),b=event('b','2026-11-17','12:00',{ubicacion:'Taller'});
 const c=await localReversals();await c.ctx.put('assets',{...yt,syncState:'synced'});await c.ctx.put('novelties',a);await c.ctx.put('novelties',b);
 await c.ui.changeNovelty('a','revert');s.sync([a,b]);
 await c.ctx.replaceStoreRows('assets',s.get().assets,[]);
 await c.ctx.replaceStoreRows('novelties',s.get().novelties,[a,b]);
 assert.equal((await c.ctx.all('novelties')).find(row=>row.id==='a').noveltyAction.localOnly,false);
 assert.equal((await c.ctx.all('assets'))[0].estado,yt.estado);assert.equal((await c.ctx.all('assets'))[0].ubicacion,'Taller');
});
test('al revertir después un movimiento de Plaza tampoco reaparece la novedad anulada',()=>{
 const s=service();s.sync([event('wrong','2026-11-16','10:00',{estado:'Averiado/a',ubicacion:'Taller',responsableNombre:'Pedro'})]);
 s.get().blendingIncomes=[{id:'later',assetId:yt.id,createdAt:'2026-11-17T15:00:00Z',broughtByName:'Juan'}];
 s.get().assets[0].ubicacion='Bodega de Superficie';
 s.sync([cancel(s.get().novelties[0])]);
 assert.equal(history.project(s.get().assets[0],s.get()).asset.nombreResponsable,'Juan');
 s.get().blendingIncomes[0].reversed=true;
 const result=history.project(s.get().assets[0],s.get()).asset;
 assert.equal(result.fechaNovedad,yt.fechaNovedad);assert.equal(result.nombreResponsable,yt.nombreResponsable);
});
test('revertir la fecha equivocada y registrar la correcta en el mismo envío aplica la fecha corregida',()=>{
 const s=service();s.sync([event('incorrecta','2026-11-21','12:00',{estado:'Averiado/a',ubicacion:'Taller'})]);
 const revert=cancel(s.get().novelties[0]),correct=event('correcta','2026-11-16','08:00',{estado:'Averiado/a'});
 s.sync([correct,revert]);
 const current=s.get().assets[0];
 assert.equal(current.fechaNovedad,'2026-11-16');assert.equal(current.horaNovedad,'08:00');
 assert.equal(current.estado,'Averiado/a');assert.equal(current.ubicacion,yt.ubicacion);
 assert.equal(s.get().novelties.find(row=>row.id==='correcta').historyOnly,false);
});

test('la baja fija ubicación y disponibilidad, admite reversión y respeta la fecha de una novedad antigua',()=>{
 const s=service();
 for(const state of ['Dada de baja','Dado de baja','Dado/a de baja']){
  assert.equal(history.operationStatus({estado:state}), 'No');
  assert.equal(history.project({estado:state,ubicacion:'Taller'},{}).asset.ubicacion,'Desechado/a');
 }
 s.sync([event('past','2026-11-12','08:00',{descripcion:'Dada de baja'})]);
 assert.equal(s.get().assets[0].estado,yt.estado);
 s.sync([event('retired','2026-11-16','11:00',{descripcion:'Dado de baja',ubicacion:'Taller',estado:'Operativo/a'})]);
 const current=s.get().assets[0];
 assert.equal(current.ubicacion,'Desechado/a');assert.equal(current.disponibleEntrega,'No');
 s.sync([], 'owner',[{...yt,assetDetailsOnly:true,serial:'SN-nuevo',syncState:'pending',updatedAt:new Date(Date.parse(current.updatedAt)+1000).toISOString()}]);
 const edited=s.get().assets[0];assert.equal(edited.serial,'SN-nuevo');assert.equal(edited.currentNoveltyId,'retired');assert.equal(edited.ubicacion,'Desechado/a');assert.equal(edited.disponibleEntrega,'No');
 assert.equal(edited.assetDetailsOnly,undefined);
 s.sync([cancel(s.get().novelties.find(row=>row.id==='retired'))]);
 assert.equal(s.get().assets[0].estado,yt.estado);assert.equal(s.get().assets[0].ubicacion,yt.ubicacion);assert.equal(s.get().assets[0].disponibleEntrega,'Sí');
});

test('eliminar y registrar la misma novedad al mismo minuto conserva solo la segunda en el historial',()=>{
 const s=service();
 const original=event('original','2026-11-18','08:00',{estado:'Averiado/a'});
 s.sync([original]);
 const deleted=cancel(s.get().novelties[0],'delete');
 const replacement={...original,id:'replacement'};
 for(const batch of [[replacement,deleted],[deleted,replacement]]){
  s.sync(batch);
  assert.deepEqual(history.timeline(s.get(),yt.id).map(e=>e.raw.id),['replacement']);
  assert.equal(s.get().assets[0].currentNoveltyId,'replacement');
  assert.equal(s.get().novelties.find(row=>row.id==='original').deleted,true);
 }
});

async function syncDevice(server,device,role,username='test'){
 const {ctx}=device,window=ctx.window;
 Object.assign(window.SKAdminAuth,{isAdmin:()=>role==='admin',user:()=>({username}),ready:()=>true,token:()=>role});
 window.SK_SYNC_CONFIG={apiUrl:'https://script.google.com/macros/s/test/exec'};
 window.writeSyncedSnapshot=async(data,sent)=>{
  for(const name of ['novelties','assets'])await ctx.replaceStoreRows(name,data[name],sent[name]);
 };
 const status={};
 ctx.document.querySelector=selector=>selector==='#syncStatus'?status:null;
 Object.assign(ctx,{navigator:{onLine:true},AbortController,setTimeout,clearTimeout,CustomEvent:class{},
  localStorage:{getItem:()=>null,setItem(){},removeItem(){}},seedParts:async()=>{},
  fetch:async(_,options)=>{
   const {data}=JSON.parse(options.body);
   try{return {ok:true,json:async()=>server.sync(data.novelties,role,data.assets,username)};}
   catch(error){return {ok:true,json:async()=>({ok:false,error:error.message})};}
  }});
 vm.runInContext(read('sync-api.js'),ctx);
 await window.skSyncApi.sync({silent:true});
 return status.textContent;
}

test('el funcionario sincroniza la novedad de reemplazo aunque su copia conserve la eliminada',async()=>{
 const s=service(),device=await localReversals(),old=event('original','2026-11-20','10:00');
 s.sync([old]);
 const staleAsset=copy(s.get().assets[0]);
 await device.ctx.put('assets',staleAsset);await device.ctx.put('novelties',s.get().novelties[0]);
 s.sync([cancel(s.get().novelties[0],'delete')],'admin');
 const newer={...old,id:'nueva',estado:'En reparación'};
 newer.historyOnly=!history.applyDatedNovelty(staleAsset,newer);
 assert.equal(newer.historyOnly,true);
 await device.ctx.put('novelties',newer);
 await syncDevice(s,device,'assistant');
 assert.equal(s.get().assets[0].currentNoveltyId,newer.id);
 assert.equal(s.get().novelties.find(row=>row.id===newer.id).historyOnly,false);
 assert.deepEqual(history.timeline({novelties:await device.ctx.all('novelties')}).map(entry=>[entry.raw.id,entry.pending]),[[newer.id,false]]);
 await syncDevice(s,device,'assistant');
 assert.equal(s.get().novelties.length,2);
});

test('una eliminación pendiente del administrador no bloquea novedades independientes del funcionario',async()=>{
 const other={...yt,id:'otro-activo',serial:'otro-serial'};
 const s=service({assets:[yt,other]}),device=await localReversals();
 s.sync([event('anterior','2026-11-20','10:00')]);
 for(const asset of s.get().assets)await device.ctx.put('assets',asset);
 await device.ctx.put('novelties',s.get().novelties[0]);
 await device.ui.changeNovelty('anterior','delete');
 const next=event('nueva','2026-11-21','10:01',{assetId:other.id});
 await device.ctx.put('novelties',next);
 await syncDevice(s,device,'assistant');
 assert.equal(s.get().novelties.find(row=>row.id===next.id)?.registeredBy,'test');
 assert.equal(s.get().novelties.find(row=>row.id==='anterior').deleted,undefined);
 assert.equal((await device.ctx.all('novelties')).find(row=>row.id==='anterior').syncState,'pending');
 await syncDevice(s,device,'admin');
 assert.equal(s.get().novelties.find(row=>row.id==='anterior').deleted,true);
});

for(const confirmer of ['assistant','admin'])test('una novedad offline conserva su autor en un equipo compartido al confirmarla como '+confirmer,async()=>{
 const s=service({assets:[yt,{...yt,id:'otra'}]}),device=await localReversals();
 for(const asset of s.get().assets)await device.ctx.put('assets',asset);
 const first=event('revista','2026-11-20','08:00',{registeredBy:'ana',responsableNombre:'Luis',documentoResponsable:'100'});
 const next=event('despues','2026-11-20','09:00',{registeredBy:'bea'});
 const independent=event('independiente','2026-11-20','10:00',{assetId:'otra',registeredBy:'bea'});
 for(const row of [next,first,independent])await device.ctx.put('novelties',row);
 const status=await syncDevice(s,device,'assistant','bea');
 assert.match(status,/2 registros pendientes.*ana/);
 assert.deepEqual(s.get().novelties.map(row=>[row.id,row.registeredBy]),[[independent.id,'bea']]);
 const pending=(await device.ctx.all('novelties')).filter(row=>row.syncState==='pending');
 assert.equal(pending.length,2);assert.equal(pending.find(row=>row.id===first.id).registeredBy,'ana');
 await syncDevice(s,device,confirmer,confirmer==='admin'?'jefe':'ana');
 await syncDevice(s,device,'assistant','bea');
 const saved=s.get().novelties.find(row=>row.id===first.id);
 assert.equal(saved.registeredBy,'ana');assert.equal(saved.responsableNombre,'Luis');assert.equal(saved.documentoResponsable,'100');
 const later=s.get().novelties.find(row=>row.id===next.id);
 assert.equal(later.registeredBy,'bea');assert.equal(later.assetBefore.currentNoveltyId,first.id);
 assert.equal((await device.ctx.all('novelties')).filter(row=>row.syncState==='pending').length,0);
});

test('un auxiliar recupera la confirmación perdida de la eliminación y luego envía la nueva novedad del mismo activo',async()=>{
 const s=service(),device=await localReversals();
 s.sync([event('borrada','2026-11-20','10:00')]);
 await device.ctx.put('assets',s.get().assets[0]);await device.ctx.put('novelties',s.get().novelties[0]);
 await device.ui.changeNovelty('borrada','delete');
 const [action]=await device.ctx.all('novelties');
 s.sync([action],'admin'); // La respuesta no llegó al dispositivo compartido.
 const next=event('nueva','2026-11-20','10:00');
 await device.ctx.put('novelties',next);
 await syncDevice(s,device,'assistant');
 const rows=await device.ctx.all('novelties');
 assert.equal(rows.find(row=>row.id===action.id).syncState,'synced');
 assert.equal(rows.find(row=>row.id===next.id).syncState,'pending');
 await syncDevice(s,device,'assistant');
 assert.equal(s.get().assets[0].currentNoveltyId,next.id);
 assert.deepEqual(history.timeline(s.get()).map(entry=>entry.raw.id),[next.id]);
});

function correction(row,values,id='edit-1'){
 return {id:row.id,assetId:row.assetId,baseRevision:row.updatedAt||row.createdAt||'',operationId:id,values};
}
test('revista en socavón conserva el nivel numérico y el corte o nombre del lugar en una ubicación',()=>{
 const {split,format}=require('../inspection-location.js');
 assert.equal(split('Bodega de Producción-N. 4'),null);
 assert.deepEqual(split('Socavón · Nivel 8'),{nivel:'8',corteLugar:''});
 assert.deepEqual(split(' SOCAVON '),{nivel:'',corteLugar:''});
 assert.equal(format('',''),'Socavón');
 assert.equal(format('4',''),'Socavón, Nivel 4');
 assert.equal(format('','Plomo nivel 4'),'Socavón, Plomo nivel 4');
 assert.equal(format('4','380w'),'Socavón, Nivel 4, Corte 380w');
 assert.equal(format('4','Corte 380w'),'Socavón, Nivel 4, Corte 380w');
 assert.deepEqual(split(format('4','Plomo, frente norte')),{nivel:'4',corteLugar:'Plomo, frente norte'});
 for(const value of ['-1','2.5','1e3','4a','1 2'])assert.throws(()=>format(value,'374'),/solo números/);
});
test('Novedades filtra la bodega de nivel 4 solo en sugerencias y admite nombres y códigos libres',()=>{
 const {suggestions,format}=require('../inspection-location.js');
 const values=Object.freeze(['Bodega de Superficie','Bodega de Producción-N. 4','Socavón','Bodega nivel 4',
  'Bodega de Produccion – Nivel 4','Bodega de Producción-N. 4','Bodega Nivel 40','Zona especial','Socavón']);
 assert.deepEqual(suggestions(values),['Bodega de Superficie','Socavón','Bodega Nivel 40','Zona especial']);
 assert.equal(format('4','370'),'Socavón, Nivel 4, Corte 370');
 assert.equal(format('4',' plomo  '),'Socavón, Nivel 4, Plomo');
 assert.equal(format('','guia'),'Socavón, Guía');
 assert.equal(format('',' tunel   de   ventilacion '),'Socavón, Túnel de ventilación');
 assert.equal(format('4','370, Plomo, guia'),'Socavón, Nivel 4, 370, Plomo, guía');
 assert.equal(format('4','380w'),'Socavón, Nivel 4, Corte 380w');
 assert.equal(format('4','Frente GUÍA-7b · PLomo18 · La Ye'),'Socavón, Nivel 4, Frente GUÍA-7b · PLomo18 · La Ye');
});
function inspectionControls(value,{currentLocation='',editing=false}={}){
 let popup=null,selector;
 const buttons=[];
 function node(tag){
  return Object.assign(new EventTarget(),{tagName:tag.toUpperCase(),value:'',dataset:{},children:[],
   focus(){},select(){},replaceWith(){},before(){},after(){},setAttribute(){},removeAttribute(){},
   append(...children){this.children.push(...children);},
   replaceChildren(...children){this.children=children;},
   getAttribute(){return null;}
  });
 }
 const label=node('label');
 const location=Object.assign(node('input'),{name:'ubicacion',value,closest:()=>label});
 const host={append(dialog){assert.ok(!popup);popup=dialog;}};
 const outerDialog=Object.assign(new EventTarget(),host);
 const form=Object.assign(new EventTarget(),{elements:{ubicacion:location},closest:()=>editing?outerDialog:null});
 const catalog=['Bodega de Superficie','Bodega de Producción-N. 4','Socavón','Extraviado','Desechado/a','Patio norte'];
 class Option {
  constructor(text,value){this.text=this.textContent=this.label=text;this.value=value;}
 }
 const document={
  body:host,
  createElement(tag){
   const control=node(tag);
   if(tag==='button')buttons.push(control);
   if(tag==='select'){
    selector=control;
    Object.defineProperty(selector,'options',{get(){return this.children;}});
    selector.add=option=>selector.append(option);
   }
   if(tag==='dialog'){
    const cancel={},message={};
    const detail={elements:{nivel:node('input'),corteLugar:node('input')},querySelector:key=>key.includes('alert')?message:cancel};
    Object.assign(control,{showModal(){this.open=true;},close(){this.open=false;},remove(){popup=null;},
     querySelector:()=>detail,detail,cancel,message});
   }
   return control;
  }
 };
 const SKFormOptions={values:key=>key==='asset.location'?catalog:[],optionLabel:(_key,text)=>text==='Bodega de Superficie'?'Plaza Blending':text};
 const ctx=vm.createContext({window:{SKFormOptions},document,Event,Option});
 for(const file of ['asset-record-rules.js','inspection-location.js'])vm.runInContext(read(file),ctx);
 const controller=ctx.window.SKInspectionLocation.attach(form,{currentLocation:()=>currentLocation});
 return {location,controller,selector,catalog,get popup(){return popup;},
  edit:()=>buttons.find(button=>!button.hidden&&!button.disabled&&/Editar detalle/i.test(button.textContent)),
  choose(text){
   const option=selector.options.find(option=>option.textContent===text);
   assert.ok(option,'Debe estar disponible en el selector: '+text);
   selector.value=option.value;
   for(const item of selector.options)item.selected=item===option;
   const event=new Event('change');
   selector.dispatchEvent(event);
   selector.onchange?.(event);
  },
  type(value){location.value=value;for(const type of ['input','change'])location.dispatchEvent(new Event(type));},
  accept(){popup.detail.onsubmit({preventDefault(){}});}
 };
}
test('registro y edición ofrecen el catálogo de ubicaciones sin escribir y conservan el valor al cancelar Socavón',()=>{
 for(const [value,options] of [
  ['',{currentLocation:'Bodega de Producción-N. 4'}],
  ['',{}],
  ['Taller',{editing:true}]
 ]){
  const ui=inspectionControls(value,options);
  assert.ok(ui.selector&&!ui.selector.hidden&&!ui.selector.disabled);
  const names=ui.selector.options.map(option=>option.textContent);
  for(const name of ['Plaza Blending','Extraviado','Desechado/a','Patio norte','Socavón (interior de mina)'])assert.ok(names.includes(name),name);
  assert.equal(names.at(-1),'Otra ubicación…');
  ui.choose('Socavón (interior de mina)');
  const first=ui.popup;
  assert.equal(first.open,true);
  ui.choose('Socavón (interior de mina)');
  assert.equal(ui.popup,first,'Dos cambios no duplican la ventana');
  assert.equal(first.detail.elements.nivel.value,'');
  assert.equal(first.detail.elements.corteLugar.value,'');
  first.detail.elements.nivel.value='6';
  first.detail.elements.corteLugar.value='Guía norte';
  first.cancel.onclick();
  assert.equal(ui.location.value,value);
  assert.equal(ui.popup,null);
  ui.choose('Patio norte');
  assert.equal(ui.location.value,'Patio norte');
  assert.equal(ui.popup,null);
  ui.choose('Socavón (interior de mina)');
  ui.popup.detail.elements.nivel.value='4';
  ui.popup.detail.elements.corteLugar.value='374';
  ui.accept();
  assert.equal(ui.location.value,'Socavón, Nivel 4, Corte 374');
 }
});
test('una ubicación libre, el detalle del socavón y el bloqueo por estado siguen funcionando',()=>{
 const ui=inspectionControls('Taller');
 ui.choose('Otra ubicación…');
 ui.type('guia   Norte 380w');
 assert.equal(ui.location.value,'Guía Norte 380w');
 assert.equal(ui.popup,null);
 for(const typed of ['Socavón','socabon']){
  ui.type(typed);
  assert.equal(ui.popup.open,true);
  ui.popup.cancel.onclick();
  assert.equal(ui.location.value,'Guía Norte 380w');
 }
 ui.choose('Socavón (interior de mina)');
 const {nivel,corteLugar}=ui.popup.detail.elements;
 nivel.value='4e2';ui.accept();
 assert.match(ui.popup.message.textContent,/solo números/);
 nivel.value='4';corteLugar.value='374';ui.accept();
 assert.equal(ui.location.value,'Socavón, Nivel 4, Corte 374');
 ui.edit().onclick();
 assert.equal(ui.popup.detail.elements.nivel.value,'4');
 assert.equal(ui.popup.detail.elements.corteLugar.value,'Corte 374');
 ui.popup.detail.elements.nivel.value='8';ui.popup.oncancel({preventDefault(){}});
 assert.equal(ui.location.value,'Socavón, Nivel 4, Corte 374');
 for(const state of ['readOnly','disabled']){
  ui.location[state]=true;ui.controller.update();
  assert.ok(ui.selector.hidden||ui.selector.disabled);
  assert.equal(ui.edit(),undefined);
  ui.location[state]=false;ui.controller.update();
 }
});
test('una revista guarda una sola ubicación en la ficha local, el historial y la corrección central',()=>{
 const {split,format}=require('../inspection-location.js');
 const s=service(),row=event('revista','2026-11-18','08:40',{ubicacion:format('4','374')});
 assert.equal(history.project(yt,{novelties:[row]}).asset.ubicacion,'Socavón, Nivel 4, Corte 374');
 s.sync([row],'assistant');
 const saved=s.get().novelties[0];
 assert.equal(s.get().assets[0].ubicacion,row.ubicacion);
 assert.deepEqual(split(saved.ubicacion),{nivel:'4',corteLugar:'Corte 374'});
 const edited=s.edit(correction(saved,{ubicacion:format('5','Corte 380w')}));
 assert.equal(edited.asset.ubicacion,'Socavón, Nivel 5, Corte 380w');
 assert.equal(history.timeline(s.get(),yt.id)[0].location,edited.asset.ubicacion);
 s.sync([cancel(edited.novelty)]);
 assert.equal(s.get().assets[0].ubicacion,yt.ubicacion);
});
test('editar conserva el ID, la autoría y la fecha de captura; valida rol, revisión y reintentos',()=>{
 const s=service();
 s.sync([event('original','2026-11-16','12:00',{estado:'Averiado/a',registeredBy:'user-1',registeredByName:'Luis'})]);
 const original=copy(s.get().novelties[0]);
 const req=correction(original,{horaNovedad:'12:35',estado:'Operativo/a',observaciones:'Verificado',registeredBy:'otro',assetId:'otro'});
 assert.throws(()=>s.edit(req,'assistant'),/Administrador/);
 const first=s.edit(req);
 assert.equal(first.novelty.registeredBy,'user-1');assert.equal(first.novelty.registeredByName,'Luis');
 assert.equal(first.novelty.editedBy,'editor');assert.equal(first.novelty.editedByName,'Ana');
 assert.equal(first.novelty.createdAt,original.createdAt);assert.equal(first.novelty.assetId,yt.id);
 assert.equal(first.asset.horaNovedad,'12:35');assert.equal(first.asset.estado,'Operativo/a');
 assert.deepEqual(s.edit(req),first);assert.equal(s.get().novelties.length,1);
 assert.throws(()=>s.edit({...req,operationId:'stale'}),/cambió/);
 s.sync([original]);assert.equal(s.get().novelties[0].observaciones,'Verificado');
 s.sync([cancel(first.novelty)]);assert.equal(s.get().assets[0].fechaNovedad,yt.fechaNovedad);
 assert.throws(()=>s.edit(req),/disponible/);
});
test('corregir una novedad anterior respeta la ficha y el ingreso posteriores',()=>{
 const s=service();s.sync([event('old','2026-11-16','10:00',{estado:'En reparación'})]);
 s.sync([event('now','2026-11-17','10:00',{estado:'Operativo/a'})]);const base=copy(s.get().assets[0]);
 const row=s.get().novelties.find(n=>n.id==='old');
 s.edit(correction(row,{observaciones:'Acta revisada',estado:'Averiado/a'}));assert.deepEqual(s.get().assets[0],base);
 s.get().blendingIncomes=[{id:'movement',assetId:yt.id,createdAt:'2026-11-20T15:00:00Z',receivedState:'Operativo/a'}];
 s.edit(correction(s.get().novelties.find(n=>n.id==='now'),{horaNovedad:'09:00'}));
 const shown=history.project(s.get().assets[0],s.get());
 assert.equal(shown.latest.raw.id,'movement');assert.equal(shown.asset.fechaNovedad,'2026-11-20');
});
test('mover la última novedad detrás de una anterior restaura la anterior y permite corregir actas',()=>{
 const docs=[{id:'acta-1',tipo:'ACTA',consecutivo:'1',enlace:'https://example.com/1'},{id:'acta-2',tipo:'ACTA',sinNumero:true,enlace:'https://example.com/2'}];
 const s=service({actas:docs});
 s.sync([event('first','2026-11-16','10:00',{estado:'Operativo/a'})]);
 s.sync([event('last','2026-11-17','11:00',{descripcion:'Dada de baja mediante acta',actaId:'acta-1'})]);
 const before=s.get().novelties.find(n=>n.id==='last');
 assert.throws(()=>s.edit(correction(before,{actaId:'acta-2'}),'admin'),/administrador maestro/);
 assert.throws(()=>s.edit(correction(before,{actaId:'ausente'}),'owner'),/acta/);
 const fixed=s.edit(correction(before,{actaId:'acta-2'}),'owner');
 assert.equal(fixed.novelty.actaEnlace,docs[1].enlace);assert.equal(fixed.novelty.actaNumero,undefined);
 assert.equal(fixed.novelty.actaSinNumero,true);assert.equal(fixed.asset.ubicacion,'Desechado/a');
 const past=s.edit(correction(fixed.novelty,{fechaNovedad:'2026-11-10'},'mover-fecha'),'owner');
 assert.equal(past.novelty.historyOnly,true);assert.equal(past.asset.currentNoveltyId,'first');
 assert.equal(past.asset.estado,'Operativo/a');
});
test('una baja acepta el reenvío original y bloquea cambios pendientes de sesiones delegadas',()=>{
 const s=service(),retirement=event('baja','2026-11-17','09:00',{descripcion:'Dado de baja'});
 s.sync([retirement],'assistant');
 const current=copy(s.get().assets[0]);
 s.sync([retirement],'assistant');
 assert.deepEqual(s.get().assets[0],current);
 const review=event('posterior','2026-11-18','09:00',{estado:'Operativo/a',ubicacion:'Taller'});
 for(const role of ['assistant','admin']){
  assert.throws(()=>s.sync([review],role),/administrador maestro/);
  assert.throws(()=>s.sync([],role,[{...yt,syncState:'pending'}]),/administrador maestro/);
 }
 assert.throws(()=>s.sync([cancel(s.get().novelties[0])],'admin'),/administrador maestro/);
 assert.equal(s.get().novelties.length,1);
 s.sync([review],'owner');
 assert.equal(s.get().assets[0].estado,'Operativo/a');
});
test('edita una novedad antigua sin atribuirle al editor la creación',()=>{
 const legacy={id:'legacy',assetId:yt.id,descripcion:'Revisión',createdAt:'2026-11-10T12:00:00Z',notes:'antiguo'};
 const s=service({novelties:[legacy]});
 const fixed=s.edit(correction(legacy,{fechaNovedad:'2026-11-10',horaNovedad:'07:00',observaciones:'corregido'}));
 assert.equal(fixed.novelty.registeredBy,undefined);assert.equal(fixed.novelty.editedBy,'editor');
 assert.equal(fixed.novelty.notes,undefined);assert.equal(fixed.novelty.observaciones,'corregido');assert.deepEqual(fixed.asset,yt);
});
test('al revertir la posterior se recupera el antecedente corregido',()=>{
 const s=service();s.sync([event('a','2026-11-16','10:00',{estado:'En reparación'})]);
 s.sync([event('b','2026-11-17','10:00',{estado:'Operativo/a'})]);
 s.edit(correction(s.get().novelties.find(n=>n.id==='a'),{estado:'Averiado/a'}));
 assert.equal(s.get().assets[0].estado,'Operativo/a');
 s.sync([cancel(s.get().novelties.find(n=>n.id==='b'))]);
 assert.equal(s.get().assets[0].currentNoveltyId,'a');assert.equal(s.get().assets[0].estado,'Averiado/a');
});

test('Extravío bloquea la operación al registrar, editar y consultar una ficha de autorrescatador, aun sin conexión',()=>{
 const rescuer={...yt,clase:'Autorrescatador',estado:'Apto según inspección',ubicacion:'Bodega de Superficie'};
 const lost=event('loss','2026-11-16','14:23',{descripcion:'Extravío',estado:rescuer.estado,ubicacion:rescuer.ubicacion});
 const data={novelties:[lost]},pending=history.project(rescuer,data).asset;
 assert.equal(pending.estado,'Extraviado');assert.equal(pending.ubicacion,'Extraviado');
 assert.equal(pending.disponibleEntrega,'No');
 assert.equal(history.available(rescuer,data,{allowNonOperational:true}),false);
 assert.equal(history.operationStatus({...rescuer,descripcionNovedad:' EXTRAVIO '}),'No');
 const s=service({assets:[copy(rescuer)]});s.sync([lost],'assistant');
 const current=s.get().assets[0];
 assert.equal(current.estado,pending.estado);assert.equal(current.ubicacion,pending.ubicacion);
 assert.equal(s.get().novelties[0].assetBefore.estado,rescuer.estado);
 assert.equal(history.available(current,s.get()),false);
 s.sync([cancel(s.get().novelties[0])]);
 assert.equal(history.available(s.get().assets[0],s.get()),true);
 assert.equal(s.get().assets[0].estado,rescuer.estado);
 s.sync([event('change','2026-11-17','13:00',{estado:rescuer.estado,ubicacion:rescuer.ubicacion})]);
 const edited=s.edit(correction(s.get().novelties.find(row=>row.id==='change'),{descripcion:'Extravío'}));
 assert.equal(edited.asset.estado,'Extraviado');assert.equal(edited.asset.disponibleEntrega,'No');
 const fixed=s.edit(correction(edited.novelty,{descripcion:'Revista física',estado:'',ubicacion:''},'correction'));
 assert.equal(fixed.asset.estado,rescuer.estado);assert.equal(history.available(fixed.asset,s.get()),true);
});
test('Extravíos históricos, eliminados o revertidos no bloquean. Un ingreso posterior prevalece sobre la hora de edición',()=>{
 const base={...yt,ubicacion:'Bodega de Superficie'};
 const report=event('loss','2026-11-16','08:00',{descripcion:'Extravío',syncState:'synced'});
 for(const skip of [{deleted:true},{reversed:true},{historyOnly:true}]){
  assert.equal(history.available(base,{novelties:[{...report,...skip}]}),true);
 }
 const income={id:'in',assetId:yt.id,createdAt:'2026-11-17T12:00:00Z',receivedState:'Operativo/a'};
 const old={...base,descripcionNovedad:'Extravío',currentNoveltyId:report.id,fechaNovedad:report.fechaNovedad,horaNovedad:report.horaNovedad};
 const data={novelties:[report],blendingIncomes:[income]};
 assert.equal(history.available(old,data),true);
 assert.equal(history.available(old,{...data,blendingIncomes:[{...income,reversed:true}]}),false);
 assert.equal(history.available(base,{novelties:[{...report,descripcion:'Revista física',observaciones:'Sin extravío'}]}),true);
 const s=service({assets:[copy(base)],blendingIncomes:[income]});s.sync([{...report,syncState:'pending'}]);
 assert.equal(s.get().novelties[0].historyOnly,true);
 assert.equal(history.available(s.get().assets[0],s.get()),true);
});

test('Extravío define el estado en una ficha antigua con fecha pero sin vínculo y conserva la recuperación posterior',()=>{
 const base={...yt,clase:'Autorrescatador',estado:'Apto según inspección',ubicacion:'Bodega de Superficie',descripcionNovedad:''};
 const report=event('old-loss',base.fechaNovedad,base.horaNovedad,{descripcion:'Extravío',estado:base.estado,ubicacion:base.ubicacion,syncState:'synced'});
 const data={novelties:[report]};
 const loss=history.project(base,data);
 assert.equal(loss.asset.estado,'Extraviado');
 assert.equal(loss.asset.disponibleEntrega,'No');
 assert.equal(loss.events[0].state,'Extraviado');
 const income={id:'found',assetId:base.id,createdAt:'2026-11-15T14:30:25Z',recoveredLoss:true,receivedState:'Averiado/a'};
 const recovered=history.project(base,{...data,blendingIncomes:[income]});
 assert.equal(recovered.asset.estado,'Averiado/a');
 assert.equal(recovered.events.find(row=>row.raw.id===report.id).state,'Extraviado');
 assert.equal(report.estado,'Apto según inspección');
});

test('un auxiliar reintenta la misma novedad con el estado anterior o actual sin duplicarla',()=>{
 const s=service();
 const loss=event('loss','2026-11-16','13:00',{descripcion:'Extravío',estado:'Extraviado/a',ubicacion:'Extraviado'});
 s.sync([loss],'assistant');
 s.sync([loss],'assistant');
 s.sync([{...loss,estado:'Extraviado'}],'assistant');
 assert.equal(s.get().novelties.length,1);
 assert.equal(s.get().novelties[0].estado,'Extraviado');
 assert.equal(s.get().assets[0].estado,'Extraviado');
});
