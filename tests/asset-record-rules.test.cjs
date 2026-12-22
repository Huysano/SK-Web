const {entry}=require('./session-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../asset-record-rules.js'),'utf8'),{window});
const {duplicateSerial}=window.SKAssetRules;
test('el serial se compara entre clases sin distinguir mayúsculas ni espacios exteriores',()=>{
 const existing={id:'1',clase:'Pulidora',serial:'ABC-123'};
 assert.equal(duplicateSerial([existing],{id:'2',clase:'Taladro',serial:' abc-123 '}),existing);
 assert.equal(duplicateSerial([existing],{...existing,serial:' abc-123 '}),null);
 assert.equal(duplicateSerial([existing],{id:'2',serial:'ABC123'}),null);
});
test('detecta filas importadas que todavía no tienen identificador',()=>{
 const first={clase:'Pulidora',serial:'SN-1'};
 assert.equal(duplicateSerial([first],{clase:'Columna',serial:' sn-1 '}),first);
});
test('bajas conservan su serial; eliminados, vacíos y No aplica no bloquean otro registro',()=>{
 const row={id:'1',serial:'SN-1',estado:'Dado de baja'};
 assert.equal(duplicateSerial([row],{id:'2',serial:'SN-1'}),row);
 assert.equal(duplicateSerial([{...row,deleted:true}],{id:'2',serial:'SN-1'}),null);
 for(const serial of ['',undefined,'No aplica',' no aplica '])assert.equal(duplicateSerial([{id:'1',serial}],{id:'2',serial}),null);
});
function deletionUI({owner=true,confirmed=true,fail=false,auth=null}={}){
 const fields={id:{value:'asset-1'},cancel:{type:'reset',disabled:false,dataset:{}}},form={elements:fields,dataset:{autoMarkPolicy:'letters-v1'},reset(){fields.id.value=''}},remove={},save={};
 let rows=[{id:'asset-1',clase:'Pulidora',serial:'SN-1',updatedAt:'2026-10-01T00:00:00Z'}],prompts=0,writes=0,scheduled=0,refreshed=0;const alerts=[];
 const accept={disabled:false},name={};
 const dialog={returnValue:'',querySelector:selector=>selector==='#assetDeleteName'?name:accept,
  showModal(){prompts++;assert.equal(accept.disabled,true)},
  addEventListener(type,close){assert.equal(type,'close');queueMicrotask(()=>{dialog.returnValue=confirmed?'delete':'cancel';close()})}};
 const document={querySelector:selector=>({'#assetDeleteDialog':dialog,'#assetForm':form,'#assetDeleteBtn':remove,'#assetSaveBtn':save}[selector])||null};
 // Read-only mode iterates the actual form controls.
 fields[Symbol.iterator]=function*(){yield fields.id;yield fields.cancel};fields.id.dataset={};
 const ctx={document,console,window:{addEventListener(){},SKAssetRules:window.SKAssetRules,SKAdminAuth:auth||{canManageAssets:()=>owner,user:()=>({username:'admin',name:'Administrador'})},skSyncApi:{schedule(){scheduled++}}},all:async()=>rows,put:async(_,row)=>{writes++;if(fail)throw new Error('Storage failed');rows=[row]},refresh:async()=>{refreshed++},setTimeout:(fn,ms)=>{assert.equal(ms,3000);if(confirmed)queueMicrotask(fn);return 1},clearTimeout(){},alert:message=>alerts.push(message)};
 let source=fs.readFileSync(path.join(__dirname,'../asset-admin-ui.js'),'utf8');
 source=source.replace('window.addEventListener(\'load\',',"window.__test={deleteAsset,setAssetMode,display:asset=>{displayedAsset=asset;setAssetMode(true)}};window.addEventListener('load',");
 source=source.replace('saved=true;showLatestSummary(null);form.reset();form.elements.id.value=\'\';delete form.dataset.autoMarkPolicy;updateAssetFields();',"saved=true;showLatestSummary(null);form.reset();form.elements.id.value='';delete form.dataset.autoMarkPolicy;");
 vm.runInNewContext(source,ctx);
 return{run:ctx.window.__test.deleteAsset,mode:ctx.window.__test.setAssetMode,display:ctx.window.__test.display,remove,save,form,rows:()=>rows,stats:()=>({prompts,writes,scheduled,refreshed,alerts})};
}
test('eliminar requiere permiso de activos y confirmación; cancelar no cambia datos',async()=>{
 for(const options of [{owner:false},{confirmed:false}]){const ui=deletionUI(options);await ui.run();assert.equal(ui.stats().writes,0);assert.equal(ui.rows()[0].deleted,undefined);}
 const assistant=deletionUI({owner:false});assistant.mode(true);assert.equal(assistant.remove.hidden,true);
 const owner=deletionUI();owner.mode(false);assert.equal(owner.remove.hidden,true);owner.mode(true);assert.equal(owner.remove.hidden,false);
});
test('eliminar guarda la señal sincronizable y el autor, limpia la ficha y agenda envío',async()=>{
 const ui=deletionUI();await ui.run();const row=ui.rows()[0];assert.equal(row.deleted,true);assert.equal(row.syncState,'pending');assert.equal(row.deletedBy,'admin');assert.equal(row.serial,'SN-1');assert.equal(ui.form.elements.id.value,'');assert.equal(ui.stats().scheduled,1);assert.equal(ui.stats().refreshed,1);assert.equal(ui.remove.hidden,true);
});
test('si falla la escritura, no anuncia éxito ni limpia la ficha',async()=>{
 const ui=deletionUI({fail:true});await ui.run();assert.equal(ui.rows()[0].deleted,undefined);assert.equal(ui.form.elements.id.value,'asset-1');assert.equal(ui.stats().scheduled,0);assert.match(ui.stats().alerts[0],/No se pudo eliminar/);
});

test('criterio sin serial permite identidad interna sin exigir serial ni marca anterior',()=>{
 for(const usesSerial of [false,'false','No',0])assert.equal(window.SKAssetRules.hasIdentity({clase:'Pulidora',serial:'',marcaPrevia:''},{usesSerial}),true);
 assert.equal(window.SKAssetRules.hasIdentity({},{CI_USA_SERIAL:false}),true);
 for(const criterion of [{usesSerial:true},{usesSerial:'Sí'},undefined])assert.equal(window.SKAssetRules.hasIdentity({},criterion),false);
 assert.equal(window.SKAssetRules.hasIdentity({serial:'SN-1'},{usesSerial:true}),true);
});

function adminPermissions(role,{validated=true,token=true,principal=false,username='test'}={}){
 const authWindow={SKAssetHistory:require('../asset-history.js'),SKEntry:entry,addEventListener(){}},storage={getItem:()=>null,removeItem(){}};
 const source=fs.readFileSync(path.join(__dirname,'../admin-auth.js'),'utf8').replace('window.SKAdminAuth={',"window.setTestSession=(role,checked,hasToken,principal,username)=>{user={role,username,principal,name:'Prueba'};validated=checked;token=hasToken?'test':''};window.SKAdminAuth={");
 vm.runInNewContext(source,{window:authWindow,document:{querySelector:()=>null,addEventListener(){}},sessionStorage:storage,localStorage:storage});
 authWindow.setTestSession(role,validated,token,principal,username);return authWindow.SKAdminAuth;
}
test('principal, administrador y auxiliar comparten edición de activos con sesión válida',async()=>{
 for(const role of ['owner','admin','assistant']){
  const auth=adminPermissions(role),ui=deletionUI({auth});assert.equal(auth.canManageAssets(),true);assert.equal(auth.isOwner(),role==='owner');
  ui.mode(true);assert.equal(ui.remove.hidden,false);assert.notEqual(ui.form.elements.id.disabled,true);
  await ui.run();assert.equal(ui.stats().writes,1);assert.equal(ui.rows()[0].deletedBy,'test');
 }
});
test('la ficha dada de baja permite salir, bloquea cambios y recupera los controles al abrir un activo vigente',()=>{
 for(const role of ['assistant','admin','owner']){
  const auth=adminPermissions(role),ui=deletionUI({auth}),retired={id:'asset-1',estado:'Dado/a de baja'};
  ui.display(retired);
  assert.equal(ui.save.disabled,role!=='owner');
  assert.equal(ui.remove.hidden,role!=='owner');
  assert.equal(ui.form.elements.cancel.disabled,false);
  if(role==='owner')assert.doesNotThrow(()=>auth.requireAssetOperation(retired));
  else assert.throws(()=>auth.requireAssetOperation(retired),/administrador maestro/);
  ui.display({id:'asset-2',estado:'Operativo/a'});
  assert.equal(ui.save.disabled,false);assert.equal(ui.remove.hidden,false);
  assert.notEqual(ui.form.elements.id.disabled,true);
 }
});
test('Administrador abre los módulos administrativos sin convertirse en la cuenta principal',()=>{
 const admin=adminPermissions('admin');assert.equal(admin.isAdmin(),true);assert.equal(admin.isOwner(),false);
 for(const view of ['importData','incomes','plazaAccess'])assert.equal(admin.canView(view),true,view);
 assert.equal(adminPermissions('assistant').isAdmin(),false);assert.equal(adminPermissions('owner').isAdmin(),true);
 for(const options of [{validated:false},{token:false}])assert.equal(adminPermissions('admin',options).isAdmin(),false);
 // Both the initial page and injected auth styles must show management to this role.
 for(const file of ['index.html','admin-auth.js']){
  const css=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  assert.doesNotMatch(css,/body:not\(\[data-admin-role="owner"\]\)(?!:not\(\[data-admin-role="admin"\]\))/);
 }
});
test('solo el titular admin puede abrir el catálogo y guardar sus opciones pendientes',()=>{
 const master=adminPermissions('owner',{principal:true,username:'admin'});
 const others=[adminPermissions('owner'),adminPermissions('owner',{username:'admin'}),
  adminPermissions('owner',{principal:true}),adminPermissions('admin'),adminPermissions('assistant'),
  adminPermissions('owner',{principal:true,username:'admin',validated:false})];
 const record={id:'SYSTEM-FORM-OPTIONS-V1',recordType:'formOptions',syncState:'pending',_skPendingUnits:true};
 for(const auth of [master,...others]){
  const enabled=auth===master;
  for(const view of ['optionCatalog','inventoryItems','inventoryQuantities'])assert.equal(auth.canView(view),enabled,view);
  assert.equal(auth.canWriteInventory('inventoryCriteria',record),enabled);
 }
});
test('el permiso de activos no cambia el rol ni abre otros módulos; sesiones incompletas no editan',()=>{
 const auth=adminPermissions('assistant');
 for(const view of ['inventoryItems','importData','incomes'])assert.equal(auth.canView(view),false,view);
 assert.equal(auth.canView('assets'),true);assert.equal(auth.isOwner(),false);
 for(const [role,options] of [['assistant',{validated:false}],['assistant',{token:false}],['plaza_operator',{}],['',{}]]){
  const access=adminPermissions(role,options),ui=deletionUI({auth:access});assert.equal(access.canManageAssets(),false);ui.mode(true);assert.equal(ui.remove.hidden,true);assert.equal(ui.form.elements.id.disabled,true);
 }
});
