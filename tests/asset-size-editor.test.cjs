const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

function editor(asset,criteria=[],{oldRules=false}={}){
 const label={classList:{toggle(){}}},caption={};
 const input={value:'',dataset:{},closest:()=>label,focus(){}};
 const form={elements:{id:{value:asset?.id||''},clase:{value:asset?.clase||''},tamano:input},querySelector:()=>caption};
 const window={addEventListener(){}};
 const document={querySelector:()=>form,querySelectorAll:()=>criteria.map(item=>({value:item.name}))};
 const ctx=vm.createContext({window,document,asset,criteria});
 const read=file=>readFileSync(require.resolve('../'+file),'utf8');
 vm.runInContext(read('asset-record-rules.js'),ctx);
 if(oldRules)for(const key of ['assetSize','formatSize','sizeUnitFor','sizeRequiredFor','isGrinder','positiveSize']){
  delete window.SKAssetRules[key];
 }
 vm.runInContext(read('asset-list-order.js'),ctx);
 vm.runInContext(read('asset-admin-ui.js').replace('function openFromPlaza(){',`
  displayedAsset=asset;
  for(const row of criteria)criteriaByClass.set(norm(row.name),row);
  window.fields={updateSizeField,readAssetSize,classCriterion,validClass};
  function openFromPlaza(){`),ctx);
 const fields=window.fields;
 const current=()=>fields.classCriterion(form.elements.clase.value);
 return {form,input,caption,sizeReminder:window.SKAssetOwnership.sizeReminder,validClass:()=>fields.validClass(form.elements.clase.value),
  show:(restore=false)=>fields.updateSizeField(form,current(),restore),
  read:(prior=asset)=>{
   const record={clase:form.elements.clase.value,tamano:input.value};
   fields.readAssetSize(form,record,current(),prior);
   return record;
  }};
}

test('las pulidoras importadas sin vínculo se pueden editar mientras se confirma su diámetro',()=>{
 const original={id:'pul-1',clase:'Pulidora antigua 4″',modelo:'7″',largo:'6'};
 const e=editor(original);
 e.show(true);
 assert.equal(e.validClass(),true);
 assert.equal(e.input.required,false);
 assert.equal(e.input.value,'');
 assert.match(e.caption.textContent,/PULGADAS/);
 assert.deepEqual(e.read(),{clase:original.clase});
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


test('guardar otro campo conserva íntegra una medida ausente, histórica, desconocida o de otra unidad',()=>{
 const criterion={name:'Herramienta',usesSize:true,unidadTamano:'in'};
 for(const legacy of [{},{sizeInches:'4 1/2'},{tamano:'6',unidadTamano:'ft'},{tamano:'Por revisar',unidadTamano:'mm'}]){
  const asset={id:'antiguo',clase:criterion.name,observaciones:'Original',datoLegado:'conservar',...legacy};
  const e=editor(asset,[criterion]);e.show(true);
  assert.deepEqual({...asset,...e.read(),observaciones:'Actualizada'},{...asset,observaciones:'Actualizada'});
  e.input.validity={badInput:true};e.input.value='';
  assert.throws(e.read,/mayor que cero/);
 }
});

test('una clase archivada sin vínculo permite modificar la ficha pero no crear activos en la clase',()=>{
 const asset={id:'a-1',clase:'Bomba antigua',largo:'7'};
 const e=editor(asset);e.show(true);
 assert.equal(e.validClass(),true);
 assert.deepEqual(e.read(),{clase:asset.clase});
 e.form.elements.id.value='';
 assert.equal(e.validClass(),false);
});

test('un alta de pulidora exige tamaño y no admite cero, un número negativo ni una entrada incompleta',()=>{
 const criterion={name:'Pulidora',usesSize:true,unidadTamano:'in'};
 const e=editor(null,[criterion]);e.form.elements.clase.value=criterion.name;e.show(true);
 assert.equal(e.input.required,true);
 for(const invalid of ['','0','-4','indeterminado']){
  e.input.value=invalid;assert.throws(e.read,/mayor que cero/);
 }
 e.input.value='7';assert.deepEqual(e.read(),{clase:'Pulidora',tamano:7,unidadTamano:'in'});
});

test('una edición ajena al tamaño conserva la medida que llegó de sincronización con la ficha abierta',()=>{
 const original={id:'p',clase:'Pulidora',tamano:4,unidadTamano:'in'};
 const e=editor(original);e.show(true);
 const synced={...original,tamano:7};
 assert.deepEqual({...synced,...e.read(synced)},synced);
});

test('reglas antiguas en caché permiten listar y editar fichas sin perder la medida almacenada',()=>{
 const prior={id:'p',clase:'Pulidora',sizeInches:'4 1/2'};
 const e=editor(prior,[],{oldRules:true});e.show(true);
 assert.equal(e.input.disabled,true);
 assert.equal(e.sizeReminder(prior),'');
 assert.deepEqual({...prior,...e.read()},prior);
});
test('la caché antigua bloquea altas que necesitan tamaño e indica cómo actualizar',()=>{
 for(const criterion of [{name:'Pulidora 7″'},{name:'Otra',usesSize:true,unidadTamano:'ft'}]){
  const e=editor(null,[criterion],{oldRules:true});
  e.form.elements.clase.value=criterion.name;e.show(true);
  assert.throws(e.read,/Actualizar app/);
 }
 const regular={name:'Equipo',usesSize:false};
 const e=editor(null,[regular],{oldRules:true});e.form.elements.clase.value=regular.name;
 e.show(true);assert.deepEqual(e.read(),{clase:regular.name});
});
