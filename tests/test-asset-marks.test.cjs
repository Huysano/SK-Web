const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../backend/apps-script/Code.gs'),'utf8');
const admin={role:'owner',username:'principal'};
function backend(initial={}){
 const ctx=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
 vm.runInContext(source,ctx);
 let cloud=structuredClone(initial);
 ctx.PropertiesService={getScriptProperties:()=>({getProperties:()=>({})})};
 ctx.findFile_=()=>'fixture';
 ctx.readFile_=()=>structuredClone(cloud);
 ctx.writeFile_=(_,value)=>{cloud=JSON.parse(JSON.stringify(value));};
 ctx.json_=x=>x;
 return {ctx,cloud:()=>cloud,sync:(rows,actor=admin)=>ctx.adminSyncAuthorized_({assets:rows},'',actor)};
}
const pending=(id,extra={})=>({id,clase:'Taladro',mina:'Sandra K',serial:'SERIAL-'+id,ubicacion:'Bodega',markingPolicy:'letters-v1',markStatus:'pending',classNumberPolicy:'auto-v1',createdAt:'2026-12-17T12:00:00Z',updatedAt:'2026-12-17T12:00:00Z',syncState:'pending',...extra});
test('el maestro crea una prueba con la marca y número de clase ordinarios',()=>{
 const b=backend();
 const input=pending('ensayo',{isTestAsset:true});
 b.sync([input]);b.sync([input]);
 const [asset]=b.cloud().assets;
 assert.equal(asset.isTestAsset,true);
 assert.equal(asset.nuevaMarca,'AAA');assert.equal(asset.numeroClase,'1');
 assert.equal(b.cloud().assetMarkRegistry.length,1);
 const updated={...asset,syncState:'pending',updatedAt:'2026-12-18T00:00:00Z',observaciones:'Cliente anterior'};
 delete updated.isTestAsset;b.sync([updated]);
 assert.equal(b.cloud().assets[0].isTestAsset,true);
 assert.throws(()=>b.sync([{...updated,isTestAsset:false}]),/finalizar/);
 assert.throws(()=>b.sync([{...updated,deleted:true}]),/finalizar/);
});
test('otros roles no pueden crear una prueba ni reclasificar registros reales',()=>{
 const b=backend();
 for(const role of ['admin','assistant','plaza_admin',undefined]){
  assert.throws(()=>b.ctx.assignAssetMarks_({},[pending('ensayo',{isTestAsset:true})],{role}),/maestro/);
 }
 b.sync([pending('real')]);
 const asset=b.cloud().assets[0];
 assert.throws(()=>b.sync([{...asset,isTestAsset:true,syncState:'pending'}]),/al crearlo/);
 assert.equal(b.cloud().assets[0].isTestAsset,undefined);
});
test('la marca de una prueba cerrada puede reutilizarse sin retroceder las marcas ya asignadas',()=>{
 const receipt={id:'anterior',markRelease:{code:'AAB',ownerMine:'sandra k'}};
 const b=backend({closedTestAssets:[receipt],assetMarkRegistry:[{id:'real',code:'AAE',ownerMine:'sandra k',sequence:4}]});
 assert.throws(()=>b.ctx.assignAssetMarks_(b.cloud(),[pending('anterior')]),/cerrada/);
 b.sync([pending('nuevo'),pending('siguiente')]);
 assert.deepEqual(b.cloud().assets.map(x=>x.nuevaMarca),['AAB','AAF']);
 assert.deepEqual(b.cloud().closedTestAssets,[receipt]);
});
test('la marca liberada sigue sujeta a la mina y a las reservas y marcas históricas',()=>{
 const receipt=code=>({id:'cerrada-'+code,markRelease:{code,ownerMine:'sandra k'}});
 const b=backend({closedTestAssets:[receipt('AAC'),receipt('AAB')],assets:[{id:'con-historia',clase:'Taladro',mina:'Sandra K',marcaPrevia:'AAC'}],assetMarkRegistry:[{id:'reserva',code:'AAB',ownerMine:'sandra k',sequence:1}]});
 b.sync([pending('siguiente'),pending('de-otra-mina',{mina:'Providencia'})]);
 const rows=b.cloud().assets;
 assert.equal(rows.find(x=>x.id==='siguiente').nuevaMarca,'AAD');
 assert.equal(rows.find(x=>x.id==='de-otra-mina').nuevaMarca,'AAA');
});
test('el cierre libera solo una reserva automática confirmada y exclusiva de la prueba',()=>{
 const b=backend();b.sync([pending('ensayo',{isTestAsset:true})]);
 const c=b.cloud(),asset=c.assets[0];
 const release=(central=c,selected=asset,expected='AAA')=>JSON.parse(JSON.stringify(b.ctx.testAssetMarkRelease_(central,selected,expected)));
 assert.deepEqual(release(),{code:'AAA',ownerMine:'sandra k'});
 assert.throws(()=>release(c,asset,'AAB'),/cambió/);
 assert.throws(()=>release(c,{...asset,isTestAsset:false}),/prueba/);
 assert.throws(()=>release({...c,assetMarkRegistry:[]}),/no coincide/);
 assert.throws(()=>release({...c,assets:[...c.assets,{id:'real',marcaPrevia:'AAA'}]}),/otra ficha/);
 assert.throws(()=>release({...c,assetMarkRegistry:[...c.assetMarkRegistry,{id:'histórico',code:'AAA'}]}),/otra ficha/);
 const externalAsset={...asset,nuevaMarca:'P-AA',mina:'Providencia'};
 const external={assets:[externalAsset],assetMarkRegistry:[{id:'ensayo',code:'P-AA',ownerMine:'providencia',scheme:'mine-prefix-v1'}]};
 assert.equal(release(external,externalAsset,'P-AA'),null);
 assert.equal(release({},{id:'sin-marca',isTestAsset:true},''),null);
});
test('una prueba no admite liberaciones históricas ni correcciones fuera del cierre',()=>{
 const b=backend();b.sync([pending('ensayo',{isTestAsset:true})]);
 const q={assetId:'ensayo',expectedMark:'AAA'};
 assert.throws(()=>b.ctx.adminReleaseLegacyMark_(q,admin),/finaliza su prueba/);
 assert.throws(()=>b.ctx.adminCorrectAssetMark_(q,admin),/finaliza su prueba/);
 const cloud=b.cloud(),asset=cloud.assets[0];
 const prior={id:'corrección-antigua',reservedForAssetId:asset.id,code:'ZZZ'};
 assert.throws(()=>b.ctx.testAssetMarkRelease_({...cloud,assetMarkRegistry:[...cloud.assetMarkRegistry,prior]},asset,'AAA'),/historial de marcación/);
});
test('un cliente antiguo no puede reabrir un activo cerrado ni modificar el recibo',()=>{
 const receipt={id:'cerrada',status:'closed',markRelease:{code:'ABC',ownerMine:'sandra k'}};
 const b=backend({closedTestAssets:[receipt],assets:[],novelties:[]});
 const reply=b.ctx.adminSyncAuthorized_({
  assets:[pending('cerrada'),pending('normal')],
  novelties:[{id:'evento-antiguo',assetId:'cerrada',syncState:'pending'}],
  closedTestAssets:[{id:'normal',status:'closed',syncState:'pending'}],
  closedTestAssetIds:[{id:'normal',syncState:'pending'}]
 },'',admin);
 assert.deepEqual(b.cloud().closedTestAssets,[receipt]);
 assert.deepEqual(b.cloud().assets.map(x=>x.id),['normal']);assert.deepEqual(b.cloud().novelties,[]);
 assert.deepEqual(Array.from(reply.data.closedTestAssetIds),['cerrada']);
 assert.equal(reply.data.closedTestAssets,undefined);
});
test('una implementación parcial bloquea el alta antes de asignar la marca',()=>{
 const b=backend();b.ctx.historyTestAssetArchiveReady_=()=>false;
 assert.throws(()=>b.sync([pending('prueba',{isTestAsset:true})]),/módulos de historial/);
 assert.equal(b.cloud().assets,undefined);
});
