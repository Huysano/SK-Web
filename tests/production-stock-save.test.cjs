const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runtime,movement,part}=require('./production-client-fixture.cjs');

test('operational income saves offline and synchronizes without changing the opening balance',async()=>{
 const r=runtime();r.c.navigator.onLine=false;await r.save();
 assert.equal(r.read().pending.length,1);assert.equal(r.read().pending[0].kind,'income');
 assert.equal(r.c.stockFor(part,'YT29'),28);assert.match(r.c.formMessage,/PENDIENTE/);
 r.c.navigator.onLine=true;await r.c.sync();
 assert.equal(r.read().pending.length,0);assert.equal(r.central().incomes[0].cantidad,4);
 assert.equal(r.central().incomes.at(-1).cantidad,4);
});
test('satellite roles cannot create opening balances or stock adjustments',async()=>{
 for(const role of ['admin','assistant','warehouse','mechanic'])for(const kind of ['initial','adjustment']){
  const r=runtime();r.c.session.user.role=role;await r.save(kind);
  assert.equal(r.read().pending.length,0);assert.match(r.c.formMessage,/permiso/);
 }
});
test('a double tap records an operational income once and clears only after local storage commits',async()=>{
 const r=runtime(),persist=r.c.changeState;let finish;
 r.c.changeState=(...args)=>new Promise((resolve,reject)=>{finish=()=>persist(...args).then(resolve,reject)});
 const saved=r.save();await r.save();assert.equal(r.read().pending.length,0);assert.equal(r.form.elements.cantidad.value,'4');
 await finish();await saved;assert.equal(r.read().pending.length,1);assert.equal(r.form.elements.cantidad.value,'');
});
test('a failed local write leaves the income ready to retry',async()=>{
 const r=runtime();r.c.changeState=async()=>{throw Error('Falló el almacenamiento local')};await r.save();
 assert.equal(r.form.elements.cantidad.value,'4');assert.equal(r.form.elements.partId.value,part.id);assert.equal(r.c.saving,false);
 assert.match(r.c.formMessage,/Falló/);assert.equal(r.read().pending.length,0);
});
test('a lost response retries the same income without applying it twice',async()=>{
 const r=runtime();await r.save();const api=r.c.api;
 r.c.api=async(...args)=>{await api(...args);throw Error('Respuesta perdida')};await r.c.sync();
 assert.equal(r.read().pending.length,1);assert.equal(r.central().incomes.length,3);
 r.c.api=api;await r.c.sync();assert.equal(r.read().pending.length,0);assert.equal(r.central().incomes.length,3);
});
test('a rejected first row does not starve a thousand operational records',async()=>{
 const r=runtime(),bad=movement('bad-income-00001','income',1,{partId:'unknown'});
 const good=Array.from({length:1000},(_,i)=>movement('income-batch-'+String(i).padStart(5,'0'),'income',1));
 await r.queue([bad,...good]);let calls=0,maxBatch=0;const api=r.c.api;
 r.c.api=async(action,payload)=>{calls++;maxBatch=Math.max(maxBatch,payload.pending.length);return api(action,payload)};
 await r.c.sync();assert.equal(maxBatch,1000);assert.equal(calls,2);
 assert.equal(r.read().pending.length,1);assert.equal(r.read().pending[0].id,bad.id);assert.equal(r.read().pending[0].syncRejected,true);
 assert.equal(r.c.stockFor(part,'YT29'),1024);
});
test('legacy clients keep rejected batches instead of losing part of the request',()=>{
 const r=runtime();assert.throws(()=>r.backend.productionSync_({pending:[movement('good-income-0001','income',2),movement('bad-income-00001','income',-1)]}),/Cantidad/);
 assert.equal(r.central().incomes.length,2);
});
