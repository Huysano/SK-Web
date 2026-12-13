const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runtime,movement,part,date}=require('./production-client-fixture.cjs');

test('an old opening pending remains available for administrative review after rejection',async()=>{
 const r=runtime(),pending=movement('legacy-opening-001','initial',0,{editOpeningDate:true,correctionId:'opening-revision-01'});
 await r.queue([pending]);const api=r.c.api;
 r.c.api=async(action,payload)=>{
  const result=await api(action,{...payload,pending:[],datedOpeningBatch:undefined});
  return {...result,ack:[],acknowledgements:[{id:pending.id,status:'rejected',error:'Los saldos se administran en SK Web.'}]};
 };
 await r.c.sync();assert.equal(r.read().pending.length,1);assert.equal(r.read().pending[0].cantidad,0);
 assert.equal(r.read().pending[0].correctionId,pending.correctionId);assert.equal(r.read().pending[0].syncRejected,true);
 const [review]=r.c.inventoryPendingRecords();assert.equal(review.row.id,pending.id);assert.match(review.error,/SK Web/);
 assert.equal(r.c.stockFor(part,'YT29'),24);
});
test('a confirmed opening still reconciles an old queued copy after a lost response',async()=>{
 const opening=movement('initial-0000000001','initial',4,{correctionId:'opening-revision-01',openingFromDate:true,fechaISO:date});
 const r=runtime({incomes:[opening]});await r.queue([{...opening,editOpeningDate:true}]);
 await r.c.sync();assert.equal(r.read().pending.length,0);assert.equal(r.central().incomes.length,1);assert.equal(r.c.stockFor(part,'YT29'),4);
});
test('discard only removes the exact reviewed rejection and retains other pending movements',()=>{
 const r=runtime(),old=movement('legacy-opening-001','initial',0,{syncRejected:true,syncError:'Revisión'}),income=movement('new-income-000001','income',2);
 const state={pending:[old,income]},entry={type:'movement',row:old};
 const next=r.c.discardInventoryPending(state,entry);
 assert.equal(next.pending.length,1);assert.equal(next.pending[0].id,income.id);assert.equal(state.pending.length,2);
 assert.throws(()=>r.c.discardInventoryPending({...state,pending:[{...old,cantidad:3},income]},entry),/cambió/);
 assert.throws(()=>r.c.discardInventoryPending({...state,pending:[{...old,syncRejected:false},income]},entry),/cambió/);
});
test('old count requests retain complete values and cannot be discarded after a concurrent change',()=>{
 const r=runtime(),request={id:'count-00000000001',action:'submit',revision:'revision-000000001',origin:'YT29',date,values:[{partId:part.id,physical:0}]};
 const state={countQueue:[request],countSyncError:'Administración en SK Web',inventoryCounts:[]};
 const [entry]=r.c.inventoryPendingRecords(state);assert.equal(entry.row.values[0].physical,0);
 const next=r.c.discardInventoryPending(state,entry);assert.equal(next.countQueue.length,0);assert.equal(state.countQueue.length,1);
 assert.throws(()=>r.c.discardInventoryPending({...state,countQueue:[{...request,revision:'new-revision'}]},entry),/cambió/);
});

test('previously synchronized inventory drafts remain visible and exportable without allowing edits',()=>{
 const r=runtime(),draft={id:'saved-draft',origin:'YT29',date,status:'draft',values:[{partId:part.id,physical:3}]};
 const submitted={...draft,id:'submitted-draft',status:'submitted'};
 const state={inventoryCounts:[draft,submitted,{...draft,id:'closed-draft',status:'closed'}],countQueue:[]};
 const entries=r.c.inventoryPendingRecords(state);assert.equal(entries.length,2);
 assert.equal(entries[0].type,'draft');assert.equal(entries[0].row.values[0].physical,3);assert.equal(entries[0].rejected,false);
 assert.match(entries[1].error,/REVISIÓN/);assert.equal(state.inventoryCounts.length,3);
});
