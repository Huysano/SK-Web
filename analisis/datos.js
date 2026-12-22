// Análisis de SK Web. Reglas de presentación compartidas con el programa de consultas.
// El navegador solo recibe el resultado de las consultas autorizadas por la central.
const crearConsultasSK=(()=>{
'use strict';

const modelo=(()=>{
const bodegas={all:'Mina Sandra K.',central:'Plaza Blending',production:'Producción',desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'};
const tipos={blendingDeliveries:'Entrega',blendingIncomes:'Ingreso de Plaza',warehouseQuantityHistory:'Ajuste de inventario',novelties:'Novedad de activo',consumptions:'Consumo',incomes:'Ingreso de repuesto',actas:'Acta',warehouseInventories:'Inventario de bodega',workFrontReports:'Reporte de labor',warehouseMovements:'Movimiento de bodega',incomeHistory:'Cambio de ingreso',inventoryCounts:'Conteo físico'};
const comunes=['warehouseMovements','incomes','consumptions','warehouseInventories'];
const series={central:['blendingDeliveries','blendingIncomes','warehouseQuantityHistory','novelties','consumptions','incomes','actas','warehouseInventories','workFrontReports'],production:[...comunes,'incomeHistory','inventoryCounts'],desmin:comunes,obras:comunes,selectivos:comunes};
series.all=[...new Set(Object.values(series).flat())];
const detalle={name:'Nombre',expected:'Saldo anterior',physical:'Conteo físico',difference:'Diferencia',
 id:'Identificador',itemId:'Código del elemento',partId:'Código del repuesto',assetId:'Código del activo',loanId:'Préstamo',incomeId:'Ingreso',reversalOf:'Reversión de',sourceDeliveryId:'Entrega de origen',sourceMovementId:'Movimiento de origen',sourceLoanId:'Préstamo de origen',sourceWarehouseId:'Bodega de origen',destinationWarehouseId:'Bodega de destino',
 movementType:'Tipo de movimiento',deliveryType:'Salida',incomeType:'Ingreso',recordType:'Registro',exitKind:'Clase de salida',kind:'Clase',action:'Acción',tipo:'Tipo',status:'Estado',syncState:'Sincronización',reversed:'Revertido',reversado:'Reversado',deleted:'Eliminado',pending:'Pendiente',syncRejected:'Rechazado',returned:'Devuelto',
 fecha:'Fecha',fechaISO:'Fecha de operación',date:'Día',at:'Fecha del cambio',createdAt:'Creación',recordedAt:'Registro',updatedAt:'Modificación',sourceCreatedAt:'Creación en origen',occurredAt:'Ocurrencia',syncedAt:'Sincronización',returnedAt:'Devolución',closedAt:'Cierre',fechaNovedad:'Fecha de novedad',horaNovedad:'Hora de novedad',turno:'Turno',shift:'Turno',
 itemName:'Elemento',partName:'Repuesto',nombreRepuesto:'Repuesto',noItem:'N.º de elemento',assetLabel:'Activo',tipoEquipo:'Equipo',maquina:'Máquina',assetClass:'Clase de activo',assetLocation:'Ubicación del activo',assetStatus:'Estado del activo',clase:'Clase',marcaInterna:'Marca interna',modelo:'Modelo',serial:'Serie del activo',numeroYT:'Número YT',elemento:'Elemento',nombre:'Nombre',responsableNombre:'Responsable',nombreResponsable:'Responsable',operatorName:'Operador',recordedByName:'Registró',registradoPorNombre:'Registró',actorName:'Registró',shiftKeeperName:'Bodeguero',recipientName:'Recibió',recipientCompany:'Empresa receptora',broughtByName:'Entregó',returnedByName:'Devolvió',personName:'Persona',mechanicName:'Mecánico',bodegueroNombre:'Bodeguero',nombreBodeguero:'Bodeguero',
 ownerMine:'Mina',mina:'Mina',mine:'Mina',minaOrigen:'Mina de origen',areaAsignada:'Área asignada',area:'Área',ubicacion:'Ubicación',nivel:'Nivel',corte:'Corte',lugar:'Lugar',location:'Ubicación',origin:'Origen',origen:'Origen',originMine:'Mina de origen',destination:'Destino',destinationArea:'Área de destino',destinationMine:'Mina de destino',recipientArea:'Área receptora',estado:'Estado',
 quantity:'Cantidad',cantidad:'Cantidad',unit:'Unidad',balanceBefore:'Saldo anterior',balanceAfter:'Saldo posterior',delta:'Variación',observedQuantity:'Conteo físico',difference:'Diferencia',actaId:'Identificador de acta',actaNumero:'Número del acta',consecutivo:'Consecutivo',observaciones:'Observaciones',observacion:'Observación',notes:'Notas',note:'Nota',descripcion:'Descripción',description:'Descripción',descripcionNovedad:'Descripción de la novedad',detalle:'Detalle',motivo:'Motivo',novedad:'Novedad',reason:'Motivo'
};
const grupos={rows:'Elemento contado',before:'Antes',after:'Después',assetBefore:'Activo anterior',assetAfter:'Activo posterior',lines:'Línea',items:'Elemento',parts:'Repuesto',accessories:'Accesorio',movements:'Movimiento'};
const nombres={transfer_in:'Traslado recibido',transfer_out:'Traslado enviado',loan:'Préstamo',return:'Devolución',income:'Ingreso',consumption:'Consumo',initial:'Saldo inicial','warehouse-return':'Devolución a bodega','warehouse-out':'Salida de bodega',delivery:'Entrega',adjustment:'Ajuste',synced:'Sincronizado',pending:'Pendiente',closed:'Cerrado',rejected:'Rechazado',...bodegas};
const objeto=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const texto=v=>typeof v==='string'&&v.trim()?v.trim():'';
const numero=v=>typeof v==='number'&&Number.isFinite(v);
const dia=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const elegir=(...vals)=>vals.map(texto).find(Boolean)||'';
function filtros(raw){
 const fail=()=>{throw Error('Revisa la bodega y los filtros de consulta.');};
 if(!objeto(raw)||Object.keys(raw).some(k=>!['warehouse','series','from','to','search','limit'].includes(k)))fail();
 const {warehouse,series:tipo='',from='',to='',search='',limit=50}=raw;
 if(![warehouse,tipo,from,to,search].every(s=>typeof s==='string'&&!s.includes('\0'))||!Object.hasOwn(series,warehouse)||!['',...series[warehouse]].includes(tipo)||search.length>200||![25,50,100,200].includes(limit))fail();
 if((from&&!dia(from))||(to&&!dia(to))||(from&&to&&from>to))throw Error('Revisa las fechas. La fecha inicial debe ser anterior o igual a la final.');
 const q={warehouse,series:tipo?[tipo]:[...series[warehouse]],limit};
 if(from)q.from=from;if(to)q.to=to;if(search.trim())q.search=search.trim();
 return q;
}
function fecha(v){
 if(dia(v))return v;
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d[T ]/.test(v)||!dia(v.slice(0,10)))return '';
 const t=Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(v)?v:v+'-05:00');
 return Number.isFinite(t)?new Date(t-18000000).toISOString().slice(0,19).replace('T',' '):'';
}
function momento(s,r){
 const prior=(r.kind==='transfer_in'||r.sourceDeliveryId)&&r.sourceCreatedAt?r.sourceCreatedAt:s==='warehouseInventories'?r.recordedAt||r.createdAt:s==='actas'?r.fecha:s==='novelties'&&dia(r.fechaNovedad)&&/^\d\d:\d\d(:\d\d)?$/.test(r.horaNovedad)?r.fechaNovedad+'T'+r.horaNovedad:'';
 if(fecha(prior))return fecha(prior);
 const day=[s==='novelties'?r.fechaNovedad:'',r.fechaISO,r.date,r.fecha].map(fecha).find(Boolean);
 const times=['blendingDeliveries','blendingIncomes'].includes(s)?[r.occurredAt,r.createdAt,r.recordedAt].map(fecha):[s==='novelties'?r.occurredAt:s==='inventoryCounts'?r.closedAt:'',r.sourceCreatedAt,r.recordedAt,r.at,r.createdAt].map(fecha);
 if(day){
  const hora=elegir(r.horaRegistro,r.horaLocal);
  if(day.length===10&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(hora))return day+' '+hora+(hora.length===5?':00':'');
  const time=times.find(t=>t.length>10);
  return day.length===10&&time?day+time.slice(10):day;
 }
 return times.find(Boolean)||fecha(r.updatedAt)||fecha(r.syncedAt);
}
function campos(row,depth=0,prefix='',salida=[]){
 if(!objeto(row))return salida;
 for(const [key,label] of Object.entries(detalle)){
  if(!Object.hasOwn(row,key))continue;
  const v=row[key];
  if(!texto(v)&&!numero(v)&&typeof v!=='boolean')continue;
  let value=typeof v==='boolean'?v?'Sí':'No':v;
  if(typeof v==='string'&&['kind','status','syncState','sourceWarehouseId','destinationWarehouseId'].includes(key)&&Object.hasOwn(nombres,v))value=nombres[v];
  if(key.endsWith('At')||key==='at')value=fecha(v)||value;
  salida.push([prefix+label,value]);
  if(salida.length>21000)throw Error('Un registro excede el límite de detalle disponible. Acota la consulta.');
 }
 if(depth<2)for(const [k,label] of Object.entries(grupos)){
  const child=row[k];
  if(Array.isArray(child))child.forEach((v,i)=>campos(v,depth+1,prefix+label+' '+(i+1)+' · ',salida));
  else if(objeto(child))campos(child,depth+1,prefix+label+' · ',salida);
 }
 return salida;
}
function registro(entry){
 const {series:s,row:r,confirmed}=entry;
 const tipo=elegir(r.movementType,r.deliveryType,r.incomeType,r.kind,r.tipo);
 const movimiento=Object.hasOwn(nombres,tipo)?nombres[tipo]:tipo;
 const elemento=elegir(r.itemName,r.partName,r.nombreRepuesto,r.assetLabel,r.elemento,r.nombre,r.clase,r.descripcionNovedad,r.itemId,r.partId,r.assetId,Array.isArray(r.rows)?r.rows.length+' elementos contados':'');
 const persona=elegir(r.recipientName,r.personName,r.responsableNombre,r.nombreResponsable,r.returnedByName,r.broughtByName,r.mechanicName,r.operatorName,r.recordedByName,r.registradoPorNombre,r.actorName,r.shiftKeeperName);
 const cantidad=[r.quantity,r.cantidad,r.delta].find(numero)??null;
 const estado=r.deleted?'Eliminado':r.reversed||r.reversado||r.reversalOf?'Reversión':r.status==='rejected'||r.syncRejected?'Rechazado':confirmed===true?'Confirmado':confirmed===false?'Sin confirmar':'';
 return {id:r.id,serie:tipos[s],fecha:momento(s,r),movimiento,elemento,persona,cantidad,unidad:texto(r.unit),estado,campos:campos(r)};
}
function pagina(reply,q,base){
 const {rows,total,offset,revision,archivedAt='',hasMore,protocol}=reply||{};
 const fail=()=>{throw Error('SK Web devolvió una página incompleta. Repite la consulta.');};
 if(protocol!=='history-v1'||!Array.isArray(rows)||!Number.isSafeInteger(total)||total<0||offset!==q.offset||offset>total||!texto(revision)||typeof archivedAt!=='string'||rows.length!==Math.min(q.limit,total-offset)||hasMore!==(offset+rows.length<total))fail();
 const global=q.warehouse==='all';
 const fisica=k=>typeof k==='string'&&k!=='all'&&Object.hasOwn(bodegas,k);
 const {missingWarehouses:faltan=[]}=reply;
 if(!Array.isArray(faltan)||(!global&&faltan.length)||!faltan.every(fisica)||new Set(faltan).size!==faltan.length)fail();
 const missingWarehouses=Object.keys(bodegas).filter(k=>faltan.includes(k)).map(k=>bodegas[k]);
 if(base&&(base.revision!==revision||base.total!==total||base.archivedAt!==archivedAt||JSON.stringify(base.missingWarehouses||[])!==JSON.stringify(missingWarehouses)))throw Error('Los datos cambiaron. Repite la consulta antes de continuar.');
 const seen=new Set();
 const datos=rows.map(entry=>{
  if(!objeto(entry)||!q.series.includes(entry.series)||!objeto(entry.row)||!texto(entry.row.id)||(entry.confirmed!==undefined&&typeof entry.confirmed!=='boolean'))fail();
  const origen=!global&&entry.warehouse===undefined?q.warehouse:entry.warehouse;
  if(!fisica(origen)||(!global&&origen!==q.warehouse)||faltan.includes(origen)||!series[origen].includes(entry.series))fail();
  const key=JSON.stringify([origen,entry.series,entry.row.id]);
  if(seen.has(key))fail();
  seen.add(key);
  return {...registro(entry),bodega:bodegas[origen]};
 });
 // Las bodegas sin abrir no aportan movimientos. La lista completa sigue
 // participando en la verificación al cambiar de página o exportar.
 const avisos=missingWarehouses.filter(nombre=>nombre===bodegas.central);
 return {base:{total,revision,archivedAt,missingWarehouses,avisos},public:{rows:datos,total,offset,hasMore,limit:q.limit,bodega:bodegas[q.warehouse],archivo:fecha(archivedAt),missingWarehouses:avisos}};
}
const celda=v=>{
 let s=v==null?'':String(v).replaceAll('\0','');
 if(typeof v!=='number'&&/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
};
const linea=values=>values.map(celda).join(';')+'\r\n';
const columnas=['Bodega','Fecha y hora de Colombia','Serie','Movimiento','Elemento','Responsable','Cantidad','Unidad','Estado','Identificador','Detalle'];
const encabezado='\uFEFF'+linea(columnas);
const encabezadoParcial='\uFEFF'+linea([...columnas,'Bodegas sin archivo']);
function fila(bodega,r,faltantes=''){
 const valores=[r.bodega||bodega,r.fecha,r.serie,r.movimiento,r.elemento,r.persona,r.cantidad,r.unidad,r.estado,r.id,r.campos.map(([k,v])=>k+' · '+v).join(' | ')];
 if(faltantes)valores.push(faltantes);
 return linea(valores);
}
return {bodegas,tipos,series,filtros,pagina,encabezado,encabezadoParcial,fila,fecha,texto,objeto,momento};
})();

function respuestaReposicion(v){
 if(typeof v==='boolean'||v==='first-delivery')return v;
 const valor=typeof v==='string'?v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' '):'';
 if(valor==='si'||valor==='true')return true;
 if(valor==='no'||valor==='false')return false;
 return valor==='primera entrega'||valor==='first-delivery'?'first-delivery':null;
}

const normalizar=(()=>{
const {bodegas,texto,fecha,objeto}=modelo;
const ordenSK=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
function compararEquipos(a,b){
 // El consecutivo es independiente de la ubicación y del modelo de YT.
 const n=a.ficha.number,m=b.ficha.number;
 return Number(a.external)-Number(b.external)||ordenSK.compare(a.group,b.group)||
  Number(!n)-Number(!m)||ordenSK.compare(n,m)||ordenSK.compare(a.label,b.label);
}
function normalizarResumen(r,warehouse,token){
 const comprobar=v=>{if(!v)throw Error('SK Web devolvió un resumen incompleto. Repite la consulta.');};
 const cadena=valor=>{
  comprobar(typeof valor==='string'&&valor.length<=4096&&(!token||!valor.includes(token)));
  return valor;
 };
 const campos=(fila,nombres)=>{
  comprobar(objeto(fila));
  const salida={};
  for(const campo of nombres.split(' ')){
   salida[campo]=cadena(fila[campo]);
  }
  return salida;
 };
 const valida=k=>typeof k==='string'&&Object.hasOwn(bodegas,k)&&k!=='all'&&(k===warehouse||warehouse==='all');
 comprobar(objeto(r)&&r.ok===true&&r.protocol==='sk-analisis-v1'&&r.warehouse===warehouse);
 const {asOf,stockError,historyError,consumptionError}=campos(r,'asOf stockError historyError consumptionError');
 comprobar(Number.isFinite(Date.parse(asOf))&&Array.isArray(r.items)&&Array.isArray(r.equipment));
 comprobar(historyError?r.deliveries===null:Array.isArray(r.deliveries));
 comprobar(consumptionError?r.consumptions===null:Array.isArray(r.consumptions));
 const ids=new Map(),lineas=new Set(),equipos=new Set(),movs=new Set();
 const origins=['YT28','YT29','Columna28','Columna29'];
 const items=r.items.map(f=>{
  const datos=campos(f,'itemId itemName unit group partNumber partCode');
  if(Array.isArray(f.allowedWarehouses)){
   datos.allowedWarehouses=f.allowedWarehouses.filter(id=>['plaza','production','desmin','obras','selectivos'].includes(id));
  }
  comprobar(texto(datos.itemId)&&!ids.has(datos.itemId)&&[...origins,'','Otros repuestos'].includes(datos.group));
  comprobar(typeof f.fixed==='boolean'&&typeof f.epp==='boolean'&&objeto(f.balances));
  const balances={};
  for(const [k,v] of Object.entries(f.balances)){
   comprobar(valida(k)&&(v===null||Number.isFinite(v)));balances[k]=v;
  }
  const vals=Object.values(balances);
  comprobar(vals.length>0&&(vals.includes(null)?f.stock===null:Number.isFinite(f.stock)&&Math.abs(vals.reduce((a,b)=>a+b,0)-f.stock)<1e-7));
  if(f.fixed&&r.assets!==undefined){
   if(f.aliases!==undefined){
    comprobar(Array.isArray(f.aliases)&&f.aliases.length<=64);
    datos.aliases=f.aliases.map(cadena);
   }
   for(const flag of ['usesSerial','usesModel','usesManufacturer','usesLength','requiresInternalMark']){
    if(f[flag]===undefined)continue;
    comprobar(typeof f[flag]==='boolean');
    datos[flag]=f[flag];
   }
  }
  ids.set(datos.itemId,datos.group);
  return {...datos,stock:f.stock,balances,fixed:f.fixed,epp:f.epp};
 });
 const deliveries=r.deliveries===null?null:r.deliveries.map(f=>{
  const datos=campos(f,'id eventId itemId itemName unit date personId person document company warehouse equipmentId equipmentLabel');
  comprobar(valida(datos.warehouse)&&texto(datos.id)&&texto(datos.eventId)&&(texto(datos.itemId)||texto(datos.itemName))&&
   Number.isSafeInteger(f.line)&&f.line>0&&Number.isFinite(f.quantity)&&f.quantity>0);
  comprobar(!datos.date||/^\d{4}-\d\d-\d\d(?: \d\d:\d\d:\d\d)?$/.test(datos.date)&&fecha(datos.date));
  const clave=JSON.stringify([datos.warehouse,datos.id,f.line]);
  comprobar(!lineas.has(clave));lineas.add(clave);
  const bringsReplacement=respuestaReposicion(f.bringsReplacement);
  return {...datos,line:f.line,quantity:f.quantity,bringsReplacement};
 });
 const equipment=r.equipment.map(f=>{
  const d=campos(f,'assetId clase owner number serial brand state location area mine');
  comprobar(texto(d.assetId)&&!equipos.has(d.assetId));equipos.add(d.assetId);
  if(f.webOrder!==undefined){
   const k=campos(f.webOrder,'group label');
   comprobar(typeof f.webOrder.external==='boolean'&&texto(k.group)&&texto(k.label));
   return {ficha:d,external:f.webOrder.external,...k};
  }
  // Compatibilidad con las versiones de la central anteriores al orden de SK Web.
  const yt=/^yt(?:[.\s-]*(?:28|29))?$/i.test(d.clase);
  const external=!!d.owner&&!/^(?:sk|sk37|sandrak|minasandrak)$/i.test(d.owner.replace(/[.\s-]/g,''));
  if(yt&&/^[ivxlcdm]+$/i.test(d.number)){d.brand=d.brand||d.number;d.number='';}
  if(/^no aplica$/i.test(d.number))d.number='';
  return {ficha:d,external,group:yt?'YT':d.clase,label:[d.clase,d.brand,external&&d.serial].filter(Boolean).join(' · ')};
 }).sort(compararEquipos).map(x=>x.ficha);
 const consumptions=r.consumptions===null?null:r.consumptions.map(f=>{
  const d=campos(f,'id assetId itemId origin partNumber partName date shift mechanic operator');
  comprobar(texto(d.id)&&!movs.has(d.id)&&origins.includes(d.origin)&&(!d.itemId||ids.get(d.itemId)===d.origin));
  comprobar(d.date.length===10&&fecha(d.date)&&Number.isSafeInteger(f.quantity)&&f.quantity>0);
  movs.add(d.id);return {...d,quantity:f.quantity};
 });
 const resumen={ok:true,protocol:'sk-analisis-v1',warehouse,asOf,items,deliveries,stockError,equipment,historyError,consumptions,consumptionError};
 // La respuesta anterior contenía solo YT y columnas. Cuando llegan todas las
 // fichas, se conserva incluso una que todavía no tiene identificador o clase.
 if(r.assets!==undefined){
  comprobar(Array.isArray(r.assets));
  resumen.assets=r.assets.map(f=>{
   comprobar(objeto(f));
   const ficha={};
   for(const k of ['assetId','clase','brand','serial','number','owner','state','location','mine','area','model','criteriaId','manufacturer','length','sizeInches','arrivalDate','initialAt','initialKind','initialBy']){
    if(k==='sizeInches'&&typeof f[k]==='number'){
     ficha[k]=Number.isFinite(f[k])&&f[k]>0?cadena(String(f[k])):'';
     continue;
    }
    ficha[k]=f[k]==null?'':cadena(f[k]).trim();
   }
   // Proyectar sólo datos de la ficha. Se admiten accesorios descriptivos de las versiones antiguas.
   const accesorios=Array.isArray(f.accessories)?f.accessories:[];
   ficha.accessories=accesorios.map(r=>typeof r==='string'?r:r?.description??r?.descripcion)
    .filter(v=>typeof v==='string'&&v.trim()&&(!token||!v.includes(token))).map(v=>v.trim());
   ficha.hasAccessories=f.hasAccessories===true||f.hasAccessories===false?f.hasAccessories:null;
   ficha.inalambrica=typeof f.inalambrica==='boolean'?f.inalambrica:null;
   return ficha;
  });
 }
 return resumen;
}


// El protocolo v1 omite las claves sin manejo y deja a null los saldos sin
// verificar. Solo la lista explícita de bodegas sin archivo autoriza usar 0.
const receptoras=new Map(Object.entries(bodegas)
 .filter(([k])=>k!=='all'&&k!=='central').map(([k,n])=>[n.toLowerCase(),k]));
receptoras.set('obras civiles','obras');
receptoras.set('produccion','production');
function ajustarInventario(r,elegida){
 const vacias=new Set();
 const aviso=/(?:^|\s)Bodegas sin archivo:\s*([^.]+)\.\s*Solo se muestran los movimientos disponibles\./i;
 r.stockError=r.stockError.replace(aviso,(mensaje,lista)=>{
  const claves=lista.split(',').map(n=>receptoras.get(n.trim().toLowerCase()));
  if(claves.some(k=>!k))return mensaje;
  for(const k of claves)vacias.add(k);
  return '';
 }).trim();
 // Si la consulta individual no tenía archivo, se usó el catálogo global.
 // La consulta más reciente puede incluir saldos o movimientos nuevos.
 const filtrar=r.warehouse==='all'&&elegida!=='all';
 if(filtrar){
  r.warehouse=elegida;
  r.items=r.items.filter(i=>Object.hasOwn(i.balances,elegida));
  if(r.deliveries)r.deliveries=r.deliveries.filter(d=>d.warehouse===elegida);
 }
 if(!filtrar&&!vacias.size)return r;
 for(const i of r.items){
  if(filtrar){
   i.balances={[elegida]:i.balances[elegida]};
   if(i.profile)i.profile.byState=Object.fromEntries(Object.entries(i.profile.byState).filter(([k])=>k===elegida));
  }
  // Se aplica después del recuento de fichas. Así se respetan sus ubicaciones.
  const claves=Object.keys(i.balances);
  for(const k of claves)if(!i.assetStatus&&vacias.has(k)&&i.balances[k]===null)i.balances[k]=0;
  const valores=Object.values(i.balances);
  i.stock=valores.every(Number.isFinite)?Number(valores.reduce((a,b)=>a+b,0).toFixed(9)):null;
  if(i.assetStatus&&i.receiptsOnly)i.stock=null;
  else if(i.receiptsOnly&&claves.every(k=>vacias.has(k)&&i.balances[k]===0))delete i.receiptsOnly;
 }
 return r;
}
return Object.assign(normalizarResumen,{ajustarInventario});
})();

const bajas=(()=>{
const normal=x=>String(x??'').trim().toLowerCase().replace(/\s+/g,' ');
function clase(nombre){
 const m=normal(nombre).match(/^(y[.\s-]*t|columnas?)[.\s-]*(\d+)?$/);
 if(!m)return null;
 return {tipo:m[1].startsWith('y')?'YT':'Columna',modelo:m[2]||''};
}
const llave=v=>normal(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
function bodega(v){
 const sitio=llave(v);
 if(/^(?:plaza blending|bodega de superficie)$/.test(sitio))return 'central';
 if(/^(?:produccion|inventario de produccion|bodega de produccion)(?:\s*[-–—]?\s*(?:n\.?|nivel)\s*4)?$/.test(sitio))return 'production';
 const base=sitio.replace(/^(?:bodega|inventario) (?:de )?/,'');
 if(['obras civiles','sostenimiento','desmin - obras civiles'].includes(base))return 'obras';
 if(['desmin','desmin - desarrollo'].includes(base))return 'desmin';
 if(['selectivos','produccion - selectivo (corteros)'].includes(base))return 'selectivos';
 return '';
}
const esBaja=v=>/^dad[oa](?:\/[oa])? de baja$/.test(normal(v));
const perdido=v=>/^extravi(?:o|ad[oa](?:\/[oa])?)$/.test(llave(v));
// La tarjeta y la lista consultan la misma clasificación de cada ficha.
function grupo(estado,lugar){
 if(esBaja(estado))return 'retired';
 if(perdido(estado)||perdido(lugar))return 'lost';
 const k=bodega(lugar);
 if(k)return k;
 return !normal(lugar)||/^(?:-|—|sin dato|desconocid[oa]|no aplica|sin ubicacion)$/.test(llave(lugar))?'unknown':'other';
}
// La existencia es física. No depende de la aptitud, la mina propietaria, una fecha o un comprobante.
function ubicar(item,filas,retirados,at){
 const claves=Object.keys(item.balances||{});
 const saldos=Object.fromEntries(claves.map(k=>[k,0]));
 const estados=new Map(claves.map(k=>[k,new Map()]));
 const p={total:retirados,other:0,unknown:0,lost:0,byState:{}};
 for(const [estado,ubicacion,n] of filas){
  const k=grupo(estado,ubicacion);
  p.total+=n;
  if(k==='lost'||k==='other'||k==='unknown'){p[k]+=n;continue;}
  if(!Object.hasOwn(saldos,k))continue;
  const map=estados.get(k),etiqueta=String(estado||'').trim()||'Sin estado';
  saldos[k]+=n;map.set(etiqueta,(map.get(etiqueta)||0)+n);
 }
 for(const [id,map] of estados)if(map.size)p.byState[id]=[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'es'));
 if(!Number.isSafeInteger(p.total))return;
 item.profile=p;item.retiredCount=retirados;
 if(at)item.retiredAt=at;
 item.balances=saldos;item.stock=Object.values(saldos).reduce((a,b)=>a+b,0);
}
function modeloCentral(equipo){
 const campo=normal(equipo.modelo||equipo.model);
 const explicito=campo.match(/^(?:yt[.\s-]*)?(28|29)$/)?.[1];
 return explicito||equipo.webOrder?.label?.split(' · ').find(parte=>/^Modelo (28|29)$/i.test(parte))?.slice(-2)||'';
}
function faltaModelo(equipo){
 const info=clase(equipo.clase);
 return info?.tipo==='YT'&&!info.modelo&&!modeloCentral(equipo)&&
  [equipo.modelo,equipo.model].every(campo=>!normal(campo)||normal(campo)==='no aplica')&&
  !equipo.webOrder?.label?.split(' · ').some(parte=>/^Modelo\s/i.test(parte));
}
function modelosDeFichas(resumen){
 const modelos=new Map();
 for(const a of resumen.assets||[]){
  if(!a.assetId||clase(a.clase)?.tipo!=='YT')continue;
  const modelo=clase(a.clase).modelo||modeloCentral(a);
  if(!modelos.has(a.assetId))modelos.set(a.assetId,modelo);
  else if(modelos.get(a.assetId)!==modelo)modelos.set(a.assetId,'');
 }
 return modelos;
}
function necesitaCorte(resumen,equipos){
 const modelos=modelosDeFichas(resumen);
 return (!Array.isArray(resumen.assets)&&resumen.items.some(item=>item.fixed&&!item.group&&!clase(item.itemName)))||
  equipos.some(e=>faltaModelo(e)&&!modelos.get(e.assetId));
}
function modelosLocales(corte){
 const modelos=new Map();
 if(!Number.isSafeInteger(corte?.at)||corte.at<=0||corte.at>Date.now()||!Array.isArray(corte.ytModels))return modelos;
 for(const par of corte.ytModels){
  if(!Array.isArray(par)||par.length!==2)continue;
  const [id,modelo]=par;
  if(typeof id!=='string'||!id)continue;
  modelos.set(id,!modelos.has(id)&&['28','29'].includes(modelo)?modelo:'');
 }
 return modelos;
}
function organizar(resumen,equipos,corte){
 const familias=new Map(),otros=[];
 for(const item of resumen.items){
  if(!item.fixed||item.group)continue;
  const info=clase(item.itemName);
  if(!info){otros.push(item);continue;}
  if(!familias.has(info.tipo))familias.set(info.tipo,[]);
  familias.get(info.tipo).push({item,modelo:info.modelo,fichas:new Map(),incierto:false});
 }
 const modelos=modelosDeFichas(resumen);
 const locales=modelosLocales(corte);
 const desdeCorte=new Set();
 for(const e of equipos){
  let modelo=modeloCentral(e)||modelos.get(e.assetId);
  if(!modelo&&locales.get(e.assetId)&&faltaModelo(e)){
   const posterior=[e.updatedAt,e.modelUpdatedAt].some(fecha=>Date.parse(fecha)>corte.at);
   if(!posterior){modelo=locales.get(e.assetId);desdeCorte.add(e.assetId);}
  }
  if(modelo)modelos.set(e.assetId,modelo);
 }
 for(const equipo of resumen.equipment){
  equipo.inventoryGroup=grupo(equipo.state,equipo.location);
  const info=clase(equipo.clase);
  if(!info)continue;
  const modelo=info.modelo||(info.tipo==='YT'?modelos.get(equipo.assetId):'')||'';
  if(info.tipo==='YT'&&modelo&&!info.modelo){
   equipo.clase='YT '+modelo;
   if(desdeCorte.has(equipo.assetId))equipo.modelSourceAt=corte.at;
  }
  if(!familias.has(info.tipo))continue;
  const opciones=familias.get(info.tipo);
  let destinos=opciones.filter(o=>o.modelo===modelo);
  if(!destinos.length&&opciones.length===1&&!opciones[0].modelo)destinos=opciones;
  if(!modelo&&opciones.some(o=>o.modelo)){
   for(const o of opciones)o.incierto=true;
  }else if(destinos.length===1)destinos[0].fichas.set(equipo.assetId,equipo);
  else for(const o of destinos.length?destinos:opciones.filter(o=>!o.modelo))o.incierto=true;
 }
 for(const [tipo,opciones] of familias)for(const o of opciones){
  const item=o.item;
  item.equipmentType=tipo;
  if(tipo==='YT'&&['28','29'].includes(o.modelo))item.equipmentFilter=o.modelo;
  if(o.incierto){item.retiredAmbiguous=true;sinFichas(item);continue;}
  const registros=[...o.fichas.values()],vigentes=registros.filter(e=>!esBaja(e.state));
  for(const equipo of registros)equipo.inventoryItem=item.itemId;
  ubicar(item,vigentes.map(e=>[e.state,e.location,1]),registros.length-vigentes.length);
 }
 if(!Array.isArray(resumen.assets))return otros;
 conciliarFichas(resumen,otros);
 // Los agregados antiguos del equipo local no deben sustituir a las fichas
 // obtenidas de SK Web, incluso si el listado no tiene esa clase.
 return [];
}
const sinDato=v=>!normal(v)||/^(?:[-–—]|n\/a|s\/d|sin datos?|sin (?:estado|ubicacion|modelo|serial|marca)|desconocid[oa]|no aplica|no registrad[oa])$/.test(llave(v));
function nombreClase(v){
 const k=llave(v).replace(/\s*[-–—]\s*/g,' ');
 return /^auto\s*r{1,2}escatador(?:es)?$/.test(k)?'autorrescatador':k;
}
// No comparar por prefijo. Por ejemplo, las motosierras inalámbricas
// son otra clase. El alias singular solo se usa si no hay un nombre exacto.
function variante(v){
 const k=nombreClase(v).replace(/\b([\p{L}]+(?:or|al|ar|on))es\b/gu,'$1')
  .replace(/\b([\p{L}]{3,}[ao])s\b/gu,'$1');
 return pulidoraPorMedida(k)?'pulidora':k;
}
function pulidoraPorMedida(v){
 const texto=nombreClase(v).match(/^pulidoras? (?:de )?(.+?)(?:["″”]|''|pulg(?:adas?)?\.?|in\.?)$/);
 return texto&&pulgadas(texto[1]);
}
function pulgadas(v){
 // Solo se interpreta el campo de pulgadas de la ficha. El nombre, el
 // modelo, la longitud y el criterio de inventario no confirman una medida.
 const n=normal(v).replace(/\s*(?:["″”]|''|pulg(?:adas?)?\.?|in\.?)$/,'').trim();
 if(/^\d+(?:[.,]\d+)?$/.test(n)){
  const valor=Number(n.replace(',','.'));
  return Number.isFinite(valor)&&valor>0?n:'';
 }
 // Algunas fichas expresan el diámetro con una fracción (p. ej. 4 1/2).
 const fraccion=n.match(/^(?:(\d+)[ -])?(\d+)\s*\/\s*(\d+)$/);
 if(fraccion&&Number(fraccion[3])>0){
  const valor=Number(fraccion[1]||0)+Number(fraccion[2])/Number(fraccion[3]);
  if(Number.isFinite(valor)&&valor>0)return n;
 }
 return /^\d*[¼½¾⅛⅜⅝⅞]$/.test(n)?n:'';
}
function conciliarFichas(resumen,otros){
 const fijos=new Map(),porNombre=new Map(),porVariante=new Map(),familias=new Map();
 const equipos=new Map(resumen.equipment.map(a=>[a.assetId,a]));
 const confirmar=new Map(),pendientes=new Set(),porId=new Map();
 function registrar(mapa,nombre,id){
  if(!mapa.has(nombre))mapa.set(nombre,new Set());
  mapa.get(nombre).add(id);
 }
 for(const i of resumen.items){
  if(!i.fixed||i.group)continue;
  fijos.set(i.itemId,i);
  const tipo=clase(i.itemName);
  if(tipo)registrar(familias,tipo.tipo,i.itemId);
  for(const nombre of [i.itemName,...(i.aliases||[])]){
   if(sinDato(nombre))continue;
   registrar(porNombre,nombreClase(nombre),i.itemId);
   registrar(porVariante,variante(nombre),i.itemId);
  }
 }
 const reglas=[['usesSerial','serial','serial'],['usesModel','model','modelo'],
  ['usesManufacturer','manufacturer','fabricante'],['usesLength','length','longitud'],
  ['requiresInternalMark','brand','marca interna']];
 function clasificar(ficha){
  const {criteriaId,...a}=ficha;
  a.sizeInches=pulgadas(a.sizeInches);
  const porAlias=porNombre.get(nombreClase(a.clase));
  const candidatos=porAlias||porVariante.get(variante(a.clase));
  const familia=clase(a.clase),equipo=equipos.get(a.assetId);
  const alternativas=familia?familias.get(familia.tipo):null;
  const modelo=familia?.modelo||modeloCentral(a)||clase(equipo?.clase)?.modelo;
  let posible=familia&&familia.tipo===clase(equipo?.clase)?.tipo?equipo?.inventoryItem:'';
  if(!posible&&alternativas&&modelo){
   const coinciden=[...alternativas].filter(id=>clase(fijos.get(id).itemName).modelo===modelo);
   if(coinciden.length===1)posible=coinciden[0];
  }
  let unico=candidatos?.size===1?[...candidatos][0]:'';
  // Una consulta de una sola bodega puede mostrar un único criterio con
  // medida. Eso no convierte una pulidora sin vínculo en una de esa medida.
  if(unico&&!porAlias&&pulidoraPorMedida(fijos.get(unico).itemName))unico='';
  const id=criteriaId?(fijos.has(criteriaId)?criteriaId:''):posible||unico;
  const sugeridos=id?[id]:[...(posible?[posible]:candidatos||alternativas||[])];
  const criterio=fijos.get(id||(sugeridos.length===1?sugeridos[0]:''));
  const missing=[];
  // Un nombre heredado como «Pulidora de 4"» no confirma el tamaño de cada máquina.
  const pulidora=[a.clase,criterio?.itemName].some(v=>/^pulidoras?\b/.test(nombreClase(v)));
  if(pulidora&&!a.sizeInches)missing.push('tamaño en pulgadas');
  if(!a.assetId)missing.push('identificador del activo');
  if(sinDato(a.clase))missing.push('clase');
  if(!id)missing.push(criteriaId?'criterio vigente':sugeridos.length>1?'criterio inequívoco':'criterio de inventario');
  if(sinDato(a.owner))missing.push('mina propietaria');
  if(sinDato(a.state))missing.push('estado');
  if(sinDato(a.location))a.location='';
  const inventoryGroup=grupo(a.state,a.location);
  if(inventoryGroup==='unknown')missing.push('ubicación');
  for(const [flag,campo,nombre] of reglas){
   // La fecha de ingreso por sí sola no acredita un alta automática.
   if(flag==='requiresInternalMark'&&a.initialKind!=='Registro'&&a.initialKind!=='Ingresa')continue;
   if(campo==='model'&&familia&&modelo)continue;
   if(sinDato(a[campo])&&(criterio?.[flag]===true||campo==='model'&&familia?.tipo==='YT'&&criterio?.usesModel!==false))
    missing.push(nombre);
  }
  const inventoryItem=a.assetId?id:'';
  const salida={...a,inventoryItem,inventoryGroup,missing,inventoryCandidates:inventoryItem?[]:sugeridos};
  if(a.assetId){
   if(!porId.has(a.assetId))porId.set(a.assetId,[]);
   porId.get(a.assetId).push(salida);
  }
  return salida;
 }
 resumen.assets=resumen.assets.map(clasificar);
 for(const fichas of porId.values()){
  if(fichas.length===1)continue;
  const primera=fichas[0];
  const misma=fichas.every(a=>a.inventoryItem===primera.inventoryItem&&a.inventoryGroup===primera.inventoryGroup&&
   llave(a.location)===llave(primera.location)&&llave(a.state)===llave(primera.state));
  for(const a of fichas){
   a.missing.push('identificador único');
   if((misma&&a===primera)||!a.inventoryItem)continue;
   a.inventoryCandidates=[a.inventoryItem];
   a.inventoryItem='';
  }
 }
 for(const a of resumen.assets){
  for(const id of a.inventoryCandidates)pendientes.add(id);
  if(!a.inventoryItem)continue;
  if(!confirmar.has(a.inventoryItem))confirmar.set(a.inventoryItem,[]);
  confirmar.get(a.inventoryItem).push(a);
 }
 for(const item of otros){
  const registros=confirmar.get(item.itemId)||[],dudas=pendientes.has(item.itemId);
  if(!registros.length){
   item.assetStatus=dudas?'unmatched':'none';
   sinFichas(item);
   item.stock=null;
   continue;
  }
  const vigentes=registros.filter(a=>a.inventoryGroup!=='retired');
  ubicar(item,vigentes.map(a=>[a.state,a.location,1]),registros.length-vigentes.length);
  item.assetStatus=dudas||item.profile.unknown?'partial':'verified';
 }
}
// No confundir la ausencia de ingresos conciliados con una bodega vacía.
function sinFichas(item){
 item.receiptsOnly=true;
 const positivos=[];
 for(const [k,v] of Object.entries(item.balances||{})){
  if(Number.isFinite(v)&&v>0)positivos.push(v);
  else item.balances[k]=null;
 }
 item.stock=positivos.length&&positivos.length===Object.keys(item.balances||{}).length?positivos.reduce((a,b)=>a+b,0):null;
}
function completar(otros,corte,token){
 const porId=new Map(),grupos=new Map();
 const pares=(filas,map,valida)=>{
  if(!Array.isArray(filas))return false;
  for(const fila of filas){
   if(!Array.isArray(fila)||fila.length!==2||typeof fila[0]!=='string'||!fila[0]||map.has(fila[0])||!valida(fila[1]))return false;
   map.set(fila[0],fila[1]);
  }
  return true;
 };
 const texto=v=>typeof v==='string'&&v.length<=512&&(!token||!v.includes(token));
 const valido=Number.isSafeInteger(corte?.at)&&corte.at>0&&corte.at<=Date.now()&&
  pares(corte.counts,porId,n=>Number.isSafeInteger(n)&&n>=0);
 const completas=valido&&pares(corte.groups,grupos,lista=>Array.isArray(lista)&&lista.every(
  f=>Array.isArray(f)&&f.length===3&&texto(f[0])&&texto(f[1])&&!esBaja(f[0])&&Number.isSafeInteger(f[2])&&f[2]>0));
 for(const item of otros){
  if(valido&&porId.has(item.itemId)){
   const cuenta=porId.get(item.itemId);
   item.retiredCount=cuenta;item.retiredAt=corte.at;
   if(completas&&grupos.has(item.itemId))ubicar(item,grupos.get(item.itemId),cuenta,corte.at);
  }
  if(!item.profile)sinFichas(item);
 }
}
return {organizar,completar};
})();

const estadisticas=(()=>{
const {bodegas,filtros,pagina,momento,objeto}=modelo;
const maxPaginas=17,limite=200;
const normal=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
const grupo=v=>normal(v).replace(/\s+/g,'');
const documento=v=>normal(v).replace(/[.\s-]/g,'');
const valida=(r,token)=>{
 if(!objeto(r)||r.deleted||r.deletedAt||r.syncRejected||r.pending||r.syncError||r.bridgePending||r.isTest||r.isTestAsset)return false;
 if(['pending','rejected','conflict','seed'].includes(r.syncState)||['pending','rejected','conflict'].includes(r.status))return false;
 return !token||!String(r.id??'').includes(token);
};
function limpiar(v,token,limite=240){
 if(typeof v!=='string'&&!Number.isSafeInteger(v))return '';
 const s=String(v);
 if(token&&s.includes(token))return '';
 return s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,limite);
}
function directorio(resumen,datos,corte,token){
 const central=Array.isArray(datos.personal),lista=central?datos.personal:corte?.personal;
 resumen.personalAsOf='';resumen.personalNotice='';resumen.personal=null;
 if(!Array.isArray(lista)){
  resumen.personalNotice='La central no envió el directorio de Personal. No se puede confirmar el registro de los funcionarios.';
  return;
 }
 const personas=[],vistos=new Set(),docs=new Set();
 let parcial=central?datos.personalParcial===true:corte.personalParcial===true;
 for(const r of lista){
  if(!r||r.deleted||r.deletedAt)continue;
  if(!valida(r,token)){parcial=true;continue;}
  const personId=limpiar(r.personId||r.id,token),doc=limpiar(r.document||r.documento,token,60);
  const person=limpiar(r.person||r.nombre||r.name,token);
  const key=documento(doc);
  if(!person&&!doc||personId&&vistos.has(personId)||key&&docs.has(key)){
   parcial=true;continue;
  }
  if(personId)vistos.add(personId);
  if(key)docs.add(key);
  personas.push({personId,person,document:doc,company:limpiar(r.company||r.empresa,token),position:limpiar(r.position||r.cargo,token)});
 }
 resumen.personal=personas;
 resumen.personalAsOf=central?resumen.asOf:new Date(corte.at).toISOString();
 if(parcial)resumen.personalNotice='Directorio parcial. Hay fichas de Personal sin confirmar o repetidas.';
}
function catalogo(resumen,datos,corte,token){
 const items=new Map(),porNombre=new Map(),partes=new Map(),porActivo=new Map(),alias=new Map();
 for(const i of resumen.items){
  items.set(i.itemId,i);
  const nombre=normal(i.itemName);
  if(nombre)porNombre.set(nombre,porNombre.has(nombre)?null:i);
 }
 for(const a of resumen.assets||[]){
  const id=a.assetId,ref=items.get(a.inventoryItem||a.criteriaId);
  if(id&&ref)porActivo.set(id,porActivo.has(id)?null:ref);
 }
 function vincular(id,parte,origen){
  const ref=items.get(id),k=limpiar(parte,token,4096),g=grupo(origen);
  if(!ref?.group||!g||!k||g!==grupo(ref.group))return;
  const key=g+'|'+k;
  if(partes.has(key)&&partes.get(key)!==ref)partes.set(key,null);
  else partes.set(key,ref);
  if(k!==id)alias.set(id,k);
 }
 for(const i of datos.items||[])if(i?.group)vincular(i.itemId,i.productionPartId||i.partId,i.group);
 if(Array.isArray(corte?.partes))for(const par of corte.partes){
  if(Array.isArray(par)&&par.length===3&&!alias.has(par[0]))vincular(...par);
 }
 function referencia(r){
  const articulo=limpiar(r.itemId||r.criterionId,token,4096);
  const repuesto=limpiar(r.partId,token,4096);
  const origen=grupo(r.origen||r.origin||r.destino);
  const nombre=normal(r.itemName||r.nombreRepuesto||r.partName);
  if(articulo)return items.get(articulo);
  if(repuesto){
   const item=items.get(repuesto)||partes.get(origen+'|'+repuesto);
   if(item)return !origen||grupo(item.group)===origen?item:null;
  }
  const fijo=r.assetId&&porActivo.get(r.assetId);
  if(fijo)return fijo;
  const sugerido=porNombre.get(nombre);
  if(!sugerido||repuesto&&(!origen||grupo(sugerido.group)!==origen))return null;
  return sugerido;
 }
 return {items,alias,referencia};
}
function clasificar(r,s,global){
 const tipo=normal(r.deliveryType||r.movementType||r.kind);
 if(r.reversed||r.reversado||r.reversedAt||r.reversalOf||['reversion','devolucion','return'].includes(normal(r.movementType)))return '';
 if(s==='blendingIncomes'){
  if(r.sourceWarehouseId||r.receivedFromProduction)return global?'':'transfer_in';
  return 'income';
 }
 if(s==='incomes'){
  if(r.sourceWarehouseMovementId||r.sourceDeliveryId||r.kind&&r.kind!=='income')return '';
  return 'income';
 }
 if(s==='warehouseMovements'){
  if(r.kind==='transfer_in')return global?'':'transfer_in';
  if(r.kind==='transfer_out'&&r.sourceLoanId)return '';
  return ['income','delivery','loan','transfer_out'].includes(r.kind)?r.kind:'';
 }
 if(s!=='blendingDeliveries')return '';
 if(tipo==='prestamo'||tipo==='loan')return 'loan';
 if(r.exitKind==='warehouse'||tipo.startsWith('traslado')||tipo==='transfer_out')return 'transfer_out';
 if(r.exitKind==='mine'||/reparacion|devolucion|reversion/.test(tipo))return '';
 return 'delivery';
}
function recolector(q,cat,token){
 const global=q.warehouse==='all';
 const incomes=[],assetDeliveries=[],loans=[],transfers=[],replacements=[],vistos=new Set();
 const aviso={incomeNotice:'',assetNotice:'',replacementNotice:''};
 const txt=v=>limpiar(v,token,4096);
 function registrar({row,warehouse=q.warehouse,series,confirmed}){
  const key=JSON.stringify([warehouse,series,row.id]);
  if(vistos.has(key))throw Error('repetido');
  vistos.add(key);
  if(confirmed===false||!valida(row,token))return;
  const partes=[row.lines,row.items,row.parts].find(v=>Array.isArray(v)&&v.length);
  const filas=partes||[row];
  for(let index=0;index<filas.length;index++){
   const parte=filas[index];if(!valida(parte,token))continue;
   const r=partes?{...row,...parte}:row;
   const kind=clasificar(r,series,global);if(!kind)continue;
   const ingreso=kind==='income'||kind==='transfer_in';
   const ref=cat.referencia(r);
   const assetId=txt(r.assetId),itemId=ref?.itemId||txt(r.itemId||r.criterionId||r.partId);
   const af=!!(ref?.fixed||assetId||r.isFixedAsset===true);
   if(!ingreso&&!af&&kind!=='delivery')continue;
   const qty=r.quantity??r.cantidad;
   const quantity=(typeof qty==='number'||typeof qty==='string'&&/^\d+(?:[.,]\d+)?$/.test(qty.trim()))?Number(String(qty).replace(',','.')):NaN;
   const date=momento(series,{...r,updatedAt:undefined,syncedAt:undefined});
   const dia=date.slice(0,10);
   if(dia&&(q.from&&dia<q.from||q.to&&dia>q.to))continue;
   if(!Number.isFinite(quantity)||quantity<=0||!dia&&(q.from||q.to)){
    if(ingreso)aviso.incomeNotice='Ingresos parciales. Hay movimientos sin fecha o cantidad válida.';
    else if(af)aviso.assetNotice='Movimientos de activos parciales. Faltan fechas o cantidades.';
    else aviso.replacementNotice='Reposiciones parciales. Faltan fechas o cantidades.';
    continue;
   }
   const id=txt(row.id),eventId=txt(row.syncEventId||row.eventId)||id;
   const line=Number.isSafeInteger(parte.line)&&parte.line>0?parte.line:index+1;
   const itemName=ref?.itemName||txt(r.itemName||r.nombreRepuesto||r.partName);
   const base={id,eventId,line,warehouse,itemId,itemName,assetId,quantity,date,kind,unit:txt(r.unit||r.unidad)||ref?.unit||''};
   if(ingreso){
    if(!ref&&r.partId)base.group=txt(r.origen||r.origin||r.destino)||'Otros repuestos';
    if(af)base.fixed=true;
    incomes.push(base);
    continue;
   }
   if(!af){
    if(ref?.epp||Object.hasOwn(r,'bringsReplacement'))replacements.push({...base,bringsReplacement:respuestaReposicion(r.bringsReplacement)});
    continue;
   }
   const destinationWarehouseId=txt(r.destinationWarehouseId);
   const destination=txt(r.destination||r.destinationMine||r.destinationArea)||
    (Object.hasOwn(bodegas,destinationWarehouseId)?bodegas[destinationWarehouseId]:'');
   // En las salidas a otras minas el campo «recibe» identifica al transportador.
   const aMina=r.exitKind==='mine';
   const salida={...base,fixed:true,assetLabel:txt(r.assetLabel),destination,destinationWarehouseId,
    personId:aMina?'':txt(r.personId||r.recipientId),person:aMina?'':txt(r.personName||r.recipientName),
    document:aMina?'':txt(r.personDocument||r.recipientDocument),company:aMina?'':txt(r.personCompany||r.recipientCompany)};
   if(aMina){salida.carrierId=txt(r.recipientId);salida.carrier=txt(r.recipientName);}
   if(kind==='loan')loans.push(salida);
   else if(kind==='transfer_out')transfers.push(salida);
   else assetDeliveries.push(salida);
  }
 }
 function resultado(incompleto){
  if(incompleto){
   aviso.incomeNotice='Ingresos parciales. El histórico disponible no cubre todos los registros.';
   aviso.assetNotice='Movimientos de activos parciales. El histórico disponible no cubre todos los registros.';
   aviso.replacementNotice='Reposiciones parciales. El histórico disponible no cubre todos los registros.';
  }
  return {incomes,assetDeliveries,loans,transfers,replacements,...aviso};
 }
 return {registrar,resultado};
}
function noDisponible(mensaje){
 return {incomes:null,assetDeliveries:null,loans:null,transfers:null,replacements:null,
  incomeNotice:mensaje,assetNotice:mensaje,replacementNotice:mensaje};
}
function validar(q,warehouse,detalle){
 const claves=['warehouse','from','to',...(detalle?['itemId','itemName','epp']:[])];
 const mal=()=>{throw Error('Revisa el elemento, la bodega y el período de la consulta.');};
 if(!objeto(q)||q.warehouse!==warehouse||Object.keys(q).some(k=>!claves.includes(k)))mal();
 if(detalle){
  if(q.epp!==undefined&&typeof q.epp!=='boolean')mal();
  for(const k of ['itemId','itemName'])if(q[k]!==undefined&&(typeof q[k]!=='string'||q[k].length>4096||q[k].includes('\0')))mal();
  if(!q.itemId?.trim()&&!q.itemName?.trim())mal();
 }
 const {from='',to=''}=filtros({warehouse,from:q.from,to:q.to});
 return {warehouse,from,to};
}
function crear(resumen,datos,corte,token,consultar,activa){
 if(!Number.isSafeInteger(corte?.at)||corte.at<1||corte.at>Date.now())corte=null;
 directorio(resumen,datos,corte,token);
 const cat=catalogo(resumen,datos,corte,token);
 const {warehouse}=resumen;
 const movimientos=Array.isArray(datos.movimientosAnalisis)?datos.movimientosAnalisis:null;
 let activo=null,actual=null;
 const esIgual=(a,b)=>a&&a.from===b.from&&a.to===b.to;
 const vigente=k=>{
  activa();
  if(k!==activo&&k!==actual)throw Error('La selección cambió.');
 };
 async function obtener(k,articulo){
  const {from,to}=k;
  const q={warehouse,from,to};
  const res=recolector(q,cat,token);
  const grupos=['blendingIncomes','incomes','warehouseMovements'];
  if(!articulo||articulo.epp)grupos.push('blendingDeliveries');
  const series=filtros({warehouse}).series.filter(s=>grupos.includes(s));
  const foco=articulo&&(articulo.itemId||articulo.itemName);
  const buscar=[foco];
  if(foco&&cat.alias.get(foco))buscar.push(cat.alias.get(foco));
  let incompleto=false,llamadas=0;
  const excedido=()=>noDisponible('Acota el período. El histórico supera el límite de la consulta.');
  const anticopia=new Set();
  try{
   // La respuesta compacta incluye el período completo y permite ajustar las fechas sin consultar de nuevo.
   if(movimientos){
    for(const entrada of movimientos){
     if(!objeto(entrada)||!objeto(entrada.row)||!entrada.row.id||
        !Object.hasOwn(bodegas,entrada.warehouse)||entrada.warehouse==='all'){
      incompleto=true;continue;
     }
     if(warehouse!=='all'&&entrada.warehouse!==warehouse||!series.includes(entrada.series))continue;
     if(entrada.confirmed!==undefined&&typeof entrada.confirmed!=='boolean'){incompleto=true;continue;}
     res.registrar(entrada);
    }
    return res.resultado(incompleto||datos.parcialAnalisis===true);
   }
   for(const campo of buscar){
    const query={warehouse,series,limit:limite,...(from?{from}:{}),...(to?{to}:{}),
     ...(campo?{search:campo.slice(0,200)}:{})};
    let base,offset=0;
    const claves=[];
    do{
     vigente(k);
     if(llamadas>=maxPaginas)return excedido();
     const req={...query,offset};
     const p=await consultar(req);
     llamadas++;
     vigente(k);
     base=pagina(p,req,base).base;
     if(llamadas+Math.ceil((base.total-offset-p.rows.length)/limite)>maxPaginas)return excedido();
     if(base.avisos.length)incompleto=true;
     for(const entry of p.rows){
      const key=JSON.stringify([entry.warehouse||warehouse,entry.series,entry.row.id]);
      if(!anticopia.has(key))res.registrar(entry);
      claves.push(key);
     }
     offset+=p.rows.length;
     if(!p.hasMore)break;
     if(!offset)throw Error('sin avance');
    }while(offset<base.total);
    if(buscar.length>1)for(const key of claves)anticopia.add(key);
   }
   return res.resultado(incompleto);
  }catch(error){
   vigente(k);
   return noDisponible(/datos cambiaron/i.test(error.message)?'El histórico cambió durante la consulta. Pulsa Actualizar.':
    'No se pudo completar el histórico. Comprueba la conexión y vuelve a consultar.');
  }
 }
 function periodo(datos){
  const q=validar(datos,warehouse,false);
  if(esIgual(activo,q))return activo.promesa;
  const k=activo=q;
  k.promesa=obtener(k,null).then(result=>{
   vigente(k);
   k.result=result;
   if(!result.incomes)activo=null;
   // El gráfico global cruza las respuestas del mismo corte sin pedir el detalle de cada artículo.
   return result;
  });
  return k.promesa;
 }
 async function detalle(datos){
  const q=validar(datos,warehouse,true);
  const elegida=cat.items.get(datos.itemId)||datos;
  const k=actual=q;
  let r=esIgual(activo,q)&&activo.result;
  if(!r)r=await obtener(k,elegida);
  vigente(k);
  const coincide=f=>elegida.itemId?f.itemId===elegida.itemId:!f.itemId&&normal(f.itemName)===normal(elegida.itemName);
  // La importación antigua de repuestos asignaba un código diferente en Producción.
  const faltaAlias=['all','production'].includes(warehouse)&&elegida.group&&
    !cat.alias.has(elegida.itemId)&&(elegida.itemId.startsWith('plaza-production-spare-v1-')||
    r.incomes?.some(f=>f.group&&grupo(f.group)===grupo(elegida.group)));
  const incomeNotice=r.incomeNotice||(faltaAlias?'Ingresos parciales. No se pudo confirmar el vínculo del repuesto con el catálogo de Producción.':'');
  return {incomes:r.incomes?.filter(coincide)??null,incomeNotice,
   replacements:elegida.epp?r.replacements?.filter(coincide)??null:[],replacementNotice:elegida.epp?r.replacementNotice:''};
 }
 return {periodo,detalle};
}
return {crear};
})();

const {bodegas,tipos,series,filtros,pagina,encabezado,encabezadoParcial,fila,fecha}=modelo;
const sinInventario=Symbol();
const fallo=mensaje=>{throw Error(mensaje);};
const sinArchivo=/^(?:Error:\s*)?La bodega a[uú]n no tiene (?:un )?archivo de inventario(?: disponible)?\.?$/i;
const anterior=/^(?:Error:\s*)?Solicitud no v[aá]lida\.?$/i;
function descargar(nombre,partes){
 const archivo=new Blob(partes,{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(archivo),link=document.createElement('a');
 try{
  link.hidden=true;link.href=url;link.download=nombre;
  document.body.append(link);
  link.click();
 }finally{
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
}
return function crear({token,lectura,vigente,avance,validar}){
 let lector=null,ultima=null,ocupado=false;
 // Las lecturas de período y de detalle son independientes de la página del histórico.
 async function tarea(fn){
  vigente();
  if(ocupado)fallo('Espera a que termine la consulta actual.');
  ocupado=true;
  try{
   const valor=await fn();
   vigente();
   return valor;
  }finally{ocupado=false;}
 }
 async function pedir(accion,campos){
  vigente();
  const r=await lectura(accion,campos);
  vigente();
  if(r?.ok===true)return r;
  const mensaje=String(r?.error||'').trim();
  if(['production','desmin','obras','selectivos'].includes(campos.warehouse)&&sinArchivo.test(mensaje))return sinInventario;
  if(accion==='skAnalisisV1'&&anterior.test(mensaje)){
   // Compatibilidad con las centrales que aún no admiten Personal o fichas.
   const consulta={...campos};
   if(consulta.personal){delete consulta.personal;return pedir(accion,consulta);}
   if(consulta.fichas){delete consulta.fichas;return pedir(accion,consulta);}
  }
  if(/instala|m[oó]dulo|solicitud no v[aá]lida|acci[oó]n (?:no v[aá]lida|desconocida)/i.test(mensaje)){
   fallo('La central requiere la versión que admite las consultas de Análisis.');
  }
  fallo(accion==='skAnalisisV1'?'No se pudo obtener el resumen de la bodega. Vuelve a consultar.':
   'La central no pudo devolver estos movimientos. Revisa los filtros y vuelve a consultar.');
 }
 async function historico(q){
  const r=await pedir('historyQueryV1',q);
  if(r===sinInventario)return {protocol:'history-v1',total:0,offset:0,hasMore:false,revision:'vacia-'+q.warehouse,rows:[]};
  return r;
 }
 async function resumen(warehouse){
  if(typeof warehouse!=='string'||!Object.hasOwn(bodegas,warehouse))fallo('Selecciona una bodega válida.');
  const campos={warehouse,detalle:true,fichas:true,personal:true};
  let datos=await pedir('skAnalisisV1',campos);
  const catalogo=datos===sinInventario;
  if(catalogo)datos=await pedir('skAnalisisV1',{...campos,warehouse:'all'});
  vigente();
  const resultado=normalizar(datos,catalogo?'all':warehouse,token);
  const otros=bajas.organizar(resultado,datos.equipment,null);
  bajas.completar(otros,null,token);
  if(!Array.isArray(resultado.assets))resultado.assetsNotice='La central no envió todas las fichas de activos. Pulsa Actualizar para volver a consultar.';
  normalizar.ajustarInventario(resultado,warehouse);
  const activa=()=>{
   vigente();
   if(lector!==sesion)fallo('La selección cambió.');
  };
  const sesion=estadisticas.crear(resultado,datos,null,token,historico,activa);
  lector=sesion;
  return resultado;
 }
 async function estadistica(nombre,datos){
  vigente();
  const seleccion=lector;
  if(!seleccion)fallo('Primero consulta el inventario.');
  const resultado=await seleccion[nombre](datos);
  vigente();
  if(lector!==seleccion)fallo('La selección cambió.');
  return resultado;
 }
 async function consultar(q,base){
  const datos=await historico(q);
  vigente();
  return pagina(datos,q,base);
 }
 async function nueva(datos){
  const q=filtros(datos);
  ultima=null;
  const resultado=await consultar({...q,offset:0});
  ultima={q,base:resultado.base,offset:0};
  return resultado.public;
 }
 async function mover(paso){
  if(!ultima||![1,-1].includes(paso))fallo('Primero realiza una consulta.');
  const {q,base,offset}=ultima,siguiente=offset+q.limit*paso;
  if(siguiente<0||siguiente>=base.total)fallo('Página no disponible.');
  const resultado=await consultar({...q,offset:siguiente},base);
  ultima={q,base,offset:siguiente};
  return resultado.public;
 }
 async function exportar(){
  if(!ultima?.base.total)fallo('Primero consulta los movimientos de una bodega.');
  const {q,base}=ultima,faltantes=base.avisos.join(', ');
  if(faltantes&&!window.confirm('Faltan los archivos de '+faltantes+'. ¿Exportar solo los movimientos disponibles e indicar la cobertura en el CSV?'))return null;
  await validar();
  vigente();
  const nombre='SK-Inventario-'+bodegas[q.warehouse].replaceAll(' ','-').replace(/\.+$/,'')+'-'+fecha(new Date().toISOString()).slice(0,10)+(faltantes?'-Parcial':'')+'.csv';
  const partes=[faltantes?encabezadoParcial:encabezado],vistos=new Set();
  let offset=0;
  while(offset<base.total){
   const {public:result}=await consultar({...q,offset,limit:200},base);
   vigente();
   let bloque='';
   for(const row of result.rows){
    const key=JSON.stringify([row.bodega,row.serie,row.id]);
    if(vistos.has(key))fallo('Hay registros repetidos. Actualiza la consulta e inténtalo de nuevo.');
    vistos.add(key);
    bloque+=fila(row.bodega,row,faltantes);
   }
   partes.push(bloque);
   offset+=result.rows.length;
   avance(offset,base.total);
  }
  vigente();
  if(offset!==base.total)fallo('La descarga quedó incompleta. Repite la consulta.');
  descargar(nombre,partes);
  return {nombre,cantidad:offset};
 }
 return {
  opciones:()=>({bodegas:{...bodegas},tipos:{...tipos},series:Object.fromEntries(Object.entries(series).map(([k,v])=>[k,[...v]]))}),
  resumen:k=>tarea(()=>resumen(k)),
  comparar:q=>movimientosPeriodoSK.consultar(q,{filtros,pagina,momento:modelo.momento,leer:historico}),
  periodo:q=>estadistica('periodo',q),
  detalle:q=>estadistica('detalle',q),
  nueva:q=>tarea(()=>nueva(q)),
  mover:paso=>tarea(()=>mover(paso)),
  exportar:()=>tarea(exportar)
 };
};
})();
