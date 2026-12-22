'use strict';
window.crearResumenSK=(navegarEquipos,consultarBodega)=>{
 const $=id=>document.getElementById(id);
 const abrirEquipos=navegarEquipos||((tipo)=>modo('equipos',tipo));
 const el=(tag,s,c)=>{const n=document.createElement(tag);if(s!==undefined)n.textContent=s;if(c)n.className=c;return n;};
 const fold=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
 const match=(text,q)=>q.split(' ').every(s=>text.includes(s));
 const fmt=new Intl.NumberFormat('es-CO',{maximumFractionDigits:8});
 const n=x=>Number.isFinite(x)?fmt.format(x):'—';
 const stamp=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const ord=new Intl.Collator('es-CO',{numeric:true,sensitivity:'base'});
 const day=s=>s?s.slice(0,10).split('-').reverse().join('/'):'Sin fecha';
 const count=a=>new Set(a.map(r=>JSON.stringify([r.warehouse,r.eventId]))).size;
 const sum=a=>a.reduce((v,r)=>v+r.quantity,0);
 const button=(s,f,c)=>{const b=el('button',s,c);b.type='button';b.onclick=f;return b;};
 function row(t,values,action){
  const tr=el('tr');
  for(const value of values){
   const td=el('td');td.append(value instanceof Node?value:document.createTextNode(String(value??'—')));tr.append(td);
  }
  if(action){
   tr.className='elegible';tr.onclick=e=>{if(!e.target.closest('button'))action();};
  }
  t.append(tr);return tr;
 }
 function tabla(p,labels){
  const t=el('table'),the=el('thead'),tr=el('tr'),body=el('tbody');
  for(const text of labels){let th=el('th');th.scope='col';th.append(text);tr.append(th);}
  the.append(tr);t.append(the,body);p.replaceChildren(t);window.prepararColumnasSK(t);return body;
 }
 function vacio(p,s){p.replaceChildren(el('p',s,'sinDatos'));}
 function stat(title,value,foot,click,cls=''){
  const a=click?button('',click):el('div');
  a.className='indicador '+cls;
  a.append(el('span',title),el('b',value),el('small',foot));
  if(click)a.title='Ver el detalle de '+title.toLowerCase();
  $('indicadores').append(a);return a;
 }
 function dos(text,extra,f){
  const p=f?button(text,f,'filaBtn'):el('span',text);
  if(extra)p.append(el('small',extra));return p;
 }
 const maquinas=window.crearMaquinasSK({$,el,n,fold,match,ord,day,button,row,tabla,vacio,stat,dos,mostrarDetalle});
 const familias=['YT29','Columna29'];
 const nombreGrupo=g=>g==='YT29'?'Repuestos de YT29':g==='Columna29'?'Repuestos de Columna29':g==='Otros repuestos'?g:'Repuestos de '+g.replace('Columna','columna ');
 const unidades=new Map([['unidad','un'],['unidades','un'],['un','un'],['und','un'],['unds','un'],['u','un'],['pares','par'],['metros','m'],['metro','m']]);
 const unf=v=>unidades.get(fold(v))||fold(v);
 const vigente=(r,a,b)=>!a&&!b||r.date&&(!a||r.date.slice(0,10)>=a)&&(!b||r.date.slice(0,10)<=b);
 const uniq=a=>[...new Set(a.filter(Boolean))];
 const boton=(id,v)=>$(id).setAttribute('aria-pressed',String(v));
 const nombre=k=>bodegas[k]||k||'Sin bodega';
 const deVarias=g=>g.multiple&&g.identificado;
 const idEvento=r=>JSON.stringify([r.warehouse,r.eventId]);
 let datos=null,bodegas={},items=[],seleccion='',persona='',vista='resumen',sort='nombre',asc=true,estado=null;
 let soloBajas=false,carpeta='',subgrupo='',porEquipo=false,varias=false;
 const grupo=i=>i.group?'repuesto':i.fixed?'fijo':i.epp?'epp':'comun';
 const etiquetas={epp:'EPP',fijo:'Activos fijos',comun:'Elementos comunes'};
 const metricas=window.crearMetricasSK();
 const cuadro=window.crearConsultaSK({metricas,$,el,n,fold,match,ord,day,button,row,tabla,vacio,dos,vigente,grupo,abrirGrupo,abrirEquipo:maquinas.ficha});
 function fechasMes(meses='3'){
  $('periodoR').value=meses;
  if(meses==='manual')return;
  const hoy=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const desde=new Date(hoy+'T00:00:00Z'),dia=desde.getUTCDate();
  // El intervalo incluye ambos extremos. Al retroceder, respetar el fin de meses cortos.
  desde.setUTCMonth(desde.getUTCMonth()-Number(meses)+1,0);
  desde.setUTCDate(Math.min(dia,desde.getUTCDate())+1);
  $('inicioR').value=desde.toISOString().slice(0,10);$('finR').value=hoy;
 }
 function cambiarBusqueda(categoria='',mantener=false){
  const modo=$('buscarPor').value;
  const rep=modo==='repuestos',personal=modo==='funcionario';
  carpeta=rep?$('familiaR').value:'';subgrupo=categoria;
  $('campoFamilia').hidden=!rep;
  $('tituloBuscar').textContent=personal?'Funcionario':rep?'Repuesto':'Elemento';
  $('elemento').placeholder=personal?'Busca por documento o nombre':rep?'Busca por código, número o nombre':'Busca por nombre o código';
  $('elemento').value='';seleccion='';sort='nombre';asc=true;
  $('elementosR').scrollTop=0;
  if(!mantener)cuadro.quitarSeleccion(true);
  resetPanel();actualizarLista();
 }
 function abrirGrupo(clave){
  if(familias.includes(clave)){
   $('buscarPor').value='repuestos';$('familiaR').value=clave;cambiarBusqueda();return;
  }
  const persona=clave==='funcionario',rep=clave==='repuesto';
  $('buscarPor').value=persona?'funcionario':rep?'repuestos':'elemento';
  cambiarBusqueda(persona||rep?'':clave,persona);
 }
 function pintarCuadro(chosen){
  const inicio=$('inicioR').value,fin=$('finR').value;
  cuadro.pintar({datos,inicio,fin,chosen,nombre,modo:$('buscarPor').value,escoger:actualizarLista});
 }
 let grupoEquipo=null;
function tiempoDesdeIngreso(fechaIngreso,ahora){
 const sinDato='Sin registro',valor=String(fechaIngreso??'').trim();
 const local=valor.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
 const iso=local?[local[3],local[2],local[1]].join('-'):valor.replace(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/,'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||iso.startsWith('0000-'))return sinDato;
 const inicio=new Date(iso+'T00:00:00Z'),instante=new Date(ahora);
 if(!Number.isFinite(inicio.getTime())||inicio.toISOString().slice(0,10)!==iso||!Number.isFinite(instante.getTime()))return sinDato;
 const calendario=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
 const hoy=Object.fromEntries(calendario.formatToParts(instante).map(({type,value})=>[type,Number(value)]));
 const fin=Date.UTC(hoy.year,hoy.month-1,hoy.day);
 if(inicio.getTime()>fin)return 'Fecha futura. Revisa el ingreso.';
 if(inicio.getTime()===fin)return 'Hoy';
 // Los aniversarios de fin de mes se ajustan al último día del mes de destino.
 function aniversario(meses){
  const fecha=new Date(inicio.getTime());
  fecha.setUTCMonth(inicio.getUTCMonth()+meses+1,0);
  fecha.setUTCDate(Math.min(inicio.getUTCDate(),fecha.getUTCDate()));
  return fecha.getTime();
 }
 let meses=(hoy.year-inicio.getUTCFullYear())*12+hoy.month-1-inicio.getUTCMonth();
 if(aniversario(meses)>fin)meses--;
 const dias=(fin-aniversario(meses))/86400000;
 const unidades=[[Math.floor(meses/12),'año','años'],[meses%12,'mes','meses'],[dias,'día','días']];
 const partes=unidades.filter(([n])=>n>0).map(([n,uno,varios])=>n+' '+(n===1?uno:varios));
 return partes.length<2?partes[0]:partes.slice(0,-1).join(', ')+' y '+partes.at(-1);
}
 const fichasPorItem=new Map();
 const pendientesPorItem=new Map();
 const fechaFichas=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 function origenActivos(data){
  const at=Date.parse(data?.assetsAsOf);
  const local=data?.assetsAsOf?'Fichas locales de SK Web Admin · '+(Number.isFinite(at)?fechaFichas.format(at)+' (Bogotá)':'Fecha sin confirmar'):'';
  const aviso=[local,data?.assetsNotice].filter(Boolean).join(' · ');
  for(const id of ['origenActivos','origenFichas','origenActivo']){
   $(id).textContent=aviso;
   $(id).hidden=!aviso;
  }
 }
 function resetPersona(){
  persona='';$('listaR').scrollTop=0;
 }
 function resetPanel(){
  maquinas.limpiar();resetPersona();porEquipo=false;varias=false;estado=null;
  $('ordenR').replaceChildren();delete $('ordenR').dataset.sel;
  $('ordenR').parentElement.hidden=false;$('volverR').hidden=true;
  $('cruces').hidden=true;delete $('listaR').dataset.vista;
 }
 function preparar(data){
  const map=new Map(),porNombre=new Map(),documentos=new Map();
  fichasPorItem.clear();pendientesPorItem.clear();
  const pulidoras=data.items.filter(i=>i.fixed&&!i.group&&/^pulidoras?\b/.test(fold(i.itemName)));
  for(const ficha of data.assets||[]){
   if(!ficha.inventoryItem){
    const candidatos=new Set(ficha.inventoryCandidates||[]);
    // Una pulidora antigua puede no tener criterio ni candidato. Se ofrece
    // desde el catálogo para revisarla sin asignarla ni sumarla al inventario.
    if(!candidatos.size&&/^pulidoras?\b/.test(fold(ficha.clase))){
     const mismo=pulidoras.filter(i=>fold(i.itemName)===fold(ficha.clase));
     const generica=pulidoras.filter(i=>/^pulidoras?$/.test(fold(i.itemName)));
     const sugerencias=mismo.length?mismo:generica.length?generica:pulidoras.length===1?pulidoras:[];
     for(const i of sugerencias)candidatos.add(i.itemId);
    }
    for(const id of candidatos){
     if(!pendientesPorItem.has(id))pendientesPorItem.set(id,new Set());
     pendientesPorItem.get(id).add(ficha);
    }
    continue;
   }
   if(!fichasPorItem.has(ficha.inventoryItem))fichasPorItem.set(ficha.inventoryItem,[]);
   fichasPorItem.get(ficha.inventoryItem).push(ficha);
  }
  for(const item of data.items){
   const q={...item,key:'i:'+item.itemId,filas:[],usos:[],busca:fold([item.itemName,item.itemId,item.partNumber,item.partCode,item.group,item.group&&nombreGrupo(item.group)].join(' '))};
   map.set(q.key,q);
   const key=fold(item.itemName);
   porNombre.set(key,porNombre.has(key)?null:q);
  }
  for(const r of data.consumptions||[]){
   const i=map.get('i:'+r.itemId);
   if(i&&i.group===r.origin)i.usos.push(r);
  }
  const mov=data.deliveries||[];
  for(const r of mov)if(r.personId&&r.document){
   const d=fold(r.document).replace(/[.\s-]/g,'');
   if(!documentos.has(r.personId))documentos.set(r.personId,d);
   else if(documentos.get(r.personId)!==d)documentos.set(r.personId,'');
  }
  for(const r of mov){
   const doc=fold(r.document).replace(/[.\s-]/g,'')||documentos.get(r.personId);
   const who=doc?'d:'+doc:r.personId?'p:'+r.personId:'s:'+idEvento(r);
   let ref=r.itemId?map.get('i:'+r.itemId):porNombre.get(fold(r.itemName));
   if(ref?.group||ref?.fixed)continue;
   let key=r.itemId?'i:'+r.itemId:'h:'+fold(r.itemName);
   if(ref&&ref.unit&&r.unit&&unf(ref.unit)!==unf(r.unit)){key+='|unidad:'+unf(r.unit);ref=null;}
   if(!ref){
    if(!map.has(key))map.set(key,{key,itemId:r.itemId,itemName:r.itemName||r.itemId,unit:r.unit,stock:null,filas:[],usos:[],busca:fold(r.itemName+' '+r.itemId),historic:true});
    ref=map.get(key);
   }
   if(!ref.unit&&r.unit)ref.unit=r.unit;
   ref.filas.push({...r,who,ref:ref.key,nombreArticulo:ref.itemName,unidad:r.unit||ref.unit});
  }
  items=Array.from(map.values());
 }
 const saldo=i=>{
  if(i.receiptsOnly)return null;
  const vs=Object.values(i.balances||{}).filter(Number.isFinite);
  return Number.isFinite(i.stock)?i.stock:vs.length?vs.reduce((a,b)=>a+b,0):null;
 };
 const parcial=i=>(i.stock===null||i.assetStatus==='partial'||pendientesPorItem.has(i.itemId))&&saldo(i)!==null;
 const verSaldo=i=>n(saldo(i));
 const sedesSK=[
  ['central','Plaza Blending','Plaza B.'],['production','Producción','Prod.'],
  ['desmin','DESMIN','DESMIN'],['obras','Sostenimiento','Sost.'],['selectivos','Selectivos','Select.']
 ];
 const sinManejo=Symbol('sin manejo');
 function saldosDe(it){
  const global=datos.warehouse==='all';
  const cantidades=it.balances;
  return sedesSK.filter(([id])=>global||id===datos.warehouse).map(([id,nombre,corto])=>{
   // La consulta global omite las claves que no aplican y usa null si falta el saldo.
   const registrado=cantidades&&Object.hasOwn(cantidades,id);
   const restringido=Array.isArray(it.allowedWarehouses)&&!it.allowedWarehouses.includes(id==='central'?'plaza':id);
   const saldoAnterior=restringido&&registrado&&Number.isFinite(cantidades[id])&&cantidades[id]!==0;
   const noAplica=restringido&&!saldoAnterior||!it.historic&&global&&cantidades&&!registrado;
   const ingreso=registrado&&it.receiptsOnly&&cantidades[id]>0?cantidades[id]:null;
   const valor=noAplica?sinManejo:registrado&&ingreso===null?cantidades[id]:null;
   const descripcion=noAplica?'No se maneja en '+nombre:!Number.isFinite(valor)?nombre+' · Saldo sin confirmar':
    nombre+' · '+(valor===0?'Sin existencias':(n(valor)+' '+(it.unit||'')).trim());
   return {id,nombre,corto,valor,descripcion:saldoAnterior?descripcion+' · Bodega deshabilitada para nuevos movimientos.':descripcion,ingreso,saldoAnterior};
  });
 }
 function prohibido(descripcion){
  const icon=el('span',undefined,'stockProhibited');
  icon.setAttribute('role','img');icon.setAttribute('aria-label',descripcion);
  icon.title=descripcion;return icon;
 }
 function saldos(it){
  const p=$('saldosR'),foco=p.contains(document.activeElement)?document.activeElement.dataset.bodega:'';
  const porSede=new Map((it?saldosDe(it):[]).map(s=>[s.id,s]));
  const controles=[];
  p.setAttribute('aria-label',it?'Bodegas y existencias de '+it.itemName:'Bodegas a consultar');
  for(const [id,nombre,corto] of [...sedesSK,['all','Mina Sandra K.','Mina Sandra K.']]){
   if(!Object.hasOwn(bodegas,id))continue;
   const valor=porSede.get(id)?.valor;
   const desc=porSede.get(id)?.descripcion||(id==='all'?'Mina Sandra K.':nombre);
   const tipo=!porSede.has(id)?'':valor===sinManejo?'noManeja':!Number.isFinite(valor)?'pendienteSaldo':valor===0?'sinSaldo':valor<0?'saldoNegativo':'conSaldo';
   const celda=button('',()=>{
    if(id==='all'&&datos.warehouse==='all'&&varias){
     varias=false;resetPersona();actualizarLista();return;
    }
    if(id!==datos.warehouse)consultarBodega?.(id);
   },'sedeSaldo '+tipo);
   celda.dataset.bodega=id;celda.title=desc;
   celda.setAttribute('aria-label',desc);
   celda.setAttribute('aria-pressed',String(datos.warehouse===id));
   celda.disabled=valor===sinManejo;
   celda.append(el('span',nombre,'nombreSede'),el('span',corto,'cortoSede'));
   if(porSede.has(id))celda.append(valor===sinManejo?prohibido(desc):el('b',it.fixed&&!Number.isFinite(valor)?'Pend.':n(valor)));
   if(porSede.get(id)?.saldoAnterior)celda.append(prohibido(desc));
   controles.push(celda);
  }
  p.replaceChildren(...controles);p.hidden=!controles.length;
  if(foco)controles.find(b=>b.dataset.bodega===foco&&!b.disabled)?.focus({preventScroll:true});
 }
 const leyendaSaldos='El círculo tachado indica que la bodega no maneja el elemento. 0 indica que no tiene existencias y — que falta confirmar el saldo.';
 function importe(i){
  if(i.receiptsOnly||i.fixed&&saldo(i)===null){
   const v=el('span',pendientesPorItem.has(i.itemId)||i.assetStatus==='unmatched'?'Sin vínculo':i.assetStatus==='none'?'Sin fichas':'Pendiente','pendienteFicha');
   v.title='Saldo pendiente de verificar con las fichas de activos. Selecciona el elemento para ver el detalle.';
   v.setAttribute('aria-label','Saldo pendiente de verificar');return v;
  }
  if(!parcial(i))return verSaldo(i);
  const v=el('span',verSaldo(i),'montoParcial');
  v.title=i.fixed?'Saldo confirmado por ubicación. Hay fichas por revisar.':'Suma de los saldos confirmados. Selecciona el elemento para ver el detalle por bodega.';
  v.append(el('small','Parcial'));return v;
 }
 // El mes corresponde a la fecha del movimiento en Colombia.
 // No se convierte a UTC. Un movimiento sin fecha conserva su cantidad por separado.
 const meses=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
 const indiceMes=s=>s?Number(s.slice(0,4))*12+Number(s.slice(5,7))-1:null;
 const nombreMes=(k,corto=false)=>{
  const mes=meses[k%12],anio=String(Math.floor(k/12)).padStart(4,'0');
  return corto?mes.slice(0,3)+' ’'+anio.slice(-2):mes[0].toUpperCase()+mes.slice(1)+' '+anio;
 };
 const medir=v=>Number(v.toFixed(8));
 function distribuir(filas,desde,hasta,repuesto){
  const porMes=new Map();
  let primero=indiceMes(desde),ultimo=indiceMes(hasta);
  for(const r of filas){
   const k=indiceMes(r.date);
   if(!porMes.has(k))porMes.set(k,{cantidad:0,operaciones:new Set()});
   const entrada=porMes.get(k);
   entrada.cantidad+=r.quantity;
   entrada.operaciones.add(repuesto?r.id:idEvento(r));
   if(k===null)continue;
   if(primero===null||k<primero)primero=k;
   if(ultimo===null||k>ultimo)ultimo=k;
  }
  let max=0;
  for(const r of porMes.values()){
   r.cantidad=medir(r.cantidad);
   max=Math.max(max,r.cantidad);
  }
  const consultar=k=>{
   const r=porMes.get(k);
   return {k,cant:r?.cantidad??0,veces:r?.operaciones.size??0,nombre:k===null?'Sin fecha':nombreMes(k)};
  };
  const sinFecha=porMes.has(null);
  const total=primero===null||ultimo===null?0:Math.max(0,ultimo-primero+1);
  return {consultar,ultimo,total,sinFecha,max};
 }
 let detalleMensual=null;
 function cerrarMeses(){
  const d=detalleMensual;
  if(d){detalleMensual=null;d.close();d.remove();}
 }
 function verMeses(serie,articulo,contexto,repuesto,unidad,total,desde,hasta){
  cerrarMeses();
  const d=el('dialog',undefined,'detalleMeses'),cab=el('div',undefined,'detalle-cabecera');
  const titulo=el('div'),lista=el('div',undefined,'listaMeses'),pie=el('footer');
  titulo.append(el('div','CONSUMO POR MES','ceja'),el('h2',articulo),el('small',contexto));
  cab.append(titulo,button('Cerrar',cerrarMeses));
  const leyenda=el('div',undefined,'leyendaMeses');
  const periodo=desde&&hasta?day(desde)+' – '+day(hasta):desde?'Desde '+day(desde):hasta?'Hasta '+day(hasta):'Todo el período disponible';
  const u=unf(unidad),unidadTotal=u==='un'?(total===1?'unidad':'unidades'):u==='par'?(total===1?'par':'pares'):u==='m'?'m':unidad;
  leyenda.append(el('span',periodo),el('strong',(n(total)+' '+unidadTotal).trim()));
  const totalFilas=serie.total+Number(serie.sinFecha),paso=12;
  const atras=button('Más recientes',()=>pintar(offset-paso));
  const antes=button('Anteriores',()=>pintar(offset+paso));
  const rango=el('span');rango.setAttribute('aria-live','polite');
  let offset=0;
  function pintar(pos){
   offset=pos;
   const ultimo=Math.min(offset+paso,totalFilas);
   const body=tabla(lista,['Mes',repuesto?'Registros':'Entregas','Cantidad']);
   for(let i=offset;i<ultimo;i++){
    const dato=serie.consultar(i===serie.total?null:serie.ultimo-i);
    const barra=el('progress'),valor=el('div',undefined,'valorMensual');
    barra.max=serie.max||1;barra.value=dato.cant;barra.setAttribute('aria-hidden','true');
    valor.append(barra,el('strong',n(dato.cant)));
    row(body,[dato.nombre,n(dato.veces),valor]);
   }
   lista.scrollTop=0;
   rango.textContent=n(offset+1)+' – '+n(ultimo)+' de '+n(totalFilas);
   atras.disabled=offset===0;antes.disabled=ultimo===totalFilas;
  }
  pie.append(atras,rango,antes);pie.hidden=totalFilas<=paso;
  pintar(0);
  d.setAttribute('aria-label','Consumo mensual de '+articulo);
  d.append(cab,leyenda,lista,pie);
  const notas=[serie.sinFecha?'Las entregas sin fecha se muestran por separado al final del listado.':'',repuesto?'Se suman los repuestos consumidos en Producción.':'Se suman las cantidades entregadas a los funcionarios. Se excluyen préstamos, traslados y reversiones.',datos.stockError].filter(Boolean);
  d.append(el('p',notas.join(' '),'notaMeses'));
  d.addEventListener('close',()=>{if(detalleMensual===d)detalleMensual=null;d.remove();});
  document.body.append(d);detalleMensual=d;d.showModal();
 }
 function mensual({articulo,filas,error,repuesto,contexto,unidad,total}){
  const desde=$('inicioR').value,hasta=$('finR').value;
  const serie=distribuir(filas,desde,hasta,repuesto);
  const disponible=!error&&filas.length>0;
  const card=disponible?button('',()=>verMeses(serie,articulo,contexto,repuesto,unidad,total,desde,hasta)):el('div');
  card.className='indicador consumoMes';
  const head=el('span',repuesto?'Consumo mensual':'Entregas por mes','tituloDato');
  card.append(head);$('indicadores').append(card);
  if(!disponible){
   card.append(el('small',error?'Histórico no disponible':'Sin movimientos en el período','sinDetalle'));return;
  }
  head.append(el('em',serie.sinFecha&&serie.total?'Ver detalle':serie.total>4?'Ver todos':'Detalle'));
  card.setAttribute('aria-haspopup','dialog');
  const cantidad=Math.min(4,serie.total),visibles=[];
  for(let i=cantidad-1;i>=0;i--)visibles.push(serie.consultar(serie.ultimo-i));
  if(!cantidad)visibles.push(serie.consultar(null));
  const graf=el('span',undefined,'graficoMes'),max=Math.max(0,...visibles.map(v=>v.cant));
  const tip=visibles.map(v=>v.nombre+' · '+n(v.cant)+' '+unidad);
  if(serie.sinFecha&&cantidad)tip.push('Sin fecha · '+n(serie.consultar(null).cant)+' '+unidad);
  card.title=tip.join('\n')+'\nVer el detalle mensual';
  card.setAttribute('aria-label','Consumo por mes. '+tip.join('. ')+'. Ver detalle.');
  for(const {k,cant,nombre:etiqueta} of visibles){
   const col=el('span',undefined,'columnaMes'),fondo=el('span',undefined,'fondoMes');
   const altura=max&&cant?Math.max(3,Math.round(100*cant/max)):0;
   const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
   const barra=svg('svg'),rect=svg('rect');
   barra.setAttribute('aria-hidden','true');barra.setAttribute('viewBox','0 0 100 100');barra.setAttribute('preserveAspectRatio','none');
   rect.setAttribute('width','100');rect.setAttribute('y',String(100-altura));rect.setAttribute('height',String(altura));
   barra.append(rect);fondo.append(barra);
   const cifra=el('strong',n(cant));
   col.title=etiqueta+' · '+n(cant)+' '+unidad;
   if(cant===max&&max>0)col.classList.add('picoMes');
   if(cifra.textContent.length>5)cifra.classList.add('larga');
   col.append(cifra,fondo,el('em',k===null?'Sin fecha':nombreMes(k,true)));
   graf.append(col);
  }
  card.append(graf);
 }
 const porCantidad=(x,y)=>medir(y.cant)-medir(x.cant)||ord.compare(x.nombre,y.nombre)||ord.compare(x.doc||x.extra||'',y.doc||y.extra||'')||ord.compare(x.k||x.id||'',y.k||y.id||'');
 function destacados({grupos,tipo,abrir,error,unidad,filas}){
  const card=el('div',undefined,'indicador destacados');
  const head=el('span','Top 3 · '+tipo,'tituloDato');
  head.title='Por cantidad total del elemento en el período';
  card.append(head);$('indicadores').append(card);
  if(error||!grupos.length){
   card.append(el('small',error?'Histórico no disponible':filas.length?'Sin identificación':'Sin movimientos en el período','sinDetalle'));return;
  }
  const lista=el('div',undefined,'listaTop'),ordenados=grupos.slice().sort(porCantidad);
  let lugar=0;
  for(const [i,g] of ordenados.slice(0,3).entries()){
   if(!i||medir(g.cant)!==medir(ordenados[i-1].cant))lugar=i+1;
   const btn=button('',()=>abrir(g),'puestoTop');
   if(lugar===1)btn.classList.add('primero');
   const id=g.doc||g.extra||'';
   const nombreVisible=g.nombre==='Sin nombre registrado'&&g.doc?'Doc. '+g.doc:g.nombre;
   const cantidad=n(g.cant);
   const texto=[nombreVisible,id,(cantidad+' '+unidad).trim()].filter(Boolean).join(' · ');
   btn.title=texto;btn.setAttribute('aria-label','Puesto '+lugar+'. '+texto+'. Ver detalle.');
   btn.append(el('em',String(lugar)),el('span',nombreVisible),el('strong',cantidad));
   lista.append(btn);
  }
  const corte=ordenados.length>3&&medir(ordenados[2].cant)===medir(ordenados[3].cant);
  if(corte){
   const nota=el('em','Empate');
   nota.title='Hay más empates en la lista inferior. Se muestran tres en orden alfabético.';
   head.append(nota);
  }
  card.append(lista);
 }
 function mostrarDetalle({chosen,filas,grupos,tipo,error,contexto,repuesto=false,ir,abrir}){
  const articulo=chosen.itemName||chosen.itemId,unidad=chosen.unit||'',total=error?null:sum(filas);
  const resumen=parcial(chosen)?'Saldo parcial':saldo(chosen)===null?'Saldo sin confirmar':'Saldo actual';
  const stock=stat(articulo,verSaldo(chosen),[resumen,unidad].filter(Boolean).join(' · '),null,'stock articulo');
  stock.title=[articulo,resumen,verSaldo(chosen),unidad].filter(Boolean).join(' · ');
  const veces=repuesto?filas.length:count(filas);
  const recuento=n(veces)+(repuesto?(veces===1?' registro':' registros'):(veces===1?' entrega':' entregas'));
  const plural=tipo==='Máquinas'?'máquinas':tipo==='Equipos'?'equipos':'personas';
  const poblacion=n(grupos.length)+' '+(grupos.length===1?plural.slice(0,-1):plural);
  const detalle=error?'Histórico no disponible':recuento+' · '+poblacion;
  const entregas=stat(repuesto?'Consumido':'Entregados',n(total),detalle,error?null:ir,'entrega articulo');
  entregas.title=[contexto,detalle,unidad].filter(Boolean).join(' · ');
  const opciones={articulo,filas,grupos,tipo,abrir,error,repuesto,contexto,unidad,total};
  mensual(opciones);
  if(!chosen.epp||chosen.fixed)destacados(opciones);
 }
 function catalogo(lista,gruposVisibles,chosen){
  const holder=$('elementosR');
  const h=(s,k)=>button(s+(k===sort?(asc?' ↑':' ↓'):''),()=>{asc=k===sort?!asc:k==='nombre';sort=k;holder.scrollTop=0;actualizarLista();},'ordenTabla');
  const t=tabla(holder,[h('Elemento','nombre'),h('Saldo','stock'),h(carpeta?'Consumido':'Entregado','total')]);
  $('todosR').textContent=subgrupo||carpeta?'‹ Elementos':'Ver todos';
  $('todosR').hidden=!subgrupo&&!carpeta&&!chosen&&!$('elemento').value;
  $('verFichas').hidden=!!carpeta||!Array.isArray(datos.assets)||!!subgrupo&&subgrupo!=='fijo';
  $('catalogoTitulo').textContent=carpeta?nombreGrupo(carpeta):etiquetas[subgrupo]||'Elementos';
  const ancho=(contenido,clase)=>{
   const tr=el('tr',undefined,clase),td=el('td');td.colSpan=3;td.append(contenido);tr.append(td);t.append(tr);
  };
  if(!lista.length&&!gruposVisibles.length)vacio(holder,carpeta?'Sin repuestos para esta búsqueda y bodega.':'No hay elementos con ese nombre o código.');
  for(const [cat,refs] of gruposVisibles){
   const btn=button('',()=>abrirGrupo(cat));
   btn.append(el('span',undefined,'iconFolder '+cat),el('span',etiquetas[cat]||nombreGrupo(cat)),el('small',n(refs.length)+' ›'));
   ancho(btn,'carpeta');
  }
  for(const it of lista){
    const elegir=()=>{seleccion=it.key;resetPanel();actualizarLista();if(matchMedia('(max-width:940px)').matches)$('indicadores').scrollIntoView({block:'start'});};
    const btn=button('',elegir,'filaBtn'),texto=el('span',undefined,'tituloElemento');
    for(const [si,simbolo,tip,css] of [[it.epp,'+','Elemento de protección personal','marcaEpp'],[it.fixed,'$','Activo fijo','marcaFijo']]){
     if(si){const icon=el('span',simbolo,css);icon.title=tip;icon.setAttribute('aria-label',tip);texto.append(icon);}
    }
    const label=el('span',(it.partNumber?'#'+it.partNumber+' · ':'')+it.itemName);
    let info=[it.partCode,it.unit,it.historic?'Solo en entregas':''].filter(Boolean).join(' · ');
    const vinculadas=fichasPorItem.get(it.itemId)||[],pendientes=pendientesPorItem.get(it.itemId);
    const abrir=it.fixed&&Array.isArray(datos.assets);
    const incompletas=vinculadas.filter(faltan).length;
    if(it.fixed&&it.profile){
     const total=it.profile.total;
     info=n(total)+(total===1?' ficha':' fichas')+(pendientes?.size?' con vínculo':'');
    }else if(it.assetStatus==='unmatched'||pendientes?.size)info='';
    if(info)label.append(el('small',info));
    texto.append(label);btn.append(texto);
    const celda=el('div');celda.append(btn);
    if(abrir){
     const enlaces=el('div',undefined,'accesosFicha');
     const enlace=(texto,filtro,estilo='')=>{
      const boton=button(texto,()=>abrirFichas(it,'',filtro),'enlace '+estilo);
      boton.setAttribute('aria-label',it.itemName+' · '+texto);
      boton.setAttribute('aria-haspopup','dialog');enlaces.append(boton);
     };
     const porMedir=[...vinculadas,...(pendientes||[])].filter(a=>a.missing?.includes('tamaño en pulgadas')).length;
     if(porMedir)enlace('Revisar tamaño · '+n(porMedir),'tamano','revisarTamano');
     if(incompletas&&!porMedir)enlace('Faltan datos · '+n(incompletas),'vinculadas');
     if(pendientes?.size)enlace('Sin vínculo · '+n(pendientes.size),'sinCriterio','sinVinculo');
     if(enlaces.childElementCount)celda.append(enlaces);
    }
    const entregado=it.fixed?el('span','No aplica','sinEntrega'):n(it.total);
    if(it.fixed)entregado.title='Los activos fijos se cuentan por ficha y ubicación. Las entregas de consumo se calculan aparte.';
    const tr=row(t,[celda,importe(it),entregado],elegir);
    if(it===chosen)tr.setAttribute('aria-selected','true');
  }
 }
 function actualizarLista(){
  if(!datos||vista==='equipos')return;
  const q=fold($('elemento').value),a=$('inicioR').value,b=$('finR').value;
  const error=a&&b&&a>b;
  const sinFecha=(a||b)&&(carpeta?datos.consumptions:datos.deliveries)?.some(r=>!r.date);
  const aviso=[datos.stockError,carpeta?datos.consumptionError:datos.historyError,sinFecha?'Hay movimientos sin fecha que no entran en el período. Borra ambas fechas para incluirlos.':'',error?'La fecha inicial debe ser anterior o igual a la final.':''].filter(Boolean).join(' ');
  $('alertaR').textContent=aviso;$('alertaR').hidden=!aviso;
  $('consulta').hidden=!!error;$('indicadores').hidden=!!error;$('notaR').hidden=!!error;$('agrupacion').hidden=true;
  cuadro.ocultar();metricas.limpiar();$('cruces').hidden=true;
  const cards=$('indicadores');cards.replaceChildren();delete cards.dataset.activos;delete cards.dataset.detalle;
  if(error)return;
  if($('buscarPor').value==='funcionario'){
   estado=null;
   $('consulta').dataset.modo='funcionario';
   pintarCuadro(null);return;
  }
  delete $('consulta').dataset.modo;
  const matches=items.filter(t=>match(t.busca,q));
  const carpetas=carpeta||subgrupo||q?[]:[
   ...familias.map(k=>[k,matches.filter(i=>i.group===k)]),
   ...['epp','fijo'].map(k=>[k,matches.filter(i=>grupo(i)===k)])
  ].filter(([,refs])=>refs.length);
  const lista=matches.filter(t=>carpeta?t.group===carpeta:!t.group&&(subgrupo?grupo(t)===subgrupo:q||grupo(t)==='comun'));
  for(const t of items){
   const rows=carpeta?t.usos:t.filas;
   t.ver=a||b?rows.filter(r=>vigente(r,a,b)):rows;
   t.total=t.fixed||(carpeta?datos.consumptions===null:datos.deliveries===null)?null:sum(t.ver);
  }
  if(!lista.some(t=>t.key===seleccion))seleccion='';
  const exacta=lista.filter(t=>q&&(fold(t.itemName)===q||fold(t.itemId)===q||fold(t.partCode)===q));
  if(!seleccion&&q&&(lista.length===1||exacta.length===1))seleccion=(exacta[0]||lista[0]).key;
  const chosen=lista.find(t=>t.key===seleccion);
  delete $('indicadores').dataset.activos;
  const cmp=(u,v)=>ord.compare(u.itemName,v.itemName);
  lista.sort((u,v)=>{
   if(sort==='nombre'){
    const spare=carpeta&&(Number(fold(u.itemName)==='funda de revestimiento')-Number(fold(v.itemName)==='funda de revestimiento')||Number(!u.partNumber)-Number(!v.partNumber)||ord.compare(u.partNumber,v.partNumber));
    return (asc?1:-1)*(spare||cmp(u,v));
   }
   const vu=sort==='stock'?saldo(u):u.total,vv=sort==='stock'?saldo(v):v.total;
   if(vu===null||vv===null)return Number(vu===null)-Number(vv===null)||cmp(u,v);
   return (asc?1:-1)*(vu-vv)||cmp(u,v);
  });
  const posicion=$('elementosR').scrollTop;
  catalogo(lista,carpetas,chosen);saldos(chosen);
  $('elementosR').scrollTop=posicion;
  $('agrupacion').hidden=!chosen;
  const source=chosen?[chosen]:!carpeta&&!q&&!subgrupo?items.filter(t=>!t.group&&!t.fixed):lista;
  const f=source.flatMap(t=>t.ver).sort((a,b)=>b.date.localeCompare(a.date));
  estado={f,chosen,lista};
  const mediciones=filas=>{
   if(!chosen)return;
   cards.dataset.detalle=chosen.fixed?'af':chosen.epp?'epp':'elemento';
   metricas.pintar({host:cards,datos,chosen,inicio:a,fin:b,filas});
  };
  if(carpeta){
   if(!chosen&&!q)for(const r of datos.consumptions||[])if(!r.itemId&&r.origin===carpeta&&vigente(r,a,b))f.push(r);
   maquinas.mostrar({datos,chosen,filas:f,inicio:a,fin:b});
   if(!chosen)cards.replaceChildren();else mediciones(f);
   $('notaR').textContent='El saldo corresponde a la bodega elegida. Los consumos los registra Producción. Selecciona una máquina para ver todos sus repuestos del período.'+(chosen?' '+leyendaSaldos:'');
   return;
  }
  maquinas.limpiar();
  if(chosen?.fixed){activos(chosen);pintarCuadro(chosen);mediciones(f);return;}
  if(subgrupo==='fijo'&&!chosen){
   $('ordenR').parentElement.hidden=true;$('volverR').hidden=true;
   $('nivelR').textContent='ACTIVOS FIJOS';$('descR').textContent='Fichas por clase';
   const t=tabla($('listaR'),['Clase','Fichas','En bodega']);
   for(const i of lista){
    const abrir=()=>{seleccion=i.key;resetPanel();actualizarLista();};
    row(t,[dos(i.itemName,'',abrir),n(i.profile?.total),importe(i)],abrir);
   }
   $('pieR').textContent='Selecciona una clase para consultar sus ingresos, consumos y ubicación.';
   $('notaR').textContent='Los saldos son actuales. El período solo aplica a los movimientos.';
   pintarCuadro(null);return;
  }
  const equipos=f.filter(r=>r.equipmentId);
  if(!equipos.length)porEquipo=false;
  $('porEquipo').hidden=!equipos.length;$('varias').hidden=datos.warehouse!=='all';
  $('cruces').hidden=!equipos.length&&datos.warehouse!=='all';
  boton('porEquipo',porEquipo);boton('varias',varias);
  const people=new Map();
  for(const rec of porEquipo?equipos:f){
   const k=porEquipo?'m:'+rec.equipmentId:rec.who;
   if(!people.has(k))people.set(k,{k,nombre:porEquipo?rec.equipmentLabel||rec.equipmentId:rec.person||'Sin nombre registrado',doc:porEquipo?'':rec.document,rows:[],last:rec.date,identificado:!k.startsWith('s:')});
   people.get(k).rows.push(rec);
  }
  const grupos=Array.from(people.values());
  for(const g of grupos){
   g.cant=medir(sum(g.rows));g.veces=count(g.rows);g.sedes=uniq(g.rows.map(r=>r.warehouse));
   const ids=new Map();
   for(const r of g.rows){
    if(!r.itemId||!r.warehouse)continue;
    if(!ids.has(r.ref))ids.set(r.ref,new Set());ids.get(r.ref).add(r.warehouse);
   }
   g.repetidos=new Set([...ids].filter(([,v])=>v.size>1).map(([k])=>k));g.multiple=g.repetidos.size>0;
  }
  estado={grupos,chosen,people,f,lista};
  cards.replaceChildren();
  const ir=()=>{
   resetPersona();
   if(!chosen){varias=false;boton('varias',false);}
   $('ordenR').value=chosen?'cantidad':'veces';pintarPersonas();$('ordenR').focus();
  };
  const sinHist=datos.deliveries===null||!lista.length;
  if(chosen){
   const visibles=varias?grupos.filter(deVarias):grupos;
   const filas=varias?visibles.flatMap(g=>g.rows.filter(r=>g.repetidos.has(r.ref))):porEquipo?equipos:f;
   const conIdentidad=visibles.filter(g=>g.identificado);
   const contexto=[nombre(datos.warehouse),porEquipo?'Con equipo identificado':'',varias?'Entregas cruzadas':''].filter(Boolean).join(' · ');
   mostrarDetalle({
    chosen,filas,grupos:conIdentidad,tipo:porEquipo?'Equipos':'Funcionarios',error:sinHist,ir,contexto,
    abrir:g=>{persona=g.k;$('listaR').scrollTop=0;pintarPersonas();}
   });
   mediciones(f);
  }else pintarCuadro(null);
  const op=$('ordenR'),ant=op.value;
  op.replaceChildren(...[...(chosen?[['Más cantidad','cantidad']]:[]),['Más veces','veces'],['Más reciente','reciente'],['Nombre','nombre']].map(v=>new Option(...v)));
  if(op.dataset.sel===seleccion&&ant)op.value=ant;
  op.dataset.sel=seleccion;
  $('notaR').textContent=(porEquipo?'Se agrupan solo las entregas con equipo identificado. ':'')+'Las entregas excluyen préstamos, traslados y reversiones.'+(datos.warehouse==='all'?' «Cruzar entregas» muestra quién recibió un artículo en dos o más bodegas.':'');
  if(chosen){
   $('notaR').textContent+=' '+leyendaSaldos;
  }
  pintarPersonas();
 }
 // Cada ficha pertenece a una única tarjeta del desglose. Los estados
 // de la tabla son subdivisiones del saldo en la bodega elegida.
 function porEstado(sedes,p){
  const columnas=sedes.filter(s=>Number.isFinite(s.valor)&&s.valor>0);
  const filas=new Map();
  const categoria=etiqueta=>{
   const nombre=fold(etiqueta);
   if(/^operativ[oa](?:\/[oa])?$/.test(nombre))return ['Operativo',0];
   if(/^averiad[oa](?:\/[oa])?$/.test(nombre))return ['Averiado',1];
   if(nombre==='en reparacion')return ['En reparación',2];
   if(/^desconocid[oa](?:\/[oa])?$/.test(nombre))return ['Desconocido',4];
   if(!nombre||['sin estado','—','-'].includes(nombre))return ['Sin estado',5];
   return [etiqueta,3];
  };
  for(const s of columnas)for(const [etiqueta,cantidad] of p.byState[s.id]||[]){
   const [nombre,orden]=categoria(etiqueta);
   if(!filas.has(nombre))filas.set(nombre,{nombre,orden,cuentas:new Map(),total:0});
   const f=filas.get(nombre);
   f.cuentas.set(s.id,(f.cuentas.get(s.id)||0)+cantidad);
   f.total+=cantidad;
  }
  const estados=[...filas.values()].sort((a,b)=>a.orden-b.orden||ord.compare(a.nombre,b.nombre));
  return {columnas,estados,operativos:filas.get('Operativo')?.total||0};
 }
 function detalleEnBodega(panel,{columnas,estados},cantidad){
  if(!columnas.length){vacio(panel,'Sin unidades en '+(datos.warehouse==='all'?'las bodegas':nombre(datos.warehouse))+'.');return;}
  const varias=columnas.length>1;
  const t=tabla(panel,['Estado',...columnas.map(s=>s.nombre),...(varias?['Total']:[])]);
  t.parentElement.className='estadosBodega';
  t.parentElement.setAttribute('aria-label','Estado de las unidades en bodega');
  t.parentElement.dataset.sedes=String(columnas.length);
  for(const f of estados){
   const tr=row(t,[f.nombre,...columnas.map(s=>n(f.cuentas.get(s.id)||0)),...(varias?[n(f.total)]:[])]);
   if(f.orden===0)tr.className='operativos';
  }
  row(t,['Total en bodega',...columnas.map(s=>n(s.valor)),...(varias?[n(cantidad)]:[])]).className='totalBodega';
 }
 // Los registros sin vínculo se pueden inspeccionar, pero no suman al saldo
 // ni a los grupos de ubicación confirmados de ningún criterio.
 const deCriterio=(a,id)=>a.inventoryItem===id||pendientesPorItem.get(id)?.has(a);
 const enBodega=a=>sedesSK.some(([id])=>a.inventoryGroup===id);
 const faltan=a=>Array.isArray(a.missing)&&a.missing.length>0;
 const nombresGrupo={lost:'Extraviados',unknown:'Sin ubicación',other:'Fuera de bodega',retired:'Dados de baja'};
 const lugarFicha=a=>/^bodega de superficie$/i.test(a.location)?'Plaza Blending':/^bodega de producci[oó]n\s*[-–—]?\s*n\.?\s*4$/i.test(a.location)?'Producción · Nivel 4':a.location;
 function datoFicha(a,valor,campo){
  if(a.missing?.includes(campo))return el('span','Falta '+campo,'faltaDato');
  return valor?.trim()&&!['—','-'].includes(valor.trim())?valor:el('span','Sin dato','sinDato');
 }
 function detalleActivo(a){
  if(!datos?.assets?.includes(a)||!$('fichasR').open)return;
  const id=a.assetId;
  const campos=$('identidadActivo'),aviso=$('faltantesActivo');
  const criterio=items.find(i=>i.fixed&&i.itemId===a.inventoryItem);
  $('nombreActivo').textContent=[a.clase||'Activo sin clase',a.brand||a.serial||a.number&&'#'+a.number].filter(Boolean).join(' · ');
  campos.replaceChildren();aviso.replaceChildren();
  aviso.classList.toggle('pendiente',faltan(a)||!a.inventoryItem);
  if(faltan(a))aviso.append(el('strong',(a.missing.length===1?'Falta ':'Faltan ')+a.missing.join(', ')+'.'));
  else if(a.inventoryItem)aviso.append(el('strong','Datos requeridos completos.'));
  if(!a.inventoryItem)aviso.append(el('p','Sin vínculo confirmado. Esta ficha no suma al saldo de la clase.'));
  else if(a.inventoryGroup==='retired')aviso.append(el('p','Este activo está dado de baja y se excluye del saldo.'));
  else if(a.inventoryGroup==='lost')aviso.append(el('p','Este activo figura como extraviado y se excluye del saldo.'));
  else if(a.inventoryGroup==='unknown')aviso.append(el('p','Sin ubicación confirmada. Esta ficha no suma al saldo de ninguna bodega.'));
  else if(a.inventoryGroup==='other')aviso.append(el('p','Este activo se encuentra fuera de bodega.'));
  const campo=(titulo,valor,clave)=>{
   const dt=el('dt',titulo),dd=el('dd');
   dd.append(titulo==='Fecha de ingreso'&&valor==='—'?'—':datoFicha(a,valor,clave));campos.append(dt,dd);
  };
  campo('Clase',a.clase,'clase');
  campo('Criterio',a.inventoryItem?criterio?.itemName||'Vinculado':'Sin vínculo confirmado');
  campo('Número de clase',a.number);
  campo('Marca interna',a.brand,'marca interna');
  campo('Serial',a.serial,'serial');
  campo('Fabricante',a.manufacturer,'fabricante');
  campo('Modelo',a.model,'modelo');
  if(esPulidora(a)){const dd=el('dd');dd.append(datosPulidora(a));campos.append(el('dt','Características de la pulidora'),dd);}
  else if(a.sizeInches||a.missing?.includes('tamaño en pulgadas'))campo('Tamaño',a.sizeInches?a.sizeInches+'″':'','tamaño en pulgadas');
  if(a.length||a.missing?.includes('longitud'))campo('Longitud',a.length,'longitud');
  const edad=tiempoDesdeIngreso(a.arrivalDate,Date.now());
  const llegada=edad==='Sin registro'?'—':a.arrivalDate.includes('/')?a.arrivalDate:day(a.arrivalDate);
  campo('Fecha de ingreso',llegada);
  campo('Desde que llegó',edad==='Sin registro'?'∞':edad);
  if(edad==='Sin registro'){
   const sinFecha=campos.lastElementChild;
   sinFecha.title='Fecha de ingreso no registrada';
   sinFecha.setAttribute('aria-label',sinFecha.title);
   sinFecha.classList.add('tiempoSinFecha');
  }
  if(edad.startsWith('Fecha futura'))aviso.append(el('p',edad));
  if(a.initialKind==='Registro'||a.initialKind==='Ingresa'){
   campo('Novedad inicial',a.initialKind);
   const at=Date.parse(a.initialAt);
   campo('Fecha y hora de registro',Number.isFinite(at)?fechaFichas.format(at)+' (Bogotá)':'Sin registro');
   campo('Registró',a.initialBy||'Sin registro');
  }
  campo('Mina propietaria',a.owner,'mina propietaria');
  campo('Ubicación',lugarFicha(a),'ubicación');
  if(a.mine)campo('Mina de ubicación',a.mine);
  if(a.area)campo('Área',a.area);
  campo('Estado',a.state,'estado');
  const consumo=!!id&&!!a.inventoryItem&&!a.missing?.includes('identificador único')&&datos.equipment?.some(e=>e.assetId===id&&e.inventoryItem===a.inventoryItem);
  $('movimientosActivo').hidden=!consumo;
  $('consumosActivo').onclick=consumo?()=>maquinas.ficha(id,{datos,inicio:$('inicioR').value,fin:$('finR').value}):null;
  $('activoDetalle').showModal();$('activoDetalle').scrollTop=0;
 }
 function limpiarActivo(){
  if($('activoDetalle').open)return;
  for(const id of ['identidadActivo','faltantesActivo','nombreActivo'])$(id).replaceChildren();
  $('consumosActivo').onclick=null;$('movimientosActivo').hidden=true;
 }
 $('volverFichas').onclick=()=>$('activoDetalle').close();
 $('activoDetalle').addEventListener('close',limpiarActivo);
 function esPulidora(a){return /^pulidoras?\b/.test(fold(a.clase));}
 function datosPulidora(a){
  const lista=(a.accessories||[]).filter(Boolean);
  const info=el('span',undefined,'datosPulidora');
  info.append(el('small','Inalámbrica · '+(a.inalambrica===true?'Sí':a.inalambrica===false?'No':'Sin informar')),
   el('small','Tamaño · '+(a.sizeInches?a.sizeInches+'″':'Sin informar')),
   el('small','Accesorios · '+(lista.length|| (a.hasAccessories===false?'0':a.hasAccessories===true?'Sin detallar':'Sin informar'))));
  if(lista.length){
   const detalle=el('details'),ver=el('summary','Ver'),ul=el('ul');
   ver.setAttribute('aria-label','Ver detalle de accesorios');
   for(const descripcion of lista)ul.append(el('li',descripcion));
   detalle.append(ver,ul);detalle.addEventListener('click',e=>e.stopPropagation());info.append(detalle);
  }
  return info;
 }
 function pintarFichas(){
  if(!Array.isArray(datos?.assets))return;
  const clase=$('claseFicha').value,grupo=$('grupoFicha').value,detalle=$('datosFicha').value,q=fold($('buscarFicha').value);
  const base=datos.assets.filter(a=>!clase||(clase.startsWith('i:')?deCriterio(a,clase.slice(2)):fold(a.clase)===clase.slice(2)));
  const lista=base.filter(a=>{
   if(detalle==='faltan'&&!faltan(a)||detalle==='sinCriterio'&&a.inventoryItem)return false;
   if(detalle==='vinculadas'&&(!a.inventoryItem||!faltan(a)))return false;
   if(detalle==='tamano'&&!a.missing?.includes('tamaño en pulgadas'))return false;
   if(grupo){
    if(clase.startsWith('i:')&&!a.inventoryItem&&detalle!=='sinCriterio')return false;
    if(grupo==='here'){if(!enBodega(a))return false;}
    else if(grupo==='elsewhere'){if(!enBodega(a)||a.inventoryGroup===datos.warehouse)return false;}
    else if(a.inventoryGroup!==grupo)return false;
   }
   return !q||match(fold([a.clase,a.brand,a.serial,a.model,a.manufacturer,a.length,a.owner,a.state,a.location,lugarFicha(a),a.area,a.mine,a.assetId,a.missing?.join(' ')].join(' ')),q);
  });
  const sinVinculo=lista.filter(a=>!a.inventoryItem).length;
  const porRevisar=lista.filter(faltan).length;
  $('totalFichas').textContent=n(lista.length)+' de '+n(base.length)+' fichas'+(porRevisar?' · '+n(porRevisar)+' con datos faltantes':'')+(sinVinculo?' · '+n(sinVinculo)+' sin vínculo':'');
  $('todaClase').hidden=!clase||!(grupo||detalle||q);
  $('todasFichas').hidden=!(clase||grupo||detalle||q);
  const panel=$('tablaFichas');panel.scrollTop=0;
  const t=tabla(panel,['#','Clase','Marca interna','Serial','Mina propietaria','Ubicación','Estado','Datos requeridos']);
  for(const a of lista){
   const ver=()=>detalleActivo(a);
   const identificacion=button('',ver,'abrirActivo');
   identificacion.setAttribute('aria-haspopup','dialog');
   identificacion.setAttribute('aria-label','Ver ficha de '+[a.clase||'activo sin clase',a.brand,a.serial,a.number&&'#'+a.number].filter(Boolean).join(' · '));
   identificacion.append(datoFicha(a,a.clase,'clase'));
   const revisarTamano=a.missing?.includes('tamaño en pulgadas');
   if(esPulidora(a))identificacion.append(datosPulidora(a));
   else if(revisarTamano)identificacion.append(el('small','Revisar tamaño','revisarTamano'));
   else if(a.sizeInches)identificacion.append(el('small',a.sizeInches+'″'));
   if(!a.inventoryItem)identificacion.append(el('small','Sin vínculo confirmado','faltaDato'));
   const marca=el('span');marca.append(datoFicha(a,a.brand,'marca interna'));
   if(a.manufacturer)marca.append(el('small','Fabricante '+a.manufacturer));
   const serial=el('span');serial.append(datoFicha(a,a.serial,'serial'));
   if(a.model)serial.append(el('small','Modelo '+a.model));
   if(a.length)serial.append(el('small','Longitud '+a.length));
   const zona=el('span'),lugar=lugarFicha(a);
   zona.append(datoFicha(a,lugar,'ubicación'));
   const donde=uniq([a.mine,a.area].filter(d=>d&&d!==lugar)).join(' · ');
   if(donde)zona.append(el('small',donde));
   if(a.inventoryGroup==='other')zona.append(el('small','Fuera de bodega'));
   const estado=el('span');estado.append(datoFicha(a,a.state,'estado'));
   if(a.inventoryGroup==='lost'&&!/^extravi/i.test(a.state))estado.append(el('small','Extraviado','faltaDato'));
   const faltantes=faltan(a)?el('span',(a.missing.length===1?'Falta ':'Faltan ')+a.missing.join(', '),'faltaDato'):el('span','Completos','completa');
   const tr=row(t,[a.number||'',identificacion,marca,serial,datoFicha(a,a.owner,'mina propietaria'),zona,estado,faltantes],ver);
   if(revisarTamano)tr.classList.add('pulidoraPendiente');
   if(a.owner==='Providencia')tr.classList.add('externo');
   if(a.inventoryGroup==='retired')tr.classList.add('baja');
  }
  if(!lista.length)vacio(panel,base.length?'Ninguna ficha coincide con estos filtros.':'No hay fichas registradas para esta selección.');
  $('notaFichas').textContent='Selecciona un activo para abrir su ficha. El saldo excluye las bajas, los extravíos y las fichas sin ubicación o sin vínculo.'+
   (sinVinculo?' Las fichas sin vínculo están pendientes de identificar.':'')+
   (datos.warehouse==='all'?'':' Al cerrar volverás a '+nombre(datos.warehouse)+'.');
 }
 function abrirFichas(item,grupo='',filtro=''){
  if(!Array.isArray(datos?.assets))return;
  const opciones=items.filter(i=>i.fixed&&!i.group).sort((a,b)=>ord.compare(a.itemName,b.itemName));
  const conocidos=new Set(opciones.map(i=>i.itemId));
  const otras=new Map();
  for(const a of datos.assets){
   if(conocidos.has(a.inventoryItem)||a.inventoryCandidates?.some(id=>conocidos.has(id))||
    [...pendientesPorItem.values()].some(fichas=>fichas.has(a)))continue;
   otras.set('c:'+fold(a.clase),a.clase||'Sin clase');
  }
  $('claseFicha').replaceChildren(new Option('Todas las clases',''),...opciones.map(i=>new Option(i.itemName,'i:'+i.itemId)),
   ...[...otras].sort((a,b)=>ord.compare(a[1],b[1])).map(([k,v])=>new Option(v,k)));
  $('claseFicha').value=item?'i:'+item.itemId:'';
  $('grupoFicha').replaceChildren(new Option('Todas las ubicaciones',''),new Option('En bodegas','here'),
   ...sedesSK.map(([k,v])=>new Option(v,k)),
   ...(datos.warehouse==='all'?[]:[new Option('Otras bodegas','elsewhere')]),
   ...Object.entries(nombresGrupo).map(([k,v])=>new Option(v,k)));
  $('grupoFicha').value=grupo==='here'&&datos.warehouse!=='all'?datos.warehouse:grupo;
  $('datosFicha').value=filtro;$('buscarFicha').value='';
  pintarFichas();$('fichasR').showModal();
 }
 $('verFichas').onclick=()=>abrirFichas();
 $('cerrarFichas').onclick=()=>$('fichasR').close();
 $('buscarFicha').oninput=$('claseFicha').onchange=$('grupoFicha').onchange=$('datosFicha').onchange=pintarFichas;
 $('todaClase').onclick=()=>{$('buscarFicha').value=$('datosFicha').value=$('grupoFicha').value='';pintarFichas();};
 $('todasFichas').onclick=()=>{$('claseFicha').value='';$('todaClase').onclick();};
 function cerrarFichas(){
  if($('activoDetalle').open)$('activoDetalle').close();
  limpiarActivo();
  if($('fichasR').open)$('fichasR').close();
  for(const id of ['tablaFichas','claseFicha','grupoFicha','totalFichas','notaFichas'])$(id).replaceChildren();
  $('buscarFicha').value='';
 }
 function activos(i){
  const sedes=saldosDe(i),p=i.profile;
  const aplican=sedes.filter(s=>s.valor!==sinManejo),todas=datos.warehouse==='all';
  const confirmadas=aplican.filter(s=>Number.isFinite(s.valor));
  const enBodega=confirmadas.length?confirmadas.reduce((total,s)=>total+s.valor,0):null;
  const tipo=i.equipmentFilter||i.equipmentType;
  const corte=Number.isFinite(i.retiredAt)?stamp.format(new Date(i.retiredAt)):'';
  const conBajas=Number.isFinite(i.retiredCount);
  const fuera='Fuera de bodega';
  const sobre=i.equipmentType?i.equipmentType==='Columna'?'columnas':'YT':'activos';
  const titulo=todas?'En bodegas':nombre(datos.warehouse);
  const panel=$('listaR');
  panel.dataset.vista='activos';
  $('ordenR').parentElement.hidden=true;
  const conFichas=!tipo&&Array.isArray(datos.assets);
  $('volverR').hidden=!tipo&&!conFichas;
  $('volverR').textContent=tipo?i.equipmentType==='YT'?'Ver lista de YT':'Ver columnas':'Ver fichas';
  $('indicadores').replaceChildren();
  $('nivelR').textContent='ACTIVOS FIJOS';
  $('descR').textContent=i.itemName;
  if(p){
   const tablaEstado=porEstado(sedes,p);
   const claves=aplican.map(s=>s.id);
   const otras=p.total-i.retiredCount-p.other-p.unknown-p.lost-enBodega;
   const femeninos=!!tipo;
   const detalle=(grupo,etiqueta)=>tipo?()=>abrirEquipos({tipo,grupo,etiqueta,claves,item:i.itemId}):conFichas?()=>abrirFichas(i,grupo):null;
   $('indicadores').dataset.activos='true';
   const resumen=stat(parcial(i)?'Con vínculo':'Total de '+sobre,n(p.total),tipo||conFichas?'Ver lista completa':i.itemName,tipo?()=>abrirEquipos(tipo):conFichas?()=>abrirFichas(i):null,'stock');
   resumen.title=tipo||conFichas?'Ver todas las fichas de '+i.itemName:i.itemName;
   function parte(grupo,etiqueta,cantidad,pie,estilo=''){
    const accion=cantidad?detalle(grupo,etiqueta):null;
    const tarjeta=stat(etiqueta,n(cantidad),pie,accion,estilo);
    tarjeta.title=(accion?'Ver fichas · ':'')+etiqueta+' · '+n(cantidad)+' · '+pie;
   }
   const op=tablaEstado.operativos;
   const sufijo=femeninos?(op===1?' operativa':' operativas'):(op===1?' operativo':' operativos');
   parte('here',titulo,enBodega,n(op)+sufijo,'entrega');
   if(otras>0)parte('elsewhere','Otras bodegas',otras,'Resto de bodegas');
   parte('other',fuera,p.other,'Ubicación conocida');
   if(p.unknown)parte('unknown','Sin ubicación',p.unknown,'Lugar sin registrar','externos');
   if(p.lost)parte('lost',femeninos?'Extraviadas':'Extraviados',p.lost,'Fuera del saldo','externos');
   parte('retired',femeninos?'Dadas de baja':'Dados de baja',i.retiredCount,'Fuera del saldo','bajas');
   $('nivelR').textContent='ACTIVOS FIJOS · ESTADO EN BODEGA';
   $('descR').textContent=i.itemName+' · '+n(enBodega)+(todas?' en bodega':' en '+titulo);
   detalleEnBodega(panel,tablaEstado,enBodega);
   const sinEstado=tablaEstado.estados.some(f=>f.orden===4);
   $('pieR').textContent=corte?'Fichas de SK Web Admin · '+corte:sinEstado?'«Desconocido» se refiere al estado del equipo. Su bodega sí está registrada.':'El saldo incluye todas las unidades en bodega, incluso las que están en reparación.';
   $('notaR').textContent=(tipo||conFichas?'Selecciona una tarjeta para ver las fichas de ese grupo. ':'')+
    (parcial(i)?'Saldo parcial. Revisa las fichas sin ubicación o sin criterio confirmado.':'Cada activo se cuenta una sola vez.');
   return;
  }
  if(conFichas&&['none','unmatched'].includes(i.assetStatus)){
   const dudosas=datos.assets.filter(a=>deCriterio(a,i.itemId));
   stat('Fichas vinculadas','0','Ver la clase',()=>abrirFichas(i),'stock');
   stat('Por revisar',n(dudosas.length),'Sin vínculo confirmado',()=>abrirFichas(i),'externos');
   stat('Saldo','Pendiente','Sin fichas vinculadas',null);
   stat('Todas las fichas',n(datos.assets.length),'Ver todas las clases',()=>abrirFichas());
   vacio(panel,dudosas.length?'Hay fichas que podrían pertenecer a esta clase. Revisa el criterio en «Ver fichas».':'No hay fichas vinculadas a esta clase. Consulta «Fichas de activos» para revisar las demás.');
   $('pieR').textContent='Sin fichas vinculadas no se puede confirmar el saldo.';
   $('notaR').textContent='Los ingresos registrados no permiten determinar la ubicación actual de cada activo.';
   return;
  }
  if(i.receiptsOnly){
   const ingresos=sedes.reduce((total,s)=>total+(s.ingreso||0),0);
   const ayuda=i.retiredAmbiguous?'Hay fichas sin modelo confirmado. Revisa la clase completa en «YT y columnas».':'Para consultar el saldo, sincroniza SK Web Admin en este equipo con la misma cuenta y pulsa «Actualizar» en Análisis.';
   stat('Saldo en bodega','Pendiente','Faltan fichas',null,'stock');
   stat('Unidades recibidas',ingresos?n(ingresos):'Sin dato','Con ingreso registrado',null,'entrega');
   stat('Total de fichas','Pendiente',i.retiredAmbiguous?'Falta el modelo':'Pendiente de consulta',null);
   stat('Dados de baja',conBajas?n(i.retiredCount):'Pendiente',conBajas?corte||'Total de la clase':'Faltan fichas',null,'bajas');
   const t=tabla(panel,['Bodega','Recibidas','Saldo']);
   for(const s of sedes)row(t,[s.nombre,s.valor===sinManejo?prohibido(s.descripcion):s.ingreso?n(s.ingreso):'Sin dato',s.valor===sinManejo?prohibido(s.descripcion):'Pendiente']);
   $('pieR').textContent='Los ingresos indican cuántas unidades se recibieron. Para conocer el saldo actual hacen falta sus fichas.';
   $('notaR').textContent=ayuda;
   return;
  }
  const conSaldo=confirmadas.filter(s=>s.valor>0).length,sinSaldo=confirmadas.filter(s=>s.valor===0).length;
  stat(confirmadas.length===aplican.length?'En bodega':'Saldo parcial',n(enBodega),i.itemName,null,'stock');
  stat('Con existencias',confirmadas.length?n(conSaldo):'—',conSaldo===1?'Bodega con unidades':'Bodegas con unidades',null,'entrega');
  stat('Sin existencias',confirmadas.length?n(sinSaldo):'—',sinSaldo===1?'Bodega con saldo cero':'Bodegas con saldo cero',null);
  stat('Dados de baja',n(i.retiredCount),conBajas?corte||'Total de la clase':'Sin dato confirmado',null,'bajas');
  const t=tabla(panel,['Bodega','Unidades']);
  for(const s of sedes)row(t,[s.nombre,s.valor===sinManejo?prohibido(s.descripcion):n(s.valor)]);
  $('pieR').textContent='';
  $('notaR').textContent=leyendaSaldos;
 }
 function pintarPersonas(){
  if(!estado?.people)return;
  const {chosen,grupos,people,lista}=estado;
  const target=$('listaR'),order=$('ordenR').value;
  const current=people.get(persona);
  const etiqueta=porEquipo?'equipos':'personas';
  $('volverR').hidden=!current;$('volverR').textContent='Volver a '+etiqueta;$('ordenR').parentElement.hidden=!!current;
  $('ordenR').setAttribute('aria-label','Ordenar '+etiqueta);
  $('nivelR').textContent=current?'DETALLE POR BODEGA':varias?'MISMO ELEMENTO EN VARIAS BODEGAS':porEquipo?'ENTREGAS POR EQUIPO':chosen?'QUIÉN RECIBIÓ MÁS':'ENTREGAS POR PERSONA';
  $('descR').textContent=current?current.nombre:chosen?chosen.itemName:etiquetas[subgrupo]||'Todos los elementos'+($('elemento').value?' filtrados':'');
  $('pieR').textContent='';target.dataset.vista=current?'detalle':'lista';
  if(!lista.length)return vacio(target,'Abre una carpeta de repuestos o cambia la búsqueda.');
  if(datos.deliveries===null)return vacio(target,'No hay un histórico completo para calcular las entregas.');
  if(current){
   const history=tabla(target,['Fecha y hora','Elemento',porEquipo?'Bodega y persona':'Bodega y destino','Cantidad']);
   const filas=varias?current.rows.filter(r=>current.repetidos.has(r.ref)):current.rows;
   for(const r of filas){
    const meta=porEquipo?r.person||'Sin nombre':r.equipmentLabel||r.equipmentId||r.company;
    row(history,[dos(day(r.date),r.date.slice(11)),r.nombreArticulo,dos(nombre(r.warehouse),meta),n(r.quantity)+' '+r.unidad]);
   }
   $('pieR').textContent=[current.doc?'Documento '+current.doc:'',n(count(filas))+(count(filas)===1?' entrega':' entregas'),chosen?n(sum(filas))+' '+chosen.unit:'',n(uniq(filas.map(r=>r.warehouse)).length)+' bodega(s)'].filter(Boolean).join(' · ');
   return;
  }
  const gruposVista=varias?grupos.filter(deVarias).map(g=>{
   const rows=g.rows.filter(r=>g.repetidos.has(r.ref));
   return {...g,veces:count(rows),cant:sum(rows),last:rows[0].date,sedes:uniq(rows.map(r=>r.warehouse))};
  }):grupos;
  const value=g=>order==='veces'||!chosen?g.veces:g.cant;
  const sorted=gruposVista.slice().sort(chosen&&order==='cantidad'?porCantidad:(x,y)=>(order==='nombre'?0:order==='reciente'?y.last.localeCompare(x.last):value(y)-value(x))||ord.compare(x.nombre,y.nombre)||ord.compare(x.doc,y.doc));
  const visible=sorted;
  if(!visible.length)return vacio(target,varias?'No se repite el mismo artículo en distintas bodegas durante el período.':'No se registraron entregas a personas en este período.');
  const table=tabla(target,[porEquipo?'Equipo':'Persona',...(chosen?['Cantidad']:[]),'Veces','Última entrega']);
  const max=gruposVista.reduce((a,g)=>Math.max(a,chosen?g.cant:g.veces),0);
  for(const g of visible){
   const ver=()=>{persona=g.k;target.scrollTop=0;pintarPersonas();};
   const meter=el('progress');meter.max=max;meter.value=chosen?g.cant:g.veces;meter.setAttribute('aria-hidden','true');
   const cantidad=el('strong',n(chosen?g.cant:g.veces));cantidad.append(meter);
   const btn=dos(g.nombre,g.doc,ver);
   if(datos.warehouse==='all')btn.append(el('small',g.sedes.map(nombre).join(' · ')));
   const tr=row(table,[btn,cantidad,...(chosen?[n(g.veces)]:[]),day(g.last)],ver);
   if(meter.value===max)tr.classList.add('lider');
   if(deVarias(g))tr.classList.add('entreBodegas');
  }
  $('pieR').textContent=n(visible.length)+' de '+n(gruposVista.length)+' '+etiqueta+' · '+(varias?'Solo artículos recibidos en distintas bodegas.':'Selecciona una fila para ver cada entrega.');
 }
 const esBaja=a=>/^dad[oa](?:\/[oa])? de baja$/.test(fold(a.state));
 function restablecerEquipos(tipo){
  soloBajas=false;
  grupoEquipo=tipo&&typeof tipo==='object'?tipo:null;
  $('tipoEquipo').value=grupoEquipo?grupoEquipo.tipo:tipo;
  $('dueña').value='';
  $('equipoQ').value='';
  $('tablaEquipos').scrollTop=0;
 }
 function equipos(){
  if(!datos||vista!=='equipos')return;
  delete $('indicadores').dataset.activos;
  $('alertaR').hidden=true;$('notaR').hidden=false;$('indicadores').hidden=false;
  const query=fold($('equipoQ').value),own=$('dueña').value;
  const choose=o=>{soloBajas=false;$('dueña').value=o;$('equipoQ').value='';equipos();};
  const tipo=$('tipoEquipo').value;
  const esYt=a=>/^y/i.test(a.clase);
  const clase=tipo==='Columna'?'Columna':tipo?'YT':'';
  const catalogo=datos.equipment.filter(a=>!clase||(clase==='YT'?esYt(a):!esYt(a)));
  const porModelo=tipo==='28'||tipo==='29';
  const coincide=a=>{
   if(!grupoEquipo)return true;
   const {grupo,claves,item}=grupoEquipo;
   if(a.inventoryItem!==item)return false;
   const k=a.inventoryGroup;
   if(grupo==='here')return claves.includes(k);
   if(grupo==='elsewhere')return sedesSK.some(([id])=>id===k)&&!claves.includes(k);
   return k===grupo;
  };
  const all=catalogo.filter(a=>(!porModelo||a.clase.replace(/[^0-9]/g,'')===tipo)&&coincide(a));
  $('quitarGrupo').hidden=!grupoEquipo;
  $('tituloEquipos').textContent=grupoEquipo?(clase==='YT'?'YT':'Columnas')+' · '+grupoEquipo.etiqueta:'YT y columnas de todas las bodegas';
  const prov=all.filter(x=>x.owner==='Providencia'),sand=all.filter(x=>x.owner==='Sandra K.');
  const yt=a=>a.filter(esYt).length;
  function stats(a){return n(yt(a))+' YT · '+n(a.length-yt(a))+(a.length-yt(a)===1?' columna':' columnas');}
  $('indicadores').replaceChildren();
  const titulo=clase==='YT'?'YT registradas':clase==='Columna'?'Columnas registradas':'Equipos registrados';
  const total=stat(titulo,n(catalogo.length),clase?'Todas las minas y estados':stats(catalogo),()=>{restablecerEquipos(clase);equipos();},'stock');
  total.title='Ver todas las fichas'+(clase==='YT'?' de YT':clase==='Columna'?' de columnas':'');
  stat('Propiedad de Sandra K.',n(sand.length),stats(sand),()=>choose('Sandra K.'),'entrega');
  stat('Propiedad de Providencia',n(prov.length),stats(prov),()=>choose('Providencia'),'externos');
  // Mantener el orden de Consultas, también al filtrar por bajas.
  const lugarDe=lugarFicha;
  const visibles=all.filter(a=>(!own||a.owner===own)&&match(fold([a.clase.replace(/\s/g,''),lugarDe(a),a.clase,a.number,a.serial,a.brand,a.owner,a.state,a.location,a.area,a.mine,a.assetId].join(' ')),query));
  const bajas=visibles.filter(esBaja);
  if(grupoEquipo){
   stat(grupoEquipo.etiqueta,n(visibles.length),'En la lista actual',null,grupoEquipo.grupo==='retired'?'bajas':'');
  }else{
   const selector=stat(soloBajas?'Solo bajas · Quitar filtro':'Dados de baja',n(bajas.length),stats(bajas),()=>{soloBajas=!soloBajas;equipos();},'bajas');
   selector.setAttribute('aria-pressed',String(soloBajas));selector.title=soloBajas?'Mostrar todos los estados':'Ver solo las bajas de la selección';
  }
  const list=soloBajas?bajas:visibles;
  const otras=all.length-prov.length-sand.length;
  const unidad=clase==='YT'?'YT':clase==='Columna'?'columnas':'fichas';
  const sinModelo=porModelo?catalogo.filter(a=>!['28','29'].includes(a.clase.replace(/[^0-9]/g,''))).length:0;
  $('equipoTotal').textContent=n(list.length)+' de '+n(grupoEquipo?all.length:catalogo.length)+' '+unidad+
   (sinModelo?' · '+n(sinModelo)+' sin modelo confirmado':'')+(otras?' · Otra mina o sin dato '+n(otras):'');
  const t=tabla($('tablaEquipos'),['#','Clase','Marca','Serial','Mina propietaria','Ubicación registrada','Estado','Consumos']);
  for(const a of list){
   const ver=a.assetId?()=>maquinas.ficha(a.assetId,{datos,inicio:'',fin:''}):null;
   const lugar=lugarDe(a);
   const tr=row(t,[a.number||'—',a.clase,a.brand||'—',a.serial||'—',a.owner||'Sin dato',uniq([a.mine,a.area,lugar].filter(Boolean)).join(' · ')||'—',a.state||'—',ver?button('Ver',ver,'filaBtn'):'—'],ver);
   if(a.modelSourceAt)tr.children[1].title='Modelo según SK Web Admin · '+stamp.format(new Date(a.modelSourceAt));
   if(a.location)tr.title='Ubicación registrada · '+a.location;
   if(a.owner==='Providencia')tr.classList.add('externo');
   if(esBaja(a))tr.classList.add('baja');
  }
  if(!list.length)vacio($('tablaEquipos'),sinModelo?'Hay YT pendientes de identificar por modelo. Pulsa «YT registradas» para ver la clase completa.':'No hay equipos que coincidan con los filtros.');
  $('notaR').textContent='La mina propietaria se toma de la ficha del equipo. Pulsa una ficha para ver todos sus consumos de Producción, incluso si el equipo está dado de baja.';
  const conModeloLocal=catalogo.find(a=>a.modelSourceAt);
  if(conModeloLocal)$('notaR').textContent+=' Los modelos completados con SK Web Admin corresponden a la sincronización del '+stamp.format(new Date(conModeloLocal.modelSourceAt))+'.';
 }
 function pintar(){if(vista==='equipos')equipos();else actualizarLista();}
 function modo(m,tipo=''){
  vista=m;const eq=m==='equipos';
  if(eq){cuadro.ocultar();metricas.limpiar();delete $('indicadores').dataset.detalle;restablecerEquipos(tipo);}
  $('filtrosEquipo').hidden=!eq;$('filtrosGeneral').hidden=eq;$('equipos').hidden=!eq;$('consulta').hidden=eq;$('agrupacion').hidden=eq;
  if(datos)pintar();
 }
 function limpiar(){
  cuadro.limpiar();metricas.limpiar();subgrupo='';$('buscarPor').value='elemento';$('familiaR').value='YT29';$('campoFamilia').hidden=true;
  $('tituloBuscar').textContent='Elemento';$('elemento').placeholder='Busca por nombre o código';
  cerrarMeses();cerrarFichas();fichasPorItem.clear();pendientesPorItem.clear();origenActivos(null);soloBajas=false;grupoEquipo=null;$('saldosR').hidden=true;datos=null;items=[];bodegas={};seleccion='';carpeta='';resetPanel();sort='nombre';asc=true;
  for(const id of ['elemento','inicioR','finR','equipoQ','dueña','tipoEquipo'])$(id).value='';
  for(const id of ['horaCorte','tablaEquipos','listaR','elementosR','indicadores','descR','pieR','notaR','ordenR','saldosR','alertaR'])$(id).replaceChildren();
  fechasMes();$('alertaR').hidden=true;$('vistaDatos').hidden=true;
 }
 function recibir(data,nombres){
  if(datos&&datos.warehouse!==data.warehouse)resetPanel();
  cerrarMeses();cerrarFichas();preparar(data);datos=data;bodegas=nombres||{};origenActivos(data);
  if(carpeta&&!items.some(t=>t.group===carpeta)){seleccion='';resetPanel();}
  $('horaCorte').textContent='Consulta · '+stamp.format(new Date(data.asOf));
  $('vistaDatos').hidden=false;pintar();
 }
 $('buscarPor').onchange=()=>{cambiarBusqueda();$('elemento').focus();};
 $('familiaR').onchange=()=>{cambiarBusqueda();$('elemento').focus();};
 $('elemento').oninput=()=>{cuadro.quitarSeleccion(true);seleccion='';$('elementosR').scrollTop=0;resetPanel();actualizarLista();};
 $('elemento').onkeydown=e=>{if(e.key==='Enter'&&estado?.lista.length&&!seleccion){seleccion=estado.lista[0].key;resetPanel();actualizarLista();}};
 $('periodoR').onchange=()=>{const k=$('periodoR').value;if(k==='manual'){$('inicioR').focus();return;}fechasMes(k);resetPersona();actualizarLista();};
 for(const k of ['inicioR','finR'])$(k).onchange=()=>{$('periodoR').value='manual';resetPersona();actualizarLista();};
 $('todosR').onclick=()=>{if(carpeta){$('buscarPor').value='elemento';$('familiaR').value='YT29';}cambiarBusqueda();};
 $('limpiarR').onclick=()=>{fechasMes();cambiarBusqueda();$('elemento').focus();};
 $('porEquipo').onclick=()=>{porEquipo=!porEquipo;resetPersona();actualizarLista();};
 $('varias').onclick=()=>{varias=!varias;resetPersona();boton('varias',varias);if(estado?.chosen)actualizarLista();else pintarPersonas();};
 $('ordenR').onchange=()=>{$('listaR').scrollTop=0;if(carpeta)maquinas.filtrar();else pintarPersonas();};
 $('volverR').onclick=()=>{
  if(!carpeta&&estado?.chosen?.equipmentType){
   abrirEquipos(estado.chosen.equipmentFilter||estado.chosen.equipmentType);return;
  }
  if(!carpeta&&estado?.chosen?.fixed&&Array.isArray(datos?.assets)){abrirFichas(estado.chosen);return;}
  if(carpeta)maquinas.volver();else{persona='';pintarPersonas();}};
 $('equipoQ').oninput=$('dueña').onchange=()=>equipos();
 $('quitarGrupo').onclick=()=>{restablecerEquipos($('tipoEquipo').value);equipos();};
 $('tipoEquipo').onchange=()=>{grupoEquipo=null;soloBajas=false;$('tablaEquipos').scrollTop=0;equipos();};
 fechasMes();return {modo,recibir,limpiar,listo:()=>!!datos};
};
