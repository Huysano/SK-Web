// Datos operativos
const HISTORY_SERIES_ = {
 central:['blendingDeliveries','blendingIncomes','warehouseQuantityHistory','novelties','consumptions','incomes','actas','warehouseInventories','workFrontReports'],
 production:['warehouseMovements','incomes','consumptions','incomeHistory','inventoryCounts','warehouseInventories'],
 desmin:['warehouseMovements','incomes','consumptions','warehouseInventories'],
 obras:['warehouseMovements','incomes','consumptions','warehouseInventories'],
 selectivos:['warehouseMovements','incomes','consumptions','warehouseInventories']
};
const HISTORY_PRIVATE_=['historyReceipts','historyWarehouseBase','historySpareBase','historyCutIndex'];
function historyKey_(value){return '$'+String(value);}
function historySourceKey_(value){return value==='plaza'?'central':value==='produccion'?'production':String(value||'central');}
function historyTarget_(key){return key==='production'?PROD_:satelliteWarehouse_(key);}
function historySources_(){
 const sources=[],central=findFile_();
 if(central)sources.push({key:'central',fileId:central,series:HISTORY_SERIES_.central});
 for(const target of [PROD_,...SATELLITES_]){const file=productionDataFile_(target);if(file)sources.push({key:target.id,fileId:file.getId(),series:HISTORY_SERIES_[target.id]});}
 return sources;
}
function historyReadSource_(source){return JSON.parse(DriveApp.getFileById(source.fileId).getBlob().getDataAsString('UTF-8'));}
function historyReceipt_(book,series,id){return book.historyReceipts?.[series]?.[historyKey_(id)];}
function historyPublic_(book){const view={...book};for(const name of HISTORY_PRIVATE_)delete view[name];return view;}
function historyRequireClient_(book,request){
 if(book.historyState?.version===1&&request.operationalHistoryV1!==true)throw new Error('Actualiza la aplicación para sincronizar con el inventario vigente. Los pendientes se conservan.');
}
function historyRestoreRows_(key,book,series,ids){
 if(!book.historyState||!Array.isArray(ids)||!ids.length)return;
 const present=new Set((book[series]||[]).map(row=>row.id));
 const missing=[...new Set(ids.filter(id=>id&&!present.has(id)&&historyReceipt_(book,series,id)?.v))];
 if(!missing.length)return;
 if(typeof historySqlRows_!=='function')throw new Error('El histórico no está disponible. Conserva los pendientes e instala los archivos del servicio central.');
 const rows=historySqlRows_(key,series,missing),found=new Map(rows.map(row=>[row.id,row]));
 for(const id of missing){
  const row=found.get(id),receipt=historyReceipt_(book,series,id);
  if(!row||historyRowVersion_(row)!==receipt.v)throw new Error('No se pudo comprobar el registro histórico. Los pendientes se conservan.');
  (book[series]||(book[series]=[])).push(row);
 }
}
function historyRestoreIncoming_(key,book,incoming){
 if(!book.historyState)return;
 for(const series of HISTORY_SERIES_[key]||[]){
  const rows=(Array.isArray(incoming[series])?incoming[series]:[]).filter(row=>row?.syncState==='pending');
  historyRestoreRows_(key,book,series,rows.map(row=>row?.id));
 }
 historyRestoreRows_(key,book,'actas',(incoming.novelties||[]).map(row=>row.actaId));
 // Las correcciones de una ficha recuperan únicamente su historial.
 const assets=new Set((incoming.novelties||[]).filter(row=>row?.noveltyAction).map(row=>row.assetId));
 for(const assetId of assets)historyRestoreAsset_(book,assetId);
}
function historyRestoreAsset_(book,assetId){
 if(!book.historyState||!assetId)return;
 if(typeof historySqlQuery_!=='function')throw new Error('El histórico de activos no está disponible.');
 const series=['novelties','blendingIncomes','blendingDeliveries'];let offset=0;
 do{
  const result=historySqlQuery_('central',{series,assetId,offset,limit:200});
  for(const entry of result.rows){
   const receipt=historyReceipt_(book,entry.series,entry.row.id);
   if(!receipt?.v)continue;
   if(receipt.v!==historyRowVersion_(entry.row))throw new Error('El historial del activo requiere verificación.');
   const rows=book[entry.series]||(book[entry.series]=[]);
   if(!rows.some(row=>row.id===entry.row.id))rows.push(entry.row);
  }
  if(!result.hasMore)break;offset+=result.rows.length;
  if(!result.rows.length)throw new Error('La consulta del activo no pudo completarse.');
 }while(true);
}
function historyDocuments_(book){
 const rows=new Map((book.historyDocumentIndex||[]).map(row=>[row.id,row]));
 for(const row of book.actas||[])rows.set(row.id,row);
 return [...rows.values()];
}
function historyWarehouseValue_(book,itemId){return Number(book.historyWarehouseBase?.[historyKey_(itemId)]||0);}
function historyOperationalMovements_(book){
 return (book.warehouseMovements||[]).filter(row=>!(row.assetId&&row.isTestAsset===true));
}
function historyWarehouseEffect_(book,row){
 const value=row.status==='rejected'?0:Number(row.delta||0);
 return value-Number(historyReceipt_(book,'warehouseMovements',row.id)?.e||0);
}
function historyPartBase_(book,spare){return (book.historySpareBase||[]).find(row=>row.origin===spare.origen&&(row.aliases||[row.partId]).includes(spare.partId));}
function historyPartEffect_(row,series,base,today){
 if(row.deleted||row.fechaISO>today)return 0;
 if(base.cutDate&&!productionAfterClose_(row,base.cutDate,base.cutAt))return 0;
 if(!base.cutDate&&base.openingDate&&row.fechaISO<base.openingDate)return 0;
 if(series==='consumptions')return -Number(row.cantidad||0);
 if(['income','warehouse-return'].includes(row.kind))return Number(row.cantidad||0);
 if(row.kind==='warehouse-out')return -Number(row.cantidad||0);
 return 0;
}
function historyPartTotal_(book,spare,incomes,consumptions){
 const base=historyPartBase_(book,spare);if(!base)return null;
 const today=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd');let total=base.quantity;
 for(const [series,rows] of [['incomes',incomes],['consumptions',consumptions]])for(const row of rows){
  const current=historyPartEffect_(row,series,base,today),previous=Number(historyReceipt_(book,series,row.id)?.e||0);
  total+=current-previous;
 }
 return total;
}
function historyStockSnapshot_(book,central){
 if(!book.historyState)return undefined;
 const balances=[];
 for(const origin of ['YT28','YT29','Columna28','Columna29'])for(const part of productionCatalog_(central.parts||[],central.inventoryCriteria||[],origin).values())
  balances.push({origin,partId:part.partId,aliases:part.aliases,quantity:productionSpareBalance_(book,{partId:part.partId,origen:origin},central)});
 return {at:new Date().toISOString(),revision:book.historyState.epoch+'|'+(book.updatedAt||'')+'|'+(book.warehouseRevision||0),balances};
}
function historyClosedCuts_(book){
 const cuts=new Map((book.historyCutIndex||[]).map(row=>[row.id,row]));
 for(const row of book.inventoryCounts||[])if(row.status==='closed')cuts.set(row.id,{id:row.id,origin:row.origin,date:row.date,closedAt:row.closedAt});
 for(const report of book.warehouseInventories||[])for(const row of report.referenceCuts||[])cuts.set(row.id,row);
 return [...cuts.values()];
}
function historyConfirmed_(key,series,row){
 if(!row?.id||row.pending||row.syncState==='pending'||row.syncError||row.syncRejected||row.bridgePending||row.noveltyAction?.status==='pending')return false;
 if(row.syncState&&row.syncState!=='synced'||row.status&&row.status!=='synced'&&!(series==='inventoryCounts'&&row.status==='closed'))return false;
 if(row.syncState==='synced'||row.status==='synced')return true;
 if(series==='inventoryCounts')return row.status==='closed';
 if(series==='warehouseInventories')return !!row.requestSignature&&!!row.recordedAt;
 if(series==='incomeHistory')return !!row.incomeId&&!!row.before&&!!row.after&&!!row.at;
 if(series==='workFrontReports')return typeof row.owner==='string'&&row.owner.startsWith('labor:')&&!!row.personId&&!!row.createdAt;
 return key==='production'&&['incomes','consumptions'].includes(series)&&Number.isFinite(Date.parse(row.createdAt))&&Number.isFinite(row.cantidad)&&!!row.partId&&!!(row.registradoPor||row.sourceWarehouseMovementId||row.sourceDeliveryId);
}
function historyRecordedTime_(row){
 return Math.max(0,...['createdAt','updatedAt','syncedAt','recordedAt','closedAt','at'].map(key=>Date.parse(row[key])||0));
}
function historyPins_(book,key){
 const pins=new Set(),pin=row=>{if(row?.id)pins.add(row.id);},valid=row=>row&&!row.deleted&&!row.reversed&&!row.reversado&&row.status!=='rejected';
 const today=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd');
 for(const series of HISTORY_SERIES_[key])for(const row of book[series]||[]){
  const date=row.fechaISO||row.fechaNovedad||row.date;
  if(typeof date==='string'&&date.slice(0,10)>today)pin(row);
 }
 const deliveries=book.blendingDeliveries||[],movements=book.warehouseMovements||[];
 if(key==='central'){
  const criteria=new Map((book.inventoryCriteria||[]).map(row=>[row.id,row]));
  for(const target of [PROD_,...SATELLITES_]){
   const settings=productionWarehouseSettings_(target);if(!settings.enabled)continue;
   const file=productionDataFile_(target),destination=file?productionReadData_(file,target):{};
   const imported=new Set((destination.warehouseMovements||[]).filter(row=>row.status!=='rejected').map(row=>row.sourceDeliveryId));
   for(const row of deliveries){
    const item=criteria.get(row.itemId);
    if(valid(row)&&item&&warehouseAccepts_(item,target)&&productionWarehouseDestination_(row,target)&&String(row.createdAt||'')>=settings.transferStartAt&&
      !imported.has(row.id)&&!historyReceipt_(destination,'warehouseMovements','plaza-'+row.id)?.v)pin(row);
   }
  }
 }
 for(const loan of deliveries.filter(row=>valid(row)&&cargoNorm_(row.deliveryType)==='prestamo'&&row.movementType!=='DEVOLUCIÓN')){
  const returns=deliveries.filter(row=>valid(row)&&row.loanId===loan.id&&row.movementType==='DEVOLUCIÓN')
   .concat((book.blendingIncomes||[]).filter(row=>valid(row)&&loan.assetId&&row.assetId===loan.assetId&&row.loanId===loan.id));
  if(!returns.length){pin(loan);for(const row of deliveries)if(row.loanId===loan.id)pin(row);}
 }
 for(const loan of movements.filter(row=>valid(row)&&(row.kind==='loan'||row.sourceLoan))){
  const returns=movements.filter(row=>valid(row)&&(row.loanId===loan.id||loan.sourceDeliveryId&&row.sourceLoanId===loan.sourceDeliveryId));
  if(returns.reduce((n,row)=>n+Number(row.quantity||0),0)<Number(loan.quantity||0)){pin(loan);returns.forEach(pin);}
 }
 const latest=new Map();
 for(const series of ['novelties','blendingIncomes','blendingDeliveries','warehouseMovements','warehouseQuantityHistory'])for(const row of book[series]||[]){
  if(!valid(row))continue;
  const id=row.assetId||(['warehouseMovements','warehouseQuantityHistory'].includes(series)&&row.itemId);if(!id)continue;
  const index=series+'|'+id,previous=latest.get(index);
  if(!previous||historyRecordedTime_(row)>=historyRecordedTime_(previous))latest.set(index,row);
 }
 latest.forEach(pin);
 for(const asset of book.assets||[])if(asset.currentNoveltyId)pins.add(asset.currentNoveltyId);
 for(const row of book.inventoryCounts||[])if(row.status!=='closed')pin(row);
 return pins;
}
function historyCompactVerified_(key,snapshot,receipt){
 if(receipt?.verified!==true||receipt.sourceKey!==key||!receipt.archiveId||!receipt.sha256)throw new Error('No hay una copia histórica verificada.');
 const source=historySources_().find(row=>row.key===key);
 if(!source||source.fileId!==receipt.fileId)throw new Error('La copia histórica pertenece a otra base.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  if(typeof historyArchiveReceiptValid_!=='function'||!historyArchiveReceiptValid_(key,receipt))throw new Error('La copia histórica ya no es la versión vigente.');
  const current=historyReadSource_(source),book=JSON.parse(JSON.stringify(current));
  const central=key==='central'?book:historyReadSource_(historySources_().find(row=>row.key==='central'));
  const at=nextRevision_(current.historyState?.compactedAt),cutoff=Date.now()-7*86400000;
  const pins=historyPins_(book,key),remove=new Map(),seriesList=HISTORY_SERIES_[key];
  if(key==='production'){
   const today=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd');
   if((book.incomes||[]).some(row=>row.kind==='initial'&&!row.deleted&&row.fechaISO>today)||(book.inventoryCounts||[]).some(row=>row.status==='closed'&&row.date>today))
    throw new Error('Hay un saldo inicial o un inventario con fecha futura. Se conserva la base hasta revisar su fecha.');
   const known=new Set();for(const origin of ['YT28','YT29','Columna28','Columna29'])for(const part of productionCatalog_(central.parts||[],central.inventoryCriteria||[],origin).values())for(const alias of part.aliases)known.add(origin+'|'+alias);
   for(const series of ['incomes','consumptions'])for(const row of book[series]||[])if(!known.has(row.origen+'|'+row.partId))pins.add(row.id);
  }
  for(const series of seriesList){
   const versions=receipt.rowVersions?.[series]||{},originals=new Map((snapshot[series]||[]).map(row=>[row.id,row]));
   remove.set(series,new Set((book[series]||[]).filter(row=>{
    const original=originals.get(row.id),version=Object.prototype.hasOwnProperty.call(versions,row.id)&&versions[row.id];
    return !pins.has(row.id)&&historyConfirmed_(key,series,row)&&historyRecordedTime_(row)>0&&historyRecordedTime_(row)<cutoff&&
     original&&version===historyRowVersion_(original)&&version===historyRowVersion_(row);
   }).map(row=>row.id)));
  }
  // Conservar referencias de operaciones aún presentes.
  let again=true;
  while(again){again=false;for(const series of seriesList)for(const row of book[series]||[]){
   if(remove.get(series).has(row.id))continue;
   for(const field of ['loanId','reversalOf','sourceWarehouseMovementId','sourceLoanId','actaId']){
    const id=row[field];if(!id)continue;
    for(const set of remove.values())if(set.delete(id))again=true;
   }
  }}
  const total=[...remove.values()].reduce((n,ids)=>n+ids.size,0);
  if(!total)return {source:key,removed:0};
  const receipts=book.historyReceipts||(book.historyReceipts={});
  function remember(series,row,extra={}){
   const entries=receipts[series]||(receipts[series]={}),index=historyKey_(row.id);
   entries[index]={...(entries[index]||{}),...extra};
  }
  if(key!=='central'){
   // Las pruebas continúan visibles en el libro mientras están abiertas. Al dejar su
   // delta fuera del saldo histórico y de sus recibos, cerrar la prueba quita solo ese delta.
   const operationalMovements=historyOperationalMovements_(book);
   const target=historyTarget_(key),base={},ids=new Set([...(book.warehouseMovements||[]).map(row=>row.itemId),...Object.keys(book.historyWarehouseBase||{}).map(id=>id.slice(1))]);
   for(const itemId of ids){
    const value=historyWarehouseValue_(book,itemId)+operationalMovements.filter(row=>row.itemId===itemId).reduce((n,row)=>n+historyWarehouseEffect_(book,row),0);
    if(!Number.isFinite(value))throw new Error('Saldo de bodega no válido. Se conserva la base.');
    base[historyKey_(itemId)]=value;
   }
   const parts=[];
   if(target===PROD_){
    for(const origin of ['YT28','YT29','Columna28','Columna29'])for(const part of productionCatalog_(central.parts||[],central.inventoryCriteria||[],origin).values()){
     const old=historyPartBase_(book,{origen:origin,partId:part.partId});
     const closed=(book.inventoryCounts||[]).filter(row=>row.status==='closed'&&row.origin===origin&&row.date<=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd')).sort((a,b)=>b.date.localeCompare(a.date)||String(b.closedAt||'').localeCompare(String(a.closedAt||'')))[0];
     const opening=closed?.rows?.find(row=>(row.aliases||[row.partId]).some(id=>part.aliases.includes(id)));
     const initial=(book.incomes||[]).filter(row=>row.origen===origin&&part.aliases.includes(row.partId)&&row.kind==='initial'&&!row.deleted).at(-1);
     const quantity=productionSpareBalance_(book,{partId:part.partId,origen:origin},central);
     if(!Number.isFinite(quantity))throw new Error('Saldo de repuesto no válido. Se conserva la base.');
     parts.push({origin,partId:part.partId,aliases:part.aliases,quantity,cutDate:old?.cutDate||(opening?closed.date:''),cutAt:old?.cutAt||(opening?closed.closedAt:''),openingDate:old?.openingDate||(!opening&&initial?.openingFromDate?initial.fechaISO:'')});
    }
   }
   book.historyWarehouseBase=base;
   for(const row of operationalMovements)remember('warehouseMovements',row,{e:row.status==='rejected'?0:Number(row.delta||0)});
   for(const previous of book.historySpareBase||[])if(!parts.some(row=>row.origin===previous.origin&&row.aliases.some(id=>(previous.aliases||[previous.partId]).includes(id))))parts.push(previous);
   book.historySpareBase=parts;
   const today=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd');
   for(const series of ['incomes','consumptions'])for(const row of book[series]||[]){const part=historyPartBase_(book,{origen:row.origen,partId:row.partId});if(part)remember(series,row,{e:historyPartEffect_(row,series,part,today)});}
   book.historyCutIndex=historyClosedCuts_(book);
  }else{
   const project=createAssetHistory().batchProjector(book);
   book.assets=(book.assets||[]).map(row=>row.deleted?row:project(row).asset);
   const documents=new Map((book.historyDocumentIndex||[]).map(row=>[row.id,row]));
   for(const row of book.actas||[])if(remove.get('actas').has(row.id))documents.set(row.id,Object.fromEntries(['id','tipo','consecutivo','fecha','sinNumero','deleted','documentStatus','updatedAt'].filter(field=>row[field]!==undefined).map(field=>[field,row[field]])));
   book.historyDocumentIndex=[...documents.values()];
  }
  for(const series of seriesList){
   for(const row of book[series]||[])if(remove.get(series).has(row.id))remember(series,row,{v:historyRowVersion_(row)});
   book[series]=(book[series]||[]).filter(row=>!remove.get(series).has(row.id));
  }
  if(key==='central'){
   const before=createAssetHistory().batchProjector(current),after=createAssetHistory().batchProjector(book),rules=createAssetHistory();
   for(const asset of book.assets||[])if(!asset.deleted&&JSON.stringify(rules.snapshot(before(current.assets.find(row=>row.id===asset.id)).asset))!==JSON.stringify(rules.snapshot(after(asset).asset)))
    throw new Error('La ficha de un activo requiere revisión antes del recorte: '+asset.id);
  }else{
   for(const item of central.inventoryCriteria||[])if(warehouseQuantityEligible_(item,historyTarget_(key))){
    const old=productionWarehouseBalance_(current,item,central,historyTarget_(key)),next=productionWarehouseBalance_(book,item,central,historyTarget_(key));
    if(!Number.isFinite(next)||Math.abs(old-next)>QUANTITY_EPSILON_)throw new Error('El recorte no conserva el saldo de '+(item.name||item.id));
   }
  }
  book.historyState={version:1,epoch:(Number(current.historyState?.epoch)||0)+1,compactedAt:at,cutoffAt:new Date(cutoff).toISOString(),warehouseBaseRevision:Number(book.warehouseRevision)||0};
  book.updatedAt=nextRevision_(book.updatedAt);
  DriveApp.getFileById(source.fileId).setContent(JSON.stringify(book));
  return {source:key,removed:total,epoch:book.historyState.epoch};
 }finally{lock.releaseLock();}
}
function historyQuery_(q){
 const key=historySourceKey_(q.warehouse),allowed=HISTORY_SERIES_[key];
 if(!allowed)throw new Error('Bodega no válida.');
 const centralId=findFile_(),central=centralId?readFile_(centralId):{},scope=q.sessionScope||'admin';let permitted=allowed;
 if(scope==='admin')verifyAdminToken_(q.token);
 else if(scope==='plaza'){
  verifyToken_(q.token,central);if(key!=='central')throw new Error('Consulta no autorizada.');
  permitted=['blendingDeliveries','blendingIncomes','warehouseQuantityHistory','novelties'];
 }else{
  const user=verifyProductionToken_(q.token,central,scope);
  if(scope!==key)throw new Error('Consulta no autorizada.');
  if(scope==='production')permitted=[...new Set([
   ...(productionCan_(user,'warehouse')?['warehouseMovements','warehouseInventories']:[]),
   ...(productionCan_(user,'mechanic')?['incomes','consumptions','inventoryCounts','incomeHistory','warehouseInventories']:[])
  ])];
 }
 const series=Array.isArray(q.series)?q.series:[q.series];
 if(!series.length||series.length>10||series.some(name=>!permitted.includes(name)))throw new Error('Consulta no válida.');
 const source=key==='central'?{fileId:centralId}:historySources_().find(row=>row.key===key);
 const book=key==='central'?central:source?historyReadSource_(source):{};
 if(typeof historySqlQuery_!=='function')throw new Error('Instala el módulo de historial en el servicio central.');
 const limit=q.limit===undefined?100:Number(q.limit),offset=q.offset===undefined?0:Number(q.offset);
 if(!Number.isSafeInteger(limit)||limit<1||limit>200||!Number.isSafeInteger(offset)||offset<0)throw new Error('Página de consulta no válida.');
 const overlay=Object.fromEntries(series.map(name=>[name,book[name]||[]]));
 const result=historySqlQuery_(key,{series,from:q.from,to:q.to,assetId:q.assetId,itemId:q.itemId,id:q.id,search:q.search,offset,limit,overlay});
 for(const entry of result.rows){entry.confirmed=historyConfirmed_(key,entry.series,entry.row);entry.row={...entry.row};for(const field of ['requestSignature','pinHash','passwordHash','token'])delete entry.row[field];}
 const revision=historyRowVersion_([book.updatedAt||'',book.warehouseRevision||0,book.historyState?.epoch||0,result.archiveVersion||'']);
 return json_({ok:true,protocol:'history-v1',...result,revision,archivedAt:result.archivedAt||book.historyState?.compactedAt||''});
}
