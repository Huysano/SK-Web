// La ficha y el historial comparten ubicacion. La revista la desglosa solo al capturar o corregir.
function createInspectionLocation(){
 'use strict';
 const clean=value=>String(value??'').trim();
 const fold=value=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function split(value){
  const match=/^socav[oó]n(?:\s*[,·]\s*(.+))?$/i.exec(clean(value));
  if(!match)return null;
  const tail=clean(match[1]);
  const level=/^nivel\s+(\d+)(?:\s*[,·]\s*(.+))?$/i.exec(tail);
  return {nivel:level?.[1]||'',corteLugar:level?clean(level[2]):tail};
 }
 function format(nivel,corteLugar){
  const level=clean(nivel),place=clean(corteLugar);
  if(level&&!/^\d+$/.test(level))throw new Error('En Nivel ingresa solo números.');
  const cut=/^\d+[a-z]*$/i.test(place)?'Corte '+place:place;
  return ['Socavón',level&&'Nivel '+level,cut].filter(Boolean).join(', ');
 }
 function attach(form,{currentLocation=()=>'',originalLocation=''}={}){
  const {ubicacion:location,descripcion}=form.elements;
  const group=document.createElement('div');
  group.className='novInspectionLocation';
  group.innerHTML=`
   <label>Nivel<input name="nivel" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="4" title="Ingresa solo números"></label>
   <div class="novRoleField">
    <label><span>Corte o lugar</span><input name="corteLugar" type="text" autocomplete="off" placeholder="Corte 374"></label>
    <details class="novRoleHelp"><summary class="assetFieldInfo" aria-label="Información sobre corte o lugar"></summary>
     <p>En este campo ingresa el corte o la ubicación específica. Por ejemplo, Plomo nivel 4 o Corte 380w.</p>
    </details>
   </div>`;
  location.closest('label').after(group);
  const level=group.querySelector('[name="nivel"]'),place=group.querySelector('[name="corteLugar"]');
  const help=group.querySelector('details');
  let source=null,initial=null;
  function reset(){
   source=initial=null;
   level.value=place.value='';
   level.disabled=place.disabled=group.hidden=true;
   help.open=false;
  }
  function update(event){
   const explicit=clean(location.value);
   const raw=explicit||clean(currentLocation());
   const parts=!location.disabled&&!location.readOnly&&fold(descripcion.value)==='revista fisica'&&split(raw);
   if(!parts){reset();return;}
   // Conservar el borrador aunque una sincronización vuelva a cargar las opciones.
   if(source!==explicit){
    source=explicit;initial={...parts,raw};
    level.value=parts.nivel;place.value=parts.corteLugar;
   }
   if(explicit&&event?.type!=='input')location.value=source='Socavón';
   level.disabled=place.disabled=group.hidden=false;
  }
  function write(data){
   if(group.hidden)return;
   const {nivel,corteLugar}=data;
   delete data.nivel;delete data.corteLugar;
   if(nivel===initial.nivel&&corteLugar===initial.corteLugar){
    // «Sin cambio» no debe sobrescribir una ubicación posterior al sincronizar.
    if(!source)return;
    // Al corregir otro dato de una revista histórica, respetar el formato anterior.
    if(initial.raw===originalLocation){data.ubicacion=originalLocation;return;}
   }
   data.ubicacion=format(nivel,corteLugar);
  }
  level.addEventListener('beforeinput',event=>{
   if(event.data&&/\D/.test(event.data))event.preventDefault();
  });
  location.addEventListener('input',update);
  location.addEventListener('change',update);
  form.addEventListener('reset',reset);
  update();
  return {update,reset,write};
 }
 return {split,format,attach};
}
if(typeof window!=='undefined')window.SKInspectionLocation=createInspectionLocation();
if(typeof module==='object'&&module.exports)module.exports=createInspectionLocation();
