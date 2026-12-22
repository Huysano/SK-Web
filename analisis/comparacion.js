'use strict';
window.crearComparacionSK = () => {
 const $ = id => document.getElementById(id);
 const meses = $('duracionComparar'), referencia = $('mesComparar'), filtro = $('buscarComparar');
 const numero = new Intl.NumberFormat('es-CO',{maximumFractionDigits:8});
 const orden = new Intl.Collator('es-CO',{numeric:true,sensitivity:'base'});
 const normal = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const alias = {unidad:'un',unidades:'un',un:'un',und:'un',unds:'un',u:'un',par:'par',pares:'par',metro:'m',metros:'m',m:'m'};
 const unidad = v => alias[normal(v)] || normal(v);
 let datos = null, filas = [], solicitud = 0, listo = false;
 function fechas() {
  const [anio,mes] = referencia.value.split('-').map(Number), ciclo = Number(meses.value);
  if (!anio || !mes) return null;
  const primero = Math.floor((mes-1)/ciclo)*ciclo;
  return {from:new Date(Date.UTC(anio,primero,1)).toISOString().slice(0,10),to:new Date(Date.UTC(anio,primero+ciclo,0)).toISOString().slice(0,10)};
 }
 function presentar() {
  if (!listo) return;
  const buscar = normal(filtro.value), body = $('filasComparar'), frag = document.createDocumentFragment();
  const lista = filas.filter(v => normal([v.nombre,v.id,v.codigo,v.grupo].join(' ')).includes(buscar));
  for (const v of lista) {
   const tr = document.createElement('tr');
   for (const valor of [v.nombre,v.unidad || 'Sin dato',numero.format(v.entregas),numero.format(v.ingresos)]) {
    const td = document.createElement('td');td.textContent = valor;tr.append(td);
   }
   if (v.codigo || v.grupo) {
    const detalle = document.createElement('small');detalle.textContent=[v.grupo,v.codigo].filter(Boolean).join(' · ');tr.children[0].append(detalle);
   }
   frag.append(tr);
  }
  body.replaceChildren(frag);
  $('totalComparar').textContent = lista.length ? numero.format(lista.length)+' referencias' : buscar?'Sin coincidencias.':'Sin elementos en este período.';
 }
 function agrupar(movimientos) {
  const porId = new Map(), nombres = new Map(), tablas = new Map();
  for (const i of datos.items) {
   porId.set(i.itemId,i);
   const nombre = normal(i.itemName);
   nombres.set(nombre,nombres.has(nombre)?null:i);
  }
  function obtener(id,nombre,medida,i,grupo) {
   const k = JSON.stringify([id || normal(nombre),unidad(medida)]);
   if (!tablas.has(k)) tablas.set(k,{id,nombre,unidad:medida,grupo:i?.group || grupo || '',codigo:i?.partNumber || i?.partCode || '',ingresos:0,entregas:0});
   return tablas.get(k);
  }
  for (const i of datos.items) obtener(i.itemId,i.itemName,i.unit || '',i);
  for (const r of movimientos) {
   let i = porId.get(r.itemId);
   if (!i) {
    const candidata = nombres.get(normal(r.name));
    if (candidata && (!r.itemId || r.grupo && normal(candidata.group).replace(/\s/g,'') === normal(r.grupo).replace(/\s/g,''))) i = candidata;
   }
   const medida = r.unit || i?.unit || '', actual = obtener(i?.itemId || r.itemId,i?.itemName || r.name || r.itemId,medida,i,r.grupo);
   actual.ingresos+=r.ingresos;actual.entregas+=r.entregas;
  }
  return [...tablas.values()].sort((a,b)=>orden.compare(a.nombre,b.nombre)||orden.compare(a.unidad,b.unidad)||orden.compare(a.id,b.id));
 }
 async function cargar() {
  const ticket=++solicitud, periodo=fechas();
  listo=false;filas=[];$('filasComparar').replaceChildren();$('totalComparar').textContent='';$('rangoComparar').textContent='';
  if (!datos || !periodo) { $('avisoComparar').textContent='Elige un mes de referencia.';return; }
  const local = d => d.split('-').reverse().join('/');
  $('rangoComparar').textContent=local(periodo.from)+' – '+local(periodo.to);
  $('avisoComparar').textContent='Consultando movimientos…';
  try {
   const r = await window.analisis.comparar({warehouse:datos.warehouse,...periodo});
   if (ticket!==solicitud) return;
   filas=agrupar(r.filas);listo=true;presentar();
   $('avisoComparar').textContent=[...(r.avisos || []),r.localSK?.offline?'Mostrando la última consulta guardada para este período.':''].filter(Boolean).join(' ');
  } catch (error) {
   if (ticket===solicitud) $('avisoComparar').textContent=String(error?.message || 'No se pudo consultar el período.').replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
  }
 }
 function limpiar() {
  ++solicitud;listo=false;datos=null;filas=[];meses.value='3';filtro.value='';
  referencia.value = new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',timeZone:'America/Bogota'}).format(new Date());
  for(const id of ['filasComparar','totalComparar','avisoComparar','rangoComparar']) $(id).replaceChildren();
 }
 meses.onchange=referencia.onchange=cargar;filtro.oninput=presentar;$('actualizarComparar').onclick=cargar;
 limpiar();
 return {limpiar,mostrar(d){datos=d;void cargar();},ocultar(){++solicitud;datos=null;}};
};
