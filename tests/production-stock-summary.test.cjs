const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('produccion/app.js','utf8');
const part={id:'part10',clase:'YT',detalle:'29',numero:'10',nombre:'O-ring'};
const criterion={id:'criterion10',productionPartId:'part10',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'10',spareItemName:'O-ring'};
const date='2026-11-10';
const movement=(id,kind,cantidad,extra={})=>({id,kind,cantidad,partId:part.id,origen:'YT29',fechaISO:date,...extra});
const close=(extra={})=>({id:'close',origin:'YT29',date:'2026-10-31',status:'closed',closedAt:'2026-10-31T20:00:00.000Z',rows:[{partId:part.id,aliases:[part.id,criterion.id],physical:4}],...extra});
function runtime(snapshot={}){
 const c=vm.createContext({window:{addEventListener(){}},state:{parts:[part],inventoryCriteria:[criterion],incomes:[],consumptions:[],pending:[],...snapshot},today:()=>date});
 vm.runInContext(fs.readFileSync('spare-catalog.js','utf8'),c);c.catalog=()=>c.window.SKSpareCatalog.merge(c.state.parts,c.state.inventoryCriteria);
 vm.runInContext(source.slice(source.indexOf('const incomeMovements='),source.indexOf('function filterParts(')),c);return c;
}
test('historical openings and adjustments remain separate from operational income and consumption',()=>{
 const c=runtime({incomes:[movement('initial','initial',4),movement('old-income','income',20,{fechaISO:'2026-09-01'}),movement('income','income',5),movement('adjust','adjustment',-2,{target:7})],consumptions:[movement('consume',undefined,5)]});
 const total=c.countTotals('YT29','',[part]).get(part.id),before=JSON.stringify(c.state);
 assert.equal(total.opening,4);assert.equal(total.incomes,25);assert.equal(total.consumptions,5);assert.equal(total.adjustments,-2);
 assert.equal(c.stockFor(part,'YT29'),24);assert.equal(JSON.stringify(c.state),before);
});
test('closed inventory uses registration time for movements on its cutoff day',()=>{
 const latest=close();
 const c=runtime({inventoryLatest:[latest,close({date:'2026-12-31'})],incomes:[movement('before','income',100,{fechaISO:latest.date,createdAt:'2026-10-31T19:00:00Z'}),movement('after','income',7,{fechaISO:latest.date,createdAt:'2026-10-31T20:01:00Z'}),movement('new','income',3)],consumptions:[movement('old-offline',undefined,100,{fechaISO:latest.date,createdAt:'2026-11-01T12:00:00Z',recordedAt:'2026-10-31T19:00:00Z'}),movement('new-consume',undefined,3)]});
 const total=c.countTotals('YT29','',[part]).get(part.id);
 assert.equal(total.opening,4);assert.equal(total.incomes,10);assert.equal(total.consumptions,3);assert.equal(c.stockFor(part,'YT29'),11);
});
test('current aliases combine and confirmed pending copies are not counted twice',()=>{
 const income=movement('received','income',6,{partId:criterion.id});
 const c=runtime({incomes:[income,movement('wrong-origin','income',99,{origen:'YT28'}),movement('wrong-part','income',99,{partId:'other'}),movement('deleted','income',99,{deleted:true})],consumptions:[movement('consumed',undefined,2)],pending:[income,movement('pending-income','income',3,{partId:criterion.id}),movement('pending-consume',undefined,1),movement('rejected','income',99,{syncRejected:true})]});
 const total=c.countTotals('YT29','',[part]).get(part.id);
 assert.equal(total.incomes,9);assert.equal(total.consumptions,3);assert.equal(c.stockFor(part,'YT29'),6);
});
test('rejected legacy opening edits and adjustments cannot change a confirmed stock display',()=>{
 const c=runtime({incomes:[movement('initial','initial',24)],pending:[movement('initial','initial',4,{syncRejected:true}),movement('adjust','adjustment',0,{syncRejected:true})]});
 assert.equal(c.stockFor(part,'YT29'),24);assert.equal(c.countTotals('YT29','',[part]).get(part.id).consumptions,0);
});
test('a new snapshot or calendar day refreshes the cached stock query',()=>{
 const c=runtime({incomes:[movement('initial','initial',4),movement('tomorrow','income',2,{fechaISO:'2026-11-11'})]});
 assert.equal(c.stockFor(part,'YT29'),4);
 c.state={...c.state,incomes:[...c.state.incomes,movement('new','income',1)]};assert.equal(c.stockFor(part,'YT29'),5);
 c.today=()=> '2026-11-11';assert.equal(c.stockFor(part,'YT29'),7);
});
test('opening date excludes earlier movements without changing historical closed values',()=>{
 const c=runtime({incomes:[movement('initial','initial',7,{fechaISO:'2026-11-03',openingFromDate:true}),movement('before','income',10,{fechaISO:'2026-11-02'}),movement('after','income',5,{fechaISO:'2026-11-04'})]});
 assert.equal(c.stockFor(part,'YT29'),12);
 const closed=close({date:'2026-11-05',rows:[{partId:part.id,physical:9}],closedAt:'2026-11-05T18:00:00Z'});
 c.state={...c.state,inventoryLatest:[closed]};assert.equal(c.stockFor(part,'YT29'),9);assert.equal(closed.rows[0].physical,9);
});

test('SK Web stock differences still update the live stock projection',()=>{
 const c=runtime({incomes:[movement('initial','initial',4),movement('count-up','warehouse-return',6,{source:'admin-quantity'}),movement('count-down','warehouse-out',1,{source:'admin-quantity'})]});
 assert.equal(c.stockFor(part,'YT29'),9);
});
const stockSnapshot=quantity=>({at:'2026-11-10T18:00:00Z',revision:'snapshot-1',balances:[{origin:'YT29',partId:part.id,aliases:[part.id,criterion.id],quantity}]});
test('a consolidated stock snapshot ignores confirmed history and adds only unconfirmed local effects',()=>{
 const c=runtime({stockSnapshot:stockSnapshot(100),incomes:[movement('old','income',999),movement('initial','initial',20)],consumptions:[movement('old-consume',undefined,700)],inventoryLatest:[close()],
  pending:[movement('new-income','income',3,{partId:criterion.id}),movement('new-consumption',undefined,2),movement('rejected','income',90,{syncRejected:true}),movement('old-opening','initial',300),movement('old-adjustment','adjustment',300)]});
 const before=JSON.stringify(c.state);assert.equal(c.stockFor(part,'YT29'),101);assert.equal(JSON.stringify(c.state),before);
 c.state={...c.state,incomes:[],consumptions:[],inventoryLatest:[]};assert.equal(c.stockFor(part,'YT29'),101);
});
test('a lost-response retry and a pending edit included in the stock snapshot are not applied twice',()=>{
 const saved=movement('same','income',5),consumed=movement('used',undefined,3);
 const c=runtime({stockSnapshot:stockSnapshot(12),incomes:[saved],consumptions:[consumed],pending:[saved,consumed]});
 assert.equal(c.stockFor(part,'YT29'),12);
 c.state={...c.state,pending:[{...saved,cantidad:7},{...consumed,cantidad:4}]};assert.equal(c.stockFor(part,'YT29'),13);
});
test('historical income corrections project their difference without restoring history to the operational tables',()=>{
 const before=movement('old-income','income',6,{fechaISO:'2026-10-01'}),op={id:'correction',incomeId:before.id,baseRevision:'original',before,after:{cantidad:2,fechaISO:before.fechaISO,deleted:false}};
 const c=runtime({stockSnapshot:stockSnapshot(10),incomeChanges:[op]});
 assert.equal(c.stockFor(part,'YT29'),6);assert.equal(c.state.incomes.length,0);
 c.state={...c.state,incomeChanges:[{...op,syncRejected:true}]};assert.equal(c.stockFor(part,'YT29'),10);
 c.state={...c.state,stockSnapshot:stockSnapshot(6),incomes:[{...before,...op.after,revision:op.id}],incomeChanges:[op]};assert.equal(c.stockFor(part,'YT29'),6);
});
test('confirmed future movements become effective across midnight in Bogota without replaying the snapshot',()=>{
 const c=runtime({stockSnapshot:{...stockSnapshot(10),at:'2026-11-11T04:30:00Z'},incomes:[movement('already-in-base','income',100),
  movement('tomorrow-income','income',5,{fechaISO:'2026-11-11'}),movement('tomorrow-return','warehouse-return',2,{fechaISO:'2026-11-11'}),movement('tomorrow-out','warehouse-out',1,{fechaISO:'2026-11-11'}),movement('deleted','income',99,{fechaISO:'2026-11-11',deleted:true})],
  consumptions:[movement('tomorrow-consumption',undefined,2,{fechaISO:'2026-11-11'})]});
 assert.equal(c.stockFor(part,'YT29'),10);c.today=()=> '2026-11-11';assert.equal(c.stockFor(part,'YT29'),14);
 c.state={...c.state,stockSnapshot:{...stockSnapshot(14),at:'2026-11-11T05:01:00Z'}};assert.equal(c.stockFor(part,'YT29'),14);
});
