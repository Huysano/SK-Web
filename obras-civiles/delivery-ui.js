// Presentación de Entregas exclusiva de Sostenimiento; el movimiento sigue a cargo de Warehouse.
(()=>{
 'use strict';
 let mounted;
 const title='REGISTRAR ENTREGA';

 function mount(){
  if(mounted)return true;
  if(document.documentElement.dataset.warehouse!=='obras'||window.SKWarehouseScope!=='obras')return false;
  const panel=document.getElementById('warehousePanel'),form=document.getElementById('warehouseForm');
  const deliveryButton=panel?.querySelector('[data-view="delivery"]');
  if(!form||!deliveryButton)return false;
  const fields=form.elements,heading=panel.querySelector('.warehouseHeading h2');
  const keeper=form.querySelector('[data-keeper]'),recipient=form.querySelector('[data-person]');
  const recipientLabel=form.querySelector('[data-person-label]'),itemField=form.querySelector('#warehouseItemField');
  const dateField=fields.fechaISO?.closest('label'),assetField=form.querySelector('[data-asset]');
  const equipmentField=form.querySelector('[data-chain-equipment]');
  const quantityField=fields.quantity?.closest('label'),destinationField=form.querySelector('[data-destination]');
  const notesField=fields.notes?.closest('label'),submit=form.querySelector('button[type="submit"]');
  const controls=[fields.assetId,fields.quantity,fields.destination,fields.notes];
  if(!heading||!keeper||!recipient||!recipientLabel||!itemField||!dateField||!assetField||!quantityField||!destinationField||!notesField||!submit||controls.some(control=>!control))return false;

  const create=(tag,className,text)=>{
   const node=document.createElement(tag);
   if(className)node.className=className;
   if(text)node.textContent=text;
   return node;
  };
  const timeRow=create('div','obrasDeliveryTime'),hourLabel=create('label','','HORA');
  const hour=create('input');hour.type='time';hour.name='horaRegistro';hour.step='1';hour.autocomplete='off';
  hourLabel.append(hour);
  const details=create('div','obrasDeliveryDetails'),detailsTitle=create('h3');
  detailsTitle.id='obrasDeliveryDetailsTitle';
  details.setAttribute('role','group');details.setAttribute('aria-labelledby',detailsTitle.id);
  const actions=create('div','obrasDeliveryActions'),cancel=create('button','','CANCELAR');
  cancel.id='obrasDeliveryCancel';cancel.type='button';
  cancel.addEventListener('click',()=>document.getElementById('changeProductionModule')?.click());
  const fallbackClock=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const fallbackDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
  let active=false,queued=false,disposed=false,clock=null,restorePoint=null;
  let manualTime=false,editingTime=false,focusValue='',focusWasManual=false,editAllowed=null;

  const canEditTime=()=>window.SKProductionWarehouse?.canEditMovementTime?.()===true;
  const formatHour=value=>window.SKMovementTime?.hour(value)||fallbackClock.format(new Date(value));
  const formatDay=value=>window.SKMovementTime?.day(value)||fallbackDay.format(new Date(value));
  function refreshTimeAccess(capturedAt){
   const allowed=canEditTime();
   if(!active)return allowed;
   const changed=editAllowed!==allowed;editAllowed=allowed;
   if(!allowed){
    manualTime=false;editingTime=false;focusValue='';focusWasManual=false;
    hour.setCustomValidity('');fields.fechaISO.setCustomValidity('');
   }
   for(const [control,original] of restorePoint.timeControls){
    const disabled=!allowed||original.disabled,readOnly=!allowed||original.readOnly;
    if(control.disabled!==disabled)control.disabled=disabled;
    if(control.readOnly!==readOnly)control.readOnly=readOnly;
   }
   if(!allowed){
    const date=formatDay(capturedAt).split('-').reverse().join('/'),value=formatHour(capturedAt);
    // Escribir en el input original también descarta un borrador inválido del calendario.
    if(changed||fields.fechaISO.value!==date)fields.fechaISO.value=date;
    if(hour.value!==value)hour.value=value;
    if(changed){
     for(const popup of document.querySelectorAll('.skDatePopover')){
      try{popup.hidePopover?.();}catch{}
     }
    }
   }
   return allowed;
  }
  function refreshClock(){
   if(!active)return;
   const capturedAt=new Date().toISOString();
   if(!refreshTimeAccess(capturedAt)||manualTime||editingTime)return;
   const value=formatHour(capturedAt);
   if(hour.value!==value)hour.value=value;
  }
  function resetTime(){
   manualTime=false;editingTime=false;focusValue='';focusWasManual=false;
   hour.setCustomValidity('');
   if(active){
    refreshClock();
    if(editAllowed&&document.activeElement===hour){editingTime=true;focusValue=hour.value;}
   }else hour.value='';
  }
  function focusHour(){
   if(!active)return;
   if(!canEditTime()){refreshClock();return;}
   refreshClock();editingTime=true;focusValue=hour.value;focusWasManual=manualTime;
  }
  function editHour(){
   if(!active)return;
   if(!canEditTime()){refreshClock();return;}
   manualTime=true;hour.setCustomValidity('');
  }
  function blurHour(){
   if(!active)return;
   if(!canEditTime()){refreshClock();return;}
   if(!editingTime)return;
   const changed=hour.value!==focusValue||hour.validity.badInput;
   editingTime=false;manualTime=focusWasManual||changed;focusValue='';focusWasManual=false;
   refreshClock();
  }
  hour.addEventListener('focus',focusHour);
  hour.addEventListener('input',editHour);
  hour.addEventListener('change',editHour);
  hour.addEventListener('blur',blurHour);
  function readMovementTime(date,capturedAt){
   const captured=Date.parse(capturedAt);
   if(!Number.isFinite(captured))throw new Error('No se pudo determinar la hora actual. Vuelve a intentar guardar.');
   // La autorización viene de la sesión real, nunca de disabled, readOnly o el contenido del DOM.
   if(!refreshTimeAccess(capturedAt))return {horaRegistro:formatHour(capturedAt)};
   const day=String(date||''),parsedDay=new Date(day+'T00:00:00Z');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(parsedDay.getTime())||parsedDay.toISOString().slice(0,10)!==day)
    throw new Error('Escribe una fecha válida para la entrega.');
   const edited=manualTime||editingTime&&(hour.value!==focusValue||hour.validity.badInput);
   const value=edited?hour.value:formatHour(capturedAt);
   if(edited&&hour.validity.badInput||!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value))
    throw new Error('Completa una hora válida para la entrega.');
   const horaRegistro=value.length===5?value+':00':value;
   // La fecha del formulario y la hora elegida se interpretan en Colombia, sin cambiar la captura real.
   if(Date.parse(day+'T'+horaRegistro+'-05:00')>captured)
    throw new Error('La fecha y la hora de la entrega no pueden ser futuras.');
   return {horaRegistro};
  }
  function enter(){
   active=true;
   const children=Array.from(form.childNodes);
   const spareFields=children.filter(node=>node.nodeType===1&&node.classList.contains('spareItemField'));
   restorePoint={
    children,hadClass:panel.classList.contains('obrasDelivery'),
    disabled:new Map(controls.map(control=>[control,control.disabled])),
    timeControls:new Map([fields.fechaISO,hour].map(control=>[control,{disabled:control.disabled,readOnly:control.readOnly}])),
    captions:[
     {node:heading,original:heading.textContent,value:title},
     {node:recipientLabel,original:recipientLabel.textContent,value:'RECEPTOR'},
     {node:submit,original:submit.textContent,value:title}
    ]
   };
   const moved=new Set([dateField,keeper,recipient,itemField,...spareFields,assetField,equipmentField,quantityField,destinationField,notesField,submit]);
   timeRow.append(dateField,hourLabel);
   details.replaceChildren(detailsTitle,assetField,...(equipmentField?[equipmentField]:[]),quantityField,destinationField,notesField);
   actions.append(submit,cancel);
   // Mover los nodos conserva selectores, calendario, validaciones y manejadores originales.
   form.replaceChildren(timeRow,keeper,recipient,itemField,...spareFields,details,...children.filter(node=>!moved.has(node)),actions);
   panel.classList.add('obrasDelivery');
   hour.required=true;resetTime();clock=setInterval(refreshClock,1000);
  }
  function leave(){
   if(!active)return;
   active=false;clearInterval(clock);clock=null;hour.required=false;
   for(const [control,disabled] of restorePoint.disabled)control.disabled=disabled;
   for(const [control,original] of restorePoint.timeControls){control.disabled=original.disabled;control.readOnly=original.readOnly;}
   // setView puede haber escrito ya el texto de Ingresos, Préstamos o Reintegros.
   for(const caption of restorePoint.captions){
    if(caption.node.textContent===caption.value)caption.node.textContent=caption.original;
   }
   form.replaceChildren(...restorePoint.children);
   if(!restorePoint.hadClass)panel.classList.remove('obrasDelivery');
   restorePoint=null;editAllowed=null;resetTime();
  }
  function refresh(){
   const delivery=!panel.hidden&&!form.hidden&&deliveryButton.getAttribute('aria-pressed')==='true';
   if(!delivery){leave();return;}
   if(!active)enter();
   for(const caption of restorePoint.captions){
    if(caption.node.textContent!==caption.value)caption.node.textContent=caption.value;
   }
   const selected=Boolean(fields.itemId.value);
   details.hidden=!selected;
   if(selected)detailsTitle.textContent=fields.itemId.selectedOptions[0]?.textContent.trim()||'DATOS DEL ELEMENTO';
   for(const [control,original] of restorePoint.disabled){
    const disabled=selected?original:true;
    if(control.disabled!==disabled)control.disabled=disabled;
   }
   refreshClock();
  }
  function scheduleRefresh(){
   if(disposed||queued)return;
   queued=true;
   // El formulario compartido termina primero de actualizar la vista o el elemento.
   queueMicrotask(()=>{queued=false;if(!disposed)refresh();});
  }
  function resetForm(event){
   // El reset nativo vacía primero el input; después comienza una hora automática nueva.
   queueMicrotask(()=>{
    if(disposed||event.defaultPrevented)return;
    resetTime();scheduleRefresh();
   });
  }
  const observer=new MutationObserver(scheduleRefresh);
  observer.observe(deliveryButton,{attributes:true,attributeFilter:['aria-pressed']});
  observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
  observer.observe(form,{attributes:true,attributeFilter:['hidden']});
  observer.observe(fields.itemId,{childList:true});
  for(const type of ['input','change'])form.addEventListener(type,scheduleRefresh);
  form.addEventListener('reset',resetForm);
  document.addEventListener('visibilitychange',refreshClock);
  mounted={movementTime:readMovementTime,destroy(){
   disposed=true;observer.disconnect();
   for(const type of ['input','change'])form.removeEventListener(type,scheduleRefresh);
   form.removeEventListener('reset',resetForm);
   hour.removeEventListener('focus',focusHour);hour.removeEventListener('input',editHour);
   hour.removeEventListener('change',editHour);hour.removeEventListener('blur',blurHour);
   document.removeEventListener('visibilitychange',refreshClock);
   leave();
  }};
  scheduleRefresh();return true;
 }
 function unmount(){
  if(!mounted)return false;
  const current=mounted;mounted=null;current.destroy();return true;
 }
 function movementTime(date,capturedAt){
  if(!mounted)throw new Error('Vuelve a abrir Entregas para registrar la fecha y la hora.');
  return mounted.movementTime(date,capturedAt);
 }
 window.SKObrasDeliveryUI=Object.freeze({mount,unmount,movementTime});
 mount();
})();
