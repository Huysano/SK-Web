'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const source=fs.readFileSync(require('node:path').join(__dirname,'../produccion/warehouse.js'),'utf8');
const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const c=vm.createContext({norm,today:()=> '2026-12-14',snapshot:{},view:'stock',assetLabel:row=>row.serial,window:{}});
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../asset-record-rules.js'),'utf8'),c);
for(const [start,end] of [[' function assetDirectoryRows(',' function registrationHour('],[' const assetClass=',' function selectOptions'],[' function warehouseLoans(',' let loanSnapshot']])vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end)),c);
const criterion={id:'drill',name:'Taladro',isFixedAsset:true};
const current={id:'ready',clase:'Taladro',inWarehouse:true,canIssue:true,estado:'Operativo/a'};
const repair={id:'repair',clase:'Taladro',inWarehouse:true,canIssue:false,estado:'En reparación',requiresWarehouseIncome:true,warehouseIncomeReason:'repair',warehouseIncomeRequiredAt:'2026-12-10T17:00:00.000Z'};
const loss={id:'lost',clase:'Taladro',inWarehouse:false,canIssue:false,estado:'Extraviado',requiresWarehouseIncome:true,warehouseIncomeReason:'loss',warehouseIncomeRequiredAt:'2026-12-14T14:00:00.000Z'};
const catalog={criteria:[criterion],assets:[current,repair,loss],assetDirectory:[
 {...current,serial:'S-10',mina:'Sandra K'},
 {...repair,serial:'R-20',repairStartedAt:'2026-12-11T04:30:00.000Z'},
 {...loss,serial:'L-30'},
 {id:'retired',clase:'Clase inactiva',numeroClase:'8',estado:'Dado de baja',serial:'RET-99',marcaActual:'ABC',mina:'Mina externa',ubicacion:'Taller externo',areaAsignada:'Área 4',nombreResponsable:'Ana Pérez',documentoResponsable:'123'},
 {id:'unknown',clase:'Sin criterio',serial:'OUT-10'},
 {id:'deleted',deleted:true,clase:'Eliminado'}
]};
const ids=(snapshot,kind='delivery')=>{c.snapshot=snapshot;return Array.from(c.fixedAssets(criterion,kind),row=>row.id).sort();};
const baseline={catalog};
const received={id:'income1',kind:'income',itemId:criterion.id,assetId:loss.id,receivedState:'Operativo/a',assetAvailabilityVersion:1,createdAt:'2026-12-14T15:00:00.000Z',quantity:1};
test('global directory includes retired, outside and inactive classes without operative fallback',()=>{
 const directory=c.assetDirectoryRows(catalog,'');assert.equal(directory.ready,true);assert.equal(directory.rows.length,5);
 const retiredEntry=directory.rows.find(entry=>directory.assetsByRow.get(entry).id==='retired');
 assert.equal(retiredEntry[0],'8');assert.equal(retiredEntry[2],'RET-99');assert.doesNotMatch(retiredEntry[1],/8/);
 assert.equal(c.assetDirectoryRows(catalog,'8').rows.length,1);
 assert.equal(c.assetDirectoryRows({assets:catalog.assets},'').ready,false);
 assert.equal(c.assetDirectoryRows(catalog,'out-10').rows[0][4],'Sin ubicación registrada');
 assert.deepEqual(ids(baseline),['ready']);
});
test('class numbers use legacy values and keep a YT physical mark out of the # column',()=>{
 const legacy=[{id:'a',clase:'Taladro',numeroYT:'P3'},{id:'b',clase:'Columna',orden:'4'},{id:'c',clase:'YT',numeroYT:'XII',orden:'7'},{id:'d',clase:'YT',numeroYT:'IX'}];
 const dir=c.assetDirectoryRows({assetDirectory:legacy},'');
 assert.deepEqual(Object.fromEntries(dir.rows.map(row=>[dir.assetsByRow.get(row).id,row[0]])),{a:'P3',b:'4',c:'7',d:''});
});
test('warehouse operations require principal access for retired assets and stock excludes them',()=>{
 const retired={...current,id:'retired',estado:'Operativo/a',ubicacion:'Desechado/a'};
 c.snapshot={catalog:{...catalog,assets:[retired,current]}};
 for(const kind of ['income','delivery','loan','transfer_out']){
  assert.deepEqual(Array.from(c.fixedAssets(criterion,kind),row=>row.id),['ready']);
  assert.deepEqual(Array.from(c.fixedAssets(criterion,kind,true),row=>row.id),['retired','ready']);
 }
 assert.equal(c.balance(criterion),1);
});
test('search combines identifiers, mine, location and responsible fields',()=>{
 assert.equal(c.assetDirectoryRows(catalog,'ana ret-99 externa').rows.length,1);
 assert.match(c.assetDirectoryRows(catalog,'ret-99').rows[0][1],/Mina: Mina externa/);
 assert.equal(c.assetDirectoryRows(catalog,'123 area 4').rows.length,1);
});
test('repair age uses actual repairStartedAt and Bogota calendar dates',()=>{
 const repairs=c.assetDirectoryRows(catalog,'','repair');assert.equal(repairs.rows.length,1);assert.match(repairs.rows[0][7],/4 días en reparación/);
 assert.match(c.assetDirectoryRows({assetDirectory:[{...repair,repairStartedAt:''}]},'','repair').rows[0][7],/Fecha de reparación no registrada/);
 const returnedState={...repair,estado:'Operativo/a',repairStartedAt:'2026-12-11T04:30:00.000Z'};
 assert.equal(c.assetDirectoryRows({assetDirectory:[returnedState]},'','repair').rows.length,1);
});
test('only a valid later operative receipt unlocks a local recovery',()=>{
 assert.deepEqual(ids({...baseline,pending:[received]}),['lost','ready']);
 assert.deepEqual(ids({...baseline,pending:[{...received,receivedState:'Averiado/a'}]}),['ready']);
 assert.deepEqual(ids({...baseline,pending:[{...received,syncRejected:true}]}),['ready']);
 assert.deepEqual(ids({...baseline,pending:[{...received,createdAt:'2026-12-14T13:00:00.000Z'}]}),['ready']);
 assert.deepEqual(ids({...baseline,pending:[{...received,createdAt:loss.warehouseIncomeRequiredAt}]}),['ready']);
 assert.deepEqual(ids({...baseline,pending:[{...received,kind:'return'}]}),['ready']);
 assert.deepEqual(ids({...baseline,pending:[received,{id:'delivery1',kind:'delivery',assetId:loss.id}]}),['ready']);
 assert.equal(loss.requiresWarehouseIncome,true);assert.equal(loss.estado,'Extraviado');
});
test('stored repair assets can transfer to Plaza but an operative unreceived asset cannot',()=>{
 assert.deepEqual(ids(baseline,'transfer_out'),['ready','repair']);
 const unreceived={...loss,estado:'Operativo/a',inWarehouse:true,canIssue:true};
 assert.deepEqual(ids({catalog:{...catalog,assets:[unreceived]}},'transfer_out'),[]);
 assert.deepEqual(ids({catalog:{...catalog,assets:[unreceived]}}),[]);
});
test('income linked to an actual loan counts as return and rejected income does not',()=>{
 const loan={id:'loan1',kind:'loan',quantity:1,itemId:criterion.id,assetId:loss.id};
 assert.equal(c.warehouseLoans({catalog,records:[loan],pending:[{...received,loanId:loan.id}]}).at(0).left,0);
 assert.equal(c.warehouseLoans({catalog,records:[loan],pending:[{...received,loanId:loan.id,syncRejected:true}]}).at(0).left,1);
});
test('server income reason takes precedence and recognized legacy states remain safe',()=>{
 assert.equal(c.assetIncomeReason({...loss,warehouseIncomeReason:'external'}),'external');
 assert.equal(c.assetIncomeReason({...loss,warehouseIncomeReason:'repair'}),'repair');
 assert.equal(c.assetIncomeReason({estado:'Extraviado/a'}),'loss');
 assert.equal(c.assetIncomeReason({estado:'En reparación'}),'repair');
 assert.equal(c.assetIncomeReason({estado:'Operativo/a'}),'');
});
test('damaged local loan return restores physical stock for Plaza without making it available',()=>{
 for(const estado of ['Averiado/a','En reparación']){
  const asset={...repair,id:'local-damaged',estado,inWarehouse:false,warehouseRequiresPlazaReturn:false};
  const loan={id:'local-loan',kind:'loan',assetId:asset.id,itemId:criterion.id,quantity:1};
  const back={id:'local-return',kind:'return',assetId:asset.id,itemId:criterion.id,loanId:loan.id,quantity:1};
  const snapshot={catalog:{...catalog,assets:[asset]},records:[loan],pending:[back]};
  assert.deepEqual(ids(snapshot,'transfer_out'),[asset.id]);assert.deepEqual(ids(snapshot),[]);
  assert.equal(c.fixedAssets(criterion,'income')[0].estado,estado);assert.equal(c.fixedAssets(criterion,'income')[0].requiresWarehouseIncome,true);
  assert.deepEqual(ids({...snapshot,pending:[{...back,syncRejected:true}]},'transfer_out'),[]);
  assert.deepEqual(ids({...snapshot,pending:[{...back,loanId:'not-a-loan'}]},'transfer_out'),[]);
  assert.deepEqual(ids({...snapshot,catalog:{...snapshot.catalog,assets:[{...asset,warehouseRequiresPlazaReturn:true}]}},'transfer_out'),[]);
  assert.deepEqual(ids({...snapshot,catalog:{...snapshot.catalog,assets:[{...asset,warehouseIncomeReason:'loss'}]}},'transfer_out'),[]);
 }
});
