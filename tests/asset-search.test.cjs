const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function app(){
 const nodes={'#assetSearch':{value:''},'#assetAdminList':{querySelectorAll:()=>[]}};
 const ctx=vm.createContext({window:{addEventListener(){}},document:{querySelector:key=>nodes[key]}});
 for(const file of ['asset-sort.js','asset-search.js','asset-record-rules.js','asset-field-compat.js','asset-list-order.js'])vm.runInContext(read(file),ctx);
 return {query:ctx.window.SKAssetSearch.query,indexText:ctx.window.SKAssetSearch.indexText,ownership:ctx.window.SKAssetOwnership,rules:ctx.window.SKAssetRules,nodes};
}
test('resalta cada fragmento literal y conserva tildes, puntuación y texto seguro',()=>{
 const {query}=app(),q=query('  guIa  a.2 ');
 assert.equal(q.html('Guía A.2 <gui\u0301a>'),'<mark>Guía</mark> <mark>A.2</mark> &#60;<mark>guía</mark>&#62;');
 assert.equal(q.matches('A-2 Guía'),false);
 assert.equal(query('ana').html('Banana'), 'B<mark>anana</mark>');
 assert.equal(query('[').html('YT [52]'), 'YT <mark>[</mark>52]');
});
test('registro y consulta filtran todas las palabras y explican coincidencias con marcas históricas',()=>{
 const {nodes,ownership}=app();
 const rows=[
  {id:'a',clase:'Taladro',modelo:'M2',marcaPrevia:'Guía-52',mina:'Providencia'},
  {id:'Guía-52',clase:'Taladro',modelo:'M2',mina:'Providencia',updatedAt:'2052'},
  {id:'c',clase:'Taladro',marcaPrevia:'Guía-52',mina:'Sandra K'},
  {id:'gone',deleted:true,clase:'Taladro',marcaPrevia:'Guía-52',mina:'Providencia'}
 ];
 nodes['#assetSearch'].value='GUIA-52  provi';
 ownership.render(rows);
 const html=nodes['#assetAdminList'].innerHTML;
 assert.equal((html.match(/<button[^>]+data-id=/g)||[]).length,1);
 assert.match(html,/data-id="a"/);
 assert.match(html,/assetListCaption">Marca anterior<\/span><span class="assetListValue"><mark>Guía-52<\/mark>/);
 assert.match(html,/<mark>Provi<\/mark>dencia/);
 assert.equal(ownership.results(rows,'2052').length,0);
 assert.equal(ownership.results(rows,'').length,3);
 nodes['#assetSearch'].value='desconocido';ownership.render(rows);
 assert.doesNotMatch(nodes['#assetAdminList'].innerHTML,/<button/);
});
test('documentos técnicos y serial oculto de columna no aparecen como coincidencias',()=>{
 const asset={id:'a123',clase:'Columna',numeroClase:'52',serial:'oculto',syncState:'pending'};
 const describe=()=>['Columna'];
 const {query}=app();
 for(const term of ['oculto','pending','a123'])assert.equal(query(term).rows([asset],describe).length,0);
 const [row]=query('52 columna').rows([asset],describe);
 assert.equal(row.detail,'# 52');
});
test('tocar una clase mantiene la opción hasta el clic y permite confirmar con Enter',()=>{
 const node=()=>({addEventListener(name,fn){this['on'+name]=fn}});
 const list=Object.assign(node(),{children:[],replaceChildren(){this.children=[]},append(button){this.children.push(button)}});
 const search=Object.assign(node(),{value:'',setAttribute(){},select(){}});
 const field=Object.assign(node(),{contains:target=>target===search||list.children.includes(target)});
 const document=Object.assign(node(),{createElement:()=>Object.assign(node(),{closest(){return this}})});
 const window={addEventListener(){}};
 vm.runInNewContext(read('asset-list-order.js'),{document,window});
 const classes={value:'',options:['','YT','Pulidora'].map(value=>({value,textContent:value||'Todas las clases'}))};
 const changes=[];
 window.SKAssetOwnership.bindClassFilter(field,search,list,classes,value=>changes.push(value));
 search.onfocus();
 const pulidora=()=>list.children.find(button=>button.textContent==='Pulidora');
 const press={button:0,target:pulidora(),preventDefault(){this.defaultPrevented=true}};
 list.onpointerdown?.(press);
 assert.deepEqual(changes,[],'empezar a desplazar la lista no selecciona una clase');
 // En un toque, el navegador puede emitir focusout sin enfocar el botón.
 field.onfocusout({relatedTarget:null});
 assert.equal(list.hidden,false,'la coincidencia sigue disponible para el clic');
 assert.equal(press.defaultPrevented,true,'presionar la opción conserva el foco del buscador');
 document.onpointerdown({target:{}});
 assert.equal(list.hidden,true);
 assert.deepEqual(changes,[],'salir sin completar el toque no cambia el filtro');
 search.onfocus();
 pulidora().onclick();
 assert.deepEqual(changes,['Pulidora']);
 assert.equal(search.value,'Pulidora');
 assert.equal(list.hidden,true);
 search.value='yt';search.oninput();
 field.onkeydown({key:'Enter',target:search,preventDefault(){}});
 assert.deepEqual(changes,['Pulidora','YT']);
 assert.equal(list.hidden,true);
});
test('el índice del listado respeta los alias, las tildes y los campos ocultos del buscador',()=>{
 const {query,indexText}=app();
 const asset={clase:'Columna',serial:'oculto',marcaAnterior:'Externa 23116876',numeroClase:'P1',orden:'interno',fabricante:'No aplica'};
 const label='Columna.29 · Ubicación Norte',index=indexText(asset,label);
 for(const input of ['externa ubicacion','P1 23116876','oculto','interno','aplica','otra','']){
  const q=query(input);assert.equal(q.matchesIndex(index),q.extra(asset,label)!==null,input);
 }
});

test('el serial No registra se puede repetir y no produce coincidencias parciales ni completas',()=>{
 const {query,indexText,ownership}=app();
 const rows=[{id:'a',clase:'Taladro',serial:'No registra',mina:'Sandra K'},{id:'b',clase:'Taladro',serial:' NO  REGISTRA ',mina:'Providencia'},{id:'c',clase:'Taladro',serial:'No registra-123'}];
 for(const input of ['registra','no registra']){
  assert.deepEqual(Array.from(ownership.results(rows,input),r=>r.asset.id),['c']);
  assert.equal(query(input).matchesIndex(indexText(rows[0],'Taladro')),false);
 }
 assert.equal(ownership.results(rows,'Taladro').length,3);
});

test('Registros y Novedades muestran el consecutivo primero, sin usarlo ni resaltarlo como coincidencia',()=>{
 const {ownership,nodes}=app();
 const rows=[
  {id:'class-only',clase:'YT',modelo:'28',numeroClase:'5A',numeroYT:'7B',orden:'9C',marcaActual:'IV',numeroMarcaActual:'4',serial:'25051234',mina:'Sandra K'},
  {id:'physical',clase:'YT',modelo:'29',numeroClase:'5A',marcaActual:'VIII',numeroMarcaActual:'5A',serial:'24680000',mina:'Sandra K'}
 ];
 for(const term of ['7B','9C','5A','IV','25051234']){
  nodes['#assetSearch'].value=term;
  ownership.render(rows);
  const novelty={};
  ownership.renderPickerRows(novelty,null,rows,term,'YT');
  const html=nodes['#assetAdminList'].innerHTML;
  assert.equal(novelty.innerHTML,html.replaceAll(' aria-pressed="false"',''));
  if(term==='7B'||term==='9C')assert.equal(html,'');
  else {
   assert.match(html,/assetListHeader"><span class="assetClassNumber"><button[^>]*data-sort-key="number"[^>]*># <span aria-hidden="true"><svg\b/);
   assert.match(html,/data-sort-key="label"[^>]*>Clase <span aria-hidden="true"><svg\b/);
   assert.match(html,/<abbr title="Número de clase">#<\/abbr><\/span><span class="assetListValue">5A<\/span>/);
   if(term==='5A'){
    assert.doesNotMatch(html,/data-id="class-only"/);
    assert.match(html,/N.º de marca<\/span><span class="assetListValue"><mark>5A<\/mark>/);
   }else assert.match(html,/data-id="class-only"/);
  }
 }
});

function assetQueryFixture(){
 const body={},nodes=new Map();
 const document={addEventListener(){},getElementById(id){
  if(!nodes.has(id))nodes.set(id,{value:'',replaceChildren(){}});
  return nodes.get(id);
 }};
 const table={tBodies:[body],tHead:{},style:{setProperty(){}}};
 document.getElementById('assetQueryList').querySelector=()=>table;
 const window={addEventListener(){},SKAssetHistory:require('../asset-history.js')};
 const ctx=vm.createContext({window,document,Option:class{}});
 for(const file of ['asset-sort.js','asset-record-rules.js','asset-field-compat.js','asset-search.js','asset-list-order.js','asset-history-ui.js'])vm.runInContext(read(file),ctx);
 vm.runInContext(read('asset-query.js').replace(/ mount\(\);\n\}\)\(\);/,' window.drawFixture=(fixtures,criteria=[])=>{rows=fixtures.map(asset=>describe({asset,events:[]}));order.criteria.splice(0,order.criteria.length,...criteria);draw()};\n})();'),ctx);
 return {body,document,table,window};
}

test('Consultas muestra el consecutivo primero y distingue números de marca y clase',()=>{
 const {body,document,table,window}=assetQueryFixture();
 const fixtures=[
  {id:'class-only',clase:'YT',modelo:'28',numeroClase:'5A',numeroYT:'7B',orden:'9C',numeroMarcaActual:'4',marcaActual:'IV',serial:'25051234',mina:'Sandra K'},
  {id:'physical',clase:'YT',modelo:'29',numeroClase:'5A',marcaActual:'VIII',numeroMarcaActual:'5A',serial:'24680000',mina:'Sandra K',descripcionNovedad:'Revista',fechaNovedad:'2026-12-14',horaNovedad:'13:50'}
 ];
 for(const [term,expected] of [['5A','physical'],['25051234','class-only'],['IV','class-only'],['7B',''],['9C',''],['Revista','physical']]){
  document.getElementById('assetQuerySearch').value=term;
  window.drawFixture(fixtures);
  assert.deepEqual([...body.innerHTML.matchAll(/data-query-asset-id="([^"]+)"/g)].map(m=>m[1]),expected?[expected]:[]);
  if(expected){
   assert.match(body.innerHTML,/<td class="assetListField assetClassNumber"><span class="assetListCaption">#<\/span><span class="assetListValue">5A<\/span>/);
   assert.match(body.innerHTML,/<button type="button" class="assetQueryLink" aria-pressed="false" aria-label="Seleccionar /);
  }
  if(expected==='physical')assert.match(body.innerHTML,/14\/12\/2026 13:50/);
  if(expected==='class-only')assert.match(body.innerHTML,/Sin novedades/);
 }
 assert.match(table.tHead.innerHTML,/<th[^>]+scope="colgroup"[^>]+colspan="2"[^>]*>Última novedad<\/th>/);
 assert.match(table.tHead.innerHTML,/aria-label="Número de clase"[^>]*><button[^>]+># /);
});

test('Observaciones cierra la tabla después de Última novedad, con y sin enlace de baja',()=>{
 const {body,table,window}=assetQueryFixture();
 for(const estado of ['Operativo/a','Dado de baja']){
  const observaciones='Revisar guía\n'+'Detalle '.repeat(35)+'fin';
  window.drawFixture([{id:'a',clase:'YT',estado,observaciones}],[{key:'observations',dir:1}]);
  const [top,group]=table.tHead.innerHTML.split('</tr><tr>');
  assert.equal(top.includes('data-sort-key="acta"'),estado==='Dado de baja');
  assert.match(top,/Última novedad<\/th><th scope="col" rowspan="2"[^>]*>.*data-sort-key="observations".*<\/th>$/);
  assert.deepEqual([...group.matchAll(/data-sort-key="([^"]+)"/g)].map(m=>m[1]),['noveltyStamp','noveltyTitle']);
  assert.match(body.innerHTML,/class="assetQueryNoveltyTitle">Sin novedades<\/td><td class="assetListField assetNotes">/);
  assert.ok(body.innerHTML.endsWith(observaciones+'</span></td></tr>'));
 }
});

test('Consultas resalta solo la mina de externos y conserva búsqueda, estados y orden por grupo',()=>{
 const {body,document,window}=assetQueryFixture();
 const fixtures=[
  {id:'yt',clase:'YT',mina:'Providencia',estado:'Dado de baja'},
  {id:'local',clase:'Taladro',mina:'Sandra K'},
  {id:'resc',clase:'Autorrescatador',mina:'El Silencio',estado:'Extraviado'}
 ];
 const ids=()=>[...body.innerHTML.matchAll(/data-query-asset-id="([^"]+)"/g)].map(m=>m[1]);
 for(const dir of [1,-1]){
  window.drawFixture(fixtures,[{key:'label',dir}]);
  assert.deepEqual(ids(),dir===1?['local','resc','yt']:['local','yt','resc']);
  assert.doesNotMatch(body.innerHTML,/assetRowExternal|TRANSITORIO|<small>/);
  assert.equal((body.innerHTML.match(/assetExternalMine/g)||[]).length,2);
  for(const mine of ['El Silencio','Providencia']){
   assert.ok(body.innerHTML.includes('Mina propietaria</span><span class="assetListValue assetExternalMine">'+mine+'</span>'));
  }
  assert.match(body.innerHTML,/assetRowRetired" data-query-asset-id="yt"/);
  assert.match(body.innerHTML,/assetRowLost" data-query-asset-id="resc"/);
 }
 for(const term of ['externo','transitorio']){
  document.getElementById('assetQuerySearch').value=term;
  window.drawFixture(fixtures);
  assert.deepEqual(ids(),['yt','resc']);
  assert.doesNotMatch(body.innerHTML,/<small>/);
 }
});

test('Consultas, Activos fijos y Novedades presentan y buscan la misma ubicación sin reescribirla',()=>{
 const {ownership,nodes}=app(),{window,document,body}=assetQueryFixture();
 const raw='Socavón · Nivel 4 · 374';
 const rows=[
  Object.freeze({id:'ext',clase:'Taladro',numeroClase:'777',minaOrigen:'Providencia',ubicacion:raw,nombreResponsable:'Ana Ruiz'}),
  Object.freeze({id:'sk',clase:'Taladro',mina:'Sandra K',ubicacion:'Bodega'})
 ];
 for(const term of ['','Corte 374 Nivel 4','Ana Ruiz','externo','777']){
  nodes['#assetSearch'].value=term;
  ownership.render(rows);
  const novelty={};
  ownership.renderPickerRows(novelty,null,rows,term,'Taladro');
  document.getElementById('assetQuerySearch').value=term;
  window.drawFixture(rows,[{key:'label',dir:1}]);
  const expected=term==='777'?[]:term?['ext']:['sk','ext'];
  for(const html of [nodes['#assetAdminList'].innerHTML,novelty.innerHTML,body.innerHTML]){
   assert.deepEqual([...html.matchAll(/data-(?:query-asset-)?id="([^"]+)"/g)].map(m=>m[1]),expected,term);
   if(!expected.length)continue;
   const text=html.replaceAll(/<\/?mark>/g,'');
   assert.match(text,/Ubicación<\/span><span class="assetListValue">Socavón, Nivel 4, Corte 374<\/span>/);
   assert.equal((text.match(/assetExternalMine/g)||[]).length,1);
   assert.match(text,/assetExternalMine">Providencia<\/span>/);
   assert.doesNotMatch(text,/TRANSITORIO|assetRowExternal/);
   assert.match(text,/Ana Ruiz/);
  }
 }
 assert.equal(rows[0].ubicacion,raw);
});

test('Activo seleccionado en Novedades identifica la marca física y el serial sin el consecutivo de clase',()=>{
 const {ownership,rules}=app();
 const src=read('novelty-form.js');
 const label=vm.runInNewContext(src.slice(src.indexOf('function selectedAssetLabel('),src.indexOf('function installAssetPicker('))+'selectedAssetLabel',{window:{SKAssetOwnership:ownership,SKAssetRules:rules}});
 const yt=Object.freeze({clase:'YT',modelo:'29',numeroClase:'60',marcaActual:'LVIII',numeroMarcaActual:'58',serial:'25105340',mina:'Sandra K'});
 assert.equal(label(yt),'YT · 29 · Marca: LVIII (58) · Serial: 25105340 · Sandra K');
 assert.equal(label({...yt,numeroMarcaActual:'',marcaAnterior:'058',serial:'000719'}),'YT · 29 · Marca: LVIII (058) · Serial: 000719 · Sandra K');
 assert.equal(label({...yt,numeroMarcaActual:''}),'YT · 29 · Marca: LVIII · Serial: 25105340 · Sandra K');
 assert.equal(label({...yt,marcaActual:''}),'YT · 29 · Marca: 58 · Serial: 25105340 · Sandra K');
 assert.equal(label({...yt,marcaActual:'58'}),'YT · 29 · Marca: 58 · Serial: 25105340 · Sandra K');
 assert.equal(label({clase:'YT',numeroClase:'60',serial:'SN-12'}),'YT · Serial: SN-12');
 assert.equal(label({clase:'Columna',numeroClase:'47',numeroMarcaActual:'6CH',marcaActual:'VI',serial:'LEGACY',largo:'6'}),'Columna · 6 ft · Marca: VI (6CH)');
 assert.equal(label({clase:'Taladro',numeroClase:'77',nuevaMarca:'ABC',serial:'00123'}),'Taladro · Marca: ABC · Serial: 00123');
});

test('las flechas agregan y alternan criterios, permiten moverlos y quitarlos sin perder los grupos',()=>{
 const ctx=vm.createContext({window:{}});
 vm.runInContext(read('asset-sort.js'),ctx);
 const columns=[['number','#'],['model','Modelo'],['mark','Marca']];
 const order=ctx.window.SKAssetSort.create(columns);
 const other=ctx.window.SKAssetSort.create(columns);
 const rows=Object.freeze([
  {id:'a',model:'29',mark:'10'},{id:'b',model:'28',mark:'3'},
  {id:'c',model:'29',mark:'2'},{id:'d',model:'28',mark:''},{id:'e',model:'27',mark:'1',external:true}
 ]);
 const ids=()=>order.order(rows,r=>r,r=>r.external).map(r=>r.id).join('');
 const arrowPath=key=>order.heading(key).match(/<svg\b[^>]*stroke="currentColor"[^>]*><path d="([^"]+)"/)[1];
 const neutral=arrowPath('number');
 assert.match(order.heading('number'),/Ordenar por Número de clase/);
 assert.equal(ids(),'abcde');
 order.change('model');order.change('mark');
 assert.equal(ids(),'bdcae');
 const ascending=arrowPath('mark');
 assert.notEqual(ascending,neutral);
 assert.match(order.heading('mark'),/Cambiar a descendente.*<\/svg><sup>2/);
 assert.match(order.bar(),/1\. Modelo ↑.*2\. Marca ↑/);
 assert.equal(other.active().length,0);
 order.change('mark','earlier');
 assert.equal(ids(),'cbade');
 assert.equal(order.change('mark','earlier'),false);
 order.change('mark');
 assert.equal(ids(),'abcde');
 assert.notEqual(arrowPath('mark'),neutral);
 assert.notEqual(arrowPath('mark'),ascending);
 assert.match(order.heading('mark'),/Cambiar a ascendente.*<\/svg><sup>1/);
 assert.equal(order.active().length,2);
 order.change('mark','later');
 assert.equal(ids(),'bdace');
 order.columns(columns.slice(0,2));
 assert.equal(ids(),'bdace');
 assert.doesNotMatch(order.bar(),/Marca/);
 order.columns(columns);
 assert.match(order.bar(),/2\. Marca ↓/);
 order.change('model','remove');
 order.change('mark','remove');
 assert.equal(order.priorities(),'');
 assert.equal(ids(),'abcde');
 assert.deepEqual(rows.map(r=>r.id),['a','b','c','d','e']);
});
