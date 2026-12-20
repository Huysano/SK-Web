const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const {IDBFactory}=require('fake-indexeddb');
async function harness(){
 const status={},button={},elements={},events=[];
 const sourceText=fs.readFileSync('inventory-admin.js','utf8');
 const typeButtons=Array.from(sourceText.matchAll(/data-spare-filter="([^"]+)"/g),m=>({dataset:{spareFilter:m[1]},attributes:{},setAttribute(k,v){this.attributes[k]=v},closest(){return this}}));
 const nodes=new Map();
 const node=s=>{if(!nodes.has(s))nodes.set(s,{dataset:{},handlers:{},value:'',innerHTML:'',textContent:'',querySelectorAll:()=>[],addEventListener(t,fn){this.handlers[t]=fn}});return nodes.get(s)};
 for(const key of ['allowAccessories','id','name','secondaryName','tertiaryName','referenceUrl','unit','containerUnit','spareEquipment','spareItemNumber','spareItemName','spareApplication','sparePartCode','isYtSpare','isFixedAsset','usesSerial','usesLength','usesSize','unidadTamano','tamano','usesModel','usesManufacturer','requiresInternalMark','isEpp','allowAssignment','allowLoan','allowTransfer','allowRemission','fractionable']){
  const label={hidden:false};elements[key]={name:key,value:'',checked:false,matches:()=>false,dataset:{},options:[{value:'Unidad'}],closest:()=>label,focus(){}};
 }
 const formListeners={};
 const form={elements,dataset:{},addEventListener(type,handler){(formListeners[type]||=[]).push(handler)},reportValidity(){},scrollIntoView(){},closest:()=>form,querySelectorAll:()=>[],querySelector:()=>null,reset(){for(const field of Object.values(elements)){field.value='';field.checked=false;}}};
 elements.unit.value='Unidad';
 elements.isYtSpare.checked=true;elements.spareEquipment.value='YT 29';elements.spareItemNumber.value='27';elements.spareItemName.value='Pieza de prueba';
 const window={addEventListener(){},dispatchEvent:e=>events.push(e.type)};
 const ctx=vm.createContext({window,indexedDB:new IDBFactory(),crypto:webcrypto,document:{querySelector:s=>s==='#inventoryItemForm'?form:s==='#inventoryItemSave'?button:s==='#inventoryItemStatus'?status:node(s),querySelectorAll:s=>s==='[data-spare-filter]'?typeButtons:[]},setTimeout(){},Event:class{constructor(type){this.type=type}},console:{error(){}}});
 vm.runInContext(fs.readFileSync('app.js','utf8').split('const PARTS=')[0],ctx);await ctx.openDB();
 vm.runInContext(fs.readFileSync('asset-record-rules.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('asset-search.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('spare-groups.js','utf8'),ctx);
 const source=fs.readFileSync('inventory-admin.js','utf8').replace('window.SKInventoryAdmin={mount', 'window.SKInventoryAdmin={save,edit,syncSpareFields,bind,mount');
 ctx.URL=URL;vm.runInContext(fs.readFileSync('inventory-reference.js','utf8'),ctx);
 vm.runInContext(source,ctx);window.SKInventoryAdmin.bind();
 const rows=async()=>{const out=[];for(const table of ['inventoryCriteria','inventoryStock','incomes'])for(const row of await ctx.all(table))out.push({table,row});return out};
 return {api:window.SKInventoryAdmin,form,status,button,events,ctx,typeButtons,node,change:key=>{for(const handler of formListeners.change)handler({target:elements[key],currentTarget:form})},selectType:async type=>{const target=typeButtons.find(b=>b.dataset.spareFilter===type);assert.ok(target);node('#spareCatalogFilter').handlers.click({target});await window.SKInventoryAdmin.render()},db:vm.runInContext('db',ctx),rows,save:()=>window.SKInventoryAdmin.save({currentTarget:form,preventDefault(){}})};
}
test('guarda solo el criterio de repuesto offline; limpia el formulario al confirmar la transacción',async()=>{
 const h=await harness();await h.save();
 const rows=await h.rows(),item=rows.find(r=>r.table==='inventoryCriteria').row;
 assert.equal(item.name,'Repuesto de YT29 · Ítem 27 · Pieza de prueba');assert.equal(item.spareItemNumber,'27');assert.equal(item.spareItemName,'Pieza de prueba');
 assert.deepEqual(rows.map(r=>r.table),['inventoryCriteria']);
 assert.ok(rows.every(r=>r.row.syncState==='pending'));assert.equal(h.form.elements.name.value,'');assert.equal(h.form.elements.spareItemName.value,'');assert.equal(h.button.disabled,false);
 assert.ok(h.events.includes('skweb-local-change'));assert.match(h.status.textContent,/guardado en este dispositivo/);
});
test('el número es opcional y admite Columna 29',async()=>{
 const h=await harness();h.form.elements.spareEquipment.value='Columna 29';h.form.elements.spareItemNumber.value='';h.form.elements.sparePartCode.value='009-A';await h.save();
 assert.equal((await h.rows())[0].row.sparePartCode,'009-A');
 assert.equal((await h.rows())[0].row.name,'Repuesto de columna 29 · Pieza de prueba');
});
test('un elemento común no conserva los campos de repuesto',async()=>{
 const h=await harness();h.form.elements.sparePartCode.value='YT25-3.20';h.form.elements.spareApplication.value='Texto solo para repuestos';h.form.elements.isYtSpare.checked=false;h.form.elements.name.value='Guantes';await h.save();
 const item=(await h.rows())[0].row;assert.equal(item.name,'Guantes');assert.equal(item.sparePartCode,'');assert.equal(h.form.elements.sparePartCode.disabled,true);assert.equal(h.form.elements.sparePartCode.closest().hidden,true);assert.equal(item.spareItemName,'');assert.equal(item.spareEquipment,'');assert.equal(item.spareItemNumber,'');
 assert.equal(h.form.elements.spareItemName.closest().hidden,true);assert.equal(h.form.elements.spareItemName.disabled,true);assert.equal(item.spareApplication,'');assert.equal(h.form.elements.spareApplication.closest().hidden,true);assert.equal(h.form.elements.spareApplication.disabled,true);assert.equal(h.form.elements.spareApplication.required,false);
});
test('equipos desconocidos o nombres vacíos no guardan nada',async()=>{
 for(const invalid of ['Otro 29','']){const h=await harness();if(invalid)h.form.elements.spareEquipment.value=invalid;else h.form.elements.spareItemName.value=' ';await h.save();assert.equal((await h.rows()).length,0);assert.equal(h.button.disabled,false);}
});
test('ambos equipos modelo 28 se pueden registrar',async()=>{
 for(const equipment of ['YT 28','Columna 28']){const h=await harness();h.form.elements.spareEquipment.value=equipment;await h.save();assert.equal((await h.rows())[0].row.spareEquipment,equipment);}
});
test('doble toque solo crea un criterio',async()=>{
 const h=await harness();await Promise.all([h.save(),h.save()]);assert.equal((await h.rows()).length,1);
});
test('si falla el guardado del criterio, conserva el formulario e informa el error; puede reintentar',async()=>{
 const h=await harness(),transaction=h.db.transaction.bind(h.db);
 h.db.transaction=(...args)=>{const tx=transaction(...args);if(args[1]==='readwrite'){const objectStore=tx.objectStore.bind(tx);tx.objectStore=name=>{const table=objectStore(name);if(name==='inventoryCriteria'){const put=table.put.bind(table);table.put=row=>{const result=put(row);tx.abort();return result}}return table}}return tx};
 await h.save();h.db.transaction=transaction;
 assert.equal((await h.rows()).length,0);assert.equal(h.form.elements.spareItemName.value,'Pieza de prueba');assert.match(h.status.textContent,/No se pudo guardar/);assert.equal(h.button.disabled,false);assert.ok(!h.events.includes('skweb-local-change'));
 await h.save();assert.equal((await h.rows()).length,1);
});
test('editar solo actualiza el criterio y limpia el formulario',async()=>{
 const h=await harness();await h.save();const item=(await h.rows())[0].row;
 await h.api.edit(item.id);h.form.elements.spareItemName.value='Nombre editado';await h.save();
 const rows=await h.rows();assert.equal(rows.length,1);assert.equal(rows[0].row.id,item.id);assert.equal(rows[0].row.spareItemName,'Nombre editado');assert.equal(h.form.elements.id.value,'');assert.equal(h.form.elements.name.value,'');
});
test('new wording rejects duplicate legacy spares and renamed imported items retain their IDs',async()=>{
 const h=await harness();
 const old={id:'legacy-criterion',name:'Repuesto YT 29 - Ítem 27 - Pieza de prueba',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'27',spareItemName:'Pieza de prueba',productionPartId:'legacy-part',unit:'Unidad'};
 await h.ctx.put('inventoryCriteria',old);await h.ctx.put('inventoryStock',{id:'stock-legacy',itemId:old.id,quantity:8});
 await h.save();assert.equal((await h.rows()).length,2);assert.match(h.status.textContent,/ya está utilizado/);
 await h.api.edit(old.id);h.form.elements.spareItemName.value='Resorte del pin del cabezal';await h.save();
 const rows=await h.rows(),item=rows.find(x=>x.table==='inventoryCriteria').row;
 assert.equal(item.id,old.id);assert.equal(item.productionPartId,'legacy-part');assert.equal(rows.find(x=>x.table==='inventoryStock').row.quantity,8);
 assert.equal(item.name,'Repuesto de YT29 · Ítem 27 · Resorte del pin del cabezal');
});


test('ubicación o aplicación es opcional, se guarda offline y permite editarla o quitarla sin alterar el saldo',async()=>{
 const h=await harness(),application='Va con el pin de ajuste del cabezal';
 h.form.elements.sparePartCode.value='  007-AB  ';
 h.form.elements.spareApplication.value='  '+application+'  ';h.form.elements.secondaryName.value='Muelle';await h.save();
 let rows=await h.rows(),item=rows.find(x=>x.table==='inventoryCriteria').row;
 assert.equal(item.sparePartCode,'007-AB');assert.equal(item.spareApplication,application);assert.equal(item.secondaryName,'Muelle');assert.equal(item.syncState,'pending');assert.equal(h.form.elements.spareApplication.value,'');
 const stock={id:'stock-test',itemId:item.id,quantity:12},income={id:'ingreso-test',itemId:item.id,cantidad:12};
 await h.ctx.put('inventoryStock',stock);await h.ctx.put('incomes',income);
 await h.api.edit(item.id);
 assert.equal(h.form.elements.sparePartCode.value,'007-AB');assert.equal(h.form.elements.sparePartCode.required,false);
 assert.equal(h.form.elements.spareApplication.value,application);assert.equal(h.form.elements.spareApplication.required,false);assert.equal(h.form.elements.spareApplication.disabled,false);assert.equal(h.form.elements.spareApplication.closest().hidden,false);
 h.form.elements.spareApplication.value='En el cabezal';await h.save();await h.api.edit(item.id);assert.equal(h.form.elements.spareApplication.value,'En el cabezal');
 h.form.elements.spareApplication.value='';await h.save();await h.api.edit(item.id);assert.equal(h.form.elements.spareApplication.value,'');
 rows=await h.rows();item=rows.find(x=>x.table==='inventoryCriteria').row;assert.equal(item.spareApplication,'');assert.equal(item.secondaryName,'Muelle');
 assert.deepEqual(rows.find(x=>x.table==='inventoryStock').row,stock);assert.deepEqual(rows.find(x=>x.table==='incomes').row,income);
 // Un catálogo anterior sin este campo también se puede abrir y guardar.
 delete item.spareApplication;await h.ctx.put('inventoryCriteria',item);await h.api.edit(item.id);assert.equal(h.form.elements.spareApplication.value,'');await h.save();assert.match(h.status.textContent,/Cambios guardados/);
});

test('la referencia del elemento común se puede agregar, editar y quitar de un criterio anterior',async()=>{
 const h=await harness(),original={id:'herramienta',name:'Instalador',unit:'Unidad',active:true};
 await h.ctx.put('inventoryCriteria',original);
 for(const value of ['https://example.test/imagen.png','https://example.test/ficha.pdf','']){
  await h.api.edit(original.id);h.form.elements.referenceUrl.value=value;await h.save();
  await h.api.edit(original.id);assert.equal(h.form.elements.referenceUrl.value,value);
  const saved=(await h.rows())[0].row;assert.equal(saved.referenceUrl,value);assert.equal(saved.id,original.id);
 }
 for(const invalid of ['javascript:alert(1)','data:text/html,x','//example.test/a','https://','ftp://example.test/a']){
  assert.equal(h.ctx.window.SKInventoryReference.url(invalid),'');
 }
});

test('el protocolo existente sincroniza la aplicación y su borrado con otro Admin, Plaza y Producción',async()=>{
 const h=await harness();h.form.elements.spareApplication.value='Va con el pin de ajuste del cabezal';h.form.elements.referenceUrl.value='https://ejemplo.test/pin.pdf';await h.save();
 const item=(await h.rows()).find(x=>x.table==='inventoryCriteria').row,clone=x=>JSON.parse(JSON.stringify(x));
 let cloud={assets:[],parts:[],personal:[{id:'person-test',documento:'test',nombre:'Prueba'}],inventoryCriteria:[],inventoryStock:[],blendingIncomes:[],blendingDeliveries:[]};
 const server=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},DriveApp:{getFilesByName:()=>({hasNext:()=>false})}});
 vm.runInContext(fs.readFileSync('backend/apps-script/Code.gs','utf8'),server);
 server.findFile_=()=> 'test';server.readFile_=()=>clone(cloud);server.writeFile_=(_,data)=>{cloud=clone(data)};server.json_=clone;
 server.verifyToken_=()=>({role:'plaza_operator',document:'test'});server.verifyProductionToken_=()=>({role:'admin',document:'test',personId:'person-test'});
 const owner={role:'owner',username:'test'};
 for(const value of [item.spareApplication,'']){
  const pending={...item,spareApplication:value,referenceUrl:value?item.referenceUrl:'',updatedAt:new Date(Date.parse(cloud.updatedAt||item.updatedAt)+1).toISOString(),syncState:'pending'};
  server.adminSyncAuthorized_({inventoryCriteria:[pending]},'',owner);
  const admin=server.adminSyncAuthorized_({},'',owner).data.inventoryCriteria.find(x=>x.id===item.id);
  const plaza=server.plazaSync_({token:'test',data:{}}).data.inventoryCriteria.find(x=>x.id===item.id);
  const production=server.productionSync_({token:'test',pending:[]}).inventoryCriteria.find(x=>x.id===item.id);
  for(const row of [admin,plaza,production]){assert.equal(row.spareApplication,value);assert.equal(row.referenceUrl,value?'https://ejemplo.test/pin.pdf':'');assert.equal(row.syncState,'synced');assert.equal(row.spareItemName,item.spareItemName);}
 }
});


test('los cuatro botones son el único tipo del formulario y el filtro, y guardar conserva la selección',async()=>{
 const h=await harness();h.api.openKind('spare');
 assert.equal(h.typeButtons.length,4);assert.equal(h.form.elements.spareEquipment.value,'YT 29');
 for(const type of ['YT 29','YT 28','Columna 29','Columna 28']){
  await h.selectType(type);
  assert.equal(h.form.elements.spareEquipment.value,type);
  assert.deepEqual(h.typeButtons.filter(b=>b.attributes['aria-pressed']==='true').map(b=>b.dataset.spareFilter),[type]);
  h.form.elements.spareItemNumber.value='1';h.form.elements.spareItemName.value='Resorte';h.form.elements.spareApplication.value='Va con el pin';
  await h.save();
  const criteria=await h.ctx.all('inventoryCriteria'),item=criteria.find(x=>x.spareEquipment===type);
  assert.ok(item);assert.equal(item.spareItemName,'Resorte');assert.equal(item.spareApplication,'Va con el pin');
  assert.equal(h.form.elements.spareEquipment.value,type);assert.equal(h.form.elements.spareItemName.value,'');assert.equal(h.form.elements.id.value,'');
  const listed=Array.from(h.node('#inventoryItemList').innerHTML.matchAll(/data-inv-id="([^"]+)"/g),m=>m[1]);assert.deepEqual(listed,[item.id]);
  await h.selectType(type);assert.equal(h.form.elements.spareEquipment.value,type);assert.equal(h.typeButtons.filter(b=>b.attributes['aria-pressed']==='true').length,1);
 }
 assert.equal((await h.ctx.all('inventoryCriteria')).length,4);
 const source=fs.readFileSync('inventory-admin.js','utf8');assert.doesNotMatch(source,/<select[^>]*name="spareEquipment"/);assert.match(source,/<input type="hidden" name="spareEquipment"/);
});

test('editar marca el tipo del registro y cambiarlo en los botones se guarda con el mismo identificador',async()=>{
 const h=await harness();h.api.openKind('spare');await h.selectType('Columna 28');
 h.form.elements.spareItemNumber.value='8';h.form.elements.spareItemName.value='Tuerca';h.form.elements.secondaryName.value='Tuerca para el tubo de aire';await h.save();
 const item=(await h.ctx.all('inventoryCriteria'))[0],stock=(await h.ctx.all('inventoryStock'))[0];
 await h.selectType('YT 29');await h.api.edit(item.id);
 assert.equal(h.form.elements.spareEquipment.value,'Columna 28');assert.deepEqual(h.typeButtons.filter(b=>b.attributes['aria-pressed']==='true').map(b=>b.dataset.spareFilter),['Columna 28']);
 await h.selectType('YT 28');
 assert.equal(h.form.elements.id.value,item.id);assert.equal(h.form.elements.spareItemName.value,'Tuerca');assert.equal(h.form.elements.secondaryName.value,'Tuerca para el tubo de aire');
 assert.equal((await h.ctx.all('inventoryCriteria'))[0].spareEquipment,'Columna 28','la selección no escribe hasta guardar');
 await h.save();const updated=(await h.ctx.all('inventoryCriteria'))[0];assert.equal(updated.id,item.id);assert.equal(updated.spareEquipment,'YT 28');assert.equal(updated.name,'Repuesto de YT28 · Ítem 8 · Tuerca');assert.deepEqual((await h.ctx.all('inventoryStock'))[0],stock);
 h.api.openKind('common');assert.equal(h.node('#inventoryFormTitle').textContent,'Datos del elemento');assert.equal(h.node('#spareCatalogFilter').hidden,true);assert.equal(h.form.elements.spareEquipment.disabled,true);
 h.api.openKind('spare');assert.equal(h.node('#spareCatalogFilter').hidden,false);assert.equal(h.form.elements.spareEquipment.value,'YT 28');
});

test('cancelar limpia la edición sin modificar el criterio, sus existencias ni la categoría',async()=>{
 const h=await harness();await h.save();
 const before=await h.rows(),item=before.find(entry=>entry.table==='inventoryCriteria').row;
 h.api.openKind('spare');await h.api.edit(item.id);
 h.form.elements.spareItemName.value='Cambio sin guardar';

 const changes=h.events.filter(type=>type==='skweb-local-change').length;
 h.node('#inventoryItemCancel').handlers.click();
 assert.equal(h.form.elements.id.value,'');
 assert.equal(h.form.elements.spareItemName.value,'');
 assert.equal(h.form.elements.isYtSpare.checked,true);
 assert.equal(h.form.elements.spareEquipment.value,item.spareEquipment);
 assert.equal(h.node('#inventoryItemDeactivate').hidden,true);
 assert.deepEqual(await h.rows(),before);
 assert.equal(h.events.filter(type=>type==='skweb-local-change').length,changes);
 const pending=h.api.edit(item.id);
 h.node('#inventoryItemCancel').handlers.click();await pending;
 assert.equal(h.form.elements.id.value,'');
 await h.api.edit(item.id);assert.equal(h.form.elements.spareItemName.value,item.spareItemName);
});

test('la cola offline conserva ajustes simultáneos por bodega y cada recibo actualiza solo su propio saldo',async()=>{
 const h=await harness();h.ctx.window.SKAdminAuth={isAdmin:()=>true,user:()=>({username:'principal'})};
 const item={id:'comun',name:'Palas'},plaza={id:'stock-comun',itemId:item.id,quantity:8,updatedAt:'plaza1'};
 const production={id:item.id,itemId:item.id,quantity:3,updatedAt:'1|3',sampledAt:'2026-11-21T15:00:00Z'};
 await h.ctx.put('inventoryCriteria',item);await h.ctx.put('inventoryStock',plaza);
 await h.ctx.put('productionQuantityCache',production);
 const source=fs.readFileSync('inventory-admin.js','utf8').replace('window.SKInventoryAdmin={mount','window.SKInventoryAdmin={queueQuantity,mount');
 vm.runInContext(source,h.ctx);
 const api=h.ctx.window.SKInventoryAdmin;
 await Promise.all([api.queueQuantity('plaza',item.id,6,plaza),api.queueQuantity('production',item.id,0,production)]);
 await assert.rejects(api.queueQuantity('production',item.id,5,production),/pendiente/);
 const pending=await h.ctx.all('inventoryQuantityAdjustments');
 assert.equal(pending.length,2);assert.equal(new Set(pending.map(row=>row.operationId)).size,2);
 let attempts=0;
 h.ctx.window.SKAdminAuth.request=async(action,req)=>{
  attempts++;assert.equal(action,'adminWarehouseQuantityV1');
  if(req.warehouse==='production')throw Error('La cantidad cambió en la base central.');
  assert.equal(req.recordedBy,'principal');assert.equal(req.recordedAt,pending.find(row=>row.warehouse==='plaza').createdAt);
  return {warehouse:req.warehouse,operationId:req.operationId,status:'accepted',stock:{...plaza,quantity:6,updatedAt:'plaza2'},
   adjustment:{id:req.operationId,recordedAt:req.recordedAt,recordedByRole:'owner'}};
 };
 await api.syncQuantities();
 assert.equal(attempts,2);assert.equal((await h.ctx.all('inventoryStock'))[0].quantity,6);
 assert.equal((await h.ctx.all('productionQuantityCache'))[0].quantity,3);
 assert.equal((await h.ctx.all('warehouseQuantityHistory'))[0].recordedByRole,'owner');
 await h.ctx.replaceStoreRows('warehouseQuantityHistory',[]);
 assert.equal((await h.ctx.all('warehouseQuantityHistory')).length,1);
 const remaining=await h.ctx.all('inventoryQuantityAdjustments');assert.equal(remaining.length,1);assert.match(remaining[0].syncError,/cambió/);
});

test('un ajuste antiguo confirmado conserva movimientos posteriores al reintentar',async()=>{
 const h=await harness();h.ctx.window.SKAdminAuth={isAdmin:()=>true,user:()=>({username:'principal'}),request:async()=>({
  warehouse:'plaza',operationId:'legacy-operation-1',status:'already-applied',stock:{id:'stock-item',itemId:'item',quantity:12,updatedAt:'3'},
  adjustment:{id:'legacy-operation-1',itemId:'item',balanceAfter:10}
 })};
 await h.ctx.put('inventoryCriteria',{id:'item',name:'Brocas'});
 await h.ctx.put('inventoryStock',{id:'stock-item',itemId:'item',quantity:8,updatedAt:'1'});
 await h.ctx.put('inventoryQuantityAdjustments',{id:'item',itemId:'item',quantity:10,operationId:'old-local-id',stockRevision:'1',createdAt:'2026-12-13T18:00:00Z'});
 await h.api.syncQuantities();
 assert.equal((await h.ctx.all('inventoryQuantityAdjustments')).length,0);
 assert.equal((await h.ctx.all('inventoryStock'))[0].quantity,12);
 assert.equal((await h.ctx.all('warehouseQuantityHistory'))[0].balanceAfter,10);
});

test('el ajuste inválido se detecta en el equipo sin encolarlo ni tocar pendientes anteriores',async()=>{
 const h=await harness();
 h.ctx.window.SKAdminAuth={isAdmin:()=>true,user:()=>({username:'principal'}),request:()=>assert.fail('No debe consultar el servidor')};
 const source=fs.readFileSync('inventory-admin.js','utf8').replace('window.SKInventoryAdmin={mount','window.SKInventoryAdmin={queueQuantity,mount');
 vm.runInContext(source,h.ctx);
 const api=h.ctx.window.SKInventoryAdmin,item={id:'item',name:'Brocas'},stock={id:'stock-item',itemId:'item',quantity:8,updatedAt:'1'};
 const previous={id:'otro',itemId:'otro',quantity:5,operationId:'pendiente-anterior',syncState:'pending'};
 await h.ctx.put('inventoryCriteria',item);await h.ctx.put('inventoryStock',stock);await h.ctx.put('inventoryQuantityAdjustments',previous);
 for(const quantity of [NaN,Infinity,-1,Number.MAX_SAFE_INTEGER+1,'5']){
  await assert.rejects(async()=>api.queueQuantity('plaza',item.id,quantity,stock),/saldo final/);
  assert.deepEqual(await h.ctx.all('inventoryQuantityAdjustments'),[previous]);
  assert.deepEqual(await h.ctx.all('inventoryStock'),[stock]);
 }
});

test('el ajuste vuelve a comprobar el criterio local vigente antes de guardar cantidades fraccionadas',async()=>{
 const h=await harness();h.ctx.window.SKAdminAuth={isAdmin:()=>true,user:()=>({username:'principal'})};
 const source=fs.readFileSync('inventory-admin.js','utf8').replace('window.SKInventoryAdmin={mount','window.SKInventoryAdmin={queueQuantity,mount');
 vm.runInContext(source,h.ctx);
 const api=h.ctx.window.SKInventoryAdmin,item={id:'item',name:'Cable',fractionable:true},stock={id:'item',itemId:'item',quantity:8,updatedAt:'1|8'};
 await h.ctx.put('inventoryCriteria',item);await h.ctx.put('productionQuantityCache',stock);
 // Otra pestaña cambia el criterio después de abrir el formulario.
 await h.ctx.put('inventoryCriteria',{...item,fractionable:false});
 await assert.rejects(api.queueQuantity('production',item.id,1.5,stock),/enteras/);
 assert.equal((await h.ctx.all('inventoryQuantityAdjustments')).length,0);
 await h.ctx.put('inventoryCriteria',item);await api.queueQuantity('production',item.id,1.5,stock);
 assert.equal((await h.ctx.all('inventoryQuantityAdjustments'))[0].quantity,1.5);
 assert.deepEqual(await h.ctx.all('productionQuantityCache'),[stock]);
});

test('un auxiliar conserva ajustes antiguos rechazados y no los envía al servidor',async()=>{
 const h=await harness();h.ctx.window.SKAdminAuth={isAdmin:()=>false,user:()=>({username:'auxiliar'}),request:()=>assert.fail('No debe enviar saldos')};
 await h.ctx.put('inventoryCriteria',{id:'item',name:'Brocas'});
 await h.ctx.put('inventoryQuantityAdjustments',{id:'item',itemId:'item',quantity:10,operationId:'old-local-id',recordedBy:'auxiliar'});
 await h.api.syncQuantities();
 const [pending]=await h.ctx.all('inventoryQuantityAdjustments');
 assert.equal(pending.quantity,10);assert.match(pending.syncError,/Solo un administrador/);
});

test('el editor individual acepta diferencia negativa y guarda el saldo final',async()=>{
 const h=await harness();h.ctx.window.SKAdminAuth={isAdmin:()=>true,canView:()=>true,user:()=>({username:'principal'})};
 const item={id:'item',name:'Brocas'};
 await h.ctx.put('inventoryCriteria',item);await h.ctx.put('inventoryStock',{id:'stock-item',itemId:'item',quantity:8,updatedAt:'1'});
 const section=h.node('#inventoryQuantities'),form=h.node('form'),field={value:'',focus(){}};
 section.querySelector=form.querySelector=h.node;section.classList={contains:()=>true};
 form.reset=()=>{};form.reportValidity=()=>true;form.elements={quantity:field};
 await h.api.openQuantities({warehouse:'plaza',itemId:'item'});
 const mode=h.node('[name=quantityMode]');mode.value='difference';mode.onchange();assert.equal(field.value,'0');
 field.value='-3';field.oninput();assert.match(h.node('[data-quantity-summary]').textContent,/Saldo final: 5/);
 await form.onsubmit({preventDefault(){}});
 const [pending]=await h.ctx.all('inventoryQuantityAdjustments');assert.equal(pending.quantity,5);assert.equal(pending.observedQuantity,8);
});

test('un criterio nuevo se abre desde PRODUCCIÓN y se encuentra por su alias antes del primer movimiento',async()=>{
 const h=await harness(),w=h.ctx.window,doc=h.ctx.document;
 const productionButton=h.node('[data-quantity-warehouse=production]');
 productionButton.dataset.quantityWarehouse='production';
 const queryAll=doc.querySelectorAll;
 doc.querySelectorAll=selector=>selector==='[data-quantity-warehouse]'?[productionButton]:queryAll(selector);
 w.SKAdminAuth={isAdmin:()=>true,canView:()=>true};
 let opened;
 w.SKAdminNav={go:(view,opts)=>{opened={view,...opts}}};
 h.api.bind();
 h.form.elements.isYtSpare.checked=false;
 h.form.elements.name.value='Calibrador Vernier';
 h.form.elements.secondaryName.value='Pie de rey';
 await h.save();
 const [item]=await h.ctx.all('inventoryCriteria');
 productionButton.handlers.click();
 assert.equal(opened.view,'inventoryQuantities');assert.equal(opened.catalogKind,'common');
 assert.equal(opened.itemId,item.id);
 assert.equal(h.form.elements.id.value,'','la ficha queda lista para el siguiente elemento');

 const section=h.node('#inventoryQuantities'),form=h.node('form'),menu=h.node('#quantityItems');
 section.querySelector=form.querySelector=h.node;
 section.classList={contains:()=>true};form.reset=()=>{};form.reportValidity=()=>true;
 const field={value:'',focus(){},get valueAsNumber(){return Number(this.value)}};
 form.elements={quantity:field};
 menu.replaceChildren=(...rows)=>{menu.rows=rows};
 doc.createElement=()=>({dataset:{},insertAdjacentHTML(position,html){this.aliasLine=html},append(child){this[child.className||'detail']=child.textContent;if(child.className==='quantityName')this.nameNode=child}});
 const search=h.node('#quantityItemSearch'),type=query=>{search.value=query;search.oninput();return menu.rows};
 const selected=()=>new Promise((resolve,reject)=>{
  let tries=0;function check(){if(!field.disabled)return resolve();if(++tries>1000)return reject(Error('Cantidad deshabilitada'));setImmediate(check)}check();
 });
 await h.api.openQuantities(opened);await selected();
 assert.equal(search.value,item.name);
 // El usuario vuelve al catálogo, busca por nombre y abre la bodega sin tocar la ficha.
 const catalogSearch=h.node('#inventoryItemSearch');
 catalogSearch.value='Cali';await catalogSearch.handlers.input();
 productionButton.handlers.click();
 assert.equal(opened.itemId,'');assert.equal(opened.query,'Cali');
 const fixed={id:'cal-fijo',name:'Calibrador de precisión',CI_ES_A_FIJO:'Sí'};
 const epp={id:'cal-epp',name:'Calibrador de prueba EPP',isEpp:true};
 for(const record of [fixed,epp,{id:'cal-retirado',name:'Calibrador retirado',active:false}])await h.ctx.put('inventoryCriteria',record);
 await h.api.openQuantities(opened);
 assert.equal(search.value,'Cali');assert.equal(menu.hidden,false);
 assert.deepEqual(Array.from(menu.rows,row=>row.dataset.itemId),[fixed.id,item.id,epp.id]);
 assert.equal(menu.rows[1].quantityName,'Calibrador Vernier');assert.equal(menu.rows[1].quantityBalance,'—');assert.equal(menu.rows[0].quantityBalance,undefined);assert.match(menu.rows[1].detail,/Ingresar saldo inicial/);
 assert.ok(!menu.rows[0].disabled);assert.match(menu.rows[0].detail,/Consultar disponibles/);
 assert.ok(menu.rows[2].disabled);assert.match(menu.rows[2].detail,/Plaza Blending/);
 assert.equal(type('no existe').length,0);
 await h.api.openQuantities({warehouse:'production'});
 const unfiltered=type('');
 assert.deepEqual(Array.from(unfiltered,row=>row.dataset.itemId),[fixed.id,item.id],'la primera apertura está disponible al desplegar el campo vacío');
 assert.match(unfiltered[1].detail,/Ingresar saldo inicial/);
 await h.api.openQuantities({warehouse:'production',query:'Cali Ver'});
 assert.equal(search.value,'Calibrador Vernier');assert.equal(field.disabled,false);assert.equal(field.value,'');
 const [choice]=type('pie de rey');
 assert.equal(choice.dataset.itemId,item.id);
 assert.match(choice.nameNode.aliasLine,/Otro nombre: <mark>Pie<\/mark> <mark>de<\/mark> <mark>rey<\/mark>/);
 assert.match(choice.detail,/Ingresar saldo inicial/);
 menu.onclick({target:{closest:()=>choice}});await selected();
 assert.equal(field.value,'','un saldo sin leer jamás se presenta como cero');
 field.value='0';
 await form.onsubmit({preventDefault(){}});
 const [pending]=await h.ctx.all('inventoryQuantityAdjustments');
 assert.equal(search.value,'');assert.equal(field.value,'');assert.ok(field.disabled&&menu.hidden);
 assert.match(h.node('.status').textContent,/pendiente de sincronizar con Producción/);
 assert.match(pending.operationId,/^opening-/);assert.equal(pending.itemId,item.id);assert.equal(pending.stockRevision,'0|0');assert.equal(pending.quantity,0);
 assert.equal((await h.ctx.all('inventoryStock')).length,0);
 let sends=0;
 w.SKAdminAuth.request=async(_,q)=>{
  sends++;assert.equal(q.operationId,pending.operationId);
  return {warehouse:'production',operationId:q.operationId,status:'accepted',stock:{id:item.id,itemId:item.id,quantity:0,updatedAt:'1|0',sampledAt:'2026-11-22T10:00:00Z'}};
 };
 await h.api.syncQuantities();assert.equal(sends,0,'el ajuste espera la confirmación del criterio');
 await h.ctx.put('inventoryCriteria',{...item,syncState:'synced'});
 await h.api.syncQuantities();assert.equal(sends,1);
 await h.api.openQuantities({warehouse:'production'});
 assert.deepEqual(Array.from(type(''),row=>row.dataset.itemId),[fixed.id,item.id]);
 assert.equal(menu.rows[1].quantityBalance,'0');
 assert.equal((await h.ctx.all('productionQuantityCache'))[0].quantity,0);
 assert.equal((await h.ctx.all('inventoryQuantityAdjustments')).length,0);
 // Nombres y alias que también reconoce el selector de ingresos y salidas de Producción.
 const spare={id:'yt29',isYtSpare:true,spareEquipment:'YT 29',spareItemName:'Calibrador',name:'Calibrador YT29'};
 await h.ctx.put('inventoryCriteria',spare);
 await h.ctx.put('inventoryCriteria',{...spare,id:'column',spareEquipment:'Columna 29'});
 await h.api.openQuantities({warehouse:'production',catalogKind:'common'});
 assert.deepEqual(Array.from(type('Cali'),row=>row.dataset.itemId),[fixed.id,item.id,epp.id]);
 await h.api.openQuantities({warehouse:'production',catalogKind:'spare',spareType:'YT 29'});
 assert.deepEqual(Array.from(type(''),row=>row.dataset.itemId),[spare.id]);
 const legacy={id:'antiguo',itemName:'Calibrador de profundidad',secondaryName:'Sonda',CI_ALIAS_SECUNDARIO:'Medidor de hondo'};
 await h.ctx.put('inventoryCriteria',legacy);
 await h.api.openQuantities({warehouse:'production'});
 for(const query of ['Cali prof','medidor hondo']){
  assert.equal(w.SKSpareGroups.matches(legacy,query),true);
  assert.deepEqual(Array.from(type(query),row=>[row.dataset.itemId,row.quantityName]),[[legacy.id,legacy.itemName]]);
 }
});

test('ambas bodegas cuentan fichas disponibles y bloquean ajustes manuales de activos fijos',async()=>{
 const h=await harness(),w=h.ctx.window;
 vm.runInContext(fs.readFileSync('asset-history.js','utf8'),h.ctx);
 w.SKAdminAuth={isAdmin:()=>true,canView:()=>true,request:()=>assert.fail('No debe enviar un ajuste de un activo fijo')};
 const fixed={id:'cal',name:'Calibrador',fixedAsset:'Sí'},common={id:'repuesto',name:'Arandela'};
 for(const row of [fixed,common])await h.ctx.put('inventoryCriteria',row);
 const surface='Bodega de Superficie',production='Bodega de Producción-N. 4';
 for(const [id,ubicacion,extra] of [
  ['plaza',surface,{}],['plaza2',surface,{clase:'Nombre anterior',criteriaId:fixed.id}],
  ['prod',production,{estado:'Apto según inspección'}],['prod2','Producción',{productionMovementRevision:3}],
  ['prestado',surface,{}],['entregado','Producción · Nivel 4',{}],['retirado',production,{estado:'Dado/a de baja'}],
  ['danado',production,{estado:'Averiado/a'}],['taller',surface,{estado:'En reparación'}],['no',surface,{disponibleEntrega:false}],
  ['borrado',surface,{deleted:true}],['otro',surface,{criteriaId:'otra-clase'}]
 ])await h.ctx.put('assets',{id,clase:'Calibrador',estado:'Operativo/a',ubicacion,...extra});
 await h.ctx.put('blendingDeliveries',{id:'prestamo',assetId:'prestado',deliveryType:'PRÉSTAMO',destination:'Socavón',createdAt:'2026-11-20T12:30:00Z'});
 await h.ctx.put('blendingIncomes',{id:'anterior',assetId:'prod2',createdAt:'2026-11-19T12:30:00Z'});
 for(const table of ['inventoryStock','productionQuantityCache'])await h.ctx.put(table,{id:'obsoleto',itemId:fixed.id,quantity:91});
 const section=h.node('#inventoryQuantities'),form=h.node('form'),button=h.node('[type=submit]');
 section.querySelector=form.querySelector=h.node;section.classList={contains:()=>true};
 form.reset=()=>{};form.reportValidity=()=>true;form.elements={quantity:{value:'',focus(){}}};
 const output=h.node('#availableAssetCount'),manual=h.node('[data-manual-quantity]');
 for(const warehouse of ['production','plaza']){
  await h.api.openQuantities({warehouse,itemId:fixed.id});
  assert.equal(output.textContent,'2');assert.equal(h.node('[data-fixed-count]').hidden,false);
  assert.ok(manual.hidden&&button.hidden&&button.disabled&&form.elements.quantity.disabled);
  await form.onsubmit({preventDefault(){}});
  assert.equal((await h.ctx.all('inventoryQuantityAdjustments')).length,0);
 }
 await h.ctx.put('assets',{id:'plaza',clase:'Calibrador',ubicacion:surface,estado:'Averiado/a'});
 await h.api.openQuantities({warehouse:'plaza',itemId:fixed.id});assert.equal(output.textContent,'1');
 await h.ctx.put('assets',{id:'plaza2',criteriaId:fixed.id,ubicacion:'Socavón'});
 await h.api.openQuantities({warehouse:'plaza',itemId:fixed.id});assert.equal(output.textContent,'0');
 await h.api.openQuantities({warehouse:'plaza',itemId:common.id});
 assert.ok(h.node('[data-fixed-count]').hidden);assert.ok(!manual.hidden&&!button.hidden&&!button.disabled);
 await h.ctx.put('inventoryQuantityAdjustments',{id:fixed.id,itemId:fixed.id,warehouse:'plaza',quantity:99,operationId:'ajuste-anterior'});
 await h.api.syncQuantities();
 assert.match((await h.ctx.all('inventoryQuantityAdjustments'))[0].syncError,/activo fijo/);
 assert.equal((await h.ctx.all('inventoryStock'))[0].quantity,91);
});

test('crear clase abre el criterio en borrador y solo lo registra al guardar las reglas',async()=>{
 const h=await harness(),views=[];
 h.ctx.window.SKAdminAuth={isAdmin:()=>true};
 h.ctx.window.SKAdminNav={go:async view=>views.push(view)};
 await h.api.openNewClass('  Cámara   térmica  ');
 assert.deepEqual(views,['inventoryItems']);
 assert.equal(h.form.elements.name.value,'Cámara térmica');
 assert.equal(h.form.elements.isFixedAsset.checked,true);
 assert.equal(h.form.elements.isYtSpare.checked,false);
 assert.equal(h.button.textContent,'Guardar criterio');
 assert.deepEqual(await h.rows(),[]);
 h.node('#inventoryItemCancel').handlers.click();
 assert.equal(h.form.elements.name.value,'');
 assert.equal(h.form.elements.isFixedAsset.disabled,false);
 assert.deepEqual(await h.rows(),[]);
 await h.api.openNewClass('Cámara térmica');
 h.form.elements.usesSerial.checked=true;
 h.form.elements.usesModel.checked=true;
 h.form.elements.allowLoan.checked=true;
 await Promise.all([h.save(),h.save()]);
 const rows=await h.rows();
 assert.equal(rows.length,1);
 const item=rows[0].row;
 assert.equal(item.name,'Cámara térmica');
 assert.equal(item.unit,'Unidad');
 for(const key of ['isFixedAsset','usesSerial','usesModel','allowLoan'])assert.equal(item[key],true,key);
 assert.equal(item.syncState,'pending');
 assert.equal(h.events.filter(event=>event==='skweb-inventory-refresh').length,1);
});

test('las cantidades de DESMIN, Obras Civiles y Selectivos se descargan por separado sin cruzar pendientes',async()=>{
 const h=await harness(),w=h.ctx.window;
 const script=fs.readFileSync('inventory-admin.js','utf8').replace('window.SKInventoryAdmin={mount','window.SKInventoryAdmin={queueQuantity,pullWarehouse,mount');
 vm.runInContext(script,h.ctx);
 const api=w.SKInventoryAdmin,warehouses=['desmin','obras','selectivos'];
 await h.ctx.put('inventoryCriteria',{id:'item',name:'Perno',syncState:'synced'});
 const sampledAt='2026-12-12T18:00:00.000Z',calls=[];
 w.SKAdminAuth={isAdmin:()=>true,user:()=>({username:'prueba'}),request:async(action,req)=>{
  assert.equal(action,'adminWarehouseQuantityV1');
  const {mode,warehouse}=req,quantity=10+warehouses.indexOf(warehouse);
  calls.push([mode,warehouse]);
  if(mode==='list')return {protocol:warehouse+'-balances-v1',warehouse,enabled:true,sampledAt,count:1,rows:[{itemId:'item',quantity,updatedAt:'1|'+quantity}]};
  assert.equal(req.observedQuantity,quantity);
  assert.equal(req.stockRevision,'1|'+quantity);
  if(warehouse==='obras')throw Error('La cantidad cambió en la base central.');
  return {operationId:req.operationId,warehouse,status:'accepted',stock:{id:'item',itemId:'item',quantity:req.quantity,updatedAt:'2|'+req.quantity,sampledAt:'2026-12-12T18:05:00.000Z'}};
 }};
 for(const [i,key] of warehouses.entries()){
  await api.pullWarehouse(key);
  const item=(await h.ctx.all(key+'QuantityCache')).find(row=>row.itemId==='item');
  assert.equal(item.quantity,10+i);
  await api.queueQuantity(key,'item',i,item);
 }
 assert.deepEqual(calls,warehouses.map(k=>['list',k]));
 assert.equal((await h.ctx.all('inventoryQuantityAdjustments')).length,3);
 await api.syncQuantities();
 const pending=await h.ctx.all('inventoryQuantityAdjustments');
 assert.equal(pending.length,1);assert.equal(pending[0].warehouse,'obras');assert.match(pending[0].syncError,/cambió/);
 await api.pullWarehouse('selectivos');
 for(const [i,key] of warehouses.entries()){
  const stored=(await h.ctx.all(key+'QuantityCache')).find(row=>row.itemId==='item');
  assert.equal(stored.quantity,key==='obras'?11:i);
 }
 assert.equal((await h.ctx.all('inventoryStock')).length,0);
 assert.equal((await h.ctx.all('productionQuantityCache')).length,0);
 w.SKAdminAuth.request=async()=>({warehouse:'obras',enabled:true,protocol:'obras-balances-v1',sampledAt,rows:[],count:0});
 await assert.rejects(api.pullWarehouse('selectivos'),/no confirmó/);
});

test('consulta existencias según el último ingreso, traslado o devolución válido de cada ficha',async()=>{
 const h=await harness(),w=h.ctx.window;
 vm.runInContext(fs.readFileSync('asset-history.js','utf8'),h.ctx);
 h.ctx.navigator={onLine:false};h.ctx.localStorage={getItem:()=>''};
 const put=h.ctx.put,surface='Bodega de Superficie',start='2026-11-20T13:00:00Z',end='2026-11-21T13:00:00Z';
 const fixed={id:'cal',name:'Calibrador',secondaryName:'Comparador',isFixedAsset:true};
 await put('inventoryCriteria',fixed);
 for(const id of ['averiado','prestado','devuelto','trasladado','solo-ficha','rechazado','reversado','extraviado']){
  await put('assets',{id,clase:'Comparador',serial:id,ubicacion:surface,...(id==='extraviado'?{estado:'Extraviado',fechaNovedad:'2026-11-22'}:{})});
  if(id!=='solo-ficha')await put('blendingIncomes',{id:'in-'+id,assetId:id,createdAt:start,receivedState:'Averiado/a',
   ...(id==='rechazado'?{syncRejected:true}:{}),...(id==='reversado'?{reversed:true}:{})});
 }
 for(const id of ['prestado','devuelto']){
  await put('blendingDeliveries',{id:'out-'+id,assetId:id,createdAt:'2026-11-20T14:00:00Z',deliveryType:'PRÉSTAMO',destination:'Inventario de Producción'});
 }
 await put('blendingDeliveries',{id:'ret',assetId:'devuelto',returnedAt:end,movementType:'DEVOLUCIÓN'});
 await put('blendingDeliveries',{id:'out',assetId:'trasladado',createdAt:end,exitKind:'warehouse',destinationWarehouseId:'obras',destination:'Bodega Obras Civiles'});
 await put('assets',{id:'satellite',criteriaId:'cal',ubicacion:'Bodega Sostenimiento',estado:'En reparación',
  warehouseLastMovement:{kind:'income',warehouseId:'obras',at:end,location:'Bodega Sostenimiento'}});
 await put('assets',{id:'back',criteriaId:'cal',ubicacion:surface,warehouseReceipt:{warehouseId:'obras',at:start},warehouseLastMovement:{kind:'transfer_out',warehouseId:'obras',at:end,location:surface}});
 await put('inventoryStock',{id:'obsolete',itemId:'cal',quantity:99});
 const contents=async warehouse=>{
  const row=(await h.api.stockForQuery(warehouse)).items.find(row=>row.id==='cal');
  assert.equal(row.quantity,row.assets.length);return Array.from(row.assets,asset=>asset.id).sort();
 };
 assert.deepEqual(await contents('plaza'),['averiado','back','devuelto']);
 assert.deepEqual(await contents('obras'),['satellite','trasladado']);
 assert.deepEqual(await contents('production'),[]);
});

test('consulta saldos independientes, catálogo de cada bodega y última copia disponible sin conexión',async()=>{
 const h=await harness(),w=h.ctx.window;
 vm.runInContext(fs.readFileSync('asset-history.js','utf8'),h.ctx);
 h.ctx.navigator={onLine:false};h.ctx.localStorage={getItem:()=>''};
 for(const item of [{id:'c',name:'Clavos'},{id:'epp',name:'Guantes',isEpp:true},{id:'yt',name:'Pin',isYtSpare:true,spareEquipment:'YT 29'}])await h.ctx.put('inventoryCriteria',item);
 await h.ctx.put('inventoryStock',{id:'stock-c',itemId:'c',quantity:13});
 await h.ctx.put('inventoryQuantityAdjustments',{id:['production','c'],warehouse:'production',itemId:'c',quantity:9});
 const rows=async wh=>Object.fromEntries((await h.api.stockForQuery(wh)).items.map(row=>[row.id,row.quantity]));
 assert.deepEqual(await rows('obras'),{c:null});
 assert.deepEqual(await rows('plaza'),{c:13,epp:0,yt:0});
 assert.deepEqual(await rows('production'),{c:9,yt:null});
 h.ctx.navigator.onLine=true;
 w.SKAdminAuth={request:async(action,{warehouse,mode})=>{
  assert.equal(action,'adminWarehouseQuantityV1');assert.equal(mode,'list');assert.equal(warehouse,'desmin');
  return {warehouse,enabled:true,sampledAt:'2026-11-22T13:00:00Z',protocol:'desmin-balances-v1',count:1,rows:[{itemId:'c',quantity:7,updatedAt:'1|7'}]};
 }};
 assert.deepEqual(await rows('desmin'),{c:7});
 h.ctx.navigator.onLine=false;
 const snapshot=await h.api.stockForQuery('desmin');
 assert.equal(snapshot.sampledAt,'2026-11-22T13:00:00Z');assert.equal(snapshot.items[0].quantity,7);
});

test('la consulta de existencias y el conteo de SK Web excluyen la prueba incluso cuando es la única ficha de la clase',async()=>{
 const h=await harness();
 vm.runInContext(fs.readFileSync('asset-history.js','utf8'),h.ctx);
 h.ctx.navigator={onLine:false};h.ctx.localStorage={getItem:()=>''};
 const criterion={id:'sierra',name:'Sierra',isFixedAsset:true};
 const asset={criteriaId:criterion.id,clase:criterion.name,ubicacion:'Bodega de Superficie',estado:'Operativo/a',
  warehouseReceipt:{warehouseId:'plaza',at:'2026-12-10T14:00:00Z'}};
 await h.ctx.put('inventoryCriteria',criterion);
 await h.ctx.put('assets',{...asset,id:'prueba',isTestAsset:true});
 for(const count of [0,1]){
  if(count)await h.ctx.put('assets',{...asset,id:'operativo'});
  const row=(await h.api.stockForQuery('plaza')).items.find(item=>item.id===criterion.id);
  assert.equal(row.quantity,count);
  assert.deepEqual(Array.from(row.assets,a=>a.id),count?['operativo']:[]);
  assert.equal(await h.api.availableFixedQuantity(criterion,'plaza'),count);
 }
});

test('existencias consolidadas separan cero, bodega no aplicable y saldo pendiente sin sumar datos incompletos',async()=>{
 const h=await harness(),{put}=h.ctx;
 h.ctx.navigator={onLine:false};h.ctx.localStorage={getItem:()=>''};
 for(const item of [
  {id:'c',name:'Alambre'},{id:'e',name:'Guantes',isEpp:true},
  {id:'pin',name:'Pin',isYtSpare:true,spareEquipment:'YT 29'},
  {id:'pieza',name:'Pieza',isYtSpare:true,spareEquipment:'Columna 29'},
  {id:'viejo',name:'Retirado',active:false},{id:'cfg',recordType:'formOptions'}
 ])await put('inventoryCriteria',item);
 const tables=['inventoryStock','productionQuantityCache','desminQuantityCache','obrasQuantityCache','selectivosQuantityCache'];
 for(const [index,table] of tables.entries()){
  if(index)await put(table,{id:['snapshot-v1'],sampledAt:'2026-12-17T12:00:00Z',enabled:true});
  await put(table,{id:'c',itemId:'c',quantity:[0.1,0.2,3,4,5][index]});
  await put(table,{id:'pin',itemId:'pin',quantity:[0,9,99,99,99][index]});
  await put(table,{id:'e',itemId:'e',quantity:6});
 }
 await put('inventoryStock',{id:'pieza',itemId:'pieza',quantity:4});
 await put('inventoryQuantityAdjustments',{id:['obras','c'],warehouse:'obras',itemId:'c',quantity:8});
 const result=await h.api.stockMatrixForQuery(),rows=Object.fromEntries(result.items.map(r=>[r.id,r]));
 assert.equal(result.items.length,4);
 assert.deepEqual({...rows.c.quantities},{plaza:0.1,production:0.2,desmin:3,obras:8,selectivos:5});
 assert.equal(rows.c.total,16.3);
 assert.deepEqual({...rows.pin.quantities},{plaza:0,production:9});assert.equal(rows.pin.total,9);
 assert.deepEqual({...rows.e.quantities},{plaza:6});assert.equal(rows.e.total,6);
 assert.deepEqual({...rows.pieza.quantities},{plaza:4,production:null});assert.equal(rows.pieza.total,null);
 assert.deepEqual(Array.from(h.ctx.window.SKSpareGroups.entries(result.items),x=>x.type||x.item.id),['YT 29','Columna 29','c','e']);
});

test('cada activo se cuenta una vez en su bodega actual y el detalle no mezcla custodias',async()=>{
 const h=await harness(),{put}=h.ctx;
 vm.runInContext(fs.readFileSync('asset-history.js','utf8'),h.ctx);
 h.ctx.navigator={onLine:false};h.ctx.localStorage={getItem:()=>''};
 await put('inventoryCriteria',{id:'af',name:'Motosierra',secondaryName:'Sierra',isFixedAsset:true});
 const at='2026-12-04T00:00:00Z';
 const fixture={plaza:'Plaza Blending',production:'Producción',desmin:'Bodega DESMIN',obras:'Bodega de Sostenimiento',selectivos:'Bodega Selectivos'};
 for(const [warehouseId,ubicacion] of Object.entries(fixture)){
  const base={clase:'Sierra',ubicacion,warehouseReceipt:{warehouseId,at}};
  await put('assets',{...base,id:warehouseId});
  await put('assets',{...base,id:warehouseId+'-baja',estado:'Dado/a de baja'});
  await put('assets',{...base,id:warehouseId+'-perdido',estado:'Extraviado'});
  await put('assets',{...base,id:warehouseId+'-prueba',isTestAsset:true});
 }
 await put('assets',{id:'fuera',criteriaId:'af',ubicacion:'Operación',warehouseReceipt:{warehouseId:'plaza',at}});
 const {items:[row]}=await h.api.stockMatrixForQuery();assert.equal(row.total,5);
 for(const id of Object.keys(fixture)){
  assert.equal(row.quantities[id],1);assert.deepEqual(Array.from(row.assetsByWarehouse[id],asset=>asset.id),[id]);
 }
});

test('cada descarga de saldos se reutiliza, se ejecuta en serie y no se consulta el servidor por elemento ni por total',async()=>{
 const h=await harness(),{put,window}=h.ctx;
 h.ctx.navigator={onLine:true};h.ctx.localStorage={getItem:()=>''};
 for(let i=0;i<10;i++)await put('inventoryCriteria',{id:'c'+i,name:'Criterio '+i});
 const requests=[],cache=[];let busy=0,peak=0;
 window.SKAdminAuth={request:async(action,{mode,warehouse})=>{
  assert.equal(action,'adminWarehouseQuantityV1');assert.equal(mode,'list');
  requests.push(warehouse);peak=Math.max(peak,++busy);
  await new Promise(resolve=>setTimeout(resolve,5));busy--;
  return {warehouse,enabled:true,sampledAt:new Date().toISOString(),protocol:warehouse+'-balances-v1',count:1,rows:[{itemId:'c0',quantity:5,updatedAt:'1|5'}]};
 }};
 const load=()=>h.api.stockMatrixForQuery({onCached:snapshot=>cache.push(snapshot.items[0].total)});
 const [one,two]=await Promise.all([load(),load()]);
 assert.deepEqual(cache,[null,null]);assert.equal(peak,1);
 assert.deepEqual(requests,['production','desmin','obras','selectivos']);
 assert.equal(one.items[0].total,20);assert.equal(two.items[0].total,20);
 assert.equal(one.items[1].total,0);
 assert.equal((await load()).items[0].total,20);assert.equal(requests.length,4);
});

test('una bodega sin descarga no se confunde con un cero y las demás conservan sus saldos',async()=>{
 const h=await harness(),{put,window}=h.ctx;
 h.ctx.navigator={onLine:true};h.ctx.localStorage={getItem:()=>''};
 await put('inventoryCriteria',{id:'c',name:'Alambre'});
 await put('inventoryStock',{id:'c',itemId:'c',quantity:12});
 window.SKAdminAuth={request:async(action,{warehouse})=>{
  if(warehouse==='obras')throw Error('Bodega sin conexión');
  return {warehouse,enabled:true,sampledAt:new Date().toISOString(),protocol:warehouse+'-balances-v1',count:0,rows:[]};
 }};
 const {items:[item],warnings}=await h.api.stockMatrixForQuery();
 assert.deepEqual({...item.quantities},{plaza:12,production:0,desmin:0,obras:null,selectivos:0});
 assert.equal(item.total,null);assert.match(warnings.join(' '),/Sostenimiento/);
});

test('un barreno conserva su tamaño en pies al guardar y volver a editar el criterio',async()=>{
 const h=await harness(),fields=h.form.elements;
 await h.api.openKind('common');
 fields.name.value='Barreno de prueba';fields.unit.value='Unidad';
 fields.usesSize.checked=true;h.change('usesSize');
 assert.equal(fields.unidadTamano.disabled,false);
 fields.unidadTamano.value='ft';h.change('unidadTamano');
 fields.tamano.value='5.5';await h.save();
 const [row]=await h.ctx.all('inventoryCriteria');
 assert.equal(row.unit,'Unidad');assert.equal(row.unidadTamano,'ft');assert.equal(row.tamano,5.5);
 assert.equal(row.usesSize,true);assert.equal(row.syncState,'pending');
 await h.api.edit(row.id);assert.equal(fields.usesSize.checked,true);
 assert.equal(fields.unidadTamano.value,'ft');assert.equal(Number(fields.tamano.value),5.5);
 fields.unidadTamano.value='in';h.change('unidadTamano');
 fields.tamano.value='7';await h.save();
 const [updated]=await h.ctx.all('inventoryCriteria');
 assert.equal(updated.id,row.id);assert.equal(updated.tamano,7);assert.equal(updated.unidadTamano,'in');
});

test('configurar pulgadas en una pulidora antigua conserva su ficha pendiente de medición',async()=>{
 const h=await harness(),fields=h.form.elements;
 const criterion={id:'criterio-p4',name:'Pulidora 4″',isFixedAsset:true,unit:'Unidad',usesSerial:true};
 const asset={id:'pulidora-1',clase:'Pulidora',criteriaId:criterion.id,serial:'P-024'};
 await h.ctx.put('inventoryCriteria',criterion);await h.ctx.put('assets',asset);
 await h.api.edit(criterion.id);
 assert.equal(fields.usesSize.checked,true);assert.equal(fields.unidadTamano.value,'in');
 assert.equal(fields.tamano.disabled,true);
 await h.save();
 const [updated]=await h.ctx.all('inventoryCriteria');
 assert.equal(updated.id,criterion.id);assert.equal(updated.usesSize,true);
 assert.equal(updated.unidadTamano,'in');assert.ok(!updated.tamano);
 assert.deepEqual(await h.ctx.all('assets'),[asset]);
});

test('un criterio con Tamaño exige unidad y una medida positiva para un elemento común',async()=>{
 const h=await harness(),fields=h.form.elements;
 await h.api.openKind('common');
 fields.name.value='Barreno de ensayo';fields.unit.value='Unidad';
 fields.usesSize.checked=true;h.change('usesSize');
 for(const [unit,measurement] of [['','4'],['mm','4'],['ft',''],['ft','0'],['ft','-3'],['ft','cinco']]){
  fields.unidadTamano.value=unit;fields.tamano.value=measurement;
  await h.save();assert.deepEqual(await h.ctx.all('inventoryCriteria'),[],unit+' '+measurement);
 }
 fields.unidadTamano.value='ft';fields.tamano.value='4,5';await h.save();
 const [row]=await h.ctx.all('inventoryCriteria');
 assert.equal(row.tamano,4.5);assert.equal(row.unidadTamano,'ft');
 await h.api.edit(row.id);
 fields.usesSize.checked=false;h.change('usesSize');await h.save();
 const [updated]=await h.ctx.all('inventoryCriteria');
 assert.equal(updated.usesSize,false);assert.ok(!updated.unidadTamano);assert.ok(!updated.tamano);
});

test('un cambio de caché permite editar otros datos y conserva las medidas de los criterios',async()=>{
 for(const rules of [undefined,{isColumn:()=>false}]){
  const h=await harness(),fields=h.form.elements;
  h.ctx.window.SKAssetRules=rules;
  const common={id:'barreno',name:'Barreno',unit:'Unidad',usesSize:true,unidadTamano:'ft',tamano:4};
  const fixed={id:'pulidora',name:'Pulidora',unit:'Unidad',isFixedAsset:true,usesSize:true,unidadTamano:'in'};
  await h.ctx.put('inventoryCriteria',common);await h.ctx.put('inventoryCriteria',fixed);
  await h.api.openKind('common');await h.api.render();
  assert.match(h.node('#inventoryItemList').innerHTML,/4 ft/);
  for(const criterion of [fixed,common]){
   await h.api.edit(criterion.id);
   assert.equal(fields.usesSize.disabled,true);assert.equal(fields.unidadTamano.disabled,true);
   assert.equal(fields.tamano.disabled,true);
   fields.secondaryName.value='Alias '+criterion.id;
   await h.save();
   const saved=(await h.ctx.all('inventoryCriteria')).find(row=>row.id===criterion.id);
   assert.equal(saved.secondaryName,'Alias '+criterion.id);
   for(const field of ['usesSize','unidadTamano','tamano'])assert.equal(saved[field],criterion[field]);
  }
  await h.api.edit(common.id);fields.isFixedAsset.checked=true;
  await h.save();
  const saved=(await h.ctx.all('inventoryCriteria')).find(row=>row.id===common.id);
  assert.match(h.status.textContent,/Actualiza la app/);assert.equal(saved.isFixedAsset,false);
  assert.equal(saved.tamano,4);
 }
});
