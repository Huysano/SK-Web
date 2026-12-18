const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('el buscador de consumos muestra la baja de la YT28 19 y permite elegir una YT habilitada',()=>{
 const app=fs.readFileSync('produccion/app.js','utf8');
 const input={value:'',blur(){}},count={};
 const results={hidden:false,classList:{toggle(){}},style:{setProperty(name,value){this[name]=value}},replaceChildren(...rows){this.rows=rows},
  querySelector(){return null},querySelectorAll(){return []},insertAdjacentHTML(position,html){assert.equal(position,'beforebegin');this.bar=html}};
 const fields={tipoEquipo:{value:'YT'},assetId:{value:''}};
 const retired={id:'retired',clase:'YT',modelo:'28',numeroClase:'19',estado:'Dado/a de baja',ubicacion:'Desechado/a'};
 const working={id:'working',clase:'YT',modelo:'29',numeroClase:'2',numeroMarcaActual:'50',serial:'00001234',marcaActual:'II',mina:'SK 3.7',estado:'Averiado/a'};
 const external={id:'external',clase:'YT',modelo:'29',numeroClase:'1',mina:'Providencia',areaInicial:'Selectivos',minaActual:'Sandra K',areaActual:'Obras Civiles',serial:'No registra',marcaActual:'...',ubicacion:'Socavón',nivel:4,corteLugar:'374'};
 external.observaciones='Revisar aceite';external.observacionesNovedad='Fuga hidráulica';
 const state={assets:[external,retired,working,{...retired,id:'deleted',deleted:true}]};
 const c=vm.createContext({window:{},session:{user:{role:'admin'}},state,fields,machineSearch:input,machineOptions:results,machinePicker:results,selectedMachineLabel:'',
  byId:id=>id==='machineSearchEmpty'?count:{},norm:value=>String(value??'').toLowerCase(),
  document:{createElement:tag=>({tag,setAttribute(){}})}});
 for(const file of ['asset-record-rules.js','asset-field-compat.js','asset-search.js','asset-sort.js'])vm.runInContext(fs.readFileSync(file,'utf8'),c);
 for(const [start,end] of [['const labelAsset=','const personLabel='],['function closeMachine()','function closeParts()'],['function availableForConsumption(','machineSearch.oninput=']]){
  vm.runInContext(app.slice(app.indexOf(start),app.indexOf(end)),c);
 }
 function search(value){
  input.value=value;results.hidden=false;c.filterMachines();return results.rows.filter(row=>row.tag==='button');
 }
 const cells=row=>Array.from(row.innerHTML.matchAll(/<span>(.*?)<\/span>/g),m=>m[1].replaceAll(/<\/?mark>|<span class="assetExternalMine">/g,''));
 const rows=search('');
 assert.match(results.rows[0].innerHTML,/data-sort-key="number"[^>]*Número de clase[^>]*># <span aria-hidden="true"><svg\b/);
 assert.match(results.rows[0].innerHTML,/data-sort-key="clase"[^>]*>Clase /);
 assert.match(results.rows[0].innerHTML,/>Mina propietaria .*?>Asignada a .*?>Ubicación /);
 assert.match(results.rows[0].innerHTML,/data-sort-key="observations"[^>]*>Observaciones /);
 assert.equal(results.style['--machine-columns'],11);
 assert.equal(count.textContent,'3 activos');assert.equal(count.hidden,false);
 assert.deepEqual(rows.map(cells),[
  ['2','YT','29','II','50','00001234','SK 3.7','','','Averiado/a',''],
  ['19','YT','28','','','','','','Desechado/a','Dado/a de baja',''],
  ['1','YT','29','','','','Providencia','Selectivos','Sandra K · Sostenimiento · Socavón, Nivel 4, Corte 374','','Revisar aceite (ficha) · Fuga hidráulica (novedad)']
 ]);
 assert.doesNotMatch(rows[0].innerHTML,/assetExternalMine/);
 assert.match(rows[2].innerHTML,/<span class="assetExternalMine">Providencia<\/span>/);
 assert.equal(search('19').length,0);
 assert.equal(count.textContent,'0 activos');
 assert.equal(search('aceite hidraulica 374').length,1);
 assert.equal(count.textContent,'1 activo');
 assert.equal(search('externa nivel 4 corte 374').length,1);
 assert.equal(search('providencia selectivos sandra sostenimiento').length,1);
 const order=vm.runInContext('machineOrder',c);
 retired.observaciones='Revisar';order.change('observations');
 assert.deepEqual(search('').map(row=>cells(row)[0]),['19','2','1']);
 delete retired.observaciones;order.change('observations','remove');
 order.change('model');order.change('number');
 assert.deepEqual(search('').map(row=>cells(row)[0]),['19','2','1']);
 assert.match(results.bar,/1\. Modelo ↑/);
 assert.match(results.bar,/2\. Número de clase ↑/);
 assert.deepEqual(search('YT29').map(row=>cells(row)[0]),['2','1']);
 order.change('number','earlier');
 assert.deepEqual(search('').map(row=>cells(row)[0]),['2','19','1']);
 order.change('number');
 assert.deepEqual(search('').map(row=>cells(row)[0]),['19','2','1']);
 order.change('number','remove');order.change('model','remove');
 assert.equal(fields.assetId.value,'');
 for(const value of ['baja','desechado','YT28']){
  const hits=search(value);
  assert.equal(hits.length,1);
  assert.deepEqual(cells(hits[0]),cells(rows[1]));
  assert.match(hits[0].className,/retiredAsset/);
  hits[0].onclick();
  assert.equal(c.selectedMachine(),undefined);
  assert.equal(results.hidden,false);
 }
 search('50')[0].onclick();
 assert.equal(count.hidden,true);
 assert.equal(input.value,'YT · 29 · Marca: II (50) · Serial: 00001234 · SK 3.7');
 assert.equal(c.selectedMachine().id,'working');
 working.estado='Dado/a de baja';
 assert.equal(c.selectedMachine(),undefined);
 c.session.user.principal=true;
 search('YT28')[0].onclick();
 assert.equal(c.selectedMachine().id,'retired');
 fields.tipoEquipo.value='Columna';
 state.assets.push({id:'col',clase:'Columna',modelo:'29',numeroClase:'764',numeroMarcaActual:'78',marcaActual:'XX',serial:'LEGACY',mina:'Sandra K',ubicacion:'Socavón, Nivel 9, Plomo'});
 assert.equal(search('764').length,0);
 assert.equal(search('LEGACY').length,0);
 const [column]=search('78 plomo');
 assert.deepEqual(cells(column),['764','Columna','29','XX','78','Sandra K','','Socavón, Nivel 9, Plomo','']);
 state.assets.at(-1).nombreResponsable='Laura Ortiz';
 state.assets.at(-1).areaAsignada='Mecánica';
 assert.equal(search('ortiz mecanica').length,0);
 assert.deepEqual(cells(search('ortiz')[0]).slice(-4),['','Socavón, Nivel 9, Plomo','Laura Ortiz','']);
 column.onclick();
 assert.equal(c.selectedMachine().id,'col');
 assert.equal(input.value,'Columna · 29 · Marca: XX (78) · Sandra K');
 const legacy=state.assets.at(-1);
 Object.assign(legacy,{mina:'Providencia',marcaActual:'',numeroMarcaActual:'',marcaAnterior:'006',serial:'C-900'});
 search('C-900')[0].onclick();
 assert.equal(input.value,'Columna · 29 · Marca: 006 · Serial: C-900 · Providencia');
 delete legacy.marcaAnterior;
 search('C-900')[0].onclick();
 assert.equal(input.value,'Columna · 29 · Serial: C-900 · Providencia');
});
