// Registro y consulta básica de actas administrativas.
(()=>{
'use strict';
const yearOf=value=>String(value||'').match(/^(\d{4})-\d{2}-\d{2}(?:T|$)/)?.[1]||String(value||'').match(/^\d{2}\/\d{2}\/(\d{4})$/)?.[1]||'';
let documentType='ACTA',originalMotive='',selectedDocument=null;
const typeOf=row=>row.tipo==='OFICIO'?'OFICIO':'ACTA';
const actaLabel=row=>row.sinNumero===true?'Acta sin número':'Acta N.º '+(row.consecutivo||'Sin número');
const unnumberedMode=form=>documentType==='ACTA'&&form.elements.modoRegistro.value==='sinNumero';
const isPreviousActa=form=>documentType==='ACTA'&&!form.elements.id.value&&['anterior','archivoDuplicado'].includes(form.elements.modoRegistro.value);
const actaDay=value=>displayDate(String(value||'').split('T')[0]);
const dateKey=row=>actaDay(row.fecha).split('/').reverse().join('-');
const compareActas=(a,b)=>yearOf(b.fecha).localeCompare(yearOf(a.fecha))||
  Number(b.consecutivo)-Number(a.consecutivo)||dateKey(b).localeCompare(dateKey(a))||
  String(a.id).localeCompare(String(b.id),'en');
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function documentUrl(value){try{const url=new URL(String(value||'').trim());return ['http:','https:'].includes(url.protocol)?url.href:''}catch{return ''}}
const today=()=>{const d=new Date(),offset=d.getTimezoneOffset();return new Date(d.getTime()-offset*60000).toISOString().slice(0,10)};
const displayDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?value.split('-').reverse().join('/'):String(value||'');
const currentYear=()=>new Intl.DateTimeFormat('en',{timeZone:'America/Bogota',year:'numeric'}).format(new Date());
const isArchiveDate=iso=>Boolean(iso)&&yearOf(iso)<currentYear();
function parseActaDate(value){
  const match=value.trim().match(/^(\d{2})(\/?)(\d{2})\2(\d{4})$/);
  let iso='';
  if(match){
    const [,day,,month,year]=match,candidate=`${year}-${month}-${day}`,date=new Date(candidate+'T00:00:00Z');
    if(Number(year)>0&&!Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===candidate)iso=candidate;
  }
  return iso;
}
function readDate(input){
  const iso=parseActaDate(input.value);
  input.setCustomValidity(iso?'':'Escribe una fecha válida en formato DD/MM/AAAA.');
  if(iso)input.value=displayDate(iso);
  return iso;
}
function injectStyles(){
  if(document.getElementById('actasAdminStyles'))return;
  const style=document.createElement('style');
  style.id='actasAdminStyles';
  style.textContent=`#actaForm #newActa{background:#f7c948!important;color:#102f45!important;border:1px solid #d9ac29!important;box-shadow:0 2px 5px #102f4520!important}@media(max-width:480px){#actaForm .adminFormActions{gap:6px!important}#actaForm .adminFormActions>button{padding:10px 5px!important;font-size:.75rem!important;letter-spacing:0!important;overflow-wrap:anywhere}}#actaForm #actaReplaceHint{grid-column:1/-1!important;width:100%!important;box-sizing:border-box;margin:0!important}#actaForm .adminFormActions{grid-column:1/-1!important;display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;align-items:stretch!important;gap:12px!important;width:100%!important;margin-top:12px!important}#actaForm .adminFormActions>button{grid-column:auto!important;grid-row:auto!important;width:100%!important;min-width:0!important;min-height:56px!important;height:100%!important;margin:0!important;padding:12px 16px!important;box-sizing:border-box!important;display:flex!important;align-items:center!important;justify-content:center!important;text-align:center!important;font-size:1rem!important;line-height:1.2!important;border-radius:10px!important}#actaForm #actaClearLink{grid-column:1/-1!important} #actas [hidden]{display:none!important}#actas .actaNumber{margin:4px 0 18px;padding:16px;border-radius:12px;background:#102f45;color:#fff;text-align:center;font-size:1.14rem;font-weight:500;letter-spacing:.025em}#actas .actaNumber strong{color:#f7c948;font-size:1.35em;font-weight:650}.actaForm label[hidden]{display:none!important}.documentTabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;max-width:760px;margin:0 auto 18px}#actas .documentTabs button{min-height:44px;border:2px solid #9fc4dc;background:#e5f2fa;color:#173d59;font-size:1.05rem;font-weight:500}#actas .documentTabs button[aria-pressed="true"]{background:#28668e;color:#fff;border-color:#a4d1ee;box-shadow:inset 0 -3px 0 #bfe0f5}#actas .documentTabs button:focus-visible{outline:3px solid #f7c948;outline-offset:3px}#actaForm .documentLinkLabel{grid-column:1/-1;min-width:0}.actaForm{max-width:760px;margin:auto}.actaList{display:grid;gap:4px;max-width:760px;margin:22px auto 0}.actaRow{display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%;padding:0 8px 0 0;text-align:left;background:#fff;border:1px solid #d6dfe6;border-radius:9px;color:#102f45}#actas .actaEdit{flex:1;min-width:0;min-height:44px;padding:5px 14px;text-align:left;background:transparent;color:inherit}.actaEdit span{display:grid;gap:2px}.actaEdit small{font-weight:500;color:#657484;overflow-wrap:anywhere}.actaLink,.actaNoLink{flex-shrink:0;font-size:.84rem;font-weight:500}.actaLink{display:inline-flex;align-items:center;min-height:44px;padding:4px 8px;color:#1769aa;text-decoration:underline;text-underline-offset:3px}.actaLink:focus-visible{outline:2px solid #1769aa;outline-offset:2px;border-radius:5px}.actaNoLink{max-width:110px;color:#657484}@media(max-width:600px){#actas .actaNumber{font-size:1rem;padding:13px}.actaRow{align-items:flex-start}}`;
  style.textContent+=`
    #actaForm .adminFormActions > #newActa {
      font-size:.85rem!important;
      padding-inline:4px!important;
    }
    @media(max-width:480px){
      #actaForm .adminFormActions > #newActa {font-size:.72rem!important}
    }
    #actas .sectionHead h2 {font-weight:650}
    #actas label, #actas .adminFormActions > button,
    #actas #actaClearLink, #actas #actaDeleteLast {font-weight:500}
    #actas .actaForm :is(input, select, option, textarea),
    #actas #actaNotCreatedReason textarea {font-weight:400}
    #actas .actaEdit b, #actas .actaEdit strong,
    #actas .documentTabs button[aria-pressed="true"] {font-weight:600}
    #actas .actaEdit small {font-size:.9em;font-weight:400}
    #actas .actaEdit .actaReservedTitle {
      display:flex;align-items:baseline;flex-wrap:wrap;gap:3px .65em;
    }
    #actas .actaReservedNotice {
      background:#fff0b3;color:#713f12;padding:2px 6px;border-radius:4px;font-size:.88em;
    }
    #actas .actaYearHeading {margin:8px 0 2px;color:#fff;font-size:.9rem;font-weight:600}
    #actas .actaYearHeading:first-child {margin-top:0}

    @media(min-width:1050px){
      #actas .actaWorkspace{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);min-height:74vh;gap:1.25rem}
      #actas .actaEditor,#actas .actaRecords{min-width:0}
      #actas .actaEditor{display:flex;flex-direction:column}
      #actas :is(.documentTabs,.actaForm,.actaList){max-width:none}
      #actas .documentTabs{width:100%}
      #actas .actaForm{width:100%;flex:1;align-content:start}
      #actas .actaRecords{position:relative}
      #actas .actaList{position:absolute;inset:0;margin:0;align-content:start;overflow:auto;padding:0 3px}
      #actas .actaRow{min-width:0}
      #actas :is(.actaEdit,.actaLink){min-height:40px}
    }`;
  document.head.appendChild(style);
}
function isActiveDocument(row,type){return Boolean(row&&!row.deleted&&(!type||typeOf(row)===type))}
async function rows(type){
  const documents=(await all('actas')).filter(row=>isActiveDocument(row,type));
  return documents.sort(type==='ACTA'?compareActas:(a,b)=>Number(b.consecutivo)-Number(a.consecutivo));
}
function documentNumbers(list){return [...new Map([...(window.SKHistoryClient?.documentIndex?.()||[]),...list].map(row=>[row.id,row])).values()]}
async function nextNumber(type=documentType,list,year=yearOf(today())){
  await window.SKHistoryClient?.refreshState?.();
  return documentNumbers([...(await all('actas')),...(list||[])]).reduce((max,row)=>{
    const number=Number(row.consecutivo);
    return !row.deleted&&typeOf(row)===type&&(type!=='ACTA'||yearOf(row.fecha)===year)&&Number.isSafeInteger(number)&&number>max?number:max;
  },0)+1;
}
let numberRevision=0;
async function updateNumber(number){
  const revision=++numberRevision,form=document.getElementById('actaForm'),type=documentType;
  const year=yearOf(form?readDate(form.elements.fecha):today());
  const withoutNumber=form&&unnumberedMode(form);
  const value=withoutNumber?null:number??(type==='ACTA'&&!year?null:await nextNumber(type,undefined,year));
  if(revision!==numberRevision)return;
  const box=document.getElementById('actaNumber');
  if(box)box.innerHTML=withoutNumber?'ACTA SIN NÚMERO':value===null?'INGRESA LA FECHA DEL ACTA':`NÚMERO DE ${type}${type==='ACTA'&&year?' · '+year:''}: <strong>${esc(value)}</strong>`;
  if(form)form.elements.consecutivo.value=value===null?'':String(value);
}
function refreshMotives(form,selected=form.elements.motivo.value){
  const motives=window.SKFormOptions?.values('acta.motive');
  if(!motives)return;
  const select=form.elements.motivo,special=select.querySelector('[data-not-created-motive]');
  const choices=motives.filter(value=>value!==special.value);
  if(originalMotive&&originalMotive!==special.value&&!choices.includes(originalMotive))choices.push(originalMotive);
  select.replaceChildren(select.options[0],special,...choices.map(value=>new Option(value,value)));
  select.value=selected===special.value||choices.includes(selected)?selected:'';
}
function updateNotCreated(){
 const form=document.getElementById('actaForm');if(!form)return;
 const field=document.getElementById('actaNotCreatedFields');if(!field)return;
 const allowed=Boolean(form.elements.id.value)&&documentType==='ACTA'&&window.SKAdminAuth?.isAdmin?.()===true;
 field.hidden=!allowed;
 form.elements.noElaborada.disabled=unnumberedMode(form);
 const selected=documentType==='ACTA'&&form.elements.noElaborada.checked;
 const special=form.elements.motivo.querySelector('[data-not-created-motive]');
 const areaOption=form.elements.area.querySelector('[data-not-created-area]');
 if(special){special.hidden=!selected;special.disabled=!selected}
 if(areaOption){areaOption.hidden=!selected;areaOption.disabled=!selected}
 if(selected){
  if(!form._notCreatedDraft)form._notCreatedDraft={area:form.elements.area.value,motivo:form.elements.motivo.value,enlace:form.elements.enlace.value};
  form.elements.motivo.value='NO SE REGISTRÓ';form.elements.area.value='NO APLICA';form.elements.enlace.value='';
 }else if(form._notCreatedDraft){
  for(const [key,value]of Object.entries(form._notCreatedDraft))form.elements[key].value=value;
  delete form._notCreatedDraft;
 }
 form.elements.area.disabled=selected;form.elements.motivo.disabled=selected;form.elements.enlace.disabled=selected;
 form.elements.justificacionNoElaborada.disabled=true;
 form.elements.justificacionNoElaborada.required=false;
 document.getElementById('actaNotCreatedReason').hidden=true;
 document.getElementById('actaClearLink')?.toggleAttribute('hidden',selected||!form.elements.id.value);
 document.getElementById('actaReplaceHint')?.toggleAttribute('hidden',selected||!form.elements.id.value);
}

function updateMode(){
  const form=document.getElementById('actaForm');if(!form)return;
  const archiveOption=document.getElementById('actaArchiveDuplicateOption');
  const archiveAllowed=isArchiveDate(parseActaDate(form.elements.fecha.value));
  if(archiveOption)archiveOption.disabled=!archiveAllowed;
  if(!archiveAllowed&&form.elements.modoRegistro.value==='archivoDuplicado')form.elements.modoRegistro.value='anterior';
  const editing=Boolean(form.elements.id.value),previous=isPreviousActa(form);

  document.getElementById('actaClearLink')?.toggleAttribute('hidden',!editing);
  document.getElementById('actaReplaceHint')?.toggleAttribute('hidden',!editing);
  form.querySelector('.actaRegistrationMode').hidden=documentType!=='ACTA'||editing;
  form.elements.modoRegistro.disabled=documentType!=='ACTA'||editing;
  const editableNumber=!unnumberedMode(form)&&(previous||(editing&&documentType==='ACTA'));
  form.querySelector('.actaPreviousNumber').hidden=!editableNumber;
  form.querySelector('.actaPreviousNumber').firstChild.textContent=editing?'NÚMERO DEL ACTA':'NÚMERO ORIGINAL DEL ACTA';
  form.elements.numeroAnterior.disabled=!editableNumber;
  form.elements.numeroAnterior.required=editableNumber;
  document.getElementById('actaNumber').hidden=editableNumber;
  document.querySelectorAll('#actas [data-document-type]').forEach(button=>{const active=button.dataset.documentType===documentType;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))});
  for(const [selector,visible] of [['.actaArea',documentType==='ACTA'],['.actaMotivo',documentType==='ACTA'],['.oficioAsunto',documentType==='OFICIO'],['.oficioDestinatario',documentType==='OFICIO']]){const field=form.querySelector(selector);field.hidden=!visible;field.querySelector('input,select').required=visible}
  form.querySelector('.documentLinkLabel').firstChild.textContent=`ENLACE DEL ${documentType} (OPCIONAL)`;
  document.getElementById('actaSave').textContent=editing?'GUARDAR CAMBIOS':previous?'REGISTRAR ACTA ANTERIOR':`REGISTRAR ${documentType}`;
  updateNotCreated();
  updateDeleteLast();
}
let deleteCheck=0,deleting=false;
async function updateDeleteLast(){
 const button=document.getElementById('actaDeleteLast');if(!button)return;
 const revision=++deleteCheck,form=document.getElementById('actaForm');
 const id=form?.elements.id.value||'',allowed=window.SKAdminAuth?.isAdmin?.()===true&&documentType==='ACTA'&&Boolean(id);
 const hint=document.getElementById('actaDeleteHint');
 button.hidden=true;
 button.disabled=true;
 if(hint){hint.hidden=!allowed;hint.textContent='Verificando si esta acta se puede eliminar…';}
 if(!allowed||deleting)return;
 let reason;
 try{reason=await window.skSyncApi?.actaDeletionBlock?.(id,selectedDocument)??'Actualiza la app para verificar la eliminación.'}
 catch(error){reason=error.message||'No se pudo consultar la base central.'}
 if(revision!==deleteCheck||id!==form.elements.id.value)return;
 button.hidden=Boolean(reason);
 button.disabled=Boolean(reason);
 if(hint){hint.hidden=!reason;hint.textContent=reason;}
}

function confirmActaDeletion(row){
 const dialog=document.getElementById('actaDeleteDialog'),accept=dialog.querySelector('[value="delete"]');
 document.getElementById('actaDeleteIdentity').textContent=
  [`${actaLabel(row)} del ${actaDay(row.fecha)}`,row.motivo,row.area].filter(Boolean).join(' · ');
 accept.disabled=true;
 dialog.returnValue='';
 dialog.showModal();
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{accept.disabled=false},3000);
  dialog.addEventListener('close',()=>{
   clearTimeout(timer);
   resolve(dialog.returnValue==='delete'&&!accept.disabled);
  },{once:true});
 });
}
async function deleteLastActa(){
 const form=document.getElementById('actaForm'),button=document.getElementById('actaDeleteLast');
 if(window.SKAdminAuth?.isAdmin?.()!==true||documentType!=='ACTA'||deleting||button.disabled||button.hidden)return;
 const id=form.elements.id.value;
 deleting=true;
 form.inert=true;
 button.disabled=true;
 try{
  const row=(await rows()).find(item=>item.id===id)||(selectedDocument?.id===id?selectedDocument:null);
  if(!row||id!==form.elements.id.value||documentType!=='ACTA')return;
  if(!await confirmActaDeletion(row)||id!==form.elements.id.value||documentType!=='ACTA')return;
  await window.skSyncApi.deleteActa(id,row);
  if(form.elements.id.value===id)await reset();
  await render();
  const status=document.getElementById('actaStatus');status.hidden=false;status.textContent='Eliminación confirmada por la base central.';
 }catch(error){alert(error?.message||'No fue posible confirmar la eliminación.')}
 finally{deleting=false;form.inert=false;await updateDeleteLast()}
}

let listRevision=0;
async function render(){
  if(typeof db==='undefined'||!db)return setTimeout(render,120);
  const revision=++listRevision,type=documentType,list=await rows(type);
  if(revision!==listRevision||type!==documentType)return;
  const host=document.getElementById('actaList');
  const isActa=documentType==='ACTA';
  if(host)host.innerHTML=list.map((x,index)=>{
    const year=yearOf(x.fecha);
    const heading=isActa&&(index===0||year!==yearOf(list[index-1].fecha))
      ?`<h3 class="actaYearHeading">${esc(year||'Sin año')}</h3>`:'';
    const url=documentUrl(x.enlace),label=`${isActa?actaLabel(x):'Oficio N.º '+x.consecutivo}${documentType==='ACTA'&&yearOf(x.fecha)?' de '+yearOf(x.fecha):''}`;
    const date=esc(displayDate(x.fecha)||'Sin fecha');
    const area=esc(isActa?x.area||'Sin área':x.dirigidoA||'Sin destinatario');
    const subject=esc(isActa?x.motivo||'Sin motivo':x.asunto||'Sin asunto');
    const reserved=x.documentStatus==='not_created';
    const title=reserved
      ?`<span class="actaReservedTitle"><b>${esc(label)}</b><strong class="actaReservedNotice">⚠ ACTA NO ELABORADA · CONSECUTIVO RESERVADO</strong></span>`
      :`<b>${esc(label)}</b>`;
    const detail=[date,area,subject];
    if(reserved&&x.notCreatedReason)detail.push(esc(x.notCreatedReason));
    return `${heading}<div class="actaRow"><button type="button" class="actaEdit" data-acta-id="${esc(x.id)}" aria-label="Editar ${esc(label)}"><span>${title}<small>${detail.join(' · ')}</small></span></button>${url?`<a class="actaLink" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${esc(label)}">ABRIR ${documentType} ↗</a>`:`<span class="actaNoLink">${x.enlace?'ENLACE NO VÁLIDO':'SIN ENLACE'}</span>`}</div>`;
  }).join('')||`<p class="hint">Aún no hay ${documentType==='ACTA'?'actas':'oficios'} registrados en esta aplicación.</p>`;
  const form=document.getElementById('actaForm');if(form&&!form.elements.id.value)await updateNumber();
  await updateDeleteLast();
}
async function reset({keepRegistrationMode=false}={}){
  const form=document.getElementById('actaForm');if(!form)return;
  const mode=keepRegistrationMode?form.elements.modoRegistro.value:'nuevo';
  selectedDocument=null;originalMotive='';delete form._notCreatedDraft;form.reset();refreshMotives(form,'');form.elements.modoRegistro.value=mode;form.elements.id.value='';form.elements.fecha.value=displayDate(today());form.elements.fecha.setCustomValidity('');document.getElementById('actaStatus').hidden=true;updateMode();await updateNumber();
}
async function selectMode(type){if(type===documentType)return;documentType=type;await reset();await render()}
async function edit(id,selected){
  const local=(await rows()).find(x=>x.id===id);
  if(selected&&local?.syncState==='pending')throw new Error('Este documento tiene cambios pendientes. Sincroniza antes de editarlo.');
  selectedDocument=selected||null;const acta=selected||local;if(!acta)return;documentType=typeOf(acta);
  const form=document.getElementById('actaForm');
  originalMotive=acta.motivo||'';delete form._notCreatedDraft;form.reset();refreshMotives(form,originalMotive);for(const field of ['id','consecutivo','fecha','area','motivo','asunto','dirigidoA','enlace'])if(form.elements[field])form.elements[field].value=acta[field]||'';
  form.elements.fecha.value=displayDate(acta.fecha);form.elements.fecha.setCustomValidity('');
  form.elements.numeroAnterior.value=String(acta.consecutivo||'');
  if(acta.sinNumero===true&&documentType==='ACTA')form.elements.modoRegistro.value='sinNumero';
  form.elements.noElaborada.checked=acta.documentStatus==='not_created';
  form.elements.justificacionNoElaborada.value=acta.notCreatedReason||'';
  updateMode();await updateNumber(acta.consecutivo);form.scrollIntoView({behavior:'smooth',block:'start'});
}
async function save(event){
  event.preventDefault();const form=event.currentTarget,button=document.getElementById('actaSave'),status=document.getElementById('actaStatus');
  if(form.inert||button.disabled)return;
  form.inert=true;button.disabled=true;
  try{
    await window.SKHistoryClient?.refreshState?.();
    const fecha=readDate(form.elements.fecha);
    if(!fecha)throw new Error('Escribe una fecha válida en formato DD/MM/AAAA.');
    const year=yearOf(fecha),sinNumero=unnumberedMode(form);
    const list=await rows(),id=form.elements.id.value,existing=id?(list.find(x=>x.id===id)||(selectedDocument?.id===id?selectedDocument:null)):null,consecutivo=sinNumero?null:existing?(documentType==='ACTA'?Number(form.elements.numeroAnterior.value):Number(existing.consecutivo)):isPreviousActa(form)?Number(form.elements.numeroAnterior.value):await nextNumber(documentType,list,year),stamp=new Date().toISOString();
    if(id&&!existing)throw new Error('El documento ya no está disponible. Actualiza los datos e intenta nuevamente.');
    if(existing&&typeOf(existing)!==documentType)throw new Error('El tipo de documento no coincide.');
    if(!sinNumero&&(!Number.isSafeInteger(consecutivo)||consecutivo<1))throw new Error('Ingresa un número de acta entero mayor que cero.');
    const conflicts=sinNumero?[]:documentNumbers(await all('actas')).filter(row=>!row.deleted&&row.id!==id&&typeOf(row)===documentType&&Number(row.consecutivo)===consecutivo&&(documentType!=='ACTA'||yearOf(row.fecha)===year));
    const sameActa=Boolean(existing&&documentType==='ACTA'&&Number(existing.consecutivo)===consecutivo&&actaDay(existing.fecha)===actaDay(fecha));
    const correctArchiveDate=Boolean(existing&&documentType==='ACTA'&&isArchiveDate(fecha)&&
      yearOf(existing.fecha)===year&&Number(existing.consecutivo)===consecutivo);
    const archiveDuplicate=isPreviousActa(form)&&form.elements.modoRegistro.value==='archivoDuplicado';
    if(archiveDuplicate&&!isArchiveDate(fecha))throw new Error('El número repetido solo se permite para actas de años anteriores.');
    if(conflicts.length&&!sameActa){
      if(!archiveDuplicate&&!correctArchiveDate)throw new Error(`${documentType==='ACTA'?'El acta':'El oficio'} N.º ${consecutivo} ya está ${documentType==='ACTA'?'registrada':'registrado'}. ${isPreviousActa(form)&&isArchiveDate(fecha)?'Si el archivo original tiene otra fecha, selecciona ACTA DE ARCHIVO · NÚMERO REPETIDO.':'Revisa la lista antes de guardar.'}`);
      if(conflicts.some(row=>actaDay(row.fecha)===actaDay(fecha)))throw new Error('Ya hay un acta de archivo con ese número y esa fecha.');
    }
    const requested=form.elements.noElaborada.checked;
    if(sinNumero&&requested)throw new Error('Un acta sin número corresponde a un documento elaborado.');
    const wasNotCreated=existing?.documentStatus==='not_created';
    const reason=String(form.elements.justificacionNoElaborada.value||'').trim()||(requested?'Acta registrada, pero no elaborada.':'');
    if(documentType==='ACTA'&&existing&&(requested!==wasNotCreated||(requested&&reason!==String(existing.notCreatedReason||'')))){
      if(window.SKAdminAuth?.isAdmin?.()!==true)throw new Error('Solo el administrador puede cambiar el estado de elaboración.');
      if(wasNotCreated&&!requested)throw new Error('El consecutivo de un acta no elaborada se conserva. No puede reutilizarse.');
      if(requested&&!reason)throw new Error('Escribe por qué el acta no fue elaborada.');
    }
    if(form.elements.motivo.value==='NO SE REGISTRÓ'&&!requested)throw new Error('El motivo «No se registró» solo corresponde a un acta no elaborada.');
    if(wasNotCreated&&(consecutivo!==Number(existing.consecutivo)||year!==yearOf(existing.fecha)))throw new Error('El número de un acta no elaborada debe conservarse.');
    const acta=existing?{...existing}:{id:uuid(),createdAt:stamp};
    if(documentType==='ACTA'&&existing&&requested&&window.SKAdminAuth?.isAdmin?.()===true){
      acta.documentStatus='not_created';acta.notCreatedReason=reason;
      acta.notCreatedAt=acta.notCreatedAt||stamp;
    }
    Object.assign(acta,{tipo:documentType,consecutivo,fecha,area:documentType==='ACTA'?(requested?'NO APLICA':form.elements.area.value):'',motivo:documentType==='ACTA'?(requested?(window.SKAdminAuth?.isAdmin?.()===true?'NO SE REGISTRÓ':existing?.motivo||''):form.elements.motivo.value):'',asunto:documentType==='OFICIO'?form.elements.asunto.value.trim():'',dirigidoA:documentType==='OFICIO'?form.elements.dirigidoA.value.trim():'',enlace:requested?'':form.elements.enlace.value.trim(),updatedAt:stamp,syncState:'pending'});
    if(sinNumero)acta.sinNumero=true;
    if(archiveDuplicate)acta.archiveDuplicate=true;
    else if(!sameActa&&!correctArchiveDate)delete acta.archiveDuplicate;
    if(correctArchiveDate&&conflicts.length&&!sameActa){
      if(existing.syncState==='pending')throw new Error('Sincroniza los cambios pendientes de esta acta antes de corregir su fecha.');
      if(!window.skSyncApi?.saveArchiveDate)throw new Error('Actualiza la app para corregir la fecha de esta acta.');
      await window.skSyncApi.saveArchiveDate(acta,existing);
    }else{
      if(selectedDocument?.id===acta.id)await putHistoricalChange('actas',selectedDocument,acta);else await put('actas',acta);
      window.skSyncApi?.schedule?.(300);
    }
    window.dispatchEvent(new Event('skweb-documents-changed'));await reset({keepRegistrationMode:true});status.hidden=false;status.textContent=existing?'Cambios guardados.':sinNumero?'Acta sin número registrada y pendiente de sincronización.':`${documentType==='ACTA'?'Acta':'Oficio'} N.º ${consecutivo} ${documentType==='ACTA'?'registrada':'registrado'} y pendiente de sincronización.`;await render();
  }catch(error){status.hidden=false;status.textContent=error?.message||String(error)}
  finally{form.inert=false;button.disabled=false}
}
function mount(){
  if(document.getElementById('actas'))return;
  injectStyles();const section=document.createElement('section');section.id='actas';section.className='view';
  section.innerHTML=`<div class="sectionHead"><h2>REGISTRO DE DOCUMENTOS</h2></div>
  <div class="actaWorkspace"><div class="actaEditor">
  <div class="documentTabs" role="group" aria-label="REGISTRAR"><button type="button" data-document-type="ACTA" aria-pressed="true">ACTA</button><button type="button" data-document-type="OFICIO" aria-pressed="false">OFICIO</button></div>
  <div id="actaNotCreatedFields" hidden style="max-width:760px;margin:0 auto 12px;border:1px solid #dca528;background:#fff8dc;padding:8px 12px;border-radius:8px"><div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:center"><label style="display:flex!important;flex-direction:row!important;align-items:center;justify-content:flex-start;gap:10px;margin:0;font-size:.9rem"><input type="checkbox" name="noElaborada" form="actaForm" style="width:18px!important;height:18px!important;min-height:0!important;flex:0 0 18px;margin:0!important;padding:0!important">ACTA NO ELABORADA</label><button type="button" id="actaDeleteLast" class="dangerBtn" hidden disabled style="width:100%;min-height:44px">ELIMINAR REGISTRO</button></div><small id="actaDeleteHint" hidden style="display:block;margin-top:6px;color:#713f12"></small><label id="actaNotCreatedReason" hidden>JUSTIFICACIÓN<textarea name="justificacionNoElaborada" form="actaForm" rows="2" disabled></textarea></label></div>
  <div id="actaNumber" class="actaNumber">CALCULANDO CONSECUTIVO…</div>
  <form id="actaForm" class="actaForm"><input type="hidden" name="id"><input type="hidden" name="consecutivo">
  <label class="actaRegistrationMode" style="grid-column:1/-1">TIPO DE REGISTRO<select name="modoRegistro"><option value="nuevo">ACTA NUEVA · NÚMERO AUTOMÁTICO</option><option value="anterior">ACTA ANTERIOR · YA TIENE NÚMERO</option><option value="sinNumero">ACTA SIN NÚMERO</option><option id="actaArchiveDuplicateOption" value="archivoDuplicado" disabled>ACTA DE ARCHIVO · NÚMERO REPETIDO</option></select></label>
  <label class="actaPreviousNumber" hidden>NÚMERO ORIGINAL DEL ACTA<input name="numeroAnterior" type="number" min="1" step="1" inputmode="numeric" disabled placeholder="Ejemplo: 8"></label>
  <label>FECHA (DD/MM/AAAA)<input name="fecha" type="text" inputmode="numeric" placeholder="DD/MM/AAAA" maxlength="10" autocomplete="off" required></label>
  <label class="actaArea">ÁREA<select name="area"><option value="NO APLICA" data-not-created-area hidden disabled>No aplica</option><option value="">SELECCIONAR…</option><option>ADMINISTRATIVA</option><option value="BODEGA DE SUPERFICIE">Plaza Blending</option><option>DESMIN</option><option>DESMIN - OBRAS CIVILES</option><option>PRODUCCIÓN</option><option>SEGURIDAD FÍSICA</option></select></label>
  <label class="actaMotivo">MOTIVO DEL ACTA<select name="motivo"><option value="">Seleccionar…</option><option value="NO SE REGISTRÓ" data-not-created-motive hidden disabled>No se registró · Acta no elaborada</option><option value="DE COMPROMISO">De compromiso</option><option value="DAR DE BAJA HERRAMIENTAS">Dar de baja herramientas</option><option value="INVENTARIO GENERAL">Inventario general</option><option value="ENTREGA DE ELEMENTOS">Entrega de elementos</option></select></label>
  <label class="oficioAsunto" hidden>ASUNTO<input name="asunto" type="text"></label>
  <label class="oficioDestinatario" hidden>DIRIGIDO A<input name="dirigidoA" type="text"></label>
  <label class="documentLinkLabel">ENLACE DEL ACTA (OPCIONAL)<input name="enlace" type="url" inputmode="url" placeholder="https://…"></label>

  <button type="button" id="actaClearLink" hidden>QUITAR ENLACE DEL DOCUMENTO</button><p id="actaReplaceHint" class="hint" hidden>Para reemplazar el documento, quita el enlace anterior y pega el enlace del archivo corregido. Pulsa GUARDAR CAMBIOS para confirmar.</p><div class="adminFormActions"><button type="button" id="newActa">LIMPIAR FORMULARIO</button><button type="submit" id="actaSave">REGISTRAR ACTA</button></div><p id="actaStatus" class="status" hidden></p></form></div><aside class="actaRecords" aria-label="Documentos registrados"><div id="actaList" class="actaList"></div></aside></div>`;
  document.querySelector('main')?.append(section);
  window.SKHistoryClient?.attach?.(section.querySelector('.sectionHead'),{warehouse:'plaza',series:['actas'],title:'Historial de documentos'});
  section.querySelector('[name="noElaborada"]').addEventListener('change',updateNotCreated);
  section.querySelector('#actaDeleteLast').addEventListener('click',deleteLastActa);
  section.querySelector('#actaClearLink').addEventListener('click',()=>{
    const form=document.getElementById('actaForm');form.elements.enlace.value='';
    form.elements.enlace.focus();const status=document.getElementById('actaStatus');
    status.hidden=false;status.textContent='Enlace quitado del formulario. Guarda los cambios para confirmar o pega el enlace del documento corregido.';
  });
  section.querySelector('#actaForm').addEventListener('submit',save);
  const dateInput=section.querySelector('[name="fecha"]');
  dateInput.addEventListener('input',()=>{
    dateInput.setCustomValidity('');
    const option=document.getElementById('actaArchiveDuplicateOption');
    option.disabled=!isArchiveDate(parseActaDate(dateInput.value));
    if(option.disabled&&dateInput.form.elements.modoRegistro.value==='archivoDuplicado')updateMode();
  });
  dateInput.addEventListener('change',()=>{readDate(dateInput);updateMode();if(!dateInput.form.elements.id.value)void updateNumber()});
  section.querySelector('#newActa').addEventListener('click',reset);
  section.querySelector('[name="modoRegistro"]').addEventListener('change',()=>{updateMode();document.getElementById('actaStatus').hidden=true;updateNumber();if(isPreviousActa(document.getElementById('actaForm')))document.querySelector('#actaForm [name="numeroAnterior"]').focus()});
  section.querySelectorAll('[data-document-type]').forEach(button=>button.addEventListener('click',()=>selectMode(button.dataset.documentType)));
  section.querySelector('#actaList').addEventListener('click',event=>{const row=event.target.closest('[data-acta-id]');if(row)edit(row.dataset.actaId)});
  reset();render();
}
window.SKActasAdmin={render,reset,edit,yearOf,compareActas,rows,isActiveDocument,actaLabel,documentUrl};
window.addEventListener('skweb-options-applied',()=>{
  const form=document.getElementById('actaForm');
  if(form)refreshMotives(form);
});
window.addEventListener('skadmin-permissions',()=>{updateDeleteLast();updateNotCreated()});
for(const event of ['skweb-synced','focus'])window.addEventListener(event,()=>{
 if(document.getElementById('actas')?.classList.contains('active'))void render();
});
window.addEventListener('offline',updateDeleteLast);
window.addEventListener('online',()=>{if(document.getElementById('actas')?.classList.contains('active'))updateDeleteLast()});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();

