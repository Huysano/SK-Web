// Novedades compartidas por administrador y auxiliares, con guardado local atómico.
(()=>{
'use strict';
const noveltyText=value=>String(value||'').replace(/\s*\([^()]*\)\s*$/,'').trim();
const noveltyHint=value=>String(value||'').match(/\([^()]*\)\s*$/)?.[0]||'';
const VISOR_CHANGE='Cambio de color del visor';
const norm=value=>String(value||'').trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const isRescuer=asset=>norm(asset?.clase)==='autorrescatador';
const isVisorChange=value=>norm(value)===norm(VISOR_CHANGE);
const catalogLabel=(key,value)=>window.SKFormOptions?.optionLabel?.(key,value)??value;
const colors=()=>window.SKFormOptions?.values('asset.viewerColor')||['Marrón','Azul celeste','Blanco','Negro','Amarillo','Averiado'];

const requiresActa=value=>/^dad[oa](?:\/[oa])? de baja mediante acta$/.test(norm(value));
const safeActaUrl=value=>{try{const url=new URL(String(value||'').trim());return ['https:','http:'].includes(url.protocol)?url.href:''}catch{return ''}};
const escapeActa=value=>String(value??'').replace(/[&<>"']/g,char=>'&#'+char.charCodeAt(0)+';');
let actaRevision=0,selectedHistoricalActa=null;
function actaHTML(novelty,current){const document=current||{sinNumero:novelty.actaSinNumero,consecutivo:novelty.actaNumero,enlace:novelty.actaEnlace};if(!novelty.actaId)return '';const number=window.SKActasAdmin.actaLabel(document),url=safeActaUrl(document.enlace);return '<small>'+escapeActa(number)+(url?' · <a href="'+escapeActa(url)+'" target="_blank" rel="noopener noreferrer">'+escapeActa(url)+'</a>':' · Sin enlace registrado')+'</small>'}
function mountActaField(){
 const form=document.querySelector('#noveltyForm');if(!form||document.querySelector('#novActaField'))return;
 const label=document.createElement('label');label.id='novActaField';label.hidden=true;label.style.display='none';
 label.append('ACTA');const select=document.createElement('select');select.name='actaId';select.id='novActaId';select.disabled=true;label.append(select);form.elements.descripcion.closest('label').after(label);
 const preview=document.createElement('div');preview.id='novActaPreview';preview.className='hint';preview.style.cssText='grid-column:1/-1;overflow-wrap:anywhere';preview.hidden=true;label.after(preview);
 select.addEventListener('change',async()=>{
  const id=select.value;selectedHistoricalActa=null;preview.innerHTML=select.selectedOptions[0]?.dataset.preview||'Selecciona un acta registrada.';
  if(!id||!window.SKHistoryClient?.state?.()||navigator.onLine===false)return;
  try{const local=await idbResult(db.transaction('actas').objectStore('actas').get(id));if(local)return;const archived=await window.SKHistoryClient.record({warehouse:'plaza',series:['actas'],id});if(select.value!==id)return;selectedHistoricalActa=archived;if(archived)preview.innerHTML=actaHTML({actaId:id},archived);}
  catch(error){if(select.value===id)preview.textContent=error.message;}
 });
}
async function refreshActas(){
 const form=document.querySelector('#noveltyForm');if(!form)return;
 mountActaField();
 const active=requiresActa(form.elements.descripcion.value),select=form.elements.actaId;
 const label=document.querySelector('#novActaField'),preview=document.querySelector('#novActaPreview');
 if(!select)return;
 const revision=++actaRevision;
 label.hidden=!active;label.style.display=active?'':'none';preview.hidden=!active;
 select.disabled=true;select.required=active;
 if(!active){select.replaceChildren();preview.replaceChildren();return;}
 let actaRows;
 try{const local=await window.SKActasAdmin.rows('ACTA');actaRows=[...new Map([...(window.SKHistoryClient?.documentIndex?.()||[]).filter(row=>!row.deleted&&row.tipo!=='OFICIO'),...local].map(row=>[row.id,row])).values()];}
 catch(error){
  if(revision!==actaRevision)return;
  select.replaceChildren(new Option('Actas no disponibles',''));
  preview.textContent='No se pudo leer el registro de actas. Vuelve a abrir Novedades de activos.';
  console.error(error);return;
 }
 if(revision!==actaRevision)return;
 const current=select.value,groups=new Map();
 for(const row of actaRows){
  const year=window.SKActasAdmin.yearOf(row.fecha);
  if(!groups.has(year)){
   const group=document.createElement('optgroup');
   group.label=year||'Sin año';
   groups.set(year,group);
  }
  const date=window.SKDateCalendar.displayDate(row.fecha)||'Sin fecha';
  const option=new Option(window.SKActasAdmin.actaLabel(row)+' · '+date+' · '+(row.motivo||row.area||''),row.id);
  option.dataset.preview=actaHTML({actaId:row.id},row);
  groups.get(year).append(option);
 }
 select.replaceChildren(new Option('Seleccionar acta registrada…',''),...groups.values());
 select.value=actaRows.some(row=>row.id===current)?current:'';
 select.disabled=false;
 select.dispatchEvent(new Event('change'));
}


const isRetiredState=value=>window.SKAssetHistory.isRetiredState(value);
function updateRetiredLocation(){
 const form=document.querySelector('#noveltyForm'),location=form?.elements.ubicacion;if(!location)return;
 const state=form.elements.estado,notice=window.SKAssetHistory.isRetirementNotice(form.elements.descripcion.value);
 const loss=window.SKAssetHistory.isLossNotice(form.elements.descripcion.value);
 if(notice||loss){
  if(state.dataset.beforeActa===undefined)state.dataset.beforeActa=state.value;
  const forcedState=loss?window.SKAssetHistory.lossFields().estado:isRescuer(selectedAsset)?'Dado de baja':'Dado/a de baja';
  if(!Array.from(state.options).some(option=>option.value===forcedState))state.add(new Option(forcedState,forcedState));
  state.value=forcedState;
 }else if(state.dataset.beforeActa!==undefined){state.value=state.dataset.beforeActa;delete state.dataset.beforeActa;}
 state.disabled=notice||loss;
 const retired=isRetiredState(state.value),locked=retired||loss;
 const availability=form.elements.namedItem('novOperationStatus');
 if(availability){availability.readOnly=true;availability.value=locked?'No':state.value?window.SKAssetHistory.operationStatus({estado:state.value}):(selectedAsset?window.SKAssetHistory.operationStatus(selectedAsset):'');}
 location.disabled=locked;
 if(availability)availability.disabled=locked;
 if(locked){if(!location.readOnly)location.dataset.beforeRetirement=location.value;location.value=loss?'Extraviado':'Desechado/a';location.readOnly=true;}
 else{if(location.readOnly&&location.dataset.beforeRetirement!==undefined)location.value=location.dataset.beforeRetirement;delete location.dataset.beforeRetirement;location.readOnly=false;}
 inspectionLocation.update();
}

let selectedAsset=null,generation=0,saving=false;
function fill(select,values,current,placeholder){
  select.replaceChildren();
  if(placeholder)option(select,'',placeholder);
  values.forEach(value=>{if(select.id==='novDesc'){const item=new Option(noveltyText(catalogLabel('novelty.description',value)),noveltyText(value));item.dataset.hint=noveltyHint(value);select.add(item)}else option(select,value,value)});
  if(select.id==='novDesc')select.value=noveltyText(current);else if(values.includes(current))select.value=current;
}
function updateFields(){
  const form=document.querySelector('#noveltyForm');if(!form)return;
  const active=selectedAsset?.id===form.elements.assetId.value&&isRescuer(selectedAsset)&&isVisorChange(form.elements.descripcion.value);
  const field=document.querySelector('#novVisorField'),select=form.elements.estadoVisor;
  field.hidden=!active;field.style.display=active?'':'none';select.disabled=!active;select.required=active;
  if(!active)select.value='';
  void refreshActas();
  updateRetiredLocation();
}
function defaultEventTime(form){
  const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  if(!form.elements.fechaNovedad.value)form.elements.fechaNovedad.value=`${values.year}-${values.month}-${values.day}`;
  if(!form.elements.horaNovedad.value)form.elements.horaNovedad.value=`${values.hour}:${values.minute}`;
}
async function update(){
  const form=document.querySelector('#noveltyForm');if(!form||typeof db==='undefined'||!db)return;
  defaultEventTime(form);
  const ticket=++generation,assetId=form.elements.assetId.value,[assets,historyData]=await Promise.all([all('assets'),window.SKAssetHistoryUI.read()]);
  if(ticket!==generation||assetId!==form.elements.assetId.value)return;
  const asset=assets.find(row=>row.id===assetId&&!row.deleted),changed=selectedAsset?.id!==asset?.id;
  const visible=asset&&(window.SKAssetHistoryUI.project||window.SKAssetHistory.project)(asset,historyData).asset;
  if(visible&&window.SKAdminAuth?.retiredReadOnly?.(visible)){
   selectedAsset=null;
   form.dispatchEvent(new CustomEvent('skweb-retired-inspection',{detail:visible}));
   return;
  }
  selectedAsset=visible||null;
  const summaryState=document.getElementById('novSelectedState');
  if(summaryState)summaryState.textContent=selectionState(visible);
  const custody=window.SKAssetRules.custody(visible||{});
  const mines=window.SKFormOptions?.values('asset.owner')||['Sandra K','Providencia','El Silencio','Carla','Alianza'];
  for(const [name,values,before] of [['minaActual',mines,custody.mine],['areaActual',window.SKAssetRules.custodyAreas(),custody.area]]){
    const control=form.elements[name];
    fill(control,values,changed?'':control.value,before?'Sin cambio · '+before:'Sin cambio');
  }
  const catalog=window.SKFormOptions?.values('novelty.description')||['Revista física','Encontrada abandonada','Dada de baja mediante acta'];
  const descriptions=catalog.filter(value=>!isVisorChange(value));
  if(!descriptions.some(value=>window.SKAssetHistory.isLossNotice(noveltyText(value))))descriptions.push('Extravío');
  if(isRescuer(asset))descriptions.push(VISOR_CHANGE);
  fill(form.elements.descripcion,descriptions,form.elements.descripcion.value,'Seleccionar novedad…');
  fill(form.elements.estadoVisor,colors(),changed?'':form.elements.estadoVisor.value,'Seleccionar color…');
  const states=window.SKFormOptions?.values(isRescuer(asset)?'asset.state.autorrescatador':'asset.state.standard')||[];
  const current=changed?'':form.elements.estado.value;
  // Conservar el estado histórico aunque haya sido retirado del catálogo.
  if(current&&!states.includes(current))states.push(current);
  fill(form.elements.estado,states,current,visible?.estado?'Sin cambio · '+visible.estado:'Sin cambio');
  const locations=document.querySelector('#novLocationOptions');
  if(locations){
    const values=window.SKFormOptions?.values('asset.location')||['Bodega de Superficie','Socavón','Extraviado'];
    const choices=window.SKInspectionLocation.suggestions([...values,'Desechado/a',window.SKAssetRules.displayLocation(asset?.ubicacion)].map(value=>catalogLabel('asset.location',value)));
    locations.replaceChildren(...choices.map(value=>new Option(value,value)));
  }
  if(changed){delete form.elements.estado.dataset.beforeActa;form.elements.ubicacion.readOnly=false;delete form.elements.ubicacion.dataset.beforeRetirement;form.elements.ubicacion.value='';inspectionLocation.reset();}
  form.elements.ubicacion.placeholder=visible?.ubicacion?'Sin cambio · '+catalogLabel('asset.location',window.SKAssetRules.displayLocation(visible.ubicacion)):'Sin cambio';
  updateFields();
  window.SKAssetHistoryUI?.select('novelty',assetId).catch(console.error);
}
async function save(event){
  event.preventDefault();if(saving)return;
  const form=event.target;if(!window.SKAdminAuth?.canView?.('novelties'))return;
  saving=true;const button=form.querySelector('button[type="submit"],button:not([type])');if(button)button.disabled=true;
  try{
    const data=fd(form);
    if(data.ubicacion)data.ubicacion=window.SKFormOptions?.catalogValue?.('asset.location',data.ubicacion)??data.ubicacion;
    data.descripcion=noveltyText(data.descripcion);if(!data.descripcion)throw new Error('Selecciona la novedad.');const asset=data.assetId&&await idbResult(db.transaction('assets').objectStore('assets').get(data.assetId));
    if(!asset||asset.deleted)throw new Error('Selecciona un activo.');
    const needsActa=requiresActa(data.descripcion);
    if(needsActa&&!data.actaId)throw new Error('Selecciona un acta de Registro de documentos.');
    if(!needsActa){delete data.actaId;delete data.actaNumero;delete data.actaEnlace}
    if(window.SKAssetHistory.isLossNotice(data.descripcion))Object.assign(data,window.SKAssetHistory.lossFields());
    if(window.SKAssetHistory.isRetirementNotice(data.descripcion))data.estado=isRescuer(asset)?'Dado de baja':'Dado/a de baja';
    if(isRetiredState(data.estado))data.ubicacion='Desechado/a';
    const warehouse=window.SKAssetHistory.warehouseArea(data.ubicacion);
    if(warehouse&&(data.areaActual&&data.areaActual!==warehouse||data.minaActual&&data.minaActual!=='Sandra K'))
      throw new Error('La ubicación seleccionada corresponde a Sandra K · '+warehouse+'. Revisa la mina y el área actuales.');
    const visor=isVisorChange(data.descripcion);
    if(visor&&!isRescuer(asset))throw new Error('El cambio de color del visor solo está disponible para autorrescatadores.');
    if(visor&&!colors().includes(data.estadoVisor))throw new Error('Selecciona el color del visor.');
    if(!visor)delete data.estadoVisor;
    const date=new Date(data.fechaNovedad+'T'+data.horaNovedad+':00-05:00'),meta=mark();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(data.fechaNovedad)||!/^\d{2}:\d{2}$/.test(data.horaNovedad)||!Number.isFinite(date.getTime()))throw new Error('Selecciona la fecha y hora de la novedad.');
    const novelty={...meta,...data,occurredAt:date.toISOString(),fechaLocal:date.toLocaleDateString('es-CO',{timeZone:'America/Bogota'}),horaLocal:date.toLocaleTimeString('es-CO',{timeZone:'America/Bogota'})};
    window.SKRecordLimits?.check(novelty);
    novelty.datedNovelty=true;
    const author=window.SKAdminAuth?.user?.();
    if(author?.username){novelty.registeredBy=author.username;novelty.registeredByName=author.name||author.username;}
    for(const field of Object.keys(data))if(!String(data[field]??'').trim())delete novelty[field];
    // Solo la novedad entra en la cola. El servidor compara con su propia ficha.
    window.SKAdminAuth?.requireActive?.();
    form.inert=true;
    let historicalActa=null;
    if(needsActa&&window.SKHistoryClient?.state?.()){
      const local=await idbResult(db.transaction('actas').objectStore('actas').get(novelty.actaId));
      if(!local)historicalActa=selectedHistoricalActa?.id===novelty.actaId?selectedHistoricalActa:await window.SKHistoryClient.record({warehouse:'plaza',series:['actas'],id:novelty.actaId});
    }
    const tx=db.transaction(needsActa?[...assetProfileTables,'actas']:assetProfileTables,'readwrite');
    const committed=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('No se pudo guardar la novedad.'));});
    const saveRow=async()=>{
      if(needsActa){
        const acta=await idbResult(tx.objectStore('actas').get(novelty.actaId))||historicalActa;
        if(!window.SKActasAdmin.isActiveDocument(acta,'ACTA')){
          void refreshActas();
          throw new Error('El acta seleccionada ya no está disponible. Selecciona otra acta.');
        }
        if(acta.sinNumero===true)novelty.actaSinNumero=true;
        else novelty.actaNumero=acta.consecutivo;
        novelty.actaEnlace=safeActaUrl(acta.enlace);
      }
      const stored=await idbResult(tx.objectStore('assets').get(asset.id));
      if(!stored||stored.deleted)throw new Error('El activo ya no está disponible.');
      const current=await currentAssetProfile(tx,stored);
      window.SKAdminAuth.requireAssetOperation?.(current);
      const updated=window.SKAssetHistory.applyDatedNovelty(current,novelty);
      novelty.historyOnly=!updated;
      if(updated){novelty.assetBefore=window.SKAssetHistory.snapshot(current);novelty.assetAfter=window.SKAssetHistory.snapshot(updated);}
      tx.objectStore(assetProfileStore).put(updated||current);
      if(visor&&!novelty.historyOnly&&current.estadoVisor)novelty.estadoVisorAnterior=current.estadoVisor;
      await idbResult(tx.objectStore('novelties').add(novelty));
    };
    await Promise.all([committed,saveRow().catch(error=>{try{tx.abort()}catch{} throw error;})]);
    form.reset();selectedAsset=null;
    const status=document.querySelector('#noveltySaveStatus');
    status.setAttribute?.('data-novelty-id',novelty.id);
    renderSaveStatus(status,novelty,asset);
    const showButton=document.querySelector('#noveltyShowSaved');
    if(showButton){
      showButton.hidden=false;
      showButton.onclick=()=>window.SKAssetHistoryUI.showSaved(novelty.id).catch(error=>alert(error.message));
    }
    window.dispatchEvent(new Event('skweb-local-change'));
    window.skSyncApi?.schedule?.(300);
    try{await refresh();await update();}
    catch(error){console.error('La novedad se guardó, pero falló la actualización de la pantalla.',error);}
  }catch(error){alert(error.message||'No se pudo guardar la novedad.');}
  finally{form.inert=false;saving=false;if(button)button.disabled=false;}
}

function renderSaveStatus(status,row,asset){
  status.hidden=false;
  if(row.deleted||row.reversed||row.reversedAt){
    status.textContent=row.deleted?'Esta novedad fue eliminada.':'Esta novedad fue revertida.';
    const button=document.querySelector('#noveltyShowSaved');if(button)button.hidden=!!row.deleted;
    return;
  }
  const state=row.syncState==='pending'?'Pendiente de sincronización.':'Confirmada en la base central.';
  const saved=row.historyOnly?'Novedad guardada solo en el historial.':'Novedad guardada.';
  const name=asset&&(window.SKAssetOwnership?.label(asset)||window.SKAssetRules?.label(asset)||asset.serial||asset.clase);
  status.textContent='✓ '+saved+' '+state+' '+[name,row.descripcion,row.fechaNovedad.split('-').reverse().join('/')+' '+row.horaNovedad].filter(Boolean).join(' · ');
}

function selectionState(asset){
 if(!asset)return '';
 if(window.SKAssetHistory.isLost(asset))return ' · '+window.SKAssetHistory.lossFields().estado+' · Entrega bloqueada';
 return isRetiredState(asset.estado)?' · Dado de baja':'';
}
function selectedAssetLabel(asset){
 // Usar los identificadores físicos de la tabla, sin sustituir una marca faltante por el consecutivo de clase.
 const values=window.SKAssetOwnership.pickerValues(asset);
 const text=value=>/^no aplica$/i.test(String(value??'').trim())?'':String(value??'').trim();
 const number=text(asset.numeroMarcaActual)||text(values.markNumber);
 const mark=text(values.mark);
 const marking=(mark||number)&&'Marca: '+(mark||number)+(mark&&number&&mark!==number?' ('+number+')':'');
 return [values.label,values.model,marking,values.serial&&'Serial: '+values.serial,
  text(values.manufacturer),text(values.mine)].filter(Boolean).join(' · ');
}
function installAssetPicker(){
 const form=document.querySelector('#noveltyForm'),select=document.querySelector('#novAsset');if(!form||!select||document.querySelector('#novAssetSearch'))return;
 const assetField=select.closest('label'),classField=document.createElement('label'),classes=document.createElement('select');
 classField.className='novPickerField';assetField.classList.add('novPickerField');
 const classSearch=document.createElement('input'),classOptions=document.createElement('div');
 classSearch.type='search';classSearch.autocomplete='off';classSearch.placeholder='Mostrando todas las clases — elige o busca';
 classSearch.setAttribute('aria-controls','novClassOptions');classSearch.setAttribute('aria-expanded','false');
 classOptions.id='novClassOptions';classOptions.hidden=true;classes.hidden=true;
 classField.append('CLASE',classSearch,classes,classOptions);classes.id='novAssetClass';classes.add(new Option('Todas las clases',''));assetField.before(classField);
 const input=document.createElement('input'),results=document.createElement('div'),status=document.createElement('small');
 input.id='novAssetSearch';input.type='search';input.autocomplete='off';input.placeholder='Clase, modelo, fabricante, marca, serial, ubicación, responsable u observaciones…';input.setAttribute('role','combobox');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls','novAssetSearchResults');
 results.id='novAssetSearchResults';results.hidden=true;results.tabIndex=0;
 results.setAttribute('role','region');results.setAttribute('aria-label','Activos para registrar una novedad');
 status.id='novAssetSearchStatus';status.setAttribute('role','status');input.setAttribute('aria-describedby',status.id);
 select.hidden=true;select.required=false;assetField.insertBefore(input,select);results.className='assetAdminList assetPickerRows novPickerField';
 const filters=document.createElement('div');filters.className='assetPickerFilters novPickerField';filters.append(classField,assetField);
 const meta=document.createElement('div');meta.className='assetPickerMeta novPickerField';meta.hidden=true;
 const recent=document.createElement('button');recent.type='button';recent.textContent='Ver registros recientes';
 recent.setAttribute('aria-controls','noveltyList');meta.append(status,recent);
 const summary=document.createElement('div');
 summary.className='novSelectedAsset wideField';summary.hidden=true;
 const selectedLabel=document.createElement('strong');
 const selectedData=document.createElement('span');selectedLabel.textContent='Activo seleccionado';
 const selectedState=document.createElement('span');selectedState.id='novSelectedState';
 const description=document.createElement('div');description.append(selectedLabel,selectedData,selectedState);
 const changeAsset=document.createElement('button');changeAsset.type='button';changeAsset.className='novChangeAsset';
 changeAsset.textContent='Cambiar activo';changeAsset.setAttribute('aria-controls',input.id);
 summary.append(description,changeAsset);
 form.prepend(filters,meta,results,summary);
 form.setAttribute('data-asset-picker','');
 const style=document.createElement('style');style.textContent=`
 #noveltyForm[data-asset-picker] > :not(.novPickerField){display:none!important}
 #noveltyForm[data-asset-selected] > .novPickerField,
 #noveltyForm > .novSelectedAsset[hidden]{display:none!important}
 #noveltyForm :is([name="estado"],[name="ubicacion"],#novOperationStatus):disabled{background:#eef2f5;color:#536879;opacity:1;-webkit-text-fill-color:#536879}
 #noveltyForm .novCustody{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.65rem}
 #noveltyForm .novCustody :is(label,select){min-width:0;width:100%}
 @media(max-width:470px){#noveltyForm .novCustody{grid-template-columns:1fr}}
 #noveltyForm .novSelectedAsset{padding:.65rem .8rem;border-radius:8px;background:#e3eff7;color:#173d59}
`;document.head.append(style);
 let rows=[],version=0,inspection=null;
 const label=selectedAssetLabel;
 const close=()=>{results.hidden=true;meta.hidden=true;input.setAttribute('aria-expanded','false')};
 const showSelected=asset=>{
  form.toggleAttribute('data-asset-selected',Boolean(asset));
  form.toggleAttribute('data-asset-picker',!asset);
  summary.hidden=!asset;
  selectedData.textContent=asset?' · '+label(asset):'';
  selectedState.textContent=selectionState(asset);
 };
 const inspect=asset=>{
  inspection=asset;select.value='';selectedAsset=null;showSelected(null);draw();
 };
 const choose=asset=>{
  if(window.SKAdminAuth?.retiredReadOnly?.(asset)){inspect(asset);return;}
  inspection=null;
  if(![...select.options].some(option=>option.value===asset.id))select.add(new Option(label(asset),asset.id));select.value=asset.id;classes.value=[...classes.options].find(option=>norm(option.value)===norm(asset.clase))?.value||'';input.value=label(asset);input.setCustomValidity('');status.textContent='Activo seleccionado.';close();showSelected(asset);select.dispatchEvent(new Event('change',{bubbles:true}))};
 const draw=()=>{
  if(select.value)return;
  window.SKAssetOwnership.renderPickerRows(results,status,rows,input.value,classes.value,undefined,draw);
  if(inspection){
   const button=[...results.querySelectorAll('button[data-id]')].find(row=>row.dataset.id===inspection.id);
   if(button){
    button.classList.add('assetRowRetired','assetRowInspection');
    button.setAttribute('aria-pressed','true');
    status.textContent=label(inspection)+' · Dado de baja · Solo consulta';
   }
  }
  meta.hidden=false;results.hidden=false;input.setAttribute('aria-expanded','true');
 };
 form.addEventListener('skweb-retired-inspection',event=>{input.value='';inspect(event.detail)});
 results.addEventListener('click',event=>{
  const button=event.target.closest('button[data-id]');
  const asset=button&&rows.find(row=>row.id===button.dataset.id);
  if(asset)choose(asset);
 });
 function showRecent(){
  close();
  const title=document.querySelector('#novRecentTitle');title.tabIndex=-1;title.focus();
 }
 recent.addEventListener('click',showRecent);
 results.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();showRecent()}});
 const load=async()=>{if(typeof db==='undefined'||!db)return;const token=++version,next=(await all('assets')).filter(asset=>!asset.deleted);if(token!==version)return;rows=next;window.SKAssetOwnership.fillPickerClasses(classes,rows);const selected=rows.find(asset=>asset.id===select.value);if(selected&&window.SKAdminAuth?.retiredReadOnly?.(selected)){input.value='';inspect(selected);return;}if(selected){input.value=label(selected);selectedData.textContent=' · '+input.value;input.setCustomValidity('');status.textContent='Activo seleccionado.'}else if(!results.hidden)draw()};
 const closeClasses=window.SKAssetOwnership.bindClassFilter(classField,classSearch,classOptions,classes,()=>{
  inspection=null;select.value='';input.value='';input.setCustomValidity('Selecciona un activo de la lista.');
  update().catch(console.error);input.focus();draw();
 });
 input.addEventListener('input',()=>{inspection=null;select.value='';input.setCustomValidity('Selecciona un activo de la lista.');update();draw()});
 input.addEventListener('focus',()=>{draw();load().catch(console.error)});
 input.addEventListener('click',()=>{if(results.hidden)draw()});
 input.addEventListener('keydown',event=>{if(event.key==='Escape')close();if(event.key==='ArrowDown'){event.preventDefault();draw();results.querySelector('button[data-id]')?.focus()}if(event.key==='Enter'&&!select.value){event.preventDefault();const first=results.querySelector('button[data-id]');if(!results.hidden&&first&&!first.nextElementSibling)first.click()}});
 results.addEventListener('pointerdown',event=>{
  if(event.pointerType==='mouse'&&event.button===0&&event.target.closest('button'))event.preventDefault();
 });
 document.addEventListener('pointerdown',event=>{if(!filters.contains(event.target)&&!meta.contains(event.target)&&!results.contains(event.target))close()});
 let draftChanged=false,returnToClass=null;
 function markDraft(event){
  if(form.hasAttribute('data-asset-selected')&&!event.target.closest('.novPickerField,.novSelectedAsset'))draftChanged=true;
 }
 form.addEventListener('input',markDraft);
 form.addEventListener('change',markDraft);
 changeAsset.addEventListener('click',()=>{
  if(saving||!select.value)return;
  if(draftChanged&&!confirm('¿Descartar la novedad sin guardar y volver al buscador?'))return;
  returnToClass=classes.value;
  form.reset();
 });
 form.addEventListener('reset',()=>{
  const filter=returnToClass;
  returnToClass=null;draftChanged=false;inspection=null;showSelected(null);
  setTimeout(()=>{
   select.value='';classes.value=filter||'';closeClasses();
   input.value='';input.setCustomValidity('');status.textContent='';close();
   if(filter!==null)input.focus();
   else load().catch(console.error);
  },0);
 });
 new MutationObserver(()=>load().catch(console.error)).observe(select,{childList:true});
 select.addEventListener('change',()=>{showSelected(rows.find(row=>row.id===select.value));load().catch(console.error)});
 window.addEventListener('skadmin-permissions',()=>load().catch(console.error));
 window.addEventListener('skweb-synced',()=>load().catch(console.error));window.addEventListener('skweb-db-ready',()=>load().catch(console.error));load().catch(console.error);
 return async id=>{
  const asset=(await all('assets')).find(row=>row.id===id&&!row.deleted);
  if(!asset||select.value===id)return;
  if(select.value){
   if(!confirm('¿Cambiar el activo? Se limpiarán los datos de la novedad abierta.'))return;
   form.reset();
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(!rows.some(row=>row.id===asset.id))rows.push(asset);
  choose(asset);
 };
}
const selectAsset=installAssetPicker();


function installNoveltyMenu(){
 const select=document.querySelector('#novDesc');if(!select||document.querySelector('#novDescriptionButton'))return;
 const label=select.closest('label'),trigger=document.createElement('button'),menu=document.createElement('div');trigger.type='button';trigger.id='novDescriptionButton';trigger.setAttribute('aria-expanded','false');menu.id='novDescriptionMenu';menu.hidden=true;trigger.setAttribute('aria-controls',menu.id);select.hidden=true;select.required=false;label.append(trigger,menu);
 const style=document.createElement('style');style.textContent='#novDescriptionButton{width:100%;text-align:left;background:#fff;color:#173d59;border:1px solid #ccd8e0;font-weight:400!important;text-transform:none!important;letter-spacing:normal!important;font-family:system-ui,sans-serif!important;padding:12px;min-height:44px}#novDescriptionMenu{display:grid;gap:4px;max-height:320px;overflow:auto;margin-top:5px;padding:5px;border:1px solid #ccd8e0;border-radius:8px;background:#fff}#novDescriptionMenu[hidden]{display:none}#novDescriptionMenu button{background:#f7f9fa;color:#173d59;text-align:left;font-weight:400!important;text-transform:none!important;letter-spacing:normal!important;font-family:system-ui,sans-serif!important;white-space:normal;padding:10px}#novDescriptionMenu .novDescriptionHint,#novDescriptionButton .novDescriptionHint{color:#7b8794;font-weight:400;font-size:.88em;margin-left:6px}';document.head.append(style);
 const close=()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false')};
 const content=(host,option)=>{host.replaceChildren(document.createTextNode(option?.textContent||'Seleccionar novedad…'));if(option?.dataset.hint){const small=document.createElement('span');small.className='novDescriptionHint';small.textContent=option.dataset.hint;host.append(small)}};
 const sync=()=>{content(trigger,select.selectedOptions[0]);close()};
 const draw=()=>{menu.replaceChildren();for(const option of [...select.options].filter(option=>option.value)){const button=document.createElement('button');button.type='button';content(button,option);button.addEventListener('click',()=>{select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));sync();trigger.focus()});menu.append(button)}menu.hidden=false;trigger.setAttribute('aria-expanded','true')};
 trigger.addEventListener('click',()=>menu.hidden?draw():close());trigger.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();draw();menu.querySelector('button')?.focus()}});
 menu.addEventListener('keydown',event=>{if(event.key==='Escape'){close();trigger.focus()}});document.addEventListener('pointerdown',event=>{if(!label.contains(event.target))close()});select.addEventListener('change',sync);new MutationObserver(sync).observe(select,{childList:true});select.form.addEventListener('reset',()=>setTimeout(sync,0));sync();
}
installNoveltyMenu();

const noveltyForm=document.querySelector('#noveltyForm');if(noveltyForm){noveltyForm.elements.ubicacion.closest('label').before(noveltyForm.elements.estado.closest('label'));noveltyForm.elements.estado.addEventListener('change',updateRetiredLocation);noveltyForm.addEventListener('reset',()=>{delete noveltyForm.elements.estado.dataset.beforeActa;noveltyForm.elements.estado.disabled=false;noveltyForm.elements.ubicacion.readOnly=false;noveltyForm.elements.ubicacion.disabled=false;const availability=noveltyForm.elements.namedItem('novOperationStatus');if(availability)availability.disabled=false;delete noveltyForm.elements.ubicacion.dataset.beforeRetirement;});}
const inspectionLocation=noveltyForm&&window.SKInspectionLocation.attach(noveltyForm,{currentLocation:()=>selectedAsset?.ubicacion});
mountActaField();window.SKNoveltyForm={update,updateFields,save,renderSaveStatus,actaHTML,refreshActas,selectAsset};window.addEventListener('skweb-synced',update);
window.addEventListener('skweb-documents-changed',refreshActas);
window.addEventListener('focus',()=>{if(document.querySelector('#novelties.active'))void refreshActas()});
document.querySelector('#novDesc')?.addEventListener('change',updateFields);
document.querySelector('#noveltyForm')?.addEventListener('reset',()=>setTimeout(update,0));
window.addEventListener('skweb-options-applied',update);
})();
