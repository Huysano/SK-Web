const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto'),{IDBFactory}=require('fake-indexeddb');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8'),clone=value=>JSON.parse(JSON.stringify(value));
const at='2026-12-13T12:00:00.000Z',state={version:1,epoch:1,compactedAt:at,cutoffAt:'2026-12-06T12:00:00.000Z'};
async function client(factory=new IDBFactory()){
 const window={addEventListener(){},dispatchEvent(){},SKAdminAuth:{requireActive(){}}};
 const ctx=vm.createContext({window,indexedDB:factory,crypto:webcrypto,console,document:{querySelector:()=>null},navigator:{},Event:class{}});
 vm.runInContext(read('app.js').split('const PARTS=')[0],ctx);await ctx.openDB();
 return {ctx,window,db:vm.runInContext('db',ctx),put:(table,row)=>ctx.put(table,clone(row)),rows:async table=>clone(await ctx.all(table)),replace:(table,rows,sent=[],epoch=1,snapshotAt=at)=>ctx.replaceStoreRows(table,clone(rows),clone(sent),{historyState:{...state,epoch},snapshotAt})};
}
test('snapshot compacto elimina confirmados antiguos y conserva pendientes concurrentes',async()=>{
 const c=await client(),old={id:'old',syncState:'synced'},sent={id:'edit',syncState:'pending',updatedAt:at,notes:'Enviado'};
 await c.put('novelties',old);await c.put('novelties',{...sent,notes:'Editado en otra pestaña'});await c.put('novelties',{id:'new',syncState:'pending'});
 await c.replace('novelties',[{...sent,syncState:'synced'}],[sent]);
 const rows=await c.rows('novelties');assert.deepEqual(rows.map(row=>row.id),['edit','new']);assert.equal(rows[0].notes,'Editado en otra pestaña');assert.ok(rows.every(row=>row.syncState==='pending'));
});
test('una segunda pestaña no borra una ficha pendiente con la misma fecha',async()=>{
 const factory=new IDBFactory(),a=await client(factory),b=await client(factory),sent={id:'asset',syncState:'pending',updatedAt:at,serial:'Original'};
 await a.put('assets',sent);await b.put('assets',{...sent,serial:'Corregido'});
 await a.replace('assets',[{...sent,syncState:'synced'}],[sent]);assert.equal((await b.rows('assets'))[0].serial,'Corregido');assert.equal((await b.rows('assets'))[0].syncState,'pending');
});
test('los recibos de ajustes nuevos sobreviven a la descarga anterior y desaparecen en el próximo corte confirmado',async()=>{
 const c=await client();
 for(const row of [{id:'archived',syncState:'synced',syncedAt:'2026-01-01T00:00:00Z'},{id:'late',syncState:'synced',localConfirmedAt:'2026-12-13T12:01:00.000Z'},{id:'queued',syncState:'pending'}])await c.put('warehouseQuantityHistory',row);
 await c.replace('warehouseQuantityHistory',[]);assert.deepEqual((await c.rows('warehouseQuantityHistory')).map(row=>row.id),['late','queued']);
 await c.replace('warehouseQuantityHistory',[],[],2,'2026-12-13T12:02:00.000Z');assert.deepEqual((await c.rows('warehouseQuantityHistory')).map(row=>row.id),['queued']);
});
test('una descarga anterior, incluso de cliente sin protocolo, no repuebla el histórico ya compactado',async()=>{
 const c=await client();await c.replace('novelties',[{id:'recent',syncState:'synced'}],[],2);
 assert.equal(await c.replace('novelties',[{id:'old',syncState:'synced'}],[],1),false);
 assert.equal(await c.ctx.replaceStoreRows('novelties',[{id:'legacy'}]),false);
 assert.deepEqual((await c.rows('novelties')).map(row=>row.id),['recent']);
});
test('en el mismo corte una descarga más antigua no sustituye una más nueva',async()=>{
 const c=await client();await c.replace('actas',[{id:'current',syncState:'synced'}],[],1,'2026-12-13T12:03:00.000Z');
 assert.equal(await c.replace('actas',[],[],1,'2026-12-13T12:02:00.000Z'),false);assert.equal((await c.rows('actas'))[0].id,'current');
});
test('metadata conserva solo el índice de números y no crea documentos ni pendientes',async()=>{
 const c=await client();await c.ctx.saveHistoryMetadata({historyState:state,updatedAt:at,historyDocumentIndex:[{id:'archived-document',consecutivo:100,fecha:'2026-11-01'}]});
 assert.deepEqual(await c.rows('actas'),[]);
 const saved=await c.ctx.idbResult(c.db.transaction('historyMetadata').objectStore('historyMetadata').get('global'));
 assert.equal(saved.historyDocumentIndex[0].consecutivo,100);assert.equal(saved.historyState.epoch,1);assert.equal(saved.syncState,undefined);
 await c.ctx.saveHistoryMetadata({historyState:{...state,epoch:2},updatedAt:'2026-12-13T13:00:00.000Z'});await c.ctx.saveHistoryMetadata({historyState:state,updatedAt:at,historyDocumentIndex:[]});
 assert.equal((await c.ctx.idbResult(c.db.transaction('historyMetadata').objectStore('historyMetadata').get('global'))).historyDocumentIndex.length,1);
});
test('editar un documento seleccionado del archivo encola únicamente ese cambio y protege ediciones de otra pestaña',async()=>{
 const c=await client(),original={id:'archived',updatedAt:at,syncState:'synced',motivo:'Antes'},changed={...original,updatedAt:'2026-12-13T12:05:00.000Z',syncState:'pending',motivo:'Corregido'};
 await c.ctx.putHistoricalChange('actas',original,changed);assert.equal((await c.rows('actas')).length,1);assert.equal((await c.rows('actas'))[0].syncState,'pending');
 await assert.rejects(c.ctx.putHistoricalChange('actas',original,{...changed,motivo:'Otro cambio'}),/registro cambió/);assert.equal((await c.rows('actas'))[0].motivo,'Corregido');
});
