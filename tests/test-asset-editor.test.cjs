const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const source=readFileSync(require.resolve('../asset-admin-ui.js'),'utf8');
function editor({owner=true,online=true,supported=true,confirmed=true,reply,asset}={}){
 const row=asset===undefined?{id:'asset-1',clase:'Taladro',nuevaMarca:'ABC',isTestAsset:true,syncState:'synced'}:asset;
 const controls=[],classList={toggle(){}},nodes={},calls=[],alerts=[];
 controls.id={value:row?.id||''};
 controls.serial={closest:()=>({classList})};
 const form={elements:controls,dataset:{},querySelector:()=>null,reset:()=>{controls.id.value=''}};
 nodes.assetForm=form;
 for(const id of ['assetTestChoice','assetIsTest','assetTestIndicator','assetDeleteBtn'])nodes[id]={classList};
 const window={
  SKAdminAuth:{canManageAssets:()=>true,isOwner:()=>owner,request:async(action,body)=>{
   calls.push(['request',action,{...body}]);return reply||{ok:true,assetId:row.id,markReleased:row.nuevaMarca};
  }},
  skSyncApi:{testAssetLifecycleAvailable:()=>supported,sync:async(options)=>{calls.push(['sync',{...options}]);return true}},
  SKAssetRules:{custody:()=>({}),isColumn:()=>false,requiresSerial:()=>false,searchSerial:value=>value},
  addEventListener(){}
 };
 const context={window,document:{querySelector:selector=>nodes[selector.slice(1)]},navigator:{onLine:online},
  all:async()=>[],alert:message=>alerts.push(message),confirm:()=>{calls.push(['confirm']);return confirmed},
  console:{error(){}},row};
 const inspected=source.replace('function openFromPlaza(){',
  "window.inspect=()=>{displayedAsset=row;displayedAssetRevision='revision-original';setAssetMode(!!row)};window.closeSelected=deleteAsset;function openFromPlaza(){");
 vm.runInNewContext(inspected,context);
 window.inspect();
 return {nodes,form,calls,alerts,close:window.closeSelected};
}
test('el tipo de prueba se ofrece únicamente al maestro con capacidad del servicio',()=>{
 for(const [opts,visible] of [[{},true],[{owner:false},false],[{supported:false},false]]){
  const {nodes}=editor({...opts,asset:null});
  assert.equal(nodes.assetTestChoice.hidden,!visible);
  assert.equal(nodes.assetIsTest.disabled,!visible);
 }
});
test('una prueba sincronizada se cierra con una confirmación y revisión aunque ya no exista en la caché',async()=>{
 const ui=editor();assert.equal(ui.nodes.assetTestIndicator.hidden,false);
 assert.equal(ui.nodes.assetDeleteBtn.textContent,'Eliminar prueba y liberar marca');
 await ui.close();
 assert.deepEqual(ui.calls,[['confirm'],['request','adminCloseTestAssetV1',{assetId:'asset-1',expectedMark:'ABC',expectedUpdatedAt:'revision-original'}],['sync',{silent:true,forceFull:true}]]);
 assert.equal(ui.form.elements.id.value,'');
});
test('el cierre requiere maestro, conexión, capacidad y confirmación',async()=>{
 for(const opt of [{owner:false},{online:false},{supported:false},{confirmed:false}]){
  const ui=editor(opt);await ui.close();assert(!ui.calls.some(([action])=>action==='request'));
  assert.equal(ui.form.elements.id.value,'asset-1');
 }
});
test('un acuse de otro activo o marca conserva la ficha para reintentar',async()=>{
 for(const reply of [{ok:true,assetId:'asset-2',markReleased:'ABC'},{ok:true,assetId:'asset-1',markReleased:'ABD'}]){
  const ui=editor({reply});await ui.close();
  assert(!ui.calls.some(([action])=>action==='sync'));
  assert.equal(ui.form.elements.id.value,'asset-1');
 }
});
