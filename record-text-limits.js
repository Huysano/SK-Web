// Las mismas reglas se utilizan en las cuatro aplicaciones y en Apps Script.
function createRecordTextLimits(){
 'use strict';
 const normalized=key=>String(key||'').normalize('NFD').replace(/[\u0300-\u036f\W_]/g,'').toLowerCase();
 const isNote=key=>/^(?:observacion(?:es)?|notas?|notes?|comments?|comentarios?)$/.test(normalized(key));
 function limit(key){
  const field=normalized(key);
  if(isNote(field))return 150;
  if(/url|enlace|link|^imagen(?:ficha)?$|^ciimagenficha$|^(?:image|photo|foto)$/.test(field))return 4096;
  if(/serial|^(?:codigo|code|partno|partnumber|numeroclase|numeroyt|marcaactual|marcainterna|marcaprevia|marcaanterior|nuevamarca|corte)$/.test(field))return 120;
  if(/^(?:(?:primer|segundo)(?:nombre|apellido)|empresa|cargo|area|clase|modelo|fabricante|ubicacion)$/.test(field))return 160;
  if(/^(?:telefono|phone|mobile|movil)$/.test(field))return 40;
  if(/^(?:asunto|titulo|title|dirigidoa|motivo)$/.test(field))return 240;
  return 500;
 }
 function error(message){throw new Error(message)}
 function check(record,previous,options={}){
  // Límite por registro.
  const budget=options.budget||65536;
  let cost=0,oldCost;
  function size(value){
   if(typeof value==='string')return value.length+1;
   if(!value||typeof value!=='object')return 1;
   return Object.keys(value).reduce((n,k)=>n+k.length+1+size(value[k]),1);
  }
  function charge(count){
   cost+=count;
   if(cost<=budget)return;
   if(oldCost===undefined)oldCost=previous?size(previous):0;
   if(cost>Math.max(budget,oldCost))error('El registro es demasiado extenso. Reduce el texto o la cantidad de detalles.');
  }
  function visit(value,old,key,depth){
   if(depth>32)error('La estructura del registro es demasiado profunda.');
   if(typeof value==='string'){
    const max=limit(key);
    if(value.length>max&&value!==old){
     const label=isNote(key)?'Observaciones':String(key||'Texto').slice(0,60);
     error(label+' admite hasta '+max+' caracteres.');
    }
    charge(value.length+1);return;
   }
   charge(1);
   if(!value||typeof value!=='object')return;
   const array=Array.isArray(value);
   for(const name in value){
    if(!Object.prototype.hasOwnProperty.call(value,name))continue;
    if(name.length>256)error('El nombre de un campo es demasiado largo.');
    charge(name.length+1);
    visit(value[name],old&&Object.prototype.hasOwnProperty.call(old,name)?old[name]:undefined,array?key:name,depth+1);
   }
  }
  visit(record,previous,'Registro',0);
 }
 return {limit,isNote,check};
}

if(typeof module==='object'&&module.exports)module.exports=createRecordTextLimits();
if(typeof window!=='undefined'){
 window.SKRecordLimits=createRecordTextLimits();
 (()=>{
  'use strict';
  const rules=window.SKRecordLimits,controls='input,textarea',counters=new WeakMap(),nativeLimits=new WeakMap();
  const textTypes=new Set(['text','search','tel','url','email']);
  function eligible(el){
   return el?.matches?.(controls)&&!el.readOnly&&!el.disabled&&(el.tagName==='TEXTAREA'||textTypes.has(el.type))&&!el.closest('#pasteGrid');
  }
  function fieldKey(el){return el.type==='url'?'url':el.name||el.id||'Texto'}
  function update(el){
   const counter=counters.get(el);if(!counter)return;
   const size=el.value.length;
   counter.textContent=size>150?size+' caracteres · observación histórica':size+' / 150';
  }
  function install(el){
   if(!eligible(el))return;
   if(!nativeLimits.has(el))nativeLimits.set(el,el.maxLength);
   const declared=nativeLimits.get(el),key=fieldKey(el),max=rules.limit(key);
   el.maxLength=declared>=0?Math.min(declared,max):max;
   if(!rules.isNote(key))return;
   if(!counters.has(el)){
    if(!el.placeholder)el.placeholder='Agrega solo un dato relevante que no figure en el registro.';
    const counter=document.createElement('small');
    counter.style.cssText='display:block;text-align:right;font-size:.75rem;line-height:1.15;font-weight:400;text-transform:none;letter-spacing:normal;color:#536778';
    el.after(counter);counters.set(el,counter);
   }
   update(el);
  }
  function scan(root){
   if(root.matches?.(controls))install(root);
   root.querySelectorAll?.(controls).forEach(install);
  }
  // maxlength no recorta valores asignados al abrir una ficha histórica.
  document.addEventListener('focusin',e=>{if(eligible(e.target))install(e.target)});
  document.addEventListener('input',e=>update(e.target));
  document.addEventListener('reset',e=>setTimeout(()=>scan(e.target),0));
  document.addEventListener('paste',e=>{
   const el=e.target;if(!eligible(el)||!e.clipboardData)return;install(el);
   const text=e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n');
   const selected=el.selectionEnd!=null?el.selectionEnd-el.selectionStart:0;
   if(text.length+el.value.length-selected<=el.maxLength)return;
   e.preventDefault();el.setCustomValidity('El texto supera el límite de '+el.maxLength+' caracteres. Acórtalo antes de pegarlo.');
   el.reportValidity();el.setCustomValidity('');
  },true);
  function mount(){
   scan(document);
   new MutationObserver(changes=>{
    for(const change of changes){
     if(change.type==='attributes'){install(change.target);continue}
     for(const node of change.addedNodes)if(node.nodeType===1)scan(node);
    }
   }).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','readonly','name','type']});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
 })();
}
