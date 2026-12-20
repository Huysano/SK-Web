const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

function editor(asset,criteria=[]){
 const label={classList:{toggle(){}}},caption={};
 const input={value:'',dataset:{},closest:()=>label,focus(){}};
 const form={elements:{id:{value:asset?.id||''},clase:{value:asset?.clase||''},tamano:input},querySelector:()=>caption};
 const window={addEventListener(){}};
 const document={querySelector:()=>form,querySelectorAll:()=>criteria.map(item=>({value:item.name}))};
 const ctx=vm.createContext({window,document,asset,criteria});
 const read=file=>readFileSync(require.resolve('../'+file),'utf8');
 vm.runInContext(read('asset-record-rules.js'),ctx);
 vm.runInContext(read('asset-admin-ui.js').replace('function openFromPlaza(){',`
  displayedAsset=asset;
  for(const row of criteria)criteriaByClass.set(norm(row.name),row);
  window.fields={updateSizeField,readAssetSize,classCriterion,validClass};
  function openFromPlaza(){`),ctx);
 const fields=window.fields;
 const current=()=>fields.classCriterion(form.elements.clase.value);
 return {form,input,caption,validClass:()=>fields.validClass(form.elements.clase.value),
  show:(restore=false)=>fields.updateSizeField(form,current(),restore),
  read:()=>{
   const record={clase:form.elements.clase.value,tamano:input.value};
   fields.readAssetSize(form,record,current(),asset);
   return record;
  }};
}

test('las pulidoras importadas sin vínculo conservan su clase y requieren una medida explícita',()=>{
 const original={id:'pul-1',clase:'Pulidora antigua 4″',modelo:'7″',largo:'6'};
 const e=editor(original);
 e.show(true);
 assert.equal(e.validClass(),true);
 assert.equal(e.input.required,true);
 assert.equal(e.input.value,'');
 assert.match(e.caption.textContent,/PULGADAS/);
 assert.throws(e.read,/mayor que cero/);
 e.input.value='4.5';
 assert.deepEqual(e.read(),{clase:original.clase,tamano:4.5,unidadTamano:'in'});
 assert.equal(original.tamano,undefined);
 e.form.elements.id.value='';
 assert.equal(e.validClass(),false,'el alta sigue limitada al catálogo activo');
});

test('el criterio vinculado cubre cambios de nombre y se evita reinterpretar una cifra en otra unidad',()=>{
 const criterion={id:'c-1',name:'Clase revisada',usesSize:true,unidadTamano:'ft'};
 const original={id:'a-1',clase:'Clase anterior',criteriaId:'c-1',tamano:6,unidadTamano:'ft',largo:'2'};
 const e=editor(original,[criterion]);
 e.show(true);
 assert.equal(e.validClass(),true);
 assert.equal(e.input.value,'6');
 e.input.value='7.5';
 e.show();
 assert.equal(e.input.value,'7.5');
 criterion.unidadTamano='in';
 assert.throws(e.read,/unidad cambió/);
 e.show();
 assert.equal(e.input.value,'');
 assert.equal(original.tamano,6);
 assert.equal(original.largo,'2');
 assert.match(e.caption.textContent,/PULGADAS/);
});

test('la medida histórica se lee y puede corregirse o dejarse pendiente cuando es opcional',()=>{
 const item={id:'c-2',name:'Pulidora',usesSize:false};
 const original={id:'a-2',clase:'Pulidora',sizeInches:'4 1/2'};
 const e=editor(original,[item]);
 e.show(true);
 assert.equal(e.input.required,false);
 assert.equal(e.input.value,'4.5');
 e.input.value='0';
 assert.throws(e.read,/mayor que cero/);
 e.input.value='';
 assert.deepEqual(e.read(),{clase:'Pulidora',unidadTamano:'',sizeInches:''});
});

test('largo histórico sin Tamaño habilitado permanece independiente de la nueva medida',()=>{
 const item={id:'c-3',name:'Columna',usesLength:true};
 const original={id:'a-3',clase:'Columna',largo:'6'};
 const e=editor(original,[item]);
 e.show(true);
 assert.equal(e.input.disabled,true);
 assert.deepEqual(e.read(),{clase:'Columna'});
 assert.equal(original.largo,'6');
});
