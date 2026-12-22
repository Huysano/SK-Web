(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 const api=window.analisis;
 const numero=new Intl.NumberFormat('es-CO',{maximumFractionDigits:8});
 const n=v=>numero.format(v);
 let perfil,bodega,result,aplicados,ocupado=false,version=0,modo='resumen',retry;
 const panel=window.crearResumenSK(tipo=>cambiar('equipos',tipo),consultarBodega);
 const comparacion=window.crearComparacionSK();
 let corteComparar=null;
 function modoVista(m,tipo=''){
  modo=m;
  document.querySelector('.recarga').hidden=m==='historico'||m==='comparacion';
  $('historia').hidden=m!=='historico';$('general').hidden=m==='historico'||m==='comparacion';$('comparacion').hidden=m!=='comparacion';$('exportar').hidden=m!=='historico';
  $('titulo').textContent=m==='equipos'?'YT y columnas':m==='comparacion'?'Entregas vs. ingresos · '+(perfil?.bodegas[bodega]||''):perfil?.bodegas[bodega]||'';
  for(const [k,v] of Object.entries({verResumen:'resumen',verComparacion:'comparacion',verHistorico:'historico',verEquipos:'equipos'}))$(k).setAttribute('aria-pressed',String(v===m));
  if(m==='comparacion'){if(corteComparar&&corteComparar.warehouse===bodega)comparacion.mostrar(corteComparar);}
  else {comparacion.ocultar();if(m!=='historico')panel.modo(m,tipo);}
 }
 function cargar(){consultarBodega(bodega);}
 function consultarBodega(elegida,inicio=false){
  if(ocupado||!perfil||!Object.hasOwn(perfil.bodegas,elegida))return;
  void ejecutar(elegida==='all'?'Consultando saldos, entregas y consumos de todas las bodegas…':'Consultando saldos y movimientos de '+perfil.bodegas[elegida]+'…',async()=>{
   const datos=await api.resumen(elegida);
   if(datos.warehouse!==elegida)throw Error('La respuesta no corresponde a la bodega elegida. Vuelve a consultar.');
   return ()=>{
    // Conservar la vista y sus filtros hasta que la nueva consulta haya terminado bien.
    const cambio=elegida!==bodega;
    if(inicio)restablecer();
    corteComparar=datos;
    panel.recibir(datos,perfil.bodegas);
    if(cambio)activarBodega(elegida);
    if(inicio)modoVista('resumen');else if(modo==='comparacion')modoVista(modo);
    aviso();
   };
  },()=>consultarBodega(elegida,inicio));
 }
 function cambiar(m,tipo=''){
  if(!perfil||ocupado||(modo===m&&m!=='equipos'))return;
  retry=null;aviso();modoVista(m,tipo);
  if(m==='historico')buscar();
  else if(!panel.listo())cargar();
 }
 function restablecer(){
  comparacion.limpiar();panel.limpiar();$('filtros').reset();$('tipo').value='';$('limite').value='50';limpiarResultados();
 }
 $('verResumen').onclick=()=>{
  if(!perfil||ocupado)return;
  const inicial=perfil.bodegas.all?'all':'central';
  if(!corteComparar||corteComparar.warehouse!==inicial||bodega!==inicial)return consultarBodega(inicial,true);
  restablecer();aviso();retry=null;modoVista('resumen');panel.recibir(corteComparar,perfil.bodegas);estado();
 };
 $('verComparacion').onclick=()=>cambiar('comparacion');
 $('verHistorico').onclick=()=>cambiar('historico');
 $('verEquipos').onclick=()=>cambiar('equipos');
 $('recargar').onclick=cargar;
 $('reintento').onclick=()=>{if(!ocupado&&retry)retry();};
 api.alReintentar(()=>{
  if(!ocupado)return;
  if(perfil)aviso('SK Web tardó en responder. Reintentando la consulta…');
  else $('ingresar').textContent='Reintentando la verificación…';
 });
 function bloquearIngreso(bloqueado){
  for(const campo of ['usuario','clave','ingresar'])$(campo).disabled=bloqueado;
  $('login').setAttribute('aria-busy',String(bloqueado));
  $('ingresar').textContent=bloqueado?'Verificando…':'Ingresar';
 }
 const nodo=(tag,valor)=>{
  const el=document.createElement(tag);
  if(valor!==undefined)el.textContent=valor;
  return el;
 };
 const filtros=()=>({warehouse:bodega,series:$('tipo').value,from:$('desde').value,to:$('hasta').value,search:$('buscar').value.trim(),limit:Number($('limite').value)});
 const mensaje=e=>String(e?.message||'No fue posible completar la operación.').replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'').slice(0,380);
 function aviso(m='',error=false){
  $('avisoPanel').hidden=!m;$('reintento').hidden=!(error&&retry);
  $('aviso').textContent=m;$('aviso').hidden=!m;$('aviso').classList.toggle('error',error);
 }
 function estado(){
  $('saldosR').inert=ocupado;
  $('saldosR').setAttribute('aria-busy',String(ocupado));
  const actualizado=Boolean(result)&&aplicados===JSON.stringify(filtros());
  for(const el of document.querySelectorAll('#filtros input,#filtros select,#filtros button,#bodegas button,#limite,#paginas button,#recargar'))el.disabled=ocupado;
  $('exportar').disabled=ocupado||!actualizado||!result?.total;
  $('anterior').disabled=ocupado||!actualizado||!result?.offset;
  $('siguiente').disabled=ocupado||!actualizado||!result?.hasMore;
  $('consultar').textContent=result&&actualizado?'Actualizar':'Consultar';
  if(modo==='historico'&&!ocupado&&result&&!actualizado&&!$('aviso').classList.contains('error'))aviso('Pulsa Consultar para aplicar los filtros y actualizar los resultados.');
 }
 function cerrarDetalle(){
  $('detalle').close();$('campos').replaceChildren();$('registro').textContent='';
 }
 function limpiarResultados(){
  result=null;aplicados='';$('cobertura').hidden=true;$('cobertura').textContent='';$('filas').replaceChildren();$('tabla').hidden=true;
  $('total').textContent='Movimientos';$('archivo').textContent='';$('rango').textContent='';$('pagina').textContent='Página 1';
  $('vacio').hidden=false;$('mensaje').textContent='Consulta el histórico';$('explicacion').textContent='Elige los filtros que necesites y pulsa Consultar.';
  cerrarDetalle();
 }
 function salir(m=''){
  comparacion.limpiar();corteComparar=null;
  version++;perfil=null;panel.limpiar();retry=null;bodega='';ocupado=false;
  $('panel').hidden=true;$('acceso').hidden=false;
  $('nombre').textContent='';$('rol').textContent='';$('titulo').textContent='';
  $('bodegas').replaceChildren();$('tipo').replaceChildren();$('filtros').reset();$('limite').value='50';
  limpiarResultados();aviso();
  $('login').reset();bloquearIngreso(false);
  $('error').textContent=m;$('error').hidden=!m;$('usuario').focus();
 }
 function mostrarDetalle(r){
  if(!perfil||!r)return;
  $('registro').textContent=r.serie;
  const grupos=[['Bodega',r.bodega||result.bodega],['Estado',r.estado||'Sin información'],...r.campos];
  const vista=document.createDocumentFragment();for(const [k,v] of grupos)vista.append(nodo('dt',k),nodo('dd',v));$('campos').replaceChildren(vista);
  $('detalle').showModal();$('detalle').scrollTop=0;
 }
 function pintar(){
  const r=result;
  const falta=r.missingWarehouses||[];
  $('cobertura').hidden=!falta.length;$('cobertura').textContent=falta.length?'Se muestran los movimientos disponibles. Sin archivo en '+falta.join(', ')+'.':'';
  $('total').textContent=n(r.total)+(r.total===1?' registro':' registros');
  $('archivo').textContent=r.archivo?'Último archivo · '+r.archivo:'';
  $('rango').textContent=r.total?n(r.offset+1)+' – '+n(r.offset+r.rows.length)+' de '+n(r.total):'';
  $('pagina').textContent='Página '+n(Math.floor(r.offset/r.limit)+1)+' de '+n(Math.max(1,Math.ceil(r.total/r.limit)));
  $('vacio').hidden=Boolean(r.total);$('tabla').hidden=!r.total;
  $('mensaje').textContent='Sin resultados';$('explicacion').textContent='SK Web no devolvió registros con estos filtros. Puedes cambiar el rango de fechas o el tipo de registro.';
  $('filas').replaceChildren(...r.rows.map(row=>{
   const tr=nodo('tr'),fecha=nodo('td',row.fecha.slice(0,10)||'—'),tipo=nodo('td',row.serie);
   if(row.fecha.length>10)fecha.append(nodo('small',row.fecha.slice(11)));
   if(row.movimiento&&row.movimiento!==row.serie)tipo.append(nodo('small',row.movimiento));
   const cantidad=nodo('td',row.cantidad===null?'—':n(row.cantidad));
   if(row.unidad)cantidad.append(nodo('small',row.unidad));
   const ver=nodo('button','Ver'),detalle=nodo('td');
   ver.setAttribute('aria-label','Ver detalle de '+(row.elemento||row.serie));
   ver.addEventListener('click',()=>mostrarDetalle(row));detalle.append(ver);
   const origen=nodo('td');const tag=nodo('span',row.bodega||r.bodega);tag.className='origen';origen.append(tag);
   tr.append(fecha,origen,tipo,nodo('td',row.elemento||'—'),nodo('td',row.persona||'—'),cantidad,nodo('td',row.estado||'—'),detalle);
   return tr;
  }));
  $('tabla').scrollTop=0;$('tabla').scrollLeft=0;
 }
 async function ejecutar(texto,trabajo,repetir=null){
  if(!perfil||ocupado)return;
  const id=version;
  retry=repetir;ocupado=true;estado();aviso(texto);
  try{
   const done=await trabajo();
   if(id===version)done();
  }catch(e){
   if(id===version)aviso(mensaje(e),true);
  }finally{
   if(id===version){ocupado=false;estado();}
  }
 }
 function buscar(paso=0){
  if(ocupado||!perfil)return;
  retry=null;const q=filtros();
  if(q.from&&q.to&&q.from>q.to){aviso('La fecha inicial debe ser anterior o igual a la final.',true);return;}
  if(!paso)limpiarResultados();
  void ejecutar('Consultando movimientos en SK Web…',async()=>{
   const data=await (paso?api.mover(paso):api.nueva(q));
   return ()=>{result=data;aplicados=JSON.stringify(q);pintar();aviso();};
  },()=>buscar(paso));
 }
 function activarBodega(id){
  bodega=id;$('titulo').textContent=perfil.bodegas[id];
  for(const el of $('bodegas').children){
   if(el.dataset.bodega===id)el.setAttribute('aria-current','page');
   else el.removeAttribute('aria-current');
  }
  $('tipo').replaceChildren(new Option('Todos los tipos',''),...perfil.series[id].map(k=>new Option(perfil.tipos[k],k)));
  $('tipo').value='';limpiarResultados();
 }
 function elegir(id){
  if(ocupado||!perfil)return;
  if(modo==='comparacion'&&id!==bodega){consultarBodega(id);return;}
  if(id===bodega&&(modo==='historico'?result:panel.listo())){
   if(modo==='equipos')cambiar('resumen');
   return;
  }
  if(bodega&&modo==='resumen'&&panel.listo())return consultarBodega(id);
  activarBodega(id);panel.limpiar();aviso();modoVista(modo==='historico'?'historico':'resumen');
  if(modo==='historico')buscar();else cargar();
 }
 function iniciar(datos){
  perfil={...datos,bodegas:{...datos.bodegas,all:'Mina Sandra K.'}};$('nombre').textContent=perfil.nombre;$('rol').textContent=perfil.rol;
  $('bodegas').replaceChildren(...Object.entries(perfil.bodegas).map(([key,titulo])=>{
   const btn=nodo('button');btn.dataset.bodega=key;btn.append($('icono').content.cloneNode(true),nodo('span',titulo));
   btn.addEventListener('click',()=>elegir(key));return btn;
  }));
  $('usuario').value='';$('acceso').hidden=true;$('panel').hidden=false;
  modo='resumen';elegir(perfil.bodegas.all?'all':'central');
 }
 $('login').addEventListener('submit',async e=>{
  e.preventDefault();if(ocupado||perfil)return;
  const id=version,cuenta={username:$('usuario').value.trim(),password:$('clave').value};
  ocupado=true;bloquearIngreso(true);$('error').hidden=true;$('clave').value='';
  try{
   const auth=api.acceder(cuenta);cuenta.password='';
   const datos=await auth;
   if(id===version){ocupado=false;iniciar(datos);}
  }catch(err){
   if(id===version){
    ocupado=false;bloquearIngreso(false);
    $('error').textContent=mensaje(err);$('error').hidden=false;$('clave').focus();
   }
  }finally{cuenta.password='';}
 });
 $('filtros').addEventListener('submit',e=>{e.preventDefault();buscar();});
 $('filtros').addEventListener('input',()=>{retry=null;aviso();estado();});
 $('limite').addEventListener('change',()=>buscar());
 $('limpiar').addEventListener('click',()=>{$('filtros').reset();$('tipo').value='';buscar();});
 $('anterior').addEventListener('click',()=>buscar(-1));
 $('siguiente').addEventListener('click',()=>buscar(1));
 $('exportar').addEventListener('click',()=>ejecutar('Preparando la exportación…',async()=>{
  const r=await api.exportar();
  return ()=>aviso(r?'Se guardaron '+n(r.cantidad)+' registros en '+r.nombre+'.':'');
 }));
 $('volver').addEventListener('click',cerrarDetalle);
 $('detalle').addEventListener('close',()=>{$('campos').replaceChildren();$('registro').textContent='';});
 $('salir').addEventListener('click',()=>{salir();void api.salir().catch(()=>{});});
 api.alTerminar(()=>salir('La sesión terminó. Inicia sesión de nuevo para consultar.'));
 api.alExportar((cantidad,total)=>{if(perfil&&ocupado)aviso('Exportando '+n(cantidad)+' de '+n(total)+' registros…');});
 if(api.hayActualizacionPendiente()){
  ocupado=true;bloquearIngreso(true);
  void api.reanudarActualizacion().then(datos=>{
   if(datos){ocupado=false;iniciar(datos);}
  }).catch(error=>{
   ocupado=false;bloquearIngreso(false);
   $('error').textContent=mensaje(error)||'No se pudo conservar la sesión. Inicia sesión de nuevo.';
   $('error').hidden=false;
  });
 }
})();
