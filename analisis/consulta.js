'use strict';
window.crearConsultaSK=({metricas,$,el,n,fold,match,ord,day,button,row,tabla,vacio,dos,vigente,grupo,abrirGrupo,abrirEquipo})=>{
 const api=window.analisis;
 let base=null,clave='',periodo=null,espera,version=0,ultima=null,dialogo=null,seleccion='',filtro='';
 const colores={epp:'#c46527',fijo:'#155681',comun:'#159282',otro:'#9b9da8',con:'#138271',sin:'#c0d4df'};
 const nombres={epp:'EPP',fijo:'Activos fijos',comun:'Comunes',otro:'Sin clasificar',con:'Con movimientos',sin:'Sin movimientos'};
 const doc=v=>fold(v).replace(/[.\s-]/g,'');
 const textoPersona=p=>p.person||p.document||'Sin nombre';
 const key=r=>JSON.stringify([r.warehouse,r.id,r.line||1]);
 function crearSVG(tag,attrs){
  const x=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v);
  return x;
 }
 function bordeEpp(svg,anillo,inicio,longitud,{r,boton}){
  const borde=crearSVG('g',{class:'arcosReposicion'});
  const clases=['arcoSi','arcoNo','','arcoSinDato'];
  const textos=['Con reposición · '+r.porcentaje,'Sin reposición · '+r.porcentajeNo,'','Sin respuestas válidas'];
  for(const tramo of window.reposicionSK.tramos(r,inicio,longitud)){
   const {estado,longitud:l}=tramo;
   const arco=crearSVG('circle',{...anillo,r:57.5,'stroke-width':7.5,class:clases[estado]+' met-g'+estado,
    'stroke-dasharray':l+' '+(100-l),'stroke-dashoffset':-tramo.inicio});
   const titulo=crearSVG('title',{});
   titulo.textContent='EPP · '+textos[estado]+(r.base?' ('+n(r.grupos[estado])+' de '+n(r.base)+')':'');
   arco.append(titulo);borde.append(arco);
  }
  borde.addEventListener('click',()=>boton.click());
  svg.append(borde);
 }
 function dona(titulo,filas,pie,onClick,nota,{etiqueta='registros',reposicion}={}){
  const caja=el('section',undefined,'donaSK tarjeta'),total=filas.reduce((v,[,cantidad])=>v+cantidad,0);
  const cab=el('div',undefined,'donaCab');
  cab.append(el('h2',titulo),el('small',pie||''));
  caja.append(cab);
  if(nota){
   caja.append(el('p',nota,'sinCorte'));return caja;
  }
  const cont=el('div',undefined,'donaContenido'),graf=el('div',undefined,'aro');
  const svg=crearSVG('svg',{viewBox:'0 0 108 108','aria-hidden':true});
  const anillo={cx:54,cy:54,r:46,fill:'none','stroke-width':11,'stroke-linecap':'butt',pathLength:100,transform:'rotate(-90 54 54)'};
  svg.append(crearSVG('circle',{...anillo,stroke:'#e6edf0'}));
  const centro=el('div');
  centro.append(el('b',n(total)),el('small',etiqueta));
  graf.append(svg,centro);
  const leyenda=el('div',undefined,'leyendaSK');
  let pos=0;
  for(const [k,c] of filas){
   const pct=total?100*c/total:0;
   const titulo=nombres[k]+' · '+n(c)+' · '+n(Math.round(pct*10)/10)+' %';
   const activar=()=>onClick(k),linea=button('',activar,'renglonSK '+k);
   linea.title=titulo;linea.setAttribute('aria-label',titulo);
   linea.append(el('i'),el('span',nombres[k]),el('strong',n(c)),el('small',pct>0&&pct<1?'<1 %':Math.round(pct)+' %'));
   if(k==='otro')linea.disabled=true;
   leyenda.append(linea);
   const detalle=k==='epp'&&reposicion&&metricas.adjuntarReposicion(linea,reposicion.filas,periodo,reposicion.q);
   if(c){
    const valor=filas.filter(([,x])=>x>0).length===1?pct:Math.max(.05,pct-Math.min(.65,pct*.12));
    const arco=crearSVG('circle',{...anillo,stroke:colores[k],'stroke-dasharray':valor+' '+(100-valor),'stroke-dashoffset':-pos});
    const title=crearSVG('title',{});title.textContent=titulo;arco.append(title);
    if(k!=='otro'){arco.classList.add('sector');arco.addEventListener('click',activar);}
    svg.append(arco);
    if(detalle)bordeEpp(svg,anillo,pos,valor,detalle);
   }
   pos+=pct;
  }
  cont.append(graf,leyenda);caja.append(cont);return caja;
 }
 function cerrar(){if(dialogo){dialogo.close();dialogo.remove();dialogo=null;}}
 function ventana(titulo,nota){
  cerrar();
  const d=el('dialog',undefined,'detalleSK'),cab=el('div',undefined,'detalle-cabecera');
  cab.append(el('h2',titulo),button('Cerrar',()=>d.close()));
  const zona=el('div',undefined,'scrollR');
  d.setAttribute('aria-label',titulo);d.append(cab,el('p',nota,'subDetalle'),zona);
  d.onclose=()=>{if(dialogo===d)dialogo=null;d.remove();};
  document.body.append(d);d.showModal();dialogo=d;return zona;
 }
 function entradas(datos,inicio,fin,campos){
  const enRango=r=>(datos.warehouse==='all'||datos.warehouse===r.warehouse)&&vigente(r,inicio,fin);
  const mov=Array.isArray(datos.deliveries)?datos.deliveries.filter(enRango):null;
  const categorias=new Map(),porNombre=new Map(),porActivo=new Map();
  for(const i of datos.items){
   categorias.set(i.itemId,grupo(i));
   const k=fold(i.itemName);
   porNombre.set(k,porNombre.has(k)?'otro':grupo(i));
  }
  for(const a of datos.assets||[])if(a.assetId&&a.inventoryItem)porActivo.set(a.assetId,a.inventoryItem);
  const tipo=r=>r.group?'repuesto':r.fixed?'fijo':categorias.get(r.itemId)||categorias.get(porActivo.get(r.assetId))||porNombre.get(fold(r.itemName))||'otro';
  const adicionales=(campos?.assetDeliveries||[]).filter(enRango);
  const unicas=new Map((mov||[]).map(r=>[key(r),r]));
  for(const r of adicionales)unicas.set(key(r),r);
  const entregas=[...unicas.values()];
  const cortes=arr=>Array.isArray(arr)?arr.filter(enRango):null;
  const prestamos=cortes(campos?.loans),traslados=cortes(campos?.transfers);
  const tipoSalida=r=>r.kind==='delivery'&&r.assetId?'fijo':tipo(r);
  const contar=(filas,salida)=>{
   const res={epp:0,fijo:0,comun:0,otro:0};
   for(const r of filas||[]){
    const k=salida?tipoSalida(r):tipo(r);
    if(k!=='repuesto')res[k]++;
   }
   if(!res.otro)delete res.otro;
   return Object.entries(res);
  };
  const ingresos=cortes(campos?.incomes);
  return {ingresos,entregas,epp:entregas.filter(r=>tipoSalida(r)==='epp'),prestamos,traslados,porActivo,distribucionI:contar(ingresos,false),distribucionE:contar(entregas,true),entregasOk:mov!==null,completo:mov!==null&&!!prestamos&&!!campos?.assetDeliveries&&!campos.assetNotice};
 }
 function directorio(datos,info){
  const mapa=new Map(),ids=new Map(),docs=new Map();
  const agregar=(m,k,g)=>{if(k)m.set(k,m.has(k)?null:g);};
  const completo=Array.isArray(datos.personal)&&!datos.personalNotice;
  for(const [i,p] of (datos.personal||[]).entries()){
   const k='p:'+String(p.personId||p.document||i);
   if(mapa.has(k))continue;
   const g={...p,k,registrada:true,movs:[]};mapa.set(k,g);
   agregar(ids,p.personId,g);agregar(docs,doc(p.document),g);
  }
  const personas=[...mapa.values()];
  for(const r of [...info.entregas,...(info.prestamos||[])]){
   const d=doc(r.document),porId=ids.get(r.personId),porDoc=docs.get(d);
   let g=porId||porDoc;
   if(porId&&d&&doc(porId.document)&&d!==doc(porId.document))g=null;
   if(!g){
    if(!r.personId&&!d&&!r.person)continue;
    const k='h:'+(d||r.personId||key(r));
    if(!mapa.has(k))mapa.set(k,{person:r.person,document:r.document,company:r.company,position:'',registrada:false,movs:[],k});
    g=mapa.get(k);
   }
   g.movs.push(r);
  }
  // Si la fecha falta, no afirmar que el funcionario nunca recibió el artículo.
  for(const r of datos.deliveries||[]){
   if(r.date)continue;
   const p=ids.get(r.personId)||docs.get(doc(r.document));
   if(p)p.sinFecha=true;
  }
  const cantidad=personas.filter(p=>p.movs.length>0).length;
  return {list:[...mapa.values()],cantidad,total:personas.length,completo};
 }
 function listarPersonas({datos,info,personal,nombre,escoger}){
  const q=fold($('elemento').value),nd=doc(q);
  const filas=personal.list.filter(p=>(!filtro||p.registrada&&((filtro==='con')===!!p.movs.length))&&
   (!q||match(fold(p.person),q)||nd&&doc(p.document).includes(nd))).sort((a,b)=>
    Number(!!nd&&doc(b.document)===nd)-Number(!!nd&&doc(a.document)===nd)||ord.compare(textoPersona(a),textoPersona(b))||ord.compare(a.document,b.document));
  const candidatos=filas.filter(p=>nd&&doc(p.document)===nd);
  if(!filas.some(p=>p.k===seleccion))seleccion='';
  if(!seleccion&&q&&(candidatos.length===1||filas.length===1))seleccion=(candidatos[0]||filas[0]).k;
  const elegida=filas.find(p=>p.k===seleccion);
  const holder=$('elementosR'),target=$('listaR'),scroll=holder.scrollTop;
  $('catalogoTitulo').textContent='Funcionarios · '+n(filas.length);
  $('todosR').hidden=!filtro&&!q&&!seleccion;$('todosR').textContent='Ver todos';
  $('verFichas').hidden=true;$('volverR').hidden=true;
  $('ordenR').parentElement.hidden=true;
  const fuente=datos.personalNotice||(!personal.completo?'No se pudo consultar Personal. Pulsa Actualizar para volver a intentarlo.':'');
  const corte=Date.parse(datos.personalAsOf);
  $('notaR').textContent=[fuente,personal.completo&&Number.isFinite(corte)?'Personal al '+new Date(corte).toLocaleString('es-CO',{timeZone:'America/Bogota'}):'', 'La consulta muestra entregas y préstamos al funcionario en el período elegido.'].filter(Boolean).join(' · ');
  const estado=p=>p.movs.length?n(p.movs.length):!info.completo?(!periodo?'Consultando…':'Sin confirmar'):p.sinFecha?'Sin fecha':'Sin movimientos';
  const t=tabla(holder,['Nombre y documento','Movimientos']);
  for(const p of filas){
   const ver=()=>{seleccion=p.k;target.scrollTop=0;escoger();
    if(matchMedia('(max-width:940px)').matches)document.querySelector('.receptores').scrollIntoView({block:'start'});};
   const extra=[p.document,p.company,!p.registrada?'Solo en el histórico':''].filter(Boolean).join(' · ');
   const tr=row(t,[dos(textoPersona(p),extra,ver),el('span',estado(p),p.movs.length?'conMov':'sinMov')],ver);
   if(p===elegida)tr.setAttribute('aria-selected','true');
  }
  if(!filas.length)vacio(holder,!personal.completo?'No hay coincidencias en entregas. No se pudo comprobar el registro en Personal.':filtro?'No hay coincidencias en este grupo.':q?'No se encontró en Personal. Prueba con el documento completo.':'No hay personas registradas.');
  holder.scrollTop=scroll;
  $('nivelR').textContent=elegida?elegida.registrada?'FUNCIONARIO REGISTRADO':'REGISTRO HISTÓRICO':'PERSONAL';
  $('descR').textContent=elegida?textoPersona(elegida):filtro==='sin'?'Sin movimientos':filtro==='con'?'Con movimientos':'Movimientos por funcionario';
  $('pieR').textContent=elegida?[elegida.document&&'Doc. '+elegida.document,elegida.position,elegida.company].filter(Boolean).join(' · '):'Consulta por nombre o por documento.';
  target.dataset.vista='detalle';
  if(!elegida){
   vacio(target,filas.length?'Selecciona un funcionario para ver sus movimientos.':!personal.completo?'Directorio de Personal no disponible.':filtro?'Cambia el filtro de movimientos.':/^\d+$/.test(nd)?'Documento no registrado en Personal.':'Sin coincidencias en Personal.');
   return;
  }
  if(!elegida.movs.length){
   vacio(target,!info.completo?(!periodo?'Consultando movimientos…':'Histórico incompleto. No se puede confirmar si hubo movimientos.'):elegida.sinFecha?'Sin movimientos en el período. Tiene entregas sin fecha.':'Sin movimientos');return;
  }
  const tablaMov=tabla(target,['Fecha','Elemento','Bodega','Cantidad']);
  for(const r of elegida.movs.slice().sort((a,b)=>b.date.localeCompare(a.date))){
   row(tablaMov,[dos(day(r.date),r.date.slice(11)),dos(r.itemName||r.assetLabel,r.kind==='loan'?'Préstamo':r.equipmentLabel),nombre(r.warehouse),n(r.quantity)+' '+(r.unit||'')]);
  }
 }
 function movimientosAF(arr,titulo,nombre){
  const cont=ventana(titulo,'Movimientos del período seleccionado. Se muestran separados de las entregas de consumo.');
  const t=tabla(cont,['Fecha','Activo','Bodega de origen','Destino','Funcionario']);
  for(const r of arr.slice().sort((a,b)=>b.date.localeCompare(a.date))){
   row(t,[day(r.date),dos(r.itemName,r.assetLabel||r.assetId),nombre(r.warehouse),r.destination||(r.destinationWarehouseId?nombre(r.destinationWarehouseId):'—'),r.person||(r.carrier?'Transporte · '+r.carrier:'—')]);
  }
 }
 function piezas(datos,chosen,inicio,fin){
  const m=new Map();
  for(const a of [...(datos.equipment||[]),...(datos.assets||[])]){
   if(a.inventoryItem===chosen.itemId&&a.assetId)m.set(a.assetId,a);
  }
  const rep=datos.consumptions?.filter(r=>m.has(r.assetId)&&vigente(r,inicio,fin));
  const otros=datos.deliveries?.filter(r=>m.has(r.equipmentId)&&vigente(r,inicio,fin));
  if(!chosen.equipmentType&&!rep?.length&&!otros?.length)return;
  const mostrar=()=>{
   const c=ventana('Consumos de '+chosen.itemName,'Repuestos de Producción y entregas vinculadas por equipo. Las cantidades se muestran por referencia.');
   const t=tabla(c,['Fecha','Equipo','Repuesto o elemento','Cantidad','Origen']);
   for(const r of [...(rep||[]),...(otros||[])].sort((a,b)=>b.date.localeCompare(a.date))){
    const id=r.assetId||r.equipmentId,f=m.get(id);
    const ver=r.assetId?()=>abrirEquipo(id,{datos,inicio,fin}):null;
    row(t,[day(r.date),dos([f.clase,f.brand||f.serial||f.number].filter(Boolean).join(' · '),f.serial,ver),r.partName||r.itemName,n(r.quantity)+' '+(r.unit||''),r.origin||r.warehouse],ver);
   }
  };
  const cantidad=(rep?.length||0)+(otros?.length||0);
  const b=button('',mostrar,'piezasSK');b.disabled=!cantidad;
  b.append(el('span','Consumo de repuestos'),el('b',!rep&&chosen.equipmentType?'—':n(cantidad)),el('small',cantidad?'Ver registros por equipo ›':!rep?'Sin información':'Sin consumos en el período'));
  $('indicadores').append(b);
 }
 function actualizar(){
  if(!ultima)return;
  const {datos,inicio,fin,chosen,nombre,modo,escoger}=ultima;
  const cuadro=$('panorama'),contexto=$('contextoR');
  cuadro.replaceChildren();contexto.replaceChildren();
  const info=entradas(datos,inicio,fin,periodo);
  const persona=modo==='funcionario';
  if(!chosen){
   const personal=directorio(datos,info);
   const incompleto=!periodo?'Consultando ingresos…':!info.ingresos?periodo.incomeNotice||'Ingresos sin confirmar.':'';
   const fuente=!personal.completo?datos.personalNotice||'Personal no está disponible. Pulsa Actualizar.':!info.completo?'Hay '+n(personal.total)+' personas registradas. Movimientos sin confirmar.':'';
   const grafPersonal=dona('Personas registradas',[['con',personal.cantidad],['sin',personal.total-personal.cantidad]],'Personal',k=>{filtro=k;seleccion='';abrirGrupo('funcionario');},fuente,{etiqueta:'personas'});
   const ig=dona('Ingresos',info.distribucionI,'Por artículo',abrirGrupo,incompleto);
   const reposicion={filas:info.epp,q:{warehouse:datos.warehouse,from:inicio,to:fin,general:true}};
   const eg=dona('Entregas',info.distribucionE,'Por artículo',abrirGrupo,!info.entregasOk?'Entregas sin confirmar.':!periodo?'Consultando entregas…':'',{reposicion});
   cuadro.append(ig,eg,grafPersonal);
   if(persona)listarPersonas({datos,info,personal,nombre,escoger});
  }
  if(chosen&& !chosen.fixed)return;
  const corresponde=r=>!chosen||r.itemId===chosen.itemId||info.porActivo.get(r.assetId)===chosen.itemId;
  if(!persona){
   for(const [arr,nombreMov] of [[info.prestamos,'Préstamos'],[info.traslados,'Traslados']]){
    const lista=arr?.filter(corresponde);
    if(!lista)continue;
    const b=button(nombreMov+' · '+n(lista.length),()=>movimientosAF(lista,nombreMov+' de activos fijos',nombre),'movAF');
    b.disabled=!lista.length;contexto.append(b);
   }
   if(contexto.childElementCount)contexto.prepend(el('b','Activos fijos'));
  }
  let texto=(!chosen&&!persona?'Cada registro cuenta un artículo por movimiento. Repuestos aparte.':'');
  if(!periodo)texto=persona?'Consultando préstamos…':'Consultando movimientos de activos…';
  else if(periodo.assetNotice)texto=(persona&&!info.prestamos?'Solo se muestran entregas. ':'')+periodo.assetNotice;
  else if(periodo.incomeNotice&&info.ingresos&&!chosen)texto=periodo.incomeNotice;
  if(texto)contexto.append(el('span',texto));
  contexto.hidden=!contexto.childElementCount;
 }
 function ocultar(){
  ultima=null;
  for(const id of ['panorama','contextoR']){$(id).hidden=true;$(id).replaceChildren();}
 }
 function limpiar(){
  ocultar();cerrar();base=null;periodo=null;seleccion='';filtro='';clave='';version++;clearTimeout(espera);
 }
 function pintar(ctx){
  const {datos,inicio,fin,chosen}=ctx;
  ocultar();
  if(chosen&&!chosen.fixed)return;
  if(chosen?.fixed)piezas(datos,chosen,inicio,fin);
  ultima=ctx;$('panorama').hidden=!!chosen;
  const k=[datos.warehouse,inicio,fin].join('|');
  if(base!==datos||clave!==k){
   base=datos;clave=k;periodo=null;
   const ticket=++version;
   clearTimeout(espera);
   const local=()=>({incomes:datos.incomes||null,loans:datos.loans||null,transfers:datos.transfers||null,assetDeliveries:datos.assetDeliveries||null,incomeNotice:datos.incomeNotice||'',assetNotice:datos.assetNotice||''});
   if(!api?.periodo)periodo=local();
   else espera=setTimeout(async()=>{
    if(ticket!==version)return;
    try{
     const r=await api.periodo({warehouse:datos.warehouse,from:inicio,to:fin});
     if(ticket!==version)return;
     periodo=r||local();
    }catch{
     if(ticket!==version)return;
     periodo={...local(),incomeNotice:'No se pudieron confirmar los ingresos.',assetNotice:'Movimientos de activos sin confirmar. Pulsa Actualizar.'};
    }
    actualizar();
   },160);
  }
  actualizar();
 }
 function quitarSeleccion(todo=false){seleccion='';if(todo)filtro='';}
 return {pintar,limpiar,ocultar,quitarSeleccion};
};
