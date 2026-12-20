'use strict';
// Se conservan solo los anchos. La clave identifica el listado por sus títulos,
// sin incluir el texto de la búsqueda, datos de filas ni la dirección del usuario.
(()=>{
 const escritorio=matchMedia('(min-width:941px)');
 const memoria=new Map();
 const maximo=1600;
 const acotar=(v,min)=>Math.max(min,Math.min(maximo,Math.round(v)));
 const nombre=th=>th.textContent.replace(/[↑↓]/g,'').trim();
 function cargar(clave,minimos){
  try{
   const valor=memoria.get(clave)||JSON.parse(localStorage.getItem(clave));
   if(Array.isArray(valor)&&valor.length===minimos.length&&valor.every((v,i)=>Number.isFinite(v)&&v>=minimos[i]&&v<=maximo))return valor.slice();
  }catch{}
 }
 function guardar(clave,anchos){
  if(anchos)memoria.set(clave,anchos.slice());else memoria.delete(clave);
  try{
   if(anchos)localStorage.setItem(clave,JSON.stringify(anchos));
   else localStorage.removeItem(clave);
  }catch{} // En navegación restringida funciona durante la sesión.
 }
 function quitarAnchos(tabla){
  tabla.querySelector(':scope>colgroup.anchosSK')?.remove();
  tabla.classList.remove('ajustadaSK');
  tabla.style.removeProperty('width');
 }
 function preparar(tabla){
  const cabecera=tabla.tHead?.rows[0];
  if(!escritorio.matches||!cabecera||cabecera.querySelector('.divisorSK'))return;
  const celdas=Array.from(cabecera.cells),titulos=celdas.map(nombre);
  const clave='sk.analisis.columnas.v1.'+JSON.stringify(titulos);
  const minimos=titulos.map(x=>x==='#'?40:56);
  const medidas=()=>celdas.map((c,i)=>acotar(c.getBoundingClientRect().width,minimos[i]));
  let cols=null;
  function aplicar(anchos){
   if(!cols){
    const grupo=document.createElement('colgroup');
    grupo.className='anchosSK';
    cols=celdas.map(()=>grupo.appendChild(document.createElement('col')));
    tabla.prepend(grupo);tabla.classList.add('ajustadaSK');
   }
   tabla.style.width=anchos.reduce((s,x)=>s+x,0)+'px';
   anchos.forEach((ancho,i)=>{
    cols[i].style.width=ancho+'px';
    controles[i].setAttribute('aria-valuenow',ancho);
   });
  }
  function ajustar(i){
   const anchos=medidas(),contenedor=tabla.parentNode,x=contenedor.scrollLeft,y=contenedor.scrollTop;
   // Con el diseño automático el navegador mide fuente, bordes, iconos y
   // botones de todas las filas visibles, incluso cuando antes se dividían.
   tabla.classList.add('medirSK');
   anchos[i]=acotar(Math.ceil(celdas[i].getBoundingClientRect().width)+3,minimos[i]);
   tabla.classList.remove('medirSK');
   aplicar(anchos);guardar(clave,anchos);contenedor.scrollLeft=x;contenedor.scrollTop=y;
  }
  function restablecer(){
   guardar(clave,null);quitarAnchos(tabla);cols=null;
   medidas().forEach((v,i)=>controles[i].setAttribute('aria-valuenow',v));
  }
  const controles=celdas.map((th,i)=>{
   const h=document.createElement('span');
   h.className='divisorSK';h.tabIndex=0;
   h.setAttribute('role','separator');h.setAttribute('aria-orientation','vertical');
   h.setAttribute('aria-label','Ancho de '+titulos[i]);
   h.setAttribute('aria-valuemin',minimos[i]);h.setAttribute('aria-valuemax',maximo);
   h.title='Arrastra para cambiar el ancho. Doble clic para ajustar al contenido. Mayús + doble clic para restablecer la tabla.';
   h.onfocus=()=>h.setAttribute('aria-valuenow',medidas()[i]);
   h.onclick=e=>{e.stopPropagation();e.preventDefault();};
   h.ondblclick=e=>{e.stopPropagation();e.preventDefault();if(e.shiftKey)restablecer();else ajustar(i);};
   h.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Enter','Home'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(e.key==='Home')return restablecer();
    if(e.key==='Enter')return ajustar(i);
    const anchos=medidas();
    anchos[i]=acotar(anchos[i]+(e.shiftKey?1:10)*(e.key==='ArrowLeft'?-1:1),minimos[i]);
    aplicar(anchos);guardar(clave,anchos);
   };
   h.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    e.preventDefault();e.stopPropagation();
    const iniciales=medidas(),anchos=iniciales.slice(),id=e.pointerId,x=e.clientX;
    const anterior=!!cols;
    let cambio=false;
    h.setPointerCapture(id);
    h.classList.add('arrastrandoSK');
    document.documentElement.classList.add('ajustandoSK');
    const mover=ev=>{
     if(ev.pointerId!==id)return;
     const delta=ev.clientX-x;
     if(!cambio&&Math.abs(delta)<2)return;
     cambio=true;
     anchos[i]=acotar(iniciales[i]+delta,minimos[i]);aplicar(anchos);
    };
    const terminar=cancelar=>{
     h.onpointermove=h.onpointerup=h.onpointercancel=null;
     document.removeEventListener('lostpointercapture',perderCaptura,true);
     document.removeEventListener('keydown',tecla,true);
     window.removeEventListener('blur',abortar);
     if(h.hasPointerCapture(id))h.releasePointerCapture(id);
     document.documentElement.classList.remove('ajustandoSK');
     h.classList.remove('arrastrandoSK');
     if(!cambio||!h.isConnected)return;
     if(!cancelar)guardar(clave,anchos);
     else if(anterior)aplicar(iniciales);
     else{quitarAnchos(tabla);cols=null;}
    };
    const abortar=()=>terminar(true);
    // Si el filtro o el modo móvil retira el encabezado, el evento llega al documento.
    const perderCaptura=ev=>{if(ev.pointerId===id)abortar();};
    const tecla=ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();abortar();}};
    h.onpointermove=mover;
    h.onpointerup=ev=>{if(ev.pointerId===id){mover(ev);terminar(false);}};
    h.onpointercancel=abortar;
    document.addEventListener('lostpointercapture',perderCaptura,true);
    document.addEventListener('keydown',tecla,true);
    window.addEventListener('blur',abortar);
   };
   th.append(h);return h;
  });
  const anchos=cargar(clave,minimos);
  if(anchos)aplicar(anchos);
 }
 window.prepararColumnasSK=preparar;
 function cambiarVista(){
  for(const tabla of document.querySelectorAll('table')){
   if(escritorio.matches)preparar(tabla);
   else{
    tabla.tHead?.querySelectorAll('.divisorSK').forEach(x=>x.remove());
    quitarAnchos(tabla);
   }
  }
 }
 escritorio.addEventListener('change',cambiarVista);
 cambiarVista();
})();
