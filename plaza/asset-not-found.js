// Registro local-first de un activo fijo que no aparece en Entregas.
(()=>{
'use strict';
const norm=value=>String(value||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const clean=value=>String(value||'').trim();
// La llegada inicial usa el día en Colombia, aunque el dispositivo tenga otra zona horaria.
const arrivalDateFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
const initialArrivalDate=timestamp=>{const parts=Object.fromEntries(arrivalDateFormat.formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]));return `${parts.year}-${parts.month}-${parts.day}`};
function initialArrivalDetails(timestamp,person,shift){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]));
 return {fechaNovedad:initialArrivalDate(timestamp),horaNovedad:`${parts.hour}:${parts.minute}`,descripcionNovedad:'Llegada a mina',documentoResponsable:person?.documento||'',nombreResponsable:person?.nombre||'',documentoBodeguero:shift?.shiftKeeperDocument||'',nombreBodeguero:shift?.shiftKeeperName||''};
}
const uuid=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;
const itemName=item=>clean(item?.name||item?.element||item?.nombre||item?.elemento||item?.CI_ELEMENTO);
const flag=(item,key,legacy)=>{const value=item?.[key]??item?.[legacy];return value===true||['true','si','sí','1','yes'].includes(norm(value))};
const isFixed=item=>flag(item,'isFixedAsset','CI_ES_A_FIJO')||flag(item,'esActivoFijo','fixedAsset');
const recovering=asset=>!!asset&&window.SKAssetHistory?.isLost?.(asset);
const returningFromIncident=asset=>!!asset&&(recovering(asset)||asset.requiresWarehouseIncome===true||norm(asset.estado)==='en reparacion');
const isRepairClass=value=>/^(yt(?:\b|\d)|columnas?\b)/i.test(clean(value));
const minePrefixes={'Providencia':'P','El Silencio':'S','Carla':'C','Alianza':'L'};
const prefixFor=mine=>Object.entries(minePrefixes).find(([name])=>norm(name)===norm(mine))?.[1]||'';
const CLASS_NUMBER_HELP='El número de clase indica el orden de llegada de los activos fijos dentro de su propia categoría. Por ejemplo, la categoría Motosierra lleva una numeración independiente de Pulidora, Rotomartillo y las demás categorías.';
const assetNumber=asset=>clean(asset?.numeroClase||asset?.numeroYT||asset?.orden);
const automaticClassNumber=clase=>window.SKAssetRules.automaticNumberEligible(clase);
const nextClassNumber=(clase,rows=window.SKPlaza?.getData?.().assets||[])=>window.SKAssetRules.classNumber(rows,{clase});
function recentManufacturerControl(control,clase){
 if(!control||control.tagName!=='INPUT')return;
 const id=control.closest('[id]')?.id+'ManufacturerOptions';let list=document.getElementById(id);
 if(!list){list=document.createElement('datalist');list.id=id;control.after(list)}
 control.setAttribute('list',id);
 const rows=(window.SKPlaza?.getData?.().assets||[]).filter(row=>norm(row.clase)===norm(clase)&&clean(row.fabricante)).sort((a,b)=>String(b.createdAt||b.fechaIngreso||'').localeCompare(String(a.createdAt||a.fechaIngreso||'')));
 const seen=new Set(),brands=rows.map(row=>clean(row.fabricante)).filter(value=>{const key=norm(value);if(seen.has(key))return false;seen.add(key);return true}).slice(0,12);
 list.replaceChildren(...window.SKAssetRules.withUnrecordedOption(brands).map(value=>new Option(value,value)));
}

const assetLabel=asset=>{
 const heading=window.SKAssetRules?.equipmentHeading?.(asset)||asset.clase;
 if(window.SKAssetRules.isColumn(asset))return window.SKAssetRules.columnLabel(asset,heading);
 return [heading,assetNumber(asset)&&`# ${assetNumber(asset)}`,asset?.marcaActual||asset?.marcaInterna||asset?.marcaAnterior,window.SKAssetRules.searchSerial(asset?.serial)&&`Serial ${asset.serial}`,asset?.minaOrigen&&`Origen: ${asset.minaOrigen}`].filter(Boolean).join(' · ');
};

const incomeChoices='<option value="">Seleccionar…</option><option value="TRASLADO">No, ingreso normal o retorno</option><option value="REPARACIÓN">Sí, para reparación</option>';
function fillAssetArea(control,value=''){
 const values=window.SKAssetRules.custodyAreas();
 control.replaceChildren(new Option('Seleccionar área…',''),...values.map(area=>new Option(area,area)));
 control.value=value;
}
function fillMineOptions(control){
 const current=control.value,values=window.SKFormOptions?.values?.('asset.owner')||['Sandra K','Providencia','El Silencio','Carla','Alianza'];
 control.replaceChildren(new Option('Seleccionar…',''),...values.map(value=>new Option(value,value)));
 if(current&&!values.includes(current))control.add(new Option(current,current));
 control.value=current;
}
function incomeMarkingContext(clase,mine,kind){
 return {clase,minaOrigen:mine,activoExterno:window.SKAssetRules.isExternalAsset({mina:mine}),
  incomeMarking:isRepairClass(clase)&&!!mine&&!!kind&&window.SKPlaza?.getData?.().capabilities?.externalIncomeV1===true};
}
function incomeContext(type,mine,special){
 if(!['TRASLADO','REPARACIÓN'].includes(type)){alert('Indica si el activo ingresa para reparación.');return null}
 if(special&&!mine){alert('Selecciona la mina de origen.');return null}
 const paraReparacion=type==='REPARACIÓN';
 return {assetAvailabilityVersion:1,paraReparacion,...(paraReparacion?{receivedState:'En reparación'}:{}),...(special?{incomeType:type,originMine:mine}:{})};
}
function prepareNewAsset(candidate,owner,areaInicial,context){
 if(!owner){alert('Selecciona la mina propietaria.');return false}
 const marking=incomeMarkingContext(candidate.clase,owner,context.incomeType);
 if(marking.incomeMarking&&marking.activoExterno&&!prefixFor(owner)){
  alert('La mina seleccionada necesita un prefijo de marcación. Solicita al administrador que lo configure.');return false;
 }
 Object.assign(candidate,{mina:owner,minaOrigen:owner,areaInicial,activoExterno:marking.activoExterno});
 if(context.incomeType)Object.assign(candidate,{tipoIngresoInicial:context.incomeType,incomeMarking:marking.incomeMarking});
 if(automaticClassNumber(candidate.clase)){
  candidate.classNumberPolicy='auto-v1';
  candidate.numeroYT=window.SKAssetRules.classNumber(window.SKPlaza.getData().assets||[],candidate);
 }
 candidate.numeroClase=candidate.numeroYT;
 candidate.marcaActual=candidate.marcaInterna||'';
 return true;
}
function receiveAtPlaza(asset,draft){
 const repair=draft.paraReparacion===true||draft.incomeType==='REPARACIÓN';
 const activoExterno=window.SKAssetRules.isExternalAsset(asset);
 Object.assign(asset,{ubicacion:'Bodega de Superficie',minaActual:'Sandra K',areaActual:'Plaza Blending',
  estado:repair?'En reparación':draft.receivedState,disponibleEntrega:!repair&&draft.receivedState==='Operativo/a'?'Sí':'No',
  activoExterno,ingresoTemporal:repair&&activoExterno});
 if(draft.incomeType)Object.assign(asset,{ultimoTipoIngreso:draft.incomeType,ultimaMinaOrigen:draft.originMine});
}

function selectedItem(){const data=window.SKPlaza?.getData?.()||{},id=document.querySelector('#deliveryForm [name="itemId"]')?.value;return(data.inventoryCriteria||[]).find(item=>item.id===id)}
function field(panel,name){return panel.querySelector(`[name="${name}"]`)}
function visibleFields(item,newAsset=false,assetContext=null){return{numeroYT:true,modelo:flag(item,'usesModel','CI_USA_MODELO'),serial:!window.SKAssetRules.isColumn(itemName(item)),largo:flag(item,'usesLength','CI_USA_LARGO'),tamano:!!window.SKAssetRules.sizeUnitFor?.(itemName(item),item),fabricante:/^motosierras?$/.test(norm(itemName(item)))||flag(item,'usesManufacturer','CI_USA_FABRICANTE'),marcaInterna:!(newAsset&&window.SKAssetMarking.eligible(assetContext||itemName(item)))&&flag(item,'requiresInternalMark','CI_REQUIERE_MARCA_INTERNA')}}
const serialPrompt='Ingresa el serial o escribe «No registra».';
const assetFieldLabels={numeroYT:'NÚMERO DE CLASE',modelo:'MODELO',largo:'LARGO FT',tamano:'TAMAÑO',fabricante:'MARCA COMERCIAL / FABRICANTE',marcaInterna:'MARCA INTERNA'};
function requiredField(name,item){
 if(name==='serial')return window.SKAssetRules.requiresSerial({clase:itemName(item)},item);
 if(name==='tamano')return window.SKAssetRules.sizeRequiredFor(itemName(item),item);
 return true;
}
function newAssetIssue(item,asset){
 if(!isFixed(item)||item.deleted||item.active===false||norm(itemName(item))!==norm(asset.clase)){
  return {message:'Selecciona una clase activa del catálogo local de activos fijos.'};
 }
 if(!window.SKAssetRules.sizeUnitFor&&(/^pulidoras?\b/.test(norm(asset.clase))||flag(item,'usesSize','CI_USA_TAMANO')||asset.tamano!=null)){
  return {message:'Actualiza Plaza Blending para verificar el tamaño antes de registrar este activo.'};
 }
 for(const [name,show] of Object.entries(visibleFields(item,true,asset))){
  if(!show)continue;
  if(name==='tamano'){
   const hasValue=asset.tamano!==undefined&&asset.tamano!==null&&String(asset.tamano).trim()!=='';
   if(!hasValue&&!requiredField(name,item))continue;
   const unit=window.SKAssetRules.sizeUnitFor(asset,item);
   if(window.SKAssetRules.positiveSize(asset.tamano)===null||asset.unidadTamano!==unit)
    return {name,message:'Ingresa un tamaño mayor que cero en '+sizeUnitLabel(unit)+' para registrar '+asset.clase+'.'};
   continue;
  }
  if(!requiredField(name,item))continue;
  if(name==='serial'){
   if(!window.SKAssetRules.hasIdentity(asset,item))return {name,message:serialPrompt};
  }else if(!clean(asset[name])&&!(name==='marcaInterna'&&asset.marcaInternaNoRegistra===true))return {name,message:'Completa '+assetFieldLabels[name]+' para registrar '+asset.clase+'.'};
 }
}
const sizeUnitLabel=unit=>unit==='in'?'pulgadas':'pies (ft)';
function configureSizeControl(input,item){
 const unit=window.SKAssetRules.sizeUnitFor?.(itemName(item),item)||'';
 input.closest('label').querySelector('span').textContent=unit?'TAMAÑO ('+(unit==='in'?'PULGADAS':'PIES')+')':'TAMAÑO';
 if(input.dataset.sizeUnit!==unit)input.value='';
 input.dataset.sizeUnit=unit;
}
function readAssetFields(fields,getInput,item){
 const asset={clase:itemName(item)};
 for(const [name,show] of Object.entries(fields)){
  if(!show)continue;
  const control=getInput(name),value=clean(control.value);
  if(name==='tamano'){
   if(value||control.validity?.badInput){
    asset.tamano=control.validity?.badInput?NaN:window.SKAssetRules.positiveSize(value)??value;
    asset.unidadTamano=control.dataset.sizeUnit;
   }
  }else asset[name]=value;
 }
 window.SKAssetRules.normalizeAssetIdentification(asset);
 return asset;
}
function validAssetForm(item,asset,getInput){
 const issue=newAssetIssue(item,asset);
 if(!issue)return true;
 if(issue.name)getInput(issue.name).focus();
 alert(issue.message);return false;
}
function newAssetHint(item){
 return window.SKAssetRules.requiresSerial({clase:itemName(item)},item)?serialPrompt:'Completa los datos requeridos para esta clase.';
}
function incomeManufacturerControl(panel,item){
 const selector='[data-income-asset-input="fabricante"]';let control=panel.querySelector(selector);
 const dropdown=/^motosierras?$/.test(norm(itemName(item)));
 if((control.tagName==='SELECT')!==dropdown){const replacement=document.createElement(dropdown?'select':'input');replacement.dataset.incomeAssetInput='fabricante';if(!dropdown)replacement.autocomplete='off';control.replaceWith(replacement);control=replacement}
 if(!dropdown){control.placeholder='Marca comercial o No registra';recentManufacturerControl(control,itemName(item));}
 if(dropdown){const brands=window.SKFormOptions?.values?.('asset.manufacturer.motosierra')||['Makita','Stihl'];control.replaceChildren(new Option('Seleccionar marca…',''),...window.SKAssetRules.withUnrecordedOption(brands).map(brand=>new Option(brand,brand)))}
}
function duplicate(rows,candidate){return window.SKAssetRules.duplicateIdentity(rows,candidate)||window.SKAssetRules.mineIdentifierConflict(rows,candidate)?.found}
function injectStyle(){if(document.querySelector('#plazaNewAssetStyle'))return;const style=document.createElement('style');style.id='plazaNewAssetStyle';style.textContent=`#assetNotFoundBtn{grid-column:1/-1}.deliveryAssetDetails{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:14px;border:1px solid #ccd8e0;border-radius:11px;background:#f7f9fa}.deliveryAssetDetails[hidden]{display:none}.deliveryAssetDetails h3,.deliveryAssetDetails .assetRegisterHint,.deliveryAssetDetails .assetRegisterActions{grid-column:1/-1;margin:0}.deliveryAssetDetails label[hidden]{display:none}.deliveryAssetDetails select:disabled{background:#e9eef2;color:#52687a;opacity:1;cursor:default}.deliveryAssetDetails input[readonly]{background:#e9eef2;color:#52687a}.assetClassNumberField{position:relative}.assetRegisterActions{display:flex;justify-content:center;gap:10px}.assetRegisterActions button{width:auto}.assetRegisterActions [data-cancel-new-asset]{background:#eef2f5;color:#173d59}@media(max-width:560px){.deliveryAssetDetails{grid-template-columns:1fr}}`;document.head.append(style)}
function createAssetSummary(id){
 const card=document.createElement('article');
 card.id=id;card.className='selectedAssetSummary';card.hidden=true;
 card.innerHTML='<small>ACTIVO SELECCIONADO</small><h3></h3><dl></dl>';
 const title=card.querySelector('h3');
 title.id=id+'Title';card.setAttribute('aria-labelledby',title.id);
 return card;
}
// El paso de búsqueda conserva el mismo formulario, el borrador y sus controles de movimiento.
function mountAssetSelection(form,card,search,clearCurrent){
 const bar=document.createElement('div');
 bar.className='assetSearchBar';bar.hidden=true;
 bar.innerHTML='<h2></h2><button type="button" class="secondaryAction">CANCELAR</button>';
 form.prepend(bar);
 const remove=document.createElement('button');
 remove.type='button';remove.className='removeSelectedAsset';remove.textContent='×';remove.hidden=true;
 remove.setAttribute('aria-label','Quitar activo seleccionado');remove.title='Quitar activo';
 card.tabIndex=-1;card.append(remove);
 function clear(){
  const item=form.elements.itemId,label=item.closest('label');
  label._clearItemSearch();form.elements.notes.value='';
  if(clearCurrent)clearCurrent();
  else item.dispatchEvent(new Event('change',{bubbles:true}));
  label.querySelector('.itemSearchInput')?.focus();
 }
 remove.addEventListener('click',clear);
 bar.querySelector('button').addEventListener('click',clear);
 form.addEventListener('keydown',event=>{
  if(form.dataset.assetStep==='search'&&event.key==='Escape'){
   event.preventDefault();clear();
  }
 });
 form.addEventListener('submit',event=>{
  if(form.dataset.assetStep==='search'){event.preventDefault();event.stopImmediatePropagation()}
 },true);
 return (active,item,asset)=>{
  const previous=form.dataset.assetStep,step=active?(asset?'selected':'search'):'';
  if(step)form.dataset.assetStep=step;else delete form.dataset.assetStep;
  bar.hidden=step!=='search';remove.hidden=step!=='selected';
  if(step==='search')bar.querySelector('h2').textContent='Seleccionar '+itemName(item);
  if(step===previous||!form.closest('.view.active'))return;
  if(step==='search'){
   if(window.matchMedia?.('(pointer:coarse)').matches){
    // Mostrar las filas sin desplegar el teclado hasta que se toque el buscador.
    const title=bar.querySelector('h2');title.tabIndex=-1;title.focus();
    search.closest('label')?._openAssetSearch?.();
   }else search.focus();
  }
  if(step==='selected')card.focus();
 };
}
function renderSelectedAsset(card,item,asset){
 const fields=visibleFields(item),mark=clean(asset.nuevaMarca||asset.marcaActual||asset.marcaInterna);
 const previous=clean(asset.marcaPrevia||asset.marcaAnterior||asset.numeroMarcaActual);
 const title=card.querySelector('h3'),details=card.querySelector('dl');
 const heading=window.SKAssetRules?.equipmentHeading?.(asset);
 title.textContent=[heading||clean(asset.clase)||itemName(item),mark].filter(Boolean).join(' · ');
 const projection=window.SKPlaza.assetProjection(asset);
 const custody=window.SKAssetRules.custody(projection.asset,projection.events);
 const size=window.SKAssetRules.assetSize?.(asset),expectedUnit=window.SKAssetRules.sizeUnitFor?.(asset,item);
 const sizeSummary=[window.SKAssetRules.formatSize?.(size),expectedUnit&&size?.unit!==expectedUnit&&'Revisar tamaño'].filter(Boolean).join(' · ');
 const values=[
  ['#',window.SKAssetRules.classNumberValue(asset)],
  ['Modelo',!heading&&fields.modelo&&asset.modelo],
  ['Fabricante',fields.fabricante&&(asset.fabricante||asset.marcaComercial)],
  ['Serial',fields.serial&&asset.serial],
  ['Marca interna',!mark&&asset.marcaInternaNoRegistra&&'No registra'],
  ['Marca anterior',previous!==mark&&previous],
  ['Largo (ft)',fields.largo&&asset.largo],
  ['Tamaño',window.SKAssetAccessories?.grinderInfo?.(asset)?'':sizeSummary],
  ['Mina propietaria',custody.owner||'—'],
  ['Asignada a',custody.initial||'—'],
  ['Ubicación',custody.location||'—'],
  ['Extravío',recovering(asset)?'Al guardar se registrará la recuperación.':''],
  ['Observaciones',window.SKAssetRules.observations(projection.asset,projection.events)]
 ];
 details.replaceChildren();
 for(const [label,value] of values){
  if(!clean(value)||norm(value)==='no aplica')continue;
  const pair=document.createElement('div'),term=document.createElement('dt'),description=document.createElement('dd');
  term.textContent=label;
  if(label==='#')term.title='Número de clase';
  if(label==='Mina propietaria'&&window.SKAssetRules.isExternalAsset(asset)){
   const owner=document.createElement('span');owner.className='assetExternalMine';owner.textContent=value;description.append(owner);
  }else description.textContent=value;
  pair.append(term,description);
  details.append(pair);
 }
 const features=window.SKAssetAccessories?.summary?.(asset);
 if(features)details.insertAdjacentHTML('beforeend','<div><dt>Pulidora</dt><dd>'+features+'</dd></div>');
}
function mount(){
 const assetField=document.querySelector('#deliveryAssetField'),form=document.querySelector('#deliveryForm');
 if(!assetField||!form||document.querySelector('#assetNotFoundBtn'))return;
 injectStyle();
 const select=document.querySelector('#deliveryAssetId'),button=document.createElement('button'),panel=document.createElement('fieldset');
 const summary=createAssetSummary('deliveryAssetSummary');
 const quickFeatures=document.createElement('fieldset');quickFeatures.hidden=true;
 button.type='button';button.id='assetNotFoundBtn';button.className='secondaryAction';button.textContent='NO LO ENCONTRÉ';button.hidden=true;
 panel.id='deliveryAssetDetails';panel.className='deliveryAssetDetails';panel.hidden=true;panel.disabled=true;panel.innerHTML=`<h3>DATOS DEL ACTIVO</h3><p class="assetRegisterHint"></p><label class="assetClassNumberField" data-asset-field="numeroYT">NÚMERO DE CLASE<button type="button" class="assetFieldInfo" data-class-number-info aria-label="¿Qué es el número de clase?"></button><input name="numeroYT" autocomplete="off"></label><label data-asset-field="modelo">MODELO<input name="modelo" autocomplete="off"></label><label data-asset-field="serial">SERIAL<input name="serial" list="plazaNoRegistraOptions" placeholder="Serial o No registra" autocomplete="off"></label><label data-asset-field="largo">LARGO FT<input name="largo" type="number" min="0" step="any"></label><label data-asset-field="tamano"><span>TAMAÑO</span><input name="tamano" inputmode="decimal" type="number" min="0" step="any"></label><label data-asset-field="fabricante">MARCA COMERCIAL / FABRICANTE<input name="fabricante" placeholder="Marca comercial o No registra" autocomplete="off"></label><label data-asset-field="marcaInterna">MARCA INTERNA<input name="marcaInterna" list="plazaNoRegistraOptions" placeholder="Marca o No registra" autocomplete="off"></label><label>MINA PROPIETARIA<select name="ownerMine" required></select></label><label data-asset-area>ASIGNADA A<select name="areaInicial"></select></label><label>¿INGRESA PARA REPARACIÓN?<select name="incomePurpose" required>${incomeChoices}</select></label><div class="assetRegisterActions"><button type="button" data-save-new-asset>REGISTRAR ACTIVO</button><button type="button" data-cancel-new-asset>CANCELAR</button></div>`;
 panel.append(quickFeatures);if(panel.querySelector('[name="tamano"]'))quickFeatures.dataset.nativeGrinderSize='1';
 assetField.after(summary,button,panel);
 const updateSelection=mountAssetSelection(form,summary,assetField.querySelector('#deliveryAssetSearch'));
 const warning=assetField.querySelector('[role="status"]');
 const refresh=()=>{
  const item=selectedItem(),fixed=isFixed(item);
  const asset=fixed&&select.value&&(window.SKPlaza.getData().assets||[]).find(row=>row.id===select.value);
  if(!fixed||asset||panel.dataset.itemId!==item.id){panel.hidden=true;panel.disabled=true}
  summary.hidden=!asset;
  if(asset)renderSelectedAsset(summary,item,asset);
  const warehouse=form.dataset.deliveryMode==='warehouse';
  const warningHost=warehouse&&asset?summary:assetField;
  if(warning&&warning.parentElement!==warningHost)warningHost.append(warning);
  updateSelection(warehouse&&fixed&&panel.hidden,item,asset);
  button.hidden=!fixed||Boolean(asset)||!panel.hidden;
  button.textContent=Array.from(select.options).some(option=>option.value)?'¿NO LO ENCONTRASTE?':'NO LO ENCONTRÉ';
 };
 const beginNew=()=>{
  const grinderName=itemName(selectedItem());quickFeatures.hidden=!window.SKAssetRules.isGrinder(grinderName);quickFeatures.disabled=quickFeatures.hidden;window.SKAssetAccessories.reset(quickFeatures);
  if(!quickFeatures.hidden)window.SKAssetAccessories.configure(quickFeatures,{name:grinderName,isFixedAsset:true,allowAccessories:true});
  const item=selectedItem();
  if(!isFixed(item))return;
  select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));
  panel.dataset.itemId=item.id;panel.hidden=false;panel.disabled=false;button.hidden=true;updateSelection(false,item,null);
  panel.querySelector('h3').textContent='REGISTRAR '+itemName(item).toUpperCase();
  panel.querySelector('.assetRegisterHint').textContent=newAssetHint(item)+' El activo también quedará registrado en Ingresos.';
  const automatic=automaticClassNumber(itemName(item));
  for(const [name,show] of Object.entries(visibleFields(item,true))){
   const input=field(panel,name);
   if(name==='tamano')configureSizeControl(input,item);
   input.closest('label').hidden=!show||(name==='numeroYT'&&automatic);
   input.disabled=!show;
   input.required=show&&requiredField(name,item);
   input.value=name==='numeroYT'&&automatic?nextClassNumber(itemName(item)):'';
  }
  fillAssetArea(field(panel,'areaInicial'));
  field(panel,'ownerMine').value='';fillMineOptions(field(panel,'ownerMine'));
  field(panel,'incomePurpose').value='';
  recentManufacturerControl(field(panel,'fabricante'),itemName(item));
  panel.scrollIntoView({behavior:'smooth',block:'nearest'});
  panel.querySelector('label:not([hidden]) input:enabled')?.focus();
 };
 const cancelNew=()=>{panel.hidden=true;panel.disabled=true;refresh();if(form.dataset.assetStep!=='search')button.focus()};
 const quickMarking=()=>incomeMarkingContext(itemName(selectedItem()),field(panel,'ownerMine').value,field(panel,'incomePurpose').value);
 const updateQuickMark=()=>{
  const input=field(panel,'marcaInterna'),enabled=visibleFields(selectedItem(),true,quickMarking()).marcaInterna;
  input.closest('label').hidden=!enabled;input.disabled=!enabled;input.required=enabled;
 };
 for(const name of ['ownerMine','incomePurpose'])field(panel,name).addEventListener('change',updateQuickMark);
 const saveButton=panel.querySelector('[data-save-new-asset]');
 let savingNew=false;
 const saveNew=async()=>{if(savingNew||panel.hidden||panel.disabled)return;savingNew=true;saveButton.disabled=true;try{const item=selectedItem(),data=JSON.parse(JSON.stringify(window.SKPlaza?.getData?.()||null)),user=window.SKPlaza?.getUser?.();if(!item||!data||!isFixed(item))return;const getInput=name=>field(panel,name);
 const owner=clean(getInput('ownerMine').value),context=incomeContext(getInput('incomePurpose').value,owner,isRepairClass(itemName(item)));
 if(!context)return;
 if(!context.paraReparacion)context.receivedState='Operativo/a';
 const candidate=readAssetFields(visibleFields(item,true,quickMarking()),getInput,item);
 if(!quickFeatures.hidden)Object.assign(candidate,window.SKAssetAccessories.read(quickFeatures));
 if(!prepareNewAsset(candidate,owner,clean(getInput('areaInicial').value),context)||!validAssetForm(item,candidate,getInput))return;
 const found=duplicate(data.assets||[],candidate);
 if(found)return alert(`Este activo ya está registrado: ${assetLabel(found)}.`);
 const times=window.SKPlaza.movementTimes(form),assetId=uuid(),incomeId=uuid();
 const asset={id:assetId,...candidate,criteriaId:item.id,...times,fechaIngreso:initialArrivalDate(times.recordedAt),initialRegistration:window.SKAssetHistory.registroInicial(times.recordedAt,user,'plaza'),syncState:'pending',registeredFrom:'plaza-delivery',registeredBy:user?.documento||''};
 receiveAtPlaza(asset,context);
 const income={id:incomeId,syncEventId:incomeId,itemId:item.id,itemName:itemName(item),assetId,assetLabel:assetLabel(asset),quantity:1,notes:'Alta de activo fijo desde el menú Entregas',operatorId:user?.id||'',operatorDocument:user?.documento||'',operatorName:user?.nombre||'',...context,minaActual:asset.minaActual,areaActual:asset.areaActual,...times,syncState:'pending'};
 Object.assign(asset,window.SKAssetMarking.prepare(asset));
 (data.assets||(data.assets=[])).push(asset);(data.blendingIncomes||(data.blendingIncomes=[])).push(income);form.inert=true;await window.SKPlaza.saveData(data);
 panel.hidden=true;panel.disabled=true;
 for(const control of panel.querySelectorAll('input,select'))control.value='';
 form.inert=false;window.SKPlaza.refreshDelivery?.();select.value=context.paraReparacion?'':assetId;select.dispatchEvent(new Event('change',{bubbles:true}));window.SKPlaza.updatePendingBadge?.();if(!window.SKAssetMarking.saved([asset]))alert(context.paraReparacion?'Ingreso registrado para reparación. El activo no está disponible para entrega.':'Activo registrado. También se creó una fila en Ingresos y ya quedó seleccionado para continuar la entrega.');window.SKPlaza.sync?.(true)}catch(error){alert(error.message||'No fue posible guardar el activo.')}finally{form.inert=false;savingNew=false;saveButton.disabled=false}};
 form.elements.itemId.addEventListener('change',refresh);
 select.addEventListener('change',refresh);
 new MutationObserver(refresh).observe(select,{childList:true});
 panel.addEventListener('focusin',event=>{if(event.target===field(panel,'fabricante'))recentManufacturerControl(event.target,itemName(selectedItem()))});button.addEventListener('click',beginNew);panel.querySelector('[data-class-number-info]').addEventListener('click',()=>alert(CLASS_NUMBER_HELP));panel.querySelector('[data-cancel-new-asset]').addEventListener('click',cancelNew);saveButton.addEventListener('click',saveNew);refresh();
}
function plazaIncomeBlockReason(asset,row){
 if(window.SKAssetHistory.isRetired(asset)&&window.SKPlaza.getUser()?.principal!==true)return 'Dado de baja · Solo consulta';
 if(recovering(asset))return '';
 const location=window.SKAssetHistory.isRetired(asset)?asset.ubicacion:(row||window.SKPlaza.assetProjection(asset)).asset.ubicacion;
 const warehouse=window.SKAssetHistory.warehouseArea(location);
 if(['DESMIN','Sostenimiento','Selectivos'].includes(warehouse))return 'Solo consulta · Usa Enviar a Plaza desde '+warehouse+'.';
 if(asset.requiresWarehouseIncome!==true&&window.SKAssetHistory.isPlazaLocation(location))return 'Este activo ya está en Plaza Blending. No necesita otro ingreso.';
 return '';
}
function mountIncome(){
 const form=document.querySelector('#incomeForm');if(!form||document.querySelector('#incomeAssetPanel'))return;
 const panel=document.createElement('div');
 panel.id='incomeAssetPanel';panel.className='deliveryAssetDetails';panel.hidden=true;
 panel.innerHTML=`<h3><span id="incomeActiveClass"></span><button type="button" id="removeNewIncomeAsset" class="secondaryAction" aria-label="Quitar activo nuevo">Quitar</button></h3>
 <div class="incomeAssetMode" role="group" aria-label="Seleccionar o registrar activo"><button type="button" data-income-mode="registered" aria-pressed="true">Buscar activo</button><button type="button" data-income-mode="new" aria-pressed="false">+ Nuevo</button></div>
 <p class="assetRegisterHint"></p>
 <select name="assetId" id="incomeAssetId" hidden aria-label="Activo seleccionado"><option value="">Seleccionar…</option></select>
 <label class="incomeAssetSearchField"><input type="search" id="incomeAssetSearch" aria-label="Buscar activo" placeholder="Buscar por serial, marca, mina, ubicación u observaciones…" autocomplete="off" aria-controls="incomeAssetResults" aria-describedby="incomeAssetSearchStatus"></label>
 <p id="incomeAssetSearchStatus" role="status" aria-live="polite"></p><div id="incomeAssetResults"></div>
 <label id="incomeOriginField">MINA PROPIETARIA<select id="incomeOriginMine"><option value="">Seleccionar…</option></select></label>
 <label data-income-area-field>ASIGNADA A<select data-income-asset-input="areaInicial"></select></label>
 <label id="incomeTypeField">¿INGRESA PARA REPARACIÓN?<select id="incomeType">${incomeChoices}</select></label>
 <fieldset id="incomeConditionField" class="incomeArrivalState"><legend>ESTADO EN QUE LLEGA</legend><div class="incomeArrivalChoices"><label><input type="radio" name="receivedState" value="Operativo/a" required><span>Operativo</span></label><label><input type="radio" name="receivedState" value="Averiado/a" required><span>Averiado</span></label></div></fieldset>
 <p id="incomeOriginHint" class="assetRegisterHint"></p>
 <label class="assetClassNumberField" data-income-asset-field="numeroYT">NÚMERO DE CLASE<button type="button" class="assetFieldInfo" data-class-number-info aria-label="¿Qué es el número de clase?"></button><input data-income-asset-input="numeroYT" autocomplete="off"></label><label data-income-asset-field="fabricante">MARCA COMERCIAL<input data-income-asset-input="fabricante" autocomplete="off"></label><label data-income-asset-field="modelo">MODELO<input data-income-asset-input="modelo" autocomplete="off"></label><label data-income-asset-field="serial">SERIAL<input data-income-asset-input="serial" list="plazaNoRegistraOptions" placeholder="Serial o No registra" autocomplete="off"></label><label data-income-asset-field="largo">LARGO FT<input data-income-asset-input="largo" type="number" min="0" step="any"></label><label data-income-asset-field="tamano"><span>TAMAÑO</span><input data-income-asset-input="tamano" inputmode="decimal" type="number" min="0" step="any"></label><label data-income-asset-field="marcaInterna">MARCA INTERNA<input data-income-asset-input="marcaInterna" list="plazaNoRegistraOptions" placeholder="Marca o No registra" autocomplete="off"></label>`;
 const features=document.createElement('fieldset');features.hidden=true;panel.append(features);
 const hasNativeSize=!!panel.querySelector('[data-income-asset-input="tamano"]');
 if(hasNativeSize)features.dataset.nativeGrinderSize='1';
 const summary=createAssetSummary('incomeAssetSummary');
 panel.querySelector('#incomeAssetResults').after(summary);
 form.elements.notes.closest('label').before(panel);
 const select=panel.querySelector('#incomeAssetId'),search=panel.querySelector('#incomeAssetSearch'),results=panel.querySelector('#incomeAssetResults'),status=panel.querySelector('#incomeAssetSearchStatus'),incomeType=panel.querySelector('#incomeType'),originMine=panel.querySelector('#incomeOriginMine'),originHint=panel.querySelector('#incomeOriginHint');
 const conditionField=panel.querySelector('#incomeConditionField'),conditions=Array.from(conditionField.querySelectorAll('input'));
 const clearCondition=()=>{for(const control of conditions){control.checked=false;control.setCustomValidity('');}};
 const updateSelection=mountAssetSelection(form,summary,search,()=>window.SKPlaza.clearIncomeAsset());
 let mode='registered',lastItemId='',newValues={},registeredId='';
 const input=name=>panel.querySelector(`[data-income-asset-input="${name}"]`),currentItem=()=>window.SKPlaza.getIncomeAssetItem(),selectedAsset=()=> (window.SKPlaza?.getData?.().assets||[]).find(row=>row.id===registeredId);
 const classAssets=item=>{const type=norm(itemName(item));return(window.SKPlaza?.getData?.().assets||[]).filter(asset=>!window.SKPlaza.incomeHasAsset(asset.id)&&!asset.deleted&&norm(asset.clase)===type)};
 const blockedReason=plazaIncomeBlockReason;
 const matches=query=>window.SKPlaza.assetPickerRows(classAssets(currentItem()),query);
 const markingContext=()=>incomeMarkingContext(itemName(currentItem()),originMine.value,incomeType.value);
 const rememberNew=()=>{
  if(mode!=='new')return;
  newValues.areaInicial=input('areaInicial').value;
  newValues.unidadTamano=input('tamano').dataset.sizeUnit;
  newValues.originMine=originMine.value;
  newValues.incomeType=incomeType.value;
  newValues.receivedState=conditions.find(control=>control.checked)?.value||'';
  for(const name of Object.keys(visibleFields(currentItem(),true,markingContext())))newValues[name]=input(name).value;
 };
 const configure=()=>{
  const item=currentItem(),fixed=isFixed(item),isNew=mode==='new',asset=isNew?null:selectedAsset(),special=fixed&&isRepairClass(itemName(item))&&!returningFromIncident(asset),fields=visibleFields(item,isNew,markingContext());
  panel.hidden=!fixed;
  features.hidden=!(fixed&&isNew&&window.SKAssetRules.isGrinder(itemName(item)));
  features.disabled=features.hidden;
  if(!features.hidden)window.SKAssetAccessories.configure(features,{name:itemName(item),isFixedAsset:true,allowAccessories:true});
  panel.querySelector('#incomeActiveClass').textContent=itemName(item);
  const choosePurpose=fixed&&(isNew||!!asset),forRepair=choosePurpose&&incomeType.value==='REPARACIÓN',chooseCondition=choosePurpose&&incomeType.value==='TRASLADO';
  incomeType.closest('label').hidden=!choosePurpose;incomeType.disabled=!choosePurpose;incomeType.required=choosePurpose;
  conditionField.hidden=!chooseCondition;conditionField.disabled=!chooseCondition;
  for(const control of conditions){control.disabled=!chooseCondition;control.required=chooseCondition;}
  if(forRepair)clearCondition();
  for(const button of panel.querySelectorAll('[data-income-mode]'))button.setAttribute('aria-pressed',String(button.dataset.incomeMode===mode));
  const editing=fixed&&isNew;
  panel.querySelector('.incomeAssetSearchField').hidden=isNew;
  search.disabled=!fixed||isNew;status.hidden=isNew||!!asset;results.hidden=isNew||!!asset;
  const areaControl=input('areaInicial');
  areaControl.closest('label').hidden=!editing;areaControl.disabled=!editing;
  if(editing){
   fillAssetArea(areaControl,newValues.areaInicial||'');
   incomeManufacturerControl(panel,item);
  }
  for(const [name,enabled] of Object.entries(fields)){
   const control=input(name),show=editing&&enabled;
   control.closest('label').hidden=!show||(name==='numeroYT'&&automaticClassNumber(itemName(item)));
   control.disabled=!show;control.required=show&&requiredField(name,item);
   control.value=editing?(newValues[name]||''):'';
   if(name==='tamano'){
    configureSizeControl(control,item);
    if(newValues.unidadTamano!==control.dataset.sizeUnit)control.value='';
   }
  }
  if(isNew&&automaticClassNumber(itemName(item)))input('numeroYT').value=nextClassNumber(itemName(item));
  const registeredMine=asset?window.SKAssetRules.custody(asset).owner:'';
  const chooseMine=editing||!!(special&&asset&&!registeredMine);
  originMine.disabled=!chooseMine;originMine.required=chooseMine;
  originMine.closest('label').hidden=!chooseMine;
  originMine.closest('label').childNodes[0].textContent=editing?'MINA PROPIETARIA':'MINA DE ORIGEN';
  summary.hidden=!fixed||!asset;
  if(!summary.hidden)renderSelectedAsset(summary,item,asset);
  updateSelection(fixed&&!isNew,item,asset);
  originHint.hidden=!special||!choosePurpose;
  const context=markingContext(),markSeparator=window.SKPlaza?.getData?.().capabilities?.externalMarkSeparator==='-'?'-':'';
  originHint.textContent='El ingreso a Plaza Blending conserva la mina propietaria y el área inicial.';
  if(isNew&&context.activoExterno&&context.incomeMarking)originHint.textContent+=` La marca llevará el prefijo de la mina de origen (ej. ${prefixFor(originMine.value)||'P'}${markSeparator}AA).`;
  const hint=panel.querySelector('.assetRegisterHint');
  hint.hidden=!!asset;
  hint.textContent=isNew?newAssetHint(item):'Busca y selecciona un activo existente. Si aún no está registrado, toca «+ Nuevo».';
  select.replaceChildren(new Option('Seleccionar…',''));if(fixed&&(isNew||asset)){select.add(new Option(isNew?'Nuevo activo':assetLabel(asset),isNew?'__new__':asset.id));select.value=isNew?'__new__':asset.id}
 };
 const choose=asset=>{if(blockedReason(asset))return;if(registeredId!==asset.id){clearCondition();incomeType.value='';originMine.value=''}registeredId=asset.id;search.value=window.SKAssetRules.isColumn(asset)?(window.SKAssetRules.columnIdentity(asset).number||window.SKAssetRules.columnIdentity(asset).mark):(window.SKAssetRules.searchSerial(asset.serial)||asset.marcaActual||asset.marcaInterna||assetNumber(asset));configure()};
 const renderSearch=()=>{
  const item=currentItem();if(!isFixed(item)||mode!=='registered')return;
  const query=clean(search.value),matcher=window.SKPlaza.assetQueryMatcher(query),rows=matches(matcher);results.hidden=false;
  status.textContent=window.SKAssetRules.assetCount(rows.length);
  window.SKPlaza.renderAssetPicker(results,rows,matcher,renderSearch,(asset,row)=>{
   const blocked=blockedReason(asset,row),disabled=blocked&&!window.SKAssetHistory.isRetired(asset);
   return {attributes:'data-income-asset="'+window.SKAssetSearch.escape(asset.id)+'"'+(disabled?' disabled':''),
    message:recovering(asset)?'Extravío · Registrar recuperación':blocked};
  },query?'Sin coincidencias. Si el activo aún no está registrado, toca «+ Nuevo».':'No hay activos registrados de esta clase. Toca «+ Nuevo» para registrarlo.');
 };
 results.addEventListener('click',event=>{
  const button=event.target.closest('button[data-income-asset]');if(!button||button.disabled)return;
  const asset=classAssets(currentItem()).find(row=>row.id===button.dataset.incomeAsset);
  if(!asset||blockedReason(asset)){button.focus();return;}
  choose(asset);
 });
 const refresh=()=>{const id=currentItem()?.id||'';if(id!==lastItemId){lastItemId=id;mode='registered';newValues={};window.SKAssetAccessories.reset(features);registeredId='';search.value='';incomeType.value='';originMine.value='';clearCondition()}fillMineOptions(originMine);configure();if(!registeredId)renderSearch()};
 panel.querySelector('[data-class-number-info]').addEventListener('click',()=>alert(CLASS_NUMBER_HELP));
 panel.querySelector('#removeNewIncomeAsset').addEventListener('click',()=>{
  window.SKPlaza.clearIncomeAsset();
  form.querySelector('#incomeFormItemSearch')?.focus();
 });
 panel.querySelectorAll('[data-income-mode]').forEach(button=>button.addEventListener('click',()=>{
  if(mode===button.dataset.incomeMode){
   if(mode==='registered')search.focus();
   return;
  }
  rememberNew();
  mode=button.dataset.incomeMode;
  const editing=mode==='new';
  clearCondition();
  incomeType.value=editing?newValues.incomeType||'':'';
  originMine.value=editing?newValues.originMine||'':'';
  if(editing)for(const control of conditions)control.checked=control.value===newValues.receivedState;
  configure();
  if(!editing&&!registeredId)renderSearch();
 }));
 search.addEventListener('input',()=>{
  if(registeredId){originMine.value='';incomeType.value='';clearCondition()}
  registeredId='';configure();renderSearch();
 });
 search.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){const first=results.querySelector('button[data-income-asset]:not(:disabled)');if(first){event.preventDefault();first.focus()}}if(event.key==='Enter'){event.preventDefault();const rows=matches(window.SKPlaza.assetQueryMatcher(search.value));if(rows.length===1)choose(rows[0].original)}});
 for(const control of [incomeType,originMine])control.addEventListener('change',()=>{rememberNew();configure()});
 panel.addEventListener('focusin',event=>{if(event.target===input('fabricante'))recentManufacturerControl(event.target,itemName(currentItem()))});
 form.addEventListener('income-asset-change',refresh);
 form.addEventListener('reset',()=>setTimeout(()=>{lastItemId='__reset__';refresh()},0));
 window.addEventListener('skplaza-synced',()=>{rememberNew();refresh()});
 window.addEventListener('skweb-options-applied',()=>{rememberNew();refresh()});
 const captureCurrent=()=>{
  const item=currentItem();if(!isFixed(item))return{};
  const asset=mode==='registered'?selectedAsset():null;
  if(mode==='registered'&&!asset){alert('Selecciona el activo en la tabla.');return null}
  const special=isRepairClass(itemName(item))&&!returningFromIncident(asset);
  const owner=asset?window.SKAssetRules.custody(asset).owner:'';
  const context=incomeContext(incomeType.value,owner||originMine.value,special);
  if(!context)return null;
  if(!context.paraReparacion){
   const receivedState=conditions.find(control=>control.checked)?.value;
   if(!['Operativo/a','Averiado/a'].includes(receivedState)){alert('Selecciona el ESTADO EN QUE LLEGA.');conditions[0].focus();return null}
   context.receivedState=receivedState;
  }
  if(asset){
   const reason=blockedReason(asset);if(reason){alert(reason);return null}
   return {assetId:asset.id,assetLabel:assetLabel(asset),...context};
  }
  rememberNew();
  const candidate=readAssetFields(visibleFields(item,true,markingContext()),input,item);
  if(!features.hidden)Object.assign(candidate,window.SKAssetAccessories.read(features));
  if(!prepareNewAsset(candidate,originMine.value,clean(input('areaInicial').value),context)||!validAssetForm(item,candidate,input))return null;
  const found=duplicate(window.SKPlaza?.getData?.().assets||[],candidate);if(found){alert(`Este activo ya está registrado: ${assetLabel(found)}. Toca «Buscar activo» para seleccionarlo.`);return null}
  return{assetCandidate:candidate,assetLabel:assetLabel(candidate),...context};
 };
 const checkDraft=(draft,data,known)=>{
  const asset=draft.assetCandidate;
  if(automaticClassNumber(asset.clase)){asset.numeroYT=window.SKAssetRules.classNumber(known,asset);asset.numeroClase=asset.numeroYT;}
  const item=(data?.inventoryCriteria||[]).find(row=>row.id===draft.itemId);
  const issue=newAssetIssue(item,asset);
  if(issue)throw new Error(issue.message);
 };
 const commit=(draft,timestamp,person,snapshot,recordedAt=new Date().toISOString(),shift)=>{
  const data=snapshot||window.SKPlaza?.getData?.(),user=window.SKPlaza?.getUser?.();if(!data)return null;
  let asset;if(draft.assetCandidate){checkDraft(draft,data,data.assets||[]);if(duplicate(data.assets||[],draft.assetCandidate))throw new Error('El activo ya fue registrado. Selecciónalo en «Buscar activo».');asset={id:uuid(),...draft.assetCandidate,...initialArrivalDetails(timestamp,person,shift),criteriaId:draft.itemId,fechaIngreso:initialArrivalDate(recordedAt),initialRegistration:window.SKAssetHistory.registroInicial(recordedAt,user,'plaza'),createdAt:timestamp,recordedAt,updatedAt:recordedAt,syncState:'pending',registeredFrom:'plaza-income',registeredBy:user?.documento||''};Object.assign(asset,window.SKAssetMarking.prepare(asset));(data.assets||(data.assets=[])).push(asset)}else asset=(data.assets||[]).find(row=>row.id===draft.assetId);
  if(recovering(asset)){
   const received=window.SKAssetHistory.recover(asset,{createdAt:timestamp,receivedState:draft.receivedState,
    broughtByName:person?.nombre,broughtByDocument:person?.documento,...shift});
   delete asset.currentNoveltyId;
   Object.assign(asset,received,{updatedAt:recordedAt,syncState:'pending'});
   draft.recoveredLoss=true;
   delete draft.incomeType;delete draft.originMine;
  }
  if(asset){
   receiveAtPlaza(asset,draft);
   asset.updatedAt=recordedAt;asset.syncState='pending';
  }
  return asset||null;
 };
 const validateBatch=batch=>{
  const data=window.SKPlaza?.getData?.(),known=data?.assets||[],candidates=[],ids=new Set();
  for(const draft of batch)if(draft.assetId||draft.assetCandidate){
   if(typeof draft.paraReparacion!=='boolean')throw new Error('Indica si cada activo ingresa para reparación.');
   const allowed=draft.paraReparacion?['En reparación']:['Operativo/a','Averiado/a'];
   if(!allowed.includes(draft.receivedState))throw new Error('Selecciona el ESTADO EN QUE LLEGA para cada activo.');
  }
  for(const draft of batch){if(draft.assetCandidate){checkDraft(draft,data,known.concat(candidates));draft.assetLabel=assetLabel(draft.assetCandidate);const found=duplicate(known.concat(candidates),draft.assetCandidate);if(found)throw new Error('El lote contiene un activo ya registrado o repetido. Revisa marca, serial y número de clase.');candidates.push(draft.assetCandidate)}else if(draft.assetId){if(ids.has(draft.assetId))throw new Error('Este activo ya está agregado al ingreso.');ids.add(draft.assetId);const asset=known.find(row=>row.id===draft.assetId&&!row.deleted);if(!asset)throw new Error('El activo seleccionado ya no está disponible.');const reason=blockedReason(asset);if(reason)throw new Error(reason);
  }}
 };
 window.SKPlazaIncomeAsset={captureCurrent,commit,validateBatch};refresh();
}
window.addEventListener('DOMContentLoaded',()=>{mount();mountIncome()},{once:true});
})();

