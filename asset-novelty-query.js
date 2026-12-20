(()=>{
 'use strict';
 const section=document.getElementById('assetNoveltyQuery');
 const search=section.querySelector('input'),count=section.querySelector('[role=status]');
 const table=section.querySelector('.assetNoveltyScroll'),body=table.querySelector('tbody');
 let rows=[],revision=0;

 function personLines(person){
  return [person?.name,person?.document].filter(Boolean);
 }
 function historyRow(entry,asset){
  const row=entry.raw;
  const date=entry.date.split('-').reverse().join('/');
  const title=asset?window.SKAssetOwnership.label(asset):row.assetLabel||row.itemName||entry.assetId;
  const notes=row.notes||row.observaciones||'';
  const flags=[entry.reversed&&'Revertido',row.historyOnly&&'Solo historial',entry.pending&&'Pendiente de sincronización'].filter(Boolean);
  const cells=[
   [date,entry.time], [title],
   [entry.title,...flags,entry.state&&'Estado: '+entry.state].filter(Boolean),
   [entry.kind==='registration'?entry.location:window.SKAssetRules.custody({...row,ubicacion:entry.location}).location], personLines(entry.responsible), personLines(entry.warehouse), window.SKAssetHistoryUI.registeredByLines(entry)
  ];
  const text=[...cells.flat(),notes,entry.date,asset?.numeroClase,asset?.numeroYT,asset?.modelo,asset?.fabricante,
   asset?.marcaActual,asset?.marcaInterna,asset?.marcaAnterior,asset?.marcaPrevia,asset?.nuevaMarca,window.SKAssetRules.searchSerial(asset?.serial)].filter(Boolean).join(' ');
  return {cells,text,notes};
 }
 function observation(text,query){
  if(!text)return '';
  if(text.length<=150)return '<small>'+query.html(text)+'</small>';
  const excerpt=Array.from(text.slice(0,115)).slice(0,110).join('').trimEnd();
  return '<details class="novNote"><summary><span class="novNoteExcerpt">'+query.html(excerpt)+'… </span><span class="novNoteMore">Ver más</span><span class="novNoteLess">Ver menos</span></summary><small>'+query.html(text)+'</small></details>';
 }
 function draw(){
  window.SKHistoryClient?.attach?.(section.querySelector('h2')?.parentElement||section,()=>({warehouse:'plaza',series:['novelties','blendingIncomes','blendingDeliveries'],search:search.value,title:'Historial de novedades'}));
  const query=window.SKAssetSearch.query(search.value);
  const visible=rows.filter(row=>query.matches(row.text));
  body.innerHTML=visible.map(({cells,notes})=>'<tr>'+cells.map((lines,index)=>{
   const [first,...rest]=lines;
   return '<td>'+(first?query.html(first):'—')+rest.map(line=>'<small>'+query.html(line)+'</small>').join('')+(index===2?observation(notes,query):'')+'</td>';
  }).join('')+'</tr>').join('');
  table.hidden=!visible.length;
  count.textContent=visible.length?(visible.length===1?'1 novedad':visible.length+' novedades')
   :rows.length?'Sin coincidencias.':'No hay registros recientes.';
  if(window.SKHistoryClient?.state?.())count.textContent+=' · Registros recientes'+(navigator.onLine?'':' · Sin conexión');
 }
 async function render(){
  const version=++revision;
  try{
   const [assets,data]=await Promise.all([all('assets'),window.SKAssetHistoryUI.read()]);
   if(version!==revision)return;
   const byId=new Map(assets.map(asset=>[asset.id,asset]));
   const movements=window.SKAssetHistory.timeline(data);
   const events=window.SKAssetHistory.conRegistro?.(assets,movements)??movements;
   rows=events.map(entry=>historyRow(entry,byId.get(entry.assetId)));
   draw();
  }catch(error){
   if(version!==revision)return;
   rows=[];body.replaceChildren();table.hidden=true;count.textContent='No se pudieron cargar las novedades.';
   console.error('Consulta de novedades de activos',error);
  }
 }
 search.addEventListener('input',()=>{table.scrollTop=0;draw()});
 for(const event of ['skweb-synced','skweb-local-change','skweb-db-ready']){
  window.addEventListener(event,()=>{if(section.classList.contains('active'))void render()});
 }
 window.SKAssetNoveltyQuery={render};
})();
