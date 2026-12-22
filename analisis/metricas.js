'use strict';
window.crearMetricasSK=()=>{
 const formato=new Intl.NumberFormat('es-CO',{maximumFractionDigits:8});
 const n=x=>formato.format(x);
 const texto=x=>String(x??'').trim();
 const clave=x=>texto(x).toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
 const unidad=x=>({unidad:'un',unidades:'un',und:'un',unds:'un',u:'un',pares:'par',metros:'m',metro:'m'})[clave(x)]||clave(x);
 const fecha=d=>d?d.slice(0,10).split('-').reverse().join('/'):'Sin fecha';
 const sitios={all:'Mina Sandra K.',central:'Plaza Blending',production:'Producción',obras:'Sostenimiento',desmin:'DESMIN',selectivos:'Selectivos'};
 const tipos={income:'Ingreso',transfer_in:'Traslado recibido',return:'Devolución',initial:'Saldo inicial','warehouse-return':'Devolución a bodega'};
 const etiquetas=['Trajo reposición','No trajo','Primera entrega','Sin dato'];
 const {clasificar:indice,agrupar}=window.reposicionSK;
 const nodo=(tag,valor,clase)=>{
  const e=document.createElement(tag);
  if(valor!==undefined)e.textContent=valor;
  if(clase)e.className=clase;
  return e;
 };
 const span=(valor,clase)=>nodo('span',valor,clase);
 function crear(host,clase,titulo,antes){
  const b=nodo('button',undefined,'metricaSK '+clase);
  b.type='button';
  b.setAttribute('aria-haspopup','dialog');
  const cab=span(titulo,'met-titulo'),contenido=span(undefined,'met-cuerpo');
  b.append(cab,contenido);
  const referencia=antes&&host.querySelector(antes);
  if(referencia)referencia.before(b);else host.append(b);
  return {b,cab,contenido};
 }
 const porFecha=(a,b)=>texto(b.date).localeCompare(texto(a.date));
 const criterio=(r,q)=>{
  if(!r||r.warehouse!==q.warehouse&&q.warehouse!=='all')return false;
  const d=texto(r.date).slice(0,10);
  return (!q.from&&!q.to||/^\d{4}-\d\d-\d\d$/.test(d)&&(!q.from||d>=q.from)&&(!q.to||d<=q.to))&&
   (r.itemId&&q.itemId?r.itemId===q.itemId:!!q.itemName&&clave(r.itemName)===clave(q.itemName));
 };
 function ingresos(datos,detalle,q,chosen){
  const origen=Array.isArray(datos.incomes)?datos:detalle;
  if(!Array.isArray(origen?.incomes))return {aviso:origen?.incomeNotice||datos.incomeNotice||'No se pudo consultar el histórico de ingresos.'};
  const filas=[],unidades=new Set(),avisos=new Set();
  if(origen.incomeNotice)avisos.add(origen.incomeNotice);
  let medida=chosen.unit||'',suma=0;
  for(const r of origen.incomes){
   if(!criterio(r,q)||q.warehouse==='all'&&r.kind==='transfer_in')continue;
   if(!Number.isFinite(r.quantity)||r.quantity<=0){avisos.add('Hay ingresos sin cantidad válida.');continue;}
   if(!medida)medida=r.unit||'';
   if(r.unit)unidades.add(unidad(r.unit));
   suma+=r.quantity;filas.push(r);
  }
  if(medida)unidades.add(unidad(medida));
  if(unidades.size>1)avisos.add('Hay distintas unidades de medida. Consulta cada ingreso por separado.');
  if(avisos.size&&!filas.length)return {aviso:[...avisos].join(' ')};
  return {filas:filas.sort(porFecha),total:unidades.size>1?null:suma,medida,aviso:[...avisos].join(' ')};
 }
 function reposiciones(datos,detalle,q,filas){
  const origen=Array.isArray(filas)&&datos.deliveries!==null?filas:datos.deliveries;
  const registros=Array.isArray(origen)?origen:detalle?.replacements;
  if(!Array.isArray(registros))return {aviso:detalle?.replacementNotice||datos.historyError||'No se pudo consultar el histórico de entregas.'};
  const delArticulo=r=>criterio(r,q);
  const resultado=agrupar(registros.filter(delArticulo),detalle?.replacements?.filter(delArticulo));
  const faltantes=resultado.grupos[3]>0;
  const aviso=[!Array.isArray(origen)||faltantes?detalle?.replacementNotice:'',faltantes?'Hay entregas sin respuesta confirmada.':''].filter(Boolean).join(' ');
  if(aviso&&!resultado.filas.length)return {aviso};
  resultado.filas.sort(porFecha);
  return {...resultado,aviso};
 }
 function explicacion(r){
  if(!r.filas.length)return 'Sin entregas de EPP en el período.';
  if(!r.base)return 'Sin entregas con respuesta «Sí» o «No» en este período.';
  return 'Con reposición · '+r.porcentaje+' ('+n(r.grupos[0])+' de '+n(r.base)+')';
 }
 function adjuntarReposicion(ancla,filas,periodo,q){
  const r=agrupar(filas,periodo?.replacements);
  r.aviso=periodo?.replacementNotice||'';
  const b=nodo('button',undefined,'tasaReposicion');
  b.type='button';b.disabled=!filas.length;
  b.title=explicacion(r)+(r.base?' · Sin reposición · '+r.porcentajeNo+'.':'')+' Se excluyen las primeras entregas y las respuestas sin dato.';
  b.setAttribute('aria-label','Reposición de EPP. '+b.title);
  b.setAttribute('aria-haspopup','dialog');
  if(r.base){
   b.append(span('Con reposición','met-g0'),nodo('b',r.porcentaje),
    span('Sin reposición','met-g1'),span(r.porcentajeNo,'porcentajeNo'));
  }else{
   b.classList.add('sinBase');
   b.append(span('Reposición','met-g3'),nodo('b',r.porcentaje),nodo('small',filas.length?'Sin respuestas válidas':'Sin entregas'));
  }
  b.onclick=()=>{r.filas.sort(porFecha);ver(r,q,true,null);};
  ancla.after(b);
  return {r,boton:b};
 }
 function circulo({grupos,base,porcentaje}){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 64 64');
  svg.setAttribute('aria-hidden','true');
  let offset=0;
  // El arco y el porcentaje central usan la misma base de respuestas válidas.
  for(const [i,cant] of (base?grupos.slice(0,2):[1]).entries()){
   if(!cant)continue;
   const arco=document.createElementNS(ns,'circle');
   for(const [k,v] of Object.entries({cx:32,cy:32,r:27,pathLength:base||1,transform:'rotate(-90 32 32)',class:'met-g'+(base?i:3),'stroke-dasharray':cant+' '+(base||1),'stroke-dashoffset':-offset}))arco.setAttribute(k,v);
   svg.append(arco);offset+=cant;
  }
  const anillo=span(undefined,'met-anillo'),cifra=span(porcentaje,'met-cifra');
  if(porcentaje.length>4)cifra.classList.add('met-extensa');
  cifra.setAttribute('aria-hidden','true');
  anillo.append(svg,cifra);
  const lista=span(undefined,'met-grupos');
  grupos.forEach((valor,i)=>{
   const r=span(undefined,'met-grupo');
   r.append(span('','met-punto met-g'+i),span(etiquetas[i]),nodo('strong',n(valor)));
   lista.append(r);
  });
  return [anillo,lista];
 }
 let modal=null;
 function cerrar(){
  if(!modal)return;
  const d=modal;modal=null;d.close();d.remove();
 }
 function ver(resultado,q,epp,otraVez){
  cerrar();
  const d=nodo('dialog',undefined,'met-detalle'),cab=nodo('div',undefined,'detalle-cabecera');
  const titulo=q.general?'Reposición de EPP':(epp?'Devoluciones EPP':'Ingresos')+' · '+(q.itemName||q.itemId);
  const periodo=q.from&&q.to?fecha(q.from)+' – '+fecha(q.to):q.from?'Desde '+fecha(q.from):q.to?'Hasta '+fecha(q.to):'Todo el período disponible';
  const nombre=nodo('div'),salir=nodo('button','Cerrar');
  nombre.append(nodo('h2',titulo),nodo('small',sitios[q.warehouse]+' · '+periodo));
  salir.type='button';salir.onclick=cerrar;
  cab.append(nombre,salir);d.append(cab);d.setAttribute('aria-label',titulo);
  const {filas,aviso,total,grupos,medida}=resultado;
  if(aviso){
   const p=nodo('p',aviso,'met-aviso');
   if(otraVez){const re=nodo('button','Reintentar');re.type='button';re.onclick=()=>{cerrar();otraVez();};p.append(re);}
   d.append(p);
  }
  if(epp){
   if(filas)d.append(nodo('p',explicacion(resultado),'met-porcentaje'));
   d.append(nodo('p','El porcentaje indica en cuántas entregas el funcionario trajo el mismo elemento usado al recibir el nuevo. Se cuenta cada artículo con respuesta «Sí» o «No» una vez por entrega. Las primeras entregas y los registros sin dato quedan fuera del cálculo.'));
  }
  else if(q.warehouse==='all')d.append(nodo('p','El total de la mina excluye traslados internos entre bodegas.'));
  if(filas){
   const resumen=epp?etiquetas.map((s,i)=>s+' · '+n(grupos[i])).join('     '):total===null?'Unidades distintas':(aviso?'Subtotal':'Total')+' · '+n(total)+' '+medida;
   d.append(nodo('p',resumen,'met-total'));
   if(filas.length){
    const tabla=nodo('table'),tr=tabla.createTHead().insertRow(),body=tabla.createTBody();
    for(const etiqueta of ['Fecha','Bodega',...(q.general?['EPP']:[]),epp?'Funcionario':'Movimiento',epp?'Reposición':'Cantidad'])tr.append(nodo('th',etiqueta));
    const cont=nodo('div',undefined,'met-tabla');
    cont.append(tabla);d.append(cont);window.prepararColumnasSK(tabla);
    let pos=0;
    const mas=nodo('button','Cargar más registros','met-mas');
    function cargar(){
     for(const r of filas.slice(pos,pos+80)){
      const c=body.insertRow();
      for(const v of [fecha(r.date),sitios[r.warehouse]||'—',...(q.general?[r.itemName||'—']:[]),epp?r.person||'—':tipos[r.kind]||r.kind||'Ingreso',epp?etiquetas[r.estado]:n(r.quantity)+' '+(r.unit||medida)])c.insertCell().textContent=v;
     }
     pos+=80;
     if(pos>=filas.length)mas.remove();
    }
    mas.type='button';mas.onclick=cargar;cont.append(mas);cargar();
   }
  }
  d.addEventListener('close',()=>{d.remove();if(modal===d)modal=null;});
  document.body.append(d);modal=d;d.showModal();
 }
 function dibujar(card,r,q,epp,otraVez){
  const {b,cab,contenido}=card;
  b.disabled=!r;b.setAttribute('aria-busy',String(!r));
  b.classList.toggle('met-parcial',!!r?.aviso);
  b.title=r?.aviso||(epp?'Ver entregas y reposición del EPP':'Ver ingresos del período');
  b.onclick=r?()=>ver(r,q,epp,otraVez):null;
  if(!r){contenido.replaceChildren(span('Consultando…','met-msg'));return;}
  if(!r.filas){contenido.replaceChildren(span('Sin confirmar','met-msg'),nodo('small','Ver motivo'));return;}
  if(epp){
   if(!r.filas.length){contenido.replaceChildren(span('Sin entregas en el período','met-msg'));return;}
   b.title=explicacion(r)+' Ver las entregas y sus respuestas.';
   b.setAttribute('aria-label','Devoluciones EPP. '+explicacion(r));
   contenido.replaceChildren(...circulo(r));
  }else{
   cab.textContent=r.aviso?'Ingresos · Parcial':'Ingresos';
   const cantidad=span(undefined,'met-cantidad');
   cantidad.append(nodo('strong',r.total===null?'—':n(r.total)),span(r.total===null?'':r.medida));
   const pie=r.total===null?'Unidades distintas':r.filas.length?n(r.filas.length)+(r.filas.length===1?' registro':' registros')+' en el período':r.aviso?'Falta información':'Sin ingresos en el período';
   contenido.replaceChildren(cantidad,nodo('small',pie));
  }
 }
 let ticket=0,espera,tarjetas=[],enCurso=false,pendiente=null;
 const memoria=new WeakMap();
 function limpiar(){
  ticket++;clearTimeout(espera);pendiente=null;cerrar();
  for(const t of tarjetas)t.b.remove();
  tarjetas=[];
 }
 async function solicitar(){
  if(enCurso||!pendiente)return;
  const tarea=pendiente;pendiente=null;enCurso=true;
  try{
   const detalle=await window.analisis.detalle(tarea.q);
   if(tarea.turno===ticket)tarea.fin(detalle);
  }catch{
   if(tarea.turno===ticket)tarea.fin(null);
  }finally{enCurso=false;if(pendiente)void solicitar();}
 }
 function pintar(args){
  limpiar();
  const {host,datos,chosen,inicio='',fin='',filas}=args;
  if(!host||!datos||!chosen)return;
  const turno=ticket;
  const q={warehouse:datos.warehouse,itemId:chosen.itemId||'',itemName:chosen.itemName||'',from:inicio,to:fin,epp:!!chosen.epp&&!chosen.fixed};
  const key=JSON.stringify(q),api=typeof window.analisis?.detalle==='function';
  const almacen=memoria.get(datos);
  const local=Array.isArray(datos.incomes);
  const eppLocal=Array.isArray(datos.deliveries)&&!(filas||datos.deliveries).some(r=>criterio(r,q)&&indice(r.bringsReplacement)===3);
  const consultar=api&&!!(q.itemId||q.itemName)&&(!local||q.epp&&!eppLocal);
  const entrada=crear(host,'ingresosSK','Ingresos','.indicador.entrega.articulo');
  tarjetas.push(entrada);
  const epp=q.epp?crear(host,'devolucionesSK','Devoluciones EPP'):null;
  if(epp)tarjetas.push(epp);
  const finConsulta=detalle=>{
   if(turno!==ticket)return;
   const reintentar=consultar?()=>pintar(args):null;
   const i=ingresos(datos,detalle,q,chosen);
   const r=epp?reposiciones(datos,detalle,q,filas):null;
   if(detalle&&consultar&&!i.aviso&&!r?.aviso)memoria.set(datos,{key,detalle});
   dibujar(entrada,i,q,false,reintentar);
   if(epp)dibujar(epp,r,q,true,reintentar);
  };
  if(!consultar||almacen?.key===key)return finConsulta(almacen?.key===key?almacen.detalle:null);
  dibujar(entrada,local?ingresos(datos,null,q,chosen):null,q,false,null);
  if(epp)dibujar(epp,eppLocal?reposiciones(datos,null,q,filas):null,q,true,null);
  espera=setTimeout(()=>{if(ticket===turno){pendiente={q,turno,fin:finConsulta};void solicitar();}},180);
 }
 return {pintar,limpiar,adjuntarReposicion};
};
