// Catálogo de formatos: consulta con sesión válida y edición exclusiva del maestro.
(()=>{
 'use strict';
 const CACHE_PREFIX='sk-admin-formats:v1:';
 const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
 function validUrl(value){
  if(typeof value!=='string'||!value||value.length>2048||!/^https?:\/\//i.test(value)||/[\s\\<>"`\u0000-\u001f\u007f]/.test(value))return false;
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&Boolean(url.hostname)&&!url.username&&!url.password;}catch{return false;}
 }
 function fieldsError(name,url){
  if(!name||!name.trim())return 'Escribe el nombre del formato.';
  if(name.length>150)return 'El nombre del formato admite hasta 150 caracteres.';
  if(!url)return 'Escribe el enlace del formato.';
  if(!validUrl(url))return 'Escribe un enlace completo http:// o https://, sin espacios ni credenciales y de hasta 2048 caracteres.';
  return '';
 }
 function catalogFrom(value){
  if(!value||!Array.isArray(value.formats))throw new Error('El servicio no confirmó la lista de formatos. Reintenta la consulta.');
  const ids=new Set();
  const formats=value.formats.map(row=>{
   if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id)||typeof row.name!=='string'||fieldsError(row.name,row.url)||typeof row.updatedAt!=='string'||!row.updatedAt)throw new Error('La lista de formatos está incompleta. Reintenta la consulta.');
   ids.add(row.id);
   return {id:row.id,name:row.name,url:row.url,createdAt:typeof row.createdAt==='string'?row.createdAt:'',updatedAt:row.updatedAt};
  });
  return {formats,updatedAt:typeof value.updatedAt==='string'?value.updatedAt:''};
 }
 function operationFor(previous,action,body){
  const signature=JSON.stringify([action,body.id,body.name??'',body.url??'',body.baseRevision]);
  return previous?.signature===signature?previous:{signature,operationId:newId('FMTOP-')};
 }
 function newId(prefix){
  if(window.crypto?.randomUUID)return prefix+window.crypto.randomUUID();
  const bytes=new Uint8Array(16);window.crypto.getRandomValues(bytes);
  return prefix+Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
 }
 const button=document.getElementById('adminFormatsOpen');
 if(!button)return;
 let context=null,dialog=null,ui=null,formats=[],loaded=false,savedAt='',draft=null;
 let viewVersion=0,readVersion=0,draftVersion=0,reading=null,writing=null,sessionTimer=null;
 let deleteOperation=null,managing=false,returnToRegister=false;
 function access(){
  const auth=window.SKAdminAuth;
  if(!auth?.ready?.())return null;
  const api=String(window.SK_SYNC_CONFIG?.apiUrl||'').trim(),user=auth.user?.(),token=auth.token?.();
  if(!api||!user||!token)return null;
  const owner=auth.isOwner()===true&&user.role==='owner';
  return {auth,api,key:JSON.stringify([api,token,user.username,user.role,owner]),owner};
 }
 function syncAccess(){
  const next=access();
  button.disabled=!next;
  if(next?.key!==context?.key){
   viewVersion++;readVersion++;reading=null;writing=null;
   context=next;formats=[];loaded=false;savedAt='';draft=null;draftVersion++;deleteOperation=null;managing=false;returnToRegister=false;
   // Una respuesta de la sesión anterior no puede abrir el modal ni poblar su caché.
   if(dialog?.open)dialog.close();
   stopSessionTimer();
   if(ui){ui.search.value='';ui.list.replaceChildren();ui.form.reset();ui.editorStatus.textContent='';ui.listStatus.textContent='';renderEditor();renderControls();}
  }
  return next;
 }
 function cacheKey(api){return CACHE_PREFIX+encodeURIComponent(api);}
 function readCache(){
  if(!context)return;
  try{
   const cached=JSON.parse(localStorage.getItem(cacheKey(context.api))||'null');
   if(cached?.version!==1)return;
   const catalog=catalogFrom(cached);formats=catalog.formats;loaded=true;savedAt=typeof cached.savedAt==='string'?cached.savedAt:'';
  }catch{/* Un caché inválido no sustituye la confirmación del servidor. */}
 }
 function acceptCatalog(result){
  const catalog=catalogFrom(result);
  formats=catalog.formats;loaded=true;savedAt=new Date().toISOString();
  try{localStorage.setItem(cacheKey(context.api),JSON.stringify({version:1,...catalog,savedAt}));}catch{/* La consulta sigue disponible aunque el dispositivo no permita guardar caché. */}
  renderList();
 }
 function setStatus(target,message,state=''){target.textContent=message;target.dataset.state=state;}
 function canManage(){return managing&&Boolean(context?.owner);}
 function live(ticket,{editor=false}={}){
  const current=syncAccess();
  return Boolean(current&&dialog?.open&&ticket.key===current.key&&ticket.view===viewVersion&&(!editor||canManage()&&ticket.draftVersion===draftVersion));
 }
 function stopSessionTimer(){if(sessionTimer!==null){clearInterval(sessionTimer);sessionTimer=null;}}
 function renderControls(){
  if(!ui)return;
  const owner=canManage(),busy=Boolean(writing&&writing.key===context?.key),offline=navigator.onLine===false;
  ui.title.textContent=managing?'REGISTRO DE FORMATOS':'FORMATOS';
  ui.add.hidden=!owner;ui.add.disabled=busy||offline;
  ui.refresh.disabled=Boolean(reading)||busy||offline;
  ui.form.hidden=!owner||!draft;
  dialog.dataset.editing=String(owner&&Boolean(draft));
  ui.name.disabled=busy;ui.url.disabled=busy;
  ui.save.disabled=busy||offline||!owner;ui.cancel.disabled=busy;
  ui.form.setAttribute('aria-busy',String(busy));
  for(const action of ui.list.querySelectorAll('[data-format-action]')){action.hidden=!owner;action.disabled=busy||offline;}
 }
 function renderMetadata(){
  if(!ui)return;
  let last='';
  if(savedAt&&!Number.isNaN(Date.parse(savedAt)))last=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(savedAt));
  ui.meta.textContent=navigator.onLine===false?(loaded?'Sin conexión · lista guardada'+(last?' el '+last:'')+'.':'Sin conexión. No hay una lista guardada en este dispositivo.'):(last?'Última consulta: '+last+'.':'');
 }
 function renderList(){
  if(!ui)return;
  const words=normalize(ui.search.value).split(/\s+/).filter(Boolean);
  const rows=formats.filter(row=>words.every(word=>normalize(row.name).includes(word))).sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
  ui.list.replaceChildren();
  for(const row of rows){
   const item=document.createElement('li');item.className='adminFormatRow';
   const link=document.createElement('a');link.href=row.url;link.target='_blank';link.rel='noopener noreferrer';link.className='adminFormatLink';link.dataset.formatId=row.id;
   const name=document.createElement('span');name.textContent=row.name;
   const icon=document.createElement('span');icon.className='adminFormatExternal';icon.textContent='↗';icon.setAttribute('aria-hidden','true');
   link.append(name,icon);item.append(link);
   if(canManage()){
    const actions=document.createElement('div');actions.className='adminFormatsRowActions';
    for(const [action,label] of [['edit','Editar'],['delete','Retirar']]){
     const control=document.createElement('button');control.type='button';control.dataset.formatAction=action;control.dataset.formatId=row.id;control.textContent=label;control.setAttribute('aria-label',label+' '+row.name);actions.append(control);
    }
    item.append(actions);
   }
   ui.list.append(item);
  }
  ui.empty.hidden=rows.length>0;
  ui.empty.textContent=!loaded?(navigator.onLine===false?'Conéctate para consultar los formatos por primera vez.':'Cargando formatos…'):words.length?'No hay formatos que coincidan con tu búsqueda.':'Todavía no hay formatos registrados.';
  ui.count.textContent=loaded?rows.length+' '+(rows.length===1?'formato':'formatos')+(words.length?' encontrados':''):'';
  renderMetadata();renderControls();
 }
 function renderEditor(){
  if(!ui)return;
  ui.form.hidden=!canManage()||!draft;
  if(draft){ui.name.value=draft.name;ui.url.value=draft.url;ui.editorTitle.textContent=draft.baseRevision?'EDITAR FORMATO':'REGISTRAR FORMATO';ui.save.textContent=draft.baseRevision?'GUARDAR CAMBIOS':'GUARDAR FORMATO';}
  else ui.form.reset();
  renderControls();
 }
 function dirtyDraft(){return Boolean(draft&&(draft.name!==draft.initialName||draft.url!==draft.initialUrl));}
 function edit(row){
  if(!syncAccess()?.owner||!managing||writing||navigator.onLine===false)return;
  if(dirtyDraft()&&!window.confirm('Tienes un borrador sin guardar. ¿Descartarlo y continuar?'))return;
  draft={id:row?.id||newId('FMT-'),name:row?.name||'',url:row?.url||'',initialName:row?.name||'',initialUrl:row?.url||'',baseRevision:row?.updatedAt||'',operation:null};
  draftVersion++;setStatus(ui.editorStatus,'');renderEditor();ui.name.focus();
 }
 function changed(){
  if(!canManage()||!draft)return;
  draft.name=ui.name.value;draft.url=ui.url.value;draftVersion++;
  ui.name.setCustomValidity('');ui.url.setCustomValidity('');
 }
 function clearDraft(){draft=null;draftVersion++;setStatus(ui.editorStatus,'');renderEditor();}
 async function refresh(){
  const current=syncAccess();
  if(!current||!dialog?.open||writing||reading)return;
  if(navigator.onLine===false){renderList();return;}
  const ticket={key:current.key,view:viewVersion,serial:++readVersion};reading=ticket;
  setStatus(ui.listStatus,'Actualizando formatos…');renderControls();
  try{
   const result=await current.auth.request('adminFormatsListV1');
   if(!live(ticket)||ticket.serial!==readVersion)return;
   acceptCatalog(result);setStatus(ui.listStatus,'');
  }catch(error){
   if(!live(ticket)||ticket.serial!==readVersion)return;
   setStatus(ui.listStatus,(error?.message||'No se pudo consultar la lista.')+(loaded?' Se conserva la última lista guardada.':''),'error');
   if(!loaded){ui.empty.hidden=false;ui.empty.textContent='No se pudo cargar la lista de formatos.';}
  }finally{if(reading===ticket){reading=null;renderControls();}}
 }
 async function save(event){
  event.preventDefault();
  const current=syncAccess();
  if(!current?.owner||!managing||!dialog?.open||!draft||writing)return;
  if(navigator.onLine===false){setStatus(ui.editorStatus,'Conéctate para guardar. El borrador se conserva.','error');return;}
  const name=ui.name.value.trim(),url=ui.url.value.trim(),error=fieldsError(name,url);
  if(error){setStatus(ui.editorStatus,error,'error');(name&&name.length<=150?ui.url:ui.name).focus();return;}
  const body={id:draft.id,name,url,baseRevision:draft.baseRevision};
  draft.operation=operationFor(draft.operation,'save',body);body.operationId=draft.operation.operationId;
  const ticket={key:current.key,view:viewVersion,draftVersion,action:'save',operationId:body.operationId};writing=ticket;readVersion++;reading=null;
  setStatus(ui.editorStatus,'Guardando formato…');renderControls();
  try{
   const result=await current.auth.request('adminFormatsSaveV1',body);
   if(!live(ticket,{editor:true}))return;
   acceptCatalog(result);const edited=Boolean(draft.baseRevision);clearDraft();setStatus(ui.listStatus,edited?'Cambios guardados.':'Formato registrado.','success');ui.search.focus();
  }catch(error){
   if(live(ticket,{editor:true}))setStatus(ui.editorStatus,(error?.message||'No se pudo guardar el formato.')+' El borrador se conserva.','error');
  }finally{
   if(writing===ticket){
    writing=null;
    if(context?.key===ticket.key&&dialog?.open&&ticket.view!==viewVersion&&draft?.operation?.operationId===ticket.operationId&&ticket.draftVersion===draftVersion)setStatus(ui.editorStatus,'El borrador se conserva. Reintenta guardar para confirmar el resultado.');
    renderControls();
   }
  }
 }
 async function remove(row){
  const current=syncAccess();
  if(!current?.owner||!managing||!dialog?.open||writing||navigator.onLine===false)return;
  if(!window.confirm('¿Retirar «'+row.name+'» de Formatos? El archivo del enlace se conserva.'))return;
  // La confirmación puede haber quedado abierta mientras cambiaba la sesión.
  if(syncAccess()?.key!==current.key||!canManage())return;
  const body={id:row.id,baseRevision:row.updatedAt};deleteOperation=operationFor(deleteOperation,'delete',body);body.operationId=deleteOperation.operationId;
  const ticket={key:current.key,view:viewVersion,draftVersion,action:'delete'};writing=ticket;readVersion++;reading=null;
  setStatus(ui.listStatus,'Retirando formato…');renderControls();
  try{
   const result=await current.auth.request('adminFormatsDeleteV1',body);
   if(!live(ticket,{editor:true}))return;
   acceptCatalog(result);deleteOperation=null;if(draft?.id===row.id)clearDraft();setStatus(ui.listStatus,'Formato retirado.','success');ui.search.focus();
  }catch(error){
   if(live(ticket,{editor:true}))setStatus(ui.listStatus,(error?.message||'No se pudo retirar el formato.')+' La lista y el borrador se conservan.','error');
  }finally{
   if(writing===ticket){
    writing=null;
    if(context?.key===ticket.key&&dialog?.open&&ticket.view!==viewVersion)setStatus(ui.listStatus,'Actualiza la lista para consultar el resultado.');
    renderControls();
   }
  }
 }
 function mount(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.id='adminFormatsDialog';dialog.setAttribute('aria-labelledby','adminFormatsTitle');
  dialog.innerHTML=`<div class="adminFormatsHeading"><h2 id="adminFormatsTitle">FORMATOS</h2><button type="button" id="adminFormatsClose" aria-label="Cerrar formatos">×</button></div>
   <div class="adminFormatsToolbar"><label for="adminFormatsSearch">BUSCAR POR NOMBRE<input id="adminFormatsSearch" type="search" autocomplete="off" placeholder="Nombre del formato"></label><div class="adminFormatsToolbarActions"><button type="button" id="adminFormatsRefresh">ACTUALIZAR</button><button type="button" id="adminFormatsAdd" hidden>REGISTRAR FORMATO</button></div></div>
   <p id="adminFormatsMeta" class="adminFormatsMeta"></p><p id="adminFormatsStatus" class="adminFormatsStatus" role="status" aria-live="polite"></p>
   <div class="adminFormatsBody"><section class="adminFormatsListPane" aria-label="Formatos disponibles"><p id="adminFormatsCount" class="adminFormatsCount" role="status"></p><ul id="adminFormatsList"></ul><p id="adminFormatsEmpty" class="adminFormatsEmpty"></p></section>
   <form id="adminFormatsForm" class="adminFormatsEditor" hidden><h3 id="adminFormatsEditorTitle">REGISTRAR FORMATO</h3><label for="adminFormatName">NOMBRE DEL FORMATO<input id="adminFormatName" name="name" type="text" maxlength="150" autocomplete="off" required></label><label for="adminFormatUrl">ENLACE<input id="adminFormatUrl" name="url" type="url" maxlength="2048" autocomplete="off" placeholder="https://" spellcheck="false" required></label><p id="adminFormatsEditorStatus" class="adminFormatsStatus" role="status" aria-live="polite"></p><div class="adminFormatsEditorActions"><button type="submit" id="adminFormatsSave">GUARDAR FORMATO</button><button type="button" id="adminFormatsCancel">CANCELAR</button></div></form></div>`;
  document.body.append(dialog);
  const find=id=>document.getElementById(id);
  ui={title:find('adminFormatsTitle'),search:find('adminFormatsSearch'),refresh:find('adminFormatsRefresh'),add:find('adminFormatsAdd'),meta:find('adminFormatsMeta'),listStatus:find('adminFormatsStatus'),count:find('adminFormatsCount'),list:find('adminFormatsList'),empty:find('adminFormatsEmpty'),form:find('adminFormatsForm'),editorTitle:find('adminFormatsEditorTitle'),name:find('adminFormatName'),url:find('adminFormatUrl'),editorStatus:find('adminFormatsEditorStatus'),save:find('adminFormatsSave'),cancel:find('adminFormatsCancel')};
  find('adminFormatsClose').addEventListener('click',close);
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('close',()=>{
   if(dialog.open)return;
   const restoreMenu=returnToRegister;returnToRegister=false;managing=false;
   viewVersion++;readVersion++;reading=null;stopSessionTimer();renderControls();
   if(restoreMenu&&syncAccess()?.owner){window.SKAdminNav?.openRegisterMenu?.();document.querySelector('#adminRegisterMenu [data-open-formats]')?.focus();}
   else if(context&&button.isConnected)button.focus();
  });
  ui.search.addEventListener('input',()=>{if(syncAccess())renderList();});
  ui.refresh.addEventListener('click',()=>void refresh());
  ui.add.addEventListener('click',()=>edit(null));
  ui.cancel.addEventListener('click',()=>{if(writing)return;clearDraft();ui.add.focus();});
  ui.form.addEventListener('input',changed);ui.form.addEventListener('change',changed);ui.form.addEventListener('submit',save);
  ui.list.addEventListener('click',event=>{
   const current=syncAccess();
   if(!current){event.preventDefault();return;}
   const action=event.target.closest('[data-format-action]');
   if(!action||!current.owner||!managing||writing)return;
   const row=formats.find(value=>value.id===action.dataset.formatId);if(!row)return;
   if(action.dataset.formatAction==='edit')edit(row);else if(action.dataset.formatAction==='delete')void remove(row);
  });
 }
 function openMode(manage){
  const current=syncAccess();if(!current||manage&&!current.owner)return;
  mount();if(dialog.open&&managing===manage){ui.search.focus();return;}
  managing=manage;returnToRegister=manage;
  viewVersion++;readVersion++;reading=null;ui.search.value='';setStatus(ui.listStatus,'');
  if(!loaded)readCache();renderList();renderEditor();if(!dialog.open)dialog.showModal();
  if(managing&&draft){setStatus(ui.editorStatus,writing?'Esperando la confirmación del guardado…':'Tu borrador sigue disponible.');if(!writing)ui.name.focus();else ui.search.focus();}
  else if(managing&&!writing&&navigator.onLine!==false)edit(null);
  else ui.search.focus();
  stopSessionTimer();sessionTimer=setInterval(()=>{if(syncAccess())renderControls();},15000);
  void refresh();
 }
 function open(){openMode(false);}
 function openManage(){openMode(true);}
 function close(){if(!dialog?.open)return;viewVersion++;readVersion++;reading=null;dialog.close();stopSessionTimer();}
 function onEnvironmentChange(){
  if(!syncAccess()||!dialog?.open)return;
  renderList();if(navigator.onLine!==false)void refresh();
 }
 button.addEventListener('click',open);
 for(const event of ['skadmin-authenticated','skadmin-permissions'])window.addEventListener(event,()=>{syncAccess();renderControls();});
 window.addEventListener('online',onEnvironmentChange);window.addEventListener('offline',onEnvironmentChange);
 window.addEventListener('focus',()=>{syncAccess();renderControls();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){syncAccess();renderControls();}});
 window.addEventListener('pagehide',()=>{returnToRegister=false;close();});
 window.SKAdminFormats={open,openManage,close,refresh};syncAccess();
})();
