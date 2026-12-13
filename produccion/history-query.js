// Consultas de historial
(()=>{
 'use strict';
 const fields=['from','to','assetId','itemId','id','search'];
 function queryKey(query){
  const value={series:[...new Set(query.series||[])].sort()};
  for(const field of fields)if(query[field])value[field]=String(query[field]);
  return JSON.stringify(value);
 }
 function queryRow(row,confirmation){
  const copy={...row,...confirmation};
  if((row.kind==='transfer_in'||row.sourceDeliveryId)&&row.sourceCreatedAt&&Number.isFinite(Date.parse(row.sourceCreatedAt)))
   copy.fechaISO=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date(row.sourceCreatedAt));
  return copy;
 }
 function merge(snapshot,entries){
  const result={...snapshot},tables=new Map();
  for(const entry of entries||[]){
   if(!entry?.series||!entry.row?.id)continue;
   if(!tables.has(entry.series))tables.set(entry.series,new Map());
   tables.get(entry.series).set(entry.row.id,queryRow(entry.row,{_historyConfirmed:entry.confirmed===true}));
  }
  for(const [name,rows] of tables){
   for(const row of snapshot[name]||[])if(row?.id){
    const archived=rows.get(row.id);
    rows.delete(row.id);
    rows.set(row.id,queryRow(row,archived&&row.syncState!=='pending'&&!row.pending?{_historyConfirmed:archived._historyConfirmed}:{}));
   }
   result[name]=[...rows.values()];
  }
  return result;
 }
 function rowStatus(row){
  if(row.syncRejected||row.syncError||['rejected','error'].includes(row.status)||['rejected','error'].includes(row.syncState))return 'review';
  if(row.pending||row.syncState==='pending'||row.status==='pending'||row.bridgePending||row.noveltyAction?.status==='pending')return 'pending';
  if(row._historyConfirmed===false||row.syncState&&row.syncState!=='synced'||row.status&&!['synced','closed'].includes(row.status))return 'unconfirmed';
  return 'confirmed';
 }
 function create({request,session,version=()=>'',warehouse,sessionScope,relatedIds}){
  let identity='',generation=0;
  const cache=new Map();
  function scope(){
   const current=session(),token=typeof current==='string'?current:current?.token;
   const next=String(token||'')+'|'+String(version());
   if(next!==identity){identity=next;generation++;cache.clear();}
   if(!token)throw new Error('Inicia sesión para consultar el historial.');
   return {token,generation};
  }
  function clear(){identity='';generation++;cache.clear();}
  function peek(query){scope();return cache.get(queryKey(query));}
  function load(query,{force=false}={}){
   let current;try{current=scope()}catch(error){return Promise.reject(error)}
   const key=queryKey(query),previous=cache.get(key);
   if(!force&&previous)return previous.promise;
   const entry={status:'loading',rows:[],error:'',listeners:new Set()};
   cache.set(key,entry);
   entry.promise=(async()=>{
    if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new Error('Conéctate para consultar este historial. Las consultas ya cargadas siguen disponibles en esta sesión.');
    const params=JSON.parse(key),rows=[],ids=new Set();let archivedAt,revision;
    async function read(params){
     let offset=0,total;const found=[];
     do{
      const result=await request({action:'historyQueryV1',token:current.token,sessionScope,warehouse,...params,offset,limit:200});
     scope();
     if(current.generation!==generation)throw new Error('Los datos o la sesión cambiaron. Vuelve a consultar el historial.');
     if(result?.ok!==true||result.protocol!=='history-v1'||!Array.isArray(result.rows)||result.offset!==offset||!Number.isSafeInteger(result.total)||result.total<offset+result.rows.length||typeof result.hasMore!=='boolean'||result.rows.length>200||typeof result.revision!=='string'||!result.revision)
      throw new Error('El historial llegó incompleto. Vuelve a consultar.');
     if(total!==undefined&&result.total!==total||revision!==undefined&&(result.archivedAt!==archivedAt||result.revision!==revision))throw new Error('El historial cambió durante la consulta. Vuelve a consultar.');
     total=result.total;archivedAt=result.archivedAt;revision=result.revision;
     for(const item of result.rows){
      if(!params.series.includes(item?.series)||!item.row?.id||params.id&&item.row.id!==params.id)throw new Error('El historial contiene un registro no válido.');
      const id=item.series+'|'+item.row.id;
      if(ids.has(id))throw new Error('El historial contiene páginas repetidas. Vuelve a consultar.');
      ids.add(id);found.push(item);
     }
     offset+=result.rows.length;
     if(result.hasMore?(offset>=total||!result.rows.length):offset!==total)throw new Error('Faltan páginas del historial. Vuelve a consultar.');
     if(!result.hasMore)break;
     }while(true);
     return found;
    }
    rows.push(...await read(params));
    if(relatedIds)for(let index=0;index<rows.length;index++){
     const item=rows[index];
     for(const id of relatedIds(item)||[]){
      if(!id||ids.has(item.series+'|'+id))continue;
      const related=await read({series:[item.series],id});
      if(!related.length)throw new Error('No se encontró un movimiento relacionado. Vuelve a consultar.');
      rows.push(...related);
     }
    }
    Object.assign(entry,{status:'ready',rows,total:rows.length,archivedAt,revision});
    while(cache.size>12){const oldest=[...cache].find(([id,value])=>id!==key&&value.status!=='loading');if(!oldest)break;cache.delete(oldest[0]);}
    return rows;
   })().catch(error=>{entry.status='error';entry.error=String(error.message||error);throw error;}).finally(()=>{
    if(current.generation===generation)for(const listener of entry.listeners)listener();
    entry.listeners.clear();
   });
   return entry.promise;
  }
  function view(query,onChange){
   let entry;
   try{entry=peek(query);if(!entry){load(query).catch(()=>{});entry=peek(query);}}
   catch(error){return {status:'error',rows:[],error:error.message};}
   if(entry.status==='loading'&&onChange)entry.listeners.add(onChange);
   return entry;
  }
  return {load,peek,view,clear,merge};
 }
 window.SKHistoryQuery={create,merge,queryKey,rowStatus,confirmed:row=>rowStatus(row)==='confirmed'};
})();
