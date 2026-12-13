const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync('produccion/history-query.js','utf8');
const query={series:['incomes'],from:'2026-10-01',to:'2026-10-31'};
function runtime(request,options={}){
 const context=vm.createContext({window:{},navigator:{onLine:true}});vm.runInContext(script,context);
 let token='session-a',epoch=1;const calls=[];
 const client=context.window.SKHistoryQuery.create({request:async payload=>{calls.push(payload);return request(payload)},session:()=>({token}),version:()=>epoch,warehouse:'produccion',sessionScope:'production',...options});
 return {client,calls,context,change:(next,e=epoch)=>{token=next;epoch=e},merge:context.window.SKHistoryQuery.merge};
}
const reply=(request,rows,total=rows.length,hasMore=false)=>({ok:true,protocol:'history-v1',offset:request.offset,total,rows,hasMore,archivedAt:'2026-12-13T18:00:00Z',revision:'revision-1'});
const entry=(id,quantity=1)=>({series:'incomes',confirmed:true,row:{id,kind:'income',cantidad:quantity,fechaISO:'2026-10-10',partId:'part',origen:'YT29'}});
test('history queries page with the current credentials and remain outside operational storage',async()=>{
 const rows=Array.from({length:205},(_,index)=>entry('row-'+index));
 const r=runtime(q=>reply(q,rows.slice(q.offset,q.offset+q.limit),rows.length,q.offset+q.limit<rows.length));
 assert.equal(r.calls.length,0);
 const result=await r.client.load(query);assert.equal(result.length,205);assert.equal(r.calls.length,2);
 assert.deepEqual(r.calls.map(q=>[q.action,q.token,q.sessionScope,q.warehouse,q.offset,q.limit]),[['historyQueryV1','session-a','production','produccion',0,200],['historyQueryV1','session-a','production','produccion',200,200]]);
 const operational={inventoryStock:[{quantity:7}],pending:[{id:'pending'}],incomes:[{...rows[0].row,cantidad:4},{id:'removed',deleted:true}]};
 const before=JSON.stringify(operational),combined=r.merge(operational,[...result,entry('removed',10)]);
 assert.equal(combined.incomes.find(row=>row.id==='row-0').cantidad,4);assert.equal(combined.incomes.find(row=>row.id==='removed').deleted,true);
 assert.equal(JSON.stringify(operational),before);assert.strictEqual(combined.inventoryStock,operational.inventoryStock);assert.strictEqual(combined.pending,operational.pending);
 r.context.navigator.onLine=false;assert.equal((await r.client.load(query)).length,205);assert.equal(r.calls.length,2);
 await assert.rejects(r.client.load({...query,from:'2026-09-01'}),/Conéctate/);assert.equal(r.calls.length,2);
});
test('a session or archive epoch change invalidates the memory cache and pending responses',async()=>{
 let release;const r=runtime(q=>new Promise(resolve=>release=()=>resolve(reply(q,[entry('private')]))));
 const loading=r.client.load(query);r.change('session-b');release();await assert.rejects(loading,/sesión cambiaron/);
 assert.equal(r.client.peek(query),undefined);
 const fresh=r.client.load(query);release();await fresh;assert.equal(r.calls.at(-1).token,'session-b');
 r.change('session-b',2);assert.equal(r.client.peek(query),undefined);
 r.change('');await assert.rejects(r.client.load(query),/Inicia sesión/);
});
test('missing, repeated and inconsistent pages are rejected without a partial ready result',async()=>{
 for(const make of [
  q=>({...reply(q,[entry('a')],2,false)}),
  q=>({...reply(q,[],1,true)}),
  q=>({...reply(q,[entry('a')]),protocol:'other'}),
  q=>({...reply(q,[{series:'assets',row:{id:'not-requested'}}])})
 ]){
  const r=runtime(make);await assert.rejects(r.client.load(query));assert.equal(r.client.peek(query).status,'error');assert.equal(r.client.peek(query).rows.length,0);
 }
 const r=runtime(q=>q.offset===0?reply(q,[entry('same')],2,true):reply(q,[entry('same')],2,false));
 await assert.rejects(r.client.load(query),/repetidas/);assert.equal(r.client.peek(query).rows.length,0);
 const changed=runtime(q=>q.offset===0?reply(q,[entry('a')],2,true):{...reply(q,[entry('b')],2,false),revision:'revision-2'});
 await assert.rejects(changed.client.load(query),/cambió durante/);assert.equal(changed.client.peek(query).rows.length,0);
});
test('simultaneous render calls share one query and notify once the complete range is ready',async()=>{
 let release;const r=runtime(q=>new Promise(resolve=>release=()=>resolve(reply(q,[entry('one')]))));
 let renders=0;const redraw=()=>renders++;
 assert.equal(r.client.view(query,redraw).status,'loading');r.client.view(query,redraw);
 assert.equal(r.calls.length,1);release();await r.client.load(query);
 assert.equal(renders,1);assert.equal(r.client.view(query,redraw).status,'ready');
});
test('linked movements outside a range load by ID before the complete query becomes ready',async()=>{
 const original={...entry('original'),row:{...entry('original').row,reversalMovementId:'reverse'}},reverse={...entry('reverse'),row:{...entry('reverse').row,reversalOf:'original'}};
 const r=runtime(q=>reply(q,[q.id?reverse:original]),{relatedIds:item=>[item.row.reversalOf,item.row.reversalMovementId]});
 const rows=await r.client.load(query);
 assert.deepEqual(Array.from(rows,row=>row.row.id),['original','reverse']);
 assert.equal(r.calls.length,2);assert.equal(r.calls[1].id,'reverse');assert.equal(r.calls[1].from,undefined);assert.equal(r.calls[1].to,undefined);
 const changed=runtime(q=>({...reply(q,[q.id?reverse:original]),revision:q.id?'revision-2':'revision-1'}),{relatedIds:item=>[item.row.reversalOf,item.row.reversalMovementId]});
 await assert.rejects(changed.client.load(query),/cambió durante/);assert.equal(changed.client.peek(query).rows.length,0);
});
test('archive confirmation is preserved in read-only copies without promoting rejected or pending records',()=>{
 const r=runtime(()=>{}),api=r.context.window.SKHistoryQuery;
 const raw=[{...entry('unconfirmed'),confirmed:false},{...entry('pending'),confirmed:false,row:{...entry('pending').row,syncState:'pending'}},{...entry('rejected'),confirmed:false,row:{...entry('rejected').row,status:'rejected'}},{...entry('bridge'),confirmed:false,row:{...entry('bridge').row,bridgePending:true}},entry('confirmed')];
 const before=JSON.stringify(raw),merged=r.merge({incomes:[]},raw);
 assert.deepEqual(Array.from(merged.incomes,row=>api.rowStatus(row)),['unconfirmed','pending','review','pending','confirmed']);
 assert.equal(merged.incomes.filter(api.confirmed).length,1);assert.equal(JSON.stringify(raw),before);
 const current={incomes:[{...raw[0].row},{...raw[1].row,cantidad:2}]};
 const view=r.merge(current,raw);assert.equal(view.incomes.find(row=>row.id==='unconfirmed')._historyConfirmed,false);
 assert.equal(view.incomes.find(row=>row.id==='pending')._historyConfirmed,undefined);assert.equal(view.incomes.find(row=>row.id==='pending').cantidad,2);
});
test('historical transfers use their original Bogota date without changing operational records or stock',()=>{
 const r=runtime(()=>{}),original={id:'transfer',kind:'transfer_in',fechaISO:'2026-10-15',sourceDeliveryId:'delivery',sourceCreatedAt:'2026-10-14T02:30:00.000Z',quantity:4,status:'synced'};
 const snapshot={warehouseMovements:[original],balances:[{itemId:'part',quantity:20}]},before=JSON.stringify(snapshot);
 const combined=r.merge(snapshot,[{series:'warehouseMovements',confirmed:true,row:original}]);
 assert.equal(combined.warehouseMovements[0].fechaISO,'2026-10-13');assert.equal(original.fechaISO,'2026-10-15');assert.equal(JSON.stringify(snapshot),before);assert.strictEqual(combined.balances,snapshot.balances);
});
test('Production report history supplies old periods while the operational snapshot remains compact',async()=>{
 const app=fs.readFileSync('produccion/app.js','utf8'),part={id:'part',clase:'YT',detalle:'29',numero:'1',nombre:'Repuesto'};
 const archived=[entry('income',8),{series:'consumptions',confirmed:true,row:{...entry('used').row,kind:undefined,cantidad:3}},{...entry('unconfirmed',100),confirmed:false},{series:'consumptions',confirmed:false,row:{...entry('bad-used').row,kind:undefined,cantidad:500}}],calls=[];
 const state={historyState:{version:1,epoch:1},incomes:[],consumptions:[],pending:[],parts:[part],inventoryCriteria:[],stockSnapshot:{at:'2026-12-13T18:00:00Z',revision:'balance',balances:[{origin:'YT29',partId:part.id,quantity:50}]}};
 const context=vm.createContext({window:{addEventListener(){}},navigator:{onLine:true},state,session:{token:'production-session'},api:async(action,payload)=>{calls.push({action,...payload});return reply(payload,archived)},incomeAction(){},document:{getElementById(){}}});
 vm.runInContext(script,context);vm.runInContext(fs.readFileSync('spare-catalog.js','utf8'),context);vm.runInContext(fs.readFileSync('produccion/consumption-reports.js','utf8'),context);
 vm.runInContext(app.slice(app.indexOf('let productionHistoryService'),app.indexOf('function incomeEditable(')),context);
 const request={...query,series:['incomes','consumptions']},note={},before=JSON.stringify(state);
 assert.equal(context.productionHistoryData(request,note,()=>{}),null);assert.match(note.textContent,/Consultando/);
 await context.productionHistory().load(request);
 const combined=context.productionHistoryData(request,note,()=>{}),report=context.window.SKConsumptionReports;
 const rows=report.aggregate({state:combined,catalog:()=>[part],compareParts:()=>0,incomeMovements:s=>s.incomes},'YT29',{from:query.from,to:query.to});
 assert.equal(rows[0].income,8);assert.equal(rows[0].consumed,3);assert.equal(calls.length,1);assert.equal(calls[0].token,'production-session');
 assert.equal(JSON.stringify(state),before);assert.strictEqual(combined.stockSnapshot,state.stockSnapshot);
});
