const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('el buscador de consumos muestra la baja de la YT28 19 y permite elegir una YT habilitada',()=>{
 const app=fs.readFileSync('produccion/app.js','utf8');
 const input={value:'',blur(){}};
 const results={hidden:false,classList:{toggle(){}},replaceChildren(...rows){this.rows=rows},querySelector(){return null}};
 const fields={tipoEquipo:{value:'YT'},assetId:{value:''}};
 const retired={id:'retired',clase:'YT',modelo:'28',numeroClase:'19',estado:'Dado/a de baja',ubicacion:'Desechado/a'};
 const working={id:'working',clase:'YT',modelo:'29',numeroClase:'2',numeroMarcaActual:'50',serial:'00001234',marcaActual:'II',mina:'SK 3.7',estado:'Averiado/a'};
 const external={id:'external',clase:'YT',modelo:'29',numeroClase:'1',mina:'Providencia',serial:'No registra',marcaActual:'...'};
 const state={assets:[external,retired,working,{...retired,id:'deleted',deleted:true}]};
 const c=vm.createContext({window:{},session:{user:{role:'admin'}},state,fields,machineSearch:input,machineOptions:results,selectedMachineLabel:'',
  byId:()=>({}),norm:value=>String(value??'').toLowerCase(),
  document:{createElement:tag=>({tag,setAttribute(){}})}});
 for(const file of ['asset-record-rules.js','asset-field-compat.js','asset-search.js'])vm.runInContext(fs.readFileSync(file,'utf8'),c);
 for(const [start,end] of [['const labelAsset=','const personLabel='],['function closeMachine()','function closeParts()'],['function availableForConsumption(','machineSearch.oninput=']]){
  vm.runInContext(app.slice(app.indexOf(start),app.indexOf(end)),c);
 }
 function search(value){
  input.value=value;results.hidden=false;c.filterMachines();return results.rows.filter(row=>row.tag==='button');
 }
 const cells=row=>Array.from(row.innerHTML.matchAll(/<span>(.*?)<\/span>/g),m=>m[1].replaceAll(/<\/?mark>/g,''));
 const rows=search('');
 assert.match(results.rows[0].innerHTML, /title="Número de clase"[^>]*>#<\/span>/);
 assert.deepEqual(rows.map(cells),[
  ['YT29','2','00001234','II',''],['YT28','19','','','Dado/a de baja'],['YT29','1','','','']
 ]);
 for(const value of ['19','baja','desechado','YT28']){
  const hits=search(value);
  assert.equal(hits.length,1);
  assert.deepEqual(cells(hits[0]),['YT28','19','','','Dado/a de baja']);
  assert.match(hits[0].className,/retiredAsset/);
  hits[0].onclick();
  assert.equal(c.selectedMachine(),undefined);
  assert.equal(results.hidden,false);
 }
 search('50')[0].onclick();
 assert.equal(input.value,'YT29 · 00001234 · II · # 2');
 assert.equal(c.selectedMachine().id,'working');
 working.estado='Dado/a de baja';
 assert.equal(c.selectedMachine(),undefined);
 c.session.user.principal=true;
 search('19')[0].onclick();
 assert.equal(c.selectedMachine().id,'retired');
});
