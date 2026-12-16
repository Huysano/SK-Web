const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const history=require('../asset-history.js');
const window={SKAssetHistory:history,addEventListener(){}},document={querySelector:()=>null};
const read=path=>readFileSync(join(__dirname,'..',path),'utf8');
const browser=vm.createContext({window,document});
for(const name of ['asset-record-rules','asset-sort','asset-search','asset-list-order'])vm.runInContext(read(name+'.js'),browser);
const rules=window.SKAssetRules;
const server=vm.createContext({});vm.runInContext(read('backend/apps-script/Code.gs'),server);
const asset={id:'yt1',clase:'YT',modelo:'29',mina:'Providencia',areaInicial:'Selectivos',minaActual:'Sandra K',areaActual:'Producción',
 ubicacion:'Socavón',observaciones:'Marcación legible',fechaNovedad:'2026-12-15',horaNovedad:'09:50',currentNoveltyId:'revista-1',descripcionNovedad:'Revista física'};
const notice={assetId:'yt1',id:'revista-1',fechaNovedad:'2026-12-15',horaNovedad:'09:50',descripcion:'Revista física',ubicacion:'Socavón, Nivel 4, Corte 370',observaciones:'Revisar <válvula>'};
const data={novelties:[notice,{...notice,id:'anulada',horaNovedad:'11:00',reversed:true,observaciones:'Anulada'},
 {...notice,id:'anterior',horaNovedad:'08:00',observaciones:'Antigua'},{...notice,id:'extemporánea',horaNovedad:'10:00',historyOnly:true,observaciones:'Solo historial'}]};
const expected='Sandra K · Producción · Socavón, Nivel 4, Corte 370';
test('El contador elimina el participio en singular, plural y vacío',()=>{
 assert.deepEqual([0,1,71].map(rules.assetCount),['0 activos','1 activo','71 activos']);
 const box={},status={};
 window.SKAssetOwnership.renderPickerRows(box,status,[asset],'','YT');
 assert.equal(status.textContent,'1 activo');
 assert.match(box.innerHTML,/Observaciones/);
 window.SKAssetOwnership.renderPickerRows(box,status,[asset],'no coincide','YT');
 assert.equal(status.textContent,'0 activos');
});
test('La consulta y los cuatro directorios completan Socavón solo con el reporte vigente',()=>{
 const events=history.timeline(data);
 const cells=window.SKAssetOwnership.pickerValues(asset,events);
 const directory=server.warehouseAssetDirectory_(data,[asset])[0];
 assert.equal(cells.location,expected);
 assert.equal(cells.observations,'Marcación legible (ficha) · Revisar <válvula> (novedad)');
 assert.equal(rules.custody(directory).location,expected);
 assert.equal(rules.observations(directory),cells.observations);
 assert.equal(directory.observacionesNovedad,notice.observaciones);
 assert.equal(asset.ubicacion,'Socavón');assert.equal(asset.observacionesNovedad,undefined);
 assert.equal(directory.novelties,undefined);
 const row=window.SKAssetOwnership.results([directory],'válvula 370')[0];
 assert.match(row.content,/&#60;<mark>válvula<\/mark>&#62;/);
 assert.doesNotMatch(row.content,/<válvula>|Antigua|Anulada|Solo historial/);
});
test('Una novedad sin observación o un traslado posterior no heredan notas ni cortes anteriores',()=>{
 const newer={...notice,id:'nueva',horaNovedad:'12:00',observaciones:'',ubicacion:'Socavón'};
 const events=history.timeline({novelties:[notice,newer]});
 const current={...asset,observacionesNovedad:'Antigua',horaNovedad:'12:00',currentNoveltyId:'nueva'};
 assert.equal(rules.observations(current,events),'Marcación legible');
 assert.equal(rules.custody(current,events).location,'Sandra K · Producción · Socavón');
 const moved={...asset,areaActual:'Obras Civiles',ubicacion:'Bodega Obras Civiles',fechaNovedad:'2026-12-16',currentNoveltyId:''};
 const [row]=server.warehouseAssetDirectory_(data,[moved]);
 assert.equal(rules.custody(row).location,'Sandra K · Obras Civiles');
 assert.equal(rules.observations(row),'Marcación legible');
 assert.equal(rules.observations({observaciones:'Única',observacionesNovedad:'Única'}),'Única');
});
test('Detalle libre, código antiguo y campos separados mantienen una sola ubicación',()=>{
 assert.equal(rules.custody({ubicacion:'Nivel 4 corte 380w'}).location,'Socavón, Nivel 4, Corte 380w');
 assert.equal(rules.custody({ubicacion:'Socavón · Nivel 4 · 370'}).location,'Socavón, Nivel 4, Corte 370');
 assert.equal(rules.custody({ubicacion:'Socavón',nivel:4,corteLugar:'Guía Norte'}).location,'Socavón, Nivel 4, Guía Norte');
 assert.equal(rules.custody({ubicacion:'Socavón',nivel:4,corteLugar:'370'}).location,'Socavón, Nivel 4, Corte 370');
 assert.equal(rules.custody({ubicacion:'Socavón'}).location,'Socavón');
 assert.equal(rules.custody({ubicacion:'Taller',nivel:4,corteLugar:'370'}).location,'Taller');
});
