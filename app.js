// SK: permisos de criterios v1
const DB='sk-web-local',VER=10,stores=['personal','assets','novelties','parts','consumptions','incomes','inventoryCriteria','inventoryStock','blendingIncomes','blendingDeliveries','actas'];const quantityAdjustments='inventoryQuantityAdjustments',localStores=[...stores,quantityAdjustments];let db;const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],uuid=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`,now=()=>new Date().toISOString();
const GOOGLE_CLIENT_ID='102740984387-di4t4r2djjc9t4l84b8ttl7cf49ef20g.apps.googleusercontent.com';
const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.appdata',CLOUD_FILE='sk-web-central.json';let tokenClient,accessToken='';
const satelliteQuantityCaches={desmin:'desminQuantityCache',obras:'obrasQuantityCache',selectivos:'selectivosQuantityCache'};
const productionQuantityCache='productionQuantityCache',productionBalanceMetaKey=['snapshot-v1'];
const assetProfileStore='assetNoveltyProfiles',historyMetadataStore='historyMetadata';
const assetEventStores=['novelties','blendingIncomes','blendingDeliveries'];
const assetProfileTables=['assets','personal',...assetEventStores,assetProfileStore];
function isAssetRecordStore(name){return name==='assets'||assetEventStores.includes(name)}
function recordAssetId(name,row){return name==='assets'?row?.id:row?.assetId}
function checkClosedTestWrite(tx,name,row,abort){
 const assetId=recordAssetId(name,row);
 if(!assetId)return;
 const read=tx.objectStore(historyMetadataStore).get(name);
 read.onsuccess=()=>{if(read.result?.closedTestAssetIds?.includes(assetId))abort(new Error('La prueba de este activo ya está cerrada.'))};
}
function openDB(){return new Promise((ok,no)=>{
 const r=indexedDB.open(DB,VER);
 r.onupgradeneeded=()=>{
  for(const name of [...localStores,assetProfileStore,productionQuantityCache,...Object.values(satelliteQuantityCaches),'warehouseQuantityHistory',historyMetadataStore])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,{keyPath:'id'});
  for(const name of assetEventStores){const table=r.transaction.objectStore(name);if(!table.indexNames.contains('assetId'))table.createIndex('assetId','assetId');}
  const table=r.transaction.objectStore('novelties');if(!table.indexNames.contains('syncState'))table.createIndex('syncState','syncState');
 };
 r.onsuccess=()=>{db=r.result;db.onversionchange=()=>db.close();ok(db)};r.onerror=()=>no(r.error);r.onblocked=()=>no(new Error('Cierra las otras pestañas de SK Web Admin para actualizar la base local.'));
})}
function idbResult(request){return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
function storedRows(name){return idbResult(db.transaction(name).objectStore(name).getAll())}
async function assetEventData(tx,id){
 const entries=await Promise.all(assetEventStores.map(async name=>[name,await idbResult(tx.objectStore(name).index('assetId').getAll(id))]));
 return Object.fromEntries(entries);
}
async function currentAssetProfile(tx,asset){
 const cached=await idbResult(tx.objectStore(assetProfileStore).get(asset.id));
 if(cached)return cached;
 // Las fichas anteriores a esta regla pueden tener su última fecha solo en un movimiento.
 const [history,personal]=await Promise.all([assetEventData(tx,asset.id),idbResult(tx.objectStore('personal').getAll())]);
 history.personal=personal;
 return window.SKAssetHistory.project(asset,history).asset;
}
async function assetForOperation(id,tx=db.transaction(assetProfileTables)){
 const stored=await idbResult(tx.objectStore('assets').get(id));
 const asset=stored&&await currentAssetProfile(tx,stored);
 window.SKAdminAuth?.requireAssetOperation?.(asset);
 return asset;
}
async function all(name){
 if(!db)await initialDatabase;
 if(name!=='assets'||!window.SKAssetHistory)return storedRows(name);
 const tx=db.transaction(assetProfileTables);
 const [rows,pending]=await Promise.all([idbResult(tx.objectStore('assets').getAll()),idbResult(tx.objectStore('novelties').index('syncState').getAll('pending'))]);
 const affected=new Set(pending.filter(row=>(row.datedNovelty&&!row.historyOnly)||row.noveltyAction?.status==='pending').map(row=>row.assetId));
 return Promise.all(rows.map(async asset=>affected.has(asset.id)?currentAssetProfile(tx,asset):asset));
}
function countStore(s){return new Promise((ok,no)=>{const r=db.transaction(s).objectStore(s).count();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}function put(s,o){
 if(o?.syncState==='pending'&&window.SKAdminAuth?.canWriteInventory?.(s,o)===false)
  throw new Error('Solo el administrador maestro puede modificar los criterios de inventario.');
 if(s==='personal'&&!String(o?.id??'').trim())o={...o,id:uuid(),createdAt:o?.createdAt||now(),updatedAt:now(),syncState:'pending'};if(o?.syncState==='pending')window.SKAdminAuth?.requireActive?.();return new Promise((ok,no)=>{
 const affectsProfile=isAssetRecordStore(s);
 const tables=s==='assets'?assetProfileTables:affectsProfile?[s,assetProfileStore]:[s];
 const tx=db.transaction(affectsProfile?[...tables,historyMetadataStore]:tables,'readwrite'),table=tx.objectStore(s);let failure=null;
 if(affectsProfile)checkClosedTestWrite(tx,s,o,error=>{failure=error;tx.abort()});
 // Los datos sincronizados o de semilla se leen íntegros. Solo se validan escrituras locales.
 function valid(previous){
  if(o?.syncState==='pending'&&window.SKAdminAuth?.canWriteInventory?.(s,o)===false){
   failure=new Error('La sesión cambió. Vuelve a ingresar.');tx.abort();return false;
  }
  if(o.syncState!=='pending')return true;
  try{window.SKRecordLimits?.check(o,previous);return true}
  catch(error){failure=error;tx.abort();return false}
 }
 if(affectsProfile&&(s==='assets'||o.assetId))tx.objectStore(assetProfileStore).delete(s==='assets'?o.id:o.assetId);
 if(s==='assets'){
  const read=table.getAll();read.onsuccess=()=>{
   const rows=read.result,old=rows.find(row=>row.id===o.id),rules=window.SKAssetRules;
   if(!valid(old))return;
   if(old?.deleted&&!o.deleted){failure=new Error('Este activo fue eliminado. Sincroniza y revisa el listado.');tx.abort();return;}
   if(o.syncState==='pending'&&String(o.nuevaMarca||'').trim().toUpperCase()!==String(old?.nuevaMarca||'').trim().toUpperCase()){
    failure=new Error('La marca nueva solo puede cambiarla la base central.');tx.abort();return;
   }
   if(old&&o.assetDetailsOnly)window.SKAssetHistory.preserveLastNovelty(o,old);
   const changed=rules&&(!old||old.deleted||rules.serialKey(old.serial)!==rules.serialKey(o.serial));
   const duplicate=changed&&rules.duplicateSerial(rows,o);
   if(duplicate){failure=new Error('El serial '+String(o.serial).trim()+' ya existe en: '+rules.label(duplicate)+'. Revisa el activo registrado.');tx.abort();return;}
   if(rules&&o.syncState==='pending'){
    if(!old&&o.classNumberPolicy==='auto-v1'&&rules.automaticNumberEligible(o.clase))o.numeroYT=o.numeroClase=rules.classNumber(rows,o);
    const conflict=rules.mineIdentifierConflict(rows,o,old);
    if(conflict){failure=new Error(conflict.field+' '+conflict.value+' ya existe en '+(o.mina||o.minaOrigen||'Sandra K')+' para la clase '+o.clase+'.');tx.abort();return;}
   }
   if(!old||!window.SKAssetHistory||o.syncState!=='pending'){table.put(o);return;}
   assetEventData(tx,o.id).then(data=>{
    const hasPending=data.novelties.some(row=>row.syncState==='pending'&&(row.datedNovelty&&!row.historyOnly||row.noveltyAction?.status==='pending'));
    const visible=hasPending||!window.SKHistoryClient?.state?.()?window.SKAssetHistory.project(old,data).asset:old;
    window.SKAdminAuth?.requireAssetOperation?.(visible);
    if(hasPending){
     const edit={...o};
     for(const key of Object.keys(visible))if(JSON.stringify(o[key])===JSON.stringify(visible[key])&&JSON.stringify(visible[key])!==JSON.stringify(old[key])){
      if(key in old)edit[key]=old[key];else delete edit[key];
     }
     table.put(edit);
    }else table.put(o);
   }).catch(error=>{failure=error;tx.abort()});
  };
 }else if(o.syncState==='pending'){
  const read=table.get(o.id);
  read.onsuccess=()=>{
   if(!valid(read.result))return;
   if(s==='personal'&&read.result?.deleted&&!o.deleted){failure=new Error('Este funcionario ya fue eliminado. Vuelve a consultar Personal.');tx.abort();return;}
   table.put(o);
  };
 }else table.put(o);
 tx.oncomplete=()=>{ok(o);if(o?.syncState==='pending')window.dispatchEvent(new Event('skweb-local-change'))};tx.onerror=()=>no(failure||tx.error);tx.onabort=()=>no(failure||tx.error||new Error('La escritura local fue cancelada'));
})}function clearStore(s){return new Promise((ok,no)=>{const related=s==='assets'||assetEventStores.includes(s),tx=db.transaction(related?[s,assetProfileStore]:s,'readwrite');if(related)tx.objectStore(assetProfileStore).clear();const r=tx.objectStore(s).clear();r.onsuccess=()=>ok();r.onerror=()=>no(r.error)})}function historyStateValid(value){return value?.version===1&&Number.isSafeInteger(value.epoch)&&value.epoch>=1&&Number.isFinite(Date.parse(value.compactedAt))&&Number.isFinite(Date.parse(value.cutoffAt))}
function historySnapshotOlder(previous,state,snapshotAt){
 if(!previous?.historyState)return false;
 if(!historyStateValid(state))return true;
 const old=previous.historyState;
 return state.epoch<old.epoch||state.epoch===old.epoch&&(state.compactedAt<old.compactedAt||state.compactedAt===old.compactedAt&&previous.snapshotAt&&(!snapshotAt||snapshotAt<previous.snapshotAt));
}
function saveHistoryMetadata(data){return new Promise((resolve,reject)=>{
 if(!historyStateValid(data?.historyState))return resolve();
 const tx=db.transaction(historyMetadataStore,'readwrite'),table=tx.objectStore(historyMetadataStore),read=table.get('global');
 read.onsuccess=()=>{if(historySnapshotOlder(read.result,data.historyState,data.updatedAt))return;
  table.put({id:'global',historyState:data.historyState,snapshotAt:data.updatedAt||'',historyDocumentIndex:Array.isArray(data.historyDocumentIndex)?data.historyDocumentIndex:read.result?.historyDocumentIndex||[]});
 };
 tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('No se actualizó el historial local.'));
})}
function putHistoricalChange(table,original,changed){
 window.SKAdminAuth?.requireActive?.();
 return new Promise((resolve,reject)=>{
  const related=isAssetRecordStore(table);
  const tx=db.transaction(related?[table,historyMetadataStore]:table,'readwrite'),store=tx.objectStore(table);let failure;
  if(related)checkClosedTestWrite(tx,table,changed,error=>{failure=error;tx.abort()});
  const read=store.get(original.id);
  read.onsuccess=()=>{
   const current=read.result;
   if(current?.syncState==='pending'||current&&(current.updatedAt||current.createdAt)!==(original.updatedAt||original.createdAt)){failure=new Error('El registro cambió en este dispositivo. Sincroniza y vuelve a abrirlo.');tx.abort();return;}
   try{window.SKRecordLimits?.check(changed,current||original);store.put(changed);}catch(error){failure=error;tx.abort();}
  };
  tx.oncomplete=()=>{resolve(changed);window.dispatchEvent(new Event('skweb-local-change'));};tx.onabort=()=>reject(failure||tx.error||new Error('No se guardaron los cambios.'));tx.onerror=()=>reject(failure||tx.error);
 });
}
function replaceStoreRows(s,rows,sentRows,options={}){return new Promise((ok,no)=>{
 const related=isAssetRecordStore(s),tables=[s,historyMetadataStore,...(related?[assetProfileStore]:[])];
 const tx=db.transaction(tables,'readwrite'),store=tx.objectStore(s),meta=tx.objectStore(historyMetadataStore);let accepted=true;
 const write=values=>{store.clear();for(const row of values)if(row?.id)store.put(row)};
 const checked=meta.get(s);
 checked.onsuccess=()=>{
  const state=options.historyState,snapshotAt=options.snapshotAt||'';
  const closureOnly=related&&rows==null&&Array.isArray(options.closedTestAssetIds);
  if(!closureOnly&&historySnapshotOlder(checked.result,state,snapshotAt)){accepted=false;return;}
  const closed=new Set(related?checked.result?.closedTestAssetIds:[]);
  if(related)for(const id of options.closedTestAssetIds||[])if(typeof id==='string'&&id)closed.add(id);
  if(historyStateValid(state)||closed.size){
   const metadata={...checked.result,id:s};
   if(!closureOnly&&historyStateValid(state))Object.assign(metadata,{historyState:state,snapshotAt});
   if(closed.size)metadata.closedTestAssetIds=[...closed];
   meta.put(metadata);
  }
  if(closureOnly){
   const profiles=tx.objectStore(assetProfileStore);
   for(const id of closed)profiles.delete(id);
   if(s==='assets'){for(const id of closed)store.delete(id)}
   else for(const id of closed){
    const keys=store.index('assetId').getAllKeys(id);
    keys.onsuccess=()=>{for(const key of keys.result)store.delete(key)};
   }
   return;
  }
  if(related)tx.objectStore(assetProfileStore).clear();
  if(s==='warehouseQuantityHistory'&&!historyStateValid(state)){
   for(const row of rows)if(row?.id)store.put(row);
   return;
  }
  const read=store.getAll();read.onsuccess=()=>{
   const merged=new Map(rows.filter(row=>row?.id&&!closed.has(recordAssetId(s,row))).map(row=>[row.id,row]));
   const sent=new Map((sentRows||[]).map(row=>[row.id,row]));
   const byDocument=s==='personal'?new Map(rows.filter(row=>row?.id&&!row.deleted&&String(row.documento||'').trim()).map(row=>[String(row.documento).trim(),row])):null;
   for(const current of read.result){
    if(closed.has(recordAssetId(s,current)))continue;
    const local=s==='personal'&&!String(current.id??'').trim()?{...current,id:uuid(),createdAt:current.createdAt||now(),updatedAt:now(),syncState:'pending'}:current;
    const remote=merged.get(local.id)||(byDocument?.get(String(local.documento||'').trim()));
    if(s==='warehouseQuantityHistory'&&local.syncState!=='pending'){
     // Conserva recibos confirmados después de iniciarse la descarga.
     if(snapshotAt&&(local.localConfirmedAt||local.syncedAt||'')>snapshotAt&&!remote)merged.set(local.id,local);
     continue;
    }
    if(local.syncState!=='pending')continue;
    const original=sent.get(local.id),unchanged=original&&JSON.stringify(original)===JSON.stringify(local);
    if(s==='actas'&&remote?.deleted)continue;
    if(!unchanged||!remote){
     if(s==='novelties'&&remote&&local.noveltyAction?.status==='pending'){
      merged.set(local.id,{...local,assetBefore:remote.assetBefore,assetAfter:remote.assetAfter,syncedAt:remote.syncedAt,noveltyAction:{...local.noveltyAction,localOnly:false}});
     }else merged.set(local.id,local);
    }
   }
   write([...merged.values()]);
  };
 };
 tx.oncomplete=()=>ok(accepted);tx.onerror=()=>no(tx.error||new Error('No se pudo actualizar la tabla local'));tx.onabort=()=>no(tx.error||new Error('La actualización local fue cancelada'));
})}const fd=f=>Object.fromEntries(new FormData(f).entries());function mark(){return{id:uuid(),createdAt:now(),updatedAt:now(),syncState:'pending'}}function letters(n){let s='';do{s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)-1}while(n>=0);return s.padStart(3,'A')}async function nextMark(){throw new Error('La marca la asigna la base central al sincronizar. Actualiza la app.')}function assetLabel(a){if(window.SKAssetRules?.isColumn(a))return window.SKAssetRules.columnLabel(a);return[a.clase,a.marcaAnterior&&`Ant. ${a.marcaAnterior}`,a.marcaInterna,a.serial,a.modelo&&`Mod. ${a.modelo}`,a.largo&&`${a.largo} ft`].filter(Boolean).join(' - ')}function option(s,v,t){if(!s)return;const o=document.createElement('option');o.value=v;o.textContent=t;s.append(o)}function showView(id){if(!window.SKAdminAuth?.canView?.(id))return;$('#nav button').forEach(x=>x.classList.toggle('active',x.dataset.view===id));$('.view').forEach(x=>x.classList.toggle('active',x.id===id));if(id==='novelties'&&navigator.onLine&&window.skSyncApi?.configured?.())window.skSyncApi.sync({silent:true,forceFull:true})}

// Recover only records still present in this device. Rename their key atomically,
// retaining the actual personal data and queueing the repaired record for upload.
function repairPersonalIds(){return new Promise((resolve,reject)=>{
 const tx=db.transaction('personal','readwrite'),table=tx.objectStore('personal'),request=table.getAll();let repaired=0;
 request.onsuccess=()=>{for(const row of request.result){
  if(String(row.id??'').trim())continue;
  const fixed={...row,id:uuid(),createdAt:row.createdAt||now(),updatedAt:now(),syncState:'pending'};
  table.delete(row.id);table.put(fixed);repaired++;
 }};
 tx.oncomplete=()=>resolve(repaired);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('No se pudo recuperar el identificador del colaborador'));
})}
const PARTS={28:[[1,'Trinquete'],[2,'Caja válvula'],[3,'Tapa válvula'],[4,'Tuerca de rifle'],[5,'Pistón'],[7,'Guía manguito'],[8,'Mofle'],[9,'Funda de revestimiento'],[10,'Válvula'],[11,'Pin de ajuste de válvula'],[12,'Aletas'],[13,'Barra de rifle'],[14,'Torres de primavera'],[15,'Naríz delantera'],[16,'Manguito rotatorio'],[17,'Casquilla'],[18,'Almohadilla de resorte'],[19,'Resorte de perno chapeta'],[20,'Perno de chapeta'],[21,'Chapeta'],[22,'Tuerca estriada'],[23,'Tuerca de seguridad de chapeta'],[24,'Perno largo'],[25,'Válvula de control'],[26,'Aguja de agua'],[27,'Porta aguja o Tubo de aire'],[28,'Juego de sellos grande'],[30,'Anillo de expansión'],[31,'Válvula de persión'],[32,'Palanca de control o de cambios'],[33,'Empuñadura izquierda'],[34,'Anillo válvula de control'],[35,'Juego de sello pequeño'],[36,'Tuerca hexagonal guresa'],[37,'Pin codo aire'],[38,'Codo de aire'],[39,'Gatillo metálico'],[40,'Pin de ajuste de válvula'],[41,'Resorte de pin de válvula de presión'],[42,'Codo de agua'],[43,'Anillo de acero'],[44,'Pasador de fijación palanca de cambios'],[45,'Tapón de agua'],[49,'Empuñadura derecha'],[50,'Mango de goma para empuñadura'],[51,'Anillo de sellado'],[53,'Sello de aguja tubo de agua'],[55,'Sello tubo de aire-Porta aguja'],[56,'Resorte del pin de cabezal'],[57,'Pin de ajuste de cabezal'],[59,'Almohadilla tapón de agua'],[61,'O-ring codo de agua'],[63,'O-ring de la válvula de control'],[64,'Aro de mofle'],[65,'Pasador o cuñero'],[66,'Almohadilla resorte pslanca de cambios'],[67,'Tuerca delgada hexágonal palanca de cambios'],['','Tapón lubricador'],['','Lubricador'],['','Funda de revestimiento']],29:[[1,'Resorte pin del cabezal'],[2,'Pin de ajuste del cabezal'],[7,'Codo de aire'],[8,'Tuerca tuvo de aire'],[9,'O-ring (tuerca tubo de aire)'],[10,'O-ring o almohadilla de la tuerca del tubo de aire'],[11,'Anillo de retención'],[12,'Codo de agua'],[13,'Tuerca tubo de agua'],[14,'O-ring de la tuerca del tubo de agua'],[15,'O-ring del codo de agua'],[16,'Anillo de retención del tubo de agua'],[17,'Válvula de control'],[18,'Palanca de cambios o de control'],[19,'Almohadilla de muelle estándar'],[20,'Tuerca delgada hexagonal'],[21,'Pasador de fijación palanca de cambios'],[22,'Pin de ajuste de válvula de presión'],[23,'Anillo de fijación de la válvula de presión'],[24,'Válvula reguladora de presión'],[25,'Sellos de válvula de presión'],[26,'Resorte de válvula de presión'],[27,'Torres de primavera'],[28,'Aletas'],[29,'Juego de sellos grande'],[30,'Juego de sellos pequeño del cabezal'],[31,'Empuñadura derecha'],[32,'Empuñadura izquierda'],[33,'Mango de goma'],[34,'Gatillo metálico'],[35,'Pasador cuñero de gatillo'],[39,'Tuerca estriada'],[40,'Almohadilla tapón de agua'],[41,'Tapón de agua'],[46,'Cabezal'],[47,'Casquillo tubo de agua o juego tubo de agua'],[48,'Sello de porta aguja - tubo de aire'],[49,'Trinquete'],[50,'Pin de caja válvula o cuñero'],[51,'Caja válvula'],[52,'Válvula'],[53,'Tapa válvula'],[54,'Barra de rifle'],[55,'Tuerca de rifle'],[56,'Mofle'],[57,'Abrazadera o aro de mofle'],[59,'Guía manguito'],[60,'Pistón'],[61,'Tuerca hexagonal gruesa de perno largo'],[62,'Perno largo'],[63,'Porta aguja o tubo de aire'],[64,'Aguja para agua'],[65,'Naríz delantera'],[66,'Manguito rotatorio o giratorio'],[67,'Tuerca de seguridad del perno chapeta'],[68,'Resorte de perno chapeta'],[69,'Perno de chapeta'],[70,'Casquilla del manguito giratorio o rotatorio'],[71,'Chapeta'],['','Tapón lubricador'],['','Lubricador'],['','Funda de revestimiento']]};
async function seedParts(){const current=await all('parts');if(current.length>=100)return;if(current.length)await clearStore('parts');for(const detalle of ['28','29'])for(const [numero,nombre] of PARTS[detalle])await put('parts',{id:`YT${detalle}-${numero||'SIN'}-${nombre}`,createdAt:now(),updatedAt:now(),syncState:'seed',clase:'YT',detalle,numero,nombre})}
async function refresh({savedNoveltyId=''}={}){const[pAll,aAll,n]=await Promise.all(['personal','assets','novelties'].map(all)),p=pAll.filter(x=>!x.deleted),a=aAll.filter(x=>!x.deleted);$('#pCount').textContent=p.length;$('#aCount').textContent=a.length;$('#nCount').textContent=n.length;const pq=($('#personalSearch')?.value||'').trim().toLowerCase(),pf=p.filter(x=>!pq||[x.nombre,x.documento,x.empresa,x.area,x.cargo].join(' ').toLowerCase().includes(pq));$('#personalShown').textContent=`${pf.length} de ${p.length} colaboradores`;$('#personalList').innerHTML=pf.slice().reverse().map(x=>`<div class="row collaboratorRow"><div><b>${x.nombre}</b><small>${x.documento} · ${x.empresa||''} · ${x.area||''} · ${x.cargo||''}</small></div><div class="rowActions"><button type="button" data-person-edit="${x.id}">Editar</button></div></div>`).join('')||'<p class="hint">No hay colaboradores que coincidan.</p>'; const profiles=await renderNoveltyList(n,aAll,savedNoveltyId);renderAssetList(profiles?profiles.filter(x=>!x.deleted):a);const s=$('#novAsset'),old=s.value;s.innerHTML='<option value="">Seleccionar</option>';a.slice().sort((x,y)=>assetLabel(x).localeCompare(assetLabel(y),'es',{numeric:true})).forEach(x=>option(s,x.id,assetLabel(x)));s.value=old}
async function renderNoveltyList(rows,assets,savedId=''){if(window.SKAssetHistoryUI)return window.SKAssetHistoryUI.renderList(rows,assets,savedId);const actaMap=new Map((await all('actas')).map(row=>[row.id,row]));const list=$('#noveltyList');if(!list)return;const from=$('#novFilterFrom')?.value||'',to=$('#novFilterTo')?.value||'',assetId=$('#novFilterAsset')?.value||'',assetMap=new Map(assets.map(x=>[x.id,x]));const select=$('#novFilterAsset');if(select){const current=select.value;select.innerHTML='<option value="">Todos los activos</option>';assets.slice().sort((x,y)=>assetLabel(x).localeCompare(assetLabel(y),'es',{numeric:true})).forEach(x=>option(select,x.id,assetLabel(x)));select.value=current}const filtered=rows.filter(x=>{const iso=x.fechaNovedad||(x.occurredAt?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date(x.occurredAt)):(x.createdAt||x.updatedAt||'').slice(0,10));return(!from||iso>=from)&&(!to||iso<=to)&&(!assetId||x.assetId===assetId)}).sort((x,y)=>String(y.occurredAt||y.createdAt||y.updatedAt||'').localeCompare(String(x.occurredAt||x.createdAt||x.updatedAt||'')));list.innerHTML=filtered.slice(0,100).map(x=>{const a=assetMap.get(x.assetId),label=a?assetLabel(a):'Activo no disponible';return `<div class="row"><div><b>${x.descripcion||'Novedad'}</b><small>${label} · ${x.fechaLocal||''} ${x.horaLocal||''}</small><small>${x.ubicacion||'Sin ubicación'} · ${x.estado||'Sin estado'}</small>${window.SKNoveltyForm?.actaHTML?.(x,actaMap.get(x.actaId))||''}${x.estadoVisor?`<small>Color del visor: ${String(x.estadoVisorAnterior||'Sin registrar').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')} → ${String(x.estadoVisor).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')}</small>`:''}</div></div>`}).join('')||'<p class="hint">No hay novedades que coincidan con los filtros.</p>'}
function renderAssetList(rows){window.SKAssetOwnership?.render(rows)}async function editAsset(id){
 const f=$('#assetForm'),button=$('#assetSaveBtn'),token=String(Number(f.dataset.assetLoadToken||0)+1);f.dataset.assetLoadToken=token;f.elements.id.value=id;f.dataset.assetLoading='1';const summary=$('#assetLatestSummary');if(summary)summary.hidden=true;delete f.dataset.historyEditRevision;delete f.dataset.autoMarkPolicy;
 for(const name of ['nuevaMarca','marcaInterna','marcaAnterior','serial','modelo','fabricante'])if(f.elements[name])f.elements[name].value='';
 if(button)button.disabled=true;let loaded=false;
 try{
  const a=(await all('assets')).find(x=>x.id===id&&!x.deleted);if(!a||f.elements.id.value!==id||f.dataset.assetLoadToken!==token)return;
  for(const[k,v]of Object.entries(a))if(f.elements[k])f.elements[k].value=v??'';
  if(button)button.textContent='Guardar cambios';const visible=await window.SKAssetAdminUI?.hydrateEdit();
  if(f.elements.id.value===id&&f.dataset.assetLoadToken===token){loaded=true;window.SKAssetOwnership?.showEditor?.(visible||a);}
 }finally{if(f.elements.id.value===id&&f.dataset.assetLoadToken===token){if(loaded)delete f.dataset.assetLoading;if(loaded&&window.SKAssetAdminUI?.setAssetMode)window.SKAssetAdminUI.setAssetMode(true);else if(button)button.disabled=!loaded||!!(window.SKAdminAuth&&!window.SKAdminAuth.canManageAssets?.());}}
}function newAsset(prefillYT=false){const summary=$('#assetLatestSummary');if(summary)summary.hidden=true;const f=$('#assetForm');f.reset();delete f.dataset.assetLoading;f.dataset.assetLoadToken=String(Number(f.dataset.assetLoadToken||0)+1);f.elements.id.value='';f.elements.ubicacion.value='Bodega de Superficie';if(prefillYT){f.elements.clase.value='YT';window.SKAssetOwnership?.showEditor?.(null)}$('#assetSaveBtn').textContent='Registrar activo'}async function updateNoveltyOptions(){return window.SKNoveltyForm?.update()}
async function editPerson(id){const p=(await all('personal')).find(x=>x.id===id&&!x.deleted);if(!p)return;const f=$('#personalForm');for(const[k,v]of Object.entries(p))if(f.elements[k])f.elements[k].value=v??'';updatePersonDeleteButton();$('#personSaveBtn').textContent='Guardar cambios';window.SKCargoSearch?.refresh();f.scrollIntoView({behavior:'smooth',block:'start'})}
function updatePersonDeleteButton(){
 const button=$('#personDeleteBtn');
 if(button)button.hidden=!$('#personalForm').elements.id.value||!window.SKAdminAuth?.isAdmin?.();
}
async function deletePerson(){
 const form=$('#personalForm'),button=$('#personDeleteBtn'),id=form.elements.id.value;
 if(!id||button.disabled||!window.SKAdminAuth?.isAdmin?.())return;
 button.disabled=true;
 try{
  const person=(await all('personal')).find(row=>row.id===id&&!row.deleted);
  if(!person||form.elements.id.value!==id||!window.SKAdminAuth.isAdmin())return;
  const label=[person.nombre,person.documento].filter(Boolean).join(' · ');
  if(!confirm(`¿Eliminar a ${label} de Personal? Se conservarán sus movimientos históricos.`))return;
  await put('personal',{...person,deleted:true,updatedAt:now(),syncState:'pending'});
  if(form.elements.id.value===id){form.reset();form.elements.id.value='';$('#personSaveBtn').textContent='Guardar colaborador'}
  await refresh();
  window.dispatchEvent(new Event('skweb-person-deleted'));
  window.skSyncApi?.schedule?.(300);
  alert('Funcionario eliminado en este dispositivo. La eliminación está pendiente de sincronizar.');
 }catch(error){alert(error.message||'No se pudo eliminar al funcionario.')}
 finally{button.disabled=false;updatePersonDeleteButton()}
}
function bind(){
 $('#personDeleteBtn').addEventListener('click',deletePerson);
 $('#personalForm').addEventListener('reset',()=>queueMicrotask(updatePersonDeleteButton));
 window.addEventListener('skadmin-permissions',updatePersonDeleteButton);
 $('#nav').addEventListener('click',e=>{if(e.target.dataset.view)showView(e.target.dataset.view)});$('#personalSearch').addEventListener('input',refresh);$('#personalList').addEventListener('click',e=>{const edit=e.target.closest('[data-person-edit]');if(edit)editPerson(edit.dataset.personEdit)});$('#newPersonBtn').addEventListener('click',()=>{const f=$('#personalForm');f.reset();f.elements.id.value='';$('#personSaveBtn').textContent='Guardar colaborador';f.scrollIntoView({behavior:'smooth',block:'start'})});$('#personArea').addEventListener('focus',e=>e.target.showPicker?.());$('#personalForm').addEventListener('submit',async e=>{e.preventDefault();const x=fd(e.target),areas=['Seguridad física','Desmin - Obras civiles','Producción','Administrativa'],p=await all('personal');if(!areas.includes(x.area))return alert('Selecciona un área de la lista');if(p.some(y=>!y.deleted&&y.id!==x.id&&String(y.documento||'').trim()===x.documento.trim()))return alert('Funcionario ya existe');if(x.id){const old=p.find(y=>y.id===x.id);await put('personal',{...old,...x,updatedAt:now(),syncState:'pending'})}else await put('personal',{...x,...mark()});e.target.reset();e.target.elements.id.value='';$('#personSaveBtn').textContent='Guardar colaborador';await refresh()});$('#assetForm').addEventListener('submit',e=>{e.preventDefault();alert('No se cargó el formulario de activos. Pulsa ACTUALIZAR APP y vuelve a abrirlo. No se guardaron cambios.');});$('#novAsset').addEventListener('change',updateNoveltyOptions);['novFilterFrom','novFilterTo','novFilterAsset'].forEach(id=>$('#'+id)?.addEventListener('change',refresh));$('#novFilterClear')?.addEventListener('click',()=>{for(const id of ['novFilterFrom','novFilterTo','novFilterAsset']){const el=$('#'+id);if(el)el.value=''}refresh()});$('#noveltyForm').addEventListener('submit',e=>window.SKNoveltyForm.save(e));}
function waitGIS(){return new Promise((ok,no)=>{let n=0;const t=setInterval(()=>{if(window.google?.accounts?.oauth2){clearInterval(t);ok()}else if(++n>100){clearInterval(t);no(new Error('No cargó Google Identity Services'))}},100)})}async function getToken(){if(accessToken)return accessToken;await waitGIS();return new Promise((ok,no)=>{tokenClient=google.accounts.oauth2.initTokenClient({client_id:GOOGLE_CLIENT_ID,scope:DRIVE_SCOPE,callback:r=>{if(r.error)return no(new Error(r.error));accessToken=r.access_token;ok(accessToken)}});tokenClient.requestAccessToken({prompt:'consent'})})}async function driveFetch(url,opt={}){const token=await getToken();const r=await fetch(url,{...opt,headers:{Authorization:`Bearer ${token}`,...(opt.headers||{})}});if(r.status===401){accessToken='';throw new Error('La sesión de Google expiró. Pulsa Sincronizar otra vez.')}if(!r.ok)throw new Error(`Google Drive respondió ${r.status}: ${await r.text()}`);return r}async function cloudFileId(){const q=encodeURIComponent(`name='${CLOUD_FILE}' and trashed=false`);const r=await driveFetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&pageSize=10`);const j=await r.json();return j.files?.[0]?.id||''}async function localSnapshot(){const data={schema:1,updatedAt:now()};for(const s of stores)data[s]=await all(s);return data}async function applyCloud(data){if(!data||typeof data!=='object')return;for(const s of stores){if(!Array.isArray(data[s]))continue;const local=await all(s),map=new Map(local.map(x=>[x.id,x]));for(const remote of data[s]){const old=map.get(remote.id),ot=Date.parse(old?.updatedAt||old?.createdAt||0),rt=Date.parse(remote?.updatedAt||remote?.createdAt||0);if(!old||rt>=ot)map.set(remote.id,remote)}await clearStore(s);for(const x of map.values())await put(s,x)}}async function uploadCloud(){throw new Error('La escritura central requiere el servicio de sincronización. Actualiza la app; tus registros locales se conservan.')}async function syncDrive(){if(window.skSyncApi?.configured?.())return window.skSyncApi.sync();const message='No se cargó el servicio central de sincronización. Pulsa ACTUALIZAR APP y vuelve a intentarlo. Los registros locales se conservan.';const status=$('#syncStatus');if(status)status.textContent=message;alert(message);return false;}
// Al cargar menos scripts, los formularios pueden consultar antes de que IndexedDB termine de abrirse.
const initialDatabase=openDB();
(async()=>{try{await initialDatabase;await repairPersonalIds();window.dispatchEvent(new Event('skweb-db-ready'));bind();await seedParts();await refresh();await updateNoveltyOptions();if($('#assetEditor').hidden&&!$('#assetForm').elements.id.value)newAsset();$('#syncStatus').textContent='Almacenamiento local listo · Pulsa Sincronizar para conectar la base central.'}catch(e){console.error('SK Web init:',e);const s=$('#syncStatus');if(s)s.textContent='Error local: '+(e?.message||e);alert('No se pudo iniciar el almacenamiento local: '+(e?.message||e))}finally{
 if(document.documentElement.classList.contains('adminUpdateStarting')){
  const finish=()=>{
   document.querySelector('main').inert=false;
   document.documentElement.classList.remove('adminUpdateStarting');
  };
  // Los módulos que se enlazan en window.load deben terminar antes de habilitar la pantalla.
  if(document.readyState==='complete')setTimeout(finish,0);
  else window.addEventListener('load',()=>setTimeout(finish,0),{once:true});
 }
}})();

