const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto'),{IDBFactory}=require('fake-indexeddb');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
async function tab(factory){
 const window={addEventListener(){},dispatchEvent(){}};
 const ctx=vm.createContext({window,indexedDB:factory,crypto:webcrypto,document:{querySelector:()=>null},navigator:{},Event:class{}});
 vm.runInContext(read('app.js').split('const PARTS=')[0],ctx);
 await ctx.openDB();vm.runInContext(read('sync-latest.js'),ctx);
 return {ctx,rows:async name=>clone(await ctx.all(name)),write:(data,sent)=>window.writeSyncedSnapshot(data,sent)};
}
test('se descarta la prueba cerrada, incluida su cola y la de otras pestañas, sin tocar otros registros',async()=>{
 const factory=new IDBFactory(),a=await tab(factory),b=await tab(factory);
 const state={version:1,epoch:1,compactedAt:'2026-12-16T00:00:00Z',cutoffAt:'2026-12-10T00:00:00Z'};
 const tables=['assets','novelties','blendingIncomes','blendingDeliveries'],snapshot={closedTestAssetIds:['prueba'],historyState:state,updatedAt:'2026-12-18T00:00:00Z'};
 for(const name of tables){
  const base=name==='assets'?{id:'prueba'}:{id:'mov-'+name,assetId:'prueba'};
  const real=name==='assets'?{id:'real'}:{id:'mov-real-'+name,assetId:'real'};
  await b.ctx.put(name,{...base,syncState:'pending',observaciones:'Otra pestaña'});
  await b.ctx.put(name,{...real,syncState:'pending',observaciones:'Conservar'});
  snapshot[name]=[{...base,syncState:'synced'}];
 }
 await b.ctx.put('inventoryStock',{id:'prueba',quantity:51,syncState:'pending'});
 snapshot.inventoryStock=[];
 await a.write(snapshot);
 for(const name of tables){
  const [expected,...others]=await b.rows(name);
  assert.equal(expected.observaciones,'Conservar');assert.equal(expected.syncState,'pending');assert.equal(others.length,0);
  const stale=name==='assets'?{id:'prueba'}:{id:'mov-tardío',assetId:'prueba'};
  await assert.rejects(b.ctx.put(name,{...stale,syncState:'pending'}),/prueba.*cerrada/);
  assert.equal((await b.rows(name)).length,1);
  assert.equal(await b.ctx.replaceStoreRows(name,[stale],[],{historyState:state,snapshotAt:'2026-12-17T00:00:00Z'}),false);
  assert.equal(await b.ctx.replaceStoreRows(name,[stale],[],{historyState:state,snapshotAt:'2026-12-19T00:00:00Z'}),true);
  assert.equal((await b.rows(name)).length,1);
 }
 assert.equal((await b.rows('inventoryStock'))[0].quantity,51);
 await assert.rejects(b.ctx.putHistoricalChange('novelties',{id:'antigua'},{id:'antigua',assetId:'prueba',syncState:'pending'}),/prueba.*cerrada/);
});
test('un dispositivo sin archivo histórico tampoco resucita una prueba cerrada',async()=>{
 const a=await tab(new IDBFactory());
 await a.write({assets:[],closedTestAssetIds:['cerrado']});
 await a.write({assets:[{id:'cerrado'},{id:'real'}]});
 assert.deepEqual(await a.rows('assets'),[{id:'real'}]);
});
test('un cierre parcial limpia las tablas omitidas sin borrar datos reales ni cambiar su fecha de descarga',async()=>{
 const c=await tab(new IDBFactory()),date='2026-12-17T00:00:00Z',state={version:1,epoch:1,compactedAt:date,cutoffAt:'2026-12-10T00:00:00Z'};
 await c.write({novelties:[{id:'n1',assetId:'ensayo'},{id:'n2',assetId:'real'}],historyState:state,updatedAt:date});
 await c.ctx.put('blendingIncomes',{id:'i3',assetId:'ensayo',syncState:'pending'});
 await c.ctx.put('assets',{id:'ensayo',syncState:'pending'});
 await c.write({closedTestAssetIds:['ensayo']});
 assert.deepEqual(await c.rows('novelties'),[{id:'n2',assetId:'real'}]);
 assert.deepEqual(await c.rows('blendingIncomes'),[]);
 assert.deepEqual(await c.rows('assets'),[]);
 assert.equal(await c.ctx.replaceStoreRows('novelties',[{id:'atrasado'}]),false);
});
