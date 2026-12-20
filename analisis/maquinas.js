'use strict';
window.crearMaquinasSK=({$,el,n,fold,match,ord,day,button,row,tabla,vacio,stat,dos,mostrarDetalle})=>{
 let estado=null,seleccion='',dialogo=null;
 const valor=v=>String(v??'').trim();
 const junto=(...v)=>v.filter(Boolean).join(' · ');
 const plural=(v,uno,varios)=>n(v)+' '+(v===1?uno:varios);
 const registros=a=>plural(a.length,'registro','registros');
 const suma=a=>a.reduce((v,r)=>v+r.quantity,0);
 const periodo=(inicio,fin)=>inicio&&fin?day(inicio)+' – '+day(fin):inicio?'Desde '+day(inicio):fin?'Hasta '+day(fin):'Todo el histórico';
 const dentro=(r,a,b)=>(!a&&!b)||!!r.date&&(!a||r.date.slice(0,10)>=a)&&(!b||r.date.slice(0,10)<=b);
 const fichaId=a=>valor(a.assetId);
 const unidad=u=>['unidad','unidades','u','un','und','unds'].includes(fold(u))?'un':fold(u);
 const ref=r=>r.itemId?'i:'+r.itemId:JSON.stringify([r.origin,r.partNumber,r.partName,r.partNumber?'':r.id]);
 const identificada=r=>!!(r.itemId||r.partNumber);
 const turno=s=>({D:'Día',T:'Tarde',S:'Serena'})[s]||s||'Sin turno';
 const datosMaquina=(id,a)=>{
  if(!a)return {id,nombre:'Equipo sin ficha',extra:'ID '+id,busca:fold(id+' Equipo sin ficha')};
  const nro=a.number?'#'+a.number:'';
  const nombre=[a.clase,nro,a.brand].filter(Boolean).join(' ')||'Equipo sin nombre';
  const extra=junto(a.serial?'Serial '+a.serial:'',a.owner,!nro&&!a.brand&&!a.serial?'ID '+id:'');
  return {id,nombre,extra,busca:fold([nombre,extra,id,a.mine,a.location,a.area,a.state].join(' '))};
 };
 function agrupar(datos,filas,chosen){
  const catalogo=new Map((datos.items||[]).map(t=>[t.itemId,t]));
  const equipos=new Map((datos.equipment||[]).filter(fichaId).map(a=>[fichaId(a),a]));
  const posicion=new Map(Array.from(equipos.keys(),(id,i)=>[id,i]));
  const porEquipo=new Map(),sinId=[],unidades=new Set();
  for(const r of filas){
   const id=fichaId(r);
   unidades.add(unidad(chosen?.unit||catalogo.get(r.itemId)?.unit));
   if(!id){sinId.push(r);continue;}
   if(!porEquipo.has(id))porEquipo.set(id,{...datosMaquina(id,equipos.get(id)),ordenSK:posicion.get(id)??equipos.size,cant:0,veces:0,ultima:'',partes:new Set()});
   const g=porEquipo.get(id);
   g.cant+=r.quantity;g.veces++;if(identificada(r))g.partes.add(ref(r));
   if(r.date>g.ultima)g.ultima=r.date;
  }
  // Entre referencias diferentes solo se comparan cantidades cuando la unidad se conoce y coincide.
  const compatible=!!chosen||unidades.size===1&&!unidades.has('');
  return {grupos:Array.from(porEquipo.values()),sinId,compatible};
 }
 function desglosar(destino,id,{datos,inicio='',fin='',chosen}){
  destino.replaceChildren();
  if(!id)return vacio(destino,'No se guardó el identificador de esta máquina.');
  if(datos.consumptionError||!Array.isArray(datos.consumptions))return vacio(destino,datos.consumptionError||'Producción no devolvió los consumos.');
  if(inicio&&fin&&inicio>fin)return vacio(destino,'Revisa el intervalo de fechas.');
  // La consulta de un equipo abarca todos sus repuestos, incluidos los que no tienen vínculo al catálogo.
  const filas=datos.consumptions.filter(r=>fichaId(r)===id&&dentro(r,inicio,fin)).sort((a,b)=>b.date.localeCompare(a.date));
  if(!filas.length)return vacio(destino,'Este equipo no tiene consumos registrados en el período.');
  const catalogo=new Map((datos.items||[]).map(t=>[t.itemId,t]));
  const refs=new Map();
  for(const r of filas){
   const k=ref(r);
   if(!refs.has(k))refs.set(k,[]);
   refs.get(k).push(r);
  }
  const grupos=[...refs.values()];
  const preferido=g=>!!chosen?.itemId&&g[0].itemId===chosen.itemId;
  grupos.sort((a,b)=>Number(preferido(b))-Number(preferido(a))||b[0].date.localeCompare(a[0].date));
  const titulo=el('div',undefined,'mq-resumen');
  titulo.append(el('span',junto('Todos los repuestos',registros(filas))),el('small',periodo(inicio,fin)));
  destino.append(titulo);
  for(const [i,g] of grupos.entries()){
   const r=g[0],item=catalogo.get(r.itemId);
   const num=r.partNumber||item?.partNumber||item?.partCode;
   const nombre=item?.itemName||r.partName||'Sin nombre de repuesto';
   const head=el('summary'),grupo=el('details',undefined,'mq-parte');
   const sub=junto(r.origin,registros(g),!r.itemId?'Sin vínculo al catálogo':'');
   grupo.open=i===0;
   head.append(dos((num?'#'+num+' · ':'')+nombre,sub),el('b',[n(suma(g)),item?.unit].filter(Boolean).join(' ')));
   grupo.append(head);
   for(const mov of g){
    const linea=el('div',undefined,'mq-linea');
    linea.append(dos(day(mov.date),turno(mov.shift)),
     dos('Mecánico · '+(mov.mechanic||'Sin dato'),'Registró · '+(mov.operator||'Sin dato')),
     el('b',n(mov.quantity)));
    grupo.append(linea);
   }
   destino.append(grupo);
  }
 }
 function ficha(assetId,ctx=estado){
  const id=valor(assetId);
  if(!ctx?.datos)return;
  cerrarFicha();
  const equipo=datosMaquina(id,(ctx.datos.equipment||[]).find(a=>fichaId(a)===id));
  const d=el('dialog',undefined,'mq-dialogo'),cab=el('div',undefined,'detalle-cabecera'),titulo=el('div');
  const contenido=el('div',undefined,'mq-contenido');
  titulo.append(el('div','PRODUCCIÓN · CONSUMOS','ceja'),el('h2',equipo.nombre),el('small',equipo.extra));
  cab.append(titulo,button('Cerrar',()=>d.close()));
  d.append(cab,contenido);d.setAttribute('aria-label','Consumos de '+equipo.nombre);
  d.addEventListener('close',()=>{if(dialogo===d)dialogo=null;d.remove();});
  desglosar(contenido,id,ctx);document.body.append(d);dialogo=d;d.showModal();
 }
 function cerrarFicha(){
  if(dialogo){const d=dialogo;dialogo=null;d.close();d.remove();}
 }
 function abrir(id){
  if(!estado)return;
  const g=estado.grupos.find(x=>x.id===id);
  if(!g)return volver();
  seleccion=id;
  $('nivelR').textContent='PRODUCCIÓN · CONSUMOS DE LA MÁQUINA';
  $('descR').textContent=g.nombre;
  $('volverR').hidden=false;$('ordenR').parentElement.hidden=true;
  $('pieR').textContent=junto(g.extra,'Abre cada repuesto para ver sus consumos.');
  const target=$('listaR');target.dataset.maquinas='detalle';target.scrollTop=0;
  desglosar(target,id,estado);
 }
 function volver(){
  seleccion='';filtrar();
 }
 function filtrar(){
  if(!estado)return;
  if(seleccion)return abrir(seleccion);
  const {grupos,chosen,sinId,compatible,error,filas}=estado;
  const target=$('listaR'),orden=$('ordenR').value;
  target.dataset.maquinas='lista';target.scrollTop=0;
  $('nivelR').textContent='PRODUCCIÓN · CONSUMOS POR MÁQUINA';
  $('descR').textContent=chosen?.itemName||'Repuestos de la carpeta';
  $('volverR').hidden=true;$('ordenR').parentElement.hidden=false;
  $('pieR').textContent='';
  if(error)return vacio(target,error);
  const valorOrden=g=>orden==='registros'?g.veces:compatible?g.cant:g.veces;
  const visibles=grupos.slice().sort((a,b)=>
   (orden==='nombre'?a.ordenSK-b.ordenSK:orden==='fecha'?b.ultima.localeCompare(a.ultima):valorOrden(b)-valorOrden(a))||
   ord.compare(a.nombre,b.nombre)||ord.compare(a.extra,b.extra)||ord.compare(a.id,b.id));
  const nota=sinId.length?registros(sinId)+' sin identificar la máquina'+(compatible?' ('+n(suma(sinId))+' en total)':''):'';
  $('pieR').textContent=junto(n(visibles.length)+' de '+plural(grupos.length,'máquina','máquinas'),nota,visibles.length?'Elige una para ver todos sus repuestos.':'');
  if(!visibles.length){
   return vacio(target,!filas.length?'No hay consumos en este período.':!grupos.length?'Los consumos no indican la máquina.':'Ninguna máquina coincide con la búsqueda.');
  }
  const t=tabla(target,['Máquina',compatible?'Consumido':'Registros',compatible?'Registros':'Repuestos','Último consumo']);
  const medida=g=>compatible?g.cant:g.veces;
  const max=grupos.reduce((m,g)=>Math.max(m,medida(g)),0);
  for(const g of visibles){
   const ver=()=>abrir(g.id),bar=el('progress'),c=el('strong',n(medida(g)));
   bar.max=max;bar.value=medida(g);bar.setAttribute('aria-hidden','true');c.append(bar);
   const tr=row(t,[dos(g.nombre,g.extra,ver),c,n(compatible?g.veces:g.partes.size),day(g.ultima)],ver);
   if(medida(g)===max)tr.classList.add('lider');
  }
 }
 function mostrar({datos,chosen,filas,inicio='',fin=''}){
  const error=datos.consumptionError||(!Array.isArray(datos.consumptions)||!Array.isArray(filas)?'Producción no devolvió el histórico de consumos.':'');
  if(error)filas=[];
  const {grupos,sinId,compatible}=agrupar(datos,filas,chosen);
  const previo=$('ordenR').value;
  const opciones=[...(compatible?[['Más consumo','cantidad']]:[]),['Más registros','registros'],['Más reciente','fecha'],['Máquina','nombre']];
  $('ordenR').replaceChildren(...opciones.map(([t,v])=>new Option(t,v)));
  $('ordenR').value=estado&&opciones.some(o=>o[1]===previo)?previo:opciones[0][1];
  estado={datos,chosen,filas,inicio,fin,grupos,sinId,compatible,error};
  $('ordenR').setAttribute('aria-label','Ordenar máquinas');
  $('volverR').textContent='Volver a máquinas';
  $('indicadores').replaceChildren();
  const ir=()=>{$('ordenR').value=opciones[0][1];volver();$('ordenR').focus();};
  const entrar=error?null:ir;
  const falta=error?'Sin datos':'Producción';
  if(chosen){
   mostrarDetalle({chosen,filas,grupos,tipo:'Máquinas',error,repuesto:true,ir,contexto:'Consumos de Producción',abrir:g=>abrir(g.id)});
  }else{
   const vinculadas=filas.filter(identificada);
   stat('Repuestos usados',error?'—':n(new Set(vinculadas.map(ref)).size),!error&&vinculadas.length!==filas.length?'Con referencia identificada':falta,null,'stock');
   stat(compatible?'Consumido':'Consumos',error?'—':n(compatible?suma(filas):filas.length),error?falta:compatible?junto('Producción',registros(filas)):'Registros de Producción',entrar,'entrega');
   stat('Máquinas',error?'—':n(grupos.length),error?falta:sinId.length?registros(sinId)+' sin máquina':'Con consumos',entrar);
   const max=grupos.reduce((m,g)=>Math.max(m,compatible?g.cant:g.veces),0);
   const lideres=grupos.filter(g=>(compatible?g.cant:g.veces)===max);
   const etiqueta=lideres.length===1?lideres[0].nombre:lideres.length?n(lideres.length)+' máquinas empatadas':'Sin máquina identificada';
   stat(sinId.length?'Máximo identificado':compatible?'Mayor consumo':'Más registros',lideres.length?n(max):'—',error?falta:!filas.length?'Sin consumos':etiqueta,entrar,'mayor');
  }
  if(error||!grupos.some(g=>g.id===seleccion))seleccion='';
  filtrar();
 }
 function limpiar(){
  cerrarFicha();
  if(!estado)return;
  estado=null;seleccion='';
  delete $('listaR').dataset.maquinas;
  $('listaR').replaceChildren();$('indicadores').replaceChildren();$('pieR').textContent='';
  $('nivelR').textContent='';$('descR').textContent='';
  $('ordenR').setAttribute('aria-label','Ordenar personas');$('ordenR').replaceChildren();delete $('ordenR').dataset.sel;
  $('volverR').textContent='Volver a personas';$('volverR').hidden=true;
 }
 return {mostrar,limpiar,volver,filtrar,ficha};
};
