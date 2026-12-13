const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const server=fs.readFileSync('backend/apps-script/Code.gs','utf8');
const client=fs.readFileSync('produccion/app.js','utf8');
const parts=[{id:'part10',clase:'YT',detalle:'29',numero:'10',nombre:'O-ring'}];
const criteria=[{id:'criterion10',productionPartId:'part10',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'10',spareItemName:'O-ring'},
 {id:'manual',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'99',spareItemName:'Manual'}];
function runtime(initial={},catalogParts=parts,catalogCriteria=criteria){
 let data=structuredClone({consumptions:[],incomes:[],...initial});
 let role='admin';
 const file={getBlob:()=>({getDataAsString:()=>JSON.stringify(data)}),setContent:text=>{data=JSON.parse(text)}};
 const stubs={productionWarehouseSettings_:()=>({enabled:false}),LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},verifyProductionToken_:()=>({role,document:'doc',personId:'person'}),findFile_:()=>1,
  readFile_:()=>({personal:[{id:'person',documento:'doc',nombre:'Administrador'}],assets:[{id:'machine',clase:'YT'}],parts:catalogParts,inventoryCriteria:catalogCriteria}),
  DriveApp:{getFilesByName:()=>{let read=false;return {hasNext:()=>!read,next:()=>{read=true;return file}}}},PRODUCTION_FILE:'production',
  Utilities:{formatDate:()=>new Date().toISOString().slice(0,10)},json_:x=>x,productionRole_:x=>x,cargoNorm_:x=>String(x||'').toLowerCase()};
 const context=vm.createContext({...stubs});vm.runInContext(server,context);Object.assign(context,stubs);
 return {sync:pending=>context.productionSync_({pending}),count:request=>context.productionSync_({inventoryRequest:request}),role:value=>{role=value},read:()=>data,context};
}
const today=new Date().toISOString().slice(0,10);
const movement=(id,kind,cantidad,extra={})=>({id,kind,cantidad,partId:'part10',origen:'YT29',fechaISO:today,...extra});
function balances(snapshot){
 const window={addEventListener(){}};
 const context=vm.createContext({window,state:snapshot});
 vm.runInContext(fs.readFileSync('spare-catalog.js','utf8'),context);
 context.catalog=()=>window.SKSpareCatalog.merge(snapshot.parts||parts,snapshot.inventoryCriteria||criteria);
 context.today=()=>today;
 vm.runInContext(client.slice(client.indexOf('const incomeMovements='),client.indexOf('function filterParts(')),context);
 return context;
}
test('el catálogo sincronizado conserva el número de clase, los campos históricos y la mina propietaria',()=>{
 const app=runtime(),read=app.context.readFile_;
 const asset={id:'machine',clase:'YT',modelo:'28',numeroClase:'19',numeroMarcaActual:'43',
  numeroYT:'XIX',orden:'7',nuevaMarca:'XIX',mina:'Providencia',minaOrigen:'Sandra K'};
 app.context.readFile_=()=>({...read(),assets:[asset]});
 const [synced]=app.sync([]).assets;
 for(const [key,value] of Object.entries(asset))assert.equal(synced[key],value,key);
});
test('historical adjustments reconcile an earlier response without allowing new adjustments',()=>{
 const adjustment=movement('adjustment-0000001','adjustment',-20,{target:4,before:24});
 const app=runtime({incomes:[movement('initial-0000000001','initial',4),movement('income-00000000001','income',20),adjustment]});
 const saved=app.sync([movement(adjustment.id,'adjustment',4)]);
 assert.equal(saved.incomes.length,3);assert.equal(balances(saved).stockFor(parts[0],'YT29'),24);
 for(const role of ['admin','assistant']){app.role(role);assert.throws(()=>app.sync([movement('new-adjustment-001','adjustment',0)]),/SK Web/);}
 assert.equal(app.read().incomes.length,3);
});
test('unknown and wrong-model part IDs cannot fall through to a manual criterion',()=>{
 const app=runtime();
 assert.throws(()=>app.sync([movement('invalid-000000001','income',5,{partId:'missing'})]),/repuesto|Repuesto/);
 assert.throws(()=>app.sync([{...movement('invalid-000000002',undefined,1),origen:'YT28',tipoEquipo:'YT',assetId:'machine',responsableId:'person'}]),/repuesto|Repuesto/);
});
test('a valid criterion alias resolves to the same operational income and stock',()=>{
 const app=runtime({incomes:[movement('initial-0000000001','initial',24)]});
 const saved=app.sync([movement('income-alias-0001','income',4,{partId:'criterion10'})]);
 assert.equal(saved.incomes.at(-1).partId,'part10');assert.equal(balances(saved).stockFor(parts[0],'YT29'),28);
});
test('invalid calendar dates are rejected before writing movements',()=>{
 const app=runtime();
 assert.throws(()=>app.sync([movement('invalid-000000003','income',1,{fechaISO:'2026-02-31'})]),/fecha/);
 assert.equal(app.read().incomes.length,0);
});
test('deleted catalog parts cannot receive operational income',()=>{
 const deleted={id:'deleted-criterion',productionPartId:'part10',isYtSpare:true,spareEquipment:'YT 29',permanentSpareDeleted:true,deleted:true};
 const app=runtime({},parts,[...criteria.filter(row=>row.id!=='criterion10'),deleted]);
 assert.throws(()=>app.sync([movement('deleted-income-01','income',1)]),/disponible/);
});
test('already returned inventory requests reconcile without changing historical data',()=>{
 const row={id:'inventory-00000001',revision:'revision-000000001',origin:'YT29',date:today,status:'returned',note:'Volver a contar',owner:'doc',values:[{partId:'part10',physical:4}]};
 const app=runtime({inventoryCounts:[row]},parts,[]),before=JSON.stringify(app.read());
 const result=app.count({action:'return',id:row.id,revision:row.revision,note:row.note});
 assert.equal(result.inventoryResult.count.status,'returned');assert.equal(JSON.stringify(app.read()),before);
});
test('movements made after a same-day close affect the next balance; older offline ones do not',()=>{
 const closedAt=today+'T10:00:00.000Z';
 const close={id:'closed-000000001',origin:'YT29',date:today,status:'closed',closedAt,rows:[{partId:'part10',aliases:['part10','criterion10'],physical:20}]};
 const snapshot={inventoryLatest:[close],incomes:[movement('new-income-000001','income',5,{createdAt:today+'T12:00:00Z'})],consumptions:[movement('new-consume-00001',undefined,3,{createdAt:today+'T13:00:00Z'}),movement('old-consume-00001',undefined,9,{createdAt:today+'T14:00:00Z',recordedAt:today+'T09:00:00Z'})]};
 assert.equal(balances(snapshot).stockFor(parts[0],'YT29'),22);
});
test('confirmed previous corrections are recognized while new opening edits are rejected',()=>{
 const opening=movement('initial-0000000001','initial',3,{correctionId:'correction-000002',appliedCorrections:['correction-000001']});
 const app=runtime({incomes:[opening]});
 app.sync([movement(opening.id,'initial',4,{correctionId:'correction-000001'})]);
 assert.equal(app.read().incomes[0].cantidad,3);
 assert.throws(()=>app.sync([movement(opening.id,'initial',5,{correctionId:'correction-000003'})]),/SK Web/);
 assert.throws(()=>app.sync([movement('new-opening-000001','initial',5)]),/SK Web/);
});
test('future receipts do not affect the displayed current stock',()=>{
 const app=runtime({incomes:[movement('initial-0000000001','initial',10),movement('future-income-001','income',30,{fechaISO:'2099-01-01'})]});
 assert.equal(balances(app.sync([])).stockFor(parts[0],'YT29'),10);
});
test('new counts and approvals are blocked in satellite while old reports remain frozen',()=>{
 const closed={id:'inventory-00000001',revision:'revision-000000001',origin:'YT29',date:today,status:'closed',closedAt:new Date().toISOString(),rows:[{partId:'part10',physical:0}],owner:'doc'};
 const app=runtime({inventoryCounts:[closed]},parts,[]),before=JSON.stringify(app.read());
 for(const role of ['assistant','admin']){
  app.role(role);
  for(const action of ['save','submit','approve','return'])assert.match(app.count({id:'new-inventory-001',action}).inventoryResult.error,/SK Web/);
  assert.equal(app.count({action:'history',id:closed.id}).inventoryResult.report.rows[0].physical,0);
 }
 assert.equal(app.count({id:closed.id,action:'approve'}).inventoryResult.count.status,'closed');
 assert.equal(JSON.stringify(app.read()),before);
});
test('historical adjustments do not invent real consumption or income',()=>{
 const app=runtime({incomes:[movement('initial-0000000001','initial',20),movement('old-adjustment-01','adjustment',-10,{target:10})]},parts,[]);
 const saved=app.sync([]),client=balances(saved),totals=client.countTotals('YT29','',parts).get('part10');
 assert.equal(totals.opening,20);assert.equal(totals.incomes,0);assert.equal(totals.consumptions,0);assert.equal(totals.adjustments,-10);assert.equal(client.stockFor(parts[0],'YT29'),20);
});
test('real income and consumption keep their own columns beside historical adjustments',()=>{
 const app=runtime({incomes:[movement('initial-0000000001','initial',20),movement('old-adjustment-01','adjustment',10,{target:30})]},parts,[]);
 const saved=app.sync([movement('income-0000000001','income',4),movement('consume-000000001',undefined,3,{tipoEquipo:'YT',assetId:'machine',responsableId:'person',turno:'D'})]);
 const client=balances(saved),totals=client.countTotals('YT29','',parts).get('part10');
 assert.equal(totals.incomes,4);assert.equal(totals.consumptions,3);assert.equal(totals.adjustments,10);assert.equal(client.stockFor(parts[0],'YT29'),21);
});
test('pending and rejected legacy adjustments do not create phantom consumption',()=>{
 const initial=movement('initial-0000000001','initial',20),adjustment=movement('adjustment-0000001','adjustment',10,{baseQuantity:20});
 const pending=balances({incomes:[initial],pending:[adjustment,movement('consume-000000001',undefined,2)]});
 const totals=pending.countTotals('YT29','',parts).get('part10');
 assert.equal(totals.adjustments,-10);assert.equal(totals.consumptions,2);assert.equal(pending.stockFor(parts[0],'YT29'),18);
 const rejected=balances({incomes:[initial],pending:[{...adjustment,syncRejected:true}]});
 assert.equal(rejected.countTotals('YT29','',parts).get('part10').consumptions,0);assert.equal(rejected.stockFor(parts[0],'YT29'),20);
});
test('report exports omit adjustment column, preserve expected balance and distinguish old approved reports',()=>{
 const c=vm.createContext({displayDate:x=>x});
 vm.runInContext(client.slice(client.indexOf('function countReportRows('),client.indexOf('function paintCount('))+';globalThis.note=countAdjustmentNote;',c);
 const report={date:today,origin:'YT29',rows:[{name:'O-ring',opening:20,incomes:0,consumptions:0,adjustments:-10,expected:10,physical:10,difference:0}]};
 const values=c.countReportRows(report)[0];assert.equal(values.length,11);assert.equal(values[5],0);assert.equal(values[6],0);assert.equal(values[7],10);assert.equal(values[8],10);assert.equal(values[9],0);assert.equal(values[10],10);assert.match(c.note(report),/únicamente movimientos reales/);
 const old={...report,rows:[{...report.rows[0],adjustments:undefined,consumptions:10}]};const frozen=JSON.stringify(old);
 assert.equal(c.countReportRows(old)[0][5],10);assert.equal(c.countReportRows(old)[0][7],10);assert.match(c.note(old),/CIERRE ANTERIOR/);assert.equal(JSON.stringify(old),frozen);
});

test('opening 4 and its historical adjustments remain unchanged when reading stock',()=>{
 const app=runtime({incomes:[movement('initial-0000000001','initial',4),movement('old-adjustment-01','adjustment',-10,{target:0}),movement('old-adjustment-02','adjustment',7,{target:7})]},parts,[]);
 const before=JSON.stringify(app.read());assert.equal(balances(app.sync([])).stockFor(parts[0],'YT29'),4);assert.equal(JSON.stringify(app.read()),before);
});
test('warehouse loans, returns and deliveries enter live stock calculations',()=>{
 const incomes=[movement('initial-0000000001','initial',20),movement('outgoing-000000001','warehouse-out',6),movement('return-00000000001','warehouse-return',2)];
 const client=balances({incomes}),total=client.countTotals('YT29','',parts).get('part10');assert.equal(client.stockFor(parts[0],'YT29'),16);assert.equal(total.outgoings,6);assert.equal(total.incomes,2);
});

test('mechanic sync exposes lightweight cut dates for every closed period, including prior inventories',()=>{
 const first={id:'first',origin:'YT29',date:'2026-09-03',closedAt:'2026-09-03T17:00:00Z'};
 const second={id:'second',origin:'YT29',date:'2026-10-03',closedAt:'2026-10-03T18:00:00Z'};
 const app=runtime({inventoryCounts:[{...first,status:'closed',rows:[],approvedBy:'admin'},{...second,status:'closed',rows:[]},{id:'draft',status:'draft'}]});
 app.role('mechanic');
 const snapshot=app.sync([]);
 assert.deepEqual(JSON.parse(JSON.stringify(snapshot.inventoryClosures)),[first,second]);
 assert.equal(snapshot.inventoryLatest[0].id,second.id);
});
