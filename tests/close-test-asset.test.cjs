const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const code=fs.readFileSync('backend/apps-script/Code.gs','utf8');
const fixture=()=>({assets:[{id:'test',isTestAsset:true,updatedAt:'original',nuevaMarca:'ABC'},{id:'real',updatedAt:'real'}],
 novelties:[{id:'n-test',assetId:'test'},{id:'n-real',assetId:'real'}],
 blendingDeliveries:[{id:'d-test',assetId:'test',quantity:1},{id:'d-real',assetId:'real',quantity:1}],
 blendingIncomes:[{id:'i-test',assetId:'test',quantity:1,loanId:'d-test'}],
 assetMarkRegistry:[{id:'test',code:'ABC'},{id:'real',code:'ABD'}],
 inventoryStock:[{id:'s-real',quantity:19}],personal:[{id:'person'}]});
const owner={role:'owner',username:'owner'},query={assetId:'test',expectedUpdatedAt:'original',expectedMark:'ABC'};
const plain=value=>JSON.parse(JSON.stringify(value));
function runtime(cloud=fixture()){
 const s={cloud,books:['a','b'],writes:0,release:0,breakAt:''};
 const lock={waitLock(){assert.equal(s.held,false);s.held=true},releaseLock(){assert(s.held);s.held=false;s.release++}};
 const c=vm.createContext({});vm.runInContext(code,c);
 s.held=false;
 Object.assign(c,{historyTestAssetArchiveReady_:()=>true,LockService:{getScriptLock:()=>lock},findFile_:()=>'id',readFile_:()=>plain(s.cloud),
  writeFile_:(id,value)=>{assert(s.held);s.cloud=plain(value);s.writes++},json_:value=>plain(value),
  testAssetMarkRelease_:(cloud,asset,mark)=>({ownerMine:'sandra k',code:mark}),
  testWarehousePlans_:()=>{if(s.breakAt==='preflight')throw Error('preflight');return s.books.slice()},
  applyTestWarehousePlan_:p=>{assert(s.held);assert.equal(s.cloud.closedTestAssets[0].status,'closing');assert(s.cloud.assetMarkRegistry.some(row=>row.id==='test'));
   if(s.breakAt===p)throw Error('interrumpido');s.books=s.books.filter(id=>id!==p)}
 });
 s.c=c;s.close=(q=query,auth=owner)=>c.adminCloseTestAsset_(q,auth);return s;
}
test('cierre conserva filas ordinarias y suelta reserva solo después de las bodegas',()=>{
 const h=runtime();h.cloud.historyState={epoch:7};const before=plain(h.cloud),r=h.close();
 assert.equal(r.markReleased,'ABC');assert.deepEqual(h.books,[]);assert.equal(h.cloud.closedTestAssets[0].status,'closed');
 for(const k of ['assets','assetMarkRegistry'])assert.deepEqual(h.cloud[k],before[k].filter(x=>x.id!=='test'));
 for(const k of ['novelties','blendingDeliveries','blendingIncomes'])assert.deepEqual(h.cloud[k],before[k].filter(x=>x.assetId!=='test'));
 for(const k of ['inventoryStock','personal'])assert.deepEqual(h.cloud[k],before[k]);
 assert.equal(h.close().alreadyClosed,true);assert.equal(h.writes,2);assert.equal(h.cloud.historyState.epoch,8);
});
test('recupera un cierre interrumpido sin liberar la marca a mitad ni duplicar efectos',()=>{
 const h=runtime();h.breakAt='b';assert.throws(()=>h.close(),/interrumpido/);
 assert.deepEqual(h.books,['b']);assert.equal(h.cloud.closedTestAssets[0].status,'closing');assert.equal(h.cloud.assets.length,2);
 assert.equal(h.cloud.closedTestAssets[0].markRelease,undefined);h.breakAt='';assert.equal(h.close().markReleased,'ABC');assert.deepEqual(h.books,[]);assert.equal(h.writes,2);
});
test('rechaza rol, ficha real, revisión o marca equivocada antes de cualquier escritura',()=>{
 const h=runtime();for(const [q,auth] of [[query,{role:'admin'}],[{...query,assetId:'real'},owner],[{...query,expectedUpdatedAt:'old'},owner],[{...query,expectedMark:'DEF'},owner]])assert.throws(()=>h.close(q,auth));
 h.breakAt='preflight';assert.throws(()=>h.close());assert.equal(h.writes,0);assert.deepEqual(h.books,['a','b']);
});
test('impide cortar referencias de otra ficha o cantidades no atribuibles a un AF',()=>{
 const h=runtime();h.cloud.blendingIncomes.push({id:'real-return',assetId:'real',loanId:'d-test',quantity:1});assert.throws(()=>h.close(),/vinculado/);
 h.cloud.blendingIncomes.pop();h.cloud.blendingDeliveries[0].quantity=5;assert.throws(()=>h.close(),/cantidades/);assert.equal(h.writes,0);
});
test('no borra una prueba que llegó al archivo permanente',()=>{
 const h=runtime();h.c.historyArchiveVersion_=()=>({id:'history'});h.c.historySqlQuery_=()=>({total:1});
 assert.throws(()=>h.close(),/histórico/);assert.equal(h.writes,0);
});
test('SQLite excluye la prueba del archivo y permite consultarla en una superposición temporal',()=>{
 const c=vm.createContext({console:{log(){},error(){},warn(){}},TextDecoder,crypto:require("node:crypto").webcrypto});
 for(const file of ['MotorHistorial','Historial'])vm.runInContext(fs.readFileSync('backend/apps-script/'+file+'.gs','utf8'),c);
 c.historyRowVersion_=row=>row.id+'-version';
 const source={key:'desmin',fileId:'base',series:['warehouseMovements']};
 const db=c.historyCreateDatabase_(c.historySqlEngine_(),source),row=(id,assetId,marker)=>({id,assetId,isTestAsset:marker,status:'synced',createdAt:'2026-12-18T12:00:00Z'});
 try{
  const data={warehouseMovements:[row('d1','af-real',false),row('d2','af-test',true),row('d3','af-test-antiguo',false)]},versions={};
  c.historyInsertRows_(db,source,data,null,versions,false,new Set(['af-test-antiguo']));
  assert.deepEqual(plain(db.exec('SELECT id FROM registros')[0].values),[['d1']]);
  assert.deepEqual(Object.keys(versions.warehouseMovements),['d1']);
  c.historyInsertRows_(db,source,data,null,null,false);
  assert.equal(db.exec('SELECT COUNT(*) FROM registros')[0].values[0][0],3);
 }finally{db.close()}
});

test('los vínculos de consumo por ID bloquean solo la ficha relacionada',()=>{
 const h=runtime();h.cloud.consumptions=[{id:'cons',equipoId:'real',ytId:'test'}];assert.throws(()=>h.close(),/vinculado/);
 h.cloud.consumptions[0].ytId='real';assert.equal(h.close().ok,true);assert.equal(h.cloud.consumptions[0].id,'cons');
});
