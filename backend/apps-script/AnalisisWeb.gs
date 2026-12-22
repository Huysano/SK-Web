// Datos mínimos de lectura para la aplicación web. Se reutiliza el mismo corte
// de cada bodega que calculó los saldos de Análisis de inventario.
function analisisCorteWeb_(central,libros,list,items){
 const personal=Array.isArray(central.personal)?central.personal.filter(p=>p&&!p.deleted&&!p.deletedAt&&!p.isTest).map(p=>({
  personId:String(p.id||''),person:String(p.nombre||p.name||''),document:String(p.documento??''),
  company:String(p.empresa||''),position:String(p.cargo||'')
 })):null;
 const catalogo=new Map((central.inventoryCriteria||[]).filter(Boolean).map(i=>[i.id,i]));
 for(const i of items){
  const criterio=catalogo.get(i.itemId);
  if(i.group&&criterio?.productionPartId)i.productionPartId=String(criterio.productionPartId);
  if(Array.isArray(criterio?.allowedWarehouses))i.allowedWarehouses=criterio.allowedWarehouses;
 }
 const pruebas=new Set([...(central.closedTestAssets||[]),...(central.assets||[]).filter(a=>a?.isTestAsset)].map(a=>a?.id).filter(Boolean));
 const campos=new Set(('id line syncEventId eventId itemId itemName criterionId partId nombreRepuesto partName assetId assetLabel isFixedAsset quantity cantidad unit unidad origen origin destino '+
 'kind deliveryType movementType exitKind incomeType destination destinationWarehouseId destinationMine destinationArea '+
 'sourceWarehouseId receivedFromProduction sourceDeliveryId sourceWarehouseMovementId sourceLoanId '+
 'createdAt occurredAt recordedAt fecha fechaISO date horaLocal horaRegistro sourceCreatedAt bringsReplacement '+
 'personId personName personDocument personCompany recipientId recipientName recipientDocument recipientCompany').split(' '));
 const ignorar=r=>!r||r.deleted||r.deletedAt||r.reversed||r.reversado||r.reversedAt||r.reversalOf||r.isTest||r.isTestAsset||pruebas.has(r.assetId)||r.pending||r.syncError||r.syncRejected||r.bridgePending||r.noveltyAction?.status==='pending';
 const simple=r=>{
  const fila={};
  for(const k of Object.keys(r)){
   if(!campos.has(k))continue;
   const v=r[k];
   if(typeof v==='string'||typeof v==='boolean'||Number.isFinite(v))fila[k]=v;
  }
  return fila;
 };
 const movimientosAnalisis=[];
 let parcialAnalisis=false;
 for(const warehouse of list){
  const book=libros.get(warehouse)?.book;
  // Una bodega que aún carece de archivo no tiene operaciones. skAnalitica_
  // ya indica su ausencia junto con los saldos.
  if(!book)continue;
  if(book.historyState||book.historyReceipts||book.historyWarehouseBase||book.historySpareBase)parcialAnalisis=true;
  const seriesEnBodega=warehouse==='central'?['blendingDeliveries','blendingIncomes','incomes']:['warehouseMovements','incomes'];
  for(const series of seriesEnBodega){
   if(!Array.isArray(book[series])){if(book[series]!=null)parcialAnalisis=true;continue;}
   const anulados=new Set(book[series].filter(r=>r?.reversalOf&&!r.deleted&&!r.pending&&!r.syncRejected&&!r.syncError&&
    (r.status==='synced'||r.syncState==='synced')).map(r=>r.reversalOf));
   for(const r of book[series]){
    if(ignorar(r)||anulados.has(r.id))continue;
    if((r.syncState&&r.syncState!=='synced')||(r.status&&r.status!=='synced'))continue;
    const confirmado=r.syncState==='synced'||r.status==='synced'||
      (warehouse==='production'&&series==='incomes'&&Number.isFinite(Date.parse(r.createdAt))&&Number.isFinite(r.cantidad)&&!!r.partId&&!!(r.registradoPor||r.sourceWarehouseMovementId||r.sourceDeliveryId));
    if(!confirmado)continue;
    if(!r.id){parcialAnalisis=true;continue;}
    const row=simple(r);
    const partes=[r.lines,r.items,r.parts].find(v=>Array.isArray(v)&&v.length);
    if(partes){
     row.lines=[];
     partes.forEach((p,i)=>{if(!ignorar(p))row.lines.push({...simple(p),line:p.line||i+1});});
     if(!row.lines.length)continue;
    }
    movimientosAnalisis.push({warehouse,series,confirmed:true,row});
   }
  }
 }
 return {personal,movimientosAnalisis,parcialAnalisis};
}

// Este punto de entrada recibe exclusivamente la sesión de solo lectura.
// AnalisisInventario.gs conserva los contratos de escritorio y sus validaciones.
function analisisConsulta_(q){
 if(q.sessionScope!=='analisis')throw Error('Sesión no autorizada.');
 if(q.action==='historyQueryV1'){
  if(typeof skLecturaHistorica_!=='function')throw Error('Falta el módulo de histórico de Análisis.');
  return skLecturaHistorica_(q);
 }
 if(q.action!=='skAnalisisV1'||q.detalle!==true||q.fichas!==true||q.personal!==true||
  Object.keys(q).some(k=>!['action','sessionScope','token','warehouse','detalle','fichas','personal'].includes(k)))
  throw Error('Solicitud no válida.');
 verifyAnalisisToken_(q.token);
 if(typeof skAnalitica_!=='function')throw Error('Falta el módulo Análisis de inventario.');
 return json_(skAnalitica_(q.warehouse,true,true));
}
