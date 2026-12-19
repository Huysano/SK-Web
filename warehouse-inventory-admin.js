// Inventarios de bodega
(()=>{
'use strict';
const warehouses={
 plaza:{name:'Plaza Blending',logo:'plaza/icon-volqueta.svg'},
 production:{name:'Producción',logo:'produccion/produccion-perforadora-512.png'},
 desmin:{name:'DESMIN',logo:'desmin/icon-192.png?v=20261212-114858'},
 obras:{name:'Sostenimiento',logo:'obras-civiles/icon-192.png?v=20261212-101602'},
 selectivos:{name:'Selectivos',logo:'selectivos/icon-192.png?v=20261212-182716'}
};
const protocol='warehouse-inventory-v1';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
const format=new Intl.NumberFormat('es-CO',{maximumFractionDigits:9});
const displayDate=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('es-CO',{timeZone:'America/Bogota'}):'—';
const key=(owner,warehouse)=>'sk-warehouse-inventory-v1:'+encodeURIComponent(owner)+':'+warehouse;
const clone=value=>JSON.parse(JSON.stringify(value));
let section,draft,report,history=[],warehouse='plaza',owner='',busy=false,view=0;
let criteria=new Map(),catalog=[],spareGroup='',rootSearch='';
const $=selector=>section.querySelector(selector);
function administrator(){
 window.SKAdminAuth?.requireActive?.();
 if(!window.SKAdminAuth?.isAdmin?.())throw new Error('Solo un administrador puede gestionar inventarios.');
 const username=window.SKAdminAuth.user()?.username;
 if(!username)throw new Error('Inicia sesión en SK Web.');
 return username;
}
function physicalInput(row,input){
 if(input.mode==='difference'&&String(input.raw).trim()!=='')return row.quantity+Number(input.raw);
 return input.raw;
}
function parseCount(row,input){
 if(!input||String(input.raw).trim()===''&&!input.bad)return null;
 const physical=Number(physicalInput(row,input));
 if(input.bad||!Number.isFinite(physical)||physical<0||physical>Number.MAX_SAFE_INTEGER)
  throw new Error('El saldo físico debe estar entre cero y '+Number.MAX_SAFE_INTEGER+'.');
 if(row.integerOnly&&!Number.isSafeInteger(physical))throw new Error('El elemento requiere cantidades enteras.');
 return {physical,difference:physical-row.quantity};
}
function requestRows(value){
 const rows=[];
 for(const row of value.rows){
  let count;
  try{count=parseCount(row,value.values[row.itemId])}catch(error){throw new Error(row.name+': '+error.message)}
  if(count)rows.push({itemId:row.itemId,quantity:count.physical,observedQuantity:row.quantity,stockRevision:row.stockRevision});
 }
 if(!rows.length)throw new Error('Ingresa al menos un conteo.');
 return rows;
}
function prepareRequest(value){
 return value.attempt?clone(value.attempt):{mode:'save',warehouse:value.warehouse,operationId:value.operationId,sampledAt:value.sampledAt,rows:requestRows(value)};
}
function acknowledged(value,result){
 const sent=prepareRequest(value),inventory=result?.inventory;
 return result?.protocol===protocol&&result.warehouse===value.warehouse&&result.operationId===sent.operationId&&
  ['accepted','already-applied'].includes(result.status)&&inventory?.id===sent.operationId&&Array.isArray(inventory.rows)&&
  inventory.rows.length===sent.rows.length&&sent.rows.every(row=>inventory.rows.some(saved=>saved.itemId===row.itemId&&
   Number.isFinite(saved.physical)&&Math.abs(saved.physical-row.quantity)<=1e-9));
}
function store(value){localStorage.setItem(key(value.owner,value.warehouse),JSON.stringify(value))}
function restore(username,target){
 const text=localStorage.getItem(key(username,target));
 if(!text)return null;
 const value=JSON.parse(text);
 if(value.owner!==username||value.warehouse!==target||value.protocol!==protocol||!Array.isArray(value.rows)||!value.values||!value.operationId)
  throw new Error('No se pudo leer el borrador guardado.');
 // Las diferencias de borradores anteriores se calcularon sobre el saldo de esa captura.
 for(const row of value.rows){
  const input=value.values[row.itemId];
  if(input?.mode!=='difference')continue;
  input.raw=String(physicalInput(row,input));
  input.mode='physical';
 }
 value.mode='physical';
 return value;
}
function message(text){$('#warehouseInventoryStatus').textContent=text||''}
function hasValues(value=draft){return value&&Object.values(value.values).some(input=>input.bad||String(input.raw).trim()!=='')}
function current(version,username,target){return view===version&&owner===username&&warehouse===target&&window.SKAdminAuth?.user?.()?.username===username}
function showWarehouseOptions(show){
 const trigger=$('#warehouseInventoryWarehouse'),options=$('#warehouseInventoryOptions');
 trigger.setAttribute('aria-expanded',String(show));
 options.hidden=!show;
 if(show)options.querySelector('[aria-pressed="true"]').focus();
}
function renderWarehouse(){
 const {name,logo}=warehouses[warehouse];
 $('#warehouseInventoryName').textContent=name;
 $('#warehouseInventoryWarehouse img').setAttribute('src',logo);
 for(const button of $('#warehouseInventoryOptions').children){
  button.setAttribute('aria-pressed',String(button.dataset.warehouse===warehouse));
 }
}
function bindWarehousePicker(){
 const picker=$('.warehouseInventoryPicker'),trigger=$('#warehouseInventoryWarehouse'),options=$('#warehouseInventoryOptions');
 trigger.onclick=()=>{if(!busy)showWarehouseOptions(options.hidden)};
 options.onclick=event=>{
  const button=event.target.closest('button[data-warehouse]');
  if(!button||busy)return;
  trigger.focus();
  showWarehouseOptions(false);
  if(button.dataset.warehouse!==warehouse)open({warehouse:button.dataset.warehouse});
 };
 picker.addEventListener('keydown',event=>{
  if(busy)return;
  if(event.key==='Escape'&&!options.hidden){
   event.preventDefault();trigger.focus();showWarehouseOptions(false);
  }else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
   if(options.hidden){
    if(event.key==='Home'||event.key==='End')return;
    event.preventDefault();showWarehouseOptions(true);return;
   }
   event.preventDefault();
   const buttons=Array.from(options.children),index=buttons.indexOf(document.activeElement);
   const next={Home:0,End:buttons.length-1,ArrowDown:(index+1)%buttons.length,ArrowUp:(index-1+buttons.length)%buttons.length};
   buttons[next[event.key]].focus();
  }
 });
 const closeOutside=event=>{if(!options.hidden&&!picker.contains(event.target))showWarehouseOptions(false)};
 document.addEventListener('focusin',closeOutside);
 document.addEventListener('pointerdown',closeOutside);
 renderWarehouse();
}
function mount(){
 if(section)return;
 section=document.createElement('section');section.id='warehouseInventory';section.className='view';
 section.innerHTML=`<div class="sectionHead"><h2>Inventario de bodega</h2></div>
  <div class="warehouseInventoryToolbar">
   <div class="warehouseInventoryPicker">
    <label id="warehouseInventoryLabel" for="warehouseInventoryWarehouse">Bodega</label>
    <button type="button" id="warehouseInventoryWarehouse" aria-labelledby="warehouseInventoryLabel warehouseInventoryName" aria-controls="warehouseInventoryOptions" aria-expanded="false">
     <img alt=""><span id="warehouseInventoryName"></span>
    </button>
    <div id="warehouseInventoryOptions" role="group" aria-labelledby="warehouseInventoryLabel" hidden>
     ${Object.entries(warehouses).map(([id,{name,logo}])=>`<button type="button" data-warehouse="${id}"><img src="${logo}" alt=""><span>${name}</span></button>`).join('')}
    </div>
   </div>
   <label><span id="warehouseInventorySearchLabel">Filtrar elemento a inventariar</span><input id="warehouseInventorySearch" type="search" placeholder="Buscar elemento" autocomplete="off"></label>
  </div>
  <div class="warehouseInventoryActions">
   <button type="button" id="warehouseInventoryRefresh">Actualizar saldos</button>
   <div class="warehouseInventoryClearGroup">
    <button type="button" id="warehouseInventoryClear">Limpiar conteo</button>
    <button type="button" id="warehouseInventoryClearInfo" aria-label="Información sobre Limpiar conteo" aria-haspopup="dialog" aria-controls="warehouseInventoryClearInfoDialog"><span aria-hidden="true">ⓘ</span></button>
   </div>
   <button type="button" id="warehouseInventoryHistory">Historial</button>
   <button type="button" id="warehouseInventoryBack" hidden>Volver al conteo</button>
  </div>
  <dialog id="warehouseInventoryClearInfoDialog" aria-labelledby="warehouseInventoryClearTitle" aria-describedby="warehouseInventoryClearText">
   <h3 id="warehouseInventoryClearTitle">¿Qué hace cada botón?</h3>
   <div id="warehouseInventoryClearText">
    <p><strong>Limpiar conteo</strong> sirve para empezar de nuevo. Si confirmas, borra todo lo que digitaste en este equipo para el conteo actual de la bodega <span id="warehouseInventoryClearName"></span>. Los saldos y los inventarios guardados se conservan.</p>
    <p><strong>Actualizar saldos</strong> trae los saldos más recientes y recalcula las diferencias. Conservas las cantidades que digitaste y puedes seguir contando.</p>
    <p><strong>Guardar inventario</strong> termina el conteo. Cada elemento que contaste queda con la cantidad física que digitaste. Los que dejaste en blanco conservan su saldo.</p>
   </div>
   <button type="button" autofocus>Entendido</button>
  </dialog>
  <p id="warehouseInventoryStamp" class="warehouseInventoryStamp"></p>
  <label id="warehouseInventoryHistoryLabel" hidden>Inventario guardado<select id="warehouseInventoryHistorySelect"><option value="">Selecciona un inventario</option></select></label>
  <p id="warehouseInventorySummary" role="status"></p>
  <div class="warehouseInventoryFolderPath" hidden>
   <button type="button" id="warehouseInventoryCatalogBack">‹ Todos los elementos</button>
   <strong id="warehouseInventoryFolderName"></strong>
  </div>
  <div class="warehouseInventoryTable"><table><thead><tr><th scope="col">Elemento</th><th scope="col">Saldo del sistema</th><th scope="col">Cantidad física</th><th scope="col">Diferencia</th></tr></thead><tbody id="warehouseInventoryRows"></tbody></table></div>
  <div class="warehouseInventoryActions"><button type="button" id="warehouseInventorySave">Guardar inventario</button></div>
  <p id="warehouseInventoryStatus" class="status" role="status" aria-live="polite"></p>`;
 document.querySelector('main').append(section);
 bindWarehousePicker();
 $('#warehouseInventorySearch').oninput=renderRows;
 $('#warehouseInventoryCatalogBack').onclick=()=>{
  const previous=spareGroup;
  spareGroup='';$('#warehouseInventorySearch').value=rootSearch;renderRows();
  $('#warehouseInventoryRows').querySelector(`[data-spare-group="${previous}"]`)?.focus();
 };
 $('#warehouseInventoryRows').addEventListener('click',event=>{
  const folder=event.target.closest('[data-spare-group]'),search=$('#warehouseInventorySearch');
  if(folder){
   rootSearch=search.value;spareGroup=folder.dataset.spareGroup;
   const parts=window.SKSpareGroups.parts(catalog,spareGroup),matches=matchingParts(parts,rootSearch);
   search.value=matches.length>0&&matches.length<parts.length?rootSearch:'';
   renderRows();search.focus();
  }else if(event.target.closest('[data-select-count]')){
   event.target.closest('tr').querySelector('[data-count-item]:enabled')?.focus();
  }
 });
 $('#warehouseInventoryRefresh').onclick=()=>loadSnapshot(true);
 $('#warehouseInventoryClear').onclick=clear;
 const clearInfo=$('#warehouseInventoryClearInfo'),clearDialog=$('#warehouseInventoryClearInfoDialog');
 clearInfo.onclick=()=>{
  $('#warehouseInventoryClearName').textContent=warehouses[warehouse].name;
  clearDialog.showModal();
 };
 clearDialog.querySelector('button').onclick=()=>clearDialog.close();
 clearDialog.addEventListener('close',()=>clearInfo.focus());
 $('#warehouseInventorySave').onclick=save;
 $('#warehouseInventoryHistory').onclick=()=>loadHistory();
 $('#warehouseInventoryHistorySelect').onchange=()=>loadHistory($('#warehouseInventoryHistorySelect').value);
 $('#warehouseInventoryBack').onclick=()=>{report=null;resetCatalog();$('#warehouseInventoryHistoryLabel').hidden=true;render();message('')};
 $('#warehouseInventoryRows').addEventListener('input',inputCount);
 for(const event of ['online','offline'])window.addEventListener(event,controls);
}
function controls(){
 if(!section)return;
 const pending=Boolean(draft?.attempt),editable=!busy&&!pending&&!report&&window.SKAdminAuth?.isAdmin?.();
 $('#warehouseInventoryWarehouse').setAttribute('aria-disabled',String(busy));
 $('#warehouseInventoryRefresh').disabled=busy||pending||!navigator.onLine;
 $('#warehouseInventoryClear').disabled=!editable||!hasValues();
 $('#warehouseInventoryHistory').disabled=busy||!navigator.onLine;
 $('#warehouseInventoryHistorySelect').disabled=busy;
 $('#warehouseInventorySave').hidden=Boolean(report);
 $('#warehouseInventorySave').disabled=busy||!draft||!navigator.onLine||!window.SKAdminAuth?.isAdmin?.();
 $('#warehouseInventorySave').textContent=busy?'Guardando…':pending?'Confirmar guardado':'Guardar inventario';
 $('#warehouseInventoryBack').hidden=!report&&$('#warehouseInventoryHistoryLabel').hidden;
 section.querySelectorAll('[data-count-item]').forEach(input=>{input.disabled=!editable});
}
function summary(){
 let counted=0,differences=0,invalid=0;
 for(const row of draft?.rows||[]){try{const count=parseCount(row,draft.values[row.itemId]);if(count){counted++;if(Math.abs(count.difference)>1e-9)differences++}}catch{invalid++}}
 $('#warehouseInventorySummary').textContent=report?report.rows.length+' elementos · '+report.rows.filter(row=>Math.abs(row.difference)>1e-9).length+' con diferencias':
  counted+' contados · '+differences+' con diferencias'+(invalid?' · '+invalid+' por revisar':'');
 controls();
}
function resetCatalog(){
 spareGroup='';rootSearch='';$('#warehouseInventorySearch').value='';
}
function indexCatalog(){
 const grouped=warehouse==='plaza'||warehouse==='production';
 catalog=(draft?.rows||[]).filter(row=>grouped||!row.spareEquipment).map(row=>{
  const item=criteria.get(row.itemId)||{};
  const entry={...item,...row,isYtSpare:Boolean(row.spareEquipment),active:true,deleted:false};
  if(entry.isYtSpare){
   const legacy=String(row.name).match(/[íi]tem\s+([^\s·–—]+?)\s*[-·–—]\s*(.+)$/i);
   entry.spareItemNumber=entry.spareItemNumber||legacy?.[1]||'';
   entry.spareItemName=entry.spareItemName||legacy?.[2]||row.name;
  }
  return entry;
 });
}
function matchesStockField(row,query){
 return norm(row.itemId).includes(norm(query))||norm(row.unit).includes(norm(query));
}
function matchingParts(parts,query){
 return parts.filter(item=>window.SKSpareGroups.matches(item,query)||matchesStockField(item,query));
}
function catalogEntries(query){
 if(report)return report.rows.filter(row=>norm(row.name).includes(norm(query))||matchesStockField(row,query)).map(item=>({item}));
 const groups=window.SKSpareGroups;
 if(spareGroup)return matchingParts(groups.parts(catalog,spareGroup),query).map(item=>({item}));
 const entries=groups.entries(catalog,query);
 if(!query)return entries;
 const extra=catalog.filter(row=>matchesStockField(row,query));
 if(!extra.length)return entries;
 const matches=new Set([...entries.map(entry=>entry.item||entry.type),...extra.map(item=>groups.key(item)||item)]);
 return groups.entries(catalog).filter(entry=>matches.has(entry.item||entry.type));
}
function renderRows(){
 const groups=window.SKSpareGroups,inside=Boolean(spareGroup&&!report);
 $('.warehouseInventoryFolderPath').hidden=!inside;
 $('#warehouseInventoryFolderName').textContent=inside?groups.groupName(spareGroup):'';
 $('#warehouseInventorySearchLabel').textContent=report?'Filtrar elementos del inventario':inside?'Filtrar repuesto a inventariar':'Filtrar elemento a inventariar';
 const search=$('#warehouseInventorySearch');
 search.placeholder=inside?'Ítem, código o nombre':'Buscar elemento';
 $('#warehouseInventoryRows').innerHTML=catalogEntries(search.value.trim()).map(({type,label,item:row})=>{
  if(type)return `<tr class="warehouseInventoryFolder"><th scope="row" colspan="4"><button type="button" data-spare-group="${esc(type)}"><span aria-hidden="true">📂</span> ${esc(label)}</button></th></tr>`;
  let count,error='',raw='';
  if(report)count={physical:row.physical,difference:row.difference};
  else{
   const input=draft.values[row.itemId];
   try{count=parseCount(row,input)}catch(e){error=e.message}
   raw=input?.raw??'';
  }
  const output=value=>value==null?'—':format.format(value);
  const errorId='warehouseInventoryCountError-'+encodeURIComponent(row.itemId);
  const field=`<input type="number" inputmode="${row.integerOnly?'numeric':'decimal'}" step="${row.integerOnly?'1':'any'}" min="0" value="${esc(raw)}" data-count-item="${esc(row.itemId)}" aria-label="Cantidad física de ${esc(row.name)}" aria-describedby="${errorId}" aria-invalid="${Boolean(error)}">`;
  const name=groups.itemBadges(criteria.get(row.itemId)||row)+esc(inside?groups.partName(row):row.name);
  const title=report||draft?.attempt?name:`<button type="button" data-select-count aria-label="Contar ${esc(row.name)}">${name}</button>`;
  return `<tr data-inventory-item="${esc(row.itemId)}"><th scope="row">${title}${row.unit?`<small>${esc(row.unit)}</small>`:''}<small data-count-error id="${errorId}">${esc(error)}</small></th>
   <td>${output(report?row.expected:row.quantity)}</td><td data-count-physical>${report?output(count?.physical):field}</td>
   <td data-count-difference>${output(count?.difference)}</td></tr>`;
 }).join('')||'<tr><td colspan="4">No hay elementos para mostrar.</td></tr>';
 summary();
}
function render(){
 renderWarehouse();
 $('#warehouseInventoryStamp').textContent=report?'Inventario · '+displayDate(report.recordedAt)+' · '+(report.recordedByName||''):
  draft?'Saldos de referencia · '+displayDate(draft.sampledAt)+(draft.attempt?' · Guardado por confirmar':hasValues()?' · Borrador local':''):'';
 renderRows();
}
function inputCount(event){
 const input=event.target.closest('[data-count-item]');
 if(!input||!draft||draft.attempt||busy||report)return;
 try{if(administrator()!==owner)return}catch(error){message(error.message);controls();return}
 const row=draft.rows.find(row=>row.itemId===input.dataset.countItem);
 if(!row)return;
 draft.values[row.itemId]={raw:input.value,bad:input.validity.badInput,mode:'physical'};
 const tr=input.closest('tr'),difference=tr.querySelector('[data-count-difference]');
 let error='';
 try{const count=parseCount(row,draft.values[row.itemId]);difference.textContent=count?format.format(count.difference):'—'}
 catch(e){difference.textContent='—';error=e.message}
 input.setAttribute('aria-invalid',String(Boolean(error)));tr.querySelector('[data-count-error]').textContent=error;
 try{store(draft);message('Borrador guardado en este equipo.')}catch(error){message('No se pudo guardar el borrador: '+error.message)}
 summary();
}
async function open(options={}){
 mount();
 if(busy)return;
 showWarehouseOptions(false);
 const version=++view;
 try{
  owner=administrator();warehouse=Object.hasOwn(warehouses,options.warehouse)?options.warehouse:warehouse;
  draft=null;report=null;history=[];catalog=[];criteria=new Map();resetCatalog();
  $('#warehouseInventoryHistoryLabel').hidden=true;
  if(typeof all==='function'){
   busy=true;render();message('');
   try{criteria=new Map((await all('inventoryCriteria')).map(item=>[item.id,item]))}
   catch{/* Los saldos incluyen los nombres necesarios para contar sin el catálogo local. */}
   finally{busy=false}
   if(!current(version,owner,warehouse)){controls();return}
  }
  draft=restore(owner,warehouse);indexCatalog();
  render();message(draft?.attempt?'El guardado necesita confirmación.':draft&&hasValues()?'Borrador recuperado.':'');
  if(!draft&&navigator.onLine)await loadSnapshot(false);
  else if(!draft)message('Conéctate para consultar los saldos.');
 }catch(error){draft=null;report=null;history=[];catalog=[];owner='';resetCatalog();render();message(error.message);controls()}
}
async function loadSnapshot(review=false){
 if(busy||draft?.attempt)return;
 const version=view,username=owner,target=warehouse;
 try{
  if(administrator()!==username)return;
  if(!navigator.onLine)throw new Error('Conéctate para consultar los saldos.');
  if(review&&hasValues()&&!window.confirm('¿Actualizar los saldos y conservar el conteo para revisión?'))return;
  busy=true;controls();message('Consultando saldos…');
  const snapshot=await window.SKAdminAuth.request('adminWarehouseInventoryV1',{mode:'get',warehouse:target});
  if(!current(version,username,target))return;
  if(snapshot.protocol!==protocol||snapshot.warehouse!==target||!Array.isArray(snapshot.rows)||!Number.isFinite(Date.parse(snapshot.sampledAt)))
   throw new Error('Actualiza el servicio central para gestionar inventarios.');
  const ids=new Set();
  for(const row of snapshot.rows){
   if(!row.itemId||ids.has(row.itemId)||!Number.isFinite(row.quantity)||typeof row.stockRevision!=='string')throw new Error('El servicio devolvió un saldo sin confirmar.');
   ids.add(row.itemId);
  }
  if(review&&draft){
   const missing=draft.rows.filter(row=>{
    const input=draft.values[row.itemId];
    return !ids.has(row.itemId)&&input&&(input.bad||String(input.raw).trim()!=='');
   });
   if(missing.length)throw new Error('El catálogo cambió. Revisa o limpia el conteo de: '+missing.map(row=>row.name).join(', ')+'. El borrador se conserva.');
  }
  const values={};
  if(review&&draft)for(const row of draft.rows){
   if(!ids.has(row.itemId))continue;
   try{const count=parseCount(row,draft.values[row.itemId]);if(count)values[row.itemId]={raw:String(count.physical),mode:'physical',bad:false}}catch{values[row.itemId]=draft.values[row.itemId]}
  }
  const next={protocol,owner:username,warehouse:target,sampledAt:snapshot.sampledAt,rows:snapshot.rows,values,mode:'physical',operationId:crypto.randomUUID()};
  store(next);draft=next;report=null;history=snapshot.history||[];indexCatalog();
  if(spareGroup&&!window.SKSpareGroups.parts(catalog,spareGroup).length)resetCatalog();
  $('#warehouseInventoryHistoryLabel').hidden=true;
  render();message(hasValues()?'Saldos actualizados. Revisa las diferencias antes de guardar.':'');
 }catch(error){if(current(version,username,target))message(error.message)}
 finally{busy=false;if(current(version,username,target)){render();controls()}}
}
function clear(){
 if(busy||draft?.attempt||!draft)return;
 try{
  if(administrator()!==owner)return;
  if(hasValues()&&!window.confirm('¿Limpiar el conteo de esta bodega?'))return;
  const next={...draft,values:{},operationId:crypto.randomUUID()};store(next);draft=next;render();message('');
 }catch(error){message(error.message)}
}
async function save(){
 if(busy||!draft||report)return;
 const version=view,username=owner,target=warehouse,saved=draft;
 try{
  if(administrator()!==username)return;
  if(!navigator.onLine)throw new Error('Conéctate para guardar el inventario.');
  const payload=prepareRequest(saved);
  if(saved.attempt)store(saved);
  else{
   saved.attempt=payload;
   try{store(saved)}catch(error){delete saved.attempt;throw error}
  }
  busy=true;controls();message('Guardando inventario…');
  const result=await window.SKAdminAuth.request('adminWarehouseInventoryV1',payload);
  if(!acknowledged(saved,result))throw new Error('No se recibió la confirmación del inventario. Reintenta el guardado.');
  localStorage.removeItem(key(username,target));
  if(current(version,username,target)){
   report=result.inventory;draft=null;catalog=[];resetCatalog();render();message('Inventario confirmado.');
   $('#warehouseInventoryHistoryLabel').hidden=true;
  }
  window.dispatchEvent(new Event('skweb-inventory-refresh'));
  window.skSyncApi?.schedule?.(100);
 }catch(error){
  const rejected=/cantidad cambió en la base central|revisión.*cambi|criterio no permite|existencia fue retirada|requiere una cantidad entera|rol.*Administrador|solo un administrador|Solicitud no válida/i.test(error.message);
  if(rejected){delete saved.attempt;saved.operationId=crypto.randomUUID();try{store(saved)}catch{}}
  if(current(version,username,target))message(error.message+(rejected?' Revisa los saldos y el conteo.':' El borrador se conserva.'));
 }finally{busy=false;if(current(version,username,target)){render();controls()}}
}
async function loadHistory(id=''){
 if(busy)return;
 const version=view,username=owner,target=warehouse;
 try{
  if(administrator()!==username)return;
  if(window.SKHistoryClient)return await window.SKHistoryClient.open({warehouse:target,series:['warehouseInventories'],...(id?{id}:{}),title:'Historial de inventarios'});
  if(!navigator.onLine)throw new Error('Conéctate para consultar el historial.');
  busy=true;controls();message('Consultando inventarios…');
  const result=await window.SKAdminAuth.request('adminWarehouseInventoryV1',{mode:'history',warehouse:target,...(id?{id}:{})});
  if(!current(version,username,target))return;
  if(result.protocol!==protocol||result.warehouse!==target||!Array.isArray(result.history))throw new Error('No se recibió el historial.');
  history=result.history;
  $('#warehouseInventoryHistorySelect').innerHTML='<option value="">Selecciona un inventario</option>'+history.map(row=>
   `<option value="${esc(row.id)}">${esc(displayDate(row.recordedAt)+' · '+(row.recordedByName||''))}</option>`).join('');
  $('#warehouseInventoryHistorySelect').value=id;
  $('#warehouseInventoryHistoryLabel').hidden=false;
  report=result.inventory||null;if(report)resetCatalog();render();message(history.length?'':'No hay inventarios guardados.');
 }catch(error){if(current(version,username,target))message(error.message)}
 finally{busy=false;controls()}
}
window.SKWarehouseInventory={mount,open,warehouses};
})();
