const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const load=(globals={})=>{
 const window={addEventListener(){},SKAssetHistory:require('../asset-history.js')};
 const ctx=vm.createContext({window,...globals});
 for(const file of ['asset-record-rules.js','asset-field-compat.js','asset-search.js','asset-list-order.js']){
  vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8'),ctx);
 }
 return {ctx,window,...window.SKAssetOwnership};
};
const base={id:'fixture',clase:'YT',mina:'Sandra K',ubicacion:'Mina Providencia'};
test('solo resalta otra mina identificada y respeta el origen antes que la propiedad',()=>{
 const {isAwayFromOrigin}=load();
 for(const asset of [base,{...base,mina:'Providencia',minaOrigen:'Sandra K.'},{...base,ubicacion:'Providencia'}]){
  assert.equal(isAwayFromOrigin(asset),true);
 }
 for(const asset of [
  {...base,ubicacion:'Mina Sandra K.'},{...base,mina:'SK 3-7',ubicacion:'Mina Sandra K.'},{...base,minaOrigen:'Providencia'},
  ...['Socavón','Bodega de Superficie','Bodega de Producción-N. 4','Segovia','Mina Sin registrar','Desechado/a',''].map(ubicacion=>({...base,ubicacion})),
  {...base,mina:'Sin registrar'}
 ])assert.equal(isAwayFromOrigin(asset),false,JSON.stringify(asset));
});
test('el marcador va en Ubicación y no reemplaza el estilo de baja',()=>{
 const {renderPickerRows}=load(),box={};
 renderPickerRows(box,null,[{...base,estado:'Dado/a de baja'},{...base,id:'local',ubicacion:'Socavón'}],'','');
 assert.match(box.innerHTML,/assetRowRetired/);
 assert.match(box.innerHTML,/Ubicación<\/span><span class="assetListValue assetLocationAway" title="Ubicado en otra mina">Mina Providencia/);
 assert.equal(box.innerHTML.split('assetLocationAway').length,2);
});

function queryFixture(){
 const body={},nodes=new Map();
 const document={getElementById(id){
  if(!nodes.has(id))nodes.set(id,{value:'',replaceChildren(){}});
  return nodes.get(id);
 }};
 document.getElementById('assetQueryList').querySelector=()=>({tBodies:[body],tHead:{rows:[{}]},style:{setProperty(){}}});
 const {ctx,window}=load({document,Option:class {}});
 const detail=document.getElementById('assetQueryDetail');
 detail.querySelector=()=>null;
 window.SKAssetHistoryUI={show(){}};
 const source=fs.readFileSync(require.resolve('../asset-query.js'),'utf8');
 vm.runInContext(source.replace(/ mount\(\);\n\}\)\(\);/,' window.drawFixture=fixture=>{rows=fixture;draw()};window.openFixture=drawDetail;\n})();'),ctx);
 const record=(asset,projection)=>({asset,projection,clase:'YT',searchIndex:'',values:window.SKAssetOwnership.pickerValues(asset)});
 return {body,detail,window,record};
}

test('Consultas usa el origen de la ficha proyectada y conserva texto de ubicación',()=>{
 const {window,record,body}=queryFixture();
 const asset={...base,mina:'Providencia'};
 window.drawFixture([record(asset,{asset:{...asset,minaOrigen:'Sandra K'}}),record({...base,id:'local',ubicacion:'Socavón'})]);
 const marked=body.innerHTML.match(/assetLocationAway" title="Ubicado en otra mina">([^<]*)/g);
 assert.deepEqual(marked,['assetLocationAway" title="Ubicado en otra mina">Mina Providencia']);
});

test('Consultas muestra el estado en el resumen y retira el resaltado de extravío al ingresar',()=>{
 const {window,record,body,detail}=queryFixture();
 const asset={...base,estado:'Apto según inspección',ubicacion:'Bodega de Superficie'};
 const data={novelties:[{id:'loss',assetId:asset.id,descripcion:'Extravío',fechaNovedad:'2026-08-07',horaNovedad:'06:02'}]};
 function render(){
  const view=window.SKAssetHistory.project(asset,data);
  window.drawFixture([record(view.asset,view)]);
  window.openFixture(view);
  return detail.innerHTML.match(/<h3 id="assetQueryTitle"[^>]*>(.*?)<\/h3>/s)[1];
 }
 assert.match(render(),/Extraviado · Entrega bloqueada/);
 assert.match(body.innerHTML,/Extraviado · Entrega bloqueada/);
 assert.match(detail.innerHTML,/<dt>Estado<\/dt><dd>Extraviado<\/dd>/);
 assert.match(detail.innerHTML,/<dt>Descripción de la novedad<\/dt><dd>Extravío<\/dd>/);
 assert.match(body.innerHTML,/assetRowLost/);
 assert.match(body.innerHTML,/assetQueryLock/);
 assert.match(detail.innerHTML,/assetQueryCard isLost/);
 const legacy={...asset,estado:'Extraviado/a'};
 const visible=window.SKAssetOwnership.searchablePickerText(window.SKAssetOwnership.pickerValues(legacy));
 const query=window.SKAssetSearch.query('extravío');
 assert.equal(query.matchesIndex(window.SKAssetSearch.indexText(legacy,visible)),true);
 assert.equal(query.extra(legacy,visible),'Novedad: Extravío');
 data.blendingIncomes=[{id:'in',assetId:asset.id,createdAt:'2026-08-09T16:10:00Z',receivedState:'Operativo\/a',recoveredLoss:true}];
 assert.match(render(),/Estado · Operativo\/a/);
 assert.doesNotMatch(body.innerHTML+detail.innerHTML,/assetRowLost|assetQueryLock|assetQueryCard isLost/);
});

test('La baja conserva su propio estilo y los estados se muestran como texto',()=>{
 const {window,record,body,detail}=queryFixture();
 const retired={...base,estado:'Dado de baja',descripcionNovedad:'Extravío'};
 window.drawFixture([record(retired)]);
 window.openFixture({asset:retired,events:[]});
 assert.match(body.innerHTML,/assetRowRetired/);
 assert.match(detail.innerHTML,/assetQueryState isRetired/);
 assert.doesNotMatch(body.innerHTML+detail.innerHTML,/assetRowLost|assetQueryLock|assetQueryCard isLost/);
 window.openFixture({asset:{...base,estado:'<revisar>'},events:[]});
 assert.match(detail.innerHTML,/Estado · &#60;revisar&#62;/);
});
