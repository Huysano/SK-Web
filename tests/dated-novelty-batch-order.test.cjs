const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const source=read('backend/apps-script/Code.gs'),history=require('../asset-history.js');
const clone=value=>JSON.parse(JSON.stringify(value));
const initial={id:'asset-test',clase:'Pulidora',serial:'SERIAL-FICTICIO',fechaNovedad:'2026-11-15',horaNovedad:'09:30',descripcionNovedad:'Inicial',
 estado:'Operativo/a',ubicacion:'Socavón',areaAsignada:'',nombreResponsable:'Persona inicial',updatedAt:'2026-11-15T15:00:00Z'};
function novelty(id,day,time,createdAt,fields={}){
 return {id,assetId:initial.id,datedNovelty:true,fechaNovedad:day,horaNovedad:time,occurredAt:day+'T'+time+':00-05:00',descripcion:'Revista física',
  createdAt,updatedAt:createdAt,syncState:'pending',...fields};
}
function service(extra={}){
 let cloud={assets:[clone(initial)],novelties:[],...clone(extra)};
 const context=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
 vm.runInContext(source,context);
 Object.assign(context,{findFile_:()=> 'fixture-file',readFile_:()=>clone(cloud),writeFile_:(_,next)=>{cloud=clone(next)},json_:clone});
 return {get:()=>cloud,sync:(rows,role='admin')=>context.adminSyncAuthorized_(clone({novelties:rows,assets:[]}),'',{role,username:'fixture-user'})};
}
const profile=value=>clone(history.snapshot(value));
function partialRows({updated=false,sameDay=false,misleadingOccurrence=false}={}){
 const first=novelty('early','2026-11-16','10:00',updated?'2026-11-21T18:00:00Z':'2026-11-21T18:02:00Z',{ubicacion:'Taller'});
 const second=novelty('late',sameDay?'2026-11-16':'2026-11-17',sameDay?'10:01':'10:00','2026-11-21T18:01:00Z',{estado:'En reparación'});
 if(updated)first.updatedAt='2026-11-21T18:03:00Z';
 if(misleadingOccurrence){first.occurredAt='2026-11-20T15:00:00Z';second.occurredAt='2026-11-16T14:00:00Z';}
 return [first,second];
}
function cancel(row,kind='revert'){
 return {...clone(row),syncState:'pending',updatedAt:'2026-11-22T18:00:00Z',
  ...(kind==='delete'?{deleted:true}:{reversed:true}),
  noveltyAction:{id:'action-'+kind+'-'+row.id,kind,status:'pending',requestedAt:'2026-11-22T18:00:00Z'}};
}

test('las novedades nuevas del mismo lote conservan campos parciales en orden efectivo, con captura inversa y cualquier orden de envío',()=>{
 for(const role of ['owner','admin','assistant'])for(const reverse of [false,true]){
  const rows=partialRows(),batch=reverse?rows.slice().reverse():rows,server=service();
  server.sync(batch,role);
  const current=server.get().assets[0],saved=new Map(server.get().novelties.map(row=>[row.id,row]));
  assert.equal(current.ubicacion,'Taller',role+' debe conservar la ubicación de la novedad anterior del lote');
  assert.equal(current.estado,'En reparación');assert.equal(current.currentNoveltyId,'late');
  assert.equal(saved.get('early').historyOnly,false);assert.equal(saved.get('late').historyOnly,false);
  assert.equal(saved.get('early').assetBefore.ubicacion,'Socavón');assert.equal(saved.get('late').assetBefore.ubicacion,'Taller');
  assert.equal(saved.get('early').createdAt,rows[0].createdAt);
  assert.deepEqual(profile(history.project(initial,{novelties:batch}).asset),profile(current));
  const before=clone(server.get());server.sync(batch,role);
  assert.deepEqual(server.get().assets,before.assets);assert.deepEqual(server.get().novelties,before.novelties);
 }
});

test('la edición de updatedAt no cambia la cadena efectiva ni separa la ficha visible de la confirmada',()=>{
 const rows=partialRows({updated:true}),server=service();server.sync(rows);
 const browser=history.project(initial,{novelties:rows}).asset,current=server.get().assets[0];
 assert.equal(browser.ubicacion,'Taller');assert.equal(current.ubicacion,'Taller');
 assert.deepEqual(profile(browser),profile(current));
});

test('fecha y hora de novedad gobiernan el lote incluso en el mismo día y ante un occurredAt local incoherente',()=>{
 for(const option of [{sameDay:true},{misleadingOccurrence:true}]){
  const rows=partialRows(option),server=service();server.sync(rows.slice().reverse());
  const current=server.get().assets[0];
  assert.equal(current.ubicacion,'Taller');assert.equal(current.currentNoveltyId,'late');
  assert.equal(current.fechaNovedad,rows[1].fechaNovedad);assert.equal(current.horaNovedad,rows[1].horaNovedad);
  assert.deepEqual(profile(history.project(initial,{novelties:rows}).asset),profile(current));
  assert.equal(server.get().novelties.find(row=>row.id==='early').occurredAt,'2026-11-16T15:00:00.000Z');
 }
});

test('la novedad antigua recibida en otra sincronización sigue solo historial y no se reactiva al reintentar o anular la posterior',()=>{
 const [earlier,later]=partialRows(),server=service();server.sync([later]);const afterLater=clone(server.get().assets[0]);
 server.sync([earlier]);
 assert.deepEqual(server.get().assets[0],afterLater);assert.equal(server.get().novelties.find(row=>row.id==='early').historyOnly,true);
 server.sync([earlier,later]);assert.deepEqual(server.get().assets[0],afterLater);
 server.sync([cancel(server.get().novelties.find(row=>row.id==='late'))]);
 const afterCancel=clone(server.get().assets[0]);server.sync([{...earlier,updatedAt:'2026-11-23T18:00:00Z'}]);
 assert.deepEqual(server.get().assets[0],afterCancel);assert.equal(afterCancel.ubicacion,'Socavón');
 assert.equal(server.get().novelties.find(row=>row.id==='early').historyOnly,true);
});

test('un historyOnly explícito se conserva aunque su fecha fuera aplicable entre las novedades nuevas',()=>{
 const [earlier,later]=partialRows(),server=service();earlier.historyOnly=true;
 server.sync([later,earlier]);
 assert.equal(server.get().assets[0].ubicacion,'Socavón');assert.equal(server.get().assets[0].estado,'En reparación');
 assert.equal(server.get().novelties.find(row=>row.id==='early').historyOnly,true);
 assert.deepEqual(profile(history.project(initial,{novelties:[later,earlier]}).asset),profile(server.get().assets[0]));
});

test('revertir o eliminar se procesa antes de ordenar las novedades de reemplazo y sus reintentos son idempotentes',()=>{
 for(const kind of ['revert','delete']){
  const server=service();server.sync([novelty('wrong','2026-11-20','12:00','2026-11-21T17:00:00Z',{estado:'Averiado/a',ubicacion:'Ubicación equivocada'})]);
  const action=cancel(server.get().novelties[0],kind),[earlier,later]=partialRows();
  const batch=[later,action,earlier],browser=history.project(server.get().assets[0],{novelties:batch}).asset;
  server.sync(batch);const current=server.get().assets[0],saved=server.get().novelties.find(row=>row.id==='wrong');
  assert.equal(current.ubicacion,'Taller');assert.equal(current.estado,'En reparación');assert.equal(current.currentNoveltyId,'late');
  assert.equal(saved.noveltyAction.status,'applied');assert.equal(saved[kind==='delete'?'deleted':'reversed'],true);
  assert.deepEqual(profile(browser),profile(current));
  const before=clone(server.get());server.sync(batch.slice().reverse());
  assert.deepEqual(server.get().assets,before.assets);assert.deepEqual(server.get().novelties,before.novelties);
 }
});

test('un empate efectivo conserva el desempate del servidor y la segunda novedad no sobrescribe la primera',()=>{
 const earlierCapture=novelty('earlier-capture','2026-11-16','10:00','2026-11-21T18:00:00Z',{updatedAt:'2026-11-21T18:03:00Z',estado:'Averiado/a'});
 const earlierStamp=novelty('earlier-stamp','2026-11-16','10:00','2026-11-21T18:01:00Z',{estado:'En reparación'});
 const rows=[earlierCapture,earlierStamp],server=service();server.sync(rows);
 assert.equal(server.get().assets[0].currentNoveltyId,'earlier-stamp');
 assert.equal(server.get().novelties.find(row=>row.id==='earlier-capture').historyOnly,true);
 assert.deepEqual(profile(history.project(initial,{novelties:rows}).asset),profile(server.get().assets[0]));
});

test('los registros legacy sin fecha efectiva conservan el orden de actualización existente',()=>{
 const early={id:'legacy-early',assetId:initial.id,descripcion:'Revista física',estado:'Averiado/a',ubicacion:'Taller',createdAt:'2026-11-21T18:01:00Z',updatedAt:'2026-11-21T18:01:00Z',syncState:'pending'};
 const late={...early,id:'legacy-late',estado:'En reparación',updatedAt:'2026-11-21T18:02:00Z'};
 const server=service();server.sync([late,early],'assistant');
 assert.equal(server.get().assets[0].estado,'En reparación');assert.equal(server.get().assets[0].ubicacion,'Taller');
 assert.equal(server.get().novelties.length,2);
});
