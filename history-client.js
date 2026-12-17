// Consulta de historial.
(()=>{
 'use strict';
 const PAGE_SIZE=100,MAX_CACHE=24,TTL=30000;
 const seriesNames={novelties:'Novedad',blendingIncomes:'Ingreso',blendingDeliveries:'Entrega',warehouseMovements:'Movimiento',incomes:'Ingreso',incomeHistory:'Ingreso',consumptions:'Consumo',warehouseQuantityHistory:'Ajuste',actas:'Documento',inventoryCounts:'Inventario',warehouseInventories:'Inventario'};
 const localSeries=new Set(['novelties','blendingIncomes','blendingDeliveries','incomes','consumptions','warehouseQuantityHistory','actas']);
 const warehouses={plaza:'Plaza Blending',produccion:'Producción',desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'};
 const cache=new Map(),inflight=new Map(),legacyCache=new Map();let metadata=null,documentIndex=[],generation=0,cacheRevision=0,lastScope='',dialog=null,view=0;
 const copy=value=>JSON.parse(JSON.stringify(value));
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function scope(){const auth=window.SKAdminAuth,user=auth?.user?.()||{};return [user.username||'',user.role||'',auth?.token?.()||'',window.SK_SYNC_CONFIG?.apiUrl||''].join('|');}
 function invalidate(){cache.clear();inflight.clear();legacyCache.clear();cacheRevision++;}
 function reset(){invalidate();generation++;}
 function guard(){const current=scope();if(current!==lastScope){lastScope=current;reset();}if(!window.SKAdminAuth?.ready?.())throw new Error('Inicia sesión para consultar el historial.');return current;}
 function validState(value){return value?.version===1&&Number.isSafeInteger(value.epoch)&&value.epoch>=1&&Number.isFinite(Date.parse(value.compactedAt))&&Number.isFinite(Date.parse(value.cutoffAt));}
 function applyState(value,index){
  if(!validState(value))return false;
  if(metadata&&(value.epoch<metadata.epoch||value.epoch===metadata.epoch&&value.compactedAt<metadata.compactedAt))return false;
  if(!metadata||value.epoch!==metadata.epoch||value.compactedAt!==metadata.compactedAt)reset();
  metadata={version:1,epoch:value.epoch,compactedAt:value.compactedAt,cutoffAt:value.cutoffAt};
  if(Array.isArray(index))documentIndex=copy(index);
  return true;
 }
 async function refreshState(){
  if(typeof db==='undefined'||!db||!db.objectStoreNames.contains('historyMetadata'))return;
  const saved=await idbResult(db.transaction('historyMetadata').objectStore('historyMetadata').get('global'));
  if(saved)applyState(saved.historyState,saved.historyDocumentIndex);
 }
 function query(input={}){
  const warehouse=input.warehouse==='production'?'produccion':input.warehouse||'plaza';
  if(!warehouses[warehouse])throw new Error('Selecciona una bodega.');
  const defaults=warehouse==='plaza'?['novelties','actas','blendingIncomes','blendingDeliveries','warehouseQuantityHistory','warehouseInventories','incomes','consumptions']:warehouse==='produccion'?['warehouseMovements','incomes','consumptions','incomeHistory','inventoryCounts','warehouseInventories']:['warehouseMovements','incomes','consumptions','warehouseInventories'];
  const series=[...new Set(input.series||defaults)].sort();
  if(!series.length||series.some(name=>!seriesNames[name]))throw new Error('Selecciona un historial válido.');
  const value={warehouse,series};
  for(const key of ['from','to','assetId','itemId','id','search'])if(String(input[key]??'').trim())value[key]=String(input[key]).trim();
  for(const key of ['from','to'])if(value[key]&&!/^\d{4}-\d{2}-\d{2}$/.test(value[key]))throw new Error('Revisa las fechas de consulta.');
  if(value.from&&value.to&&value.from>value.to)throw new Error('Revisa el intervalo de fechas.');
  value.offset=input.offset??0;value.limit=input.limit??PAGE_SIZE;
  if(!Number.isSafeInteger(value.offset)||value.offset<0||!Number.isSafeInteger(value.limit)||value.limit<1||value.limit>200)throw new Error('La página solicitada no es válida.');
  return value;
 }
 function rowKey(entry){return entry.series+'|'+String(entry.row.id);}
 function checked(result,q){
  if(result?.ok!==true||result.protocol!=='history-v1'||!Array.isArray(result.rows)||!Number.isSafeInteger(result.total)||result.total<0||result.offset!==q.offset||typeof result.hasMore!=='boolean'||result.revision!==undefined&&typeof result.revision!=='string')throw new Error('No se recibió el historial completo.');
  const seen=new Set();
  for(const entry of result.rows){if(!entry?.row?.id||q.id&&entry.row.id!==q.id||!q.series.includes(entry.series)||seen.has(rowKey(entry))||entry.confirmed!==undefined&&typeof entry.confirmed!=='boolean')throw new Error('La página del historial no es válida.');seen.add(rowKey(entry));}
  const end=result.offset+result.rows.length;
  if(result.rows.length>q.limit||end>result.total||result.hasMore!==(end<result.total)||result.hasMore&&result.rows.length!==q.limit)throw new Error('La página del historial está incompleta.');
  return result;
 }
 function unavailable(error){return /solicitud no v[aá]lida|instala el m[oó]dulo de historial|historyQueryV1.*(?:unknown|invalid)/i.test(String(error?.message||''));}
 async function legacyProduction(q,account,started,fresh){
  if(metadata||q.warehouse!=='produccion'||q.itemId||q.series.some(name=>!['warehouseMovements','incomes','consumptions'].includes(name)))throw new Error('Actualiza el servicio central para consultar el historial. Los registros del dispositivo siguen disponibles.');
  const filters={from:q.from||'',to:q.to||'',assetId:q.assetId||''},key=account+'|'+JSON.stringify(filters);let saved=legacyCache.get(key);
  if(!saved||Date.now()-saved.at>=TTL||fresh&&q.offset===0){
   const entries=new Map();let offset=0;
   while(true){
    const result=await window.SKAdminAuth.request('adminProductionMovements',{...filters,offset});
    if(account!==scope()||started!==generation)throw new Error('La consulta cambió. Vuelve a consultar.');
    if(!Array.isArray(result?.rows)||typeof result.more!=='boolean'||result.more&&!result.rows.length)throw new Error('No se recibió el historial completo.');
    let added=0;
    for(const row of result.rows){
     if(!row?.id)throw new Error('La página del historial está incompleta.');
     const series=row.type==='Consumo'?'consumptions':row.type==='Ingreso'?'incomes':'warehouseMovements';
     const entry={series,confirmed:true,row:{id:row.id,fechaISO:row.date,recordedAt:row.timestamp,itemName:row.item,assetId:row.assetId,assetLabel:row.assetLabel,personName:row.person,recordedByName:row.operator,quantity:row.quantity,unit:row.unit,destination:row.destination,type:row.type,syncState:'synced'}};
     if(!entries.has(rowKey(entry)))added++;entries.set(rowKey(entry),entry);
    }
    if(!result.more)break;
    if(!added)throw new Error('El historial cambió durante la consulta. Vuelve a consultar.');
    offset+=result.rows.length;
   }
   saved={at:Date.now(),rows:[...entries.values()]};legacyCache.set(key,saved);while(legacyCache.size>4)legacyCache.delete(legacyCache.keys().next().value);
  }
  const rows=saved.rows.filter(entry=>q.series.includes(entry.series)&&(!q.id||entry.row.id===q.id)&&(!q.search||fold(JSON.stringify(entry.row)).includes(fold(q.search))));
  return {ok:true,protocol:'history-v1',rows:rows.slice(q.offset,q.offset+q.limit),offset:q.offset,total:rows.length,hasMore:q.offset+q.limit<rows.length,archivedAt:null,source:'legacy'};
 }
 async function page(input,options={}){
  const account=guard(),q=query(input),epoch=metadata?.epoch||0;
  const key=account+'|'+epoch+'|'+JSON.stringify(q),saved=cache.get(key);
  if(saved&&!options.fresh&&Date.now()-saved.at<TTL)return copy(saved.value);
  if(navigator.onLine===false)throw new Error('Sin conexión.');
  if(inflight.has(key)&&!options.fresh)return copy(await inflight.get(key));
  const started=generation,cacheAt=cacheRevision;
  const task=(async()=>{
   let response;
   try{response=await window.SKAdminAuth.request('historyQueryV1',q);}
   catch(error){if(!unavailable(error))throw error;response=await legacyProduction(q,account,started,options.fresh);}
   const result=checked(response,q);
   if(account!==scope()||started!==generation)throw new Error('La consulta cambió. Vuelve a consultar.');
   if(cacheAt===cacheRevision){cache.delete(key);cache.set(key,{at:Date.now(),value:copy(result)});while(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value);}
   return result;
  })();
  inflight.set(key,task);
  try{return copy(await task)}finally{if(inflight.get(key)===task)inflight.delete(key);}
 }
 async function collect(input,onProgress){
  const account=guard(),started=generation,q=query({...input,offset:0,limit:200}),rows=[],seen=new Set();let offset=0,total=null,archivedAt,revision;
  do{
   if(account!==scope()||started!==generation)throw new Error('La consulta cambió. Vuelve a exportar.');
   const result=await page({...q,offset},{fresh:true});
   if(total!==null&&(result.total!==total||result.archivedAt!==archivedAt||result.revision!==revision))throw new Error('El historial cambió durante la exportación. Vuelve a exportar.');
   total=result.total;archivedAt=result.archivedAt;revision=result.revision;
   for(const entry of result.rows){const id=rowKey(entry);if(seen.has(id))throw new Error('El historial cambió durante la exportación. Vuelve a exportar.');seen.add(id);rows.push(entry);}
   offset+=result.rows.length;onProgress?.(offset,total);
   if(!result.hasMore)break;
  }while(offset<total);
  if(account!==scope()||started!==generation)throw new Error('La consulta cambió. Vuelve a exportar.');
  if(rows.length!==total)throw new Error('La exportación quedó incompleta. Vuelve a consultar.');
  return rows;
 }
 function rowDate(row){
  if((row.kind==='transfer_in'||row.sourceDeliveryId)&&typeof row.sourceCreatedAt==='string'){
   const original=row.sourceCreatedAt.trim(),dayOnly=/^\d{4}-\d{2}-\d{2}$/.test(original);
   const local=dayOnly?original+'T00:00:00-05:00':/^\d{4}-\d{2}-\d{2}T/.test(original)&&!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(original)?original+'-05:00':original;
   const stamp=Date.parse(local);
   if(Number.isFinite(stamp)&&(!dayOnly||new Date(stamp).toISOString().slice(0,10)===original))return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(stamp);
  }
  const value=row.fechaNovedad||row.fechaISO||row.fecha||row.date||row.countedAt||row.sourceCreatedAt||row.recordedAt||row.occurredAt||row.createdAt||row.updatedAt||'';
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
  const stamp=Date.parse(value);return Number.isFinite(stamp)?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(stamp):'';
 }
 async function localPage(input,{pendingOnly=false}={}){
  const account=guard(),q=query(input),values=[];
  if(q.warehouse==='plaza'&&typeof all==='function'){
   for(const series of q.series.filter(name=>localSeries.has(name))){
    for(const row of await all(series)){
     if(row.deleted||pendingOnly&&row.syncState!=='pending')continue;
     if(series==='warehouseQuantityHistory'&&row.warehouse&&row.warehouse!=='plaza')continue;
     const date=rowDate(row);
     if(q.id&&row.id!==q.id||q.assetId&&row.assetId!==q.assetId||q.itemId&&row.itemId!==q.itemId||q.from&&date<q.from||q.to&&date>q.to||q.search&&!fold(JSON.stringify(row)).includes(fold(q.search)))continue;
     values.push({series,row,confirmed:row.syncState==='synced'&&!row.syncRejected&&!row.syncError&&!row.pending&&!row.bridgePending});
    }
   }
  }
  values.sort((a,b)=>rowDate(b.row).localeCompare(rowDate(a.row))||String(b.row.recordedAt||b.row.createdAt||'').localeCompare(String(a.row.recordedAt||a.row.createdAt||''))||rowKey(a).localeCompare(rowKey(b)));
  if(account!==scope()||!window.SKAdminAuth?.ready?.())throw new Error('La sesión cambió.');
  return {ok:true,protocol:'history-v1',rows:values.slice(q.offset,q.offset+q.limit),total:values.length,offset:q.offset,hasMore:q.offset+q.limit<values.length,offline:true};
 }
 function describe(entry){
  const r=entry.row,type=entry.series==='actas'?(r.tipo==='OFICIO'?'Oficio':'Acta')+' '+(r.sinNumero?'sin número':r.consecutivo??''):r.descripcion||r.movementType||r.type||seriesNames[entry.series]||entry.series;
  return {date:rowDate(r),type,item:r.assetLabel||r.itemName||r.nombreRepuesto||r.name||r.item||r.assetId||r.itemId||'',person:r.recipientName||r.returnedByName||r.personName||r.mecanicoNombre||r.responsableNombre||r.person||r.dirigidoA||r.destinatario||'',operator:r.registeredByName||r.recordedByName||r.registradoPorNombre||r.operatorName||r.actorName||r.registeredBy||r.recordedBy||r.registradoPor||'',quantity:r.physical??r.quantity??r.cantidad??r.count??'',unit:r.unit||r.unidad||'',notes:r.observaciones||r.notes||r.motivo||r.asunto||'',destination:r.minaActual||r.areaActual?window.SKAssetRules.custody(r).location:window.SKAssetRules.displayLocation(r.destinationMine||r.destination||r.ubicacion||r.area),pending:r.syncState==='pending',confirmation:confirmation(entry)};
 }
 function confirmation(entry){const r=entry.row;if(r.syncRejected||r.syncError||['rejected','conflict'].includes(r.status)||['rejected','conflict'].includes(r.syncState))return 'Rechazado';if(r.pending||r.bridgePending||r.syncState==='pending'||r.status==='pending'||r.noveltyAction?.status==='pending')return 'Pendiente';if(entry.confirmed!==true)return 'Sin confirmar';return r.deleted?'Eliminado':r.reversed||r.reversedAt?'Revertido':'Confirmado';}
 function productionRow(entry){
  const r=entry.row,labels={income:'Ingreso',opening:'Apertura',initial:'Apertura',delivery:'Entrega',assignment:'Asignación',loan:'Préstamo',return:'Devolución',transfer_in:'Traslado recibido',transfer_out:'Traslado enviado',quantity_adjustment:'Ajuste'};
  return {id:r.id,date:rowDate(r),timestamp:r.sourceCreatedAt||r.recordedAt||r.createdAt||'',type:r.type||labels[r.kind]||seriesNames[entry.series],item:r.itemName||r.nombreRepuesto||r.partId||r.itemId||'',assetId:r.assetId||'',assetLabel:r.assetLabel||r.maquina||'',person:r.responsableNombre||r.personName||r.recipientName||r.returnedByName||'',destination:r.destination||'',unit:r.unit||'unidades',operator:r.recordedByName||r.registradoPorNombre||r.registradoPor||'',quantity:r.quantity??r.cantidad??r.delta??null};
 }
 function productionConfirmed(entry){const r=entry.row;return entry.confirmed===true&&!!r?.id&&!r.deleted&&!r.pending&&!r.syncRejected&&!r.syncError&&!r.bridgePending&&![r.status,r.syncState].some(value=>value&&value!=='synced')&&(entry.series!=='incomes'||!r.sourceWarehouseMovementId&&!r.sourceDeliveryId);}
 function documentLink(row){for(const key of ['url','enlace','link','driveUrl','documentUrl','actaUrl','actaEnlace'])try{const value=new URL(row[key]);if(['https:','http:'].includes(value.protocol))return value.href;}catch{}return '';}
 function details(entry){
  const r=entry.row,doc=documentLink(r),lines=[];
  for(const [label,key] of [['Estado','estado'],['Ubicación','ubicacion'],['Responsable','responsableNombre'],['Mina actual','minaActual'],['Área actual','areaActual'],['Área registrada','areaAsignada'],['Saldo anterior','balanceBefore'],['Saldo final','balanceAfter'],['Registrado','recordedAt']])if(r[key]!==undefined&&r[key]!=='')lines.push('<p><b>'+label+':</b> '+esc(key==='ubicacion'?window.SKAssetRules.displayLocation(r[key]):r[key])+'</p>');
  if(r.reversed||r.reversedAt)lines.push('<p>Revertido</p>');
  if(doc)lines.push('<p><a href="'+esc(doc)+'" target="_blank" rel="noopener noreferrer">Abrir documento</a></p>');
  if(Array.isArray(r.rows))lines.push('<div class="skHistoryTable"><table><thead><tr><th>Elemento</th><th>Saldo</th><th>Conteo físico</th><th>Diferencia</th></tr></thead><tbody>'+r.rows.map(item=>'<tr><td>'+esc(item.name||item.itemName||item.itemId)+'</td><td>'+esc(item.expected??item.before??'')+'</td><td>'+esc(item.physical??item.quantity??'')+'</td><td>'+esc(item.difference??'')+'</td></tr>').join('')+'</tbody></table></div>');
  return lines.join('');
 }
 function actions(entry,warehouse,asset){
  const r=entry.row,auth=window.SKAdminAuth;if(warehouse!=='plaza'||!r?.id||entry.confirmed!==true||r.deleted||!['Confirmado','Revertido'].includes(confirmation(entry))||!auth?.ready?.())return [];
  if(entry.series==='actas'&&auth.canView?.('actas'))return [{id:'document',label:'Abrir registro'}];
  if(!auth.isAdmin?.())return [];
  if(entry.series==='novelties'&&auth.retiredReadOnly?.(asset))return [];
  if(entry.series==='novelties')return [...(!r.reversed&&!r.reversedAt&&!r.reversado?[{id:'edit',label:'Editar novedad'},{id:'revert',label:'Revertir novedad'}]:[]),{id:'delete',label:'Eliminar novedad'}];
  if(['blendingIncomes','blendingDeliveries'].includes(entry.series)&&!r.assetId&&!r.reversed&&!r.reversado&&!['REVERSIÓN','DEVOLUCIÓN'].includes(r.movementType)&&r.deliveryType!=='PRÉSTAMO')return [{id:'movement',label:'Revertir movimiento'}];
  return [];
 }
 async function act(input,action){
  const account=guard(),selection=query(input),result=await page({...selection,offset:0,limit:1},{fresh:true}),entry=result.rows[0];
  if(account!==scope()||!entry||!actions(entry,selection.warehouse).some(item=>item.id===action))throw new Error('El registro cambió o tu cuenta no permite esta acción. Vuelve a consultar.');
  const selected={...entry.row,syncState:'synced'};dialog?.close();
  if(action==='document'){await window.SKAdminNav?.go?.('actas');await window.SKActasAdmin.edit(selected.id,selected);}
  else if(action==='movement')await window.SKPlazaMovements.reverseRecord(selected,entry.series);
  else if(action==='edit'){await window.SKAdminNav?.go?.('novelties');await window.SKNoveltyEdit.open(selected.id,selected);}
  else await window.SKAssetHistoryUI.changeNovelty(selected.id,action,selected);
  invalidate();return selected;
 }
 function csvCell(value){let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
 function csv(rows){
  const lines=[['Fecha','Tipo','Elemento','Persona','Registrado por','Cantidad','Unidad','Destino','Observaciones','Estado','Enlace']];
  for(const entry of rows){const r=describe(entry);lines.push([r.date,r.type,r.item,r.person,r.operator,r.quantity,r.unit,r.destination,r.notes,r.confirmation,documentLink(entry.row)]);
   for(const item of entry.row.rows||[])lines.push([r.date,'Detalle de inventario',item.name||item.itemName||item.itemId,'',r.operator,item.physical??item.quantity,item.unit||'','',`Saldo: ${item.expected??item.before??''}; Diferencia: ${item.difference??''}`,r.confirmation,'']);
  }
  return '\ufeff'+lines.map(line=>line.map(csvCell).join(';')).join('\r\n');
 }
 function download(rows){const url=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='historial-'+new Date().toISOString().slice(0,10)+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function mount(){
  if(dialog)return dialog;
  dialog=document.createElement('dialog');dialog.id='skHistoryDialog';dialog.className='skHistoryDialog';
  dialog.innerHTML='<header><h2>Historial</h2><button type="button" data-close>Cerrar</button></header><form data-filters><label>Desde<input name="from" type="date"></label><label>Hasta<input name="to" type="date"></label><label class="skHistorySearch">Buscar<input name="search" type="search" autocomplete="off"></label><button type="submit">Consultar</button><button type="button" data-export>Exportar CSV</button></form><p data-status role="status" aria-live="polite"></p><div data-pending></div><div data-rows></div><footer><button type="button" data-prev>Anterior</button><button type="button" data-next>Siguiente</button></footer>';
  document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{view++;dialog.querySelector('[data-rows]').replaceChildren();dialog.querySelector('[data-pending]').replaceChildren();});return dialog;
 }
 async function open(input={}){
  const account=guard();await refreshState();const box=mount(),ticket=++view,base=query(input),form=box.querySelector('form'),status=box.querySelector('[data-status]'),rowsHost=box.querySelector('[data-rows]'),pendingHost=box.querySelector('[data-pending]'),prev=box.querySelector('[data-prev]'),next=box.querySelector('[data-next]'),exportButton=box.querySelector('[data-export]');
  let offset=0,busy=false,currentQuery=base;
  box.querySelector('h2').textContent=input.title||'Historial · '+warehouses[base.warehouse];
  for(const key of ['from','to','search'])form.elements[key].value=base[key]||'';
  const active=()=>view===ticket&&account===scope()&&window.SKAdminAuth?.ready?.();
  let assetsById=new Map();
  function html(entries){return entries.map(entry=>{const row=describe(entry),buttons=actions(entry,base.warehouse,assetsById.get(entry.row.assetId)).map(action=>'<button type="button" data-history-action="'+action.id+'" data-series="'+entry.series+'" data-record="'+esc(entry.row.id)+'">'+action.label+'</button>').join('');return '<details class="skHistoryRow"><summary><time>'+esc(row.date||'Sin fecha')+'</time><strong>'+esc(row.type)+'</strong><span>'+esc(row.item)+'</span><span>'+esc([row.quantity,row.unit].filter(v=>v!==''&&v!==undefined).join(' '))+'</span>'+(row.confirmation!=='Confirmado'?'<small>'+esc(row.confirmation)+'</small>':'')+'</summary><div>'+[row.person&&'<p><b>Responsable:</b> '+esc(row.person)+'</p>',row.operator&&'<p><b>Registrado por:</b> '+esc(row.operator)+'</p>',row.destination&&'<p>'+esc(row.destination)+'</p>',row.notes&&'<p>'+esc(row.notes)+'</p>',details(entry),buttons?'<div class="skHistoryActions">'+buttons+'</div>':''].filter(Boolean).join('')+'</div></details>';}).join('');}
  async function load(fresh=false){
   if(busy)return;busy=true;prev.disabled=next.disabled=exportButton.disabled=true;status.textContent='Consultando…';rowsHost.replaceChildren();pendingHost.replaceChildren();
   try{
    currentQuery=query({...base,from:form.elements.from.value,to:form.elements.to.value,search:form.elements.search.value,offset});
    const offline=navigator.onLine===false,result=offline?await localPage(currentQuery):await page(currentQuery,{fresh});
    if(!active())return;
    if(result.rows.some(entry=>entry.series==='novelties')&&typeof all==='function'){
     assetsById=new Map((await all('assets')).map(asset=>[asset.id,asset]));
     if(!active())return;
    }
    let confirmed=result.rows;
    if(!offline&&offset===0){const pending=await localPage({...currentQuery,offset:0,limit:200},{pendingOnly:true});if(!active())return;const pendingIds=new Set(pending.rows.map(rowKey));confirmed=confirmed.filter(entry=>!pendingIds.has(rowKey(entry)));pendingHost.innerHTML=pending.total?'<h3>Pendientes en este dispositivo</h3>'+html(pending.rows)+(pending.hasMore?'<p>Consulta los demás pendientes en Sincronización.</p>':''):'';}
    rowsHost.innerHTML=html(confirmed)||'<p>No hay registros.</p>';
    status.textContent=(offline?'Sin conexión · Registros recientes · ':'')+(result.total?`${result.offset+1}–${result.offset+result.rows.length} de ${result.total}`:'Sin registros')+(result.source==='legacy'?' · Actualiza el servicio central para habilitar el archivo.':'');
    prev.disabled=offset===0;next.disabled=!result.hasMore;exportButton.disabled=offline;
   }catch(error){if(active()){status.textContent=error.message;prev.disabled=offset===0;next.disabled=true;exportButton.disabled=false;}}
   finally{busy=false;}
  }
  form.onsubmit=event=>{event.preventDefault();if(busy)return;offset=0;void load(true);};prev.onclick=()=>{if(busy)return;offset=Math.max(0,offset-base.limit);void load();};next.onclick=()=>{if(busy)return;offset+=base.limit;void load();};
  exportButton.onclick=async()=>{
   if(busy)return;busy=true;exportButton.disabled=prev.disabled=next.disabled=true;
   try{const selection=query({...base,from:form.elements.from.value,to:form.elements.to.value,search:form.elements.search.value});const rows=await collect(selection,(n,total)=>{if(active())status.textContent=`Exportando ${n} de ${total}…`;});if(active()){download(rows);status.textContent=rows.length+' registros exportados.';}}
   catch(error){if(active())status.textContent=error.message;}finally{busy=false;exportButton.disabled=false;prev.disabled=offset===0;next.disabled=true;}
  };
  box.onclick=async event=>{const button=event.target.closest?.('[data-history-action]');if(!button||button.disabled)return;button.disabled=true;try{await act({warehouse:base.warehouse,series:[button.dataset.series],id:button.dataset.record},button.dataset.historyAction);}catch(error){if(active())status.textContent=error.message;else alert(error.message);}finally{button.disabled=false;}};
  if(!box.open)box.showModal();await load();return box;
 }
 function attach(host,options){
  if(!host)return;let button=host.querySelector('[data-sk-history]');if(!button){button=document.createElement('button');button.type='button';button.dataset.skHistory='true';button.className='skHistoryButton';button.textContent='Historial';host.append(button);}
  button.onclick=()=>open(typeof options==='function'?options():options).catch(error=>alert(error.message));return button;
 }
 async function record(input){const entry=(await page({...input,offset:0,limit:1},{fresh:true})).rows[0];if(entry&&(entry.confirmed!==true||!['Confirmado','Revertido','Eliminado'].includes(confirmation(entry))))throw new Error('Este registro no está confirmado. Revisa su estado antes de usarlo.');return entry?.row||null;}
 window.SKHistoryClient={page,collect,localPage,query,describe,productionRow,productionConfirmed,csv,open,attach,actions,act,record,applyState,refreshState,state:()=>metadata?{...metadata}:null,documentIndex:()=>copy(documentIndex),invalidate};
 window.addEventListener('skweb-db-ready',()=>refreshState().catch(console.error));
 window.addEventListener('skweb-synced',()=>{invalidate();void refreshState().catch(console.error);});
 window.addEventListener('skadmin-permissions',()=>{if(lastScope!==scope()){lastScope=scope();reset();dialog?.close();}});
})();
