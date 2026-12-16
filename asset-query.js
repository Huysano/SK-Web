// Consulta independiente: solo lee el inventario y sus movimientos; nunca abre el editor.
(()=>{
 'use strict';
 const text=value=>String(value??'').trim();
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(text(value))?value.split('-').reverse().join('/'):value;
 let rows=[],filtered=[],visible=[],data={},selectedId='',version=0;
 let detailOpen=false;
 let refreshFrame=0;
 let revision=0,changedNumberId='';
 function numberChanged({old,updated}){
  const search=find('assetQuerySearch'),filter=find('assetQueryClass');
  if(!search||filter.value&&classKey(filter.value)!==classKey(classModel(updated).clase))return;
  // La corrección del consecutivo no invalida una búsqueda por marca o serial.
  if(search.value){
   const previous=rows.find(row=>row.asset.id===old.id);
   const query=window.SKAssetSearch.query(search.value);
   if(!previous||!query.matchesIndex(previous.searchIndex))return;
  }
  changedNumberId=updated.id;
 }
 // Anchos de Excel (caracteres) y del PDF horizontal (puntos).
 const widths={label:[22,55],model:[18,49],manufacturer:[20,66],mark:[12,44],markNumber:[13,35],number:[8,26],
  serial:[19,58],mine:[20,53],location:[30,63],state:[22,64],responsible:[32,82],arrival:[17,65],acta:[45,42],
  noveltyStamp:[25,65],noveltyTitle:[38,86]};
 const noveltyColumns=[
  {key:'noveltyStamp',title:'Fecha y hora',fullTitle:'Fecha y hora de última novedad'},
  {key:'noveltyTitle',title:'Novedad',fullTitle:'Última novedad'}
 ];
 let shownColumns=[];
 const manualWidths=new Map();
 const minColumnWidth=48;
 const sortCriteria=[];
 const collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
 const classKey=value=>text(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const clean=value=>/^no aplica$/i.test(text(value))?'':text(value);
 const find=id=>document.getElementById(id);
 const lockIcon='<svg class="assetQueryLock" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="8.5" width="13" height="9" rx="2"/><path d="M6 8.5v-3a4 4 0 0 1 8 0v3M10 12v2"/></svg>';
 function classModel(asset){
  const raw=clean(asset.clase).replace(/\s+/g,' '),model=clean(asset.modelo);
  const family=raw.match(/^(YT|Columnas?)(?=\b|\d)[\s.-]*(.*)$/i);
  if(!family)return {clase:raw,label:raw,model,equipment:false};
  const clase=/^yt$/i.test(family[1])?'YT':'Columna';
  const suffix=family[2];
  const base=suffix&&!/^\d/.test(suffix)&&suffix.toLowerCase()!==model.toLowerCase()?raw:clase;
  const series=(model||(base===clase?suffix:'')).replace(/^(?:YT|Columnas?)[\s.-]*(?=\d)/i,'');
  return {clase:base,label:series?base+'.'+series:base,model:'',equipment:true};
 }

 const field=(name,value,wide=false)=>`<div${wide?' class="assetQueryWide"':''}><dt>${esc(name)}</dt><dd>${esc(text(value)||'No registrado')}</dd></div>`;
 const group=(name,fields)=>`<section class="assetQueryGroup"><h4>${esc(name)}</h4><dl>${fields}</dl></section>`;

 function applyColumnWidths(table){
  // max-content mide el encabezado y todas las filas filtradas, incluso fuera de la ventana.
  const tracks=shownColumns.map(({key})=>manualWidths.has(key)?manualWidths.get(key)+'px':'max-content');
  table.style.setProperty('--asset-query-columns',tracks.join(' '));
 }

 function bindColumnWidths(list){
  const table=list.querySelector('table');
  const currentWidth=grip=>Math.round(grip.parentElement.getBoundingClientRect().width);
  function resize(grip,value){
   const width=Math.max(minColumnWidth,Math.round(value));
   manualWidths.set(grip.dataset.widthKey,width);
   applyColumnWidths(table);
   grip.setAttribute('aria-valuenow',width);
   grip.setAttribute('aria-valuetext',width+' píxeles');
  }
  list.addEventListener('focusin',event=>{
   const grip=event.target.closest('[data-width-key]');
   if(grip){
    const width=currentWidth(grip);
    grip.setAttribute('aria-valuenow',width);
    grip.setAttribute('aria-valuetext',width+' píxeles');
   }
  });
  list.addEventListener('keydown',event=>{
   const grip=event.target.closest('[data-width-key]');
   if(!grip||!['ArrowLeft','ArrowRight'].includes(event.key))return;
   event.preventDefault();
   resize(grip,currentWidth(grip)+(event.key==='ArrowRight'?12:-12));
  });
  list.addEventListener('pointerdown',event=>{
   const grip=event.target.closest('[data-width-key]');
   if(!grip||event.button!==0||!event.isPrimary)return;
   event.preventDefault();
   grip.focus({preventScroll:true});
   const startWidth=currentWidth(grip),startX=event.clientX,id=event.pointerId;
   grip.setPointerCapture(id);
   function move(pointer){
    if(pointer.pointerId===id)resize(grip,startWidth+pointer.clientX-startX);
   }
   function finish(){
    grip.removeEventListener('pointermove',move);
   }
   grip.addEventListener('pointermove',move);
   grip.addEventListener('lostpointercapture',finish,{once:true});
  });
  find('assetQueryAutoWidth').addEventListener('click',()=>{
   manualWidths.clear();applyColumnWidths(table);
  });
 }

 function mount(){
  if(document.getElementById('assetQuery'))return;
  const main=document.querySelector('main');if(!main)return;
  const section=document.createElement('section');section.id='assetQuery';section.className='view';
  section.innerHTML=`<div class="sectionHead"><h2>Consultar activos fijos</h2></div>
   <div id="assetQueryPicker">
    <div class="assetPickerFilters">
     <div class="assetPickerClass"><label for="assetQueryClassInput">Clase</label>
      <input id="assetQueryClassInput" type="search" autocomplete="off" aria-expanded="false" aria-controls="assetQueryClasses" placeholder="Mostrando todas las clases — elige o busca">
      <select id="assetQueryClass" hidden aria-label="Clase seleccionada"><option value="">Todas las clases</option></select>
      <div id="assetQueryClasses" hidden></div>
     </div>
     <div class="assetQuerySearchActions">
      <label for="assetQuerySearch">Activo<input id="assetQuerySearch" type="search" autocomplete="off" aria-controls="assetQueryList" aria-describedby="assetQueryCount" placeholder="Clase, modelo, fabricante, marca, n.º de marca, serial, responsable o fecha…"></label>
      <div class="assetQueryExports"><button type="button" id="assetQueryExcel" disabled>Descargar Excel</button><button type="button" id="assetQueryPdf" disabled>Descargar PDF</button></div>
     </div>
     <div class="assetPickerMeta"><small id="assetQueryCount" role="status"></small>
      <button type="button" id="assetQueryOpenDetail" aria-controls="assetQueryDetail" disabled>Ver ficha</button>
      <button type="button" id="assetQueryAutoWidth" aria-controls="assetQueryList" title="Ajustar cada columna a su encabezado y al dato más ancho de los resultados" disabled>Autoajustar columnas</button>
     </div>
    </div>
    <div id="assetQueryOrder" role="group" aria-label="Orden de los resultados" hidden>
     <select id="assetQueryAddOrder" aria-label="Agregar criterio de orden"></select>
     <div id="assetQueryPriorities" role="group" aria-label="Prioridad de los criterios"></div>
    </div>
    <div id="assetQueryList" class="assetPickerRows" role="region" aria-label="Activos encontrados" tabindex="0">
     <table><thead></thead><tbody></tbody></table>
    </div>
   </div><div id="assetQueryDetail" hidden></div>`;
  main.append(section);
  const search=find('assetQuerySearch'),classInput=find('assetQueryClassInput');
  bindColumnWidths(find('assetQueryList'));
  function filterChanged(){
   changedNumberId='';selectedId='';draw();find('assetQueryList').scrollTop=0;
  }
  window.SKAssetOwnership.bindClassFilter(classInput.parentElement,classInput,find('assetQueryClasses'),find('assetQueryClass'),()=>{
   search.value='';filterChanged();search.focus();
  });
  search.addEventListener('input',filterChanged);
  search.addEventListener('keydown',event=>{
   const first=find('assetQueryList').querySelector('.assetQueryLink');
   if(event.key==='ArrowDown'&&first){event.preventDefault();first.focus()}
   if(event.key==='Enter'&&visible.length===1){event.preventDefault();first?.click()}
  });
  find('assetQueryAddOrder').addEventListener('change',event=>changeSort(event.target.value,'toggle'));
  section.addEventListener('click',event=>{
   const button=event.target.closest('button[data-sort-key]');
   if(!button)return;
   const {sortKey,sortAction}=button.dataset;
   const fromHeader=!!button.closest('th');
   changeSort(sortKey,sortAction);
   const host=find(fromHeader?'assetQueryList':'assetQueryPriorities');
   const focus=host.querySelector(`button[data-sort-key="${sortKey}"][data-sort-action="${sortAction}"]`)||
    host.querySelector(`button[data-sort-key="${sortKey}"]`)||
    (find('assetQueryAddOrder').getClientRects().length?find('assetQueryAddOrder'):
     find('assetQueryList').querySelector(`th button[data-sort-key="${sortKey}"]`));
   focus.focus({preventScroll:true});
  });
  find('assetQueryExcel').addEventListener('click',()=>exportResults('xlsx'));
  find('assetQueryPdf').addEventListener('click',()=>exportResults('pdf'));
  const list=find('assetQueryList');
  const openDetail=find('assetQueryOpenDetail');
  let listLeft=0,listTop=0;
  list.addEventListener('click',event=>{
   if(event.target.closest('a[href]'))return;
   const row=event.target.closest('tr[data-query-asset-id]');if(!row)return;
   const previous=list.querySelector('.assetRowSelected');
   selectedId=selectedId===row.dataset.queryAssetId?'':row.dataset.queryAssetId;
   if(previous){
    previous.classList.remove('assetRowSelected');
    previous.querySelector('button.assetQueryLink').setAttribute('aria-pressed','false');
   }
   if(selectedId){
    row.classList.add('assetRowSelected');
    row.querySelector('button.assetQueryLink').setAttribute('aria-pressed','true');
   }
   openDetail.disabled=!selectedId;
  });
  openDetail.addEventListener('click',()=>{
   if(!selectedId)return;
   listLeft=list.scrollLeft;listTop=list.scrollTop;
   detailOpen=true;showSelection();
   find('assetQueryTitle')?.focus();
  });
  find('assetQueryDetail').addEventListener('click',event=>{
   if(!event.target.closest('[data-back-to-assets]'))return;
   detailOpen=false;showSelection();
   openDetail.focus({preventScroll:true});
   list.scrollTo(listLeft,listTop);
  });
  const style=document.createElement('style');style.textContent=`
   #assetQuery .sectionHead{gap:12px;flex-wrap:wrap}
   #assetQueryList tbody tr{cursor:pointer}
   #assetQueryList .assetQueryLink{background:none;border:0;padding:0;color:#15547a;text-align:left;font:inherit}
   #assetQueryList a.assetQueryLink{text-decoration:underline}
   #assetQuery .assetQueryLock{width:1.1em;height:1.1em;vertical-align:-.16em;margin-right:.32em;flex:none}
   #assetQueryList .assetRowLost{background:#f1eaff;box-shadow:inset 4px 0 #8050b0}
   #assetQueryList .assetExternalMine{background:#fff1cf;color:#653700;border-inline-start:3px solid #b7791f;border-radius:.25rem;padding-inline:.32em;font-weight:600}
   #assetQueryList .assetRowLost:is(:hover,:focus-within){background:#e7dafb}
   #assetQueryList .assetRowLost :is(button.assetQueryLink,.assetStateValue){color:#552786;font-weight:650}
   #assetQuery button:focus-visible{outline:3px solid #3981aa;outline-offset:2px}
   #assetQueryDetail[hidden]{display:none}
   #assetQuery .assetQueryCard{border:1px solid #cdd9e2;border-radius:14px;background:#fff;padding:20px;overflow-wrap:anywhere}
   #assetQuery h3{margin:12px 0 18px;line-height:1.4;font-size:1.15rem}
   #assetQueryTitle{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem .75rem}
   #assetQuery .assetQueryState{display:inline-flex;align-items:center;border-radius:7px;padding:.3rem .65rem;color:#174763;background:#e5f1f9;font-size:.9rem;font-weight:600}
   #assetQuery .assetQueryCard.isRetired{border-color:#a6afb8;background:#f4f5f6}
   #assetQuery .assetQueryState.isRetired{color:#293a46;background:#d8dde1}
   #assetQuery .assetQueryCard.isLost{background:#faf7ff;border-color:#c2abdf;box-shadow:inset 5px 0 #8050b0}
   #assetQuery .assetQueryCard.isLost .assetQueryState{color:#fff;background:#633493}
   #assetQuery h4{margin:20px 0 12px;padding-bottom:9px;border-bottom:1px solid #dce4ea;font-size:.95rem;color:#254b65;text-transform:uppercase}
   #assetQuery dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:0}
   #assetQuery dt{font-size:.78rem;font-weight:700;color:#526777;text-transform:uppercase;margin-bottom:4px}
   #assetQuery dd{margin:0;white-space:pre-wrap;line-height:1.45}
   #assetQuery .assetQueryWide{grid-column:1/-1}
   #assetQuery .assetHistory{margin:20px 0 0}
   @media(max-width:420px){#assetQuery dl{grid-template-columns:minmax(0,1fr)}#assetQuery .assetQueryCard{padding:16px}}
  `;document.head.append(style);
 }

 function exportResults(format){
  if(!visible.length||!window.SKAdminAuth?.canView?.('assetQuery'))return;
  const name=find('assetQueryClass').value||'Todas las clases';
  const filename='Activos - '+name.replace(/[\\/:*?"<>|]/g,'-');
  const headers=shownColumns.map(col=>col.key==='number'?col.title:col.fullTitle||col.title);
  const values=visible.map(row=>shownColumns.map(col=>clean(row.values[col.key])||(col.key==='noveltyTitle'?'Sin novedades':'')));
  if(format==='xlsx'){
   window.SKDownloadTableExcel([headers,...values],filename+'.xlsx',false,'Activos',shownColumns.map(col=>widths[col.key][0]));
   return;
  }
  const links=[],linkColumn=shownColumns.findIndex(col=>col.key==='acta');
  if(linkColumn>=0)values.forEach((cells,index)=>{
   const url=cells[linkColumn];
   if(url){links[index]={[linkColumn]:url};cells[linkColumn]='Ver acta'}
  });
  window.SKDownloadTablePdf({title:'Consultar activos fijos',rangeTitle:visible.length===1?'1 activo encontrado':visible.length+' activos encontrados',
   headers,widths:shownColumns.map(col=>widths[col.key][1]),values,links},filename+'.pdf');
 }

 function drawDetail(projection){
  const host=document.getElementById('assetQueryDetail');
  if(!projection){host.replaceChildren();return;}
  const a=projection.asset,canonical=window.SKAssetFields.canonical(a);
  const identity=classModel(a);
  const person=(data.personal||[]).find(row=>a.asignadaId&&row.id===a.asignadaId);
  const assigned=projection.assigned||{name:person?.nombre,document:person?.documento,area:person?.area,cargo:person?.cargo};
  const column=/^columnas?\b/i.test(text(a.clase));
  const selfRescuer=/autorrescatador/i.test(text(a.clase));
  const singleMark=!!text(a.nuevaMarca)&&text(a.nuevaMarca).toLowerCase()!=='no aplica'&&!/^(yt(?:\b|\d)|columnas?\b)/i.test(text(a.clase));
  const previousMark=[a.marcaPrevia,canonical.marcaActual].find(value=>text(value)&&text(value).toLowerCase()!=='no aplica'&&text(value).toLowerCase()!==text(a.nuevaMarca).toLowerCase());
  const lost=window.SKAssetHistory.isLost(a),retired=window.SKAssetHistory.isRetired(a);
  const latest=projection.noveltySummary===undefined?{date:a.fechaNovedad,time:a.horaNovedad,title:a.descripcionNovedad}:projection.noveltySummary;
  const stateText=retired&&!window.SKAssetHistory.isRetiredState(a.estado)?'Dado de baja':clean(a.estado)||'Sin registrar';
  const state=lost&&!retired?lockIcon+esc(window.SKAssetOwnership.pickerValues(a).state):'Estado · '+esc(stateText);
  host.innerHTML=`<article class="assetQueryCard${retired?' isRetired':lost?' isLost':''}" aria-labelledby="assetQueryTitle">
   <button type="button" data-back-to-assets>Volver a la lista</button>
   <h3 id="assetQueryTitle" tabindex="-1"><span>${esc(window.SKAssetOwnership.label(a))}</span><span class="assetQueryState${retired?' isRetired':''}">${state}</span></h3>
   ${group('Información principal',[
    field('Clase',identity.clase),field('Modelo',a.modelo||(identity.equipment?identity.label.slice(identity.clase.length+1):'')),
    column&&window.SKAssetOwnership.isSK(a)?'':field('Serial',a.serial||window.SKAssetRules?.serialStatusLabel(a)),
    field('Fabricante',a.fabricante||a.marcaComercial),
    field('Marca actual',(singleMark?a.nuevaMarca:canonical.marcaActual)||(a.marcaInternaNoRegistra?'No registra':'')),
    singleMark?(previousMark?field('MARCA ANTERIOR',previousMark):''):field('No. de marca actual',canonical.numeroMarcaActual)+field('Nueva marca',a.nuevaMarca)+field('Marca anterior',a.marcaPrevia),
    column||text(a.largo)?field('Largo (ft)',a.largo):'',
    selfRescuer||text(a.estadoVisor)?field('Color del visor',a.estadoVisor):'',
    field('¿Marcada físicamente?',a.marcada),field('Mina propietaria',a.mina),field('Mina de origen',a.minaOrigen),
    field('Fecha de ingreso',date(a.fechaIngreso)||'Sin registro')
   ].join(''))}
   ${group('Última novedad / estado actual',[
    field('Traslado permanente',projection.transferLabel),field('Ubicación',a.ubicacion,true),field('Estado',stateText),field('Disponible para operación',a.disponibleEntrega),
    field('Fecha de novedad',date(latest?.date)),field('Hora de novedad',latest?.time),
    field('Descripción de la novedad',latest?.title,true),
    field('Responsable',a.nombreResponsable),field('Documento responsable',a.documentoResponsable),
    field('Bodeguero/a',a.nombreBodeguero),field('Documento bodeguero/a',a.documentoBodeguero)
   ].join(''))}
   ${group('Asignación',[
    field('Área asignada',a.areaAsignada||assigned.area,true),
    field('Funcionario asignado',assigned.name||(a.asignadaId?'Colaborador no encontrado':'Sin asignar')),
    field('Documento',assigned.document),field('Área del funcionario',assigned.area),field('Cargo',assigned.cargo)
   ].join(''))}
   ${group('Información adicional',field('Número de clase (#)',canonical.numeroClase||a.orden)+field('Observaciones',a.observaciones,true))}
   ${a.hasAccessories!=null||(Array.isArray(a.accessories)&&a.accessories.length)?group('Accesorios',field('¿Trae accesorios?',a.hasAccessories===false?'No':a.hasAccessories===true||a.accessories?.length?'Sí':'Sin especificar')+((Array.isArray(a.accessories)?a.accessories:[]).map((row,index)=>field('Accesorio '+(index+1),typeof row==='string'?row:row.description,true)).join(''))):''}
   <section class="assetHistory" id="assetQueryHistory" aria-label="Historial del activo"></section>
   ${identity.equipment?'<details id="assetProductionMovements"><summary>Movimientos y repuestos de Producción</summary><div></div></details>':''}
  </article>`;
  const production=host.querySelector('#assetProductionMovements');
  production?.addEventListener('toggle',()=>{
    if(production.open)window.SKProductionMovements?.forAsset(production.querySelector('div'),a.id);
  });
  void showHistory(host.querySelector('#assetQueryHistory'),projection);
 }

 async function readActas(ids,{historical=false}={}){
  const keys=[...new Set(ids.filter(Boolean))];
  if(!keys.length)return [];
  const store=db.transaction('actas').objectStore('actas');
  const result=(await Promise.all(keys.map(id=>idbResult(store.get(id))))).filter(Boolean);
  if(historical&&navigator.onLine&&window.SKHistoryClient){
   const found=new Set(result.map(row=>row.id));
   const archived=await Promise.all(keys.filter(id=>!found.has(id)).slice(0,10).map(id=>window.SKHistoryClient.record({warehouse:'plaza',series:['actas'],id})));
   result.push(...archived.filter(Boolean));
  }
  return result;
 }

 async function showHistory(host,{asset,events,noveltySummary}){
  if(!host)return;
  const ids=events.map(entry=>entry.raw.actaId).filter(Boolean);
  let documents=[];
  if(ids.length){
   host.textContent='Cargando historial…';
   try{
    documents=await readActas(ids,{historical:true});
   }catch(error){console.error('Lectura de actas del activo:',error)}
   if(!host.isConnected)return;
  }
  window.SKAssetHistoryUI.show(host,asset,events,documents);
  if(!events.length&&noveltySummary){
   const historyButton=host.querySelector('[data-sk-history]');
   const stamp=[date(noveltySummary.date),noveltySummary.time].filter(Boolean).join(' · ');
   host.innerHTML='<h3>Última novedad del activo</h3><article class="assetHistoryEntry"><b>'+esc(noveltySummary.title)+'</b><small>'+esc(stamp)+'</small></article>';
   if(window.SKHistoryClient?.state?.()&&!navigator.onLine)host.insertAdjacentHTML('beforeend','<p class="hint">El historial completo está disponible con conexión.</p>');
   if(historyButton)host.append(historyButton);
  }
 }

 function retirementSource({asset,events}){
  const history=window.SKAssetHistory;
  if(!history.isRetired(asset))return null;
  const isNotice=entry=>entry.kind==='novelty'&&!entry.reversed&&
   (history.isRetirementNotice(entry.title)||(history.isRetiredState(entry.state)&&(entry.raw.actaId||entry.raw.actaEnlace)));
  const current=asset.currentNoveltyId&&events.find(entry=>entry.raw.id===asset.currentNoveltyId&&isNotice(entry));
  return (current||events.find(isNotice))?.raw||asset;
 }

 function retirementUrl(source,document){
  if(document&&(!window.SKActasAdmin.isActiveDocument(document,'ACTA')||document.documentStatus==='not_created'))return '';
  return window.SKActasAdmin.documentUrl(document?document.enlace:source.actaEnlace);
 }

  function describe(projection) {
    const asset=projection.asset;
    const mineKey = value => clean(value).toLowerCase().replace(/[.\s-]/g,'');
    const transfers = projection.events.filter(entry => entry.kind==='mineExit' && !entry.reversed &&
      entry.raw.deliveryType==='TRASLADO' && clean(entry.raw.destinationMine) && entry.raw.destinationMine!=='Segovia');
    const firstTransfer = transfers[transfers.length-1];
    const latestTransfer = transfers[0];
    const origin = clean(asset.minaOrigen) || clean(firstTransfer?.raw.ownerMineBefore);
    const current = clean(asset.mina);
    const transferLabel = origin && current && mineKey(origin)!==mineKey(current) &&
      (latestTransfer ? mineKey(latestTransfer.raw.destinationMine)===mineKey(current) :
        mineKey(asset.ubicacion)===mineKey('Mina '+current))
      ? 'Trasladado a Mina ' + current : '';
    if (origin && !clean(asset.minaOrigen)) projection.asset={...asset,minaOrigen:origin};
    projection.transferLabel=transferLabel;
    const {clase,label}=classModel(asset);
    const values=window.SKAssetOwnership.pickerValues(asset);
    if(window.SKAssetHistory.isRetired(asset)&&!window.SKAssetHistory.isRetiredState(asset.estado))values.state='Dado de baja';
    values.responsible=clean(asset.nombreResponsable)||(clean(asset.documentoResponsable)?'Doc. '+clean(asset.documentoResponsable):'');
    values.location=[clean(values.location),transferLabel].filter(Boolean).join(' · ');
    const latest=window.SKAssetHistoryUI.latestNovelty(projection);
    projection.noveltySummary=latest;
    values.noveltyTitle=latest?.title||'';
    values.noveltyStamp=latest?[date(latest.date),latest.time].filter(Boolean).join(' '):'';
    const noveltySortStamp=latest?.date?[latest.date,latest.time].filter(Boolean).join(' '):'';
    const external=!window.SKAssetOwnership.isSK(asset);
    const searchText=[window.SKAssetOwnership.searchablePickerText({...values,serial:window.SKAssetRules.searchSerial(asset.serial)}),origin,label,external?'externo externa externos externas transitorio':''].join(' ');
    const searchIndex=window.SKAssetSearch.indexText(asset,searchText,{ignoreClassNumber:true});
    values.acta='';
    return {asset,external,clase:clase||'Sin clase',values,searchIndex,projection,noveltySortStamp};
  }

 function updateClasses(){
  const filter=find('assetQueryClass'),selected=filter.value,classes=new Map();
  for(const {clase} of rows){
   const key=classKey(clase);
   if(!classes.has(key))classes.set(key,{name:clase,count:0});
   classes.get(key).count++;
  }
  filter.replaceChildren(new Option('Todas las clases',''));
  for(const {name,count} of [...classes.values()].sort((a,b)=>collator.compare(a.name,b.name))){
   filter.add(new Option(name+' ('+count+')',name));
  }
  filter.value=classes.get(classKey(selected))?.name||'';
  const input=find('assetQueryClassInput');if(document.activeElement!==input)input.value=filter.value;
 }

 function showSelection(){
  const row=selectedId&&visible.find(row=>row.asset.id===selectedId);
  if(!row){selectedId='';detailOpen=false}
  find('assetQueryOpenDetail').disabled=!row;
  find('assetQueryPicker').hidden=detailOpen;
  find('assetQueryOrder').hidden=detailOpen||!visible.length;
  find('assetQueryDetail').hidden=!detailOpen;
  drawDetail(detailOpen?row.projection:null);
 }

 function visibleCriteria(){
  return sortCriteria.filter(entry=>shownColumns.some(col=>col.key===entry.key));
 }

 function changeSort(key,action){
  if(!shownColumns.some(col=>col.key===key))return;
  const index=sortCriteria.findIndex(entry=>entry.key===key);
  if(action==='toggle'){
   if(index<0)sortCriteria.push({key,dir:1});
   else sortCriteria[index].dir*=-1;
  }else if(action==='remove'){
   sortCriteria.splice(index,1);
  }else{
   const criteria=visibleCriteria();
   const position=criteria.findIndex(entry=>entry.key===key);
   const neighbor=criteria[position+(action==='earlier'?-1:1)];
   if(!neighbor)return;
   const target=sortCriteria.indexOf(neighbor);
   [sortCriteria[index],sortCriteria[target]]=[sortCriteria[target],sortCriteria[index]];
  }
  draw({reorder:true});
  find('assetQueryList').scrollTop=0;
 }

 function drawSort(criteria,head){
  const titles=new Map(shownColumns.map(col=>[col.key,col.fullTitle||col.title]));
  const add=find('assetQueryAddOrder');
  const available=shownColumns.filter(col=>!criteria.some(entry=>entry.key===col.key));
  add.replaceChildren(new Option('Agregar criterio de orden…',''),...available.map(col=>new Option(col.fullTitle||col.title,col.key)));
  add.disabled=!available.length;
  const button=(key,action,label,content)=>`<button type="button" data-sort-key="${key}" data-sort-action="${action}" title="${label}" aria-label="${label}">${content}</button>`;
  const toggleHint=entry=>titles.get(entry.key)+'. Cambiar a '+(entry.dir===1?'descendente':'ascendente');
  find('assetQueryPriorities').innerHTML=criteria.map((entry,index)=>{
   const {key,dir}=entry,name=titles.get(key);
   return '<span class="assetSortEntry">'+
    button(key,'toggle',toggleHint(entry),(index+1)+'. '+name+(dir===1?' ↑':' ↓'))+
    (index>0?button(key,'earlier','Subir prioridad de '+name,'←'):'')+
    (index+1<criteria.length?button(key,'later','Bajar prioridad de '+name,'→'):'')+
    button(key,'remove','Quitar '+name+' del orden','×')+'</span>';
  }).join('');
  function header({key,title,fullTitle},rowspan=''){
   const index=criteria.findIndex(entry=>entry.key===key),entry=criteria[index];
   const aria=index===0?' aria-sort="'+(entry.dir===1?'ascending':'descending')+'"':'';
   const mark=entry?(entry.dir===1?'↑':'↓')+'<sup>'+(index+1)+'</sup>':'↕';
   const hint=entry?'Prioridad '+(index+1)+'. '+toggleHint(entry):'Ordenar por '+(fullTitle||title)+' en orden ascendente';
   const grip='<span class="assetColumnGrip" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="assetQueryList" aria-label="Ancho de '+(fullTitle||title)+'" aria-valuemin="'+minColumnWidth+'" data-width-key="'+key+'" title="Arrastra o usa las flechas para ajustar el ancho"></span>';
   return '<th scope="col"'+rowspan+aria+(key==='number'?' class="assetClassNumber" aria-label="Número de clase"':'')+'>'+button(key,'toggle',hint,title+' <span aria-hidden="true">'+mark+'</span>')+grip+'</th>';
  }
  const assetHeaders=shownColumns.slice(0,-noveltyColumns.length).map(col=>header(col,' rowspan="2"')).join('');
  head.innerHTML='<tr>'+assetHeaders+'<th class="assetQueryNoveltyGroup" scope="colgroup" colspan="2">Última novedad</th></tr>'+
   '<tr>'+noveltyColumns.map(col=>header(col)).join('')+'</tr>';
 }

 function sortValue(row,key){
  if(key==='noveltyStamp')return row.noveltySortStamp;
  if(key==='arrival')return window.SKDateCalendar.isoDate(row.values.arrival);
  return row.values[key];
 }

 function draw({reorder=false}={}){
  const query=window.SKAssetSearch.query(find('assetQuerySearch').value,{ignoreClassNumber:true}),key=find('assetQueryClass').value;
  if(!reorder)filtered=rows.filter(row=>(!key||collator.compare(row.clase,key)===0)&&query.matchesIndex(row.searchIndex));
  const table=find('assetQueryList').querySelector('table');
  const body=table.tBodies[0];
  const nodes=reorder?new Map(visible.map((row,index)=>[row,body.children[index]])):null;
  shownColumns=Object.entries(window.SKAssetOwnership.assetColumns).map(([key,title])=>key==='number'?{key,title,fullTitle:'Número de clase'}:{key,title});
  shownColumns.push({key:'responsible',title:'Responsable'});
  if(filtered.some(row=>window.SKAssetHistory.isRetired(row.asset)))shownColumns.push({key:'acta',title:'Enlace'});
  shownColumns.push(...noveltyColumns);
  applyColumnWidths(table);
  const criteria=visibleCriteria();
  visible=criteria.length?filtered.slice():filtered;
  if(criteria.length)visible.sort((left,right)=>{
   // El orden elegido se aplica dentro de cada grupo de propiedad.
   if(left.external!==right.external)return left.external?1:-1;
   for(const {key,dir} of criteria){
    const a=sortValue(left,key),b=sortValue(right,key);
    if(Boolean(a)!==Boolean(b))return a?-1:1;
    const difference=collator.compare(a||'',b||'');
    if(difference)return dir*difference;
   }
   return 0;
  });
  drawSort(criteria,table.tHead);
  if(reorder){
   const fragment=document.createDocumentFragment();
   for(const row of visible)fragment.append(nodes.get(row));
   body.replaceChildren(fragment);
   return;
  }
  const highlighted=new Map();
  function highlight(value){
   if(!highlighted.has(value))highlighted.set(value,query.html(value));
   return highlighted.get(value);
  }
  body.innerHTML=visible.map(({asset,external,values,projection})=>{
   const retired=window.SKAssetHistory.isRetired(asset);
   const lost=!retired&&window.SKAssetHistory.isLost(asset);
   const selected=asset.id===selectedId;
   const title='Seleccionar '+[values.label,values.mark,values.serial,values.number,external&&'Mina externa',external&&values.mine,lost&&values.state].filter(Boolean).join(' · ');
   const link='<button type="button" class="assetQueryLink" aria-pressed="'+selected+'" aria-label="'+esc(title)+'">'+(lost?lockIcon:'')+highlight(values.label||'Sin clase')+'</button>';
   const detail=query.extra(asset,window.SKAssetOwnership.searchablePickerText(values));
   const cells=shownColumns.map(col=>{
    if(col.key==='noveltyStamp')return '<td class="assetQueryNoveltyDate">'+highlight(values.noveltyStamp||'—')+'</td>';
    if(col.key==='noveltyTitle')return '<td class="assetQueryNoveltyTitle">'+highlight(values.noveltyTitle||'Sin novedades')+'</td>';
    const fieldValue=clean(values[col.key])||'—';
    let value=col.key==='number'?esc(fieldValue):highlight(fieldValue);
    if(col.key==='label')value=link;
    if(col.key==='acta')value=values.acta
     ?'<a class="assetQueryLink" href="'+esc(values.acta)+'" target="_blank" rel="noopener noreferrer">Ver acta</a>'
     :retired?'Sin enlace':'—';
    const away=col.key==='location'&&window.SKAssetOwnership.isAwayFromOrigin(projection?.asset||asset);
    const valueClass=col.key==='mine'&&external?'assetListValue assetExternalMine':
     col.key==='state'?'assetListValue assetStateValue':away?'assetListValue assetLocationAway':'assetListValue';
    return '<td class="assetListField'+(col.key==='number'?' assetClassNumber':'')+'"><span class="assetListCaption">'+col.title+'</span><span class="'+valueClass+'"'+(away?' title="Ubicado en otra mina"':'')+'>'+value+'</span>'+(col.key==='label'&&detail?'<small>'+highlight(detail)+'</small>':'')+'</td>';
   });
   return '<tr class="assetListFields assetRow'+(retired?' assetRowRetired':lost?' assetRowLost':'')+(selected?' assetRowSelected':'')+'" data-query-asset-id="'+esc(asset.id)+'">'+cells.join('')+'</tr>';
  }).join('');
  find('assetQueryCount').textContent=visible.length===1?'1 activo encontrado':visible.length+' activos encontrados';
  find('assetQueryAutoWidth').disabled=find('assetQueryExcel').disabled=find('assetQueryPdf').disabled=!visible.length;
  showSelection();
 }

 async function readList(){
  const [assets,history]=await Promise.all([all('assets'),window.SKAssetHistoryUI.read({assetsOnly:true})]);
  const project=window.SKHistoryClient?.state?.()?asset=>window.SKAssetHistoryUI.project(asset,history):window.SKAssetHistory.batchProjector(history);
  const list=assets.filter(asset=>!asset.deleted).map(asset=>describe(project(asset))).sort((a,b)=>window.SKAssetOwnership.compare(a.asset,b.asset));
  const linked=[];
  for(const row of list){
   const source=retirementSource(row.projection);
   if(source?.actaId||source?.actaEnlace)linked.push({row,source});
  }
  const documents=new Map((await readActas(linked.map(({source})=>source.actaId))).map(doc=>[doc.id,doc]));
  for(const {row,source} of linked)row.values.acta=retirementUrl(source,documents.get(source.actaId));
  return {list,personal:history.personal};
 }

 function prepare(){
  if(rows.length||!window.SKAdminAuth?.canView?.('assetQuery')||typeof db==='undefined'||!db)return;
  const source=db,session=window.SKAdminAuth.token(),startRevision=revision;
  let expires=Infinity;
  const result=readList().catch(()=>null).finally(()=>{expires=performance.now()+5000});
  return {
   valid:()=>db===source&&revision===startRevision&&window.SKAdminAuth.token()===session&&performance.now()<expires,
   result
  };
 }

 async function render({list=false,prepared}={}){
  cancelAnimationFrame(refreshFrame);
  refreshFrame=0;
  mount();
  if(list&&selectedId){selectedId='';showSelection()}
  if(!window.SKAdminAuth?.canView?.('assetQuery'))return;
  const ticket=++version,count=find('assetQueryCount');
  if(!count)return;
  if(typeof db==='undefined'||!db){count.textContent='Iniciando almacenamiento local…';return;}
  if(list&&!rows.length)count.textContent='Cargando activos…';
  try{
   let result;
   if(prepared?.valid()){
    const snapshot=await prepared.result;
    if(prepared.valid())result=snapshot;
   }
   if(!result)result=await readList();
   if(ticket!==version||!window.SKAdminAuth.canView('assetQuery'))return;
   rows=result.list;data={personal:result.personal};
   updateClasses();draw();
   if(changedNumberId&&!selectedId&&find('assetQuery').classList.contains('active')){
    window.SKAssetOwnership.revealRow(find('assetQueryList'),'[data-query-asset-id]',changedNumberId);
    changedNumberId='';
   }
  }catch(error){
   if(ticket!==version)return;
   console.error('Consulta de activos:',error);
   rows=[];data={};selectedId='';updateClasses();draw();
   count.textContent='No fue posible consultar los activos. Vuelve a abrir la consulta para reintentar.';
  }
 }
 window.SKAssetQuery={mount,render,prepare,numberChanged};
 for(const event of ['skweb-db-ready','skweb-synced','skweb-assets-normalized','skweb-inventory-refresh','skweb-local-change'])window.addEventListener(event,()=>{
  revision++;
  if(refreshFrame||!find('assetQuery')?.classList.contains('active'))return;
  refreshFrame=requestAnimationFrame(()=>{
   refreshFrame=0;
   if(find('assetQuery')?.classList.contains('active'))void render();
  });
 });
 mount();
})();
