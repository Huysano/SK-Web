(()=>{
const norm=v=>(v||'').toString().trim().toLowerCase(),txt=v=>(v??'').toString().trim();
const isYtOrColumn=form=>/^(yt(?:\b|\d)|columnas?\b)/i.test(txt(form.elements.clase?.value));
const usesNewMarkForm=form=>!!txt(form.elements.nuevaMarca?.value)&&norm(form.elements.nuevaMarca?.value)!=='no aplica'&&!isYtOrColumn(form);
const isPreviousMark=(value,current)=>!!txt(value)&&norm(value)!=='no aplica'&&norm(value)!==norm(current);
const CLASS_NUMBER_HELP='El número de clase indica el orden de llegada de los activos fijos dentro de su categoría y mina propietaria. Por ejemplo, la categoría Motosierra lleva una numeración independiente de Pulidora, Rotomartillo y las demás categorías. Las YT 28 y 29 comparten un consecutivo por mina. Al editar puedes usar un valor provisional como 5A sin cambiar la marca física.';
const classKey=value=>norm(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
const autoClassNumber=value=>/^taladros? inalambricos?$/.test(classKey(value));
const nextDrillNumber=(rows,clase)=>String(rows.filter(row=>classKey(row.clase)===classKey(clase)).reduce((max,row)=>{const value=txt(row.numeroClase||row.numeroYT||row.orden);return /^\d+$/.test(value)?Math.max(max,Number(value)):max},0)+1);
async function recentBrands(form){
 const control=form.elements.fabricante,clase=form.elements.clase.value;if(control?.tagName!=='INPUT'||!clase)return;
 const rows=await all('assets');if(control!==form.elements.fabricante||clase!==form.elements.clase.value)return;
 let list=document.querySelector('#assetRecentBrandOptions');if(!list){list=document.createElement('datalist');list.id='assetRecentBrandOptions';form.append(list)}
 const seen=new Set(),brands=rows.filter(row=>classKey(row.clase)===classKey(clase)&&txt(row.fabricante)).sort((a,b)=>txt(b.createdAt||b.fechaIngreso).localeCompare(txt(a.createdAt||a.fechaIngreso))).map(row=>txt(row.fabricante)).filter(value=>{const key=classKey(value);if(seen.has(key))return false;seen.add(key);return true}).slice(0,12);
 control.setAttribute('list',list.id);list.replaceChildren(...window.SKAssetRules.withUnrecordedOption(brands).map(value=>new Option(value,value)));
}
let criteriaByClass=new Map(),assetSaving=false,classRefreshVersion=0;
const criterionName=item=>txt(item?.name||item?.nombre||item?.element||item?.elemento||item?.CI_ELEMENTO||item?.ciElemento||item?.itemName);
const criterionAliases=item=>[item?.secondaryName||item?.nombreSecundario||item?.CI_NOMBRE_SECUNDARIO||item?.CI_ALIAS_SECUNDARIO||item?.aliasSecundario,item?.tertiaryName||item?.nombreTerciario||item?.CI_NOMBRE_TERCIARIO||item?.CI_ALIAS_TERCIARIO||item?.aliasTerciario].map(txt).filter(Boolean);
const criterionBoolean=value=>value===true||['true','si','sí','1','yes'].includes(norm(value));
function normalizedCriterion(item){return{...item,name:criterionName(item),allowAccessories:criterionBoolean(item.allowAccessories),isFixedAsset:criterionBoolean(item.isFixedAsset??item.esActivoFijo??item.fixedAsset??item.CI_ES_A_FIJO),usesSerial:criterionBoolean(item.usesSerial??item.CI_USA_SERIAL),usesLength:criterionBoolean(item.usesLength??item.CI_USA_LARGO),usesModel:criterionBoolean(item.usesModel??item.CI_USA_MODELO),usesManufacturer:/^motosierras?$/i.test(criterionName(item))||criterionBoolean(item.usesManufacturer??item.CI_USA_FABRICANTE),requiresInternalMark:criterionBoolean(item.requiresInternalMark??item.CI_REQUIERE_MARCA_INTERNA)}}
function installClassNumberHelp(){const input=document.querySelector('#assetForm [name="numeroYT"]'),label=input?.closest('label');if(!input||!label||label.querySelector('.assetFieldInfo'))return;label.classList.add('assetClassNumberField');const button=document.createElement('button');button.type='button';button.className='assetFieldInfo';button.setAttribute('aria-label','¿Qué es el número de clase?');button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();alert(CLASS_NUMBER_HELP)});label.insertBefore(button,input);}
function updateArrivalDate(form,editing){
 const output=form.querySelector('#assetArrivalDate');
 if(!output)return;
 const value=editing&&displayedAsset?.id===form.elements.id.value?txt(displayedAsset.fechaIngreso):'';
 output.textContent=editing?(window.SKDateCalendar?.displayDate(value)||value||'No registra'):'Automática al guardar';
}
let displayedAsset=null,displayedAssetRevision='';
function canManageTestAssets(){
 return window.SKAdminAuth?.isOwner?.()===true&&window.skSyncApi?.testAssetLifecycleAvailable?.()===true;
}
function setAssetMode(editing){
 const form=document.querySelector('#assetForm'),readOnly=editing&&(!window.SKAdminAuth?.canManageAssets?.()||Boolean(window.SKAdminAuth.retiredReadOnly?.(displayedAsset)));
 if(form)for(const control of form.elements){
  if(control.id==='assetSerialInfo'||control.type==='reset')continue;
  if(readOnly){if(!Object.prototype.hasOwnProperty.call(control.dataset,'assetPermissionDisabled'))control.dataset.assetPermissionDisabled=String(control.disabled);control.disabled=true;}
  else if(Object.prototype.hasOwnProperty.call(control.dataset,'assetPermissionDisabled')){control.disabled=control.dataset.assetPermissionDisabled==='true';delete control.dataset.assetPermissionDisabled;}
 }
 if(form){
  const saved=editing&&displayedAsset?window.SKAssetRules?.custody?.(displayedAsset)||{}:{};
  if(form.elements.areaInicial)form.elements.areaInicial.disabled=readOnly||!!saved.initial;
  if(form.elements.mina)form.elements.mina.disabled=readOnly||!!saved.owner;
 }
 const testAsset=editing&&displayedAsset?.id===form?.elements.id.value&&displayedAsset?.isTestAsset===true;
 const choice=document.querySelector('#assetTestChoice'),checkbox=document.querySelector('#assetIsTest');
 if(choice&&checkbox){
  choice.hidden=editing||!canManageTestAssets();
  choice.classList.toggle('criterion-disabled-field',choice.hidden);
  checkbox.disabled=choice.hidden;
 }
 const indicator=document.querySelector('#assetTestIndicator');if(indicator)indicator.hidden=!testAsset;
 const remove=document.querySelector('#assetDeleteBtn');
 if(remove){
  remove.hidden=!editing||readOnly||(testAsset&&!canManageTestAssets());
  remove.textContent=testAsset?'Eliminar prueba y liberar marca':'Eliminar activo';
  remove.disabled=assetSaving||!!form?.dataset.assetLoading||(testAsset&&(!navigator.onLine||displayedAsset.syncState==='pending'));
 }
 const saveButton=document.querySelector('#assetSaveBtn');
 if(saveButton){
  saveButton.textContent=readOnly?'SOLO CONSULTA':editing?'Guardar cambios':'Registrar activo';
  saveButton.disabled=readOnly||assetSaving||!!form?.dataset.assetLoading;
 }
 const actions=remove?.parentElement;
 if(actions&&saveButton){
  const first=remove.hidden?saveButton:remove;
  const last=remove.hidden?remove:saveButton;
  if(actions.firstElementChild!==first){
   actions.prepend(first);
   actions.append(last);
  }
 }
 if(form?.elements.estadoVisor&&!form.elements.estadoVisor.disabled)form.elements.estadoVisor.disabled=editing;
 if(form){const criterion=criteriaByClass.get(norm(form.elements.clase?.value));updateArrivalDate(form,editing);updateSerialFields(form,criterion,readOnly);updatePreviousMarkFields(form,readOnly);window.SKAssetAccessories?.configure(form,criterion,readOnly);}
 window.SKAssetMarking?.refreshRequestButton?.().catch(console.error);
}
function updatePreviousMarkFields(form,readOnly=false){
 const check=form.elements.hasPreviousMark,input=form.elements.marcaPrevia;if(!check||!input)return;
 const single=usesNewMarkForm(form),equipment=isYtOrColumn(form);
 const showCheck=!equipment&&!single;
 const showInput=!equipment&&(single?isPreviousMark(input.value,form.elements.nuevaMarca.value):check.checked);
 check.closest('label').classList.toggle('criterion-disabled-field',!showCheck);check.disabled=readOnly||!showCheck;
 input.closest('label').classList.toggle('criterion-disabled-field',!showInput);
 input.disabled=readOnly||!showInput;input.readOnly=single;input.required=showCheck&&check.checked;
}
function updateSerialFields(form,criterion,readOnly){
 const serial=form.elements.serial;if(!serial)return;
 const column=window.SKAssetRules.isColumn(form.elements.clase?.value);
 serial.closest('label').classList.toggle('criterion-disabled-field',column);serial.disabled=readOnly||column;serial.required=window.SKAssetRules.requiresSerial({clase:form.elements.clase?.value},criterion);
 const hint=form.querySelector('#assetIdentityHint');
 if(hint){const hideMarkHelp=isYtOrColumn(form)||usesNewMarkForm(form);hint.textContent=serial.required?'El serial es obligatorio. Si desconoces el serial, selecciona «No registra».'+(hideMarkHelp?'':' La marca anterior se registra aparte y no reemplaza el serial.'):'Esta clase no requiere serial.'+(hideMarkHelp?'':' Activa «¿Tiene marca anterior?» únicamente si necesitas registrarla.');if(column)hint.hidden=true;}
}
function isRepair(f){const t=[f.elements.descripcionNovedad?.value,f.elements.estado?.value,f.elements.observaciones?.value].join(' ').toLowerCase();return /reparaci[oó]n|reparar/.test(t)}
function suggestedMark(f){return norm(f.elements.clase?.value)==='yt'&&norm(f.elements.mina?.value)==='providencia'&&isRepair(f)?'P-AAA':''}
function applySuggestedMark(){const f=document.querySelector('#assetForm');if(!f?.elements.nuevaMarca)return;const i=f.elements.nuevaMarca,p=suggestedMark(f);if(p){if(!i.value||i.dataset.autoSuggested==='1'){i.value=p;i.dataset.autoSuggested='1';i.title='Marcación sugerida pendiente de aprobación'}}else if(i.dataset.autoSuggested==='1'){i.value='';delete i.dataset.autoSuggested;i.title=''}}
function classOptions(){return[...document.querySelectorAll('#assetClassOptions option')].map(o=>txt(o.value)).filter(Boolean)}
function validClass(value){return classOptions().includes(value)}
async function activeClassCriteria(){
 return (await all('inventoryCriteria')).map(normalizedCriterion)
  .filter(item=>!item.deleted&&item.active!==false&&item.isFixedAsset&&item.name)
  .sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true,sensitivity:'base'}));
}
async function refreshClassOptions(){if(typeof db==='undefined'||!db||typeof all!=='function')return;const version=++classRefreshVersion,rows=await activeClassCriteria();if(version!==classRefreshVersion)return;criteriaByClass=new Map(rows.map(item=>[norm(item.name),item]));const list=document.querySelector('#assetClassOptions');if(list)list.replaceChildren(...rows.map(item=>{const option=document.createElement('option');option.value=item.name;return option}));if(criteriaByClass.has(norm(document.querySelector('#assetClass')?.value)))updateAssetFields();document.querySelector('#assetClass')?._refreshClassSearch?.()}
function initClassPicker(){
 const input=document.querySelector('#assetClass');if(!input||document.querySelector('#assetClassSuggestions'))return;
 input.removeAttribute('list');input.setAttribute('aria-controls','assetClassSuggestions');
 const box=document.createElement('div');box.id='assetClassSuggestions';box.className='liveSuggestions assetClassSuggestions';box.setAttribute('role','listbox');input.insertAdjacentElement('afterend',box);
 let opened=false;
 const close=()=>{opened=false;box.classList.remove('open');input.closest('label')?.classList.remove('class-picker-open');input.setAttribute('aria-expanded','false')};
 const choose=value=>{input.value=value;input.dataset.selected=value;input.setCustomValidity('');close();input.dispatchEvent(new Event('change',{bubbles:true}))};
 const render=()=>{
  const query=window.SKAssetSearch.query(input.value);
  const rows=[...criteriaByClass.values()].filter(item=>query.matches([item.name,...criterionAliases(item)].join(' ')));
  box.replaceChildren();
  for(const item of rows){
   const button=document.createElement('button'),title=document.createElement('strong');
   button.type='button';button.setAttribute('role','option');button.dataset.classValue=item.name;
   title.innerHTML=window.SKSpareGroups.itemBadges(item)+query.html(item.name);button.append(title);
   if(input.value.trim()){
    button.insertAdjacentHTML('beforeend',window.SKSpareGroups.aliasLine(item,input.value));
   }else{
    for(const alias of criterionAliases(item)){
     const small=document.createElement('small');small.textContent=alias;
     small.style.cssText='display:block;color:#7b8794;font-weight:400';button.append(small);
    }
   }
   box.append(button);
  }
  if(!rows.length){const empty=document.createElement('div');empty.className='noSuggestion';empty.textContent='No hay clases de activos fijos que coincidan.';box.append(empty)}
  box.classList.add('open');input.closest('label')?.classList.add('class-picker-open');input.setAttribute('aria-expanded','true');
 };
 const open=()=>{opened=true;render();refreshClassOptions().catch(console.error)};
 input._refreshClassSearch=()=>{if(opened)render()};
 input.form.addEventListener('reset',close);
 input.addEventListener('focus',open);input.addEventListener('click',open);
 input.addEventListener('input',()=>{delete input.dataset.selected;input.setCustomValidity('');opened=true;render()});
 input.addEventListener('keydown',event=>{if(event.key==='Escape')close();else if(event.key==='ArrowDown'){event.preventDefault();if(!opened)open();box.querySelector('button')?.focus()}else if(event.key==='Enter'&&opened){const exact=classOptions().find(v=>v===input.value);if(exact){event.preventDefault();choose(exact)}}});
 box.addEventListener('pointerdown',event=>{if(event.target.closest('[data-class-value]'))event.preventDefault()});
 box.addEventListener('click',event=>{const button=event.target.closest('[data-class-value]');if(button)choose(button.dataset.classValue)});
 document.addEventListener('pointerdown',event=>{if(event.target!==input&&!box.contains(event.target))close()});
 input.addEventListener('blur',()=>setTimeout(()=>{if(box.contains(document.activeElement))return;input.setCustomValidity(input.value&&!validClass(input.value)?'Selecciona una clase del catálogo o escríbela exactamente como aparece.':'');close()},150));
}
function updateModelControl(form,type){
 const current=form.elements.modelo;if(!current)return;
 const restricted=type==='yt'||window.SKAssetRules.isColumn(type),value=current.value;
 if(restricted&&current.type==='hidden'){syncModelChoices(form);return;}
 if(!restricted&&current.tagName==='INPUT'&&current.type==='text')return;
 const field=current.closest('label,fieldset'),replacement=document.createElement('input');
 if(!field)return;
 replacement.name='modelo';replacement.value=value;
 if(restricted){
  replacement.type='hidden';
  const group=document.createElement('fieldset');group.className='assetModelField';
  const legend=document.createElement('legend');legend.textContent='MODELO';group.append(legend,replacement);
  const choices=document.createElement('div');choices.className='assetModelChoices';
  for(const model of ['28','29']){
   const label=document.createElement('label'),radio=document.createElement('input'),text=document.createElement('span');
   radio.type='radio';radio.name='_assetModelo';radio.value=model;radio.required=true;
   radio.setAttribute('aria-label','Modelo '+model);
   text.textContent=model;label.append(radio,text);choices.append(label);
   radio.addEventListener('change',()=>{if(radio.checked)replacement.value=radio.value;});
  }
  group.append(choices);field.replaceWith(group);syncModelChoices(form);
 }else{
  replacement.type='text';replacement.placeholder='Ingresa el modelo…';
  const label=document.createElement('label'),caption=document.createElement('span');caption.textContent='MODELO';label.append(caption,replacement);field.replaceWith(label);
 }
}
function syncModelChoices(form){
 for(const radio of form.querySelectorAll('.assetModelChoices input'))radio.checked=radio.value===form.elements.modelo.value;
}
function updateManufacturerControl(form,type){
 const current=form.elements.fabricante;if(!current)return;
 const kind=/^motosierras?$/.test(type)?'motosierra':type,restricted=['yt','autorrescatador','motosierra'].includes(kind),tag=restricted?'SELECT':'INPUT';
 if(current.tagName===tag&&(!restricted||!current.dataset.brandClass||current.dataset.brandClass===kind))return;
 const replacement=document.createElement(restricted?'select':'input'),value=current.value;
 for(const attribute of current.attributes)replacement.setAttribute(attribute.name,attribute.value);
 if(restricted){
  replacement.removeAttribute('list');
  const blank=document.createElement('option');blank.value='';blank.textContent='Seleccionar marca…';replacement.append(blank);
  const defaults={yt:['Gisi','Irreconocible'],autorrescatador:['Steel pro'],motosierra:['Makita','Stihl']};
  replacement.dataset.brandClass=kind;
  for(const brand of window.SKAssetRules.withUnrecordedOption(window.SKFormOptions?.values('asset.manufacturer.'+kind,defaults[kind])||defaults[kind])){const option=document.createElement('option');option.value=brand;option.textContent=brand;option.dataset.classOnly=kind;replacement.append(option)}
 }else{replacement.type='text';replacement.removeAttribute('pattern');replacement.removeAttribute('maxlength');replacement.setAttribute('list','assetSerialOptions');replacement.placeholder='Marca comercial o No registra';}
 current.replaceWith(replacement);replacement.value=value;
}
function restoreAssetValue(control,value){
 if(!control)return;
 const text=String(value??'');
 if(control.tagName==='SELECT'&&text&&![...control.options].some(option=>option.value===text)){const option=document.createElement('option');option.value=text;option.textContent=control.name==='ubicacion'?(window.SKFormOptions?.optionLabel?.('asset.location',text)??text):text;control.append(option);if(control._classCatalog)control._classCatalog.push({value:text,text,classOnly:'',classExclude:''})}
 control.value=text;
}
function arrivalDetails(asset,income,person){
 if(!income||asset.descripcionNovedad||asset.fechaNovedad)return {};
 const timestamp=income.createdAt||asset.createdAt;if(!timestamp||!Number.isFinite(Date.parse(timestamp)))return {};
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]));
 return {mina:asset.mina||asset.minaOrigen||income.originMine||'Sandra K',fechaNovedad:`${parts.year}-${parts.month}-${parts.day}`,horaNovedad:`${parts.hour}:${parts.minute}`,descripcionNovedad:'Llegada a mina',documentoResponsable:income.broughtByDocument||person?.documento||'',nombreResponsable:income.broughtByName||person?.nombre||'',documentoBodeguero:income.shiftKeeperDocument||income.documentoBodeguero||'',nombreBodeguero:income.shiftKeeperName||income.bodegueroNombre||income.nombreBodeguero||''};
}
function updateClassOnlyOptions(type){if(type==='motosierras')type='motosierra';const form=document.querySelector('#assetForm');if(!form)return;['modelo','fabricante','estado'].forEach(name=>{const select=form.elements[name];if(!select||select.tagName!=='SELECT')return;if(!select._classCatalog)select._classCatalog=[...select.options].map(o=>({value:o.value,text:o.textContent,classOnly:o.dataset.classOnly||'',classExclude:o.dataset.classExclude||''}));const current=select.value,allowed=select._classCatalog.filter(o=>!o.value||(o.classOnly?norm(o.classOnly)===type:o.classExclude?norm(o.classExclude)!==type:true));select.replaceChildren(...allowed.map(item=>{const o=document.createElement('option');o.value=item.value;o.textContent=item.text;if(item.classOnly)o.dataset.classOnly=item.classOnly;if(item.classExclude)o.dataset.classExclude=item.classExclude;return o}));if(allowed.some(o=>o.value===current))select.value=current;else select.value=''})}
function requiresSerial(type,criterion){return type==='autorrescatador'||!!criterion?.usesSerial}
function criterionField(form,name,enabled,required=enabled){const input=form.elements[name],label=input?.closest('label,fieldset');if(!input||!label)return;label.classList.toggle('criterion-disabled-field',!enabled);input.disabled=!enabled;input.required=!!required;if(!enabled)input.value=''}
function updateMarkFieldVisibility(form,type,automatic){
 const creating=!form.elements.id.value,eligible=!!window.SKAssetMarking?.eligible(type),single=usesNewMarkForm(form);
 const newMark=form.elements.nuevaMarca,label=newMark?.closest('label');
 if(newMark&&label){const title=label.querySelector('[data-asset-mark-label]');if(title)title.textContent=single?'MARCA':'NUEVA MARCA';const visible=single||(!creating&&eligible);label.classList.toggle('criterion-disabled-field',!visible);newMark.disabled=!visible;newMark.required=false;newMark.readOnly=true;}
 let hint=form.querySelector('#assetAutomaticMarkHint');if(!hint){hint=document.createElement('p');hint.id='assetAutomaticMarkHint';hint.className='hint wideField';hint.style.gridColumn='1 / -1';hint.textContent='La marca del activo se asigna automáticamente al guardar y sincronizar. Aparecerá en una ventana para marcarlo físicamente.';label?.after(hint)}hint.hidden=!automatic;
 const mark=form.elements.marcaInterna,markLabel=mark?.closest('label'),markTitle=markLabel?.querySelector('[data-asset-previous-label]');
 if(markTitle)markTitle.textContent=single?'MARCA ANTERIOR':'MARCA';
 if(automatic||single){const visible=single&&isPreviousMark(mark?.value,newMark.value)&&!isPreviousMark(form.elements.marcaPrevia?.value,newMark.value);markLabel?.classList.toggle('criterion-disabled-field',!visible);if(mark){mark.disabled=!visible;mark.required=false;mark.readOnly=true;}}
}
function legacyMarkChoice(form,type){
 const choice=form.elements.assetLegacyUnmarked;
 if(!choice)return false;
 const editing=!!form.elements.id.value;
 const eligible=window.SKAssetMarking?.eligible(type);
 if(!eligible&&!editing)choice.checked=false;
 choice.disabled=editing||!eligible;
 choice.closest('label').classList.toggle('criterion-disabled-field',editing?!choice.checked:!eligible);
 return choice.checked&&(editing||eligible);
}
function updateAssetFields(){
 const f=document.querySelector('#assetForm');if(!f)return;
 f.elements.disponibleEntrega.value=window.SKAssetHistory.operationStatus({estado:f.elements.estado.value});
 fillAssignedArea();
 const type=norm(f.elements.clase?.value),criterion=criteriaByClass.get(type),isColumn=window.SKAssetRules.isColumn(type),isYT=window.SKAssetRules.isYtClass(type),isSelfRescuer=type==='autorrescatador';
 const number=f.elements.numeroYT,editing=!!f.elements.id.value;
 const automaticNumber=window.SKAssetRules.automaticNumberEligible(type)&&!(editing&&isYT);
 number.closest('label').classList.toggle('criterion-disabled-field',!editing&&automaticNumber);
 number.disabled=!editing&&automaticNumber;
 number.required=!automaticNumber;
 number.readOnly=automaticNumber;
 number.placeholder=automaticNumber?'Se asigna automáticamente al guardar':'';
 if(number.disabled)number.value='';
 f.classList.toggle('asset-is-column',isColumn);f.classList.toggle('asset-is-yt',isYT);f.classList.toggle('asset-is-yt-column',isYT||isColumn);f.classList.toggle('asset-is-autorrescatador',isSelfRescuer);const romanNumber=f.elements.marcaAnterior;if(romanNumber){romanNumber.closest('label').classList.toggle('criterion-disabled-field',!isYT&&!isColumn);romanNumber.disabled=!isYT&&!isColumn;romanNumber.required=false;}updateModelControl(f,type);updateManufacturerControl(f,type);updateClassOnlyOptions(type);criterionField(f,'serial',true,false);f.elements.serial.closest('label').classList.toggle('criterion-disabled-field',isColumn);criterionField(f,'largo',isColumn||!!criterion?.usesLength,!!criterion?.usesLength);criterionField(f,'modelo',true,isColumn||isYT||!!criterion?.usesModel);criterionField(f,'fabricante',(!isColumn&&!isYT)||!!criterion?.usesManufacturer,!!criterion?.usesManufacturer);const legacy=legacyMarkChoice(f,type),automatic=!legacy&&!f.elements.id.value&&window.SKAssetMarking?.eligible(type),protectedMark=automatic||f.dataset.autoMarkPolicy==='letters-v1';criterionField(f,'marcaInterna',usesNewMarkForm(f)||protectedMark||(!legacy&&!!criterion?.requiresInternalMark),!legacy&&!!criterion?.requiresInternalMark&&!protectedMark&&!usesNewMarkForm(f));f.elements.marcaInterna.readOnly=!!protectedMark;f.elements.marcaInterna.placeholder=automatic?'Se asigna automáticamente al sincronizar':'Marca o No registra';f.elements.nuevaMarca.readOnly=!!protectedMark;f.elements.nuevaMarca.placeholder=automatic?'Marca de tres letras al sincronizar':'';updateMarkFieldVisibility(f,type,automatic);if(f.elements.estadoVisor){f.elements.estadoVisor.required=isSelfRescuer;if(!isSelfRescuer)f.elements.estadoVisor.value=''}if(f.elements.estado)f.elements.estado.required=isSelfRescuer;applySuggestedMark();setAssetMode(!!f.elements.id.value)}
const numberOf=a=>txt(window.SKAssetFields?.numero(a)||a.numeroClase||a.numeroYT||a.orden);function cleanLabel(a){
 if(window.SKAssetRules?.isColumn(a))return window.SKAssetRules.columnLabel(a);
 const type=norm(a.clase),yt=/^yt(?:\b|\d)/i.test(type),column=/^columnas?\b/i.test(type),present=value=>txt(value)&&norm(value)!=='no aplica';
 const parts=[txt(a.clase)];
 if(yt||column){
  if(yt&&['28','29'].includes(txt(a.modelo)))parts.push('Modelo '+txt(a.modelo));
  if(column&&present(a.largo))parts.push(txt(a.largo)+' ft');
  const current=txt(window.SKAssetFields?.marca(a)||a.marcaActual||a.marcaInterna),number=txt(a.numeroMarcaActual||a.marcaAnterior);
  if(present(current))parts.push('MARCA: '+current);
  if(present(number))parts.push('N.º de marca actual: '+number);
 }else{
  if(present(a.fabricante))parts.push(txt(a.fabricante));
  const serial=window.SKAssetRules.searchSerial(a.serial);if(serial)parts.push('Serial: '+serial);
  const marks=[];if(present(a.nuevaMarca))marks.push(txt(a.nuevaMarca));
  const previous=txt(a.marcaPrevia||(!a.markingPolicy?a.marcaActual||a.marcaInterna:'')||a.marcaAnterior);
  if(!marks.length&&present(previous))marks.push(previous);if(marks.length)parts.push('Marca: '+marks.join(' / '));
 }
 parts.push(window.SKAssetRules.classNumberLabel?.(a));
 return parts.filter(Boolean).join(' · ');
}
window.SKAssetListLabel=cleanLabel;
function installAssetList(){window.assetLabel=window.SKAssetOwnership.label;window.renderAssetList=window.SKAssetOwnership.render}
function fillAssignedArea(value){
 const control=document.querySelector('#assetForm')?.elements.areaInicial;if(!control)return;
 const current=window.SKAssetRules.custodyAreaName(value??control.value),areas=window.SKAssetRules.custodyAreas();
 control.replaceChildren(new Option('Seleccionar área…',''),...areas.map(area=>new Option(area,area)));
 if(current&&!areas.includes(current))control.add(new Option(current,current));
 control.value=current;
}
function resetAssetEditor(event){
 const form=event.currentTarget;
 displayedAsset=null;displayedAssetRevision='';
 window.SKAssetOwnership?.showPicker?.();
 // Una lectura iniciada antes de cancelar no debe repoblar la ficha.
 form.dataset.assetLoadToken=String(Number(form.dataset.assetLoadToken||0)+1);
 delete form.dataset.assetLoading;
 delete form.dataset.historyEditRevision;
 delete form.dataset.autoMarkPolicy;
 if(form.elements.areaInicial)form.elements.areaInicial.disabled=false;
 if(form.elements.mina)form.elements.mina.disabled=false;
 form.elements.id.value='';
 form.elements.modelo.value='';
 form.elements.clase.setCustomValidity('');
 delete form.elements.clase.dataset.selected;
 showLatestSummary(null);
 // El navegador restablece los controles después de despachar el evento reset.
 setTimeout(()=>{if(!form.elements.id.value){updateArrivalDate(form,false);updateAssetFields();}},0);
}
function bindEditorNavigation(form){
 const canLeave=message=>!assetSaving&&(!form.dataset.historyEditRevision||confirm(message));
 document.querySelector('#changeAdminAsset')?.addEventListener('click',()=>{
  if(!canLeave('¿Descartar los cambios sin guardar y volver al buscador?'))return;
  form.reset();
  document.querySelector('#assetSearch')?.focus();
 });
 document.querySelector('#newAssetBtn')?.addEventListener('click',()=>{
  if(canLeave('¿Descartar los cambios sin guardar para agregar otro activo?'))openNewAsset();
 });
}
function openNewAsset(prefillYT=false,className=''){const f=document.querySelector('#assetForm');if(!f||!window.SKAdminAuth?.canView?.('assets'))return;f.reset();window.SKAssetOwnership?.showEditor?.(null);setAssetMode(false);refreshClassOptions().catch(console.error);if(navigator.onLine&&window.skSyncApi?.configured?.())window.skSyncApi.sync({silent:true,forceFull:true});f.elements.ubicacion.value='Bodega de Superficie';f.elements.estado.value='Operativo/a';if(className)f.elements.clase.value=className;else if(prefillYT)f.elements.clase.value='YT';updateAssetFields();document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='assets'));document.querySelectorAll('#nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view==='assets'));setAssetMode(false);setTimeout(()=>f.scrollIntoView({behavior:'smooth',block:'start'}),0)}
function showLatestSummary(asset,latest){
 const panel=document.querySelector('#assetLatestSummary');if(!panel)return;
 panel.hidden=!asset;
 if(!asset)return;
 const initial=latest?.registration?latest:null;
 const fields=[['Fecha',[(initial?initial.date:asset.fechaNovedad)?.split('-').reverse().join('/'),initial?initial.time:asset.horaNovedad].filter(Boolean).join(' · ')],
  ['Novedad',initial?.title||asset.descripcionNovedad],['Registrado por',initial?(initial.by||'Sin autor registrado'):''],['Responsable',asset.nombreResponsable],['Bodeguero/a',asset.nombreBodeguero],
  ['Estado',asset.estado],['Ubicación',window.SKAssetRules.custody(asset).location],['Disponible para operación',window.SKAssetHistory.operationStatus(asset)]];
 const details=panel.querySelector('dl');details.replaceChildren();
 for(const [label,value] of fields){
  if(!value)continue;
  const group=document.createElement('div'),term=document.createElement('dt'),description=document.createElement('dd');
  term.textContent=label;description.textContent=value;group.append(term,description);details.append(group);
 }
}
async function hydrateEdit(){
 const f=document.querySelector('#assetForm'),id=f?.elements.id.value;if(!id)return;
 const revision=f.dataset.historyEditRevision||'',loadToken=f.dataset.assetLoadToken;
 const [assets,data,actas]=await Promise.all([all('assets'),window.SKAssetHistoryUI.read(),all('actas')]);
 if(f.elements.id.value!==id||loadToken!==f.dataset.assetLoadToken||revision!==(f.dataset.historyEditRevision||''))return;
 const stored=assets.find(x=>x.id===id&&!x.deleted);if(!stored)return;
 const projection=(window.SKAssetHistoryUI.project||window.SKAssetHistory.project)(stored,data),a=projection.asset;
 displayedAsset=a;displayedAssetRevision=stored.updatedAt||'';
 f.dataset.autoMarkPolicy=a.markingPolicy||'';
 const choice=f.elements.assetLegacyUnmarked;if(choice)choice.checked=a.legacyUnmarked===true;
 if(f.elements.nuevaMarca)f.elements.nuevaMarca.value=a.nuevaMarca||'';
 const c=window.SKAssetFields?.canonical(a);if(c){f.elements.numeroYT.value=c.numeroClase||'';f.elements.marcaInterna.value=c.marcaActual||'';f.elements.marcaAnterior.value=c.numeroMarcaActual||''}
 for(const name of ['serial','marcaPrevia','modelo','fabricante','mina','fechaNovedad','horaNovedad','descripcionNovedad'])if(f.elements[name])f.elements[name].value=a[name]??'';
 if(f.elements.marcaInterna&&a.marcaInternaNoRegistra&&!a.marcaActual&&!a.marcaInterna)f.elements.marcaInterna.value='No registra';
 if(f.elements.hasPreviousMark)f.elements.hasPreviousMark.checked=!!txt(a.marcaPrevia);
 // Las excepciones guardadas antes se presentan como texto al editar la ficha.
 if(f.elements.serial&&!txt(a.serial))f.elements.serial.value=({none:'No trae',unreadable:'No visible'})[a.serialStatus]||'';
 const custody=window.SKAssetRules.custody(stored);
 fillAssignedArea(custody.initial);restoreAssetValue(f.elements.mina,custody.owner||a.mina);
 window.SKAssetPeople.restore(a,projection.assigned,data.personal);
 window.SKAssetAccessories?.load(f,a);updateAssetFields();
 for(const name of ['modelo','fabricante','ubicacion','estado'])restoreAssetValue(f.elements[name],a[name]);
 syncModelChoices(f);
 f.elements.disponibleEntrega.value=window.SKAssetHistory.operationStatus(a);
 setAssetMode(true);showLatestSummary(a,window.SKAssetHistoryUI.latestNovelty(projection));
 window.SKAssetHistoryUI.show('asset',a,projection.events,actas);
 return a;
}
window.SKAssetAdminUI={hydrateEdit,activeClassCriteria,setAssetMode};

function duplicateAsset(rows,asset,editing){
 const rules=window.SKAssetRules,old=editing?rows.find(row=>row.id===asset.id):null;
 const serial=rules.duplicateSerial(rows,asset);
 if(serial)return {field:'SERIAL',value:asset.serial,found:serial};
 const local=rules.mineIdentifierConflict(rows,asset,old);
 if(local)return local;
 const found=rules.duplicateIdentity(rows,asset);
 return found?{field:'MARCA ANTERIOR',value:asset.marcaPrevia||asset.marcaActual||asset.marcaInterna,found}:null;
}
async function saveAsset(e){
 e.preventDefault();e.stopImmediatePropagation();if(assetSaving)return;
 if(window.SKAdminAuth?.retiredReadOnly?.(displayedAsset))return;
 if(e.currentTarget.dataset?.assetLoading)return alert('Espera a que termine de cargar la ficha antes de guardar. Si no carga, vuelve a abrir el activo.');
 if(!window.SKAdminAuth?.canView?.('assets'))return;
 if(!window.SKAdminAuth?.canManageAssets?.())return;
 assetSaving=true;let createdAsset=null,renumbered=null;const f=e.currentTarget,button=document.querySelector('#assetSaveBtn');if(button)button.disabled=true;
 try{
  const x=fd(f),rows=await all('assets'),editing=!!x.id,type=norm(x.clase),criterion=criteriaByClass.get(type),legacy=legacyMarkChoice(f,type),automatic=!editing&&!legacy&&window.SKAssetMarking?.eligible(x.clase);
  if(!editing&&f.querySelector?.('#assetIsTest')?.checked){
   if(!canManageTestAssets())return alert('Sincroniza con la cuenta del administrador maestro para registrar el activo de prueba.');
   x.isTestAsset=true;
  }
  if(!editing&&legacy)x.legacyUnmarked=true;
  if(!validClass(x.clase)||!criterion){
   f.elements.clase?.focus();
   return alert('Selecciona una CLASE activa o escríbela exactamente como aparece en Criterios de inventario.');
  }
  delete x._assetModelo;
  if((type==='yt'||window.SKAssetRules.isColumn(type))&&!['28','29'].includes(txt(x.modelo))){f.querySelector('.assetModelChoices input')?.focus();return alert('Selecciona el MODELO: 28 o 29.');}
  if(!editing){x.estado=f.elements.estado?.value||'';x.ubicacion='Bodega de Superficie';x.disponibleEntrega=window.SKAssetHistory.operationStatus(x);}
  x.serialStatus='';
  x.serial=txt(x.serial);
  const yt=window.SKAssetRules.isYtClass(x.clase);
  const prior=editing?rows.find(row=>row.id===x.id&&!row.deleted):null;
  if(prior){
   window.SKAdminAuth.requireAssetOperation?.(prior);
   const saved=window.SKAssetRules.custody(prior);
   if(saved.owner)x.mina=saved.owner;
   if(saved.initial)x.areaInicial=saved.initial;
  }
  if(!x.areaInicial)delete x.areaInicial;
  if(editing&&yt){
   x.numeroYT=txt(x.numeroYT);
   if(prior&&numberOf(prior)!==x.numeroYT)x.classNumberPolicy='manual-v1';
  }else if(window.SKAssetRules.automaticNumberEligible(x.clase)){
   x.numeroYT=window.SKAssetRules.classNumber(rows,x);x.classNumberPolicy='auto-v1';
  }
  if(!txt(x.numeroYT))return alert('Ingresa el NÚMERO DE CLASE del activo.');
  if(!window.SKAssetRules.hasIdentity(x,criterion)){f.elements.serial?.focus();return alert('Ingresa el SERIAL o selecciona «No registra». La marca anterior no reemplaza el serial.');}
  if(isYtOrColumn(f)){
   delete x.marcaPrevia;
  }else if(f.elements.hasPreviousMark&&!usesNewMarkForm(f)){
   x.marcaPrevia=f.elements.hasPreviousMark.checked?txt(f.elements.marcaPrevia.value):'';
   if(f.elements.hasPreviousMark.checked&&!x.marcaPrevia){f.elements.marcaPrevia.focus();return alert('Ingresa la MARCA ANTERIOR o desmarca «¿Tiene marca anterior?» si el equipo no tiene una.');}
  }
  delete x.hasPreviousMark;
  const manualMark=!legacy&&!automatic&&f.dataset.autoMarkPolicy!=='letters-v1'&&!usesNewMarkForm(f);
  for(const [field,label,required] of [
   ['largo','LARGO FT',criterion.usesLength],['modelo','MODELO',criterion.usesModel],
   ['fabricante','MARCA COMERCIAL',criterion.usesManufacturer],['marcaInterna','MARCA INTERNA',manualMark&&criterion.requiresInternalMark]
  ]){
   if(required&&!txt(x[field])){
    f.elements[field]?.focus();
    return alert('Ingresa '+label+'. Este campo es obligatorio para la clase '+x.clase+'.');
   }
  }
  window.SKAssetRules.normalizeAssetIdentification(x);
  Object.assign(x,window.SKAssetAccessories?.read(f)||{});
  x.numeroClase=txt(x.numeroYT);x.marcaActual=txt(x.marcaInterna);x.numeroMarcaActual=txt(x.marcaAnterior);
  // Corregir la clase con la marca oculta conserva los datos físicos originales.
  if(prior&&yt&&f.elements.marcaInterna.disabled){
   x.marcaActual=window.SKAssetFields.marca(prior);
   x.marcaInterna=prior.marcaInterna??x.marcaActual;
   if(prior.marcaInternaNoRegistra!==undefined)x.marcaInternaNoRegistra=prior.marcaInternaNoRegistra;
  }
  // Ocultar marcas históricas no debe borrarlas ni copiarlas desde la nueva marca.
  if(editing&&usesNewMarkForm(f)){
   const stored=rows.find(a=>a.id===x.id&&!a.deleted);
   for(const name of ['marcaInterna','marcaInternaNoRegistra','marcaActual','marcaAnterior','numeroMarcaActual','marcaPrevia']){delete x[name];if(stored&&Object.prototype.hasOwnProperty.call(stored,name))x[name]=stored[name];}
  }
  if(editing&&legacy){
   const stored=rows.find(row=>row.id===x.id);
   if(stored){x.marcaActual=stored.marcaActual||'';x.marcaInterna=stored.marcaInterna||'';}
  }
  const markDuplicate=window.SKAssetRules.duplicateNewMark(rows,x);
  if(markDuplicate)return alert(`MARCA NUEVA REPETIDA\n\nLa marca ${txt(x.nuevaMarca).toUpperCase()} ya pertenece a: ${cleanLabel(markDuplicate)}.\n\nNo se guardaron los cambios. Revisa la marca de esta ficha; para obtener una nueva utiliza «Solicitar marca nueva».`);
  const dup=duplicateAsset(rows,x,editing);
  if(dup)return alert(`ESTE ACTIVO YA ESTÁ REGISTRADO\n\nYa existe un activo con ${dup.field}: ${dup.value}.\n\nRegistro existente: ${cleanLabel(dup.found)}.\n\nRevisa nuevamente el buscador de activos.`);
  f.inert=true;
  delete x.initialRegistration;
  delete x.fechaIngreso; // Las ediciones conservan exactamente el valor anterior, incluso si falta.
  if(editing){
   const old=prior;if(!old)return alert('No se encontró el activo.');
   const savedAt=now();
   const updated={...old,...x,assetDetailsOnly:true,updatedAt:savedAt,syncState:'pending'};
   await put('assets',updated);
   if(numberOf(old)!==numberOf(updated))renumbered={old,updated};
   alert('Activo actualizado.');
  }else{
   delete x.id;const record=window.SKAssetMarking.prepare({...x,...mark(),ubicacion:x.ubicacion||'Bodega de Superficie'});
   record.fechaIngreso=window.SKAssetHistory.localTime(record.createdAt).date;
   record.initialRegistration=window.SKAssetHistory.registroInicial(record.createdAt,window.SKAdminAuth.user?.(),'admin');
   Object.assign(record,{minaActual:'Sandra K',areaActual:'Plaza Blending'});
   await put('assets',record);
   if(!(await all('assets')).find(a=>a.id===record.id))return alert('No fue posible confirmar el registro local del activo. Intenta nuevamente.');
   createdAsset=record;
   if(!window.SKAssetMarking.saved([record]))alert(['Activo registrado: '+x.clase,window.SKAssetRules.classNumberLabel?.(x)].filter(Boolean).join(' · '));
  }
  f.reset();await refresh();
  if(renumbered){
   window.SKAssetOwnership.revealNumberChange(renumbered);
   window.SKAssetQuery?.numberChanged?.(renumbered);
  }
  if(window.refreshConsumptionMachines)await window.refreshConsumptionMachines();window.skSyncApi?.schedule?.(300);if(createdAsset)window.SKAssetMarking.syncSaved(createdAsset).catch(console.error);
 }catch(error){console.error(error);alert('No se pudo completar el registro: '+(error.message||error));}
 finally{f.inert=false;assetSaving=false;if(button)button.disabled=false;}
}
function confirmAssetDeletion(asset){
 const dialog=document.querySelector('#assetDeleteDialog');
 const accept=dialog.querySelector('[value="delete"]');
 dialog.querySelector('#assetDeleteName').textContent=cleanLabel(asset);
 accept.disabled=true;
 dialog.returnValue='';
 dialog.showModal();
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{accept.disabled=false;},3000);
  dialog.addEventListener('close',()=>{
   clearTimeout(timer);
   resolve(dialog.returnValue==='delete'&&!accept.disabled);
  },{once:true});
 });
}
async function deleteAsset(){
 if(assetSaving||!window.SKAdminAuth?.canManageAssets?.())return;
 const form=document.querySelector('#assetForm'),id=form?.elements.id.value;if(!id)return;
 assetSaving=true;setAssetMode(true);let saved=false;
 try{
  const viewed=displayedAsset;
  if(viewed?.id===id&&viewed.isTestAsset===true){
   if(!canManageTestAssets()||!navigator.onLine||viewed.syncState==='pending')return;
   if(form.dataset.historyEditRevision)return alert('Guarda o descarta los cambios de la ficha antes de cerrar la prueba.');
   const expectedMark=txt(viewed.nuevaMarca),expectedUpdatedAt=displayedAssetRevision;
   const question='¿Eliminar el activo de prueba '+cleanLabel(viewed)+(expectedMark?' y liberar la marca '+expectedMark:'')+'?';
   if(!confirm(question)||!canManageTestAssets()||form.elements.id.value!==id)return;
   const result=await window.SKAdminAuth.request('adminCloseTestAssetV1',{assetId:id,expectedMark,expectedUpdatedAt});
   if(result?.ok!==true||result.assetId!==id||typeof result.markReleased!=='string'||(result.markReleased&&result.markReleased!==expectedMark))
    throw new Error('La base central no confirmó el cierre de la prueba. Sincroniza y comprueba la ficha.');
   if(form.elements.id.value===id)form.reset();
   const synced=await window.skSyncApi.sync({silent:true,forceFull:true});
   alert('Activo de prueba eliminado.'+(result.markReleased?' Marca '+result.markReleased+' liberada.':'')+(synced?'':' Pulsa la nube para actualizar la copia local.'));
   return;
  }
  const asset=(await all('assets')).find(row=>row.id===id&&!row.deleted);
  if(!asset||asset.isTestAsset===true)return;
  window.SKAdminAuth.requireAssetOperation?.(asset);
  if(!await confirmAssetDeletion(asset))return;
  if(!window.SKAdminAuth?.canManageAssets?.())return;
  const timestamp=new Date(Math.max(Date.now(),(Date.parse(asset.updatedAt||asset.createdAt)||0)+1)).toISOString(),user=window.SKAdminAuth.user?.();
  await put('assets',{...asset,deleted:true,deletedAt:timestamp,deletedBy:user?.username||'admin',deletedByName:user?.name||'',updatedAt:timestamp,syncState:'pending'});
  saved=true;showLatestSummary(null);form.reset();form.elements.id.value='';delete form.dataset.autoMarkPolicy;updateAssetFields();
  window.skSyncApi?.schedule?.(300);
  await refresh();await window.refreshConsumptionMachines?.();
  alert('Activo eliminado en este dispositivo. La eliminación está pendiente de sincronizar con los demás equipos.');
 }catch(error){console.error(error);alert(saved?'El activo quedó eliminado. Recarga para actualizar el listado.':'No se pudo eliminar el activo: '+(error.message||error));}
 finally{assetSaving=false;setAssetMode(!!form.elements.id.value);}
}
function openFromPlaza(){const p=new URLSearchParams(location.search);if(p.get('registerAssetFrom')!=='plaza-delivery')return;let ctx={};try{ctx=JSON.parse(sessionStorage.getItem('skAssetRegistrationContext')||'{}')}catch{}const cls=p.get('class')||ctx.className||'';setTimeout(()=>openNewAsset(false,cls),250)}
for(const event of ['skadmin-permissions','skweb-test-asset-capability','online','offline']){
 window.addEventListener(event,()=>setAssetMode(!!document.querySelector('#assetForm')?.elements.id.value));
}
window.addEventListener('load',()=>{document.querySelector('#assetClassOptions')?.replaceChildren();if(!document.querySelector('#criterionAssetFieldStyle')){const style=document.createElement('style');style.id='criterionAssetFieldStyle';style.textContent='.assetDetailedForm label.criterion-disabled-field{display:none!important}.assetDetailedForm .assetPreviousMarkCheck{display:flex;flex-direction:row;align-items:center;gap:8px}';document.head.append(style)}document.querySelector('#assetDeleteBtn')?.addEventListener('click',deleteAsset);installClassNumberHelp();document.querySelector('#assetSerialInfo')?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const hint=document.querySelector('#assetIdentityHint');if(hint){hint.hidden=!hint.hidden;event.currentTarget.setAttribute('aria-expanded',String(!hint.hidden))}});installAssetList();initClassPicker();const quick=document.querySelector('#quickYT'),form=document.querySelector('#assetForm');form?.elements.assetLegacyUnmarked?.addEventListener('change',updateAssetFields);updateAssetFields();setTimeout(refreshClassOptions,350);bindEditorNavigation(form);quick?.addEventListener('click',()=>setTimeout(()=>openNewAsset(true),0));['clase','hasPreviousMark','mina','estado','descripcionNovedad','observaciones'].forEach(n=>{form?.elements?.[n]?.addEventListener('input',updateAssetFields);form?.elements?.[n]?.addEventListener('change',updateAssetFields)});form?.elements?.nuevaMarca?.addEventListener('input',()=>{if(form.elements.nuevaMarca.dataset.autoSuggested==='1')delete form.elements.nuevaMarca.dataset.autoSuggested});form?.addEventListener('focusin',event=>{if(event.target===form.elements.fabricante)recentBrands(form).catch(console.error)});form?.addEventListener('submit',saveAsset,true);form?.addEventListener('reset',resetAssetEditor);window.addEventListener('skweb-db-ready',()=>{refreshClassOptions()});window.addEventListener('skweb-synced',()=>{refreshClassOptions();if(!form?.dataset.historyEditRevision)hydrateEdit().catch(console.error)});form?.addEventListener('input',()=>{form.dataset.historyEditRevision=String(Number(form.dataset.historyEditRevision||0)+1)});form?.addEventListener('change',event=>{if(event.target===form.elements.clase&&!event.isTrusted)return;form.dataset.historyEditRevision=String(Number(form.dataset.historyEditRevision||0)+1)});window.addEventListener('skweb-inventory-refresh',refreshClassOptions);window.addEventListener('skweb-options-applied',()=>fillAssignedArea());setTimeout(async()=>{installAssetList();if(typeof db!=='undefined'&&db&&typeof all==='function')renderAssetList(await all('assets'))},1200);openFromPlaza()});})();


