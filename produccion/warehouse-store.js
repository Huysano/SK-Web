/* Cada movimiento y pendiente se guarda por separado; ninguna escritura borra la cola. */
(()=>{
 'use strict';
 const scope=window.SKWarehouseScope;
 const satellite={desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'}[scope];
 const protocol=(satellite?scope:'production')+'-warehouse-v1';
 const database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('sk-'+protocol,1);
  request.onupgradeneeded=()=>{
   request.result.createObjectStore('meta');
   for(const name of ['records','pending'])request.result.createObjectStore(name,{keyPath:['account','id']}).createIndex('account','account');
  };
  request.onsuccess=()=>{request.result.onversionchange=()=>request.result.close();resolve(request.result)};
  request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('Cierra las otras ventanas de '+(satellite||'Producción')+' para abrir la bodega.'));
 });
 database.catch(()=>{});
 const clean=row=>{const {account,syncRejected,syncError,...value}=row;return value};
 async function read(account){
  const db=await database;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['meta','records','pending']),result={};
   const meta=tx.objectStore('meta').get(account);meta.onsuccess=()=>Object.assign(result,meta.result||{});
   for(const name of ['records','pending']){
    const request=tx.objectStore(name).index('account').getAll(account);
    request.onsuccess=()=>{
     const rows=request.result;
     // El índice de cuenta devuelve UUID en orden alfabético. La apertura debe viajar antes de las salidas posteriores.
     if(name==='pending')rows.sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))||Number(b.kind==='opening')-Number(a.kind==='opening'));
     result[name]=rows.map(({account,...row})=>row);
    };
   }
   tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error);tx.onerror=()=>{};
  });
 }
 async function queue(account,row,authorize){
  globalThis.SKRecordLimits?.check(row);
  const db=await database;authorize?.();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('pending','readwrite');tx.objectStore('pending').add({...row,account});
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>{};
  });
 }
 async function discard(account,reviewed){
  const db=await database;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('pending','readwrite'),table=tx.objectStore('pending'),request=table.get([account,reviewed.id]);
   request.onsuccess=()=>{if(request.result?.syncRejected&&JSON.stringify(clean(request.result))===JSON.stringify(clean(reviewed)))table.delete([account,reviewed.id]);};
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>{};
  });
 }
 function belongsToClosedTest(request,id){
  return typeof id==='string'&&id!==''&&(request.assetId||request.newAsset?.id)===id&&(!request.newAsset||request.newAsset.id===id);
 }
 function validate(result,sent,current){
  if(result?.ok!==true||result.protocol!==protocol||!Number.isSafeInteger(result.cursor)||result.cursor<0||!Array.isArray(result.rows)||!Array.isArray(result.receipts)||!Array.isArray(result.balances)||!Array.isArray(result.roles)||!result.settings)throw new Error('Respuesta incompleta. Se conservan todos los pendientes.');
  if(current.historyState?.version===1&&result.historyState?.version!==1)throw new Error('El servicio no confirmó la base del historial. Se conservó la copia anterior.');
  if(!result.reset&&result.cursor<(current.cursor||0))throw new Error('Llegó una respuesta anterior. Vuelve a sincronizar.');
  if(!current.catalog&&!result.catalog)throw new Error('Falta descargar el catálogo de la bodega.');
  if(result.closedTestAssetIds!==undefined&&(!Array.isArray(result.closedTestAssetIds)||result.closedTestAssetIds.some(id=>typeof id!=='string'||!id)))throw new Error('La lista de pruebas cerradas no es válida.');
  const cleanup=result.warehouseCleanupRevision??0;
  if(!Number.isSafeInteger(cleanup)||cleanup<0||cleanup>result.cursor||cleanup<(current.warehouseCleanupRevision||0))throw new Error('La revisión del cierre no es válida.');
  const compact=result.historyState?.version===1,hasBase=compact||cleanup>0,base=hasBase?result.historyBaseRevision:0,pinned=hasBase?result.pinnedRows:[];
  if(hasBase&&(!Number.isSafeInteger(base)||base<cleanup||base>result.cursor||!Array.isArray(pinned)||compact&&!Number.isSafeInteger(result.historyState.epoch)))throw new Error('Falta la base del historial. Se conservó la copia anterior.');
  if(hasBase&&!result.reset&&((current.cursor||0)<base||compact&&current.historyState?.epoch!==result.historyState.epoch))throw new Error('La base del historial cambió. Vuelve a sincronizar.');
  if(pinned.some(row=>!row?.id||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>base||row.status==='rejected'))throw new Error('Los préstamos recibidos no corresponden a la base del historial.');
  const revisions=new Set(result.rows.map(row=>row.revision));
  if(revisions.size!==result.rows.length)throw new Error('La respuesta contiene revisiones repetidas.');
  if(new Set([...result.rows,...pinned].map(row=>row.id)).size!==result.rows.length+pinned.length)throw new Error('Movimientos duplicados en la respuesta.');
  if(hasBase&&result.rows.some(row=>!Number.isSafeInteger(row.revision)||row.revision<=base||row.revision>result.cursor))throw new Error('La revisión de los movimientos no es válida.');
  for(let revision=result.reset?base+1:Math.max(base+1,(current.cursor||0)+1);revision<=result.cursor;revision++)if(!revisions.has(revision))throw new Error('Faltan movimientos de la sincronización. Se conservó la copia anterior.');
  const receipts=new Map(result.receipts.map(row=>[row.id,row]));
  if(receipts.size!==result.receipts.length||receipts.size!==sent.length)throw new Error('Faltan confirmaciones individuales.');
  if(result.confirmationRows!==undefined&&(!Array.isArray(result.confirmationRows)||result.confirmationRows.some(row=>!row?.id||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>result.cursor)))throw new Error('Las confirmaciones del historial no son válidas.');
  const records=new Map([...(result.reset?[]:current.records||[]),...pinned,...result.rows,...(result.confirmationRows||[])].map(row=>[row.id,row]));
  for(const request of sent){
   const receipt=receipts.get(request.id),saved=records.get(request.id);
   if(!receipt||!['accepted','already-applied','rejected'].includes(receipt.status))throw new Error('Confirmación no válida.');
   if(receipt.closedTestAssetId!==undefined&&(receipt.status!=='rejected'||!belongsToClosedTest(request,receipt.closedTestAssetId)))throw new Error('El cierre de prueba no corresponde al movimiento enviado.');
   if(receipt.status!=='rejected'&&saved?.requestSignature!==JSON.stringify(clean(request)))throw new Error('El movimiento confirmado no coincide con lo enviado.');
   if(receipt.status!=='rejected'&&request.newAsset?.tamano!=null&&
     (saved?.newAsset?.tamano!==request.newAsset.tamano||saved.newAsset.unidadTamano!==request.newAsset.unidadTamano))
    throw new Error('El servicio no confirmó el tamaño y la unidad del activo. Se conserva el movimiento pendiente.');
   if(receipt.status!=='rejected'&&request.equipmentAssetId&&saved?.equipmentAssetId!==request.equipmentAssetId)throw new Error('El servicio no confirmó la motosierra del consumo. Se conserva el movimiento pendiente.');
   if(receipt.status!=='rejected'&&scope==='obras'&&request.kind==='delivery'&&request.horaRegistro!==undefined&&saved?.horaRegistro!==request.horaRegistro)throw new Error('El servicio no confirmó la hora de la entrega. Se conserva el movimiento pendiente.');
  }
  return receipts;
 }
 async function reconcile(account,result,sent){
  const db=await database;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['meta','records','pending'],'readwrite');let failure;
   const fail=error=>{failure=error;tx.abort()};
   const current={records:[]};let ready=0;
   const apply=()=>{if(++ready!==2)return;try{
    const receipts=validate(result,sent,current),records=tx.objectStore('records'),pending=tx.objectStore('pending');
    if(result.reset)for(const row of current.records)records.delete([account,row.id]);
    for(const row of [...(result.pinnedRows||[]),...result.rows])records.put({...row,account});
    for(const row of sent){
     const request=pending.get([account,row.id]);request.onsuccess=()=>{
      if(!request.result||JSON.stringify(clean(request.result))!==JSON.stringify(clean(row)))return;
      const receipt=receipts.get(row.id);
      if(receipt.status==='rejected'&&!receipt.closedTestAssetId)pending.put({...request.result,syncRejected:true,syncError:receipt.error||'Movimiento rechazado.'});
      else pending.delete([account,row.id]);
     };
    }
    if(result.closedTestAssetIds?.length){
     const closed=new Set(result.closedTestAssetIds),query=pending.index('account').openCursor(account);
     query.onsuccess=()=>{
      const cursor=query.result;if(!cursor)return;
      const row=cursor.value,id=row.assetId||row.newAsset?.id;
      if(row.syncRejected&&closed.has(id)&&belongsToClosedTest(row,id))cursor.delete();
      cursor.continue();
     };
    }
    const {rows,pinnedRows,confirmationRows,closedTestAssetIds,receipts:ignored,records:unused,...metadata}=result;
    tx.objectStore('meta').put({...current,...metadata,records:undefined,catalog:result.catalog||current.catalog},account);
   }catch(error){fail(error)}};
   const meta=tx.objectStore('meta').get(account);meta.onsuccess=()=>{Object.assign(current,meta.result||{});apply()};
   const rows=tx.objectStore('records').index('account').getAll(account);rows.onsuccess=()=>{current.records=rows.result;apply()};
   tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||new Error('No se confirmó el guardado local.'));tx.onerror=()=>{};
  });
 }
 window.SKProductionWarehouseStore={read,queue,discard,reconcile,clean,validate};
})();
