// Presentación de Entregas exclusiva de Obras Civiles; el movimiento sigue a cargo de Warehouse.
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
  const timeRow=create('div','obrasDeliveryTime'),hourLabel=create('label','','HORA (AUTOMÁTICA)');
  const hour=create('input');hour.type='text';hour.readOnly=true;hour.autocomplete='off';
  hourLabel.append(hour);
  const details=create('div','obrasDeliveryDetails'),detailsTitle=create('h3');
  detailsTitle.id='obrasDeliveryDetailsTitle';
  details.setAttribute('role','group');details.setAttribute('aria-labelledby',detailsTitle.id);
  const actions=create('div','obrasDeliveryActions'),cancel=create('button','','CANCELAR');
  cancel.id='obrasDeliveryCancel';cancel.type='button';
  cancel.addEventListener('click',()=>document.getElementById('changeProductionModule')?.click());
  const fallbackClock=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  let active=false,queued=false,disposed=false,clock=null,restorePoint=null;

  function refreshClock(){
   if(!active)return;
   const now=new Date(),value=window.SKMovementTime?.hour(now.toISOString())||fallbackClock.format(now);
   if(hour.value!==value)hour.value=value;
  }
  function enter(){
   active=true;
   const children=Array.from(form.childNodes);
   const spareFields=children.filter(node=>node.nodeType===1&&node.classList.contains('spareItemField'));
   restorePoint={
    children,hadClass:panel.classList.contains('obrasDelivery'),
    disabled:new Map(controls.map(control=>[control,control.disabled])),
    captions:[
     {node:heading,original:heading.textContent,value:title},
     {node:recipientLabel,original:recipientLabel.textContent,value:'RECEPTOR'},
     {node:submit,original:submit.textContent,value:title}
    ]
   };
   const moved=new Set([dateField,keeper,recipient,itemField,...spareFields,assetField,quantityField,destinationField,notesField,submit]);
   timeRow.append(dateField,hourLabel);
   details.replaceChildren(detailsTitle,assetField,quantityField,destinationField,notesField);
   actions.append(submit,cancel);
   // Mover los nodos conserva selectores, calendario, validaciones y manejadores originales.
   form.replaceChildren(timeRow,keeper,recipient,itemField,...spareFields,details,...children.filter(node=>!moved.has(node)),actions);
   panel.classList.add('obrasDelivery');
   refreshClock();clock=setInterval(refreshClock,1000);
  }
  function leave(){
   if(!active)return;
   active=false;clearInterval(clock);clock=null;
   for(const [control,disabled] of restorePoint.disabled)control.disabled=disabled;
   // setView puede haber escrito ya el texto de Ingresos, Préstamos o Reintegros.
   for(const caption of restorePoint.captions){
    if(caption.node.textContent===caption.value)caption.node.textContent=caption.original;
   }
   form.replaceChildren(...restorePoint.children);
   if(!restorePoint.hadClass)panel.classList.remove('obrasDelivery');
   restorePoint=null;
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
  const observer=new MutationObserver(scheduleRefresh);
  observer.observe(deliveryButton,{attributes:true,attributeFilter:['aria-pressed']});
  observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
  observer.observe(form,{attributes:true,attributeFilter:['hidden']});
  observer.observe(fields.itemId,{childList:true});
  for(const type of ['input','change','reset'])form.addEventListener(type,scheduleRefresh);
  document.addEventListener('visibilitychange',refreshClock);
  mounted={destroy(){
   disposed=true;observer.disconnect();
   for(const type of ['input','change','reset'])form.removeEventListener(type,scheduleRefresh);
   document.removeEventListener('visibilitychange',refreshClock);
   leave();
  }};
  scheduleRefresh();return true;
 }
 function unmount(){
  if(!mounted)return false;
  const current=mounted;mounted=null;current.destroy();return true;
 }
 window.SKObrasDeliveryUI=Object.freeze({mount,unmount});
 mount();
})();
