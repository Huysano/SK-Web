/* Fecha por teclado o calendario, conservando los valores y eventos de cada app. */
(()=>{
 'use strict';
 const entries=new Map();let sequence=0;
 const calendarIcon='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 3v4m10-4v4M3 11h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 15h2m3 0h2m3 0h1M7 18h2m3 0h2" stroke="currentColor" stroke-width="2"/></svg>';
 function isoDate(value){
  const text=String(value||'').trim();
  const iso=text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  const local=text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const parts=iso?iso.slice(1):local?[local[3],local[2],local[1]]:null;
  if(!parts||Number(parts[0])<1)return '';
  const result=parts.join('-'),date=new Date(result+'T00:00:00Z');
  return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===result?result:'';
 }
 function displayDate(value){const date=isoDate(value);return date?date.split('-').reverse().join('/'):'';}
 function currentYear(){return new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'America/Bogota'}).format(new Date());}
 function parseTypedDate(value,year=currentYear()){
  let text=String(value||'').trim();
  if(/^\d{2}\/\d{2}\/$/.test(text))text=text.slice(0,-1);
  if(/^\d{4}$/.test(text))text=text.slice(0,2)+'/'+text.slice(2)+'/'+year;
  else if(/^\d{8}$/.test(text))text=text.slice(0,2)+'/'+text.slice(2,4)+'/'+text.slice(4);
  else{
   const match=text.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
   if(match)text=match[1].padStart(2,'0')+'/'+match[2].padStart(2,'0')+'/'+(match[3]||year);
  }
  return /^(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})$/.test(text)?isoDate(text):'';
 }
 function guideDateInput(value,caret=String(value).length,inputType='insertText'){
  const raw=String(value),deleting=inputType.startsWith('delete');let next=raw;
  if(/^\d{0,8}$/.test(raw)){
   next=raw.slice(0,2)+(raw.length>2?'/'+raw.slice(2,4):'')+(raw.length>4?'/'+raw.slice(4):'');
   if(!deleting&&(raw.length===2||raw.length===4))next+='/';
  }else if(/^\d{2}\/\d{3,6}$/.test(raw))next=raw.slice(0,5)+'/'+raw.slice(5);
  else if(/^\d{3,4}\/\d{4}$/.test(raw))next=raw.slice(0,2)+'/'+raw.slice(2);
  else if(/^(?:\d{2}|\d{2}\/\d{2})\/{2,}$/.test(raw))next=raw.replace(/\/+$/,'/');
  else if(!deleting&&/^\d{2}\/\d{2}$/.test(raw))next+='/';
  if(next===raw)return {value:next,caret};
  const digits=raw.slice(0,caret).replace(/\D/g,'').length;let position=0,seen=0;
  while(position<next.length&&seen<digits){if(/\d/.test(next[position]))seen++;position++;}
  if(!deleting)while(next[position]==='/')position++;
  return {value:next,caret:position};
 }
 function paintEditor(entry){
  const {editor,mirror}=entry;mirror.replaceChildren();
  editor.value.split('/').forEach((part,index)=>{
   if(index){const separator=document.createElement('span');separator.className='skDateSeparator';separator.textContent='/';mirror.append(separator);}
   mirror.append(document.createTextNode(part));
  });
  mirror.style.transform='translateX('+(-editor.scrollLeft)+'px)';
 }
 const isDate=input=>input instanceof HTMLInputElement&&!input.dataset.skCalendarControl&&(input.type==='date'||input.type==='datetime-local'||/^dd\/mm\/aaaa$/i.test(input.placeholder));
 function clearError(entry){
  if(entry.message&&(!entry.input.willValidate||entry.input.validationMessage===entry.message))entry.input.setCustomValidity('');
  entry.message='';entry.editor.setCustomValidity('');entry.editor.removeAttribute('aria-invalid');entry.error.hidden=true;entry.error.textContent='';
 }
 function setError(entry,message,show=true){
  entry.message=message;entry.input.setCustomValidity(message);entry.editor.setCustomValidity(message);
  entry.error.textContent=show?message:'';entry.error.hidden=!show;entry.editor.setAttribute('aria-invalid',String(show));
 }
 function refresh(entry,force=false){
  const {input,picker,editor,time,wrapper}=entry;
  if(force){entry.dirty=false;clearError(entry);}
  for(const control of [editor,picker,time].filter(Boolean)){control.disabled=input.disabled||(control===picker&&input.readOnly);if(control!==picker){control.readOnly=input.readOnly;control.required=input.required;}}
  if(!entry.dirty){
   editor.value=displayDate(input.value);
   if(time)time.value=input.value.split('T')[1]||'';
  }
  paintEditor(entry);
  wrapper.classList.toggle('isLocked',input.disabled||input.readOnly);
 }
 function writeValue(entry,value){entry.writing=true;try{entry.input.value=value;}finally{entry.writing=false;}}
 function emit(entry,type){entry.input.dispatchEvent(new Event(type,{bubbles:true}));}
 function commit(entry,report=false){
  if(!entry.dirty||entry.input.disabled||entry.input.readOnly)return !entry.message;
  const raw=entry.editor.value.trim(),date=parseTypedDate(raw),{input,time}=entry;
  let message=raw&&!date?'Fecha no válida. Usa DDMM o DD/MM/AAAA.':!raw&&input.required?'Selecciona o escribe una fecha.':'';
  if(date&&time&&!time.value)message='Selecciona o escribe la hora.';
  const next=!date?'':input.type==='datetime-local'?date+'T'+time.value:input.type==='date'?date:displayDate(date);
  if(!message&&date){
   const comparable=input.type==='datetime-local'?next:date;
   if(input.min&&comparable<input.min)message='La fecha debe ser igual o posterior a '+displayDate(input.min)+'.';
   else if(input.max&&comparable>input.max)message='La fecha debe ser igual o anterior a '+displayDate(input.max)+'.';
  }
  if(message){
   writeValue(entry,input.type==='text'?raw:'');setError(entry,message);
   if(report)entry.editor.reportValidity();return false;
  }
  const previous=input.value;writeValue(entry,next);entry.dirty=false;clearError(entry);refresh(entry);
  if(previous!==input.value){emit(entry,'input');emit(entry,'change');}
  return true;
 }
 const monthNames=new Intl.DateTimeFormat('es-CO',{month:'short',timeZone:'UTC'});
 const fullMonth=new Intl.DateTimeFormat('es-CO',{month:'long',year:'numeric',timeZone:'UTC'});
 const monthStart=(year,month)=>String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-01';
 function open(entry){
  if(entry.input.disabled||entry.input.readOnly)return;
  const {picker,input,editor}=entry;
  // Un diálogo modal vuelve inertes los controles que quedan fuera de él.
  const host=picker.closest('dialog[open]')||document.body;
  if(typeof HTMLElement.prototype.showPopover!=='function'){
   const native=document.createElement('input');
   native.dataset.skCalendarControl='true';native.type='date';native.min=isoDate(input.min);native.max=isoDate(input.max);native.value=isoDate(input.value);
   native.style.cssText='position:fixed;opacity:0;pointer-events:none';
   const rect=picker.getBoundingClientRect();native.style.left=rect.left+'px';native.style.top=rect.top+'px';
   host.append(native);
   native.addEventListener('change',()=>{selectDate(native.value);native.remove()},{once:true});
   try{native.showPicker()}catch{editor.focus();native.remove()}
   setTimeout(()=>native.remove(),60000);
   return;
  }
  document.querySelector('.skDatePopover:popover-open')?.hidePopover();
  const today=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'America/Bogota'}).format(new Date());
  const min=isoDate(input.min),max=isoDate(input.max);
  let active=isoDate(input.value)||today;
  if(min&&active<min)active=min;
  if(max&&active>max)active=max;
  let [year,month]=active.split('-').map(Number);
  const firstYear=Number(min.slice(0,4))||1,lastYear=Number(max.slice(0,4))||9999;
  const panel=document.createElement('div');
  panel.className='skDatePopover';panel.popover='auto';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Elegir fecha');
  function selectDate(date){
   if(input.disabled||input.readOnly)return;
   editor.value=displayDate(date);entry.dirty=true;
   commit(entry);
  }
  function button(text,action,{disabled=false,selected=false}={}){
   const control=document.createElement('button');control.type='button';control.textContent=text;control.disabled=disabled;
   if(selected)control.classList.add('isSelected');
   control.addEventListener('click',action);
   return control;
  }
  function grid(className){const node=document.createElement('div');node.className=className;return node;}
  function render(showDays=false,focus=true){
   const title=button(fullMonth.format(new Date(monthStart(year,month)+'T00:00:00Z'))+' ▾',()=>render());
   title.className='skDateTitle';
   const list=grid('skDateChoices'),footer=grid('skDateFooter');
   const finish=date=>{selectDate(date);panel.hidePopover();(entry.message&&entry.time?entry.time:picker).focus()};
   if(!input.required)footer.append(button('Borrar',()=>finish('')));
   footer.append(button('Hoy',()=>finish(today),{disabled:Boolean(min&&today<min||max&&today>max)}));
   panel.replaceChildren(title,list,footer);
   let selected;
   if(showDays){
    const start=new Date(monthStart(year,month)+'T00:00:00Z');
    const days=grid('skDateDays');list.append(days);
    for(const name of ['Lu','Ma','Mi','Ju','Vi','Sá','Do']){
     const heading=document.createElement('span');heading.textContent=name;days.append(heading);
    }
    for(let gap=0;gap<(start.getUTCDay()+6)%7;gap++)days.append(document.createElement('span'));
    for(let day=1;day<=31;day++){
     const date=monthStart(year,month).slice(0,8)+String(day).padStart(2,'0');
     if(!isoDate(date))break;
     const current=date===isoDate(input.value);
     const control=button(day,()=>finish(date),{disabled:Boolean(min&&date<min||max&&date>max),selected:current});
     days.append(control);
     if(current||!selected&&!control.disabled)selected=control;
    }
   }else{
    const from=Math.max(firstYear,year-12),to=Math.min(lastYear,year+12);
    if(from>firstYear)list.append(button('Años anteriores',()=>{year=from-1;render()}));
    for(let value=from;value<=to;value++){
     const control=button(value,()=>{year=value;render()});
     control.className='skDateYear';control.setAttribute('aria-expanded',String(value===year));list.append(control);
     if(value!==year)continue;
     const months=grid('skDateMonths');list.append(months);
     for(let candidate=1;candidate<=12;candidate++){
      const start=monthStart(year,candidate);
      const disabled=Boolean(min&&start.slice(0,7)<min.slice(0,7)||max&&start.slice(0,7)>max.slice(0,7));
      months.append(button(monthNames.format(new Date(start+'T00:00:00Z')),()=>{month=candidate;render(true)},{disabled,selected:candidate===month}));
     }
     selected=control;
    }
    if(to<lastYear)list.append(button('Años siguientes',()=>{year=to+1;render()}));
    if(selected)list.scrollTop=selected.offsetTop-list.offsetTop-48;
   }
   if(focus)(selected||title).focus({preventScroll:true});
  }
  host.append(panel);
  render(false,false);
  panel.showPopover();
  const rect=picker.getBoundingClientRect(),size=panel.getBoundingClientRect();
  panel.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-size.width-8))+'px';
  panel.style.top=Math.max(8,rect.bottom+size.height+8<=window.innerHeight?rect.bottom+4:rect.top-size.height-4)+'px';
  render();
  panel.addEventListener('toggle',()=>{if(!panel.matches(':popover-open'))panel.remove()});
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();panel.hidePopover();picker.focus()}});
 }
 function watchValue(input,entry){
  for(const name of ['value','valueAsDate','valueAsNumber']){
   const descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,name);
   if(!descriptor?.get||!descriptor?.set||Object.hasOwn(input,name))continue;
   Object.defineProperty(input,name,{configurable:true,get(){return descriptor.get.call(this)},set(value){descriptor.set.call(this,value);if(!entry.writing)refresh(entry,true);}});
  }
 }
 function enhance(input){
  if(entries.has(input)||!isDate(input))return;
  const wrapper=document.createElement('span');wrapper.className='skCalendarField';
  const controls=document.createElement('span');controls.className='skCalendarControls';
  const text=document.createElement('span');text.className='skCalendarText';
  const mirror=document.createElement('span');mirror.className='skCalendarMirror';mirror.setAttribute('aria-hidden','true');
  const editor=document.createElement('input');editor.type='text';editor.className='skCalendarEditor';editor.placeholder='DD/MM/AAAA';editor.inputMode='numeric';editor.enterKeyHint='done';editor.autocomplete='off';editor.dataset.skCalendarControl='true';
  const label=input.getAttribute('aria-label')||Array.from(input.labels||[],label=>label.textContent.trim()).join(' ')||'Fecha';
  editor.setAttribute('aria-label',label);editor.title='DDMM (año actual) o DDMM junto con el año';
  const icon=document.createElement('span');icon.className='skCalendarIcon';icon.innerHTML=calendarIcon;
  const picker=document.createElement('button');picker.type='button';picker.dataset.skCalendarControl='true';picker.className='skCalendarPicker';picker.setAttribute('aria-haspopup','dialog');picker.setAttribute('aria-label','Abrir calendario: '+label);picker.title='Elegir en el calendario';
  const error=document.createElement('span');error.className='skCalendarError';error.id='skCalendarError'+(++sequence);error.hidden=true;error.setAttribute('aria-live','polite');
  editor.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),error.id].filter(Boolean).join(' '));
  const time=input.type==='datetime-local'?document.createElement('input'):null;
  if(time){time.type='time';time.className='skCalendarTime';time.dataset.skCalendarControl='true';time.setAttribute('aria-label','Hora: '+label);if(input.step)time.step=input.step;}
  input.dataset.skCalendarControl='true';input.classList.add('skCalendarSource');input.tabIndex=-1;input.setAttribute('aria-hidden','true');
  const entry={input,picker,editor,mirror,time,wrapper,error,dirty:false,message:'',writing:false};entries.set(input,entry);
  input.before(wrapper);wrapper.append(input,controls,error);controls.append(text);text.append(editor,mirror);if(time)controls.append(time);controls.append(icon);icon.append(picker);
  watchValue(input,entry);
  editor.addEventListener('focus',()=>editor.select());
  editor.addEventListener('input',event=>{
   event.stopPropagation();entry.dirty=true;
   if(!event.isComposing){const guided=guideDateInput(editor.value,editor.selectionStart??editor.value.length,event.inputType||'insertText');if(editor.value!==guided.value){editor.value=guided.value;editor.setSelectionRange(guided.caret,guided.caret);}}
   paintEditor(entry);setError(entry,'Confirma la fecha con Enter o al salir del campo.',false);
  });
  editor.addEventListener('scroll',()=>{mirror.style.transform='translateX('+(-editor.scrollLeft)+'px)';});
  editor.addEventListener('change',event=>event.stopPropagation());
  editor.addEventListener('blur',()=>commit(entry));
  editor.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();commit(entry,true);}else if(event.key==='ArrowDown'&&event.altKey){event.preventDefault();commit(entry);open(entry);}});
  if(time){time.addEventListener('input',event=>{event.stopPropagation();entry.dirty=true;});time.addEventListener('change',event=>{event.stopPropagation();commit(entry);});}
  picker.addEventListener('click',()=>open(entry));
  picker.addEventListener('keydown',event=>{if(['ArrowDown','F4'].includes(event.key)){event.preventDefault();open(entry);}});
  input.addEventListener('focus',()=>editor.focus());
  input.addEventListener('invalid',event=>{event.preventDefault();setError(entry,entry.message||input.validationMessage||'Revisa la fecha.');editor.focus();});
  input.addEventListener('input',()=>refresh(entry,true));input.addEventListener('change',()=>refresh(entry,true));
  refresh(entry);
 }
 function mount(root=document){if(root instanceof HTMLInputElement)enhance(root);root.querySelectorAll?.('input').forEach(enhance);}
 function start(){
  mount();
  new MutationObserver(records=>{
   for(const record of records){
    if(record.type==='attributes'){const entry=entries.get(record.target);if(entry)refresh(entry);else enhance(record.target);}
    else record.addedNodes.forEach(node=>{if(node.nodeType===1)mount(node);});
   }
   for(const [input] of entries)if(!input.isConnected)entries.delete(input);
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['type','placeholder','value','min','max','step','required','disabled','readonly']});
  document.addEventListener('reset',event=>setTimeout(()=>{for(const entry of entries.values())if(event.target.contains(entry.input))refresh(entry,true);},0),true);
 }
 window.SKDateCalendar={isoDate,displayDate,parseTypedDate,guideDateInput,mount};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
