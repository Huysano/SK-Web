const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{IDBFactory}=require('fake-indexeddb');
const code=fs.readFileSync('produccion/warehouse-store.js','utf8');
function runtime(factory=new IDBFactory(),scope){const context=vm.createContext({indexedDB:factory,window:{SKWarehouseScope:scope}});vm.runInContext(code,context);return{store:context.window.SKProductionWarehouseStore,factory};}
const op=id=>({id,kind:'income',itemId:'tool',quantity:5,fechaISO:'2026-11-17',personId:'person'});
const response=(sent,cursor=sent.length)=>({ok:true,protocol:'production-warehouse-v1',cursor,rows:sent.map((request,i)=>({...request,revision:i+1,requestSignature:JSON.stringify(request)})),receipts:sent.map(row=>({id:row.id,status:'accepted'})),balances:[{itemId:'tool',quantity:5*sent.length}],roles:['warehouse'],settings:{enabled:true},catalog:{criteria:[],assets:[],personal:[]},syncedAt:new Date().toISOString()});
test('offline queue survives reopen and never crosses accounts',async()=>{
 const {store,factory}=runtime();await store.queue('a',op('one'));await store.queue('b',op('two'));
 const reopened=runtime(factory).store;assert.equal((await reopened.read('a')).pending[0].id,'one');assert.equal((await reopened.read('b')).pending[0].id,'two');
});
test('offline openings precede subsequent deliveries on retry regardless of UUID or inventory date',async()=>{
 const {store,factory}=runtime();
 const opening={...op('z-opening'),kind:'opening',createdAt:'2026-11-17T18:00:00Z'};
 const delivery={...op('a-delivery'),kind:'delivery',fechaISO:'2026-11-16',createdAt:'2026-11-17T18:01:00Z'};
 await store.queue('a',opening);await store.queue('a',delivery);
 const reopened=runtime(factory).store,{pending}=await reopened.read('a');
 assert.deepEqual(JSON.parse(JSON.stringify(pending)),[opening,delivery]);
 await reopened.reconcile('a',response(pending),pending);
 assert.equal((await reopened.read('a')).pending.length,0);
});
test('la hora editada de Obras sobrevive al cierre y no reordena la cola offline',async()=>{
 const {store,factory}=runtime(new IDBFactory(),'obras');
 const income={...op('z-income'),createdAt:'2026-12-14T18:00:00Z'};
 const delivery={...op('a-delivery'),kind:'delivery',fechaISO:'2026-12-13',horaRegistro:'06:15:20',createdAt:'2026-12-14T18:01:00Z'};
 await store.queue('a',income);await store.queue('a',delivery);
 const reopened=runtime(factory,'obras').store,{pending}=await reopened.read('a');
 assert.deepEqual(JSON.parse(JSON.stringify(pending)),[income,delivery]);
 const result={...response(pending),protocol:'obras-warehouse-v1'};
 result.rows[1].recordedAt=delivery.createdAt;result.rows[1].createdAt='2026-12-14T19:00:00Z';
 await reopened.reconcile('a',result,pending);
 const state=await reopened.read('a'),saved=state.records.find(row=>row.id===delivery.id);
 assert.equal(state.pending.length,0);assert.equal(saved.horaRegistro,'06:15:20');assert.equal(saved.recordedAt,delivery.createdAt);
});
test('Obras conserva el pendiente si el servidor no confirma explícitamente la hora elegida',async()=>{
 const {store}=runtime(new IDBFactory(),'obras');
 const request={...op('manual-delivery'),kind:'delivery',horaRegistro:'06:15:20'};await store.queue('a',request);
 for(const missingHour of [undefined,'06:15:21']){
  const result={...response([request]),protocol:'obras-warehouse-v1'};
  if(missingHour===undefined)delete result.rows[0].horaRegistro;else result.rows[0].horaRegistro=missingHour;
  await assert.rejects(store.reconcile('a',result,[request]),/no confirmó la hora/);
  const state=await store.read('a');assert.equal(state.pending[0].horaRegistro,request.horaRegistro);assert.equal(state.cursor,undefined);assert.equal(state.records.length,0);
 }
 await store.reconcile('a',{...response([request]),protocol:'obras-warehouse-v1'},[request]);
 assert.equal((await store.read('a')).pending.length,0);
});
test('el tamaño y la unidad deben volver confirmados antes de quitar un alta de la cola',async()=>{
 const {store}=runtime(),request={...op('alta'),newAsset:{id:'pulidora',tamano:4.5,unidadTamano:'in'}};
 await store.queue('a',request);
 for(const newAsset of [undefined,{tamano:7,unidadTamano:'in'},{tamano:4.5,unidadTamano:'ft'}]){
  const result=response([request]);result.rows[0].newAsset=newAsset;
  await assert.rejects(store.reconcile('a',result,[request]),/no confirmó el tamaño/);
  assert.equal((await store.read('a')).pending[0].newAsset.tamano,4.5);
 }
 await store.reconcile('a',response([request]),[request]);
 assert.equal((await store.read('a')).pending.length,0);
});
test('a response cannot delete work added while its request was running',async()=>{
 const {store}=runtime(),one=op('one'),two=op('two');await store.queue('a',one);await store.queue('a',two);
 await store.reconcile('a',response([one]),[one]);const state=await store.read('a');assert.equal(state.pending.length,1);assert.equal(state.pending[0].id,'two');assert.equal(state.records.length,1);
});
test('missing receipts, missing incremental records, or mismatched payload preserve pending and cursor',async()=>{
 const {store}=runtime(),one=op('one');await store.queue('a',one);
 for(const mutate of [r=>r.receipts=[],r=>r.rows[0].requestSignature='wrong',r=>r.cursor=2]){
  const r=response([one]);mutate(r);await assert.rejects(store.reconcile('a',r,[one]));assert.equal((await store.read('a')).pending.length,1);assert.equal((await store.read('a')).cursor,undefined);
 }
});
test('a rejected record remains reviewable and explicit removal does not touch confirmed history',async()=>{
 const {store}=runtime(),one=op('one'),two=op('two');await store.queue('a',one);await store.queue('a',two);
 const result=response([one]);result.receipts.push({id:two.id,status:'rejected',error:'Sin existencias'});await store.reconcile('a',result,[one,two]);
 let current=await store.read('a');assert.equal(current.pending[0].syncRejected,true);await store.discard('a',current.pending[0]);current=await store.read('a');assert.equal(current.records.length,1);assert.equal(current.pending.length,0);
});
test('incremental reconciliation and replay keep one confirmed event per ID',async()=>{
 const {store}=runtime(),one=op('one');await store.queue('a',one);await store.reconcile('a',response([one]),[one]);
 const r={...response([]),catalog:undefined,cursor:1};await store.reconcile('a',r,[]);assert.equal((await store.read('a')).records.length,1);
});
test('a compact reset starts after its base revision, keeps open loans and preserves offline work',async()=>{
 const {store}=runtime(),old=op('old'),waiting=op('waiting');await store.reconcile('a',{...response([old]),receipts:[]},[]);await store.queue('a',waiting);
 const loan={...op('loan'),kind:'loan',revision:2,status:'synced'},recent={...op('recent'),revision:101,status:'synced'};
 const compact={...response([]),reset:true,cursor:101,historyBaseRevision:100,historyState:{version:1,epoch:1},pinnedRows:[loan],rows:[recent],balances:[{itemId:'tool',quantity:17}]};
 await store.reconcile('a',compact,[]);const saved=await store.read('a');
 assert.deepEqual(Array.from(saved.records,row=>row.id).sort(),['loan','recent']);assert.equal(saved.pending[0].id,waiting.id);assert.equal(saved.balances[0].quantity,17);
 const next={...compact,reset:false,rows:[{...recent,id:'next',revision:102}],cursor:102,pinnedRows:[]};await store.reconcile('a',next,[]);
 assert.equal((await store.read('a')).records.length,3);
});
test('old warehouse receipts validate without replaying archived records into the operational ledger',async()=>{
 const {store}=runtime(),request=op('archived-retry');await store.queue('a',request);
 const compact={...response([]),reset:true,cursor:100,historyBaseRevision:100,historyState:{version:1,epoch:1},pinnedRows:[],rows:[],balances:[{itemId:'tool',quantity:9}],receipts:[{id:request.id,status:'already-applied'}],confirmationRows:[{...request,revision:5,requestSignature:JSON.stringify(request)}]};
 await store.reconcile('a',compact,[request]);const saved=await store.read('a');
 assert.equal(saved.pending.length,0);assert.equal(saved.records.length,0);assert.equal(saved.balances[0].quantity,9);assert.equal(saved.confirmationRows,undefined);
});
test('compact history cannot hide a missing recent revision or change epoch without a reset',async()=>{
 const {store}=runtime(),request=op('waiting');await store.queue('a',request);
 const compact={...response([]),reset:true,cursor:102,historyBaseRevision:100,historyState:{version:1,epoch:1},pinnedRows:[],rows:[{...op('recent'),revision:102}]};
 await assert.rejects(store.reconcile('a',compact,[]),/Faltan movimientos/);assert.equal((await store.read('a')).pending.length,1);
 compact.rows.unshift({...op('first'),revision:101});await store.reconcile('a',compact,[]);
 await assert.rejects(store.reconcile('a',{...compact,reset:false,historyState:{version:1,epoch:2},rows:[]},[]),/historial cambió/);
 assert.equal((await store.read('a')).historyState.epoch,1);assert.equal((await store.read('a')).pending.length,1);
});

test('el cierre quita confirmados y pendientes de la prueba sólo en la cuenta sincronizada',async()=>{
 const factory=new IDBFactory(),{store}=runtime(factory,'desmin'),account='bodega',assetId='activo-de-prueba';
 const base={...response([]),protocol:'desmin-warehouse-v1',cursor:2,rows:[{id:'confirmado-real',revision:1},{id:'confirmado-prueba',revision:2,assetId}]};
 await store.reconcile(account,base,[]);
 const viejo={...op('rechazo-anterior'),assetId},revAntReal={...op('rechazado-real'),assetId:'real'};
 await store.queue(account,viejo);await store.queue(account,revAntReal);
 await store.reconcile(account,{...base,rows:[],receipts:[viejo,revAntReal].map(r=>({id:r.id,status:'rejected',error:'Revisar'}))},[viejo,revAntReal]);
 const tarde={...op('pendiente-prueba'),newAsset:{id:assetId}},tardeReal=op('pendiente-real'),nuevo=op('real-nuevo');
 for(const row of [tarde,tardeReal,nuevo])await store.queue(account,row);
 await store.queue('otra-cuenta',tarde);
 const result={...base,cursor:4,reset:true,warehouseCleanupRevision:3,historyBaseRevision:3,pinnedRows:[base.rows[0]],closedTestAssetIds:[assetId],
  rows:[{...tardeReal,revision:4,requestSignature:JSON.stringify(tardeReal)}],
  receipts:[{id:tarde.id,status:'rejected',closedTestAssetId:assetId},{id:tardeReal.id,status:'accepted'}]};
 await assert.rejects(store.reconcile(account,{...result,receipts:[{...result.receipts[0],closedTestAssetId:'ficha-distinta'},result.receipts[1]]},[tarde,tardeReal]),/no corresponde/);
 await store.reconcile(account,result,[tarde,tardeReal]);
 const fresh=await runtime(factory,'desmin').store.read(account);
 assert.deepEqual(Array.from(fresh.records,row=>row.id).sort(),['confirmado-real',tardeReal.id]);
 assert.deepEqual(Array.from(fresh.pending,row=>row.id).sort(),[nuevo.id,revAntReal.id].sort());
 assert.equal(fresh.pending.find(row=>row.id===revAntReal.id).syncRejected,true);
 assert.equal((await store.read('otra-cuenta')).pending[0].id,tarde.id);
 await assert.rejects(store.reconcile(account,{...base,reset:true},[]),/cierre/);
});

test('el consumo en una bodega conserva el equipo y el pendiente hasta recibir la identidad confirmada',async()=>{
 const {store}=runtime(),request={...op('cadena'),kind:'delivery',equipmentAssetId:'sierra'};
 await store.queue('a',request);
 for(const id of [undefined,'otra']){
  const result=response([request]);result.rows[0].equipmentAssetId=id;
  await assert.rejects(store.reconcile('a',result,[request]),/no confirmó la motosierra/);
  const local=await store.read('a');assert.equal(local.pending[0].equipmentAssetId,'sierra');assert.equal(local.records.length,0);
 }
 await store.reconcile('a',response([request]),[request]);
 const local=await store.read('a');assert.equal(local.pending.length,0);assert.equal(local.records[0].equipmentAssetId,'sierra');
});
