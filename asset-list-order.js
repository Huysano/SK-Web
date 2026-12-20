 
(()=>{
const clean=v=>(v??'').toString().trim();
const norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// fechaIngreso es una fecha de calendario. El instante de referencia se recibe en milisegundos.
function tiempoDesdeIngreso(fechaIngreso,ahora){
 const sinDato='Sin registro',valor=String(fechaIngreso??'').trim();
 const local=valor.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
 const iso=local?[local[3],local[2],local[1]].join('-'):valor.replace(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/,'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||iso.startsWith('0000-'))return sinDato;
 const inicio=new Date(iso+'T00:00:00Z'),instante=new Date(ahora);
 if(!Number.isFinite(inicio.getTime())||inicio.toISOString().slice(0,10)!==iso||!Number.isFinite(instante.getTime()))return sinDato;
 const calendario=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
 const hoy=Object.fromEntries(calendario.formatToParts(instante).map(({type,value})=>[type,Number(value)]));
 const fin=Date.UTC(hoy.year,hoy.month-1,hoy.day);
 if(inicio.getTime()>fin)return 'Fecha futura. Revisa el ingreso.';
 if(inicio.getTime()===fin)return 'Hoy';
 // Los aniversarios de fin de mes se ajustan al último día del mes de destino.
 function aniversario(meses){
  const fecha=new Date(inicio.getTime());
  fecha.setUTCMonth(inicio.getUTCMonth()+meses+1,0);
  fecha.setUTCDate(Math.min(inicio.getUTCDate(),fecha.getUTCDate()));
  return fecha.getTime();
 }
 let meses=(hoy.year-inicio.getUTCFullYear())*12+hoy.month-1-inicio.getUTCMonth();
 if(aniversario(meses)>fin)meses--;
 const dias=(fin-aniversario(meses))/86400000;
 const unidades=[[Math.floor(meses/12),'año','años'],[meses%12,'mes','meses'],[dias,'día','días']];
 const partes=unidades.filter(([n])=>n>0).map(([n,uno,varios])=>n+' '+(n===1?uno:varios));
 return partes.length<2?partes[0]:partes.slice(0,-1).join(', ')+' y '+partes.at(-1);
}
function sizeReminder(asset){
 if(!/^pulidoras?\b/.test(norm(asset?.clase)))return '';
 // El nombre de clase, el modelo y el largo no confirman el tamaño del disco.
 const inch=/^(?:"|″|”|''|pulg(?:adas?)?\.?|in(?:ch(?:es)?)?\.?)$/;
 const inchUnit=[asset.unidadTamano,asset.unidadTamaño,asset.tamanoUnidad,asset.tamañoUnidad,asset.sizeUnit].some(unit=>inch.test(norm(unit)));
 const measured=['tamano','tamaño','size','tamanoPulgadas','tamañoPulgadas','sizeInches'].some(key=>{
  const match=norm(asset[key]).match(/^(\d+(?:[.,]\d+)?(?:(?:\s*-\s*|\s+)\d+\/[1-9]\d*|\s*[¼½¾])?)\s*(.*)$/);
  return match&&/[1-9]/.test(match[1])&&(match[2]?inch.test(match[2]):inchUnit||/Pulgadas|Inches/.test(key));
 });
 return measured?'':'<span class="skSizeReminder" title="Falta confirmar el tamaño del disco en pulgadas">Revisar tamaño</span>';
}
const isSK=a=>!window.SKAssetRules.isExternalAsset(a);
const mineName=value=>{
 const key=norm(value).replace(/^mina\s+/,'').replace(/[.\s-]/g,'');
 return /^(sk|sk37)$/.test(key)?'sandrak':key;
};
const knownMine=value=>value&&!['mina','segovia','asegovia','sinregistrar','sinasignar','sindato','sinregistro','noregistra','noaplica','desconocida','desconocido'].includes(value);
function isAwayFromOrigin(asset){
 const original=mineName(asset?.minaOrigen);
 const origin=knownMine(original)?original:mineName(asset?.mina);
 const location=norm(asset?.minaActual||asset?.ubicacion),destination=mineName(location);
 if(!knownMine(origin)||!knownMine(destination)||origin===destination)return false;
 if(/^mina\s+/.test(location))return true;
 const mines=window.SKFormOptions?.values?.('asset.owner')||['Sandra K','Providencia','El Silencio','Carla','Alianza'];
 return mines.some(mine=>mineName(mine)===destination);
}
const group=a=>window.SKAssetRules.isYtClass(a.clase)?'YT':clean(a.clase);
const num=a=>window.SKAssetRules?.classNumberValue?.(a)??(window.SKAssetFields?.numero(a)||clean(a.orden));
const baseLabel=a=>window.SKAssetRules?.isColumn(a)?window.SKAssetRules.columnLabel(a):window.SKAssetListLabel?window.SKAssetListLabel(a):[a?.clase,window.SKAssetFields?.marca?.(a)||a?.marcaActual||a?.marcaInterna,window.SKAssetRules?.searchSerial(a?.serial),a?.modelo&&`Mod. ${a.modelo}`,window.SKAssetRules?.classNumberLabel?.(a)].filter(Boolean).join(' - ');
const label=a=>{
 const summary=baseLabel(a);
 const serial=window.SKAssetRules?.searchSerial(a?.serial)??clean(a?.serial);
 return !isSK(a)&&serial&&norm(serial)!=='no aplica'&&!/\bserial\s*:/i.test(summary)
  ? [summary,'Serial: '+serial].filter(Boolean).join(' · ')
  : summary;
};
const compare=(a,b)=>{const pa=isSK(a)?0:1,pb=isSK(b)?0:1;if(pa!==pb)return pa-pb;const cls=group(a).localeCompare(group(b),'es',{numeric:true,sensitivity:'base'});if(cls)return cls;const na=num(a),nb=num(b);if(!!na!==!!nb)return na?-1:1;return na.localeCompare(nb,'es',{numeric:true,sensitivity:'base'})||label(a).localeCompare(label(b),'es',{numeric:true,sensitivity:'base'})};
const arrivalDate=asset=>window.SKDateCalendar?.displayDate(asset.fechaIngreso)||'No registra';
function matchingEntries(rows,query){
 const entries=query.rows(rows.filter(a=>!a.deleted),asset=>{
  const values=pickerValues(asset);
  return [searchablePickerText(values),!isSK(asset)?'externo externa externos externas transitorio':''];
 });
 return entries.sort((a,b)=>compare(a.asset,b.asset));
}
function results(rows,value){
 const query=window.SKAssetSearch.query(value,{ignoreClassNumber:true});
 return matchingEntries(rows,query).map(({asset})=>({
  asset,external:!isSK(asset),content:listFields(asset,query)
 }));
}
function search(rows,value){return results(rows,value).map(entry=>entry.asset)}
function bindClassFilter(classField,classSearch,classOptions,classes,onChange){
 const closeClasses=()=>{
  classOptions.hidden=true;
  classSearch.setAttribute('aria-expanded','false');
  classSearch.value=classes.value;
 };
 const chooseClass=value=>{
  const changed=classes.value!==value;
  classes.value=value;closeClasses();
  if(!changed)return;
  onChange(value);
 };
 const confirmClass=()=>{
  const exact=[...classes.options].find(option=>norm(option.value)===norm(classSearch.value));
  if(exact)chooseClass(exact.value);
 };
 const drawClasses=(query='')=>{
  classOptions.replaceChildren();
  for(const option of classes.options){
   if(!norm(option.textContent).includes(norm(query)))continue;
   const button=document.createElement('button');
   button.type='button';button.textContent=option.textContent;
   button.addEventListener('click',()=>chooseClass(option.value));
   classOptions.append(button);
  }
  if(!classOptions.children.length)classOptions.textContent='No hay clases que coincidan.';
  classOptions.hidden=false;
  classSearch.setAttribute('aria-expanded','true');
 };
 classSearch.addEventListener('focus',()=>{drawClasses();classSearch.select()});
 classSearch.addEventListener('click',()=>{if(classOptions.hidden)drawClasses()});
 classSearch.addEventListener('input',()=>drawClasses(classSearch.value));
 classOptions.addEventListener('pointerdown',event=>{
  if(event.button===0&&event.target.closest('button'))event.preventDefault();
 });
 classField.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();closeClasses();}
  if(event.target!==classSearch)return;
  if(event.key==='ArrowDown'){event.preventDefault();classOptions.querySelector('button')?.focus();}
  if(event.key==='Enter'){event.preventDefault();confirmClass();}
 });
 document.addEventListener('pointerdown',event=>{if(!classOptions.hidden&&!classField.contains(event.target)){confirmClass();closeClasses()}});
 classField.addEventListener('focusout',event=>{
  if(event.relatedTarget&&!classField.contains(event.relatedTarget)){confirmClass();closeClasses()}
 });
 return closeClasses;
}
let rowsForPicker=[];
let selectedId='';
const classFilter=()=>document.querySelector('#assetClassFilter');
const assetColumns={number:'#',label:'Clase',model:'Modelo',manufacturer:'Fabricante',mark:'Marca',markNumber:'N.º de marca',serial:'Serial',arrival:'Fecha de ingreso',mine:'Mina propietaria',initial:'Asignada a',location:'Ubicación',state:'Estado',responsible:'Responsable',observations:'Observaciones'};
function searchablePickerText({number,...values}){return Object.values(values).join(' ')}
function fillPickerClasses(options,rows){
 const selected=options.value;
 const values=new Map();
 for(const asset of rows){
  const value=group(asset);
  if(!asset.deleted&&value&&!values.has(norm(value)))values.set(norm(value),value);
 }
 const names=[...values.values()].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
 options.replaceChildren(new Option('Todas las clases',''),...names.map(name=>new Option(name,name)));
 options.value=values.get(norm(selected))||'';
}
function updateClassOptions(rows){
 const options=classFilter();if(!options)return;
 fillPickerClasses(options,rows);
 const input=document.querySelector('#assetListClass');
 if(document.activeElement!==input)input.value=options.value;
}
function pickerValues(asset,events){
 const report=events?window.SKAssetHistory.reportFields(asset,events):window.SKAssetHistoryUI?.pickerReport?.(asset);
 if(report)asset={...asset,...report};
 const external=!isSK(asset);
 const rules=window.SKAssetRules,canonical=window.SKAssetFields?.canonical(asset);
 const column=rules?.isColumn(asset),yt=/^yt(?:\b|\d)/.test(norm(asset.clase));
 const equipment=yt||column;
 const mark=equipment
  ?canonical?.marcaActual||asset.marcaActual||asset.marcaInterna||asset.nuevaMarca
  :asset.nuevaMarca||asset.marcaPrevia||(!asset.markingPolicy&&(asset.marcaActual||asset.marcaInterna))||asset.marcaAnterior;
 const classNumber=num(asset);
 const markNumber=equipment&&(canonical?.numeroMarcaActual||asset.numeroMarcaActual||asset.marcaAnterior);
 const model=[asset.modelo,column&&asset.largo&&asset.largo+' ft'].filter(Boolean).join(' · ');
 const serial=column&&!external?'':(rules?.searchSerial(asset.serial)??clean(asset.serial));
 const custody=rules.custody(asset);
 const loss=window.SKAssetHistory?.isLost?.(asset)?window.SKAssetHistory.lossFields():null;
 return {label:asset.clase,model,manufacturer:asset.fabricante||asset.marcaComercial,mark,markNumber:markNumber||'',
  number:classNumber,serial,mine:custody.owner,initial:custody.initial||'Sin registro',location:loss?loss.ubicacion:custody.location,
  responsible:clean(asset.nombreResponsable)||(clean(asset.documentoResponsable)?'Doc. '+clean(asset.documentoResponsable):''),
  observations:rules.observations(asset),
  state:loss?loss.estado+' · Entrega bloqueada':asset.estado,arrival:arrivalDate(asset)};
}
function listFields(asset,query){
 const values=pickerValues(asset),column=window.SKAssetRules?.isColumn(asset);
 const detail=query.extra(asset,searchablePickerText(values));
 const cells=Object.entries(assetColumns).map(([key,title])=>{
  const value=values[key]&&norm(values[key])!=='no aplica'?values[key]:'—';
  const shown=key==='number'?window.SKAssetSearch.escape(value):query.html(value)+(key==='label'?sizeReminder(asset):'');
  const caption=key==='mark'&&!column&&!/^yt(?:\b|\d)/.test(norm(asset.clase))&&!asset.nuevaMarca?'Marca anterior':title;
  const away=key==='location'&&isAwayFromOrigin(asset);
  const valueClass=key==='mine'&&!isSK(asset)?'assetListValue assetExternalMine':
   key==='state'?'assetListValue assetStateValue':away?'assetListValue assetLocationAway':'assetListValue';
  const field='assetListField'+(key==='number'?' assetClassNumber':key==='observations'?' assetNotes':'');
  const captionHtml=key==='number'?'<abbr title="Número de clase">#</abbr>':caption;
  return `<span class="${field}"><span class="assetListCaption">${captionHtml}</span><span class="${valueClass}"${away?' title="Ubicado en otra mina"':''}>${shown}</span>${key==='label'&&detail?'<small>'+query.html(detail)+'</small>':''}</span>`;
 }).join('');
 return '<span class="assetListFields">'+cells+'</span>';
}
const pickerSorts=new WeakMap();
function renderPickerRows(box,status,rows,value,selectedClass,selection,redraw){
 const query=window.SKAssetSearch.query(value,{ignoreClassNumber:true}),filter=norm(selectedClass);
 let sort=pickerSorts.get(box);
 if(!sort){
  sort=window.SKAssetSort.create(Object.entries(assetColumns));
  pickerSorts.set(box,sort);
 }
 const matches=matchingEntries(filter?rows.filter(asset=>norm(group(asset))===filter):rows,query);
 const hits=sort.order(matches,({asset})=>({...pickerValues(asset),arrival:window.SKDateCalendar?.isoDate?.(asset.fechaIngreso)??asset.fechaIngreso}),({asset})=>!isSK(asset));
 const heading=hits.length?'<div class="assetListHeader">'+Object.keys(assetColumns).map(key=>
  '<span'+(key==='number'?' class="assetClassNumber"':'')+'>'+sort.heading(key)+'</span>'
 ).join('')+'</div>':'';
 const body=hits.map(({asset})=>{
  const retired=window.SKAssetHistory?.isRetired?.(asset),lost=!retired&&window.SKAssetHistory?.isLost?.(asset);
  const pressed=selection===undefined?'':` aria-pressed="${asset.id===selection}"`;
  return `<button type="button" class="assetRow${retired?' assetRowRetired':lost?' assetRowLost':''}" data-id="${window.SKAssetSearch.escape(asset.id)}"${pressed}>${listFields(asset,query)}</button>`;
 }).join('');
 box.innerHTML=hits.length?sort.bar()+'<div class="assetPickerGrid" style="--picker-cols:'+Object.keys(assetColumns).length+'">'+heading+body+'</div>':'';
 if(hits.length&&redraw)sort.bind(box,()=>{
  const left=box.scrollLeft;
  redraw();box.scrollLeft=left;box.scrollTop=0;
 });
 if(status)status.textContent=window.SKAssetRules.assetCount(hits.length);
 return hits;
}
function drawList(){
 const box=document.querySelector('#assetAdminList');if(!box)return;
 const hits=renderPickerRows(box,document.querySelector('#assetMatchCount'),rowsForPicker,document.querySelector('#assetSearch')?.value,classFilter()?.value,selectedId,drawList);
 if(selectedId&&!hits.some(({asset})=>asset.id===selectedId))selectedId='';
 const open=document.querySelector('#assetPickerOpen');if(open)open.hidden=!selectedId;
}
function revealRow(box,selector,id){
 const row=Array.from(box.querySelectorAll(selector)).find(item=>(item.dataset.id||item.dataset.queryAssetId)===id);
 if(!row)return;
 row.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 row.animate?.([{backgroundColor:'#c5ebff'},{backgroundColor:getComputedStyle(row).backgroundColor}],{duration:2200});
}
function revealNumberChange({updated}){
 const box=document.querySelector('#assetAdminList'),input=document.querySelector('#assetSearch');
 if(!box||!input||document.querySelector('#assetPicker')?.hidden)return;
 if(classFilter().value&&norm(classFilter().value)!==norm(group(updated))){
  classFilter().value='';document.querySelector('#assetListClass').value='';
 }
 if(input.value&&!matchingEntries([updated],window.SKAssetSearch.query(input.value,{ignoreClassNumber:true})).length)input.value='';
 drawList();
 revealRow(box,'button[data-id]',updated.id);
}
function render(rows){
 rowsForPicker=rows;updateClassOptions(rows);
 if(!document.querySelector('#assetPicker')?.hidden)drawList();
}
function showEditor(asset){
 const picker=document.querySelector('#assetPicker'),editor=document.querySelector('#assetEditor');
 if(!picker||!editor)return;
 picker.hidden=true;editor.hidden=false;
 document.querySelector('#assetEditorTitle').textContent=asset?'Activo seleccionado':'Nuevo activo';
 document.querySelector('#assetEditorIdentity').textContent=asset?' · '+[label(asset),asset.mina,pickerValues(asset).state].filter(Boolean).join(' · '):'';
 const change=document.querySelector('#changeAdminAsset');
 change.textContent=asset?'Cambiar activo':'Volver al buscador';
 if(asset)change.focus();
}
function showPicker(){
 const picker=document.querySelector('#assetPicker'),editor=document.querySelector('#assetEditor');
 if(!picker||!editor)return;
 const wasEditing=!editor.hidden;
 editor.hidden=true;picker.hidden=false;
 if(wasEditing)drawList();
}
function setupPicker(){
 const input=document.querySelector('#assetSearch'),box=document.querySelector('#assetAdminList');
 if(!input||!box)return;
 const classInput=document.querySelector('#assetListClass');
 const open=document.querySelector('#assetPickerOpen');
 box.addEventListener('click',event=>{
  const row=event.target.closest('button[data-id]');if(!row)return;
  box.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
  selectedId=selectedId===row.dataset.id?'':row.dataset.id;
  row.setAttribute('aria-pressed',String(!!selectedId));
  open.hidden=!selectedId;
 });
 open.addEventListener('click',()=>{if(selectedId)editAsset(selectedId)});
 bindClassFilter(classInput.parentElement,classInput,document.querySelector('#assetListClasses'),classFilter(),()=>{
  input.value='';box.scrollTop=0;drawList();input.focus();
 });
 input.addEventListener('input',()=>{box.scrollTop=0;drawList()});
 input.addEventListener('keydown',event=>{
  const first=box.querySelector('button[data-id]');
  if(event.key==='ArrowDown'&&first){event.preventDefault();first.focus()}
  if(event.key==='Enter'&&first&&!first.nextElementSibling){event.preventDefault();first.click()}
 });

}
async function rerender(){if(typeof all!=='function')return;render(await all('assets'))}
window.addEventListener('load',setupPicker);
window.addEventListener('skweb-assets-normalized',rerender);
window.SKAssetOwnership={isSK,isAwayFromOrigin,compare,search,results,label,render,rerender,revealRow,revealNumberChange,showPicker,showEditor,bindClassFilter,fillPickerClasses,renderPickerRows,pickerColumns:assetColumns,assetColumns,pickerValues,searchablePickerText,sizeReminder,tiempoDesdeIngreso};
})();
