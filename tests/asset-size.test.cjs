const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const window={addEventListener(){}};
const ctx=vm.createContext({window,location:{pathname:'/plaza/'}});
for(const path of ['asset-record-rules.js','asset-list-order.js','asset-marking.js']){
 vm.runInContext(fs.readFileSync(path,'utf8'),ctx);
}
const source=fs.readFileSync('plaza/asset-not-found.js','utf8').replace(
 "window.addEventListener('DOMContentLoaded'",
 "window.testPlaza={visibleFields,readAssetFields,newAssetIssue};window.addEventListener('DOMContentLoaded'"
);
vm.runInContext(source,ctx);
const {sizeUnitFor,assetSize}=window.SKAssetRules;
const {sizeReminder}=window.SKAssetOwnership;

test('la medida de una pulidora exige una confirmación individual en pulgadas',()=>{
 const pending={clase:'Pulidora de 7″',modelo:'4″',largo:'7',criteriaId:'pulidora-4'};
 assert.match(sizeReminder(pending),/Revisar tamaño/);
 for(const measurement of [{tamano:4},{tamano:0,unidadTamano:'in'},{tamano:7,unidadTamano:'ft'}]){
  assert.match(sizeReminder({...pending,...measurement}),/Revisar tamaño/);
 }
 for(const measured of [{tamano:4.5,unidadTamano:'in'},{tamano:'4,5 pulgadas'},{sizeInches:4.5}]){
  const asset={...pending,...measured};
  assert.equal(assetSize(asset)?.value,4.5);
  assert.equal(assetSize(asset)?.unit,'in');assert.equal(sizeReminder(asset),'');
 }
 assert.equal(sizeReminder({clase:'Columna',largo:'7'}),'');
});

test('la toma de datos de Plaza usa la unidad del criterio y valida antes de guardar',()=>{
 const {visibleFields,readAssetFields,newAssetIssue}=window.testPlaza;
 const criterion={name:'Equipo de prueba',isFixedAsset:true,usesSize:true,unidadTamano:'ft'};
 const fields=visibleFields(criterion,true),values={serial:'S-041',numeroYT:'3',tamano:'5.5'};
 const capture=()=>readAssetFields(fields,key=>({value:values[key]??'',dataset:{sizeUnit:'ft'}}),criterion);
 assert.equal(sizeUnitFor(criterion.name,criterion),'ft');
 assert.equal(fields.tamano,true);
 const asset=capture();assert.equal(asset.tamano,5.5);assert.equal(asset.unidadTamano,'ft');
 assert.equal(newAssetIssue(criterion,asset),undefined);
 for(const invalid of ['','0','-2','Infinity','4x']){
  values.tamano=invalid;
  assert.equal(newAssetIssue(criterion,capture())?.name,'tamano',invalid);
 }
 assert.equal(newAssetIssue(criterion,{...asset,unidadTamano:'in'})?.name,'tamano');
 assert.equal(visibleFields({name:'Columna',isFixedAsset:true,usesLength:true},true).largo,true);
 assert.equal(visibleFields({name:'Columna',isFixedAsset:true,usesLength:true},true).tamano,false);
});

test('Plaza conserva la opción de medir una pulidora sin exigirla cuando el criterio se desactiva',()=>{
 const {visibleFields,newAssetIssue}=window.testPlaza;
 const criterion={name:'Pulidora',isFixedAsset:true,usesSize:false};
 const asset={clase:'Pulidora',serial:'S-012',numeroYT:'12'};
 assert.equal(visibleFields(criterion,true).tamano,true);
 assert.equal(newAssetIssue(criterion,asset),undefined);
 assert.equal(newAssetIssue(criterion,{...asset,tamano:0,unidadTamano:'in'})?.name,'tamano');
 assert.equal(newAssetIssue(criterion,{...asset,tamano:7,unidadTamano:'in'}),undefined);
 assert.match(sizeReminder(asset),/Revisar tamaño/);
});


test('Plaza puede abrir datos antiguos y pide actualizar antes de guardar un activo que requiere tamaño con reglas anteriores',()=>{
 const previous=window.SKAssetRules;
 try{
  const rules={...previous};
  for(const field of ['sizeUnitFor','sizeRequiredFor','assetSize','positiveSize','formatSize'])delete rules[field];
  window.SKAssetRules=rules;
  const criterion={name:'Pulidora',isFixedAsset:true};
  assert.equal(window.testPlaza.visibleFields(undefined).tamano,false);
  assert.match(window.testPlaza.newAssetIssue(criterion,{clase:'Pulidora'}).message,/Actualiza Plaza Blending/);
  const common={name:'Taladro',isFixedAsset:true};
  assert.equal(window.testPlaza.newAssetIssue(common,{clase:'Taladro',numeroYT:'1'}),undefined);
 }finally{window.SKAssetRules=previous}
});
