const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const read=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'..',name),'utf8');
const source=read('backend/apps-script/Code.gs'),copy=x=>JSON.parse(JSON.stringify(x));
const base={id:'sierra',clase:'Motosierra',serial:'Prueba-01',mina:'Providencia',areaInicial:'Selectivos',minaActual:'Sandra K',
 areaActual:'Plaza Blending',ubicacion:'Bodega de Superficie',estado:'Operativo/a',createdAt:'2026-10-01T12:00:00Z',updatedAt:'2026-10-01T12:00:00Z'};
function service(asset=base){
 let book={assets:[copy(asset)],novelties:[]};
 const api=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
 vm.runInContext(source,api);
 Object.assign(api,{findFile_:()=>1,readFile_:()=>copy(book),writeFile_:(_,data)=>{book=copy(data)},json_:copy});
 const owner={role:'owner',username:'test'};
 return {get book(){return book},sync:(events=[],assets=[])=>api.adminSyncAuthorized_(copy({novelties:events,assets}),'',owner),
  edit:(original,values)=>api.adminEditNovelty_({id:original.id,assetId:base.id,operationId:'editar-custodia-01',baseRevision:original.updatedAt,values},owner)};
}
const event=(id,hora,changes={})=>({id,assetId:base.id,fechaNovedad:'2026-12-15',horaNovedad:hora,descripcion:'Revista física',
 datedNovelty:true,syncState:'pending',createdAt:'2026-12-16T16:00:00Z',updatedAt:'2026-12-16T16:00:00Z',...changes});
function assertPlacement(asset,mine,area){
 assert.deepEqual([asset.mina,asset.areaInicial,asset.minaActual,asset.areaActual],['Providencia','Selectivos',mine,area]);
}
test('Novedades conserva el origen al corregir, anular y sincronizar una revista anterior',()=>{
 const s=service();
 const later=event('dos','10:00',{areaActual:'Obras Civiles',mina:'El Silencio',areaInicial:'DESMIN',ubicacion:'Socavón, Nivel 4, Corte 370'});
 const ack=s.sync([later]);
 assert.equal(ack.capabilities.assetCustodyV1,true);
 assertPlacement(s.book.assets[0],'Sandra K','Obras Civiles');
 const saved=s.book.novelties[0];assert.equal(saved.areaInicial,undefined);assert.equal(saved.mina,undefined);
 s.sync([event('uno','09:00',{minaActual:'El Silencio',areaActual:'DESMIN'})]);
 assert.equal(s.book.novelties.find(row=>row.id==='uno').historyOnly,true);
 assertPlacement(s.book.assets[0],'Sandra K','Obras Civiles');
 const result=s.edit(saved,{minaActual:'Providencia',areaActual:'Producción',areaInicial:'DESMIN',mina:'Sandra K'});
 assertPlacement(result.asset,'Providencia','Producción');
 s.sync([{...result.novelty,syncState:'pending',noveltyAction:{id:'anular-custodia-01',kind:'revert',status:'pending'}}]);
 assertPlacement(s.book.assets[0],'Sandra K','Plaza Blending');
});
test('Un cliente antiguo y una edición directa no cambian la propiedad o la tenencia actual',()=>{
 const s=service();
 const changed={...base,mina:'Sandra K',areaInicial:'DESMIN',minaActual:'El Silencio',areaActual:'DESMIN',
  updatedAt:'2026-12-16T17:00:00Z',assetDetailsOnly:true,syncState:'pending',observaciones:'Detalle válido'};
 s.sync([],[changed]);assertPlacement(s.book.assets[0],'Sandra K','Plaza Blending');
 assert.equal(s.book.assets[0].observaciones,'Detalle válido');
 for(const key of ['areaInicial','minaActual','areaActual'])delete changed[key];
 s.sync([],[{...changed,updatedAt:'2026-12-16T17:10:00Z'}]);assertPlacement(s.book.assets[0],'Sandra K','Plaza Blending');
});
test('Se puede completar una sola vez un área inicial que faltaba y se valida el catálogo',()=>{
 const old={...base,areaInicial:undefined,areaAsignada:'Administrativa'};
 const s=service(old);
 const edit={...old,assetDetailsOnly:true,syncState:'pending',updatedAt:'2026-12-16T09:00:00Z'};
 assert.throws(()=>s.sync([],[{...edit,areaInicial:'Administrativa'}]),/área de asignación/);
 s.sync([],[{...edit,areaInicial:'Selectivos'}]);
 assertPlacement(s.book.assets[0],'Sandra K','Plaza Blending');
 for(const bad of [{minaActual:'No existe'},{areaActual:'Administrativa'}]){
  assert.throws(()=>s.sync([event('error','08:00',bad)]),/actual válida/);
  assert.equal(s.book.novelties.length,0);
 }
});
test('La consulta separa los tres datos y no deduce el área inicial del funcionario',()=>{
 const window={};vm.runInNewContext(read('asset-record-rules.js'),{window});
 const {custody,custodyAreas}=window.SKAssetRules;
 assert.deepEqual(Array.from(custodyAreas()),['Plaza Blending','Producción','DESMIN','Obras Civiles','Selectivos']);
 assert.equal(custody({...base,areaActual:'Obras Civiles'}).location,'Sandra K · Obras Civiles');
 assert.equal(custody({ubicacion:'Bodega Selectivos',areaActual:''}).location,'Sandra K · Selectivos');
 assert.equal(custody({ubicacion:'Inventario de Producción',areaAsignada:'Producción'}).area,'');
 assert.equal(custody({mina:'Providencia',areaAsignada:'Selectivos'}).initial,'');
 assert.equal(custody({mina:'Providencia',areaAsignada:'Selectivos'}).mine,'');
 assert.equal(custody({createdAt:base.createdAt,areaAsignadaRevision:{at:base.createdAt,value:'Selectivos'},areaAsignada:'Producción'}).initial,'Selectivos');
 assert.equal(custody({...base,areaActual:'DESMIN',ubicacion:'Socavón · Nivel 4 · 370'}).location,'Sandra K · DESMIN · Socavón, Nivel 4, Corte 370');
});
test('Con un servidor antiguo la novedad permanece pendiente sin transmitirla',async()=>{
 const pending=event('pendiente','09:00',{areaActual:'Producción'}),calls=[],status={};
 const window={SK_SYNC_CONFIG:{apiUrl:'https://script.google.com/macros/s/prueba/exec'},SKAdminAuth:{ready:()=>true,isAdmin:()=>true,token:()=>'local'},addEventListener(){}};
 const context={window,navigator:{onLine:true},document:{querySelector:selector=>selector==='#syncStatus'?status:null},
  stores:['novelties'],all:async()=>[pending],setTimeout,clearTimeout,AbortController,console:{error(){}},
  fetch:async(_,args)=>{calls.push(JSON.parse(args.body).data);return {ok:true,json:async()=>({ok:true,capabilities:{}})}}};
 vm.runInNewContext(read('sync-api.js'),context);
 assert.equal(await window.skSyncApi.sync({silent:true}),false);
 assert.deepEqual(calls,[{schema:6}]);assert.match(status.textContent,/Actualiza Code.gs/);
 assert.equal(pending.syncState,'pending');
});
