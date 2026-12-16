// La ficha y el historial comparten ubicacion. Novedades la desglosa solo al capturar o corregir.
function createInspectionLocation(){
 'use strict';
 const clean=value=>String(value??'').trim();
 const fold=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 // Solo palabras completas del vocabulario de mina. Los nombres y códigos quedan como se escribieron.
 const spelling=new Map(['guía','socavón','túnel','galería','ventilación','producción','bodega','corte','nivel','plomo']
  .map(word=>[fold(word),word]));
 spelling.set('socabon','socavón');
 function correctPlace(value){
  return clean(value).replace(/\s+/g,' ').replace(/(^|[\s,(])([\p{L}\p{M}]+)(?=$|[\s,.)])/gu,(match,separator,word,index)=>{
   const corrected=spelling.get(fold(word));
   if(!corrected)return match;
   const capital=index===0||word[0]===word[0].toUpperCase();
   return separator+(capital?corrected[0].toUpperCase()+corrected.slice(1):corrected);
  });
 }
 function suggestions(values){
  // El catálogo de altas y los registros anteriores conservan la bodega de Producción.
  const levelFour=/^bodega(?: (?:de )?produccion)?\s*[-–—]?\s*(?:n\.?|nivel)\s*4$/;
  return [...new Set(values.map(clean).filter(value=>value&&!levelFour.test(fold(value).replace(/\s+/g,' '))))];
 }
 function split(value){
  const match=/^socav[oó]n(?:\s*[,·]\s*(.+))?$/i.exec(clean(value));
  if(!match)return null;
  const tail=clean(match[1]);
  const level=/^nivel\s+(\d+)(?:\s*[,·]\s*(.+))?$/i.exec(tail);
  return {nivel:level?.[1]||'',corteLugar:level?clean(level[2]):tail};
 }
 function format(nivel,corteLugar){
  const level=clean(nivel),place=correctPlace(corteLugar);
  if(level&&!/^\d+$/.test(level))throw new Error('En Nivel ingresa solo números.');
  const cut=/^\d+[a-z]*$/i.test(place)?'Corte '+place:place;
  return ['Socavón',level&&'Nivel '+level,cut].filter(Boolean).join(', ');
 }
 function attach(form,{currentLocation=()=>''}={}){
  const location=form.elements.ubicacion,label=location.closest('label');
  location.lang='es-CO';location.spellcheck=true;location.setAttribute('autocorrect','off');
  const field=document.createElement('div'),edit=document.createElement('button');
  field.className='novLocationField';label.replaceWith(field);field.append(label,edit);
  edit.type='button';edit.textContent='Editar detalle';edit.setAttribute('aria-haspopup','dialog');
  const available=()=>!location.disabled&&!location.readOnly;
  const parts=value=>split(window.SKAssetRules.displayLocation(value));
  let previous=location.value,dialog=null,applying=false;
  function reset(){
   if(dialog){dialog.close();dialog.remove();dialog=null;}
   previous='';edit.hidden=true;
  }
  function update(){
   const active=available()&&parts(clean(location.value)||currentLocation());
   if(!active&&dialog)reset();
   edit.hidden=!active;
   if(!dialog)previous=location.value;
  }
  function apply(value){
   applying=true;
   location.value=value;
   for(const name of ['input','change'])location.dispatchEvent(new Event(name,{bubbles:true}));
   applying=false;
   update();
  }
  function open(){
   if(dialog||!available())return;
   const raw=clean(location.value);
   const selected=parts(raw||currentLocation());
   if(!selected)return;
   const initial=selected.nivel||selected.corteLugar?selected:parts(previous||currentLocation())||selected;
   const restore=previous;
   dialog=document.createElement('dialog');
   dialog.className='novLocationDialog';
   dialog.setAttribute('aria-labelledby','novLocationTitle');
   const example='370, plomo, guía, bodega Producción';
   dialog.innerHTML=`<form>
    <h3 id="novLocationTitle">Ubicación en socavón</h3>
    <label>Nivel<input name="nivel" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="4" title="Ingresa solo números" autofocus></label>
    <div class="novRoleField">
     <label><span>Corte o lugar</span><input name="corteLugar" type="text" lang="es-CO" spellcheck="true" autocorrect="off" autocomplete="off" placeholder="${example}"></label>
     <details class="novRoleHelp"><summary class="assetFieldInfo" aria-label="Información sobre corte o lugar"></summary>
      <p>Ingresa el corte o la ubicación específica. Por ejemplo, ${example}.</p>
     </details>
    </div>
    <p role="alert" hidden></p>
    <div><button type="button" class="secondary">Cancelar</button><button type="submit">Aceptar</button></div>
   </form>`;
   const detail=dialog.querySelector('form'),{nivel,corteLugar}=detail.elements;
   nivel.value=initial.nivel;corteLugar.value=initial.corteLugar;
   nivel.addEventListener('beforeinput',e=>{if(e.data&&/\D/.test(e.data))e.preventDefault();});
   function finish(value){
    reset();apply(value);
    location.focus({preventScroll:true});
   }
   detail.querySelector('[type="button"]').onclick=()=>finish(restore);
   dialog.oncancel=e=>{e.preventDefault();finish(restore);};
   detail.onsubmit=e=>{
    e.preventDefault();
    let value;
    try{
     value=format(nivel.value,corteLugar.value);
     window.SKRecordLimits?.check({ubicacion:value});
    }catch(error){
     const message=detail.querySelector('[role="alert"]');
     message.textContent=error.message;message.hidden=false;return;
    }
    finish(value);
   };
   document.body.append(dialog);
   dialog.showModal();
   nivel.focus();nivel.select();
  }
  function input(event){
   if(applying||dialog||!available()||event.isComposing)return;
   if(event.type==='change'||/^socab[oó]n$/i.test(clean(location.value)))location.value=correctPlace(location.value);
   const value=clean(location.value);
   edit.hidden=!available()||!parts(value||currentLocation());
   if(/^socav[oó]n$/i.test(value)||(event.type==='change'&&parts(value)))open();
   else if(event.type==='change')previous=location.value;
  }
  edit.onclick=open;
  location.addEventListener('focus',()=>{if(!dialog)previous=location.value;});
  location.addEventListener('input',input);
  location.addEventListener('change',input);
  form.addEventListener('reset',reset);
  form.closest('dialog')?.addEventListener('close',reset);
  update();
  return {update,reset};
 }
 return {split,format,attach,suggestions};
}
if(typeof window!=='undefined')window.SKInspectionLocation=createInspectionLocation();
if(typeof module==='object'&&module.exports)module.exports=createInspectionLocation();
