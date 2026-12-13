const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync('produccion/app.js','utf8');
const first={id:'nov',origin:'YT29',date:'2026-11-03',closedAt:'2026-11-03T19:00:00Z'};
const second={id:'dec',origin:'YT29',date:'2026-12-05',closedAt:'2026-12-05T15:00:00Z'};
const parts=[['pin','2','Pin'],['spring','10','Resorte'],['valve','3','Válvula']].map(([id,numero,nombre])=>({id,numero,nombre,clase:'YT',detalle:'29'}));
const item={id:'criterion',productionPartId:'pin',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'2',spareItemName:'Pin'};
function movement(id,fechaISO,cantidad,extra={}){return {id,origen:'YT29',partId:'pin',fechaISO,cantidad,...extra}}
function runtime(extra={}){
 const state={parts,inventoryCriteria:[item],inventoryClosures:[second,first],incomes:[],pending:[],consumptions:[],...extra};
 const c=vm.createContext({window:{addEventListener(){}},state,norm:s=>s.toLowerCase()});
 vm.runInContext(fs.readFileSync('spare-catalog.js','utf8'),c);
 vm.runInContext(app.slice(app.indexOf('const trailingParts='),app.indexOf('const partMatches=')),c);
 vm.runInContext(fs.readFileSync('produccion/consumption-reports.js','utf8'),c);
 const context=vm.runInContext('({state,catalog,compareParts,incomeMovements})',c),report=c.window.SKConsumptionReports;
 return {context,report,rows:range=>report.aggregate(context,'YT29',range)};
}
test('monthly sheet uses calendar dates, catalogue order and effective incomes with valid pending movements once',()=>{
 const confirmed=movement('old','2026-11-02',5,{partId:'criterion'});
 const {rows}=runtime({consumptions:[confirmed,movement('other','2026-11-02',40,{origen:'Columna29'}),movement('deleted','2026-11-02',10,{deleted:true})],
  pending:[confirmed,movement('pending','2026-11-02',2),movement('rejected','2026-11-02',8,{syncRejected:true})],
  incomes:[movement('i','2026-11-02',4,{kind:'income'}),movement('opening','2026-11-02',100,{kind:'initial'}),movement('ret','2026-11-02',3,{kind:'warehouse-return'}),movement('out','2026-11-02',2,{kind:'warehouse-out'})],
  incomeChanges:[{id:'edit',incomeId:'i',baseRevision:'original',after:{cantidad:6}}]});
 const data=rows({from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(Array.from(data,r=>r.part.numero),['2','3','10']);
 assert.equal(data[0].income,9);assert.equal(data[0].days.get('2026-11-02'),7);
 assert.equal(data[0].consumed,7);assert.equal(data[1].consumed,0);
});
test('consecutive cuts use effective date and original recording time, including equality only in the ending period',()=>{
 const records=[movement('before',first.date,40,{recordedAt:first.closedAt}),movement('start',first.date,1,{createdAt:'2026-11-04T09:00:00Z',recordedAt:'2026-11-03T19:00:01Z'}),
  movement('mid','2026-12-02',2),movement('end',second.date,4,{recordedAt:second.closedAt}),
  movement('open',second.date,8,{createdAt:'2026-12-05T15:00:01Z'}),movement('old','2026-11-02',32)];
 const {context,report,rows}=runtime({consumptions:records,inventoryLatest:[{...second,status:'closed'},{...second,id:'other',origin:'YT28',status:'closed'}],
  incomes:[movement('prior',first.date,50,{kind:'income',recordedAt:first.closedAt}),movement('end-income',second.date,12,{kind:'income',recordedAt:second.closedAt})]});
 const [open,closed]=report.periods(context.state,'YT29','2026-12-12');
 assert.equal(rows(closed)[0].consumed,7);assert.equal(rows(closed)[0].income,12);
 assert.equal(rows(open)[0].consumed,8);assert.equal(rows(open)[0].income,0);
});
test('SK Web inventory references delimit reports without replacing physical opening snapshots',()=>{
 const reference={id:'admin-inventory.YT29',origin:'YT29',date:'2026-12-10',closedAt:'2026-12-10T18:00:00.000Z',source:'sk-web'};
 const oldOpening={...second,status:'closed',rows:[{partId:'pin',physical:8}]};
 const {context,report,rows}=runtime({inventoryClosures:[first,second,reference],inventoryLatest:[oldOpening],
  warehouseInventories:[{id:'partial',recordedAt:'2026-12-11T18:00:00Z',rows:[{itemId:'criterion',physical:4}]}],
  consumptions:[movement('before',reference.date,3,{recordedAt:reference.closedAt}),movement('after',reference.date,2,{recordedAt:'2026-12-10T18:00:00.001Z'})]});
 const cuts=report.periods(context.state,'YT29','2026-12-12');
 assert.equal(cuts.length,3);assert.equal(cuts[0].start.id,reference.id);assert.equal(cuts[0].end,undefined);
 assert.equal(cuts[1].start.id,second.id);assert.equal(cuts[1].end.id,reference.id);
 assert.equal(rows(cuts[0])[0].consumed,2);assert.equal(rows(cuts[1])[0].consumed,3);
 assert.equal(context.state.inventoryLatest.length,1);assert.equal(context.state.inventoryLatest[0].rows[0].physical,8);
});
test('stock differences registered by SK Web do not appear as operational income',()=>{
 const {rows}=runtime({incomes:[movement('real-income','2026-12-10',5,{kind:'income'}),movement('real-return','2026-12-10',2,{kind:'warehouse-return'}),
  movement('positive-count','2026-12-10',8,{kind:'warehouse-return',source:'admin-quantity'}),movement('negative-count','2026-12-10',4,{kind:'warehouse-out',source:'admin-quantity'})]});
 const result=rows({from:'2026-12-01',to:'2026-12-31'});
 assert.equal(result[0].income,7);assert.equal(result[0].consumed,0);
});
test('rolling three-month ranking retains zero-stock consumed parts and omits unconsumed items',()=>{
 const {report,rows}=runtime({consumptions:[movement('outside','2026-08-17',100),movement('first','2026-08-18',30),
  movement('last','2026-11-17',6,{partId:'spring'}),movement('future','2026-11-18',99)]});
 const range=report.rollingRange('2026-11-17');
 assert.equal(range.from,'2026-08-18');assert.equal(range.to,'2026-11-17');
 assert.equal(report.rollingRange('2024-05-31').from,'2024-03-01');
 assert.equal(report.rollingRange('2026-01-05').from,'2025-10-06');
 const result=report.rank(rows(range),p=>p.id==='pin'?5:0,'YT29');
 assert.deepEqual(Array.from(result,r=>[r.part.id,r.consumed,r.average,r.stock,r.coverage]),[['pin',30,10,5,0.5],['spring',6,2,0,0]]);
});

test('separates identical part numbers by inventory, including legacy and offline Column 29 records',()=>{
 const day='2026-11-14',range={from:day,to:day};
 const column={id:'seal',numero:'2',nombre:'Pin',clase:'Columna',detalle:'29'};
 const confirmed=movement('confirmed',day,3,{origen:'Columna29',partId:'seal'});
 const old=movement('legacy',day,2,{origen:'29',partId:'seal',assetId:'column'});
 const {context,report}=runtime({parts:[parts[0],column],inventoryCriteria:[],
  assets:[{id:'column',clase:'Columna',modelo:'FT160'}],
  consumptions:[confirmed,old,movement('yt',day,11),movement('other-model',day,42,{origen:'Columna28'})],
  pending:[confirmed,movement('pending',day,4,{origen:'Columna 29',partId:'seal'}),movement('rejected',day,99,{origen:'Columna29',partId:'seal',syncRejected:true})],
  incomes:[movement('income',day,7,{kind:'income',partId:'seal',origen:'Columna29'})]});
 const selected=origin=>Array.from(report.aggregate(context,origin,range),r=>[r.part.id,r.income,r.consumed,r.days.get(day)]);
 assert.deepEqual(selected('Columna29'),[['seal',7,9,9]]);
 assert.deepEqual(selected('YT29'),[['pin',0,11,11]]);
});

test('totals by part combine dates, machines and catalog aliases and keep distinct part IDs separate',()=>{
 const query=fs.readFileSync('consumption-query-v2.js','utf8');
 const c=vm.createContext({});
 vm.runInContext(query.slice(query.indexOf('const norm='),query.indexOf('const localISO='))+query.slice(query.indexOf('function totalsByPart('),query.indexOf('async function render(')),c);
 const catalog=[{id:'pin',criterionId:'criterion',numero:'2',nombre:'Pin de ajuste'},{id:'other',numero:'3',nombre:'Pin de ajuste'}];
 const sample={date:'2026-11-01',machine:'A',item:'2',name:'Pin de ajuste',qty:2};
 const rows=[{...sample,partId:'pin',name:'Nombre anterior'},{...sample,partId:'criterion',date:'2026-11-11',machine:'B',qty:3},
  {...sample,qty:1},{...sample,partId:'other',item:'3',qty:8}];
 const balances=new Map([['pin',0],['other',12]]);
 rows.push({...sample,partId:'retired',name:'Repuesto retirado',qty:1});
 catalog.push({id:'unused',numero:'4',nombre:'Sin consumo'});balances.set('unused',5);
 const result=c.totalsByPart(rows,catalog,true,part=>balances.get(part.id));
 assert.deepEqual(Array.from(result,r=>[r.item,r.name,r.qty,r.stock]),[
  ['2','Pin de ajuste',6,0],['3','Pin de ajuste',8,12],['2','Repuesto retirado',1,null]
 ]);
 const full=c.totalsByPart(rows,catalog,true,part=>balances.get(part.id),true);
 assert.equal(full.length,result.length+1);
 assert.deepEqual(Array.from(full,r=>r.qty),[6,8,1,0]);
 assert.deepEqual([full[3].item,full[3].stock],['4',5]);
 const empty=c.totalsByPart([],catalog,true,part=>balances.get(part.id),true);
 assert.deepEqual(Array.from(empty,r=>r.qty),[0,0,0]);
});

test('consumption queries retain the original recorder and resolve older identifiers independently of the mechanic',()=>{
 const query=fs.readFileSync('consumption-query-v2.js','utf8'),c=vm.createContext({});
 vm.runInContext(query.slice(query.indexOf('function consumptionRecorder('),query.indexOf('async function data(')),c);
 const person={id:'p1',documento:'100',nombre:'Ana Gómez'};
 const byId=new Map([[person.id,person]]),byDocument=new Map([[person.documento,person]]);
 const label=row=>c.consumptionRecorder({responsableId:person.id,responsableNombre:person.nombre,...row},byId,byDocument);
 assert.equal(label({registradoPorNombre:'Luis Pérez',registradoPorId:person.id}),'Luis Pérez');
 assert.equal(label({registradoPorId:person.id}),'Ana Gómez');
 assert.equal(label({registradoPor:100,registradoPorNombre:'100'}),'Ana Gómez');
 assert.equal(label({registradoPor:'101'}),'101');
 assert.equal(label({}),'Sin dato');
});

test('el libro de compras mantiene las columnas de compra y ordena el consumo del mismo conjunto',()=>{
 const window={},context=vm.createContext({window});
 const query=fs.readFileSync('consumption-query-v2.js','utf8');
 vm.runInContext(query.slice(query.indexOf('function xml('),query.indexOf('function zipStore(')),context);
 vm.runInContext(fs.readFileSync('produccion/purchase-workbook.js','utf8'),context);
 const rows=[
  {item:'08',name:'Tuerca & sello',application:'tubo de aire',partCode:'001-A',qty:3,stock:0},
  {item:'2',name:'Pin',qty:7,stock:null},
  {item:'9',name:'Aro',qty:0,stock:12}
 ];
 const build=rows=>new Map(window.SKPurchaseWorkbook.build({rows,origin:'YT29',period:'01/01/2025 al 31/01/2025',
  downloadedAt:'2025-02-02T01:00:00Z',lastSyncAt:'2025-02-01T01:00:00Z',offline:true},
 {xml:context.xml,col:context.col,zipStore:entries=>entries}));
 const book=build(rows),detail=book.get('xl/worksheets/sheet1.xml'),dashboard=book.get('xl/worksheets/sheet2.xml');
 assert.match(detail,/<c r="A6" s="1" t="inlineStr">.*?>08</);
 assert.match(detail,/<c r="B6" s="1" t="inlineStr">.*?>Tuerca &amp; sello</);
 assert.match(detail,/<c r="D6" s="0" t="inlineStr">.*?>001-A</);
 assert.match(detail,/<c r="F6" s="0"><v>0<\/v>/);assert.match(detail,/<c r="F7" s="0"\/>/);
 for(const sheet of [detail,dashboard]){assert.match(sheet,/31\/01\/2025/);assert.match(sheet,/Sin conexión/)}
 assert.ok(dashboard.indexOf('>Pin<')<dashboard.indexOf('>Tuerca &amp; sello<'));assert.doesNotMatch(dashboard,/>Aro</);
 assert.match(book.get('xl/charts/chart1.xml'),/\$D\$6:\$D\$7/);
 const chart=book.get('xl/charts/chart1.xml');
 assert.match(chart,/LOS 10 REPUESTOS MÁS USADOS/);
 assert.match(chart,/<c:overlay val="0"/);
 assert.match(chart,/<c:cat><c:strRef>.*?\$A\$6:\$A\$7.*?<c:v>2<\/c:v>.*?<c:v>08<\/c:v>/s);
 assert.match(chart,/<c:dLblPos val="ctr".*?<c:showVal val="1"/s);
 assert.match(chart,/<c:catAx>.*?<c:delete val="0".*?<c:axPos val="l".*?<c:tickLblSkip val="1"/s);
 assert.match(book.get('xl/drawings/drawing1.xml'),/<xdr:oneCellAnchor>.*?<xdr:ext cx="4762500"/s);
 const many=Array.from({length:12},(_,i)=>({item:String(i+1),name:'Repuesto',qty:12-i}));
 const top=build(many).get('xl/charts/chart1.xml');
 assert.match(top,/<c:cat><c:numRef>.*?\$A\$6:\$A\$15.*?<c:ptCount val="10"/s);
 assert.match(top,/<c:val><c:numRef>.*?\$D\$6:\$D\$15.*?<c:ptCount val="10"/s);
 assert.equal(build([rows[2]]).has('xl/charts/chart1.xml'),false);
});
