(()=>{
 'use strict';
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const identity=p=>[p.name,p.document&&'Doc. '+p.document].filter(Boolean).join(' · ')||'No registrado';
 const label=asset=>typeof assetLabel==='function'?assetLabel(asset):asset.clase||'Activo';
 const versions=new Map();
 let pickerReport=()=>({});
 async function read({assetsOnly=false}={}){
  await window.SKHistoryClient?.refreshState?.();
  const names=['personal','novelties','blendingIncomes','blendingDeliveries'];
  if(!assetsOnly)return Object.fromEntries(await Promise.all(names.map(async name=>[name,await all(name)])));
  const tx=db.transaction(names);
  return Object.fromEntries(await Promise.all(names.map(async name=>{
   const store=tx.objectStore(name);
   if(name==='personal')return [name,await idbResult(store.getAll())];
   const events=await idbResult(store.index('assetId').getAll());
   // El orden de la clave primaria desempata movimientos con la misma fecha en el historial.
   events.sort((a,b)=>indexedDB.cmp(a.id,b.id));
   return [name,events];
  })));
 }
 function project(asset,data={}){
  if(!window.SKHistoryClient?.state?.())return window.SKAssetHistory.project(asset,data);
  const events=window.SKAssetHistory.timeline(data,asset.id),person=(data.personal||[]).find(row=>row.id===asset.asignadaId);
  const assigned=asset.asignadaId?{id:asset.asignadaId,name:person?.nombre||asset.nombreResponsable||'',document:person?.documento||asset.documentoResponsable||'',area:person?.area||'',cargo:person?.cargo||''}:null;
  return {asset,events,assigned,latest:events.find(entry=>entry.raw.id===asset.currentNoveltyId)||events.find(entry=>!entry.reversed&&!entry.raw.historyOnly)};
 }
 function latestNovelty({asset,events}){
  const date=String(asset.fechaNovedad||'').trim(),time=String(asset.horaNovedad||'').trim().slice(0,5);
  const title=String(asset.descripcionNovedad||'').trim();
  const rejected=value=>value==='rejected'||value==='conflict';
  const valid=({reversed,raw})=>!reversed&&!raw.deleted&&!raw.reversalOf&&raw.movementType!=='REVERSIÓN'&&
   !raw.syncRejected&&!raw.syncError&&!rejected(raw.status)&&!rejected(raw.syncState);
  const knownTime=entry=>entry.kind==='novelty'&&entry.raw.fechaNovedad&&!entry.raw.horaNovedad&&!entry.raw.occurredAt?'':entry.time;
  const linked=asset.currentNoveltyId?events.find(entry=>entry.raw.id===asset.currentNoveltyId):
   events.find(entry=>date&&entry.date===date&&entry.time===time&&entry.title===title);
  // Una ficha compactada puede conservar la novedad aun cuando su registro ya está en el archivo.
  const stored=(date||title||linked)&&(!linked||valid(linked))?{
   date:date||linked?.date||'',time:linked?knownTime(linked):time,title:title||linked?.title||'Novedad'
  }:null;
  const recent=events.find(entry=>valid(entry)&&!entry.raw.historyOnly);
  const latest=recent||events.find(valid);
  const initial=window.SKAssetHistory.registroDeActivo?.(asset,events);
  const creation=window.SKAssetHistory.localTime(asset.createdAt);
  const sameStamp=!date||[creation,initial].some(t=>t?.date===date&&(!time||t.time===time));
  const auto=initial&&(!latest||latest.key===initial.linkedKey)&&sameStamp&&
   (!stored||(!asset.currentNoveltyId||asset.currentNoveltyId===initial.raw.id)&&
    /^(?:Llegada a mina|Ingreso a bodega|Registro|Ingresa)$/i.test(stored.title));
  if(auto&&!initial.reversed)return {date:initial.date,time:initial.time,title:initial.title,by:initial.by,registration:true};
  if(stored&&(!recent||stored.date+' '+stored.time>=recent.date+' '+recent.time))return stored;
  return latest?{date:latest.date,time:knownTime(latest),title:latest.title}:null;
 }
 function historyButton(host,asset){window.SKHistoryClient?.attach?.(host,{warehouse:'plaza',series:['novelties','blendingIncomes','blendingDeliveries'],assetId:asset.id,title:'Historial del activo'});}
 function registeredByLines(entry,documentPrefix=''){
  if(entry.kind==='registration')return [entry.by||'Sin autor registrado'];
  if(entry.kind==='novelty'){
   const account=String(entry.raw.registeredBy??'').trim();
   const name=String(entry.raw.registeredByName??'').trim();
   if(name&&account&&name!==account)return [name,'Usuario: '+account];
   return [name||account||'Sin autor registrado'];
  }
  const person=entry.registeredBy;
  return [person?.name,person?.document&&documentPrefix+person.document].filter(Boolean);
 }
 function actionButtons(entry){
  if(entry.kind!=='novelty'||entry.raw.kind==='chainsawConsumption'||!window.SKAdminAuth?.isAdmin?.())return '';
  return '<div class="noveltyActions">'+
   (!entry.reversed&&!entry.pending?'<button type="button" data-novelty-action="edit" data-novelty-id="'+escape(entry.raw.id)+'">Editar novedad</button>':'')+
   (entry.reversed?'':'<button type="button" data-novelty-action="revert" data-novelty-id="'+escape(entry.raw.id)+'">Revertir novedad</button>')+
   '<button type="button" class="dangerBtn" data-novelty-action="delete" data-novelty-id="'+escape(entry.raw.id)+'">Eliminar novedad</button></div>';
 }
 function eventHTML(entry,asset,acta,editable=false){
  if(entry.kind==='registration'){
   const row=entry.raw;
   const fecha=entry.date?entry.date.split('-').reverse().join('/')+' · '+entry.time+' (Colombia)':'Fecha y hora de registro desconocidas';
   const origen=[entry.origin,entry.pending&&'Pendiente de sincronización'].filter(Boolean);
   const movimiento=entry.linkedKey&&row.createdAt&&entry.at&&Date.parse(row.createdAt)!==entry.epoch?window.SKAssetHistory.localTime(row.createdAt):null;
   const linea=(titulo,valor)=>valor?'<small>'+escape(titulo)+': <strong>'+escape(valor)+'</strong></small>':'';
   return '<article class="assetHistoryEntry assetRegistration"><b>'+escape(entry.title)+'</b>'+
    '<small>'+escape([fecha,...origen].join(' · '))+'</small>'+
    (asset?'<small>'+escape(label(asset))+'</small>':'')+
    linea('Registrado por',registeredByLines(entry)[0])+
    (movimiento?.date?linea('Fecha del movimiento',movimiento.date.split('-').reverse().join('/')+' · '+movimiento.time):'')+
    (entry.responsible?linea('Trae',identity(entry.responsible)):'')+
    (entry.warehouse?linea('Recibe en bodega',identity(entry.warehouse)):'')+
    linea('Estado',entry.state)+linea('Ubicación',entry.location)+linea('Observaciones',row.notes||row.observaciones)+
    (entry.reversed?'<small>Movimiento revertido</small>':'')+'</article>';
  }
  const responsibleLabel={transfer:'Recibe',mineExit:'Quién transporta',assignment:'Recibe',loan:'Recibe en préstamo',income:'Trae',return:'Devuelve',novelty:'Responsable'}[entry.kind];
  const warehouseLabel=['assignment','loan','mineExit','transfer'].includes(entry.kind)?'Entrega (bodeguero/a)':entry.kind==='novelty'?'Bodeguero/a':'Recibe en bodega';
  const mineDestination=entry.kind==='mineExit'?'<small>Mina de destino: <strong>'+escape(entry.raw.destinationMine)+'</strong></small>':'';
  const row=entry.raw,stamp=entry.date?entry.date.split('-').reverse().join('/')+' · '+entry.time+' (Colombia)':'Fecha no registrada';
  const recorder=registeredByLines(entry,'Doc. ');
  const state=entry.state?'Estado: '+entry.state:'';
  const recordedLine=recorder.length?'<small>Registrado por: <strong>'+escape(recorder.join(' · '))+'</strong></small>':'';
  return `<article class="assetHistoryEntry${entry.reversed?' isReversed':''}"><b>${escape(entry.title)}${entry.reversed?' · REVERTIDO':''}</b><small>${escape(stamp)} · ${row.kind==='chainsawConsumption'?escape(row.sourceWarehouseLabel):entry.source==='novelties'?'SK Web':'Plaza Blending'}${row.historyOnly?' · Solo historial':''}${entry.pending?' · Pendiente de sincronización':''}</small>${asset?`<small>${escape(label(asset))}</small>`:''}${mineDestination}<small>${escape(responsibleLabel)}: <strong>${escape(identity(entry.responsible))}</strong></small><small>${escape(warehouseLabel)}: <strong>${escape(identity(entry.warehouse))}</strong></small>${recordedLine}${row.editedAt?`<small>Última edición: <strong>${escape(row.editedByName||row.editedBy)} · ${escape(window.SKDateCalendar.displayDate(window.SKAssetHistory.localTime(row.editedAt).date))} · ${escape(window.SKAssetHistory.localTime(row.editedAt).time)}</strong></small>`:''}<small>${escape([window.SKAssetRules?.custody?.({...row,ubicacion:entry.location}).location||entry.location,state].filter(Boolean).join(' · '))}</small>${row.areaAsignada?`<small>Área registrada: ${escape(row.areaAsignada)}</small>`:''}${row.notes||row.observaciones?`<small>${escape(row.notes||row.observaciones)}</small>`:''}${window.SKNoveltyForm?.actaHTML?.(row,acta)||''}${row.estadoVisor?`<small>Color del visor: ${row.estadoVisorAnterior?escape(row.estadoVisorAnterior)+' → ':''}${escape(row.estadoVisor)}</small>`:''}${editable?actionButtons(entry):''}</article>`;
 }
 function panel(target){
  const id=target==='asset'?'assetHistory':'noveltyAssetHistory';let box=document.getElementById(id);if(box)return box;
  const form=document.querySelector(target==='asset'?'#assetForm':'#noveltyForm');if(!form)return null;
  box=document.createElement('section');box.id=id;box.className='assetHistory';box.hidden=true;box.setAttribute('aria-label','Historial del activo');box.setAttribute('aria-live','polite');
  // Outside the form so read-only users can open the full history as well.
  form.before(box);return box;
 }
 function show(target,asset,events,actas=[]){
  const box=typeof target==='string'?panel(target):target;if(!box)return;if(!asset){box.hidden=true;box.replaceChildren();return;}
  box.hidden=false;
  const original=events;
  events=window.SKAssetHistory.conRegistro?.([asset],original)??original;
  const summary=!original.length&&latestNovelty({asset,events:original});
  const stored=summary&&!summary.registration?'<article class="assetHistoryEntry"><b>'+escape(summary.title)+'</b><small>'+
   escape([summary.date?.split('-').reverse().join('/'),summary.time].filter(Boolean).join(' · '))+'</small></article>':'';
  if(target==='asset'){
   const initial=events.find(e=>e.kind==='registration');
   const current=original.find(entry=>!entry.reversed&&!entry.raw.historyOnly)||original[0];
   const latest=stored?null:!current||initial?.linkedKey===current.key?initial:current;
   const notice=window.SKAssetHistory.isLost(asset)
    ?'<p role="status" style="padding:10px 12px;border-left:4px solid #b43e22;background:#fff1e7;color:#802910;border-radius:5px"><strong>Entrega bloqueada por extravío.</strong> Si recuperan el activo, regístralo en Plaza Blending → Ingresos → Activo registrado.</p>':'';
   box.setAttribute('aria-label','Última novedad del activo');
   box.innerHTML='<h3>Última novedad del activo</h3>'+notice+(stored||(latest
    ?eventHTML(latest,null,actas.find(row=>row.id===latest.raw.actaId))
    :'<p class="hint">Este activo aún no tiene novedades registradas.</p>'));
   if(initial&&initial!==latest)box.insertAdjacentHTML('beforeend','<h3>Alta del activo</h3>'+eventHTML(initial));
   historyButton(box,asset);return;
  }
  if(stored){
   box.innerHTML='<h3>Última novedad del activo</h3>'+stored+
    events.map(entry=>'<h3>Alta del activo</h3>'+eventHTML(entry)).join('')+
    (window.SKHistoryClient?.state?.()&&!navigator.onLine?'<p class="hint">El historial completo está disponible con conexión.</p>':'');
   historyButton(box,asset);return;
  }
  const actaMap=new Map(actas.map(row=>[row.id,row]));
  const draw=expanded=>{const shown=expanded?events:events.slice(0,10);box.innerHTML=`<h3>Últimas novedades del activo</h3><p class="hint">${escape(label(asset))}</p><p class="hint">${shown.length} de ${events.length} novedades · Más recientes primero.</p>${shown.map(entry=>eventHTML(entry,null,actaMap.get(entry.raw.actaId),target==='novelty'&&!window.SKAdminAuth?.retiredReadOnly?.(asset))).join('')||'<p class="hint">Este activo aún no tiene novedades registradas.</p>'}${events.length>10?`<button type="button" class="historyMore">${expanded?'Mostrar últimas 10':'Ver las '+events.length+' novedades'}</button>`:''}`;box.querySelector('.historyMore')?.addEventListener('click',()=>draw(!expanded));historyButton(box,asset);};draw(false);
 }
 async function select(target,id){
  if(target==='novelty')return renderList(null,await all('assets'));
  const ticket=(versions.get(target)||0)+1;versions.set(target,ticket);if(!id){show(target,null,[]);return;}
  const [assets,data,actas]=await Promise.all([all('assets'),read(),all('actas')]);
  if(versions.get(target)!==ticket)return;
  const current=document.querySelector(target==='asset'?'#assetForm [name="id"]':'#novAsset')?.value;if(current!==id)return;
  const asset=assets.find(row=>row.id===id&&!row.deleted);
  if(!asset)return show(target,null,[]);
  const projection=project(asset,data);
  show(target,projection.asset,projection.events,actas);
 }
 let listVersion=0,expandedAsset='';
 const pageSize=10;
 let generalLimit=pageSize,moreObserver=null;
 function pageRecentList(list,events,start,saved,entryHTML){
  // Un registro guardado con fecha anterior puede estar abierto al final de la página inicial.
  let cursor=list.children[start-1];
  const more=document.createElement('button');
  more.type='button';more.textContent='Ver más registros';
  list.append(more);
  function appendPage(){
   if(more.parentNode!==list)return;
   const end=Math.min(start+pageSize,events.length);
   for(const entry of events.slice(start,end)){
    if(entry===saved)cursor.after(document.getElementById('saved-novelty-'+saved.raw.id));
    else cursor.insertAdjacentHTML('afterend',entryHTML(entry));
    cursor=cursor.nextElementSibling;
   }
   start=end;generalLimit=end;
   moreObserver?.unobserve(more);
   if(end===events.length){more.remove();return}
   moreObserver?.observe(more);
  }
  more.onclick=appendPage;
  if(window.IntersectionObserver){
   moreObserver=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting))appendPage();
   },{root:list,rootMargin:'0px 0px 48px'});
   moreObserver.observe(more);
  }
 }

 async function renderList(_rows,assets,savedId=''){
  const ticket=++listVersion;
  const [data,actas]=await Promise.all([read(),all('actas')]);
  if(ticket!==listVersion)return;
  const list=document.querySelector('#noveltyList');if(!list)return;
  const assetMap=new Map(assets.map(row=>[row.id,row])),actaMap=new Map(actas.map(row=>[row.id,row]));
  const receipt=document.querySelector('#noveltySaveStatus');
  if(receipt?.dataset?.noveltyId){
   const row=data.novelties.find(item=>item.id===receipt.dataset.noveltyId);
   if(row)window.SKNoveltyForm?.renderSaveStatus?.(receipt,row,assetMap.get(row.assetId));
  }
  const movements=window.SKAssetHistory.timeline(data);
  pickerReport=window.SKAssetHistory.reportIndex(movements);
  // Una copia offline anterior a las altas automáticas aún puede mostrar los movimientos.
  const events=window.SKAssetHistory.conRegistro?.(assets,movements)??movements;
  const selectedId=document.querySelector('#novAsset')?.value||'';
  const heading=document.querySelector('#novRecentTitle');
  if(expandedAsset!==selectedId)expandedAsset='';
  const expanded=Boolean(selectedId&&expandedAsset===selectedId);
  moreObserver?.disconnect();moreObserver=null;
  if(selectedId)generalLimit=pageSize;
  if(heading)heading.textContent=expanded?'Registros recientes del activo':selectedId?'Últimas 10 novedades del activo':'Registros recientes';
  const relevant=selectedId?events.filter(entry=>entry.assetId===selectedId):events;
  const limit=selectedId?pageSize:generalLimit;
  const recent=expanded?relevant:relevant.slice(0,limit);
  const saved=savedId&&relevant.find(entry=>entry.kind==='novelty'&&entry.raw.id===savedId);
  if(saved&&!recent.includes(saved)){
   if(selectedId)recent[recent.length-1]=saved;
   else recent.push(saved);
  }
  const entryHTML=entry=>{
   const asset=assetMap.get(entry.assetId),date=entry.date?entry.date.split('-').reverse().join('/')+' · '+entry.time:'Sin fecha';
   const status=entry.reversed?'Revertida':entry.pending?'Pendiente de sincronización':'';
   const id=entry.kind==='novelty'?' id="saved-novelty-'+escape(entry.raw.id)+'"':'';
   return `<details class="novRecentRow"${id}${entry===saved?' open':''}><summary>
    <span>${escape(date)}</span><strong>${escape(entry.title)}</strong><span>${escape(asset?label(asset):'Activo sin ficha')}</span>
    ${status?`<small>${escape(status)}</small>`:''}</summary>
    ${eventHTML(entry,asset,actaMap.get(entry.raw.actaId),!window.SKAdminAuth?.retiredReadOnly?.(asset))}</details>`;
  };
  list.innerHTML=recent.map(entryHTML).join('')||'<p class="hint">Todavía no hay novedades registradas.</p>';
  if(!selectedId&&relevant.length>limit)pageRecentList(list,relevant,limit,saved,entryHTML);
  if(selectedId&&relevant.length>pageSize){
   const more=document.createElement('button');more.type='button';
   more.textContent=expanded?'Mostrar últimas 10':'Ver las '+relevant.length+' novedades';
   more.setAttribute('aria-expanded',String(expanded));
   more.onclick=()=>{expandedAsset=expanded?'':selectedId;renderList(null,assets).catch(console.error)};
   list.append(more);
  }
  window.SKHistoryClient?.attach?.(document.querySelector('#novRecentTitle')?.parentElement,()=>({warehouse:'plaza',series:['novelties','blendingIncomes','blendingDeliveries'],assetId:document.querySelector('#novAsset')?.value||'',title:'Historial de novedades'}));
  const counter=document.querySelector('#nCount');if(counter)counter.textContent=events.filter(entry=>!entry.reversed).length;
  if(saved)document.getElementById('saved-novelty-'+savedId)?.scrollIntoView({block:'nearest'});
  await selectCurrent();
  if(_rows)return window.SKHistoryClient?.state?.()?assets:window.SKAssetHistory.lossProfiles(data,assets);
 }
 async function showSaved(id){
  const [row,assets]=await Promise.all([idbResult(db.transaction('novelties').objectStore('novelties').get(id)),all('assets')]);
  if(!row||row.deleted)throw new Error('Esta novedad ya no figura en el historial del dispositivo.');
  await renderList(null,assets,id);
 }
 async function selectCurrent(){await select('asset',document.querySelector('#assetForm [name="id"]')?.value);}
 let changing=false;
 async function changeNovelty(id,kind,selected){
  if(changing)return false;
  if(!window.SKAdminAuth?.isAdmin?.())throw new Error('Se requiere rol Administrador para revertir o eliminar novedades.');
  if(!['revert','delete'].includes(kind))throw new Error('Acción de novedad inválida.');
  changing=true;
  try{
   const local=await idbResult(db.transaction('novelties').objectStore('novelties').get(id));
   if(selected&&local?.syncState==='pending')throw new Error('Esta novedad tiene cambios pendientes. Sincroniza primero.');
   const original=selected||local;
   if(!original||original.deleted)throw new Error('La novedad ya fue eliminada. Actualiza la consulta.');
   if(kind==='revert'&&(original.reversed||original.reversedAt))return false;
   const when=window.SKAssetHistory.localTime(original.occurredAt||original.fechaNovedad&&original.fechaNovedad+'T'+(original.horaNovedad||'00:00')+':00-05:00'||original.createdAt);
   const title=(original.descripcion||'Novedad')+(when.date?' · '+when.date.split('-').reverse().join('/')+' '+when.time:'');
   const message=kind==='delete'?'¿Eliminar esta novedad del listado y deshacer sus efectos en la ficha?':'¿Revertir esta novedad y recuperar los datos anteriores? El registro quedará marcado como revertido.';
   if(!confirm(message+'\n\n'+title))return false;
   window.SKAdminAuth?.requireActive?.();
   const tx=db.transaction(assetProfileTables,'readwrite'),table=tx.objectStore('novelties');
   const committed=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('No se pudo actualizar la novedad.'));});
   const write=async()=>{
    const stored=await idbResult(table.get(id)),row=stored||selected;
    if(!row||stored&&(selected?(stored.syncState==='pending'||(stored.updatedAt||stored.createdAt)!==(original.updatedAt||original.createdAt)):JSON.stringify(stored)!==JSON.stringify(original)))throw new Error('La novedad cambió mientras confirmabas. Revisa el registro actualizado.');
    await assetForOperation(row.assetId,tx);
    const at=new Date(Math.max(Date.now(),(Date.parse(row.updatedAt)||0)+1)).toISOString();
    const user=window.SKAdminAuth.user?.()||{};
    const updated={...row,updatedAt:at,syncState:'pending',noveltyAction:{
     id:uuid(),kind,status:'pending',requestedAt:at,by:user.username||'',
     localOnly:selected?false:row.noveltyAction?.localOnly??Boolean(row.datedNovelty&&row.syncState==='pending'&&!row.syncedAt)
    }};
    if(kind==='delete')Object.assign(updated,{deleted:true,deletedAt:at,deletedBy:user.username||''});
    else Object.assign(updated,{reversed:true,reversedAt:at,reversedBy:user.username||''});
    await idbResult(table.put(updated));await idbResult(tx.objectStore(assetProfileStore).delete(row.assetId));
   };
   await Promise.all([committed,write().catch(error=>{try{tx.abort()}catch{} throw error;})]);
   const status=document.querySelector('#noveltySaveStatus');
   if(status){status.removeAttribute?.('data-novelty-id');status.hidden=false;status.textContent=kind==='delete'?'✓ Novedad eliminada. Ficha recalculada.':'✓ Novedad revertida. Ficha recalculada.';}
   const showButton=document.querySelector('#noveltyShowSaved');if(showButton)showButton.hidden=true;
   window.dispatchEvent(new Event('skweb-local-change'));
   window.skSyncApi?.schedule?.(300);
   await refresh();
   return true;
  }finally{changing=false;}
 }
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-novelty-action]');
  if(!button)return;
  button.disabled=true;
  const task=button.dataset.noveltyAction==='edit'?window.SKNoveltyEdit.open(button.dataset.noveltyId):changeNovelty(button.dataset.noveltyId,button.dataset.noveltyAction);
  task.catch(error=>alert(error.message)).finally(()=>button.disabled=false);
 });
 window.SKAssetHistoryUI={pickerReport:asset=>pickerReport(asset),read,project,latestNovelty,show,select,renderList,showSaved,changeNovelty,registeredByLines};
 window.addEventListener('load',()=>{
  const style=document.createElement('style');style.textContent='.assetHistory{margin:0 0 20px;padding:16px;border:1px solid #ccd8e0;border-radius:12px;background:#f8fafc}.assetHistory[hidden]{display:none}.assetHistory h3{margin:0 0 8px}.assetHistoryEntry{padding:12px 0;border-bottom:1px solid #dce4ea;overflow-wrap:anywhere}.assetHistoryEntry>b,.assetHistoryEntry>small{display:block;margin-bottom:5px}.assetHistoryEntry>small{line-height:1.45;color:#3c4b59}.assetHistoryEntry.isReversed{border-left:3px solid #ab6a21;padding-left:10px}.assetHistoryResult{padding:10px 0;border-bottom:1px solid #dce4ea}.assetHistoryResult button,.assetHistory .historyMore{margin-top:10px;width:auto}.assetHistoryEntry strong{font-weight:600}.noveltyActions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.noveltyActions button{width:auto;font-size:.85rem;padding:8px 12px}';document.head.append(style);
  document.querySelector('#assetForm')?.addEventListener('reset',()=>{versions.set('asset',(versions.get('asset')||0)+1);show('asset',null,[]);});
  window.addEventListener('skweb-synced',()=>selectCurrent().catch(console.error));
 });
})();
