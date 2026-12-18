// Explorador en línea. Los nombres y el contenido de Drive sólo viven en este diálogo.
(()=>{
 'use strict';
 const auth=window.SKAdminAuth, byId=id=>document.getElementById(id);
 const entry=byId('skDriveEntry'), open=byId('skDriveOpen'), links=byId('skLinksDialog');
 if(!auth||!entry||!open||!links)return;
 const dialog=document.createElement('dialog');
 dialog.id='skDriveDialog';
 dialog.setAttribute('aria-labelledby','skDriveTitle');
 dialog.innerHTML=`
  <div class="sdHead">
   <strong id="skDriveTitle">Documentos de Drive</strong>
   <button type="button" id="skDriveSettings" hidden>Configuración</button>
   <button type="button" id="skDriveClose" aria-label="Cerrar documentos" autofocus>×</button>
  </div>
  <div id="skDriveMessage" role="status"></div>
  <div id="skDriveBody">
   <div id="skDriveExplorer" hidden>
    <div id="skDrivePath" role="navigation" aria-label="Ruta de carpetas"></div>
    <div class="sdTools">
     <input type="search" id="skDriveSearch" placeholder="Filtrar por nombre" aria-label="Filtrar elementos cargados por nombre" autocomplete="off">
     <button type="button" id="skDriveRefresh" aria-label="Actualizar carpeta" title="Actualizar carpeta">↻</button>
     <button type="button" id="skDriveUpload" class="sdPrimary" hidden>Subir archivo</button>
     <input type="file" id="skDriveFile" hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.heic,.txt,.csv,.zip">
    </div>
    <ul id="skDriveRows" aria-label="Carpetas y archivos"></ul>
    <div class="sdFooter"><span id="skDriveCount"></span><button id="skDriveMore" type="button" hidden>Cargar más</button></div>
   </div>
   <div id="skDriveConfig" hidden>
    <strong>Carpetas de Google Drive</strong>
    <p id="skDriveHelp"></p>
    <div id="skDriveConnected"></div>
    <button type="button" id="skDriveDiscover">Buscar carpetas compartidas</button>
    <div id="skDriveDiscovered"></div>
    <label>Agregar por enlace privado (opcional)
     <textarea id="skDriveUrl" rows="2" placeholder="Pega un enlace de carpeta por línea" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea>
    </label>
    <p>Todos los administradores de SK Web podrán consultar, descargar y subir archivos en las carpetas seleccionadas y sus subcarpetas.</p>
    <button type="button" id="skDriveConnect" class="sdPrimary">Guardar carpetas</button>
   </div>
   <div id="skDrivePreview" hidden>
    <div class="sdTools"><button type="button" id="skDriveBack">Volver</button><strong id="skDriveName"></strong><a id="skDriveDownload" class="sdPrimary" download>Descargar</a></div>
    <div id="skDriveViewer"></div>
   </div>
   <button type="button" id="skDriveRetry" hidden>Reintentar</button>
  </div>`;
 document.body.append(dialog);
 const el=id=>byId('skDrive'+id);
 const settings=el('Settings'), files=el('File'), filter=el('Search'), rows=el('Rows'), note=el('Message');
 const limit=8*1024*1024, collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
 const normalized=text=>text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const call=(op,payload={})=>auth.request('adminDriveV1',{op,...payload});
 let serial=0, owner=false, session='', busy=false, configured=false, revision='', canUpload=false;
 let folderId='', items=[], cursor='', url='', path=[], returnFocus=null;
 function tell(text='',error=false){
  note.textContent=text;
  note.classList.toggle('sdError',error);
 }
 function release(){
  el('Viewer').replaceChildren();el('Name').textContent='';
  el('Download').removeAttribute('href');el('Download').download='';
  if(url)URL.revokeObjectURL(url);
  url='';
 }
 function screen(name){
  for(const key of ['Config','Explorer','Preview','Retry'])el(key).hidden=key!==name;
  settings.hidden=!owner||name==='Preview'||(name==='Config'&&!configured);
  settings.textContent=name==='Config'?'Volver':'Configuración';
 }
 function clear(){
  serial++;session='';busy=owner=configured=canUpload=false;
  release();screen('');tell();dialog.removeAttribute('aria-busy');el('Body').inert=false;
  revision=folderId=cursor=filter.value=files.value=el('Url').value='';
  items=[];path=[];returnFocus=null;
  for(const key of ['Rows','Path','Connected','Discovered','Help','Count'])el(key).replaceChildren();
 }
 function verify(){
  if(links.open)entry.hidden=!auth.isAdmin();
  if(dialog.open&&(!auth.isAdmin()||(session&&auth.token()!==session)||owner!==auth.isOwner())){
   dialog.close();clear();
  }
 }
 async function run(text,task){
  if(busy||!dialog.open||!auth.ready())return;
  verify();if(!dialog.open)return;
  const request=++serial, current=()=>request===serial&&dialog.open&&auth.isAdmin()&&owner===auth.isOwner()&&auth.token()===session;
  busy=true;dialog.setAttribute('aria-busy','true');el('Body').inert=true;
  tell(text);
  try{
   if(navigator.onLine===false)throw new Error('Conéctate a internet para usar los documentos de Drive.');
   await auth.waitForLoginRenewal();
   if(request!==serial||!dialog.open||!auth.ready())return;
   if(!session)session=auth.token();
   if(!current())return;
   await task(async (...args)=>{
    if(!current())throw new Error();
    tell(text);
    const result=await call(...args);
    if(!current())throw new Error();
    tell();return result;
   });
  }catch(e){
   if(request!==serial||!dialog.open)return;
   const outdated=/solicitud no v[aá]lida/i.test(e.message);
   tell(outdated?'El servicio central aún no tiene la función de Drive. Actualiza la implementación de Apps Script.':e.message||'No se pudo completar la operación.',true);
   if(el('Explorer').hidden&&el('Config').hidden&&el('Preview').hidden)screen('Retry');
  }finally{
   if(request===serial){
    busy=false;dialog.removeAttribute('aria-busy');el('Body').inert=false;verify();
   }
  }
 }
 function make(tag,text,style){
  const node=document.createElement(tag);
  node.textContent=text;if(style)node.className=style;
  return node;
 }
 function button(text,fn,style){
  const node=make('button',text,style);node.type='button';node.onclick=fn;return node;
 }
 function draw(){
  const query=normalized(filter.value);
  const matches=items.filter(row=>normalized(row.name).includes(query));
  rows.replaceChildren();
  for(const row of matches){
   const item=make('li','',row.folder?'sdFolder':'sdFile');
   const action=button('',()=>row.folder?load(row.id):download(row,action),'sdItem');
   const title=make('span',row.name,'sdName');
   title.dir='auto';action.append(title);
   if(!row.folder){
    const details=[];
    if(row.size>0)details.push(row.size>=1048576?(row.size/1048576).toFixed(1)+' MB':Math.ceil(row.size/1024)+' KB');
    if(row.modified)details.push(new Date(row.modified).toLocaleDateString('es-CO',{timeZone:'America/Bogota'}));
    action.append(make('small',details.join(' · ')));
   }
   action.append(make('span',row.folder?'›':'Abrir','sdAction'));
   item.append(action);rows.append(item);
  }
  if(!matches.length)rows.append(make('li',query?'Sin coincidencias en los elementos cargados.':cursor?'No hay elementos visibles en esta página.':'Carpeta vacía.','sdEmpty'));
  el('More').hidden=!cursor;
  el('Count').textContent=(query?matches.length+' de ':'')+items.length+(cursor?' cargados':' en esta carpeta');
 }
 function breadcrumbs(){
  const trail=el('Path');trail.replaceChildren();
  path.forEach(({name,id},index)=>{
   if(index)trail.append(make('span','›'));
   const crumb=index===path.length-1?make('strong',name):button(name,()=>load(id));
   crumb.dir='auto';trail.append(crumb);
  });
  trail.scrollLeft=trail.scrollWidth;
 }
 async function list(api,id='',next=''){
  const page=await api('list',{folderId:id,cursor:next});
  configured=page.configured;
  if(!configured){
   if(!owner){
    screen('Retry');tell('Pídele al administrador maestro que conecte las carpetas de documentos.');return;
   }
   showSettings(await api('settings'));return;
  }
  if(!next){
   items=[];rows.scrollTop=0;
   if(id!==folderId)filter.value='';
  }
  path=page.path;folderId=path.at(-1).id;cursor=page.nextCursor||'';
  const merged=new Map(items.map(item=>[item.id,item]));
  for(const item of page.items)merged.set(item.id,item);
  items=[...merged.values()].sort((a,b)=>Number(b.folder)-Number(a.folder)||collator.compare(a.name,b.name));
  canUpload=page.canUpload;
  el('Upload').hidden=!canUpload;
  screen('Explorer');breadcrumbs();draw();
 }
 const load=(id,next)=>run('Consultando carpeta…',api=>list(api,id,next));
 function option(folder,connected){
  const check=document.createElement('input');
  check.type='checkbox';check.value=folder.id;check.checked=connected;
  const label=make('label','','sdOption'), name=make('span',folder.name);
  if(folder.ownerEmail)name.append(make('small',folder.ownerEmail));
  label.append(check,name);return label;
 }
 function showSettings(data){
  configured=data.configured;revision=data.revision;
  const account=data.accountEmail||'la cuenta que ejecuta el servicio central';
  el('Help').replaceChildren('Desde la otra cuenta, comparte las carpetas con ', make('strong',account), ' como editor. Mantén el acceso general restringido.');
  el('Url').value='';el('Discovered').replaceChildren();
  const connected=el('Connected');connected.replaceChildren();
  if(configured){
   connected.append(make('strong','Conectadas'),...data.folders.map(folder=>option(folder,true)));
   connected.append(make('p','Desmarca una carpeta para quitarla de SK Web. Los archivos se conservan en Drive.'));
  }
  screen('Config');el('Config').scrollTop=0;
 }
 function discover(){
  run('Buscando carpetas compartidas…',async api=>{
   const {folders}=await api('discover');
   const selected=new Set([...el('Connected').querySelectorAll('input')].map(input=>input.value));
   const discovered=el('Discovered');
   const checked=new Set([...discovered.querySelectorAll(':checked')].map(input=>input.value));
   discovered.replaceChildren();
   for(const folder of folders){
    if(selected.has(folder.id))continue;
    selected.add(folder.id);
    discovered.append(option(folder,checked.has(folder.id)));
   }
   if(!discovered.childElementCount)discovered.append(make('p','No hay nuevas carpetas disponibles. También puedes agregarlas por enlace.'));
  });
 }
 function configure(){
  if(!auth.isOwner()||busy)return;
  const urls=el('Url').value.split(/\s+/).filter(Boolean);
  if(urls.some(link=>!/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[\w-]+\/?(?:[?#][^\s]*)?$/i.test(link))){
   tell('En Mi unidad, selecciona cada carpeta de documentos y usa Compartir → Copiar enlace. Pega un enlace por línea.',true);return;
  }
  const ids=[...el('Config').querySelectorAll('input:checked')].map(input=>input.value);
  const folderUrls=[...new Set([...ids,...urls])];
  if(!configured&&!folderUrls.length)return tell('Selecciona una carpeta compartida o pega su enlace.',true);
  if(el('Connected').querySelector('input:not(:checked)')&&!confirm('¿Quitar de SK Web las carpetas desmarcadas para todos los administradores? Los archivos se conservan en Drive.'))return;
  run('Guardando carpetas…',async api=>{
   const data=await api('configure',{revision,folderUrls});
   showSettings(data);
   items=[];path=[];folderId=cursor=filter.value='';rows.replaceChildren();el('Path').replaceChildren();
   if(data.configured)await list(api);
   tell(data.configured?'Carpetas guardadas.':'Carpetas desconectadas.');
  });
 }
 function readFile(file){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result.split(',')[1]);
   reader.onerror=reader.onabort=()=>reject(new Error('No se pudo leer el archivo seleccionado.'));
   reader.readAsDataURL(file);
  });
 }
 files.onchange=()=>{
  const [file]=files.files;files.value='';
  if(!file||!canUpload||busy)return;
  if(!file.size||file.size>limit)return tell('Elige un archivo con contenido de hasta 8 MB.',true);
  if(!files.accept.split(',').includes('.'+file.name.split('.').pop().toLowerCase()))return tell('Elige un PDF, un documento de Office, una imagen compatible, TXT, CSV o ZIP.',true);
  if(items.some(item=>!item.folder&&item.name===file.name.trim().normalize('NFC')))return tell('Ya existe ese nombre en esta carpeta. Cambia el nombre del archivo antes de subirlo.',true);
  run('Subiendo archivo…',async api=>{
   const saved=await api('upload',{folderId,name:file.name,base64:await readFile(file)});
   filter.value='';
   try{await list(api,folderId);}
   catch{throw new Error('Archivo subido. Actualiza la carpeta para ver los cambios.');}
   tell('Se subió '+saved.name+'.');
  });
 };
 function download(row,action){
  run('Abriendo documento…',async api=>{
   const file=await api('download',{fileId:row.id});
   const raw=atob(file.base64);
   if(raw.length>limit)throw new Error('El archivo supera el límite de 8 MB.');
   // Una extensión o un tipo declarado no bastan para abrir contenido dentro de SK Web.
   const pdf=file.mime==='application/pdf'&&raw.startsWith('%PDF-');
   const image=(file.mime==='image/png'&&raw.startsWith('\x89PNG\r\n\x1a\n'))||
    (file.mime==='image/jpeg'&&raw.startsWith('\xff\xd8\xff'));
   const bytes=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
   release();returnFocus=action;
   url=URL.createObjectURL(new Blob([bytes],{type:pdf||image?file.mime:'application/octet-stream'}));
   el('Name').textContent=file.name;el('Download').href=url;el('Download').download=file.name;
   const viewer=el('Viewer');
   if(pdf){
    const object=document.createElement('object');
    object.type='application/pdf';object.data=url;object.title=file.name;
    object.textContent='Descarga el PDF para abrirlo en tu dispositivo.';viewer.append(object);
   }else if(image){
    const img=new Image();img.alt=file.name;img.src=url;viewer.append(img);
   }else viewer.append(make('p','Descarga este archivo para abrirlo con la aplicación correspondiente.'));
   screen('Preview');
  });
 }
 function back(){
  release();screen('Explorer');tell();returnFocus?.focus();returnFocus=null;
 }
 el('Back').onclick=back;
 el('Close').onclick=()=>dialog.close();
 el('Connect').onclick=configure;
 el('Discover').onclick=discover;
 settings.onclick=()=>{
  if(!el('Config').hidden){load('');return;}
  run('Consultando configuración…',async api=>showSettings(await api('settings')));
 };
 el('Refresh').onclick=()=>load(folderId);
 el('Retry').onclick=()=>load('');
 el('More').onclick=()=>load(folderId,cursor);
 el('Upload').onclick=()=>files.click();
 filter.oninput=draw;
 dialog.oncancel=e=>{if(!el('Preview').hidden){e.preventDefault();back();}};
 dialog.onclose=()=>{if(!dialog.open)clear();};
 open.onclick=()=>{
  if(!auth.isAdmin()||entry.hidden||dialog.open)return;
  clear();owner=auth.isOwner();screen('');dialog.showModal();load('');
 };
 byId('skLinksOpen').addEventListener('click',()=>{entry.hidden=!auth.isAdmin();});
 window.addEventListener('skadmin-authenticated',verify);
 window.addEventListener('skadmin-permissions',verify);
 window.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();entry.hidden=true;clear();});
})();
