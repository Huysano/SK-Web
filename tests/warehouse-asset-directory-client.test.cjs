'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const source=fs.readFileSync(require('node:path').join(__dirname,'../produccion/warehouse.js'),'utf8');
const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const c=vm.createContext({scope:'production',norm,today:()=> '2026-12-14',snapshot:{},view:'stock',assetLabel:row=>row.serial,window:{}});
for(const file of ['asset-record-rules.js','asset-sort.js'])vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'..',file),'utf8'),c);
for(const [start,end] of [[' function assetDirectoryRows(',' function registrationHour('],[' const assetClass=',' function selectOptions'],[' function warehouseLoans(',' let loanSnapshot']])vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end)),c);
const criterion={id:'drill',name:'Taladro',isFixedAsset:true};
const current={id:'ready',clase:'Taladro',inWarehouse:true,canIssue:true,estado:'Operativo/a'};
const repair={id:'repair',clase:'Taladro',inWarehouse:true,canIssue:false,estado:'En reparación',requiresWarehouseIncome:true,warehouseIncomeReason:'repair',warehouseIncomeRequiredAt:'2026-12-10T17:00:00.000Z'};
const loss={id:'lost',clase:'Taladro',inWarehouse:false,canIssue:false,estado:'Extraviado',requiresWarehouseIncome:true,warehouseIncomeReason:'loss',warehouseIncomeRequiredAt:'2026-12-14T14:00:00.000Z'};
const catalog={criteria:[criterion],assets:[current,repair,loss],assetDirectory:[
 {...current,serial:'S-10',mina:'Sandra K'},
 {...repair,serial:'R-20',repairStartedAt:'2026-12-11T04:30:00.000Z'},
 {...loss,serial:'L-30'},
 {id:'retired',clase:'Clase inactiva',numeroClase:'8',estado:'Dado de baja',serial:'RET-99',marcaActual:'ABC',mina:'Mina externa',ubicacion:'Taller externo',areaInicial:'Selectivos',areaAsignada:'Área 4',nombreResponsable:'Ana Pérez',documentoResponsable:'123'},
 {id:'unknown',clase:'Sin criterio',serial:'OUT-10'},
 {id:'deleted',deleted:true,clase:'Eliminado'}
]};
const ids=(snapshot,kind='delivery')=>{c.snapshot=snapshot;return Array.from(c.fixedAssets(criterion,kind),row=>row.id).sort();};
const baseline={catalog};
const received={id:'income1',kind:'income',itemId:criterion.id,assetId:loss.id,receivedState:'Operativo/a',assetAvailabilityVersion:1,createdAt:'2026-12-14T15:00:00.000Z',quantity:1};
test('global directory includes retired, outside and inactive classes without operative fallback',()=>{
 const directory=c.assetDirectoryRows(catalog,'');assert.equal(directory.ready,true);assert.equal(directory.rows.length,5);
 const retiredEntry=directory.rows.find(entry=>directory.assetsByRow.get(entry).id==='retired');
 assert.equal(retiredEntry[0],'8');assert.equal(retiredEntry[5],'RET-99');assert.doesNotMatch(retiredEntry[1],/8/);
 assert.equal(c.assetDirectoryRows(catalog,'8').rows.length,0);
 assert.equal(c.assetDirectoryRows({assets:catalog.assets},'').ready,false);
 assert.equal(c.assetDirectoryRows(catalog,'out-10').rows[0][8],'Sin ubicación registrada');
 assert.deepEqual(ids(baseline),['ready']);
});
test('la consulta y el selector ordenan por separado sin perder el grupo externo ni modificar los datos',()=>{
 const data={assetDirectory:[
  {id:'a',numeroClase:'10',clase:'Taladro',serial:'AA'},
  {id:'b',numeroClase:'6',clase:'YT',serial:'ZZ'},
  {id:'c',numeroClase:'7',clase:'Taladro',serial:'S-2'},
  {id:'d',numeroClase:'1',clase:'YT',mina:'Providencia',serial:'X'},
  {id:'e',numeroClase:'12',clase:'Taladro'}
 ]};
 const before=structuredClone(data),directory=c.assetDirectoryRows(data,'');
 const [list,picker]=vm.runInContext('[window.SKAssetSort.create(directoryColumns),window.SKAssetSort.create(directoryColumns)]',c);
 const ordered=(sort,query=directory)=>Array.from(c.orderedDirectoryRows(query,sort),row=>query.assetsByRow.get(row).id);
 list.change('clase');list.change('serial');
 assert.deepEqual(ordered(list),['a','c','e','b','d']);
 assert.deepEqual(ordered(picker),['c','a','e','b','d']);
 list.change('serial','earlier');list.change('serial');
 assert.deepEqual(ordered(list),['b','c','a','e','d']);
 picker.change('number');
 assert.deepEqual(ordered(picker),['b','c','a','e','d']);
 picker.change('number');
 assert.deepEqual(ordered(picker),['e','a','c','b','d']);
 assert.deepEqual(ordered(picker,c.assetDirectoryRows(data,'Taladro')),['e','a','c']);
 assert.deepEqual(ordered(list),['b','c','a','e','d']);
 list.change('serial','remove');list.change('clase','remove');
 assert.deepEqual(ordered(list),['c','a','e','b','d']);
 assert.deepEqual(data,before);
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
 assert.equal(c.assetDirectoryRows(catalog,'ret-99').rows[0][6],'Mina externa');
 assert.equal(c.assetDirectoryRows(catalog,'123 selectivos').rows.length,1);
 assert.equal(c.assetDirectoryRows(catalog,'123 area 4').rows.length,0);
});
test('repair age uses actual repairStartedAt and Bogota calendar dates',()=>{
 const repairs=c.assetDirectoryRows(catalog,'','repair');assert.equal(repairs.rows.length,1);assert.match(repairs.rows[0][9],/4 días en reparación/);
 assert.match(c.assetDirectoryRows({assetDirectory:[{...repair,repairStartedAt:''}]},'','repair').rows[0][9],/Fecha de reparación no registrada/);
 const returnedState={...repair,estado:'Operativo/a',repairStartedAt:'2026-12-11T04:30:00.000Z'};
 assert.equal(c.assetDirectoryRows({assetDirectory:[returnedState]},'','repair').rows.length,1);
});
test('consulta y selector usan mina y ubicación del directorio sin habilitar ni mutar activos',()=>{
 const local={...current,numeroClase:'680',mina:'Sandra K',ubicacion:'Socavón · Nivel 4',serial:'8',nombreResponsable:'Laura',areaAsignada:'Producción'};
 const other={...current,id:'other',numeroClase:'1',mina:'El Silencio',areaInicial:'Selectivos',minaActual:'Sandra K',areaActual:'Obras Civiles',ubicacion:'Socavon – Nivel 4 · 374',serial:'PH-100',modelo:'B6',fabricante:'Acero',marcaActual:'M1'};
 const data={assetDirectory:[other,local,{...other,id:'unknown',numeroClase:'52',mina:'Providencia'}]};
 const before=structuredClone(data);
 const directory=c.assetDirectoryRows(data,'');
 assert.deepEqual(Array.from(directory.rows,entry=>entry[6]),['Sandra K','El Silencio','Providencia']);
 assert.deepEqual(Array.from(vm.runInContext('directoryHeaders.slice(6)',c)),['MINA PROPIETARIA','ASIGNADA A','UBICACIÓN','ESTADO','RESPONSABLE','OBSERVACIONES']);
 assert.equal(directory.rows[0][7],'Sin área registrada');
 assert.deepEqual(Array.from(directory.rows[1].slice(0,8)),['1','Taladro','B6','Acero','M1','PH-100','El Silencio','Selectivos']);
 assert.equal(directory.rows[1][8],'Sandra K · Sostenimiento · Socavón, Nivel 4, Corte 374');
 assert.equal(c.assetDirectoryRows(data,'providencia selectivos sandra sostenimiento').rows.length,1);
 assert.equal(c.assetDirectoryRows(data,'produccion').rows.length,0);
 assert.equal(c.assetDirectoryRows(data,'680').rows.length,0);
 assert.equal(c.assetDirectoryRows(data,'8').rows[0][5],'8');
 assert.equal(c.assetDirectoryRows(data,'externos nivel 4 corte 374').rows.length,2);
 const options=c.warehouseAssetOptions([{id:other.id,clase:other.clase},{id:local.id,clase:local.clase}],data);
 assert.deepEqual(Array.from(options,row=>row[0]),[local.id,other.id]);
 assert.match(options[0][1],/Sandra K · Socavón, Nivel 4 · Operativo\/a · Laura$/);
 assert.match(options[1][1],/El Silencio · Asignada a Selectivos · Sandra K · Sostenimiento · Socavón, Nivel 4, Corte 374/);
 assert.deepEqual(data,before);
});
test('Observaciones conserva ficha y novedad en consultas y selectores, con filtro y orden propios',()=>{
 const data={assetDirectory:[
  {...current,id:'z',ubicacion:'Socavón',nivel:4,corteLugar:'370',observaciones:'Zona norte',observacionesNovedad:'Revisión de motor'},
  {...current,id:'a',observaciones:'Ajustar correa',observacionesNovedad:'Ajustar correa'},
  {...current,id:'n'},
 ]};
 const filtered=c.assetDirectoryRows(data,'norte revision corte 370'),notes='Zona norte (ficha) · Revisión de motor (novedad)';
 assert.equal(filtered.rows.length,1);assert.equal(filtered.rows[0].at(-1),notes);
 assert.equal(filtered.rows[0][8],'Socavón, Nivel 4, Corte 370');
 const [option]=c.warehouseAssetOptions([{id:'z',clase:current.clase}],data);
 assert.ok(option[1].endsWith(notes));
 const directory=c.assetDirectoryRows(data,''),order=vm.runInContext('window.SKAssetSort.create(directoryColumns)',c);
 order.change('observations');
 assert.deepEqual(Array.from(c.orderedDirectoryRows(directory,order),row=>row.at(-1)),['Ajustar correa',notes,'']);
 order.change('observations');
 assert.deepEqual(Array.from(c.orderedDirectoryRows(directory,order),row=>row.at(-1)),[notes,'Ajustar correa','']);
});
test('las opciones habilitadas respetan el movimiento y el rol',()=>{
 const retired={...current,id:'retired',estado:'Dado de baja'};
 c.snapshot={catalog:{...catalog,assets:[...catalog.assets,retired]}};
 function search(kind,query='',filter='',principal=false){
  const eligible=c.fixedAssets(criterion,kind,principal);
  const assetDirectory=c.eligibleAssetDetails(eligible,c.snapshot.catalog);
  const result=c.assetDirectoryRows({assetDirectory},query,filter);
  return Array.from(result.rows,entry=>result.assetsByRow.get(entry).id).sort();
 }
 assert.deepEqual(search('delivery'),['ready']);
 assert.deepEqual(search('loan','L-30'),[]);
 assert.deepEqual(search('transfer_out','','repair'),['repair']);
 assert.deepEqual(search('income','L-30'),['lost']);
 assert.deepEqual(search('income','OUT-10','',true),[]);
 assert.deepEqual(search('income','RET-99'),[]);
 assert.deepEqual(search('income','RET-99','',true),['retired']);
 c.snapshot={...c.snapshot,pending:[{id:'issued',kind:'delivery',assetId:current.id}]};
 assert.deepEqual(search('delivery'),[]);
});
test('el préstamo selecciona el activo y se desvincula al cambiarlo manualmente',()=>{
 const f={assetId:{},incomeType:{},itemId:{value:criterion.id},sourceLoanId:{value:'src'},quantity:{},assetMode:{}};
 const loan={sourceDeliveryId:'src',itemId:criterion.id,assetId:'ready',quantity:1};
 const seen=[];
 const ctx=vm.createContext({f,records:()=>[loan],fieldsForItem(){},fieldsForAssetReceipt(){seen.push(f.assetId.value)}});
 vm.runInContext(source.slice(source.indexOf(' const sourceLoanForItem='),source.indexOf(" find('#warehouseSearch').oninput=")),ctx);
 f.sourceLoanId.onchange();
 assert.equal(f.assetId.value,'ready');assert.equal(f.quantity.value,1);
 f.assetId.onchange();assert.equal(f.sourceLoanId.value,'src');
 f.assetId.value='other';f.assetId.onchange();
 assert.equal(f.sourceLoanId.value,'');assert.deepEqual(seen,['ready','ready','other']);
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
test('el alta en bodega solo incluye el área inicial elegida y exige un servidor que la conserve',()=>{
 const f=Object.fromEntries(['newSerial','newMine','newModel','newBrand','newMark','newNumber','newLength','newSize','newInitialArea'].map(key=>[key,{value:''}]));
 f.newMine.value='Providencia';f.newSerial.value='T-23';
 const ctx=vm.createContext({window:c.window,f,snapshot:{},crypto:{randomUUID:()=>'new'},flagged:()=>false});
 vm.runInContext(source.slice(source.indexOf(' function newWarehouseAsset('),source.indexOf(' function deliveryTime(')),ctx);
 const prepare=()=>ctx.prepareWarehouseMovement({kind:'income',fechaISO:c.today(),quantity:1,newAsset:ctx.newWarehouseAsset()},criterion,c.today()).newAsset;
 assert.equal(prepare().areaInicial,undefined);
 f.newInitialArea.value='Selectivos';
 assert.throws(prepare,/Sincroniza la bodega/);
 ctx.snapshot.capabilities={assetCustodyV1:true};
 const created=prepare();
 assert.equal(created.areaInicial,'Selectivos');assert.equal(created.minaOrigen,'Providencia');
 f.newInitialArea.value='Área del funcionario';assert.throws(prepare,/área de asignación inicial válida/);
});
test('el alta guarda la medida individual en la unidad del criterio y limpia la medida al cambiar de elemento',()=>{
 const input={value:'',dataset:{}},caption={},field={querySelector:()=>caption};
 const ctx=vm.createContext({window:c.window,snapshot:{},find:()=>field,f:{newSize:input},flagged:value=>value===true});
 vm.runInContext(source.slice(source.indexOf(' function updateNewSizeField('),source.indexOf(' function fieldsForAssetReceipt(')),ctx);
 vm.runInContext(source.slice(source.indexOf(' function prepareWarehouseMovement('),source.indexOf(' function deliveryTime(')),ctx);
 const grinder={...criterion,id:'p',name:'Pulidora 4 pulgadas'};
 const scaled={...criterion,id:'t',usesSize:true,unidadTamano:'ft'};
 function prepare(selected,measurement){
  const row={kind:'income',quantity:1,fechaISO:c.today(),newAsset:{serial:'T-23',...measurement}};
  return ctx.prepareWarehouseMovement(row,selected,c.today()).newAsset;
 }
 ctx.updateNewSizeField(grinder);
 assert.equal(field.hidden,true);assert.equal(input.disabled,true);assert.equal(input.required,false);
 assert.equal(prepare(grinder).tamano,undefined);
 ctx.snapshot.capabilities={warehouseAssetSizeV1:true};
 ctx.updateNewSizeField(grinder);
 assert.equal(input.required,true);assert.equal(field.hidden,false);assert.equal(input.value,'');assert.match(caption.textContent,/PULGADAS/);
 input.value='4,5';ctx.updateNewSizeField(grinder);assert.equal(input.value,'4,5');
 for(const bad of [undefined,'0','-4','alto'])assert.throws(()=>prepare(grinder,{tamano:bad,unidadTamano:'in'}),/tamaño/);
 assert.equal(prepare(grinder,{tamano:input.value,unidadTamano:'in'}).tamano,4.5);
 assert.equal(prepare({...grinder,usesSize:false}).tamano,undefined);
 ctx.updateNewSizeField(scaled);assert.equal(input.value,'');assert.match(caption.textContent,/PIES/);
 assert.throws(()=>prepare(scaled,{tamano:6,unidadTamano:'in'}),/unidad/);
 assert.equal(prepare(scaled,{tamano:6,unidadTamano:'ft'}).unidadTamano,'ft');
 ctx.updateNewSizeField(null);assert.equal(field.hidden,true);assert.equal(input.disabled,true);assert.equal(input.required,false);
});
test('el repintado tras sincronizar funciona con reglas antiguas y conserva una medida en edición',()=>{
 const rules={...c.window.SKAssetRules};
 const input={value:'',dataset:{}},caption={},field={querySelector:()=>caption};
 const ctx=vm.createContext({window:{SKAssetRules:rules},snapshot:{capabilities:{warehouseAssetSizeV1:true}},find:()=>field,
  f:{newSize:input},flagged:value=>value===true});
 vm.runInContext(source.slice(source.indexOf(' function updateNewSizeField('),source.indexOf(' function fieldsForAssetReceipt(')),ctx);
 vm.runInContext(source.slice(source.indexOf(' function prepareWarehouseMovement('),source.indexOf(' function deliveryTime(')),ctx);
 const grinder={id:'p',name:'Pulidora',isFixedAsset:true};
 const create=(selected,asset)=>ctx.prepareWarehouseMovement({kind:'income',quantity:1,fechaISO:c.today(),newAsset:{serial:'G12',...asset}},selected,c.today());
 ctx.updateNewSizeField(grinder);input.value='4,5';
 delete rules.sizeUnitFor;delete rules.sizeRequiredFor;delete rules.positiveSize;
 ctx.updateNewSizeField(grinder);
 assert.match(caption.textContent,/Actualizar app/);assert.equal(input.value,'4,5');assert.equal(input.dataset.unit,'in');
 assert.throws(()=>create(grinder,{}),/Actualizar app/);
 assert.throws(()=>create({...criterion,usesSize:true,unidadTamano:'ft'},{}),/Actualizar app/);
 Object.assign(rules,c.window.SKAssetRules);ctx.updateNewSizeField(grinder);assert.equal(input.value,'4,5');assert.equal(input.disabled,false);
 delete rules.sizeUnitFor;
 ctx.updateNewSizeField(null);assert.equal(field.hidden,true);
 ctx.updateNewSizeField(criterion);assert.equal(field.hidden,true);
 assert.equal(create(criterion,{}).newAsset.serial,'G12');
});
test('la recepción por reparación o desde otra mina se remite a Plaza sin habilitar el ingreso local',()=>{
 const f={itemId:{value:criterion.id},assetMode:{value:'registered'},assetId:{value:'repair'}},submit={},incomeRoute={},receivedStateField={dataset:{}};
 const ctx=vm.createContext({f,item:id=>id===criterion.id?criterion:null,submit,incomeRoute,receivedStateField,receivedStateInputs:[],assetPicker:{refresh(){}},
  eligibleAssets:()=>[repair,{id:'external',warehouseIncomeReason:'external'},loss],assetIncomeReason:c.assetIncomeReason,
  view:'income',find:()=>submit,updateSaveButton(){submit.disabled=false}});
 vm.runInContext(source.slice(source.indexOf(' function fieldsForAssetReceipt('),source.indexOf(' const itemPicker=')),ctx);
 for(const id of ['repair','external','lost']){
  f.assetId.value=id;ctx.fieldsForAssetReceipt();
  assert.equal(submit.disabled,id!=='lost');
  assert.equal(incomeRoute.hidden,id==='lost');
  assert.equal(receivedStateField.disabled,id!=='lost');
 }
 f.assetMode.value='new';ctx.fieldsForAssetReceipt();
 assert.equal(submit.disabled,false);assert.equal(incomeRoute.hidden,false);assert.match(incomeRoute.textContent,/para reparación.*Plaza Blending/);
 f.itemId.value='consumible';ctx.fieldsForAssetReceipt();assert.equal(incomeRoute.hidden,true);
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

test('las cuatro receptoras ven la misma clase completa sin habilitar equipos ajenos, con o sin datos de disponibilidad',()=>{
 const locations={plaza:'Bodega de Superficie',production:'Bodega de Producción - N. 4',desmin:'Bodega DESMIN',obras:'Bodega Obras Civiles',selectivos:'Bodega Selectivos'};
 const directory=Object.entries(locations).map(([id,ubicacion])=>({id,ubicacion,clase:'Taladro',mina:'Providencia',areaInicial:'Plaza Blending',serial:'SN-'+id}));
 directory.push({id:'no-catalogo',clase:'Taladro',ubicacion:'Socavón'},{id:'otro',clase:'Motosierra'},{id:'borrado',clase:'Taladro',deleted:true});
 try{
  for(const scope of ['production','desmin','obras','selectivos'])for(const legacy of [false,true]){
   c.scope=scope;
   const assets=directory.slice(0,5).map(row=>legacy?row:{...row,inWarehouse:row.id===scope,canIssue:true});
   const snapshot={catalog:{criteria:[criterion],assetDirectory:directory,assets}};
   const before=structuredClone(snapshot);
   for(const kind of ['loan','transfer_out','delivery','stock']){
    assert.deepEqual(ids(snapshot,kind),[scope]);
    const picker=query=>c.warehousePickerRows(criterion,snapshot.catalog,c.fixedAssets(criterion,kind),query,'');
    const {directory:all,allowed,available}=picker('');
    assert.equal(all.rows.length,6);assert.equal(available,1);assert.deepEqual([...allowed],[scope]);
    assert.equal(picker('SN-plaza').directory.rows.length,1);assert.equal(picker('SN-plaza').available,0);
    assert.equal(picker('SN-'+scope).available,1);
   }
   assert.deepEqual(ids(snapshot,'income'),[scope]);
   for(const kind of ['income','return']){
    const pending=assets.filter(asset=>asset.id!==scope).map(asset=>({assetId:asset.id,kind,receivedState:'Operativo/a'}));
    assert.deepEqual(ids({...snapshot,pending}),[scope]);
   }
   assert.deepEqual(ids({...snapshot,pending:[{assetId:scope,kind:'transfer_out'},{assetId:scope,kind:'income'}]}),[]);
   assert.deepEqual(snapshot,before);
  }
 }finally{c.scope='production'}
});

test('una clase grande conserva las fichas sin número, las bajas y los resultados posteriores a la fila 250',()=>{
 const assetDirectory=Array.from({length:270},(_,i)=>({id:'M'+i,clase:'Motosierra',serial:'SN-'+i,numeroClase:i<250?String(i+1):'',estado:i===269?'Dado de baja':'Operativo/a'}));
 assetDirectory.push({id:'other',clase:'Taladro'});
 const directory=c.assetDirectoryRows({assetDirectory},'','','2026-12-18','motosierra');
 assert.equal(directory.rows.length,270);
 assert.ok(directory.rows.some(row=>row[5]==='SN-269'&&row[9]==='Dado de baja'));
 assert.equal(c.warehousePickerRows({name:'Motosierra'},{assetDirectory},[],'','').available,0);
});

test('el consumo de cadena encuentra la motosierra en socavón y excluye equipos dados de baja, extraviados o de prueba',()=>{
 const machine={id:'en-corte',clase:'Motosierra',estado:'Operativo/a',ubicacion:'Socavón'};
 const catalog={assetDirectory:[machine,{...machine,id:'perdida',estado:'Extraviado'},
  {...machine,id:'perdida-ubicacion',ubicacion:'Extraviada'},{...machine,id:'baja',estado:'Dado/a de baja'},
  {...machine,id:'prueba',isTestAsset:true},{...machine,id:'borrada',deleted:true},
  {...machine,id:'afilador',clase:'Afilador de motosierra'}]};
 assert.deepEqual(Array.from(c.eligibleChainsaws(catalog),row=>row.id),['en-corte']);
});
