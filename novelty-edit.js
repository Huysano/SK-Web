(()=>{
 'use strict';
 const read=(store,id)=>idbResult(db.transaction(store).objectStore(store).get(id));
 const catalogLabel=(key,value)=>window.SKFormOptions?.optionLabel?.(key,value)??value;
 const clean=value=>String(value||'').trim();
 const personLabel=person=>[person.nombre,person.documento].filter(Boolean).join(' · ');
 const description=value=>clean(value).replace(/\s*\([^()]*\)\s*$/,'').trim();
 let opening=false;
 async function open(id,selected){
  if(!window.SKAdminAuth?.isAdmin?.())throw new Error('Solo un administrador puede editar novedades.');
  if(opening||document.getElementById('noveltyEditDialog'))return;
  opening=true;
  try{await openEditor(id,selected)}finally{opening=false}
 }
 async function openEditor(id,selected){
  const local=await read('novelties',id);
  if(selected&&local?.syncState==='pending')throw new Error('Esta novedad tiene cambios pendientes. Sincroniza antes de editarla.');
  const original=selected||local;
  if(!original||original.deleted||original.reversed||original.reversedAt||original.reversado||original.syncState==='pending')
   throw new Error('Selecciona una novedad vigente y sincronizada.');
  const [asset,people,currentDocuments]=await Promise.all([assetForOperation(original.assetId),all('personal'),window.SKActasAdmin.rows('ACTA')]);
  const documents=[...new Map([...(window.SKHistoryClient?.documentIndex?.()||[]).filter(row=>!row.deleted&&row.tipo!=='OFICIO'),...currentDocuments].map(row=>[row.id,row])).values()];
  if(!asset||asset.deleted)throw new Error('Este activo ya no está disponible.');
  const dialog=document.createElement('dialog');dialog.id='noveltyEditDialog';dialog.setAttribute('aria-labelledby','noveltyEditTitle');
  dialog.innerHTML='<h2 id="noveltyEditTitle">Editar novedad</h2><p class="editAsset"></p><form><div class="editFields"></div><p class="editFeedback" role="status" hidden></p><div class="editActions"><button type="button" class="secondary">Cancelar</button><button type="submit">Guardar cambios</button></div></form>';
  dialog.querySelector('.editAsset').textContent=assetLabel(asset);
  const form=dialog.querySelector('form'),fields=form.querySelector('.editFields'),feedback=form.querySelector('[role="status"]');
  function field(label,name,tag,type,value){
   const wrapper=document.createElement('label'),control=document.createElement(tag);
   control.name=name;if(type)control.type=type;control.value=value||'';
   wrapper.append(label,control);fields.append(wrapper);return control;
  }
  function choices(label,name,values,value,blank='Sin cambio'){
   const select=field(label,name,'select');select.add(new Option(blank,''));
   for(const item of new Set([...values,value].filter(Boolean)))select.add(new Option(name==='descripcion'?catalogLabel('novelty.description',item):item,item));
   select.value=value||'';return select;
  }
  const when=window.SKAssetHistory.localTime(original.occurredAt||original.createdAt);
  field('Fecha de la novedad','fechaNovedad','input','date',original.fechaNovedad||when.date).required=true;
  field('Hora de la novedad','horaNovedad','input','time',original.horaNovedad||when.time).required=true;
  const options=key=>window.SKFormOptions?.values(key)||[];
  const rescuer=clean(asset.clase).toLowerCase()==='autorrescatador',visor='Cambio de color del visor';
  const types=options('novelty.description').map(description).filter(value=>value!==visor);
  if(!types.some(window.SKAssetHistory.isLossNotice))types.push('Extravío');
  if(rescuer)types.push(visor);
  const type=choices('Novedad','descripcion',types,description(original.descripcion),'Seleccionar novedad…');type.required=true;
  choices('Mina actual','minaActual',options('asset.owner'),original.minaActual);
  choices('Área actual','areaActual',window.SKAssetRules.custodyAreas(),window.SKAssetRules.custodyAreaName(original.areaActual));
  const peopleList=document.createElement('datalist');peopleList.id='noveltyEditPeople';form.append(peopleList);
  const byLabel=new Map();
  for(const person of people.filter(p=>p.id&&!p.deleted).sort((a,b)=>clean(a.nombre).localeCompare(clean(b.nombre),'es'))){
   const label=personLabel(person);if(!label)continue;
   const key=byLabel.has(label)?label+' · '+person.id:label;byLabel.set(key,person);peopleList.append(new Option(key,key));
  }
  const personFields=[];
  const recorder=field('Quién registra','','input','text',window.SKAssetHistoryUI.registeredByLines({kind:'novelty',raw:original}).join(' · '));
  recorder.id='novEditRecorder';recorder.readOnly=true;recorder.className='derived';
  function personField(label,idField,nameField,docField,legacy){
   const name=original[nameField]||original[legacy],doc=original[docField],previous=people.find(person=>person.id===original[idField]);
   const saved=personLabel({nombre:name||previous?.nombre,documento:doc||previous?.documento})||original[idField]||'';
   const input=field(label,idField,'input','search',saved);input.setAttribute('list',peopleList.id);
   input.placeholder='Buscar por nombre o documento…';input.autocomplete='off';
   input.addEventListener('input',()=>input.setCustomValidity(''));
   personFields.push({input,saved,idField,nameField,docField});
   return input;
  }
  const responsible=personField('Responsable','responsableId','responsableNombre','documentoResponsable','nombreResponsable');
  const responsibleField=document.createElement('div');
  responsibleField.className='novRoleField';
  const responsibleLabel=responsible.closest('label');
  const help=document.querySelector('#noveltyForm .novRoleHelp').cloneNode(true);
  help.open=false;
  responsibleLabel.replaceWith(responsibleField);
  responsibleField.append(responsibleLabel,help);
  personField('Bodeguero/a que entrega o recibe','bodegueroId','bodegueroNombre','documentoBodeguero','nombreBodeguero');
  const state=choices('Estado','estado',options(rescuer?'asset.state.autorrescatador':'asset.state.standard'),original.estado);
  const location=field('Ubicación','ubicacion','input','text',catalogLabel('asset.location',original.ubicacion));location.setAttribute('list','novLocationOptions');
  const inspectionLocation=window.SKInspectionLocation.attach(form);
  const color=choices('Color del visor','estadoVisor',options('asset.viewerColor'),original.estadoVisor,'Seleccionar color…');
  const acta=choices('Acta','actaId',[],'','Seleccionar acta registrada…');
  for(const row of documents){
   const date=window.SKDateCalendar.displayDate(row.fecha);
   acta.add(new Option([window.SKActasAdmin.actaLabel(row),date,row.motivo||row.area].filter(Boolean).join(' · '),row.id));
  }
  if(original.actaId&&!documents.some(row=>row.id===original.actaId))acta.add(new Option('Acta anterior no disponible',original.actaId));
  acta.value=original.actaId||'';
  const notes=field('Observaciones','observaciones','textarea','',original.observaciones||original.notes);notes.rows=2;
  function conditional(control,visible){
   control.closest('label').hidden=!visible;control.disabled=!visible;control.required=visible;
  }
  let manualState=window.SKAssetHistory.isRetirementNotice(type.value)||window.SKAssetHistory.isLossNotice(state.value)?'':state.value;
  let manualLocation=window.SKAssetHistory.isRetiredState(state.value)||window.SKAssetHistory.isLossNotice(location.value)?'':location.value;
  function update(){
   const retirement=window.SKAssetHistory.isRetirementNotice(type.value);
   conditional(color,type.value.toLowerCase()===visor.toLowerCase());
   conditional(acta,/^dad[oa](?:\/[oa])? de baja mediante acta$/i.test(type.value));
   const loss=window.SKAssetHistory.isLossNotice(type.value);
   state.disabled=retirement||loss;
   if(retirement||loss){
    const forcedState=loss?window.SKAssetHistory.lossFields().estado:rescuer?'Dado de baja':'Dado/a de baja';
    if(![...state.options].some(option=>option.value===forcedState))state.add(new Option(forcedState,forcedState));
    state.value=forcedState;
   }else state.value=manualState;
   location.readOnly=loss||window.SKAssetHistory.isRetiredState(state.value);
   location.value=loss?'Extraviado':location.readOnly?'Desechado/a':manualLocation;
   inspectionLocation.update();
   if(!location.readOnly)manualLocation=location.value;
  }
  type.onchange=update;state.onchange=()=>{manualState=state.value;update()};location.oninput=location.onchange=()=>{manualLocation=location.value};update();
  let saving=false,lastDraft='',operationId='';
  const cancel=form.querySelector('.editActions [type="button"]'),save=form.querySelector('.editActions [type="submit"]');
  cancel.onclick=()=>dialog.close();dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault()});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.onsubmit=async event=>{
   event.preventDefault();if(saving||!dialog.open)return;
   const values=Object.fromEntries(new FormData(form));
   if(values.ubicacion)values.ubicacion=values.ubicacion===catalogLabel('asset.location',original.ubicacion)
    ?original.ubicacion:(window.SKFormOptions?.catalogValue?.('asset.location',values.ubicacion)??values.ubicacion);
   for(const {input,saved,idField,nameField,docField} of personFields){
    delete values[idField];const value=clean(input.value);if(value===saved)continue;
    const person=byLabel.get(value);
    if(value&&!person){input.setCustomValidity('Selecciona un funcionario del listado.');input.reportValidity();return;}
    values[idField]=person?.id||'';values[nameField]=person?.nombre||'';values[docField]=person?.documento||'';
   }
   Object.assign(values,{estado:state.value,estadoVisor:color.disabled?'':color.value,actaId:acta.disabled?'':acta.value});
   if(values.observaciones===(original.observaciones||original.notes||''))delete values.observaciones;
   try{
    window.SKRecordLimits?.check(values,original);
   }catch(error){feedback.hidden=false;feedback.textContent=error.message;return;}
   const draft=JSON.stringify(values);
   if(draft!==lastDraft){operationId=uuid();lastDraft=draft;}
   saving=true;form.inert=true;cancel.disabled=save.disabled=true;feedback.hidden=false;feedback.textContent='Guardando corrección…';
   try{
    await assetForOperation(asset.id);
    await window.skSyncApi.editNovelty({id,assetId:asset.id,baseRevision:original.updatedAt||original.createdAt||'',operationId,values});
   }catch(error){
    saving=false;form.inert=false;cancel.disabled=save.disabled=false;
    feedback.textContent=error.message;return;
   }
   dialog.close();
   const status=document.querySelector('#noveltySaveStatus');
   if(status){delete status.dataset.noveltyId;status.hidden=false;status.textContent='✓ Cambios guardados en la novedad.';}
   try{await refresh({savedNoveltyId:id})}catch(error){console.error(error)}
  };
  document.body.append(dialog);dialog.showModal();
 }
 window.SKNoveltyEdit={open};
})();
