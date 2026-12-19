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
   addEventListener(){},setAttribute(){},removeAttribute(){},replaceChildren(...options){this.options=options}});
 const document={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,makeNode());return nodes.get(selector)}};
 const ctx=vm.createContext({document,Blob,Date,console,Event:class Event{},Option:class{constructor(text,value){Object.assign(this,{text,value})}},crypto:{},setTimeout(){return 1},clearTimeout(){},
  alert:message=>alerts.push(message),navigator:{onLine:true},
  window:{SKEntry:entry,alert:message=>alerts.push(message),addEventListener(){},dispatchEvent(){},SK_SYNC_CONFIG:{apiUrl:'https://fixture.invalid/'},
   SKPlazaLocal:{write:async value=>writes.push(clone(value))}},
  sessionStorage:{getItem:key=>key==='skPlazaToken'?'test':key==='skPlazaUser'?JSON.stringify(sessionUser):null,setItem(){}},
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
 for(const file of ['asset-history.js','asset-search.js','asset-record-rules.js','asset-sort.js','spare-groups.js','plaza/asset-returns.js'])vm.runInContext(read(file),ctx);
 const source=read('plaza/plaza.js').split('  injectItemSearchStyle();setupDeliveryForm();')[0];
 vm.runInContext(source+`\nrender=()=>{};downloadBlob=(blob,name)=>window.capture(blob,name);movementShift=()=>({shiftKeeperId:'keeper'});validateDeliveryRecipient=()=>true;
 window.audit={rows:assetConsultationRows,renderDirectory:renderAssetConsultation,filtered:filteredAssetConsultation,days:assetRepairDays,excel:exportAssetConsultation,
  order:assetOrder,deliveryPickerRows,pickerRows:assetPickerRows,pickerHTML:assetPickerHTML,matcher:assetQueryMatcher,cells:assetDirectoryCells,heading:assetDirectoryHeading,
  blockReason:assetDeliveryBlockReason,available:assetAvailableForDelivery,options:availableAssets,saveDelivery:saveDeliveryBatch,summary:loanReturnSummary,sync,reconcile:reconcilePlazaSnapshot,
  set:value=>{data=value;appReady=true;},get:()=>data,post:callback=>{post=callback},mode:value=>{deliveryMode=value},draft:rows=>{deliveryDraft=rows},
  selectIncomeItem,clearIncomeAsset,incomeSelection:()=>incomeAssetItemId,incomeLines:()=>incomeDraft,
  preserve:callback=>{persistLocalChange=callback}};})();`,ctx);
 ctx.window.capture=(blob,name)=>downloads.push({blob,name});ctx.window.audit.set(initial);
 return {api:ctx.window.audit,front:ctx.window.SKPlazaReturns,ctx,nodes,node:selector=>document.querySelector(selector),downloads,alerts,writes};
}

function asset(id,extra={}){
 return {id,clase:'Pulidora',numeroClase:id,serial:'SER-'+id,nuevaMarca:'MAR-'+id,estado:'Operativo/a',ubicacion:'Bodega de Superficie',mina:'Sandra K',...extra};
}
function seed(){return {personal:[],inventoryCriteria:[{id:'pulidora',name:'Pulidora',isFixedAsset:true,allowLoan:true}],inventoryStock:[],assets:[],novelties:[],blendingIncomes:[],blendingDeliveries:[]};}

test('el selector muestra toda la clase y solo habilita salidas de Plaza, incluso al filtrar o tener un borrador',async()=>{
 const data=seed(),criterion=data.inventoryCriteria[0];
 data.assets=[asset('local',{mina:'Providencia',areaInicial:'Producción'}),asset('otra',{ubicacion:'Bodega DESMIN',areaInicial:'Plaza Blending'}),
  asset('sin-numero',{numeroClase:'',ubicacion:'Producción'}),asset('sin-ubicacion',{ubicacion:''}),asset('baja',{estado:'Dado de baja'}),
  asset('otra-clase',{clase:'Motosierra'}),asset('eliminada',{deleted:true})];
 const {api,node,downloads}=harness(data);
 const classes=node('#plazaAssetClass');
 assert.equal(api.filtered().rows.length,6);
 assert.deepEqual(classes.options.map(o=>o.text),['Todas las clases','Motosierra (1)','Pulidora (5)']);
 classes.value='pulidora';
 const filtered=api.filtered().rows;
 assert.equal(filtered.length,5);
 const picker=query=>api.deliveryPickerRows(criterion,api.matcher(query));
 const ids=rows=>Array.from(rows,r=>r.asset.id).sort();
 assert.deepEqual(ids(picker('').rows),ids(filtered));
 assert.deepEqual([...picker('').allowed],['local']);
 assert.deepEqual(ids(picker('DESMIN').rows),['otra']);
 assert.deepEqual(api.options(criterion).map(a=>a.id),['local']);
 api.draft([{assetId:'local'}]);
 assert.equal(picker('').allowed.size,0);assert.equal(picker('').rows.length,5);
 api.excel();const xml=await downloads[0].blob.text();
 assert.match(xml,/SER-sin-numero/);assert.doesNotMatch(xml,/SER-otra-clase|SER-eliminada/);
});

test('una recepción local rechazada no da permiso de salida ni oculta la ficha en Plaza',()=>{
 const data=seed(),criterion=data.inventoryCriteria[0];
 data.assets=[asset('en-revision',{syncState:'pending'})];
 data.blendingIncomes=[{id:'in',assetId:'en-revision',createdAt:receivedAt,syncState:'pending',syncError:'Sigue en otra bodega'}];
 const {api}=harness(data);
 const picker=api.deliveryPickerRows(criterion,api.matcher(''));
 assert.equal(picker.rows.length,1);assert.equal(picker.allowed.size,0);
 assert.equal(api.options(criterion).length,0);assert.match(api.blockReason(data.assets[0]),/revisión/);
});

test('Ingresos no anticipa un envío de DESMIN, Selectivos o Sostenimiento en la copia local',()=>{
 const {ctx}=harness(seed());
 ctx.window.SKPlaza={getUser:()=>({}),assetProjection:asset=>({asset})};
 vm.runInContext(read('plaza/asset-not-found.js').replace(/\}\)\(\);\s*$/, 'window.checkIncome=plazaIncomeBlockReason;})();'),ctx);
 const reason=ubicacion=>ctx.window.checkIncome(asset('uno',{ubicacion}));
 for(const location of ['Bodega DESMIN','Bodega Selectivos','Bodega Obras Civiles','Bodega Sostenimiento'])assert.match(reason(location),/Enviar a Plaza/);
 assert.equal(reason('Producción'),'');assert.equal(reason('Socavón'),'');assert.match(reason('Plaza Blending'),/ya está/);
});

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
 const columns=['#','Clase','Modelo','Fabricante','Marca','N.º de marca','Serial','Mina propietaria','Asignada a','Ubicación','Estado','Responsable','Observaciones'];
 const order=h.api.order(h.node('#incomeAssetResults'));
 for(const tag of ['span','th']){
  const heading=h.api.heading(tag,order);
  assert.deepEqual([...heading.matchAll(/<button [^>]+>([^<]+)</g)].map(match=>match[1].trim()),columns);
  assert.equal((heading.match(/<span aria-hidden="true"><svg\b/g)||[]).length,columns.length);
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
 assert.match(xml,/MINA PROPIETARIA/);assert.match(xml,/ASIGNADA A/);assert.doesNotMatch(xml,/MINA DE ORIGEN/);
 assert.equal((xml.match(/>UBICACIÓN</g)||[]).length,1);
 assert.match(xml,/>Socavón, Nivel 4, Corte 374</);
 assert.deepEqual(data,before);
});

test('Observaciones cierra la consulta, el selector y el Excel, con búsqueda por ficha o novedad y ubicación completa',async()=>{
 const data=seed();
 data.assets=[asset('one',{observaciones:'Zona <A> & B',observacionesNovedad:'Revisar guía',minaActual:'Sandra K',
   areaActual:'Selectivos',ubicacion:'Socavón',nivel:'4',corteLugar:'370'}),
  asset('two',{observaciones:'Ajuste',observacionesNovedad:'Ajuste'}),asset('three')];
 const before=clone(data),h=harness(data),section=h.node('#assetQuery');
 section.querySelector=selector=>h.node('#assetQuery '+selector);
 section.querySelectorAll=()=>[];
 h.api.renderDirectory();
 assert.equal(h.node('#plazaAssetCount').textContent,'3 activos');
 h.api.order(section).change('observations');
 const rows=h.api.filtered().rows;
 assert.deepEqual(Array.from(rows,row=>row.original.id),['two','one','three']);
 assert.equal(rows[0].values.observations,'Ajuste');
 assert.equal(rows[1].values.location,'Sandra K · Selectivos · Socavón, Nivel 4, Corte 370');
 for(const text of ['zona','guia 370']){
  h.node('#plazaAssetSearch').value=text;
  h.api.renderDirectory();
  assert.equal(h.node('#plazaAssetCount').textContent,'1 activo');
  const query=h.api.matcher(text),picker=h.api.pickerRows(data.assets,query);
  assert.deepEqual(Array.from(picker,row=>row.original.id),['one']);
  for(const markup of [h.node('#assetQuery tbody').innerHTML,h.api.cells(picker[0],query,'picker')]){
   assert.match(markup,/class="plazaAssetObservations"/);
   assert.match(markup,/&#60;A&#62; &#38; B/);
   assert.match(markup,/Revisar/);
   assert.match(markup,/<mark>/);
   assert.doesNotMatch(markup,/<A>/);
  }
 }
 h.api.excel();
 const xml=await h.downloads[0].blob.text();
 assert.match(xml,/>OBSERVACIONES<\/Data><\/Cell><\/Row>/);
 assert.match(xml,/Zona &lt;A&gt; &amp; B/);assert.match(xml,/Revisar guía/);
 assert.match(xml,/Sandra K · Selectivos · Socavón, Nivel 4, Corte 370/);
 assert.doesNotMatch(xml,/Ajuste/);
 h.node('#plazaAssetSearch').value='sin coincidencia';h.api.renderDirectory();
 assert.equal(h.node('#plazaAssetCount').textContent,'0 activos');
 assert.deepEqual(data,before);
});

test('Observaciones usa la última novedad válida y omite observaciones antiguas, revertidas y rechazadas',()=>{
 const data=seed();
 data.assets=[asset('one',{observaciones:'Ficha de equipo',ubicacion:'Socavón',minaActual:'Sandra K',areaActual:'DESMIN'})];
 data.novelties=[
  {id:'old',assetId:'one',createdAt:incident,observaciones:'Obsoleta'},
  {id:'latest',assetId:'one',createdAt:receivedAt,descripcion:'Revista física',ubicacion:'Socavón',nivel:4,corteLugar:'380w',observaciones:'Pendiente de revisión'},
  {id:'reversed',assetId:'one',createdAt:'2026-12-14T16:00:00Z',observaciones:'Revertida',reversed:true},
  {id:'rejected',assetId:'one',createdAt:'2026-12-14T17:00:00Z',observaciones:'Rechazada',syncRejected:true}
 ];
 const h=harness(data),[row]=h.api.rows();
 assert.equal(row.values.location,'Sandra K · DESMIN · Socavón, Nivel 4, Corte 380w');
 assert.match(row.values.observations,/Ficha de equipo/);
 assert.match(row.values.observations,/Pendiente de revisión/);
 assert.doesNotMatch(row.values.observations,/Obsoleta|Revertida|Rechazada/);
 assert.equal(h.api.pickerRows(data.assets,h.api.matcher('revision')).length,1);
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
 assert.equal(byId.get('other').location,'Sandra K · Sostenimiento');assert.equal(byId.get('retired').state,'Dado/a de baja');
 assert.equal(byId.get('assigned').area,'');assert.equal(byId.get('assigned').location,'Sandra K');assert.equal(byId.get('assigned').responsible,'Responsable ficticio · 123');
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
 const h=harness(data);let row=h.api.rows()[0];assert.equal(row.values.location,'Sandra K · DESMIN');assert.equal(row.values.status,'PENDIENTE DE SINCRONIZACIÓN');
 for(const flags of [{syncError:'Rechazado'},{syncRejected:true},{status:'rejected'},{bridgePending:true},{_historyConfirmed:false}]){
  data.blendingDeliveries.push({id:'bad',assetId:'one',destination:'Destino inválido',createdAt:'2026-12-03T12:00:00Z',syncState:'pending',...flags});
  row=h.api.rows()[0];assert.equal(row.values.location,'Sandra K · DESMIN');assert.notEqual(row.values.status,'');data.blendingDeliveries.pop();
 }
});

test('búsqueda global y exportación usan el mismo filtro, incluidos ubicación y marcas anteriores',async()=>{
 const data=seed();data.assets=[asset('one',{clase:'Clase fuera del catálogo',ubicacion:'Bodega Obras Civiles',marcaPrevia:'ANTIGUA-99'}),asset('two',{ubicacion:'Bodega DESMIN'})];
 const h=harness(data);h.node('#plazaAssetSearch').value='sostenimiento ANTIGUA-99';
 assert.deepEqual(Array.from(h.api.filtered().rows,row=>row.asset.id),['one']);
 h.api.excel();assert.equal(h.downloads.length,1);const xml=await h.downloads[0].blob.text();
 assert.match(xml,/Clase fuera del catálogo/);assert.match(xml,/Sandra K · Sostenimiento/);assert.doesNotMatch(xml,/DESMIN/);
 assert.equal((xml.match(/<Row[ >]/g)||[]).length,2);assert.match(xml,/ss:Type="String"/);
 h.node('#plazaAssetSearch').value='sin coincidencias';h.api.excel();assert.equal(h.downloads.length,1);
});

test('la ubicación central de una receptora prevalece sobre el traslado antiguo de Plaza sin inventar responsable legacy',()=>{
 const data=seed();data.personal=[{id:'old',nombre:'Responsable anterior',documento:'100',area:'Área anterior'}];
 data.assets=[asset('one',{ubicacion:'DESMIN · Nivel 5',asignadaId:'old',nombreResponsable:'Responsable anterior',documentoResponsable:'100',areaAsignada:'Área anterior',
  desminMovementRevision:3,updatedAt:'2026-12-12T15:00:00Z',fechaNovedad:'2026-12-01',horaNovedad:'10:00'})];
 data.blendingDeliveries=[{id:'old-transfer',assetId:'one',exitKind:'warehouse',destination:'Bodega DESMIN',createdAt:incident,recipientId:'old',recipientName:'Responsable anterior',recipientDocument:'100'}];
 const before=clone(data),h=harness(data);let row=h.api.rows()[0];
 assert.equal(row.values.location,'Sandra K · DESMIN · Nivel 5');assert.equal(row.values.responsible,'');assert.equal(row.values.area,'');assert.deepEqual(data,before);
 Object.assign(data.assets[0],{warehouseLastMovement:{id:'actual',warehouseId:'desmin',kind:'delivery',at:'2026-12-12T15:00:00Z',location:'DESMIN · Nivel 5'},
  asignadaId:'new',nombreResponsable:'Responsable actual',documentoResponsable:'200',areaAsignada:'Área actual'});
 row=h.api.rows()[0];assert.equal(row.values.location,'Sandra K · DESMIN · Nivel 5');assert.equal(row.values.responsible,'Responsable actual · 200');assert.equal(row.values.area,'');
 data.blendingIncomes.push({id:'later',assetId:'one',createdAt:receivedAt,broughtByName:'Trae ahora',receivedState:'Operativo/a',syncState:'pending'});
 row=h.api.rows()[0];assert.equal(row.values.location,'Sandra K · Plaza Blending');assert.equal(row.values.responsible,'Trae ahora');assert.equal(row.values.status,'PENDIENTE DE SINCRONIZACIÓN');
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
 for(const extra of [{createdAt:incident},{createdAt:'invalid'},{receivedState:'Averiado/a'},{receivedState:'En reparación'},{incomeType:'REPARACIÓN'},{paraReparacion:true},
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

test('una YT de Providencia conserva sus datos de alta al consultar el traslado a otra área de Sandra K',async()=>{
 const data=seed();
 data.personal=[{id:'person',nombre:'Receptor',area:'Área del funcionario'}];
 data.assets=[asset('yt',{clase:'YT',mina:'Providencia',minaOrigen:'Providencia',areaInicial:'Selectivos',
   minaActual:'Sandra K',areaActual:'Plaza Blending'})];
 data.blendingDeliveries=[{id:'deliver',assetId:'yt',createdAt:receivedAt,exitKind:'warehouse',
  destination:'Bodega Obras Civiles',destinationWarehouseId:'obras',recipientId:'person',areaActual:'Obras Civiles'}];
 const h=harness(data),before=clone(data),query=h.api.matcher('Providencia Selectivos Sostenimiento');
 const [picker]=h.api.pickerRows(data.assets,query),[row]=h.api.rows();
 assert.deepEqual(picker.values,row.values);
 assert.equal(row.values.owner,'Providencia');
 assert.equal(row.values.area,'Selectivos');
 assert.equal(row.values.location,'Sandra K · Sostenimiento');
 h.api.excel();
 const xml=await h.downloads[0].blob.text();
 assert.match(xml,/>Providencia<.*>Selectivos<.*>Sandra K · Sostenimiento</);
 assert.doesNotMatch(xml,/Área del funcionario|MINA DE ORIGEN/);
 assert.deepEqual(data,before);
});

test('la devolución de un préstamo vuelve a Plaza con la mina y el área inicial intactas',()=>{
 const data=seed();
 data.personal=[{id:'person',nombre:'Receptor',area:'Administrativa'}];
 data.assets=[asset('loaned',{mina:'Providencia',areaInicial:'Selectivos',ubicacion:'Operación',areaActual:'DESMIN'})];
 data.blendingDeliveries=[{id:'loan',itemId:'pulidora',assetId:'loaned',createdAt:incident,quantity:1,recipientId:'person',
  destination:'Operación',deliveryType:'PRÉSTAMO',areaActual:'DESMIN'}];
 const h=harness(data);
 const row=h.front.createReturn(data,'loan',{returnedById:'person',returnedAt:receivedAt},{},new Date(receivedAt));
 assert.equal(row.minaActual,'Sandra K');assert.equal(row.areaActual,'Plaza Blending');
 data.blendingDeliveries.push(row);
 const {values}=h.api.rows()[0];
 assert.equal(values.location,'Sandra K · Plaza Blending');
 assert.equal(values.owner,'Providencia');assert.equal(values.area,'Selectivos');
});

test('el ingreso normal y el de reparación de activos mantienen dueño y área inicial aun en altas externas',()=>{
 const data=seed(),h=harness(data);
 data.capabilities={externalIncomeV1:true};
 data.assets=[asset('sk',{clase:'YT',numeroClase:'11'}),asset('prov',{mina:'Providencia',clase:'YT',numeroClase:'3'})];
 h.ctx.window.SKPlaza={getData:()=>data};
 vm.runInContext(read('plaza/asset-not-found.js').replace(/\}\)\(\);\s*$/, 'window.auditIncome={incomeContext,prepareNewAsset,receiveAtPlaza};})();'),h.ctx);
 const {incomeContext,prepareNewAsset,receiveAtPlaza}=h.ctx.window.auditIncome;
 assert.equal(incomeContext('','Providencia',false),null);
 assert.match(h.alerts.pop(),/reparación/);
 const context=incomeContext('TRASLADO','Providencia',true),candidate={clase:'YT'};
 assert.equal(context.paraReparacion,false);assert.equal(context.originMine,'Providencia');assert.equal(context.incomeType,'TRASLADO');
 assert.equal(prepareNewAsset(candidate,'Providencia','Selectivos',context),true);
 assert.equal(candidate.numeroClase,'4');
 receiveAtPlaza(candidate,{...context,receivedState:'Operativo/a'});
 assert.equal(candidate.mina,'Providencia');assert.equal(candidate.minaOrigen,'Providencia');assert.equal(candidate.activoExterno,true);
 assert.equal(candidate.areaInicial,'Selectivos');assert.equal(candidate.areaActual,'Plaza Blending');
 assert.equal(candidate.minaActual,'Sandra K');assert.equal(candidate.ubicacion,'Bodega de Superficie');
 const original={clase:'Motosierra',mina:'Providencia',minaOrigen:'El Silencio',areaInicial:'Producción'};
 const repair=incomeContext('REPARACIÓN','',false);
 assert.equal(repair.paraReparacion,true);assert.equal(repair.receivedState,'En reparación');
 assert.equal(repair.incomeType,undefined);assert.equal(repair.originMine,undefined);
 receiveAtPlaza(original,repair);
 assert.equal(original.estado,'En reparación');assert.equal(original.disponibleEntrega,'No');
 receiveAtPlaza(original,{...incomeContext('TRASLADO','',false),receivedState:'Operativo/a'});
 assert.equal(original.disponibleEntrega,'Sí');assert.equal(original.estado,'Operativo/a');
 assert.equal(original.mina,'Providencia');assert.equal(original.minaOrigen,'El Silencio');assert.equal(original.areaInicial,'Producción');
});

test('la conciliación de una ficha pendiente rescata solo la asignación documentada al darla de alta',()=>{
 const previous=seed(),incoming=seed();
 previous.assets=[asset('legacy',{syncState:'pending',areaActual:'DESMIN',ubicacion:'Bodega DESMIN'})];
 previous.blendingDeliveries=[{id:'move',assetId:'legacy',syncState:'pending'}];
 const sent={assets:clone(previous.assets),blendingIncomes:[],blendingDeliveries:clone(previous.blendingDeliveries)};
 incoming.assets=[asset('legacy',{createdAt:incident,areaAsignada:'Producción',
   areaAsignadaRevision:{at:incident,value:'Selectivos'}})];
 const h=harness(previous);
 const reconcile=()=>h.api.reconcile({ok:true,data:incoming},sent,previous).assets[0];
 const local=reconcile();
 assert.equal(local.areaInicial,'Selectivos');assert.equal(local.areaActual,'DESMIN');
 assert.equal(local.syncState,'pending');assert.equal(previous.assets[0].areaInicial,undefined);
 incoming.assets[0].areaAsignadaRevision.at=receivedAt;
 assert.equal(reconcile().areaInicial,undefined);
});

test('el servidor previo solo recibe movimientos compatibles y al actualizarse recibe lo pendiente con su ficha',async()=>{
 const data=seed(),requests=[];
 data.capabilities={assetCustodyV1:true};
 data.assets=['transferred','repair','loan','exit','normal'].map(id=>asset(id,{syncState:'pending'}));
 const pending=(id,extra)=>({id:'move-'+id,assetId:id,syncState:'pending',...extra});
 data.blendingIncomes=[pending('transferred',{incomeType:'TRASLADO'}),pending('repair',{paraReparacion:true}),
   pending('normal',{paraReparacion:false}),pending('prior',{receivedState:'Operativo/a'}),
   {id:'stock',itemId:'consumible',quantity:1,syncState:'pending'}];
 data.blendingDeliveries=[pending('loan',{areaActual:'Selectivos',deliveryType:'PRÉSTAMO'}),
   pending('exit',{exitKind:'mine',destinationMine:'Providencia',deliveryType:'TRASLADO'}),
   {id:'linked',assetId:'repair',syncState:'pending'}];
 const h=harness(data);
 let upgraded=false;
 const capabilities={mineReturnOwnerV2:true,inventoryLoansV1:true};
 h.api.post(async request=>{
  requests.push(clone(request));
  if(!request.data.assets)return {ok:true,capabilities:{...capabilities,assetCustodyV1:upgraded}};
  const confirmed=seed();
  for(const name of ['assets','blendingIncomes','blendingDeliveries'])confirmed[name]=request.data[name].map(row=>({...row,syncState:'synced'}));
  return {ok:true,data:confirmed,capabilities:{...capabilities,assetCustodyV1:upgraded}};
 });
 assert.equal(await h.api.sync(true),false);
 assert.deepEqual(requests[0].data,{});
 assert.deepEqual(requests[1].data.assets,[]);
 assert.deepEqual(requests[1].data.blendingIncomes.map(row=>row.id),['move-prior','stock']);
 assert.deepEqual(requests[1].data.blendingDeliveries,[]);
 assert.equal(h.api.get().assets.filter(row=>row.syncState==='pending').length,5);
 assert.match(h.node('#syncStatus').textContent,/sin cambiar la propiedad/);
 upgraded=true;
 assert.equal(await h.api.sync(true),true);
 assert.deepEqual(requests[2].data,{});
 assert.equal(requests[3].data.assets.length,5);
 assert.deepEqual(requests[3].data.blendingIncomes.map(row=>row.id),['move-transferred','move-repair','move-normal']);
 assert.deepEqual(requests[3].data.blendingDeliveries.map(row=>row.id),['move-loan','move-exit','linked']);
 assert.equal(h.api.get().assets.some(row=>row.syncState==='pending'),false);
});

test('Retorno reconoce la ubicación física de Plaza y explica los bloqueos con un historial local vacío',()=>{
 const data=seed(),row=asset('p2',{clase:'YT',mina:'Providencia',ubicacion:'Plaza Blending',areaActual:'Plaza Blending'});
 data.assets=[row];
 const h=harness(data);
 assert.equal(h.api.rows()[0].values.location,'Sandra K · Plaza Blending');
 assert.equal(h.api.available(row),true);
 assert.equal(h.api.blockReason(row),'');
 assert.match(h.api.blockReason({...row,ubicacion:'Operación'}),/«Operación»/);
 assert.match(h.api.blockReason({...row,ubicacion:''}),/ubicación física/);
 assert.match(h.api.blockReason({...row,syncError:'rechazado'}),/confirmación/);
 assert.match(h.api.blockReason({...row,estado:'Averiado/a'}),/Averiado/);
 assert.match(h.api.blockReason({...row,requiresWarehouseIncome:true,warehouseIncomeReason:'external'}),/salida fuera de mina/);
});

test('elegir una clase en Ingresos abre el selector y cancelar conserva los elementos comunes del borrador',()=>{
 const data=seed();
 data.inventoryCriteria.push({id:'cable',name:'Cable',fractionable:true},{id:'motosierra',name:'Motosierra',isFixedAsset:true});
 const {api,node}=harness(data),steps=[];
 const form=node('#incomeForm'),item=node('item'),notes=node('notes');
 item.closest=()=>({_clearItemSearch:()=>{item.value=''}});
 notes.closest=()=>node('label-notas');
 form.elements={itemId:item,notes};
 form.querySelector=()=>node('guardar-ingreso');
 form.dispatchEvent=()=>steps.push(api.incomeSelection());
 const select=id=>{item.value=id;api.selectIncomeItem()};
 select('cable');
 assert.equal(api.incomeSelection(),'');
 assert.equal(api.incomeLines().length,1);
 assert.deepEqual(steps,[]);
 select('motosierra');
 assert.equal(api.incomeSelection(),'motosierra');
 assert.equal(api.incomeLines().length,1);
 assert.deepEqual(steps,['motosierra']);
 api.clearIncomeAsset();
 assert.equal(api.incomeSelection(),'');
 assert.deepEqual(steps,['motosierra','']);
 assert.equal(api.incomeLines()[0].itemId,'cable');
 select('pulidora');
 assert.equal(steps.at(-1),'pulidora');
 assert.equal(api.incomeLines()[0].quantity,1);
});
