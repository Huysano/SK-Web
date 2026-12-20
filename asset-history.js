// Read-only projection: source movements remain the audit record; consultation never writes copies.
function createAssetHistory(){
 'use strict';
 const text=value=>String(value??'').trim();
 const norm=value=>text(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const isPlazaLocation=value=>/^(?:plaza blending|bodega de superficie)$/.test(norm(value).replace(/\s+/g,' '));
 const millis=value=>Date.parse(value)||0;
 let colombiaClock;
 const reversed=row=>!!(row.reversed||row.reversado||row.reversedAt);
 const isRetiredState=value=>/^dad[oa](?:\/[oa])? de baja$/.test(norm(value));
 const isRetirementNotice=value=>/^dad[oa](?:\/[oa])? de baja(?: mediante acta)?$/.test(norm(value));
 const retired=asset=>isRetiredState(asset?.estado)||isRetiredState(asset?.ubicacion)||/retirad[oa]|desechad[oa]/i.test(`${asset?.estado||''} ${asset?.ubicacion||''}`);
 const isLossNotice=value=>/^(?:extravio|extraviad[oa](?:\/[oa])?)$/.test(norm(value));
 const isLost=asset=>!!asset&&!retired(asset)&&[asset.descripcionNovedad,asset.estado,asset.ubicacion].some(isLossNotice);
 const lossFields=()=>({estado:'Extraviado',ubicacion:'Extraviado',disponibleEntrega:'No'});
 const recoveryTitle='Ingreso a bodega · Recuperado tras extravío';
 const custodyFields=['minaActual','areaActual'];
 const warehouseAreas=new Map([['production','Producción'],['desmin','DESMIN'],['obras','Sostenimiento'],['selectivos','Selectivos']]);
 const currentArea=value=>norm(value)==='obras civiles'?'Sostenimiento':text(value);
 function incomeState(row){
  if(row.paraReparacion===true)return 'En reparación';
  return row.receivedState||(norm(row.incomeType)==='reparacion'?'En reparación':'');
 }
 // El área del responsable y la asignación inicial son independientes de la custodia.
 function warehouseArea(location){
  const key=norm(location);
  if(isPlazaLocation(location))return 'Plaza Blending';
  const label=key.replace(/^bodega (?:de )?/,'').replace(/\s*-\s*n\.?\s*4$/,'');
  return [...warehouseAreas.values()].find(area=>norm(area)===norm(currentArea(label)))||'';
 }
 function custodyPatch(kind,row,before=row.assetBefore||{}){
  if(kind==='novelty'){
   const current=warehouseArea(row.ubicacion),previous=warehouseArea(before.ubicacion);
   const changes=current?{minaActual:'Sandra K',areaActual:current}:{};
   for(const key of custodyFields)if(text(row[key]))changes[key]=key==='areaActual'?currentArea(row[key]):text(row[key]);
   // Una revista puede ubicar un activo fuera de la bodega sin registrar una nueva entrada.
   const leavesMine=changes.minaActual&&norm(changes.minaActual)!=='sandra k';
   if(previous&&!current&&(leavesMine||changes.areaActual&&changes.areaActual!==previous)){
    if(!text(row.ubicacion))changes.ubicacion='';
    if(!changes.minaActual&&!before.minaActual)changes.minaActual='Sandra K';
    if(leavesMine&&!changes.areaActual)changes.areaActual='';
   }
   return changes;
  }
  if(kind==='income'||kind==='return')return {minaActual:'Sandra K',areaActual:'Plaza Blending'};
  if(kind==='mineExit')return {minaActual:text(row.destinationMine)||text(row.minaActual),areaActual:''};
  const destination=norm(row.destination).replace(/^(?:inventario de |bodega (?:de )?)/,'');
  const area=warehouseAreas.get(row.destinationWarehouseId)||[...warehouseAreas.values()].find(label=>norm(label)===norm(currentArea(destination)));
  if(kind==='transfer')return {minaActual:'Sandra K',areaActual:area||currentArea(row.areaActual)};
  return {minaActual:text(row.minaActual)||'Sandra K',areaActual:currentArea(row.areaActual)||warehouseAreas.get(row.destinationWarehouseId)||''};
 }
 // Las entregas de otras bodegas no siempre están en la porción del historial descargada.
 function warehouseTime(asset){
  const marker=asset.warehouseLastMovement;
  return marker&&marker.location===asset.ubicacion?millis(marker.at):0;
 }
 function validMovement(row){
  return !row.reversalOf&&norm(row.movementType)!=='reversion'&&!row.syncRejected&&!row.syncError&&
   !row.bridgePending&&row.status!=='rejected'&&row._historyConfirmed!==false;
 }
 // Recuperación mediante ingreso.
 function recover(asset,row){
  if(!isLost(asset))throw new Error('El extravío ya no está vigente. Sincroniza y revisa la ficha del activo.');
  const at=millis(row.createdAt);
  if(!at||asset.fechaNovedad&&at<=millis(eventTime(asset)))throw new Error('La fecha y hora del ingreso deben ser posteriores al extravío.');
  const state=incomeState(row);
  if(!['Operativo/a','Averiado/a','En reparación'].includes(state))throw new Error('Selecciona el estado al ingresar el activo recuperado.');
  const {date,time}=localTime(row.createdAt);
  const result={...asset,fechaNovedad:date,horaNovedad:time,descripcionNovedad:recoveryTitle,
   estado:state,ubicacion:'Bodega de Superficie',minaActual:'Sandra K',areaActual:currentArea(row.areaActual)||'Plaza Blending',asignadaId:'',areaAsignada:'',
   nombreResponsable:row.broughtByName||'',documentoResponsable:row.broughtByDocument||'',
   nombreBodeguero:row.shiftKeeperName||'',documentoBodeguero:row.shiftKeeperDocument||''};
  delete result.currentNoveltyId;
  result.disponibleEntrega=operationStatus(result);
  return result;
 }
 const inventoryLocation=area=>text(area)?'Inventario de '+text(area):'Inventario de área por confirmar';
 function assignmentArea(row,receiver){return text(row.destinationArea)||(/^Inventario de (.+)$/i.exec(text(row.destination))?.[1]||'')||receiver?.area||'';}
 function assignmentLocation(row,receiver){
  if(row.destinationArea)return inventoryLocation(row.destinationArea);
  const destination=text(row.destination);
  return !destination||norm(destination)==='operacion'||isPlazaLocation(destination)?inventoryLocation(assignmentArea(row,receiver)):destination;
 }
 function localTime(value){
  if(!millis(value))return {date:'',time:''};
  if(!colombiaClock)colombiaClock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const parts=Object.fromEntries(colombiaClock.formatToParts(new Date(value)).map(p=>[p.type,p.value]));
  return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
 }
 function eventTime(row){
  if(millis(row.occurredAt))return row.occurredAt;
  if(/^\d{4}-\d{2}-\d{2}$/.test(text(row.fechaNovedad))){const value=row.fechaNovedad+'T'+(row.horaNovedad||'00:00')+'-05:00';if(millis(value))return value;}
  return row.createdAt||''; // updatedAt is a synchronization/edit time, not the event time.
 }
 function person(lookup,id,document,name,area='',cargo=''){
  document=text(document);name=text(name);
  // Compatibilidad de responsables anteriores.
  const match=name.match(/^([\d. -]+?)\s+-\s+(.+)$/);
  if(match){document=document||match[1].trim();name=match[2].trim();}
  const found=lookup(id,document);
  return {id:text(id||found?.id),document:document||text(found?.documento),name:name||text(found?.nombre),area:text(area||found?.area),cargo:text(cargo||found?.cargo)};
 }
 function warehouse(row,lookupPerson,manual){
  if(!manual&&(row.shiftKeeperId||row.shiftKeeperDocument||row.shiftKeeperName))
   return person(lookupPerson,row.shiftKeeperId,row.shiftKeeperDocument,row.shiftKeeperName);
  return person(lookupPerson,row.bodegueroId,row.documentoBodeguero,row.bodegueroNombre||row.nombreBodeguero);
 }
 function registeredBy(row,lookupPerson){
  const doc=text(row.actorDocument||row.operatorDocument),mismatch=row.actorDocument&&row.operatorDocument&&text(row.actorDocument)!==text(row.operatorDocument);
  return person(lookupPerson,mismatch?'':row.operatorId,doc,mismatch?'':row.operatorName);
 }
 function timeline(data={},assetId){
  const rows=data.personal||[],entries=new Map();let order=0;
  const lookupPerson=data.lookupPerson||((id,doc)=>doc?rows.find(p=>text(p.documento)===doc):id&&rows.find(p=>text(p.id)===text(id)));
  for(const source of ['novelties','blendingIncomes','blendingDeliveries'])for(const row of data[source]||[]){
   if(!row||row.deleted||!row.assetId||(assetId&&text(row.assetId)!==text(assetId)))continue;
   const manual=source==='novelties',income=source==='blendingIncomes',back=norm(row.movementType)==='devolucion';
   const kind=manual?'novelty':income?'income':back?'return':row.exitKind==='mine'?'mineExit':row.exitKind==='warehouse'?'transfer':norm(row.deliveryType)==='prestamo'?'loan':'assignment';
   const at=back?(row.returnedAt||row.createdAt||''):manual?eventTime(row):row.createdAt||'';
   const responsible=manual?person(lookupPerson,row.responsableId,row.documentoResponsable,row.responsableNombre||row.nombreResponsable):income?person(lookupPerson,row.broughtById,row.broughtByDocument,row.broughtByName):back?person(lookupPerson,row.returnedById,row.returnedByDocument,row.returnedByName):person(lookupPerson,row.recipientId,row.recipientDocument,row.recipientName,row.recipientArea,row.recipientCargo);
   const title=manual?(row.descripcion||'Novedad'):income?(row.recoveredLoss?recoveryTitle:'Ingreso a bodega'):back?'Devolución de préstamo':kind==='mineExit'?row.deliveryType+' · '+row.destinationMine:kind==='transfer'?'Traslado a bodega':kind==='loan'?'Préstamo':'Asignación';
   const key=source+':'+(row.id||[row.assetId,at,row.recipientId,row.broughtById,row.descripcion].join('|'));
   const entry={key,order:++order,assetId:row.assetId,source,kind,title,at,epoch:millis(at),...localTime(at),responsible,warehouse:warehouse(row,lookupPerson,manual),registeredBy:manual?null:registeredBy(row,lookupPerson),location:manual?row.ubicacion||'':income||back?'Bodega de Superficie':row.destination||'Operación',state:manual?row.estado||'':'',reversed:reversed(row),pending:row.syncState==='pending',raw:row};
   if(manual&&isLossNotice(title)){entry.location='';entry.state=lossFields().estado;}
   if(income)entry.state=incomeState(row);
   const previous=entries.get(key);
   if(!previous||millis(row.updatedAt)>=millis(previous.raw.updatedAt))entries.set(key,entry);
  }
  return [...entries.values()].sort((a,b)=>b.epoch-a.epoch||b.order-a.order);
 }
 // La nota de la ficha es independiente de las observaciones de cada movimiento.
 // Esta huella se crea una sola vez en el dispositivo que da de alta el activo.
 function registroInicial(at,user,source){
  const by=source==='plaza'?text(user?.nombre)||text(user?.documento):text(user?.name)||text(user?.username);
  return {at,by,source};
 }
 const selloInicial=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)&&millis(value)?value:'';
 function registroDeActivo(asset,events=[]){
  if(!asset?.id||asset.deleted)return null;
  const original=asset.initialRegistration||{};
  const guardado=selloInicial(original.at)||selloInicial(asset.recordedAt);
  const creado=selloInicial(asset.createdAt);
  const marcaPlaza=original.source==='plaza'||/^plaza-(income|delivery)$/.test(asset.registeredFrom);
  const marcaAdmin=original.source==='admin'||(!marcaPlaza&&!!asset.registrationFingerprint);
  // Una recepción posterior del mismo equipo no es el alta.
  const ingreso=marcaAdmin?undefined:events.find(e=>e?.assetId===asset.id&&e.kind==='income'&&e.raw&&!e.raw.reversalOf&&
   norm(e.raw.movementType)!=='reversion'&&(
    guardado&&selloInicial(e.raw.recordedAt)?millis(e.raw.recordedAt)===millis(guardado):
    creado&&millis(e.raw.createdAt)===millis(creado)
   ));
  const plaza=marcaPlaza||!!ingreso;
  const doc=text(asset.registeredBy),operador=ingreso?.raw;
  // Las fichas antiguas de Admin pueden tener solo createdAt o ninguna fecha de alta.
  const at=guardado||selloInicial(operador?.recordedAt)||(!plaza?creado:'');
  const autorIngreso=operador&&(!doc||doc===text(operador.operatorDocument))?text(operador.operatorName):'';
  const by=text(original.by)||autorIngreso||text(asset.registeredByName)||doc||text(operador?.operatorDocument);
  if(!at&&!by&&!marcaPlaza&&!marcaAdmin)return null;
  const title=plaza?'Ingresa':'Registro',origin=plaza?'Plaza Blending':marcaAdmin?'SK Web':'';
  const key='registro:'+asset.id;
  const when=localTime(at);
  const existente=ingreso||events.find(e=>e?.assetId===asset.id&&e.kind==='novelty'&&e.raw&&!e.reversed&&
   norm(e.title)===norm(title)&&when.date&&e.date===when.date&&e.time===when.time);
  return {key,assetId:asset.id,kind:'registration',source:'assets',title,origin,at,epoch:millis(at),...when,
   by:by||text(existente?.raw?.registeredByName)||text(existente?.raw?.registeredBy),
   linkedKey:existente?.key,order:0,location:existente?.location||'',state:existente?.state||'',
   responsible:existente?.responsible,warehouse:existente?.warehouse,raw:existente?.raw||{id:key},
   reversed:!!existente?.reversed,pending:!!existente?.pending||(!asset.syncedAt&&asset.syncState==='pending'&&asset.updatedAt===asset.createdAt)};
 }
 // Solo en las vistas. El cálculo de estado, la custodia y los movimientos usan la línea de tiempo original.
 function conRegistro(assets,events){
  const porActivo=new Map(),reemplazos=new Set(),altas=new Map();
  for(const e of events){
   if(e.kind==='registration')continue;
   if(!porActivo.has(e.assetId))porActivo.set(e.assetId,[]);
   porActivo.get(e.assetId).push(e);
  }
  for(const asset of assets){
   const alta=registroDeActivo(asset,porActivo.get(asset?.id));
   if(!alta)continue;
   if(alta.linkedKey)reemplazos.add(alta.linkedKey);
   altas.set(alta.assetId,alta);
  }
  return events.filter(e=>e.kind!=='registration'&&!reemplazos.has(e.key)).concat([...altas.values()])
   .sort((a,b)=>b.epoch-a.epoch||b.order-a.order);
 }
 function currentReport(asset,events=[]){
  const date=text(asset.fechaNovedad),time=text(asset.horaNovedad).slice(0,5);
  const valid=e=>!e.reversed&&!e.raw.deleted&&!e.raw.historyOnly&&validMovement(e.raw)&&
   !['rejected','conflict'].includes(e.raw.status)&&!['rejected','conflict'].includes(e.raw.syncState);
  const linked=asset.currentNoveltyId&&events.find(e=>e.raw.id===asset.currentNoveltyId&&valid(e));
  const recent=events.find(valid);
  const event=linked&&(!recent||linked.date+' '+linked.time>=recent.date+' '+recent.time)?linked:recent;
  if(!event||event.epoch<warehouseTime(asset))return;
  const sameMinute=date===event.date&&time===event.time;
  if(date&&date+' '+time>event.date+' '+event.time)return;
  if(sameMinute&&asset.currentNoveltyId&&asset.currentNoveltyId!==event.raw.id)return;
  if(sameMinute&&!asset.currentNoveltyId&&asset.descripcionNovedad&&norm(asset.descripcionNovedad)!==norm(event.title))return;
  return event.raw;
 }
 function currentObservation(asset,events){
  const report=currentReport(asset,events);
  return text(report?.observaciones)||text(report?.notes);
 }
 function reportFields(asset,events){
  const report=currentReport(asset,events);
  const result={observacionesNovedad:events?.length?text(report?.observaciones)||text(report?.notes):text(asset.observacionesNovedad)};
  // Solo la revista vigente puede precisar una ubicación abreviada.
  const place=norm(asset.ubicacion);
  if((!place||place==='socavon')&&/^(?:socavon\b|nivel\s+\d+\s+corte\b)/.test(norm(report?.ubicacion))){
   result.ubicacion=report.ubicacion;
   if(report.nivel!=null)result.nivel=report.nivel;
   if(text(report.corteLugar))result.corteLugar=report.corteLugar;
  }
  return result;
 }
 function reportIndex(events){
  const grouped=new Map();
  for(const event of events){
   if(event.reversed||event.raw.historyOnly||!validMovement(event.raw)||['conflict','rejected'].includes(event.raw.status)||['conflict','rejected'].includes(event.raw.syncState))continue;
   const group=grouped.get(event.assetId);
   // El listado solo requiere el evento vigente y los posibles empates del mismo minuto.
   if(!group)grouped.set(event.assetId,[event]);
   else if(event.date===group[0].date&&event.time===group[0].time)group.push(event);
  }
  return asset=>reportFields(asset,grouped.get(asset.id));
 }
 function damaged(asset){return /^(?:averiado|averiada|averiado\/a)$/.test(norm(asset?.estado));}
 function operationStatus(asset,allowRetired=false){return isLost(asset)||damaged(asset)||(!allowRetired&&retired(asset))||norm(asset?.estado)==='en reparacion'?'No':'Sí';}
 function preserveLastNovelty(edit,stored){
  for(const key of ['mina','minaOrigen','areaInicial'])if(text(stored[key]))edit[key]=stored[key];
  for(const key of ['fechaNovedad','horaNovedad','descripcionNovedad','currentNoveltyId','estado','estadoVisor','ubicacion',...custodyFields,'disponibleEntrega','nombreResponsable','documentoResponsable','nombreBodeguero','documentoBodeguero','pendingNoveltyActions']){
   if(Object.prototype.hasOwnProperty.call(stored,key))edit[key]=stored[key];else delete edit[key];
  }
 }
 function latestIncomeNote(asset,data){
  const event=timeline(data,asset.id).find(entry=>entry.kind==='income'&&!entry.reversed&&!entry.raw.reversalOf&&norm(entry.raw.movementType)!=='reversion');
  return text(event?.raw.notes);
 }
 const profileFields=['fechaNovedad','horaNovedad','descripcionNovedad','currentNoveltyId','estado','ubicacion',...custodyFields,
  'areaAsignada','areaAsignadaRevision','asignadaId','estadoVisor','nombreResponsable','documentoResponsable',
  'nombreBodeguero','documentoBodeguero','disponibleEntrega'];
 const noveltyFields={estado:'estado',ubicacion:'ubicacion',areaAsignada:'areaAsignada',estadoVisor:'estadoVisor',
  responsableNombre:'nombreResponsable',documentoResponsable:'documentoResponsable',
  bodegueroNombre:'nombreBodeguero',documentoBodeguero:'documentoBodeguero'};
 function snapshot(asset){
  return Object.fromEntries(profileFields.filter(key=>Object.prototype.hasOwnProperty.call(asset,key)).map(key=>[key,asset[key]]));
 }
 function eventPatch(entry){
  const row=entry.raw,patch={fechaNovedad:entry.date,horaNovedad:entry.time,descripcionNovedad:entry.title,currentNoveltyId:row.id,...custodyPatch(entry.kind,row)};
  if(entry.kind==='novelty'){
   for(const [source,target] of Object.entries(noveltyFields))if(text(row[source]))patch[target]=text(row[source]);
   if(entry.responsible.name)patch.nombreResponsable=entry.responsible.name;
   if(entry.responsible.document)patch.documentoResponsable=entry.responsible.document;
   if(entry.warehouse.name)patch.nombreBodeguero=entry.warehouse.name;
   if(entry.warehouse.document)patch.documentoBodeguero=entry.warehouse.document;
   if(text(row.areaAsignada))patch.areaAsignadaRevision={value:text(row.areaAsignada),at:entry.at};
  }else{
   Object.assign(patch,{ubicacion:entry.kind==='assignment'?assignmentLocation(row,entry.responsible):entry.location,
    nombreResponsable:entry.responsible.name,documentoResponsable:entry.responsible.document,
    nombreBodeguero:entry.warehouse.name,documentoBodeguero:entry.warehouse.document});
   if(entry.kind==='income'&&entry.state)patch.estado=entry.state;
   if(entry.kind==='assignment')Object.assign(patch,{asignadaId:entry.responsible.id,areaAsignada:assignmentArea(row,entry.responsible)});
   if(['income','return','mineExit','transfer'].includes(entry.kind))Object.assign(patch,{asignadaId:'',areaAsignada:''});
  }
  return patch;
 }
 function sameField(key,a,b){
  if(key==='areaActual'&&currentArea(a)===currentArea(b))return true;
  if(key==='estado'&&isLossNotice(a)&&isLossNotice(b))return true;
  return JSON.stringify(a)===JSON.stringify(b);
 }
 // Conservar cambios posteriores.
 // Compatibilidad del historial.
 function restoreNovelty(asset,row,data={}){
  if(row.historyOnly)return {...asset};
  const complete={...data,novelties:(data.novelties||[]).map(item=>({...item,deleted:false}))};
  const events=timeline(complete,asset.id).map(entry=>({...entry,patch:eventPatch(entry)}));
  const index=events.findIndex(entry=>entry.kind==='novelty'&&entry.raw.id===row.id);
  if(index<0)return {...asset};
  const target=events[index],older=events.slice(index+1),later=events.slice(0,index);
  const deletedIds=new Set((data.novelties||[]).filter(item=>item.deleted).map(item=>item.id));
  const inactive=entry=>entry.reversed||(entry.kind==='novelty'?deletedIds.has(entry.raw.id):!validMovement(entry.raw));
  const applied=entry=>!entry.raw.historyOnly;
  const values=target.patch,before=row.assetBefore;
  const result={...asset};
  const metadata=['fechaNovedad','horaNovedad','descripcionNovedad','currentNoveltyId'];
  const storedTarget=asset.currentNoveltyId===row.id||!asset.currentNoveltyId&&asset.fechaNovedad===target.date&&
   text(asset.horaNovedad).slice(0,5)===target.time&&norm(asset.descripcionNovedad)===norm(target.title);
  const laterWarehouse=warehouseTime(asset)>target.epoch;
  for(const key of Object.keys(values)){
   if(laterWarehouse&&(key==='ubicacion'||custodyFields.includes(key)))continue;
   const laterValue=later.some(entry=>applied(entry)&&!inactive(entry)&&Object.prototype.hasOwnProperty.call(entry.patch,key)&&
    sameField(key,result[key],entry.patch[key]));
   if(laterValue&&!(storedTarget&&metadata.includes(key)))continue;
   const expected=row.assetAfter&&Object.prototype.hasOwnProperty.call(row.assetAfter,key)?row.assetAfter[key]:values[key];
   // Compatibilidad de metadatos anteriores.
   if(!sameField(key,result[key],expected))continue;
   let value=before?before[key]:undefined;
   if(!before){
    const known=older.find(entry=>applied(entry)&&!inactive(entry)&&Object.prototype.hasOwnProperty.call(entry.patch,key));
    if(known)value=known.patch[key];
    else if(key==='estadoVisor'&&row.estadoVisorAnterior)value=row.estadoVisorAnterior;
   }else{
    for(const entry of older){
     if(!applied(entry)||!Object.prototype.hasOwnProperty.call(entry.patch,key))continue;
     if(!inactive(entry))break;
     const after=entry.raw.assetAfter||entry.patch;
     if(!sameField(key,value,after[key]))break;
     if(entry.raw.assetBefore)value=entry.raw.assetBefore[key];
     else{
      const known=older.slice(older.indexOf(entry)+1).find(previous=>applied(previous)&&!inactive(previous)&&Object.prototype.hasOwnProperty.call(previous.patch,key));
      value=known?known.patch[key]:undefined;
     }
    }
   }
   if(value===undefined)delete result[key];else result[key]=value;
  }
  if(isRetiredState(result.estado))result.ubicacion='Desechado/a';
  result.disponibleEntrega=operationStatus(result);
  return result;
 }
 // Las acciones conservan su prioridad; las novedades nuevas avanzan por su fecha y hora efectiva.
 function comparePendingNovelties(a,b){
  const actions=Number(!!b.noveltyAction)-Number(!!a.noveltyAction);
  if(actions)return actions;
  const stamp=row=>millis(row.updatedAt||row.createdAt);
  const occurred=row=>row.datedNovelty||row.fechaNovedad&&row.horaNovedad
   ?millis(text(row.fechaNovedad)+'T'+text(row.horaNovedad)+':00-05:00'):stamp(row);
  return (!a.noveltyAction?occurred(a)-occurred(b):0)||stamp(a)-stamp(b)||text(a.occurredAt).localeCompare(text(b.occurredAt));
 }
 // Orden por fecha de la novedad.
 function applyDatedNovelty(asset,row){
  const day=text(row.fechaNovedad),time=text(row.horaNovedad),priorDay=text(asset.fechaNovedad);
  if(row.historyOnly||!day||day<priorDay||(day===priorDay&&time<=text(asset.horaNovedad||'00:00').slice(0,5)))return null;
  const warehouseAt=warehouseTime(asset);
  if(warehouseAt&&millis(eventTime(row))<=warehouseAt)return null;
  if(isLossNotice(row.descripcion)&&retired(asset))return null;
  const result={...asset,fechaNovedad:day,horaNovedad:time,descripcionNovedad:row.descripcion,currentNoveltyId:row.id,...custodyPatch('novelty',row,asset)};
  for(const [source,target] of Object.entries(noveltyFields))if(text(row[source]))result[target]=text(row[source]);
  if(isLossNotice(row.descripcion))Object.assign(result,lossFields());
  if(text(row.areaAsignada))result.areaAsignadaRevision={value:result.areaAsignada,at:eventTime(row)};
  if(isRetiredState(result.estado))result.ubicacion='Desechado/a';
  result.disponibleEntrega=operationStatus(result);
  return result;
 }
 function project(asset,data={}){
  const actions=(data.novelties||[]).filter(row=>row.assetId===asset.id&&row.syncState==='pending'&&row.noveltyAction?.status==='pending')
   .sort((a,b)=>millis(a.noveltyAction.requestedAt)-millis(b.noveltyAction.requestedAt));
  const processed=new Set(asset.pendingNoveltyActions||[]);
  for(const row of actions){
   if(processed.has(row.noveltyAction.id))continue;
   if(!row.noveltyAction.localOnly||asset.currentNoveltyId===row.id)asset=restoreNovelty(asset,row,data);
   processed.add(row.noveltyAction.id);
  }
  if(processed.size)asset={...asset,pendingNoveltyActions:[...processed]};
  const events=timeline(data,asset.id);
  // Novedades confirmadas.
  const lost=isLost(asset),warehouseAt=warehouseTime(asset);
  const eligible=events.filter(e=>!e.raw.datedNovelty&&!e.raw.historyOnly&&e.epoch>=warehouseAt&&
   (e.kind==='novelty'?!(lost&&e.pending&&e.raw.syncError):validMovement(e.raw)));
  const active=eligible.filter(e=>!e.reversed);
  let latest=active[0],result={...asset};
  // Prioridad del movimiento original.

  const linkedSnapshot=!asset.currentNoveltyId&&eligible.some(e=>e.date===asset.fechaNovedad&&e.time===asset.horaNovedad&&norm(e.title)===norm(asset.descripcionNovedad));
  const snapshotTime=!linkedSnapshot&&asset.fechaNovedad?millis(eventTime(asset)):0;
  const coversSnapshot=epoch=>asset.currentNoveltyId?Math.floor(epoch/60000)>Math.floor(snapshotTime/60000):epoch>=snapshotTime;
  // Precisión de fechas y horas.
  const immediateIncome=latest?.kind==='income'&&lost&&latest.epoch>snapshotTime;
  if(latest&&latest.epoch&&(coversSnapshot(latest.epoch)||immediateIncome)){
   Object.assign(result,{fechaNovedad:latest.date,horaNovedad:latest.time,descripcionNovedad:latest.title,documentoResponsable:latest.responsible.document,nombreResponsable:latest.responsible.name,documentoBodeguero:latest.warehouse.document,nombreBodeguero:latest.warehouse.name});
   if(!retired(asset)&&latest.location)result.ubicacion=latest.kind==='assignment'?assignmentLocation(latest.raw,latest.responsible):latest.location;

   if(!retired(asset)){
    // Una novedad puede cambiar solo uno de los dos campos. Un traslado fija ambos.
    const custody={};
    for(const entry of active){
     if(!entry.epoch||!(coversSnapshot(entry.epoch)||(entry===latest&&immediateIncome)))break;
     const changes=custodyPatch(entry.kind,entry.raw);
     for(const key of custodyFields)if(key in changes&&!(key in custody))custody[key]=changes[key];
     if(custodyFields.every(key=>key in custody))break;
    }
    Object.assign(result,custody);
   }
   if(!retired(asset)&&latest.kind==='income'&&latest.state)result.estado=latest.state;
   if(asset.currentNoveltyId)delete result.currentNoveltyId;
   // Conservar el estado operativo.
  }
  if(!latest&&linkedSnapshot)Object.assign(result,{fechaNovedad:'',horaNovedad:'',descripcionNovedad:'',documentoResponsable:'',nombreResponsable:'',documentoBodeguero:'',nombreBodeguero:''});
  const movement=active.find(e=>e.kind!=='novelty');
  let assigned=null;
  if(movement&&(coversSnapshot(movement.epoch)||immediateIncome)){
   const backInWarehouse=isPlazaLocation(result.ubicacion);
   if(movement.kind==='assignment'&&!retired(asset)&&!backInWarehouse){assigned={...movement.responsible,area:assignmentArea(movement.raw,movement.responsible)};result.asignadaId=assigned.id;result.areaAsignada=assigned.area||asset.areaAsignada||'';}
   else if(['income','return','mineExit','transfer'].includes(movement.kind)||retired(asset)||backInWarehouse){assigned={id:'',document:'',name:'',area:'',cargo:''};result.asignadaId='';result.areaAsignada='';}
  }
  // Prioridad de la asignación vigente.

  const areaEvent=active.find(event=>['assignment','income','return','mineExit','transfer'].includes(event.kind)||(event.kind==='novelty'&&text(event.raw.areaAsignada)));
  if(areaEvent?.kind==='novelty'&&coversSnapshot(areaEvent.epoch)&&!retired(result)){
   result.areaAsignada=text(areaEvent.raw.areaAsignada);
  }
  // Conservar el área vigente.
  const areaRevision=asset.areaAsignadaRevision;
  if(areaRevision&&millis(areaRevision.at)>0&&millis(areaRevision.at)>=(areaEvent?.epoch||0)&&!retired(result))result.areaAsignada=text(areaRevision.value);
  if(asset.currentNoveltyId&&(!latest||!coversSnapshot(latest.epoch)))
   latest=events.find(event=>event.raw.id===asset.currentNoveltyId);
  const pending=events.filter(e=>e.raw.datedNovelty&&e.pending&&!e.raw.historyOnly&&!e.reversed)
   .sort((a,b)=>comparePendingNovelties(a.raw,b.raw)||a.order-b.order);
  for(const entry of pending){
   const updated=applyDatedNovelty(result,entry.raw);
   if(updated){result=updated;latest=entry;}
  }
  if(isRetiredState(result.estado))result.ubicacion='Desechado/a';
  // Disponibilidad por ubicación.
  result.disponibleEntrega=assigned?.id?'No':operationStatus(result);
  // Compatibilidad de fichas anteriores.
  const lastReport=events.find(e=>!e.reversed&&!e.raw.historyOnly);
  const profileTime=millis(eventTime(result));
  if(lastReport?.kind==='novelty'&&isLossNotice(lastReport.title)&&!retired(result)&&
    (!result.fechaNovedad||lastReport.epoch>profileTime||(lastReport.raw.id&&result.currentNoveltyId===lastReport.raw.id)||
     (lastReport.epoch===profileTime&&!result.currentNoveltyId&&!text(result.descripcionNovedad)))){
   Object.assign(result,{fechaNovedad:lastReport.date,horaNovedad:lastReport.time,descripcionNovedad:lastReport.title,currentNoveltyId:lastReport.raw.id});
   latest=lastReport;
  }
  if(isLost(result))Object.assign(result,lossFields());
  return {asset:result,events,latest,assigned};
 }
 function availableInWarehouse(asset,location,{allowNonOperational=false,allowRetired=false}={}){
  return !asset.deleted&&(allowRetired||!retired(asset))&&!isLost(asset)&&
   isPlazaLocation(location)&&(allowNonOperational||operationStatus(asset,allowRetired)==='Sí');
 }
 function available(asset,data,options){
  const current=project(asset,data).asset;
  return availableInWarehouse(current,current.ubicacion,options);
 }
 // Consulta de activos.
 function batchProjector(data={}){
  const byId=new Map(),byDocument=new Map();
  for(const person of data.personal||[]){
   const id=text(person.id),doc=text(person.documento);
   if(id&&!byId.has(id))byId.set(id,person);
   if(doc&&!byDocument.has(doc))byDocument.set(doc,person);
  }
  const lookupPerson=(id,doc)=>doc?byDocument.get(doc):id&&byId.get(text(id));
  const byAsset=new Map();
  for(const source of ['novelties','blendingIncomes','blendingDeliveries']){
   for(const row of data[source]||[]){
    if(!row?.assetId)continue;
    const id=text(row.assetId);
    if(!byAsset.has(id))byAsset.set(id,{lookupPerson,novelties:[],blendingIncomes:[],blendingDeliveries:[]});
    byAsset.get(id)[source].push(row);
   }
  }
  const empty={lookupPerson};
  return asset=>project(asset,asset.id?(byAsset.get(text(asset.id))||empty):data);
 }
 // Proyección del historial.
 function lossProfiles(data,assets){
  if(!assets.length)return assets;
  const ids=new Set();
  for(const row of data.novelties||[])if(row&&!row.deleted&&!row.historyOnly&&isLossNotice(row.descripcion))ids.add(row.assetId);
  let lookup;
  return assets.map(asset=>{
   if(!asset||asset.deleted||(!ids.has(asset.id)&&!isLost(asset)))return asset;
   if(!lookup)lookup=batchProjector(data);
   const current=lookup(asset).asset;
   if(!isLost(asset)&&!isLost(current))return asset;
   const copy={...asset};
   preserveLastNovelty(copy,current);
   return copy;
  });
 }
 return {registroInicial,registroDeActivo,conRegistro,currentObservation,reportFields,reportIndex,warehouseArea,isPlazaLocation,lossProfiles,isRetired:retired,isRetiredState,isRetirementNotice,isLossNotice,isLost,lossFields,recover,preserveLastNovelty,timeline,project,batchProjector,comparePendingNovelties,applyDatedNovelty,snapshot,restoreNovelty,localTime,available,availableInWarehouse,damaged,operationStatus,latestIncomeNote,inventoryLocation,assignmentArea,assignmentLocation};
}

if(typeof module==='object'&&module.exports)module.exports=createAssetHistory();
else window.SKAssetHistory=createAssetHistory();
