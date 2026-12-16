const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {entry}=require('./session-fixture.cjs');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const incident='2026-12-10T15:00:00.000Z',receivedAt='2026-12-14T15:00:00.000Z';

function harness(initial={},sessionUser={id:'operator',documento:'operator',role:'plaza_operator'}){
 const nodes=new Map(),downloads=[],alerts=[],writes=[],storage=new Map();
 const makeNode=()=>({value:'',hidden:false,textContent:'',innerHTML:'',dataset:{},style:{},classList:{add(){},remove(){}},
   addEventListener(){},setAttribute(){},removeAttribute(){}});
 const document={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,makeNode());return nodes.get(selector)}};
 const ctx=vm.createContext({document,Blob,Date,console,Event:class Event{},crypto:{},setTimeout(){return 1},clearTimeout(){},
  alert:message=>alerts.push(message),navigator:{onLine:true},
  window:{SKEntry:entry,alert:message=>alerts.push(message),addEventListener(){},dispatchEvent(){},SK_SYNC_CONFIG:{apiUrl:'https://fixture.invalid/'},
   SKPlazaLocal:{write:async value=>writes.push(clone(value))}},
  sessionStorage:{getItem:key=>key==='skPlazaToken'?'test':key==='skPlazaUser'?JSON.stringify(sessionUser):null,setItem(){}},
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
 for(const file of ['asset-history.js','asset-search.js','asset-record-rules.js','asset-sort.js','spare-groups.js','plaza/asset-returns.js'])vm.runInContext(read(file),ctx);
 const source=read('plaza/plaza.js').split('  injectItemSearchStyle();setupDeliveryForm();')[0];
 vm.runInContext(source+`\nrender=()=>{};downloadBlob=(blob,name)=>window.capture(blob,name);movementShift=()=>({shiftKeeperId:'keeper'});validateDeliveryRecipient=()=>true;
 window.audit={rows:assetConsultationRows,filtered:filteredAssetConsultation,days:assetRepairDays,excel:exportAssetConsultation,
  order:assetOrder,pickerRows:assetPickerRows,pickerHTML:assetPickerHTML,matcher:assetQueryMatcher,cells:assetDirectoryCells,heading:assetDirectoryHeading,
  available:assetAvailableForDelivery,options:availableAssets,saveDelivery:saveDeliveryBatch,summary:loanReturnSummary,sync,reconcile:reconcilePlazaSnapshot,
  set:value=>{data=value;appReady=true;},get:()=>data,post:callback=>{post=callback},mode:value=>{deliveryMode=value},draft:rows=>{deliveryDraft=rows},
  preserve:callback=>{persistLocalChange=callback}};})();`,ctx);
 ctx.window.capture=(blob,name)=>downloads.push({blob,name});ctx.window.audit.set(initial);
 return {api:ctx.window.audit,front:ctx.window.SKPlazaReturns,ctx,nodes,node:selector=>document.querySelector(selector),downloads,alerts,writes};
}

function asset(id,extra={}){
 return {id,clase:'Pulidora',numeroClase:id,serial:'SER-'+id,nuevaMarca:'MAR-'+id,estado:'Operativo/a',ubicacion:'Bodega de Superficie',mina:'Sandra K',...extra};
}
function seed(){return {personal:[],inventoryCriteria:[{id:'pulidora',name:'Pulidora',isFixedAsset:true,allowLoan:true}],inventoryStock:[],assets:[],novelties:[],blendingIncomes:[],blendingDeliveries:[]};}

test('consulta y selectores comparten columnas, orden, ubicación y búsqueda sin el número de clase',async()=>{
 const data=seed();
 data.assets=[
  asset('external',{clase:'Compresor',mina:'Providencia',ubicacion:'Socavón · Nivel 4 · 374',numeroClase:'884422'}),
  asset('local',{modelo:'XP',fabricante:'<Fab>',numeroClase:'212',numeroMarcaActual:'0038'})
 ];
 const before=clone(data),h=harness(data),query=h.api.matcher('');
 const rows=h.api.pickerRows(data.assets,query);
 assert.deepEqual(Array.from(rows,row=>row.original.id),['local','external']);
 assert.deepEqual(Array.from(h.api.rows(),row=>row.original.id),['local','external']);
 const columns=['#','Clase','Modelo','Fabricante','Marca','N.º de marca','Serial','Mina propietaria','Ubicación','Estado','Responsable','Área'];
 const order=h.api.order(h.node('#incomeAssetResults'));
 for(const tag of ['span','th']){
  const heading=h.api.heading(tag,order);
  assert.deepEqual([...heading.matchAll(/<button [^>]+>([^<]+)</g)].map(match=>match[1].trim()),columns);
  assert.equal((heading.match(/↕/g)||[]).length,columns.length);
 }
 const html=h.api.pickerHTML(rows,query,asset=>({attributes:'data-asset="'+asset.id+'"',message:asset.id==='external'?'Solo consulta':''}),order);
 for(const markup of [html,rows.map(row=>h.api.cells(row,query,'query')).join('')]){
  assert.equal((markup.match(/class="assetExternalMine"/g)||[]).length,1);
  assert.match(markup,/<span class="assetExternalMine">Providencia<\/span>/);
  assert.match(markup,/>Socavón, Nivel 4, Corte 374</);
  assert.match(markup,/>884422</);
  assert.match(markup,/>0038</);
  assert.doesNotMatch(markup,/>EXTERNO|TRANSITORIO|<Fab>/i);
 }
 assert.match(html,/Solo consulta/);
 for(const [text,expected] of [['884422',[]],['socavon nivel 4 corte 374',['external']],['0038',['local']]]){
  h.node('#plazaAssetSearch').value=text;
  assert.deepEqual(Array.from(h.api.filtered().rows,row=>row.original.id),expected);
  assert.deepEqual(Array.from(h.api.pickerRows(data.assets,h.api.matcher(text)),row=>row.original.id),expected);
 }
 h.node('#plazaAssetSearch').value='';h.api.excel();
 const xml=await h.downloads[0].blob.text();
 assert.match(xml,/MINA PROPIETARIA/);
 assert.equal((xml.match(/>UBICACIÓN</g)||[]).length,1);
 assert.match(xml,/>Socavón, Nivel 4, Corte 374</);
 assert.deepEqual(data,before);
});

test('el orden de Plaza admite varias prioridades y se conserva al filtrar y exportar sin alterar los otros selectores',async()=>{
 const data=seed();
 data.assets=[asset('1',{modelo:'B',serial:'S2'}),asset('2',{modelo:'A',serial:'S10'}),
  asset('3',{modelo:'A',serial:'S1'}),asset('4',{modelo:'B',serial:'S5'}),
  asset('5',{modelo:'A',serial:'S0',mina:'Providencia'})];
 const before=clone(data),h=harness(data),order=h.api.order(h.node('#assetQuery'));
 const ids=()=>Array.from(h.api.filtered().rows,r=>r.original.id);
 order.change('model');order.change('serial');
 assert.deepEqual(ids(),['3','2','1','4','5']);
 order.change('serial','earlier');
 assert.deepEqual(ids(),['3','1','4','2','5']);
 order.change('serial');
 assert.deepEqual(ids(),['2','4','1','3','5']);
 h.node('#plazaAssetSearch').value='S1';
 assert.deepEqual(ids(),['2','3']);
 h.node('#plazaAssetSearch').value='';
 h.api.excel();
 const xml=await h.downloads[0].blob.text();
 assert.deepEqual([...xml.matchAll(/>(S\d+)<\/Data>/g)].map(match=>match[1]),['S10','S5','S2','S1','S0']);
 order.change('serial','remove');
 assert.deepEqual(ids(),['2','3','1','4','5']);
 const picker=h.api.order(h.node('#deliveryAssetSearchMenu')),query=h.api.matcher('');
 assert.equal(picker.active().length,0);
 picker.change('number');picker.change('number');
 const html=h.api.pickerHTML(h.api.pickerRows(data.assets,query),query,asset=>({attributes:'data-id="'+asset.id+'"'}),picker);
 assert.deepEqual([...html.matchAll(/data-id="([^"]+)"/g)].map(m=>m[1]),['4','3','2','1','5']);
 assert.deepEqual(ids(),['2','3','1','4','5']);
 assert.deepEqual(data,before);
});

test('la consulta incluye todos los estados y clases, con ubicación, mina y responsable, sin cambiar existencias o colas',()=>{
 const data=seed();data.personal=[{id:'person',nombre:'Responsable ficticio',documento:'123',area:'Producción'}];
 data.inventoryCriteria.push({id:'old',name:'Clase deshabilitada',isFixedAsset:true,active:false});
 data.assets=[asset('available'),asset('retired',{estado:'Dado/a de baja',ubicacion:'Desechado/a'}),
  asset('lost',{estado:'Extraviado',ubicacion:'Extraviado'}),asset('repair',{estado:'En reparación',ubicacion:'Segovia',repairStartedAt:incident}),
  asset('other',{ubicacion:'Bodega Obras Civiles'}),asset('assigned',{ubicacion:'Inventario de Producción',asignadaId:'person'}),
  asset('inactive-class',{clase:'Clase deshabilitada',active:false}),asset('orphan',{clase:'Clase sin criterio',mina:'Providencia'}),
  asset('unknown',{estado:'',ubicacion:'',mina:'',minaOrigen:'Carla'}),asset('deleted',{deleted:true})];
 const before=clone(data),h=harness(data),rows=h.api.rows();
 assert.equal(rows.length,9);assert.equal(rows.some(row=>row.asset.id==='deleted'),false);
 const byId=new Map(rows.map(row=>[row.asset.id,row.values]));
 assert.equal(byId.get('other').location,'Bodega Obras Civiles');assert.equal(byId.get('retired').state,'Dado/a de baja');
 assert.equal(byId.get('assigned').area,'Producción');assert.equal(byId.get('assigned').responsible,'Responsable ficticio · 123');
 assert.equal(byId.get('unknown').location,'');assert.equal(byId.get('unknown').owner,'Carla');
 assert.equal(h.api.available(data.assets[0]),true);
 for(const id of ['retired','lost','repair','other','assigned'])assert.equal(h.api.available(data.assets.find(row=>row.id===id)),false,id);
 assert.deepEqual(data,before);
});

test('solo la sesión principal opera sobre una baja desde su bodega sin omitir los requisitos del movimiento',()=>{
 const data=seed(),retired=asset('one',{estado:'Dado/a de baja'});data.assets=[retired];
 for(const session of [{role:'plaza_operator'},{role:'plaza_admin'},{role:'plaza_admin',principal:true}]){
  const h=harness(data,session);
  assert.equal(h.api.rows().length,1);
  assert.equal(h.api.available(retired,{allowRetired:true}),session.principal===true);
  assert.equal(h.api.options(data.inventoryCriteria[0]).length,session.principal===true?1:0);
  assert.equal(h.api.available({...retired,ubicacion:'Desechado/a'}),false);
  assert.equal(h.api.available({...retired,requiresWarehouseIncome:true}),false);
  assert.equal(h.api.available({...retired,syncRejected:true}),false);
 }
});

test('proyecta la ubicación de un movimiento válido, etiqueta pendientes y no usa un destino rechazado como ubicación',()=>{
 const data=seed();data.assets=[asset('one')];
 data.blendingIncomes=[{id:'income',assetId:'one',createdAt:'2026-12-01T12:00:00Z',syncState:'synced'}];
 data.blendingDeliveries=[{id:'pending',assetId:'one',exitKind:'warehouse',destination:'Bodega DESMIN',createdAt:'2026-12-02T12:00:00Z',syncState:'pending'}];
 const h=harness(data);let row=h.api.rows()[0];assert.equal(row.values.location,'Bodega DESMIN');assert.equal(row.values.status,'PENDIENTE DE SINCRONIZACIÓN');
 for(const flags of [{syncError:'Rechazado'},{syncRejected:true},{status:'rejected'},{bridgePending:true},{_historyConfirmed:false}]){
  data.blendingDeliveries.push({id:'bad',assetId:'one',destination:'Destino inválido',createdAt:'2026-12-03T12:00:00Z',syncState:'pending',...flags});
  row=h.api.rows()[0];assert.equal(row.values.location,'Bodega DESMIN');assert.notEqual(row.values.status,'');data.blendingDeliveries.pop();
 }
});

test('búsqueda global y exportación usan el mismo filtro, incluidos ubicación y marcas anteriores',async()=>{
 const data=seed();data.assets=[asset('one',{clase:'Clase fuera del catálogo',ubicacion:'Bodega Obras Civiles',marcaPrevia:'ANTIGUA-99'}),asset('two',{ubicacion:'Bodega DESMIN'})];
 const h=harness(data);h.node('#plazaAssetSearch').value='obras ANTIGUA-99';
 assert.deepEqual(Array.from(h.api.filtered().rows,row=>row.asset.id),['one']);
 h.api.excel();assert.equal(h.downloads.length,1);const xml=await h.downloads[0].blob.text();
 assert.match(xml,/Clase fuera del catálogo/);assert.match(xml,/Bodega Obras Civiles/);assert.doesNotMatch(xml,/Bodega DESMIN/);
 assert.equal((xml.match(/<Row[ >]/g)||[]).length,2);assert.match(xml,/ss:Type="String"/);
 h.node('#plazaAssetSearch').value='sin coincidencias';h.api.excel();assert.equal(h.downloads.length,1);
});

test('la ubicación central de una receptora prevalece sobre el traslado antiguo de Plaza sin inventar responsable legacy',()=>{
 const data=seed();data.personal=[{id:'old',nombre:'Responsable anterior',documento:'100',area:'Área anterior'}];
 data.assets=[asset('one',{ubicacion:'DESMIN · Nivel 5',asignadaId:'old',nombreResponsable:'Responsable anterior',documentoResponsable:'100',areaAsignada:'Área anterior',
  desminMovementRevision:3,updatedAt:'2026-12-12T15:00:00Z',fechaNovedad:'2026-12-01',horaNovedad:'10:00'})];
 data.blendingDeliveries=[{id:'old-transfer',assetId:'one',exitKind:'warehouse',destination:'Bodega DESMIN',createdAt:incident,recipientId:'old',recipientName:'Responsable anterior',recipientDocument:'100'}];
 const before=clone(data),h=harness(data);let row=h.api.rows()[0];
 assert.equal(row.values.location,'DESMIN · Nivel 5');assert.equal(row.values.responsible,'');assert.equal(row.values.area,'');assert.deepEqual(data,before);
 Object.assign(data.assets[0],{warehouseLastMovement:{id:'actual',warehouseId:'desmin',kind:'delivery',at:'2026-12-12T15:00:00Z',location:'DESMIN · Nivel 5'},
  asignadaId:'new',nombreResponsable:'Responsable actual',documentoResponsable:'200',areaAsignada:'Área actual'});
 row=h.api.rows()[0];assert.equal(row.values.location,'DESMIN · Nivel 5');assert.equal(row.values.responsible,'Responsable actual · 200');assert.equal(row.values.area,'Área actual');
 data.blendingIncomes.push({id:'later',assetId:'one',createdAt:receivedAt,broughtByName:'Trae ahora',receivedState:'Operativo/a',syncState:'pending'});
 row=h.api.rows()[0];assert.equal(row.values.location,'Bodega de Superficie');assert.equal(row.values.responsible,'Trae ahora');assert.equal(row.values.status,'PENDIENTE DE SINCRONIZACIÓN');
});

test('un ingreso antiguo o rechazado no ofrece para salida un activo ya entregado por una receptora',()=>{
 const data=seed(),row=asset('one',{ubicacion:'DESMIN · Nivel 5',desminMovementRevision:4,updatedAt:'2026-12-12T15:00:00Z'});data.assets=[row];
 data.blendingIncomes=[{id:'old-income',assetId:'one',receivedState:'Operativo/a',createdAt:incident}];
 const h=harness(data);assert.equal(h.api.available(row),false);assert.equal(h.api.options(data.inventoryCriteria[0]).length,0);
 for(const bad of [{syncError:'Rechazado'},{syncRejected:true},{bridgePending:true},{_historyConfirmed:false},{status:'rejected'}]){
  data.blendingIncomes.push({id:'rejected',assetId:'one',receivedState:'Operativo/a',createdAt:receivedAt,syncState:'pending',...bad});
  assert.equal(h.api.available(row),false);data.blendingIncomes.pop();
 }
 row.warehouseLastMovement={id:'real',location:row.ubicacion,warehouseId:'desmin',kind:'delivery',at:row.updatedAt};
 assert.equal(h.api.available(row),false);
 data.blendingIncomes.push({id:'pending',assetId:'one',receivedState:'Operativo/a',createdAt:receivedAt,syncState:'pending'});
 assert.equal(h.api.available(row),true,'Un ingreso local válido posterior sí cambia la ubicación prevista');
});

test('En reparación filtra por incidente vigente y cuenta días calendario Bogotá: hoy 0, ayer 1, sin fecha queda vacío',async()=>{
 const data=seed();data.assets=[asset('today',{estado:'En reparación',repairStartedAt:'2026-12-15T02:00:00Z'}),
  asset('yesterday',{estado:'En reparación',repairStartedAt:'2026-12-14T04:59:00Z'}),
  asset('missing',{estado:'En reparación',updatedAt:'2020-01-01T00:00:00Z'}),
  asset('manually-operational',{estado:'Operativo/a',repairStartedAt:incident,requiresWarehouseIncome:true}),asset('clear')];
 const h=harness(data),at=Date.parse('2026-12-15T03:00:00Z');
 assert.equal(h.api.days(data.assets[0],at),0);assert.equal(h.api.days(data.assets[1],at),1);
 assert.equal(h.api.days(data.assets[2],at),'');assert.equal(h.api.days(asset('future',{repairStartedAt:'2027-01-01T00:00:00Z'}),at),'');
 h.node('#plazaAssetState').value='repair';assert.deepEqual(Array.from(h.api.filtered().rows,row=>row.asset.id).sort(),['manually-operational','missing','today','yesterday']);
 h.api.excel();assert.match(h.downloads[0].name,/_en_reparacion\.xls$/);assert.match(await h.downloads[0].blob.text(),/DÍAS EN REPARACIÓN/);
});

test('un incidente bloquea selector y entrega hasta ingreso pendiente válido posterior, sin desbloquear por estado manual',()=>{
 const data=seed();const row=asset('one',{requiresWarehouseIncome:true,warehouseIncomeRequiredAt:incident});data.assets=[row];
 const h=harness(data);assert.equal(h.api.available(row),false);assert.equal(h.api.options(data.inventoryCriteria[0]).length,0);
 const income={id:'receipt',assetId:row.id,itemId:'pulidora',quantity:1,createdAt:receivedAt,receivedState:'Operativo/a',syncState:'pending'};
 for(const extra of [{createdAt:incident},{createdAt:'invalid'},{receivedState:'Averiado/a'},{receivedState:'En reparación'},{incomeType:'REPARACIÓN'},
  {syncError:'Error'},{syncRejected:true},{bridgePending:true},{status:'rejected'},{_historyConfirmed:false},{reversed:true},{deleted:true},{reversalOf:'old'}]){
  data.blendingIncomes=[{...income,...extra}];assert.equal(h.api.available(row),false,JSON.stringify(extra));
 }
 data.blendingIncomes=[income];assert.equal(h.api.available(row),true);assert.equal(h.api.options(data.inventoryCriteria[0]).length,1);
 h.api.draft([{assetId:row.id}]);assert.equal(h.api.options(data.inventoryCriteria[0]).length,0);
 row.requiresWarehouseIncome=false;data.blendingIncomes=[];h.api.draft([]);assert.equal(h.api.available(row),true,'Recepción confirmada o ficha anterior sin incidente');
});

test('la excepción de salida a reparación mantiene el estado permitido sin permitir un operativo pendiente de ingreso',()=>{
 const data=seed(),row=asset('one',{requiresWarehouseIncome:true,warehouseIncomeRequiredAt:incident});data.assets=[row];const h=harness(data);
 assert.equal(h.api.available(row,{allowNonOperational:true}),false);
 row.estado='En reparación';assert.equal(h.api.available(row),false);assert.equal(h.api.available(row,{allowNonOperational:true}),true);
 row.ubicacion='Bodega Obras Civiles';assert.equal(h.api.available(row,{allowNonOperational:true}),false);
 row.ubicacion='Bodega de Superficie';row.estado='Averiado/a';assert.equal(h.api.available(row,{allowNonOperational:true}),false);
 row.estado='Extraviado';assert.equal(h.api.available(row,{allowNonOperational:true}),false);
});

test('el guardado real revalida el ingreso requerido de un activo agregado antes de la novedad',async()=>{
 const data=seed();data.assets=[asset('one',{requiresWarehouseIncome:true,warehouseIncomeRequiredAt:incident})];
 const h=harness(data),submit={disabled:false};let writes=0;
 const form={inert:false,elements:{itemId:{value:''},recipientCompany:{value:'SK'},recipientId:{value:'person'}},querySelector:()=>submit};
 h.api.mode('loan');h.api.draft([{itemId:'pulidora',itemName:'Pulidora',assetId:'one',quantity:1,deliveryType:'PRÉSTAMO',destination:'Operación'}]);
 h.api.preserve(async()=>{writes++;});assert.equal(await h.api.saveDelivery(form),false);assert.equal(writes,0);assert.match(h.alerts.at(-1),/no está disponible/);
 assert.equal(data.blendingDeliveries.length,0);
});

test('conciliación conserva los flags centrales incluso si el activo conserva su movimiento local pendiente',()=>{
 const previous=seed();previous.assets=[asset('one',{syncState:'pending'})];
 previous.blendingDeliveries=[{id:'out',assetId:'one',syncState:'pending'}];const h=harness(previous);
 const sent={assets:clone(previous.assets),blendingIncomes:[],blendingDeliveries:clone(previous.blendingDeliveries)};
 const incoming=seed();incoming.assets=[asset('one',{requiresWarehouseIncome:true,warehouseIncomeRequiredAt:incident,repairStartedAt:incident})];
 const result=h.api.reconcile({ok:true,capabilities:{assetAvailabilityV1:true},data:incoming},sent,previous);
 assert.equal(result.assets[0].syncState,'pending');assert.equal(result.assets[0].requiresWarehouseIncome,true);assert.equal(result.assets[0].warehouseIncomeRequiredAt,incident);
 assert.equal(result.assets[0].repairStartedAt,incident);
 assert.equal(previous.assets[0].requiresWarehouseIncome,undefined,'No se reescribe la copia previa');
});

test('la primera sincronización descarga flags y solo después de persistir anuncia la versión de disponibilidad',async()=>{
 const initial=seed(),h=harness(initial),requests=[];
 h.api.post(async request=>{
  requests.push(clone(request));
  if(requests.length===1)return {ok:true,updatedAt:'server-revision',capabilities:{assetAvailabilityV1:true,collaboratorRevisionsV1:true},data:seed()};
  return {ok:true,notModified:true,updatedAt:'server-revision',capabilities:{assetAvailabilityV1:true,collaboratorRevisionsV1:true}};
 });
 assert.equal(await h.api.sync(true),true);assert.equal(requests[0].assetAvailabilityVersion,undefined);
 assert.equal(h.writes.at(-1).capabilities.assetAvailabilityV1,true);
 assert.equal(await h.api.sync(true),true);assert.equal(requests[1].assetAvailabilityVersion,1);assert.equal(h.writes.length,1);
});

test('un ingreso confirmado cierra el préstamo real y el resumen indica recepción por Ingresos sin crear devolución',()=>{
 const data=seed(),loan={id:'loan',assetId:'one',itemId:'pulidora',quantity:1,deliveryType:'PRÉSTAMO',destination:'Operación',createdAt:incident};
 data.assets=[asset('one')];data.blendingDeliveries=[loan];
 const income={id:'received',assetId:'one',itemId:'pulidora',quantity:1,loanId:'loan',createdAt:receivedAt,broughtByName:'Persona ficticia',syncState:'synced'};
 data.blendingIncomes=[income];const before=clone(data),h=harness(data);
 assert.equal(h.front.returned(data,loan),income);assert.equal(h.front.loanState(data,loan),'DEVUELTO');
 assert.match(h.api.summary(loan),/Recepción por Ingresos/);assert.match(h.api.summary(loan),/Trae: Persona ficticia/);
 assert.deepEqual(data,before);assert.equal(data.blendingDeliveries.length,1);assert.equal(data.blendingDeliveries[0].movementType,undefined);
 for(const extra of [{syncState:'pending'},{loanId:'other'},{assetId:'other'},{itemId:'other'},{quantity:2},{createdAt:incident},
  {syncError:'Error'},{syncRejected:true},{_historyConfirmed:false},{bridgePending:true},{reversed:true},{reversedAt:receivedAt},{reversalOf:'another'}]){
  data.blendingIncomes=[{...income,...extra}];assert.equal(h.front.returned(data,loan),undefined,JSON.stringify(extra));assert.notEqual(h.front.loanState(data,loan),'DEVUELTO');
 }
});
