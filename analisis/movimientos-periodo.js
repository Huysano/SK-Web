'use strict';
// Usado por el lector web y por el proceso principal de escritorio.
const movimientosPeriodoSK = (() => {
 const normal = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const texto = v => typeof v === 'string' || Number.isSafeInteger(v) ? String(v).trim().slice(0,4096) : '';
 function vigente(r) {
  return r && !r.deleted && !r.deletedAt && !r.reversed && !r.reversado && !r.reversedAt && !r.reversalMovementId && !r.cancelled && !r.canceled && !r.anulado &&
   r.confirmed !== false && r._historyConfirmed !== false && !r.testMovement &&
   !r.pending && !r.syncError && !r.bridgePending && !r.syncRejected && !r.isTest && !r.isTestAsset &&
   [r.syncState,r.status].every(v => !v || v === 'synced');
 }
 function sentido(serie,r) {
  const tipo = normal(r.movementType), salida = normal(r.deliveryType || r.kind);
  if (['reversion','devolucion','return'].includes(tipo) || r.loanId || r.sourceLoanId) return '';
  if (serie === 'blendingIncomes') return r.sourceWarehouseId || r.receivedFromProduction || r.sourceMovementId || r.sourceWarehouseMovementId || r.sourceDeliveryId ? '' : 'ingresos';
  if (serie === 'incomes') return !r.sourceWarehouseMovementId && !r.sourceDeliveryId && (!r.kind || r.kind === 'income') ? 'ingresos' : '';
  if (serie === 'warehouseMovements') {
   if (r.kind === 'income' && !r.sourceWarehouseId && !r.sourceDeliveryId) return 'ingresos';
   return ['delivery','assignment'].includes(r.kind) ? 'entregas' : '';
  }
  if (serie !== 'blendingDeliveries' || ['warehouse','mine'].includes(r.exitKind) || r.destinationWarehouseId ||
      r.sourceWarehouseId || r.sourceDeliveryId || r.sourceWarehouseMovementId ||
      /^(?:produccion|inventario de produccion|bodega de produccion(?:\s*[-–—]?\s*(?:n\.?|nivel)\s*4)?|bodega (?:de )?(?:desmin|sostenimiento|obras civiles|selectivos)|traslado|reparacion)$/.test(normal(r.destination)) ||
      /prestamo|loan|traslado|transfer|reparacion|devolucion|reversion/.test(salida + ' ' + tipo)) return '';
  return ['', 'delivery','entrega','asignacion','assignment'].includes(salida) ? 'entregas' : '';
 }
 async function consultar(datos,{filtros,pagina,momento,leer}) {
  if (!datos || Object.keys(datos).sort().join(',') !== 'from,to,warehouse' || !datos.from || !datos.to) throw Error('Elige un período válido.');
  const query = filtros({...datos,limit:200});
  query.series = query.series.filter(s => ['blendingIncomes','blendingDeliveries','warehouseMovements','incomes'].includes(s));
  const referencias = new Map(), vistos = new Set(), avisos = new Set();
  const lineasPorMovimiento = new Map(), revertidos = new Set();
  let base, offset = 0;
  do {
   const q = {...query,offset}, respuesta = await leer(q);
   base = pagina(respuesta,q,base).base;
   for (const aviso of base.avisos || []) avisos.add('Falta el histórico de '+aviso+'.');
   for (const entrada of respuesta.rows) {
    const {row,series,confirmed} = entrada;
    const key = JSON.stringify([entrada.warehouse || q.warehouse,series,row.id]);
    if (vistos.has(key)) throw Error('El histórico cambió durante la consulta. Vuelve a consultar.');
    vistos.add(key);
    if (confirmed === false || !vigente(row)) continue;
    if (row.reversalOf) {
     revertidos.add(JSON.stringify([entrada.warehouse || q.warehouse,series,row.reversalOf]));
     continue;
    }
    const aportes = [];
    const lineas = [row.lines,row.items,row.parts].find(v => Array.isArray(v) && v.length);
    for (const parte of lineas || [row]) {
     if (!vigente(parte) || parte.reversalOf) continue;
     const r = lineas ? {...row,...parte} : row, columna = sentido(series,r);
     if (!columna) continue;
     const fecha = momento(series,{...r,updatedAt:undefined,syncedAt:undefined}).slice(0,10);
     const raw = r.quantity ?? r.cantidad;
     const cantidad = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+(?:[.,]\d+)?$/.test(raw.trim()) ? Number(raw.replace(',','.')) : NaN;
     const itemId = texto(r.itemId || r.criterionId || r.partId);
     const name = texto(r.itemName || r.nombreRepuesto || r.partName);
     if (!fecha || !Number.isFinite(cantidad) || cantidad <= 0 || (!itemId && !name)) {
      avisos.add('Hay movimientos sin fecha, elemento o cantidad válida. Las cifras son parciales.');continue;
     }
     if (fecha < q.from || fecha > q.to) continue;
     const unit = texto(r.unit || r.unidad), grupo = texto(r.origen || r.origin || r.destino);
     const k = JSON.stringify([itemId, name, unit, grupo]);
     const ref = referencias.get(k) || {itemId,name,unit,grupo,ingresos:0,entregas:0};
     aportes.push({ref,columna,cantidad});
     referencias.set(k,ref);
    }
    if (aportes.length) lineasPorMovimiento.set(key,aportes);
   }
   offset += respuesta.rows.length;
   if (!respuesta.hasMore) break;
  } while (offset < base.total);
  for (const [id,aportes] of lineasPorMovimiento) {
   if (revertidos.has(id)) continue;
   for (const {ref,columna,cantidad} of aportes) ref[columna]+=cantidad;
  }
  return {filas:[...referencias.values()].filter(r=>r.ingresos || r.entregas),avisos:[...avisos]};
 }
 return {consultar};
})();
if (typeof module !== 'undefined') module.exports = movimientosPeriodoSK;
