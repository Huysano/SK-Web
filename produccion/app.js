
'use strict';
const byId=id=>document.getElementById(id);
const form=byId('record'),fields=form.elements;
const status=(message,fromSync=false)=>{
 const node=byId('status');node.textContent=message;
 node.toggleAttribute('data-sync-feedback',fromSync);
};
const inventoryOrigin='29';
byId('inventoryOrigin').value=inventoryOrigin;
function createDeviceAccess(namespace) {
    const key = namespace + ':device-access:v1';
    const id = (value) => String(value).trim().toLowerCase();
    const read = () => { try {
        return Object.assign(Object.create(null), JSON.parse(localStorage.getItem(key) || '{}'));
    }
    catch {
        return Object.create(null);
    } };
    const write = (rows) => localStorage.setItem(key, JSON.stringify(rows));
    const hex = (bytes) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    async function hash(password, salt) { const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, material, 256))); }
    return {
        async remember(username, password, session) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))), derived = await hash(password, salt), rows = read(); rows[id(username)] = { salt, hash: derived, session, confirmedAt: new Date().toISOString() }; write(rows); },
        async verify(username, password) { const row = read()[id(username)]; if (!row || await hash(password, row.salt) !== row.hash)
            return null; return row.session; },
        byToken(token) { return Object.values(read()).find(row => row.session?.token === token)?.session || null; },
        remove(username) { const rows = read(); delete rows[id(username)]; write(rows); },
        revokeToken(token) { const rows = read(); for (const name of Object.keys(rows))
            if (rows[name].session?.token === token)
                delete rows[name]; write(rows); }
    };
}
const deviceAccess=createDeviceAccess('sk-production');
const sessionKey='sk-production-session';
const db=true;
async function all(name){return name==='consumptions'?productionConsumptionQuery():state[name]||[]}
let syncFailed=false,syncConnectionFailed=false;
let session=null,state={},draft=[],syncing=false,saving=false;
const sessionPolicy=window.SKEntry.sessionPolicy('production',()=>session?.token,message=>closeSession(true,message));
try{session=JSON.parse(localStorage.getItem(sessionKey)||'null');}catch{}

const displayDate=value=>value?value.split('-').reverse().join('/'):'';
function parseDate(value){
 const match=value.trim().match(/^(\d{2})(\/?)(\d{2})\2(\d{4})$/);
 if(!match)return '';
 const [,day,,month,year]=match,iso=year+'-'+month+'-'+day;
 const date=new Date(iso+'T00:00:00Z');
 return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===iso?iso:'';
}
function readDate(input){
 const iso=parseDate(input.value);
 input.setCustomValidity(input.value&&!iso?'Escribe una fecha válida en formato DD/MM/AAAA.':'');
 if(iso)input.value=displayDate(iso);
 return iso;
}
window.SKProductionDates={displayDate,readDate};
document.querySelectorAll('input[name="fechaISO"]').forEach(input=>{
 input.oninput=()=>input.setCustomValidity('');
 input.onchange=()=>readDate(input);
});
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
const bogotaHour=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Bogota',hour:'2-digit',hourCycle:'h23'});
function currentShift(date=new Date()){
 const hour=Number(bogotaHour.format(date));
 return hour<6||hour>=22?'S':hour<14?'D':'T';
}
let manualShift=false;
for(const radio of fields.turno)radio.onchange=()=>{manualShift=true};
function refreshShift(){
 if(!manualShift)fields.turno.value=currentShift();
}
const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const roleLabels={admin:'Administrador',assistant:'Auxiliar',mechanic:'Mecánico',warehouse:'Bodeguero/a'};
const ownPerson=()=>session.user.personId||(state.personal||[]).find(row=>String(row.documento).trim()===session.user.document)?.id;
const canSync=()=>session?.token&&sessionPolicy.check()&&(!navigator.onLine||sessionPolicy.onlineSessionValid(session.token));
const database=new Promise((resolve,reject)=>{
 const request=indexedDB.open('sk-production',1);
 request.onblocked=()=>reject(new Error('Cierra las otras ventanas de Producción y vuelve a abrir la app.'));
 request.onupgradeneeded=()=>request.result.createObjectStore('accounts');
 request.onsuccess=()=>resolve(request.result);
 request.onerror=()=>reject(new Error('No se pudo abrir el almacenamiento local de Producción.'));
});
database.catch(()=>{});
async function changeState(document,update){
 const writer=session?.token;
 const db=await database;
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('accounts',update?'readwrite':'readonly'),store=tx.objectStore('accounts'),read=store.get(document);
  let next;
  read.onsuccess=()=>{
   next=read.result||{};
   if(update)try{sessionPolicy.requireActive(writer);next=update(next);store.put(next,document);changeState.revision=(changeState.revision||0)+1}
   catch(error){reject(error);tx.abort()}
  };
  tx.oncomplete=()=>resolve(next);tx.onabort=()=>reject(tx.error||new Error('No se pudo guardar en este dispositivo'));
 });
}
async function api(action,data={}){
 if(!navigator.onLine){const error=new Error('Sin conexión. Conéctate a internet e inténtalo de nuevo.');error.connectionFailure=true;throw error;}
 const controller=new AbortController();let timeout;
 const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>{
  const error=new Error('El servidor tardó más de 45 segundos. Tus registros siguen guardados para reintentar.');
  error.connectionFailure=true;reject(error);controller.abort();
 },45000)});
 try{
  const exchange=(async()=>{
   let response,result;
   try{
    response=await fetch(window.SK_SYNC_CONFIG.apiUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...data}),signal:controller.signal,redirect:'follow',cache:'no-store',credentials:'omit'});
    if(response.ok)result=await response.json();
   }catch(cause){const error=new Error('No se pudo conectar con el servidor de Producción. Los registros pendientes se conservan.');error.connectionFailure=true;throw error;}
   if(!response.ok)throw new Error('Error de conexión ('+response.status+')');
   if(result?.ok!==true){const error=new Error(result?.error||'No se pudo completar la solicitud');error.centralResponse=true;if(data.token&&window.SKEntry.rejected(error.message))sessionPolicy.reject(data.token);throw error;}
   return result;
  })();
  return await Promise.race([exchange,deadline]);
 }finally{clearTimeout(timeout)}
}
const labelAsset=row=>{
 const values=machineCells(row);
 return window.SKAssetRules.selectedAssetLabel(row,{...values,label:values.clase});
};
const personLabel=row=>[row.nombre,row.documento].filter(Boolean).join(' · ');
function partOptions(){
 return window.SKSpareCatalog.filter(catalog(),fields.tipoEquipo.value,inventoryOrigin);
}
const machineSearch=byId('machineSearch'),partSearch=byId('partSearch');
const machineOptions=byId('machineOptions'),partCards=byId('partOptions');
machineSearch.placeholder='Modelo, marca, serial, mina, ubicación u observaciones…';
machineOptions.before(byId('machineSearchEmpty'));
let selectedMachineLabel='';
function setupPicker(input,container,open,close){
 input.onfocus=open;
 input.onclick=()=>{if(container.hidden)open()};
 input.onkeydown=event=>{
  if(event.key==='Enter')event.preventDefault();
  if(event.key==='Escape')input.blur();
 };
 input.closest('.productionField').onfocusout=event=>{
  if(!event.relatedTarget&&event.target.closest('a.inventoryReferenceLink'))return;
  if(!event.relatedTarget&&event.target.closest('button[data-sort-key]')){
   // Al reconstruir la cabecera hay un instante sin foco antes de restaurarlo.
   const field=event.currentTarget;
   queueMicrotask(()=>{if(!field.contains(document.activeElement))close()});
   return;
  }
  if(!event.currentTarget.contains(event.relatedTarget))close();
 };
 container.onpointerdown=event=>{
  if(event.target.closest('button'))event.preventDefault();
 };
}
function closeMachine(){
 machineOptions.hidden=true;
 machinePicker.querySelector('.assetSortBar')?.remove();
 byId('machineSearchEmpty').hidden=true;
 machineSearch.value=selectedMachineLabel;
}
function closeParts(){
 partCards.hidden=true;
 partSearch.value='';
}
setupPicker(machineSearch,machineOptions,()=>{
 machineSearch.value='';
 machineOptions.hidden=false;
 filterMachines();
},closeMachine);
const machinePicker=byId('machinePicker');
document.addEventListener('click',event=>{
 if(!machineOptions.hidden&&!machinePicker.contains(event.target))closeMachine();
},true);
function openParts(){
 partCards.hidden=false;
 paintParts();
}
setupPicker(partSearch,partCards,openParts,closeParts);
const partPicker=byId('partPicker');
document.addEventListener('click',event=>{
 if(!partCards.hidden&&!partPicker.contains(event.target))closeParts();
},true);
const incomeForm=byId('productionIncome');
const mechanicMenu=byId('mechanicMenu'),mechanicButtons=mechanicMenu.querySelectorAll('.productionViews button');
const stockViews=[
 {form:incomeForm,panel:byId('incomePanel'),button:byId('showIncome'),kind:'income'}
];
function canSaveStock(kind,role){
 return kind==='income'&&['admin','assistant'].includes(role);
}
const trailingParts=['tapon lubricador','lubricador','funda de revestimiento'];
function partOrder(part){
 const item=String(part.numero??'').trim();
 const special=trailingParts.indexOf(norm(part.nombre).trim().replace(/\s+/g,' '));
 if(special!==-1)return [2,special];
 if(/^\d+$/.test(item))return [0,Number(item)];
 return [1,0];
}
function compareParts(left,right){
 const [leftGroup,leftOrder]=partOrder(left),[rightGroup,rightOrder]=partOrder(right);
 return leftGroup-rightGroup||leftOrder-rightOrder||left.nombre.localeCompare(right.nombre,'es');
}
const catalog=()=>window.SKSpareCatalog.merge(state.parts||[],state.inventoryCriteria||[]).sort(compareParts);
const incomeMovements=(snapshot=state)=>{
 const rows=new Map((snapshot.incomes||[]).map(row=>[row.id,row]));
 for(const row of snapshot.pending||[])if(!row.syncRejected&&row.kind&&(row.kind!=='adjustment'||!rows.has(row.id)))rows.set(row.id,row);
 for(const op of snapshot.incomeChanges||[]){
  const row=rows.get(op.incomeId);
  if(!op.syncRejected&&row?.kind==='income'&&(row.revision||'original')===op.baseRevision)rows.set(row.id,{...row,...op.after,revision:op.id});
 }
 return Array.from(rows.values());
};
const partMatches=(row,part,origin,snapshot=state)=>row.origen===origin&&(row.partId===part.id||row.partId===part.criterionId||(snapshot.inventoryCriteria||[]).some(item=>item.id===row.partId&&item.productionPartId===part.id&&window.SKSpareCatalog.equipment(item)===origin.toLowerCase()));
function countTotals(origin,date,parts){
 const through=date||today();
 const closed=(state.inventoryLatest||[]).filter(row=>row.status==='closed'&&row.origin===origin&&row.date<=through&&(!date||row.date<date)).sort((a,b)=>b.date.localeCompare(a.date)||String(b.closedAt||'').localeCompare(String(a.closedAt||'')))[0];
 const prior=new Map(),aliases=new Map(),totals=new Map(),criterionAliases=new Map();
 for(const item of state.inventoryCriteria||[]){
  if(!item.productionPartId||window.SKSpareCatalog.equipment(item)!==origin.toLowerCase())continue;
  const ids=criterionAliases.get(item.productionPartId)||[];
  ids.push(item.id);criterionAliases.set(item.productionPartId,ids);
 }
 for(const row of closed?.rows||[])for(const id of row.aliases||[row.partId])prior.set(id,row);
 for(const part of parts){
  const ids=[part.id,part.criterionId,...(criterionAliases.get(part.id)||[])].filter(Boolean),previous=ids.map(id=>prior.get(id)).find(Boolean);
  const total={opening:previous?.physical??0,incomes:0,consumptions:0,adjustments:0,outgoings:0,cutoff:previous?closed.date:'',closedAt:previous?closed.closedAt:'',initialDate:''};
  totals.set(part.id,total);
  for(const id of ids)aliases.set(id,total);
 }
 const get=row=>row.origen===origin&&!row.deleted&&row.fechaISO<=through&&aliases.get(row.partId);
 const incomes=incomeMovements({...state,pending:(state.pending||[]).filter(row=>row.kind==='initial'&&!row.syncRejected)});
 for(const row of incomes){
  const total=get(row);
  if(total&&!total.cutoff&&row.kind==='initial'){total.opening=row.cantidad;total.initialDate=row.openingFromDate?row.fechaISO:'';}
 }
 const include=(row,total)=>total&&(total.cutoff?(row.fechaISO>total.cutoff||row.fechaISO===total.cutoff&&(row.recordedAt||row.createdAt)>total.closedAt):row.fechaISO>=total.initialDate);
 for(const row of incomes){const total=get(row);if(include(row,total)){if(['income','warehouse-return'].includes(row.kind))total.incomes+=row.cantidad;else if(row.kind==='warehouse-out')total.outgoings+=row.cantidad;else if(row.kind==='adjustment'&&row.target!=null)total.adjustments+=row.cantidad;}}
 const movements=new Map((state.consumptions||[]).map(row=>[row.id,row]));
 for(const row of movements.values()){const total=get(row);if(include(row,total))total.consumptions+=row.cantidad;}
 const confirmedIds=new Set([...incomes,...movements.values()].map(row=>row.id));
 for(const row of state.pending||[]){
  const total=get(row);
  if(!include(row,total))continue;
  total.pending=true;
  if(row.kind==='initial'||confirmedIds.has(row.id)||row.syncRejected)continue;
  if(row.kind==='income')total.incomes+=row.cantidad;
  else if(row.kind==='adjustment'){
   const delta=row.cantidad-(total.opening+total.incomes-total.consumptions-(total.outgoings||0));
   total.adjustments+=delta;
  }else if(!row.kind)total.consumptions+=row.cantidad;
 }
 for(const op of state.incomeChanges||[])if(!op.syncRejected){const row=(state.incomes||[]).find(row=>row.id===op.incomeId);const total=row&&aliases.get(row.partId);if(total&&row.origen===origin)total.pending=true;}
 return totals;
}
let stockCacheState,stockCacheDay,stockCache=new Map();
function stockBreakdown(part,origin){
 const day=today();
 if(stockCacheState!==state||stockCacheDay!==day){stockCacheState=state;stockCacheDay=day;stockCache=new Map();}
 if(!stockCache.has(origin))stockCache.set(origin,countTotals(origin,'',window.SKSpareCatalog.filter(catalog(),origin.replace(/\d+$/,''),origin)));
 return stockCache.get(origin).get(part.id);
}
function snapshotStock(part,origin,snapshot=state){
 const base=snapshot.stockSnapshot;
 if(!base||!Array.isArray(base.balances))return null;
 const matches=row=>partMatches({...row,origen:row.origen||row.origin},part,origin,snapshot);
 const saved=base.balances.find(row=>matches(row)||(row.aliases||[]).some(partId=>matches({...row,partId})));
 let total=saved?Number(saved.quantity):0;
 const through=today(),effect=row=>!row||row.deleted||row.fechaISO>through?0:row.kind==='income'||row.kind==='warehouse-return'?Number(row.cantidad)||0:row.kind==='warehouse-out'||!row.kind?-(Number(row.cantidad)||0):0;
 const confirmed=new Map([...(snapshot.incomes||[]),...(snapshot.consumptions||[])].filter(row=>row._historyConfirmed!==false&&!row.syncRejected&&!row.syncError&&!row.bridgePending&&!row.pending&&row.syncState!=='pending'&&row.status!=='rejected').map(row=>[row.id,row]));
 const snapshotDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date(base.at));
 for(const row of confirmed.values())if(matches(row)&&row.fechaISO>snapshotDay&&row.fechaISO<=through)total+=effect(row);
 for(const row of snapshot.pending||[]){
  if(row.syncRejected||!matches(row)||row.kind&&row.kind!=='income')continue;
  const central=confirmed.get(row.id);
  total+=effect(row)-(central&&matches(central)?effect(central):0);
 }
 for(const op of snapshot.incomeChanges||[]){
  if(op.syncRejected)continue;
  const central=confirmed.get(op.incomeId),before=central||op.before;
  if(!before||!matches(before)||central&&(central.revision||'original')!==op.baseRevision&&central.revision!==op.id)continue;
  total+=effect({...before,...op.after,kind:'income'})-effect({...before,kind:'income'});
 }
 return total;
}
function stockFor(part,origin){
 const snapshot=snapshotStock(part,origin);
 if(snapshot!==null)return snapshot;
 const total=stockBreakdown(part,origin);
 return total?total.opening+total.incomes-total.consumptions-(total.outgoings||0):0;
}
function currentProductionStock(part,origin){
 return Array.isArray(state.incomes)?stockFor(part,origin):null;
}
function filterParts(parts,search){
 const query=norm(search).trim();
 const itemQuery=query.match(/\bitem\s*(\d+)\b/);
 const exactNumber=itemQuery?.[1]||(/^\d+$/.test(query)?query:'');
 const nameQuery=itemQuery?query.replace(itemQuery[0],' ').replace(/\s+/g,' ').trim():exactNumber?'':query;
 return parts.filter(row=>{
  const number=String(row.numero??'').trim();
  const code=norm(row.sparePartCode).trim();
  if(code&&query===code)return true;
  if(exactNumber&&number!==exactNumber)return false;
  if(!nameQuery)return true;
  const application=row.spareApplication||row.application||row.ubicacionAplicacion||'';
  return [[row.nombre,application].filter(Boolean).join(' '),...window.SKSpareGroups.aliases(row),code].some(name=>norm(name).includes(nameQuery));
 });
}
function paintStockView({form:stockForm,panel,kind}){
 const incomeFields=stockForm.elements;
 const rows=catalog(),origin=incomeFields.origen.value;
 const options=window.SKSpareCatalog.filter(rows,origin.replace(/\d+$/,''),origin);
 const part=options.find(row=>row.id===incomeFields.partId.value&&!window.SKSpareGroups.warehouseRestriction(row,'production'));
 if(!part)incomeFields.partId.value='';
 const partKey=origin+'|'+(part?.id||'');
 if(stockForm.dataset.stockPartKey&&stockForm.dataset.stockPartKey!==partKey){
  incomeFields.cantidad.value='';
  stockStatus(stockForm,'',false,false);
 }
 stockForm.dataset.stockPartKey=partKey;
 const picker=stockForm.querySelector('.partOptions');
 const query=part?'':incomeFields.search.value;
 if(!picker.hidden)paintPartCards(picker,filterParts(options,query),origin,query,row=>{
  incomeFields.partId.value=row.id;
  incomeFields.search.value=partLabel(row);
  picker.hidden=true;
  paintStockView({form:stockForm,panel,kind});
 });
 const enabled=Array.isArray(state.incomes);
 const allowed=canSaveStock(kind,session?.user.role);
 panel.querySelector('[data-stock-balance]').textContent=!enabled?'El servidor debe actualizarse y sincronizarse antes de registrar movimientos.':part?'Existencia registrada: '+stockFor(part,origin):options.length?'Selecciona un repuesto para ver su existencia.':'Sin repuestos que coincidan.';
 stockForm.querySelector('button[type=submit]').disabled=saving||!enabled||!allowed||!part;
}
function stockStatus(stockForm,message,isError=false,global=true){
 const feedback=stockForm.querySelector('[data-stock-status]');
 feedback.textContent=message;feedback.hidden=!message;
 feedback.classList.toggle('stockError',isError);
 if(global)status(message);
}
async function saveStock(event,{form:stockForm,kind}){
 event.preventDefault();const active=session;
 if(!active||saving)return;
 const tell=(message,error=false)=>stockStatus(stockForm,message,error);
 if(!canSaveStock(kind,active.user.role)){tell('Tu cuenta no tiene permiso para guardar este movimiento.',true);return;}
 if(!Array.isArray(state.incomes)){tell('Sincroniza una vez para descargar el inventario antes de guardar.',true);return;}
 const {origen,partId,fechaISO,cantidad}=stockForm.elements;
 const part=window.SKSpareCatalog.filter(catalog(),origen.value.replace(/\d+$/,''),origen.value).find(row=>row.id===partId.value);
 if(part?.allowedWarehouses!==undefined&&window.SKSpareGroups.warehouseRestriction(part,'production')){tell(window.SKSpareGroups.warehouseRestriction(part,'production'),true);return;}
 if(!part){tell('Selecciona un repuesto de la lista.',true);return;}
 if(cantidad.value===''){tell('Escribe la cantidad que deseas guardar.',true);return;}
 const date=readDate(fechaISO),quantity=Number(cantidad.value);
 if(!date){fechaISO.reportValidity();return;}
 if(!Number.isSafeInteger(quantity)||quantity<1){tell('Escribe una cantidad entera válida.',true);return;}
 const record={kind,origen:origen.value,partId:partId.value,fechaISO:date,cantidad:quantity,id:crypto.randomUUID(),createdAt:new Date().toISOString(),syncState:'pending'};
 saving=true;stockForm.inert=true;stockForm.querySelector('button[type=submit]').disabled=true;
 try{
  window.SKRecordLimits?.check(record);
  const fresh=await changeState(active.user.document,current=>{
   const available=window.SKSpareCatalog.merge(current.parts||[],current.inventoryCriteria||[]);
   if(!window.SKSpareCatalog.filter(available,record.origen.replace(/\d+$/,''),record.origen).some(row=>row.id===record.partId&&(row.allowedWarehouses===undefined||!window.SKSpareGroups.warehouseRestriction(row,'production'))))
    throw new Error('El repuesto ya no está disponible en este inventario. Selecciónalo de nuevo.');
   const pending=current.pending||[];
   return {...current,pending:[...pending,record]};
  });
  if(session!==active)return;
  state=fresh;
  cantidad.value='';
  partId.value='';stockForm.elements.search.value='';
  stockForm.querySelector('.partOptions').hidden=true;
  stockForm.dataset.stockPartKey=record.origen+'|';
  fechaISO.value=displayDate(today());
  tell('GUARDADO EN ESTE EQUIPO · PENDIENTE DE SINCRONIZAR.');
  scheduleSync(300);
 }catch(error){if(session===active)tell(error.message,true);}
 finally{saving=false;stockForm.inert=false;if(session===active)paint();}
}
for(const view of stockViews){
 const {search,partId,origen}=view.form.elements;
 const picker=view.form.querySelector('.partOptions');
 const close=()=>{picker.hidden=true;if(!partId.value)search.value=''};
 const open=()=>{picker.hidden=false;paintStockView(view)};
 setupPicker(search,picker,()=>{
  if(partId.value)search.select();
  open();
 },close);
 search.oninput=()=>{partId.value='';open()};
 origen.onchange=()=>{partId.value='';close();paintStockView(view)};
 document.addEventListener('click',event=>{
  if(!picker.hidden&&!search.closest('.productionField').contains(event.target))close();
 },true);
 view.form.addEventListener('submit',event=>saveStock(event,view));
}
const partLabel=row=>[row.numero,row.nombre].filter(Boolean).join(' · ');
function appendPartApplication(node,part){
 const value=part?.spareApplication||part?.application||part?.ubicacionAplicacion;
 if(value){
  const text=document.createElement('span');
  text.className='spareUse';text.textContent=' '+value;node.append(text);
 }

}
function partDescription(row,query){
 const description=document.createElement('span'),name=document.createElement('strong');
 name.className='spareName';name.textContent=partLabel(row);
 description.append(name);
 const match=window.SKSpareGroups.aliasLine(row,query);
 if(match)description.insertAdjacentHTML('beforeend',match);
 appendPartApplication(description,row);
 return description;
}
function paintStockLookup(){
 const panel=byId('stockLookupPanel');
 if(panel.hidden)return;
 const referenceHeader=panel.querySelector('[data-reference-heading]');
 if(!referenceHeader.firstChild)referenceHeader.append(window.SKInventoryReference.heading());
 const origin=byId('lookupOrigin').value;
 const parts=window.SKSpareCatalog.filter(catalog(),origin.replace(/\d+$/,''),origin);
 const query=byId('lookupSearch').value,rows=filterParts(parts,query),available=Array.isArray(state.incomes);
 panel.querySelector('tbody').replaceChildren(...rows.map(row=>{
  const tr=document.createElement('tr'),detail=document.createElement('td'),quantity=document.createElement('td');
  detail.append(partDescription(row,query));
  if(row.sparePartCode){
   const code=document.createElement('small');code.textContent='Código: '+row.sparePartCode;detail.append(code);
  }
  quantity.textContent=available?stockFor(row,origin):'—';
  const reference=document.createElement('td');reference.append(window.SKInventoryReference.link(row.referenceUrl,partLabel(row)));
  tr.append(detail,quantity,reference);return tr;
 }));
 const note=byId('lookupStatus');
 note.textContent=!available?'Sincroniza para consultar las existencias de este inventario.':!rows.length?'No hay repuestos que coincidan.':'';
 note.hidden=!note.textContent;
}
let copyNoticeTimer;
function partCodeButton(part){
 const code=String(part?.sparePartCode??'').trim();
 if(!code)return null;
 const button=document.createElement('button');
 button.type='button';button.className='partCodeCopy';
 button.title='Copiar código';
 button.setAttribute('aria-label','Copiar código '+code+' de '+partLabel(part));
 button.innerHTML='<span></span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/></svg>';
 button.firstChild.textContent=code;
 button.onclick=async()=>{
  try{await navigator.clipboard.writeText(code)}
  catch{window.prompt('Copia el código del repuesto',code);return}
  const notice=byId('partCopyNotice');
  notice.textContent='Código copiado: '+code;
  clearTimeout(copyNoticeTimer);
  copyNoticeTimer=setTimeout(()=>{notice.textContent=''},1800);
 };
 return button;
}
function consumptionOption(button,part){
 let line=window.SKInventoryReference.searchResult(button,part.referenceUrl,partLabel(part));
 if(line===button){
  line=document.createElement('div');
  line.append(button);
 }
 line.classList.add('partResult');
 button.className='selectPart';
 const copy=partCodeButton(part);
 if(copy)line.append(copy);
 return line;
}
function paintPartCards(container,rows,origin,query,choose){
 container.replaceChildren(...rows.map(row=>{
  const button=document.createElement('button');
  button.type='button';
  button.append(partDescription(row,query));
  if(Array.isArray(state.incomes)){
   const quantity=document.createElement('span');quantity.className='partAvailable';
   const amount=stockFor(row,origin);
   if(container===partCards){
    const number=document.createElement('strong');
    number.textContent=amount;
    quantity.append('Existencia: ',number);
   }else quantity.textContent='Existencia: '+amount;
   button.append(quantity);
  }
  const restriction=window.SKSpareGroups.warehouseRestriction(row,'production');
  if(restriction){
   const icon=document.createElement('span');icon.className='transferProhibited';icon.textContent='⊘';icon.setAttribute('aria-hidden','true');button.append(icon);
   button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-label',partLabel(row)+' · Operación no permitida');
   button.onclick=()=>window.SKSparePicker.showTransferRestriction(partLabel(row),restriction);
  }else button.onclick=()=>{if(!saving)choose(row)};
  if(container===partCards)return consumptionOption(button,row);
  return window.SKInventoryReference.searchResult(button,row.referenceUrl,partLabel(row));
 }));
 if(!rows.length)container.textContent='No hay repuestos que coincidan.';
}
function paintParts(){
 if(partCards.hidden)return;
 const origin=fields.tipoEquipo.value+inventoryOrigin;
 paintPartCards(partCards,filterParts(partOptions(),partSearch.value),origin,partSearch.value,row=>{
  if(draft.some(line=>line.origen===origin&&line.partId===row.id)){
   status('El repuesto ya está agregado. Aumenta la cantidad en el renglón existente.');
   closeParts();paintDraft();return;
  }
  draft.push({partId:row.id,itemId:row.criterionId||'',noItem:row.numero||'',nombreRepuesto:row.nombre,cantidad:1,origen:origin,tipoEquipo:fields.tipoEquipo.value});
  partSearch.blur();
  closeParts();
  paintDraft();
 });
}
const personSearch=byId('personSearch'),responsibleOptions=byId('responsibleOptions');
setupPicker(personSearch,responsibleOptions,()=>{
 responsibleOptions.hidden=false;
 paintPeople();
},()=>{responsibleOptions.hidden=true});
function paintPeople(){
 const mechanic=session?.user.role==='mechanic';
 byId('responsiblePicker').hidden=mechanic;
 if(mechanic){fields.responsableId.value=ownPerson()||'';return}
 const people=(state.personal||[]).filter(row=>!row.deleted);
 const selected=people.find(row=>String(row.id)===fields.responsableId.value);
 if(!selected)fields.responsableId.value='';
 if(responsibleOptions.hidden)return;
 const terms=selected?[]:norm(personSearch.value).split(/\s+/);
 const matches=people.filter(row=>terms.every(term=>norm(personLabel(row)).includes(term)));
 responsibleOptions.replaceChildren(...matches.map(row=>{
  const button=document.createElement('button');
  button.type='button';
  button.textContent=personLabel(row);
  button.setAttribute('aria-pressed',String(row===selected));
  button.onclick=()=>{
   fields.responsableId.value=row.id;
   personSearch.value=personLabel(row);
   personSearch.blur();
   responsibleOptions.hidden=true;
  };
  return button;
 }));
 if(!matches.length)responsibleOptions.textContent='No se encontraron colaboradores.';
}
function paintDraft(){
 form.querySelector('[type=submit]').disabled=saving||!draft.length;
 const list=byId('draft');
 list.hidden=!draft.length;
 const parts=new Map((draft.length?catalog():[]).map(part=>[part.id,part]));
 list.replaceChildren(...draft.map((row,index)=>{
  const li=document.createElement('li'),button=document.createElement('button');
  const part=parts.get(row.partId),detail=document.createElement('div');
  const identity=document.createElement('strong'),origin=document.createElement('small');
  identity.textContent=[row.noItem,row.nombreRepuesto].filter(Boolean).join(' · ');
  origin.textContent='Inventario '+row.origen;
  identity.className='spareName';appendPartApplication(identity,part);
  const copy=partCodeButton(part);
  if(copy)origin.append(copy);
  detail.className='draftDetail';detail.append(identity,origin);
  const quantityLabel=document.createElement('label'),quantity=document.createElement('input');
  quantity.id='partQuantity'+index;quantityLabel.htmlFor=quantity.id;
  quantityLabel.innerHTML='<span>Cantidad</span><abbr title="Cantidad">Cant.</abbr>';
  quantity.type='number';quantity.min='1';quantity.step='1';quantity.required=true;
  quantity.value=row.cantidad;
  const stepper=document.createElement('div'),down=document.createElement('button'),up=document.createElement('button');
  const quantityField=document.createElement('div'),quantityButtons=document.createElement('div');
  stepper.className='quantityStepper';
  quantityField.className='quantityField';
  quantityButtons.className='quantityButtons';
  down.type=up.type='button';
  down.textContent='▼';up.textContent='▲';
  down.setAttribute('aria-label','Disminuir cantidad de '+row.nombreRepuesto);
  up.setAttribute('aria-label','Aumentar cantidad de '+row.nombreRepuesto);
  const updateQuantity=()=>{
   if(quantity.value!==''&&Number(quantity.value)<1)quantity.value='1';
   row.cantidad=quantity.value;
   down.disabled=Number(quantity.value)<=1;
  };
  const step=delta=>{
   if(saving)return;
   const current=Math.floor(Number(quantity.value));
   quantity.value=Math.min(Number.MAX_SAFE_INTEGER,Math.max(1,current+delta));
   updateQuantity();
  };
  down.onclick=()=>step(-1);up.onclick=()=>step(1);
  quantity.oninput=updateQuantity;
  updateQuantity();
  quantityField.append(quantityLabel,quantity);
  quantityButtons.append(down,up);
  stepper.append(quantityField,quantityButtons);
  button.type='button';button.className='removePart';button.textContent='×';button.setAttribute('aria-label','Retirar '+row.nombreRepuesto);
  button.onclick=()=>{if(!saving){draft.splice(index,1);paintDraft()}};
  li.append(detail,stepper,button);return li;
 }));
}
function availableForConsumption(asset,actor){
 return actor?.principal===true||!consumptionRetirement(asset);
}
function consumptionRetirement(asset){
 const retired=/dad[oa](?:\/[oa])? de baja|retirad[oa]|desechad[oa]/;
 if(retired.test(norm(asset.estado)))return asset.estado;
 return retired.test(norm(asset.ubicacion))?'Dado/a de baja':'';
}
function pickerValue(value){
 const text=String(value??'').trim();
 return /^(?:[.·…—–-]+|no aplica|no registra|desconocid[oa])$/i.test(text)?'':text;
}
const machineNumberOrder=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
const machineOrder=window.SKAssetSort.create();
function machineCells(row){
 const identity=window.SKAssetFields.canonical(row),rules=window.SKAssetRules;
 const family=/^(YT|Columnas?)[.\s-]*(\d+)?$/i.exec(pickerValue(row.clase));
 const clase=family?family[1]:pickerValue(row.clase);
 const model=(pickerValue(row.modelo)||family?.[2]||'').replace(/^(?:yt|columnas?)[.\s-]*(?=\d)/i,'');
 const column=rules.isColumn(clase),custody=rules.custody(row);
 return {
  clase,model:[model,column&&row.largo&&row.largo+' ft'].filter(Boolean).join(' · '),
  manufacturer:pickerValue(row.fabricante||row.marcaComercial),
  mark:pickerValue(identity.marcaActual)||pickerValue(row.marcaInterna)||pickerValue(row.nuevaMarca),
  markNumber:pickerValue(identity.numeroMarcaActual||row.marcaNumero),
  serial:column&&!rules.isExternalAsset(row)?'':pickerValue(rules.searchSerial(row.serial)),
  mine:pickerValue(custody.owner),initial:pickerValue(custody.initial),location:custody.location,
  state:consumptionRetirement(row)||pickerValue(row.estado),
  responsible:pickerValue(row.nombreResponsable)||(pickerValue(row.documentoResponsable)?'Doc. '+pickerValue(row.documentoResponsable):''),
  observations:rules.observations(row)
 };
}
function machinesForType(){
 return (state.assets||[]).filter(row=>!row.deleted&&norm(row.clase).startsWith(norm(fields.tipoEquipo.value)));
}
function selectedMachine(){
 return machinesForType().find(row=>String(row.id)===fields.assetId.value&&availableForConsumption(row,session?.user));
}
function filterMachines(){
 const machines=machinesForType(),rules=window.SKAssetRules;
 const query=window.SKAssetSearch.query(machineOptions.hidden?'':machineSearch.value,{ignoreClassNumber:true});
 const rows=machines.map(asset=>{
  const values=machineCells(asset),external=rules.isExternalAsset(asset);
  // Conservar la búsqueda por nombres compactos, por ejemplo YT28, sin indexar el consecutivo.
  const detail=query.extra(asset,[...Object.values(values),values.clase+values.model,external?'externo externa externos externas transitorio':''].join(' '));
  return {asset,external,detail,values:{number:rules.classNumberValue(asset),...values}};
 });
 const columns=Object.entries({number:'#',clase:'Clase',model:'Modelo',manufacturer:'Fabricante',mark:'Marca',
  markNumber:'N.º de marca',serial:'Serial',mine:'Mina propietaria',initial:'Asignada a',location:'Ubicación',state:'Estado',responsible:'Responsable',observations:'Observaciones'})
  .filter(([key])=>['number','clase','mine','initial','location','observations'].includes(key)||rows.some(row=>row.values[key]));
 const hits=rows.filter(row=>row.detail!==null);
 machineOptions.classList.toggle('ytSheet',hits.length>0);
 machineOptions.style.setProperty('--machine-columns',columns.length);
 hits.sort((a,b)=>{
  const left=a.values,right=b.values;
  return Number(a.external)-Number(b.external)||Number(!left.number)-Number(!right.number)||
   machineNumberOrder.compare(left.number,right.number)||machineNumberOrder.compare(right.model,left.model)||
   machineNumberOrder.compare(left.serial,right.serial)||machineNumberOrder.compare(left.mark,right.mark);
 });
 machineOrder.columns(columns);
 const ordered=machineOrder.order(hits,row=>row.values,row=>row.external);
 const buttons=ordered.map(({asset,values,external,detail})=>{
  const button=document.createElement('button');
  button.type='button';
  button.className='ytSheetRow'+(consumptionRetirement(asset)?' retiredAsset':'');
  button.innerHTML=columns.map(([key])=>{
   const content=key==='number'?window.SKAssetSearch.escape(values[key]):query.html(values[key]);
   const owner=key==='mine'&&external;
   return '<span>'+(owner?'<span class="assetExternalMine">'+content+'</span>':content)+'</span>';
  }).join('');
  if(detail)button.title=detail;
  button.setAttribute('aria-pressed',String(String(asset.id)===fields.assetId.value));
  button.onclick=()=>{
   machineOptions.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
   button.setAttribute('aria-pressed','true');
   if(!availableForConsumption(asset,session?.user)){
    fields.assetId.value='';selectedMachineLabel='';return;
   }
   fields.assetId.value=asset.id;selectedMachineLabel=labelAsset(asset);
   machineSearch.blur();closeMachine();
  };
  return button;
 });
 if(buttons.length){
  const header=document.createElement('div');
  header.className='ytSheetRow ytSheetHead';
  header.innerHTML=columns.map(([key])=>'<span>'+machineOrder.heading(key)+'</span>').join('');
  buttons.unshift(header);
 }
 machineOptions.replaceChildren(...buttons);
 machinePicker.querySelector('.assetSortBar')?.remove();
 if(buttons.length&&!machineOptions.hidden){
  machineOptions.insertAdjacentHTML('beforebegin',machineOrder.bar());
  machineOrder.bind(machinePicker,filterMachines);
 }
 const count=byId('machineSearchEmpty');
 count.textContent=rules.assetCount(hits.length);count.hidden=machineOptions.hidden;
}
machineSearch.oninput=filterMachines;
function paintProductionOperator(){
 const user=session?.user;
 if(!user)return;
 const matches=row=>!row.deleted&&((user.personId&&row.id===user.personId)||String(row.documento??'').trim()===String(user.document).trim());
 const warehousePeople=window.SKProductionWarehouse?.snapshot?.catalog?.personal||[];
 const cargo=row=>String(row?.cargo||'').trim().replace(/^No informado$/i,'');
 byId('operatorName').textContent=user.name;
 byId('operatorRole').textContent=cargo((state.personal||[]).find(matches))||cargo(warehousePeople.find(matches))||
  (user.roles?.length?user.roles:[user.role]).map(role=>roleLabels[role]||role).join(' · ');
}
function paint(){
 paintProductionOperator();
 const selected=selectedMachine();
 fields.assetId.value=selected?.id??'';
 selectedMachineLabel=selected?labelAsset(selected):'';
 if(machineOptions.hidden)machineSearch.value=selectedMachineLabel;
 filterMachines();
 paintParts();paintPeople();paintDraft();
 for(const view of stockViews)if(!view.panel.hidden)paintStockView(view);
 paintStockLookup();paintCount();paintSync();
 if(!byId('productionQueries').hidden&&!byId('mechanicsWorkspace')?.hidden){
  if(!byId('incomeQueries').hidden)paintIncomeQueries();
  else if(!byId('queries').hidden)window.dispatchEvent(new Event('skweb-consumption-changed'));
  else paintConsumptionReport();
 }
}
// Revisión de registros pendientes.
function inventoryPendingRecords(snapshot=state){
 const movements=(snapshot.pending||[]).filter(row=>['initial','adjustment'].includes(row.kind)).map(row=>({type:'movement',row,rejected:row.syncRejected,error:row.syncError||''}));
 const counts=(snapshot.countQueue||[]).map(row=>({type:'count',row:{...(snapshot.inventoryCounts||[]).find(count=>count.id===row.id),...row},request:row,rejected:Boolean(snapshot.countSyncError),error:snapshot.countSyncError||''}));
 const queued=new Set(counts.map(entry=>entry.row.id));
 const drafts=(snapshot.inventoryCounts||[]).filter(row=>row.status!=='closed'&&!queued.has(row.id)).map(row=>({type:'draft',row,rejected:false,error:({draft:'BORRADOR SINCRONIZADO',submitted:'PENDIENTE DE REVISIÓN',returned:'DEVUELTO PARA CORRECCIÓN'})[row.status]||'REQUIERE REVISIÓN'}));
 return [...movements,...counts,...drafts];
}
function discardInventoryPending(current,entry){
 if(entry.type==='movement'){
  const found=(current.pending||[]).find(row=>row.id===entry.row.id);
  if(!found?.syncRejected||!window.SKProductionSync.samePendingRow(found,entry.row))throw new Error('El registro cambió. Revisa los pendientes.');
  return {...current,pending:current.pending.filter(row=>row.id!==found.id)};
 }
 const found=(current.countQueue||[]).find(row=>row.id===entry.row.id);
 if(!current.countSyncError||JSON.stringify(found)!==JSON.stringify(entry.request))throw new Error('El conteo cambió. Revisa los pendientes.');
 return {...current,countQueue:current.countQueue.filter(row=>row.id!==found.id),countSyncError:''};
}
function paintInventoryPending(){
 const box=byId('inventoryPendingReview'),entries=inventoryPendingRecords();
 box.hidden=!entries.length;
 byId('inventoryPendingSummary').textContent='INVENTARIOS POR REVISAR ('+entries.length+')';
 byId('inventoryPendingRows').replaceChildren(...entries.map(entry=>{
  const row=entry.row,count=entry.type!=='movement',part=catalog().find(item=>item.id===row.partId||item.criterionId===row.partId);
  const values=[count?'Conteo':row.kind==='initial'?'Saldo de apertura':'Ajuste',row.origen||row.origin||'—',displayDate(row.fechaISO||row.date),part?partLabel(part):row.partId||row.id,count?(row.values?.length||0)+' elementos':row.cantidad,entry.error||'PENDIENTE DE CONFIRMACIÓN'];
  const tr=document.createElement('tr');
  for(const value of values){const td=document.createElement('td');td.textContent=value;tr.append(td)}
  const actions=document.createElement('td');
  if(entry.rejected&&session?.user.role==='admin'){
   const button=document.createElement('button');button.type='button';button.textContent='DESCARTAR';
   button.onclick=async()=>{
    const active=session;
    if(!active||!confirm('¿Descartar este registro rechazado del equipo? Revisa o exporta sus datos antes de continuar.'))return;
    button.disabled=true;
    try{
     if(sync.promise)await sync.promise;
     if(session!==active)return;
     const fresh=await changeState(active.user.document,current=>discardInventoryPending(current,entry));
     if(session===active){state=fresh;paint();}
    }catch(error){if(session===active){status(error.message);paintSync();}}
   };
   actions.append(button);
  }
  tr.append(actions);return tr;
 }));
}
byId('exportInventoryPending').onclick=()=>{
 const entries=inventoryPendingRecords();if(!entries.length)return;
 const data={exportedAt:new Date().toISOString(),document:session?.user.document,pending:entries.filter(entry=>entry.type==='movement').map(entry=>entry.row),countQueue:entries.filter(entry=>entry.type==='count').map(entry=>entry.request),inventoryCounts:state.inventoryCounts||[]};
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='Inventarios_pendientes_'+today()+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
function paintProductionSyncHeader(){
 const warehouse=window.SKProductionWarehouse,summary=window.SKProductionSync.pendingSummary(state);
 const sources=[];
 if(!warehouse||session&&warehouse.permits(session.user,'mechanic')){
  sources.push({name:'Mecánica',...summary,at:state.lastFetchedAt||state.lastSyncAt,confirmed:state.lastSyncAt,busy:syncing,failed:syncFailed});
 }
 if(warehouse&&session&&warehouse.permits(session.user,'warehouse'))sources.push(warehouse.syncSummary());
 const count=sources.reduce((n,source)=>n+source.total,0),rejected=sources.reduce((n,source)=>n+source.rejected,0);
 const busy=sources.some(source=>source.busy),failed=sources.some(source=>source.failed);
 const missing=sources.filter(source=>!source.confirmed).map(source=>source.name);
 const complete=sources.length>0&&!busy&&!failed&&!count&&!missing.length;
 const label=busy?'Sincronizando':'Sincronizar',badge=byId('pendingBadge'),button=byId('sync');
 button.disabled=busy;
 button.classList.toggle('isSyncing',busy);
 byId('syncLabel').textContent=label;
 badge.className='pendingBadge'+(failed||rejected?' error':complete?' synced':'');
 badge.textContent=count?String(count):busy?'↻':failed?'!':complete?'✓':'0';
 const pendingLabel=count?(count-rejected)+' por enviar'+(rejected?' · '+rejected+' requieren revisión':''):'';
 const note=[busy?'Sincronizando…':failed&&!count?'Error de sincronización':'',pendingLabel].filter(Boolean).join(' · ')
  ||(complete?'Todos los registros confirmados.':missing.length?'Falta sincronizar '+missing.join(' y ')+'.':'Sin sincronizar');
 byId('headerSyncNote').textContent=note;
 badge.title=note;
 badge.setAttribute('aria-label',badge.title);
 const times=sources.map(source=>Date.parse(source.at)).filter(Number.isFinite);
 const date=new Date(Math.max(...times));
 const lastSync=byId('headerLastSync'),timeZone='America/Bogota';
 if(!times.length)lastSync.textContent='SIN SINCRONIZAR';
 else if(sources.length===1&&sources[0].name==='Bodega'){
  lastSync.textContent='Sinc. '+date.toLocaleString('es-CO',{timeZone,day:'2-digit',month:'2-digit',hour:'numeric',minute:'2-digit'});
 }else{
  lastSync.textContent=(count?'Datos: ':'Sinc. ')+date.toLocaleDateString('es-CO',{timeZone,day:'2-digit',month:'2-digit',year:'numeric'})+' '+date.toLocaleTimeString('es-CO',{timeZone,hour:'numeric',minute:'2-digit'});
 }
 byId('refreshOfflineData').disabled=busy;
}
function paintSync(){
 paintInventoryPending();
 const summary=window.SKProductionSync.pendingSummary(state);
 if(state.lastSyncAt&&!syncing&&!syncFailed&&!summary.total){
  const feedback=byId('status');
  if(feedback.hasAttribute('data-sync-feedback'))status('');
  for(const node of [feedback,...document.querySelectorAll('#mechanicsWorkspace [data-stock-status]')]){
   const text=node.textContent.replace(/ · PENDIENTES? DE SINCRONIZAR\.$/,'.');
   if(text!==node.textContent)node.textContent=text;
  }
 }
 const review=byId('reviewIncomeConflicts');
 review.hidden=!summary.incomeRejected||session?.user.role!=='admin';
 review.textContent='REVISAR CAMBIOS RECHAZADOS ('+summary.incomeRejected+')';
 paintProductionSyncHeader();paintOfflineEntry();
}
let syncRequested=false,syncTimer=0,retryAfter=0,lastSyncAttempt=0;
function scheduleSync(delay=1500){
 clearTimeout(syncTimer);
 if(!session||!navigator.onLine||!canSync())return;
 syncTimer=setTimeout(()=>sync(),Math.max(delay,retryAfter-Date.now()));
}
async function sync(mechanicsOnly=false){
 if(sync.promise){
  const active=session,owner=sync.owner;syncRequested=true;
  const result=await sync.promise;
  return session===active&&active&&(owner!==active||mechanicsOnly&&!sync.mechanicsOnly)?sync(mechanicsOnly):result;
 }
 clearTimeout(syncTimer);
 const active=session,task=performSync(mechanicsOnly);sync.promise=task;sync.owner=active;sync.mechanicsOnly=mechanicsOnly;
 try{return await task;}
 finally{
  if(sync.promise===task)sync.promise=null;
  if(session===active&&session&&(syncFailed||syncRequested)){
   retryAfter=syncFailed?Date.now()+60000:0;
   if((state.pending||[]).some(row=>!row.syncRejected)||(state.countQueue||[]).length||(state.incomeChanges||[]).some(row=>!row.syncRejected)||syncRequested)scheduleSync(300);
  }else retryAfter=0;
 }
}
async function performSync(mechanicsOnly=false){
 if(!session||!sessionPolicy.check())return {ok:false,error:'Inicia sesión para sincronizar.'};
 if(!navigator.onLine){syncFailed=true;syncConnectionFailed=true;paintSync();return {ok:false,error:'Sin conexión. Los registros siguen guardados.'};}
 if(!canSync()){syncFailed=true;paintSync();const error='Inicia sesión con internet para renovar la sincronización. Tus registros siguen guardados.';status(error,true);return {ok:false,error};}
 if(mechanicsOnly&&!window.SKProductionWarehouse?.permits(session.user,'mechanic'))return {ok:false};
 if(!mechanicsOnly&&window.SKProductionWarehouse&&(window.SKProductionWarehouse.module==='warehouse'||!window.SKProductionWarehouse.permits(session.user,'mechanic')))return window.SKProductionWarehouse.sync();
 const warehouse=window.SKProductionWarehouse;
 const syncBoth=!mechanicsOnly&&warehouse&&!warehouse.module&&warehouse.permits(session.user,'warehouse');
 const active=session,document=active.user.document;let syncError='',countAttempted=false,again;
 syncing=true;syncFailed=false;syncConnectionFailed=false;lastSyncAttempt=Date.now();paintSync();
 try{
  do{
   syncRequested=false;
   const local=await changeState(document),pending=window.SKProductionSync.selectPending(local),incomeChanges=window.SKProductionSync.selectIncomeChanges(local);
   const nextCount=(local.countQueue||[])[0];
   // El cierre se envía después de confirmar las fechas de apertura pendientes de ese inventario.
   const closingOrigin=nextCount?.action==='approve'&&(local.inventoryCounts||[]).find(row=>row.id===nextCount.id)?.origin;
   const waitingForOpening=closingOrigin&&(local.pending||[]).some(row=>row.editOpeningDate&&row.origen===closingOrigin);
   const inventoryRequest=countAttempted||waitingForOpening?undefined:nextCount;
   countAttempted=Boolean(inventoryRequest)||countAttempted;
   // Un servidor antiguo ignora los lotes que requieren una capacidad nueva.
   let movements={pending};
   if(pending.some(row=>row.editOpeningDate))movements={pending:[],datedOpeningBatch:pending};
   else if(pending.some(row=>row.kind==='adjustment'))movements={pending:[],checkedPending:pending};
   const result=await api('productionSync',{token:active.token,syncProtocol:window.SKProductionSync.protocol,...movements,inventoryRequest,incomeChanges,warehouseV1:true,operationalHistoryV1:true});
   const received=movements.datedOpeningBatch&&!result.openingDateV1?[]:pending;
   const fresh=await changeState(document,current=>window.SKProductionSync.reconcile(result,received,current,inventoryRequest,incomeChanges));
   if(session===active){
    state=fresh;
    if(Array.isArray(result.productionRoles))session.user.roles=result.productionRoles;
    if(typeof result.sessionPrincipal==='boolean')session.user.principal=result.sessionPrincipal;
    try{localStorage.setItem(sessionKey,JSON.stringify(session));}catch{}
    syncFailed=Boolean(fresh.pending.length||fresh.countQueue.length||fresh.incomeChanges.length);
    if(!syncFailed)sessionPolicy.synced(active.token);
    syncError=fresh.pending.find(row=>row.syncError)?.syncError||fresh.incomeChanges.find(row=>row.syncError)?.syncError||fresh.countSyncError||'';
    const summary=window.SKProductionSync.pendingSummary(fresh);
    if(syncFailed)status(summary.rejected?
     'Datos actualizados · '+summary.waiting+' por enviar · '+summary.rejected+' requieren revisión. '+(summary.incomeRejected?'Abre REVISAR CAMBIOS RECHAZADOS para ver el motivo y conservar la versión central.':syncError):
     'Sincronización parcial · '+summary.waiting+' pendiente(s). '+syncError,true);
    paint();
   }
   const sentIds=new Set(received.map(row=>row.id));
   const readyToClose=waitingForOpening&&!fresh.pending.some(row=>row.editOpeningDate&&row.origen===closingOrigin);
   again=syncRequested||readyToClose||window.SKProductionSync.selectPending(fresh).some(row=>!sentIds.has(row.id))||window.SKProductionSync.selectIncomeChanges(fresh).some(row=>!incomeChanges.some(sent=>sent.id===row.id));
  }while(session===active&&navigator.onLine&&again);
 }catch(error){
  syncError=error.message;
  if(error.centralResponse&&/revocada|sesión no válida|inicia sesión|no tiene acceso operativo|(?:cuenta|equipo) ya no tiene acceso/i.test(error.message)){
   deviceAccess.revokeToken(active.token);
   if(session===active){byId('logout').click();byId('accessStatus').textContent=error.message+'. Los registros pendientes siguen guardados.';}
  }
  if(session===active){syncFailed=true;syncConnectionFailed=error.connectionFailure===true;status(error.message,true);}
  console.error('Sincronización de Producción:',error);
 }finally{syncing=false;paintSync();}
 const mechanicResult={ok:!syncFailed,error:syncError};
 if(syncBoth&&session===active&&warehouse.permits(active.user,'warehouse')){
  const warehouseResult=await warehouse.sync();
  if(!warehouseResult.ok)return warehouseResult;
 }
 return mechanicResult;
}
function resumeSync(){
 if(!document.hidden&&!sync.promise&&Date.now()-lastSyncAttempt>=30000)scheduleSync(300);
}
window.addEventListener('online',()=>scheduleSync(300));
window.addEventListener('focus',resumeSync);window.addEventListener('pageshow',resumeSync);
document.addEventListener('visibilitychange',resumeSync);
setInterval(()=>{if(!document.hidden&&!sync.promise)scheduleSync(0);},300000);
function showConsumptionView(button){
 if(button?.hidden)return;
 mechanicMenu.hidden=Boolean(button);
 for(const option of mechanicButtons){
  const selected=option===button;
  byId(option.getAttribute('aria-controls')).hidden=!selected;
  option.setAttribute('aria-pressed',String(selected));
 }
 const title=byId('mechanicTitle');
 title.textContent=button?button.textContent.replace(/^\s*[+−]\s*/,'').trim():'MECÁNICA';
 const stockView=stockViews.find(view=>view.button===button);
 if(stockView)paintStockView(stockView);
 if(button===byId('showStockLookup'))paintStockLookup();
 if(button===byId('showCountHistory'))paintCount();
 if(button===byId('showConsumptionQueries'))showQueryType();
 window.SKProductionWarehouse?.paintNavigation?.();
 if(button)title.focus();
}
let productionHistoryService,incomeQuerySnapshot,consumptionHistorySequence=0;
const productionHistoryEnabled=()=>state.historyState?.version===1||state.capabilities?.operationalHistoryV1===true;
function productionHistory(){
 if(!window.SKHistoryQuery)throw new Error('Actualiza la aplicación para consultar el historial.');
 return productionHistoryService||(productionHistoryService=window.SKHistoryQuery.create({request:({action,...payload})=>api(action,payload),session:()=>session,
  version:()=>state.historyState?.epoch||0,warehouse:'produccion',sessionScope:'production'}));
}
function productionHistoryNotice(node,entry,query,redraw){
 node.hidden=false;node.textContent=entry.status==='error'?entry.error:'Consultando historial…';
 if(entry.status==='error')node.append(incomeAction('REINTENTAR',()=>{productionHistory().load(query,{force:true}).catch(()=>{});redraw();}));
}
function productionHistoryData(query,node,redraw){
 if(!productionHistoryEnabled())return state;
 let entry;try{entry=productionHistory().view(query,redraw)}catch(error){entry={status:'error',error:error.message}}
 if(entry.status!=='ready'){productionHistoryNotice(node,entry,query,redraw);return null;}
 return window.SKHistoryQuery.merge(state,entry.rows);
}
async function productionConsumptionQuery(){
 if(!productionHistoryEnabled())return window.SKConsumptionReports.consumptionMovements(state);
 const sequence=++consumptionHistorySequence;
 const container=byId('queries');let note=byId('consumptionHistoryStatus');
 if(!note){note=document.createElement('p');note.id='consumptionHistoryStatus';note.setAttribute('role','status');container.prepend(note);}
 const query={series:['consumptions'],from:byId('cqFrom')?readDate(byId('cqFrom')):'',to:byId('cqTo')?readDate(byId('cqTo')):today()};
 const buttons=['cqExport','cqPdf'].map(byId).filter(Boolean);buttons.forEach(button=>button.disabled=true);
 note.hidden=false;note.textContent='Consultando historial…';
 const active=session;
 try{
  const entries=await productionHistory().load(query);
  if(session!==active||sequence!==consumptionHistorySequence)return [];
  note.hidden=true;buttons.forEach(button=>button.disabled=false);
  return window.SKConsumptionReports.consumptionMovements(window.SKHistoryQuery.merge(state,entries));
 }catch(error){
  if(session===active&&sequence===consumptionHistorySequence)productionHistoryNotice(note,{status:'error',error:error.message},query,()=>window.dispatchEvent(new Event('skweb-consumption-changed')));
  return [];
 }
}
function incomeEditable(row){
 if(!row||row._historyConfirmed===false||row.syncRejected||row.syncError||row.bridgePending||row.pending||row.syncState==='pending'||row.status==='rejected'||row.kind!=='income'||row.sourceDeliveryId||row.sourceWarehouseMovementId||session?.user.role!=='admin')return false;
 const latest=(state.inventoryLatest||[]).filter(x=>x.origin===row.origen&&x.status==='closed').sort((a,b)=>b.date.localeCompare(a.date))[0];
 return !latest||row.fechaISO>latest.date||row.fechaISO===latest.date&&(row.recordedAt||row.createdAt)>latest.closedAt;
}
function incomeAction(label,callback,disabled=false){
 const button=document.createElement('button');button.type='button';button.textContent=label;button.disabled=disabled;button.onclick=callback;return button;
}
function incomeRowCells(values){
 const tr=document.createElement('tr');for(const value of values){const td=document.createElement('td');td.textContent=value??'—';tr.append(td);}return tr;
}
function paintIncomeQueries(){
 const notice=byId('incomeQueryStatus'),admin=session?.user.role==='admin';
 const from=byId('incomeHistoryFrom'),to=byId('incomeHistoryTo');
 if(from&&!from.value){const day=new Date(today()+'T12:00:00Z');day.setUTCDate(day.getUTCDate()-29);from.value=day.toISOString().slice(0,10);to.value=today();}
 const query={series:['incomes'],from:from?.value||'',to:to?.value||today()};
 if(query.from&&query.to&&query.from>query.to){notice.hidden=false;notice.textContent='Revisa el rango de fechas.';byId('incomeQueryRows').replaceChildren();return;}
 let source=productionHistoryData(query,notice,paintIncomeQueries);
 if(!source){byId('incomeQueryRows').replaceChildren();return;}
 if(admin&&productionHistoryEnabled()){
  const first=new Date(today()+'T12:00:00Z');first.setUTCDate(first.getUTCDate()-30);
  const changes=productionHistoryData({series:['incomeHistory'],from:first.toISOString().slice(0,10),to:today()},notice,paintIncomeQueries);
  if(!changes){byId('incomeQueryRows').replaceChildren();return;}
  source={...source,incomeHistory:changes.incomeHistory};
 }
 incomeQuerySnapshot=source;
 const rows=incomeMovements(source).filter(row=>row.kind==='income'&&!row.deleted&&(!query.from||row.fechaISO>=query.from)&&(!query.to||row.fechaISO<=query.to)).sort((a,b)=>String(b.fechaISO).localeCompare(String(a.fechaISO))||String(b.createdAt||'').localeCompare(String(a.createdAt||''))),parts=catalog();
 notice.textContent=!Array.isArray(state.incomes)?'Sincroniza para cargar los ingresos.':'Aún no hay ingresos registrados.';notice.hidden=rows.length>0;
 byId('incomeQueryRows').replaceChildren(...rows.map(row=>{
  const part=parts.find(part=>partMatches(row,part,row.origen)),tr=incomeRowCells([displayDate(row.fechaISO),window.SKMovementTime.recordHour(row)||'—',part?partLabel(part):row.partId,row.origen,row.cantidad]),actions=document.createElement('td');
  const pending=(state.incomeChanges||[]).some(op=>op.incomeId===row.id)||(state.pending||[]).some(op=>op.id===row.id);
  if(admin){
   const disabled=saving||pending||!incomeEditable(row);
   actions.append(incomeAction('EDITAR',()=>openIncomeEditor(row),disabled),incomeAction('ELIMINAR',()=>deleteIncome(row),disabled));
   if(pending)actions.append(document.createTextNode(' PENDIENTE'));
   else if(!incomeEditable(row))actions.append(document.createTextNode(row._historyConfirmed===false?' SIN CONFIRMAR':' INVENTARIO CERRADO'));
  }else actions.textContent=row._historyConfirmed===false?'SIN CONFIRMAR':'—';
  tr.append(actions);return tr;
 }));
 byId('incomeChangeLog').hidden=!admin;
 if(!admin)return;
 byId('incomeChangeAvailability').hidden=state.incomeChangesV1===true;
 const rejected=(state.incomeChanges||[]).filter(op=>op.syncRejected);
 byId('incomeConflictNotice').hidden=!rejected.length;
 const discard=byId('discardRejectedIncomeChanges');
 discard.hidden=!rejected.length;discard.disabled=saving;
 discard.textContent='CONSERVAR VERSIÓN CENTRAL Y RETIRAR '+rejected.length+' CAMBIO(S) RECHAZADO(S)';
 const history=(source.incomeHistory||[]).filter(entry=>Date.now()-Date.parse(entry.at)<=30*86400000).slice().sort((a,b)=>String(b.at).localeCompare(String(a.at)));
 byId('incomeChangeRows').replaceChildren(...history.map(entry=>{
  if(entry._historyConfirmed===false||!entry.before||!entry.after)return incomeRowCells(['—',entry.incomeId||entry.id,'—','—','—','—','SIN CONFIRMAR']);
  const current=(source.incomes||[]).find(row=>row.id===entry.incomeId)||history.find(row=>row.incomeId===entry.incomeId)?.after,part=parts.find(part=>partMatches(entry.before,part,entry.before.origen));
  const show=row=>(row.deleted?'ELIMINADO':row.cantidad)+' · '+displayDate(row.fechaISO);
  const tr=incomeRowCells([entry.operation?.recordedAt?new Date(entry.operation.recordedAt).toLocaleString('es-CO',{timeZone:'America/Bogota'}):'—',part?partLabel(part):entry.before.partId,entry.before.origen,({edit:'Edición',delete:'Eliminación',revert:'Reversión'})[entry.action],show(entry.before),show(entry.after)]),action=document.createElement('td');
  if(entry._historyConfirmed!==false&&entry.action!=='revert'&&!entry.revertedBy&&current?.revision===entry.id&&incomeEditable(current))action.append(incomeAction('REVERTIR',()=>revertIncome(entry),saving||(state.incomeChanges||[]).some(op=>op.incomeId===entry.incomeId)));
  else action.textContent=entry.revertedBy?'REVERTIDO':entry.action==='revert'?'RESTAURADO':'CAMBIO POSTERIOR O CIERRE';
  tr.append(action);return tr;
 }));
 byId('incomeChangePending').replaceChildren(...(state.incomeChanges||[]).map(op=>{
  const p=document.createElement('p');p.textContent=({edit:'Edición',delete:'Eliminación',revert:'Reversión'})[op.action]+' · '+(op.label||op.incomeId)+' · '+(op.syncError||'GUARDADO EN ESTE EQUIPO · PENDIENTE DE SINCRONIZAR.');
  if(op.syncRejected){
   const central=(state.incomes||[]).find(row=>row.id===op.incomeId),details=document.createElement('span');
   const describe=row=>!row?'No disponible':(row.deleted?'ELIMINADO':row.cantidad+' unidades')+' · '+displayDate(row.fechaISO);
   details.textContent=' Base central: '+describe(central)+'. Cambio solicitado: '+describe(op.after)+'. ';
   p.append(details);
  }
  if(op.syncRejected)p.append(incomeAction('RETIRAR CAMBIO RECHAZADO',()=>discardIncomeChange(op),saving));return p;
 }));
}
function openIncomeEditor(row){
 const dialog=byId('incomeEditDialog'),form=byId('incomeEditForm');
 dialog.incomeRow={...row};form.elements.cantidad.value=row.cantidad;form.elements.fechaISO.value=displayDate(row.fechaISO);
 byId('incomeEditLabel').textContent=row.origen+' · '+(catalog().find(part=>partMatches(row,part,row.origen))?.nombre||row.partId);
 byId('incomeEditError').textContent='';dialog.showModal();
}
async function queueIncomeChange(row,action,values,historyId){
 const active=session;if(!active||active.user.role!=='admin'||saving)return false;
 if(!incomeEditable(row)){status('El ingreso no está disponible para modificación. Sincroniza y vuelve a consultar.');return false;}
 saving=true;
 try{
  const operation={id:crypto.randomUUID(),recordedAt:new Date().toISOString(),incomeId:row.id,baseRevision:row.revision||'original',action,...(historyId?{historyId}:{}),...(action==='edit'?{cantidad:values.cantidad,fechaISO:values.fechaISO}:{}),before:{partId:row.partId,origen:row.origen,cantidad:row.cantidad,fechaISO:row.fechaISO,deleted:!!row.deleted,revision:row.revision||'original'},after:values,label:row.origen+' · '+(catalog().find(part=>partMatches(row,part,row.origen))?.nombre||row.partId)};
  const fresh=await changeState(active.user.document,current=>{
   const stored=(current.incomes||[]).find(x=>x.id===row.id);
   if(stored&&(stored.kind!=='income'||(stored.revision||'original')!==operation.baseRevision)||!stored&&(!productionHistoryEnabled()||row.kind!=='income'))throw new Error('El ingreso cambió. Revisa la versión actual.');
   if((current.incomeChanges||[]).some(op=>op.incomeId===row.id)||(current.pending||[]).some(op=>op.id===row.id))throw new Error('Sincroniza el cambio pendiente antes de modificar este ingreso.');
   return {...current,incomeChanges:[...(current.incomeChanges||[]),operation]};
  });
  if(session===active){state=fresh;status('CAMBIO GUARDADO EN ESTE EQUIPO · PENDIENTE DE SINCRONIZAR.');scheduleSync(300);}return true;
 }catch(error){if(session===active){status(error.message);byId('incomeEditError').textContent=error.message;}return false;}
 finally{saving=false;if(session===active)paint();}
}
async function deleteIncome(row){
 if(!confirm('Borrar este registro afectará el Saldo esperado en el módulo Inventario.\n\n'+row.origen+' · '+row.cantidad+' unidades · '+displayDate(row.fechaISO)+'\nPodrás recuperarlo durante 30 días en el registro temporal.\n\n¿Confirmas la eliminación?'))return;
 await queueIncomeChange(row,'delete',{cantidad:row.cantidad,fechaISO:row.fechaISO,deleted:true});
}
async function revertIncome(entry){
 if(entry._historyConfirmed===false){status('El cambio no está confirmado. Sincroniza y vuelve a consultar.');return;}
 let row=(state.incomes||[]).find(row=>row.id===entry.incomeId);
 if(!row&&productionHistoryEnabled())try{const entries=await productionHistory().load({series:['incomes'],id:entry.incomeId},{force:true});row=window.SKHistoryQuery.merge({incomes:[]},entries).incomes.find(item=>item.id===entry.incomeId);}catch(error){status(error.message);return;}
 if(row?.revision!==entry.id){status('El ingreso tiene otro cambio vigente. Vuelve a consultar.');return;}
 if(!row||!confirm('Revertir este cambio restaurará el registro anterior y recalculará el Saldo esperado en Inventario. ¿Deseas continuar?'))return;
 await queueIncomeChange(row,'revert',{cantidad:entry.before.cantidad,fechaISO:entry.before.fechaISO,deleted:Boolean(entry.before.deleted)},entry.id);
}
async function discardIncomeChange(op){
 await discardRejectedIncomeChanges([op]);
}
async function discardRejectedIncomeChanges(reviewed=(state.incomeChanges||[]).filter(op=>op.syncRejected)){
 const active=session;
 if(!active||active.user.role!=='admin'||saving||!reviewed.length)return;
 if(!confirm('Se retirarán '+reviewed.length+' cambio(s) rechazado(s) de este equipo y se conservará la versión confirmada en la base central.\n\nLos ingresos, consumos y demás registros por enviar se conservarán. Después podrás registrar una nueva corrección si hace falta.\n\n¿Continuar?'))return;
 saving=true;
 try{
  if(sync.promise)await sync.promise;if(session!==active)return;
  let removed=0;
  const fresh=await changeState(active.user.document,current=>{
   const next=window.SKProductionSync.discardRejectedIncomeChanges(current,reviewed);
   removed=(current.incomeChanges||[]).length-next.incomeChanges.length;return next;
  });
  if(session===active){state=fresh;status(removed+' cambio(s) rechazado(s) retirado(s). Se conserva la versión central.');scheduleSync(300);}
 }catch(error){if(session===active)status(error.message);}
 finally{saving=false;if(session===active)paint();}
}
byId('discardRejectedIncomeChanges').onclick=()=>discardRejectedIncomeChanges();
byId('reviewIncomeConflicts').onclick=()=>{
 showConsumptionView(byId('showConsumptionQueries'));
 if(byId('productionQueries').hidden)return;
 showQueryType('incomeQueries');
 byId('incomeChangeLog').scrollIntoView({block:'start'});
 byId('incomeChangeLog').focus({preventScroll:true});
};
byId('incomeEditCancel').onclick=()=>byId('incomeEditDialog').close();
byId('incomeEditForm').onsubmit=async event=>{
 event.preventDefault();const edit=event.currentTarget,row=byId('incomeEditDialog').incomeRow;
 if(saving||!row||!byId('incomeEditDialog').open)return;
 const cantidad=Number(edit.elements.cantidad.value),fechaISO=readDate(edit.elements.fechaISO);
 if(!Number.isSafeInteger(cantidad)||cantidad<1||!fechaISO||fechaISO>today()){byId('incomeEditError').textContent='Escribe una cantidad entera mayor que cero y una fecha válida hasta hoy.';return;}
 if(!confirm('Editar este registro afectará la cantidad en el módulo Inventario, en la columna Saldo esperado.\n\nCantidad: '+row.cantidad+' → '+cantidad+'\nFecha: '+displayDate(row.fechaISO)+' → '+displayDate(fechaISO)+'\n\n¿Confirmas la edición?'))return;
 const submit=edit.querySelector('[type=submit]');submit.disabled=true;edit.inert=true;
 try{
  if(await queueIncomeChange(row,'edit',{cantidad,fechaISO,deleted:false})){
   edit.reset();byId('incomeEditDialog').incomeRow=null;byId('incomeEditDialog').close();
  }
 }finally{submit.disabled=false;edit.inert=false;}
};
function showQueryType(panel){
 const buttons=byId('productionQueries').querySelectorAll('.productionViews button');
 if(!panel)panel=Array.from(buttons).find(button=>button.getAttribute('aria-pressed')==='true')?.getAttribute('aria-controls')||'queries';
 for(const button of buttons){
  const target=button.getAttribute('aria-controls');
  button.setAttribute('aria-pressed',String(target===panel));
  byId(target).hidden=target!==panel;
 }
 byId('consumptionInventory').hidden=panel==='incomeQueries';
 window.SKProductionWarehouse?.paintNavigation?.();
 if(panel==='incomeQueries')paintIncomeQueries();
 else if(panel==='queries')window.dispatchEvent(new Event('skweb-open-queries'));
 else paintConsumptionReport();
}
function productionReportContext(){return {state,today:today(),catalog,incomeMovements,stockFor,compareParts,
 history:(range,node)=>productionHistoryData({series:['incomes','consumptions'],from:range.from,to:range.to},node,paintConsumptionReport)}}
function paintConsumptionReport(){
 window.SKConsumptionReports.render(productionReportContext());
}
const countHeaders=['FECHA DE INVENTARIO','INVENTARIO','REPUESTO','SALDO DE APERTURA','INGRESOS','CONSUMOS','SALIDAS BODEGA','SALDO ESPERADO','EXISTENCIA FÍSICA','DIFERENCIA','SALDO DE CIERRE'];
const countStatus=message=>{byId('countStatus').textContent=message};
let countReport=null,countAccount='';
function countReportRows(report){
 return report.rows.map(row=>[displayDate(report.date),report.origin,row.name,row.opening,row.incomes,row.consumptions,row.outgoings||0,row.expected,row.physical,row.difference,row.physical]);
}
const legacyCountNote=report=>report?.rows.some(row=>row.adjustments==null)?'CIERRE ANTERIOR: sus ingresos y consumos pueden incluir ajustes. Se conservan las cifras aprobadas.':'';
const countAdjustmentNote=report=>legacyCountNote(report)||'INGRESOS y CONSUMOS muestran únicamente movimientos reales.';
function paintCount(){
 if(byId('countHistoryPanel').hidden)return;
 const table=byId('countTable');
 table.caption.textContent=legacyCountNote(countReport);
 table.caption.hidden=!table.caption.textContent;
 const header=document.createElement('tr');
 for(const title of countHeaders){const th=document.createElement('th');th.scope='col';th.textContent=title;header.append(th)}
 table.tHead.replaceChildren(header);
 table.tBodies[0].replaceChildren(...(countReport?countReportRows(countReport):[]).map(values=>{
  const tr=document.createElement('tr');
  for(const value of values){const td=document.createElement('td');td.textContent=value;tr.append(td)}
  return tr;
 }));
 byId('countExcel').disabled=byId('countPdf').disabled=!countReport;
 if(countReport)countStatus('CIERRE APROBADO POR '+countReport.approvedBy);
}
async function loadCountHistory(id){
 const active=session;
 if(!active||!canSync())return;
 try{
  let result;
  if(productionHistoryEnabled()){
   const history=(state.inventoryClosures||[]).filter(row=>row.source!=='sk-web');
   const rows=id?await productionHistory().load({series:['inventoryCounts'],id}):[];
   result={ok:true,inventoryResult:{history,report:rows.find(entry=>entry.confirmed===true&&entry.row.id===id&&entry.row.status==='closed')?.row||null}};
  }else result=await api('productionSync',{token:active.token,inventoryRequest:{action:'history',id},operationalHistoryV1:true});
  if(session!==active)return;
  if(!result.inventoryResult||result.inventoryResult.error)throw new Error(result.inventoryResult?.error||'Actualiza Apps Script para consultar los cierres.');
  const {history,report}=result.inventoryResult,picker=byId('countHistory');
  picker.replaceChildren(new Option('Selecciona un cierre',''),...history.sort((a,b)=>b.date.localeCompare(a.date)).map(row=>new Option(row.origin+' · '+displayDate(row.date),row.id)));
  picker.disabled=false;picker.value=id||'';countReport=report;countStatus(history.length?'Selecciona un cierre.':'No hay inventarios cerrados.');paintCount();
 }catch(error){if(session===active)countStatus(error.message)}
}
byId('loadCountHistory').onclick=()=>loadCountHistory();
byId('countHistory').onchange=()=>loadCountHistory(byId('countHistory').value);
byId('countExcel').onclick=()=>{if(countReport)window.SKDownloadTableExcel([countHeaders,...countReportRows(countReport)],'Inventario_'+countReport.origin+'_'+countReport.date+'.xlsx')};
byId('countPdf').onclick=()=>{
 if(!countReport)return;
 const report=window.open('','_blank');
 if(!report){countStatus('Permite las ventanas emergentes para guardar el PDF.');return}
 const doc=report.document;
 doc.title='Inventario '+countReport.origin+' '+countReport.date;
 const style=doc.createElement('style');
 style.textContent='@page{size:A4 landscape;margin:10mm}body{font:12px system-ui}table{width:100%;border-collapse:collapse}th,td{border:1px solid #777;padding:6px}th{background:#e7edf1}thead{display:table-header-group}tr{break-inside:avoid}';
 doc.head.append(style);
 const title=doc.createElement('h1');title.textContent='CIERRE DE INVENTARIO FÍSICO';
 const info=doc.createElement('p');info.textContent='CONTEO: '+countReport.countedBy+' · APROBACIÓN: '+countReport.approvedBy;
 const table=doc.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody();
 for(const text of countHeaders){const th=doc.createElement('th');th.textContent=text;head.append(th)}
 for(const row of countReportRows(countReport)){const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=value}
 const note=doc.createElement('p');note.textContent=countAdjustmentNote(countReport);
 doc.body.append(title,info,note,table);report.focus();report.print();
};

byId('lookupOrigin').onchange=paintStockLookup;
byId('lookupSearch').oninput=paintStockLookup;
for(const button of mechanicButtons)button.onclick=()=>showConsumptionView(button);
byId('queryIncome').onclick=()=>showQueryType('incomeQueries');
for(const id of ['incomeHistoryFrom','incomeHistoryTo'])if(byId(id))byId(id).onchange=paintIncomeQueries;
byId('queryConsumption').onclick=()=>showQueryType('queries');
byId('consumptionInventory').onchange=()=>{
 if(!byId('queries').hidden)window.dispatchEvent(new Event('skweb-consumption-changed'));
 else paintConsumptionReport();
};
byId('querySheet').onclick=()=>showQueryType('consumptionSheet');
byId('queryDashboard').onclick=()=>showQueryType('consumptionDashboard');
byId('sheetPurchasesExcel').onclick=()=>window.SKConsumptionReports.sheet(productionReportContext(),true);
for(const field of document.querySelectorAll('.partsReport select,.partsReport input'))field.onchange=paintConsumptionReport;
function placeInstallControls(container){
 container.append(byId('installProduction'),byId('installProductionHelp'));
}
async function openWorkspace({offlineAccess=!navigator.onLine}={}){
 if(!session||!sessionPolicy.check())return;
 const active=session;
 const stored=await changeState(active.user.document);
 if(session!==active)return;
 state=stored;status('');
 byId('showCountHistory').hidden=!['admin','assistant'].includes(session.user.role);
 if(countAccount!==session.user.document){
  countAccount=session.user.document;countReport=null;countStatus('');
  byId('countHistory').replaceChildren(new Option('Selecciona un cierre',''));
  byId('countHistory').disabled=true;
 }
 placeInstallControls(document.querySelector('.productionToolbar'));
 byId('access').hidden=true;byId('productionHeader').hidden=false;byId('workspace').hidden=offlineAccess;byId('productionSync').hidden=offlineAccess;byId('offlineEntry').hidden=true;syncFailed=false;
 for(const view of stockViews){
  view.form.elements.fechaISO.value=displayDate(today());
 }
 fields.fechaISO.value=displayDate(today());manualShift=false;refreshShift();showConsumptionView();paint();
 await window.SKProductionWarehouse?.open?.();
 if(offlineAccess)showOfflineEntry();
 else if(navigator.onLine){
  await sync();
  if(session===active&&syncConnectionFailed)showOfflineEntry();
 }
}
function prepareConsumptionRows(lines,shared,snapshot,actor){
 if(!lines.length)throw new Error('Selecciona al menos un repuesto.');
 const type=shared.tipoEquipo,asset=(snapshot.assets||[]).find(row=>row.id===shared.assetId&&!row.deleted);
 if(!['YT','Columna'].includes(type)||!asset||!norm(asset.clase).startsWith(norm(type))||!availableForConsumption(asset,actor))
  throw new Error('Selecciona un equipo habilitado para registrar el consumo.');
 const responsible=(snapshot.personal||[]).find(row=>row.id===shared.responsableId&&!row.deleted);
 if(!responsible)throw new Error('Selecciona el mecánico o responsable de la reparación del listado de Personal.');
 const roles=Array.isArray(actor.roles)?actor.roles:[actor.role];
 const own=actor.personId||(snapshot.personal||[]).find(row=>String(row.documento||'').trim()===String(actor.document||''))?.id;
 if(roles.includes('mechanic')&&!roles.some(role=>['admin','assistant'].includes(role))&&responsible.id!==own)
  throw new Error('El mecánico solo puede registrar consumos a su nombre.');
 if(!/^[DTS]$/.test(shared.turno||''))throw new Error('Selecciona un turno válido.');
 const catalog=window.SKSpareCatalog.merge(snapshot.parts||[],snapshot.inventoryCriteria||[]),seen=new Set();
 return lines.map(row=>{
  const quantity=Number(row.cantidad),origin=String(row.origen||'');
  if(!Number.isSafeInteger(quantity)||quantity<1)throw new Error('Ingresa una cantidad entera mayor que cero para cada repuesto.');
  if(row.tipoEquipo!==type||!/^(?:YT|Columna)(?:28|29)$/.test(origin)||!origin.startsWith(type))
   throw new Error('Todos los repuestos deben corresponder al tipo de equipo seleccionado.');
  const part=window.SKSpareCatalog.filter(catalog,type,origin).find(part=>part.id===row.partId||part.criterionId===row.partId);
  if(part?.allowedWarehouses!==undefined&&window.SKSpareGroups.warehouseRestriction(part,'production'))throw new Error(window.SKSpareGroups.warehouseRestriction(part,'production'));
  if(!part)throw new Error('Un repuesto ya no está disponible en este inventario. Retíralo y selecciónalo de nuevo.');
  const key=origin+'|'+part.id;
  if(seen.has(key))throw new Error('El repuesto ya está agregado. Aumenta la cantidad en el renglón existente.');
  seen.add(key);
  return {...row,...shared,partId:part.id,itemId:part.criterionId||'',noItem:part.numero||'',nombreRepuesto:part.nombre,cantidad:quantity};
 });
}
form.onsubmit=async event=>{
 event.preventDefault();if(saving||!draft.length)return;
 if(!session)return status('Inicia sesión para guardar.');
 const active=session;
 saving=true;form.querySelector('[type=submit]').disabled=true;
 try{
  if(!selectedMachine())throw new Error('Selecciona un equipo habilitado para registrar el consumo.');
  if(!draft.length)throw new Error('Selecciona al menos un repuesto.');
  const lines=draft.map(row=>({...row,cantidad:Number(row.cantidad)}));
  if(lines.some(row=>!Number.isSafeInteger(row.cantidad)||row.cantidad<1))throw new Error('Ingresa una cantidad entera mayor que cero para cada repuesto.');
  if(lines.some(row=>row.tipoEquipo!==fields.tipoEquipo.value))throw new Error('Todos los repuestos deben corresponder al tipo de equipo seleccionado.');
  refreshShift();
  const shared={turno:fields.turno.value,assetId:fields.assetId.value,responsableId:fields.responsableId.value,fechaISO:readDate(fields.fechaISO),tipoEquipo:fields.tipoEquipo.value};
  if(!shared.fechaISO){fields.fechaISO.reportValidity();return}
  if(!shared.responsableId)throw new Error('Selecciona el mecánico o responsable de la reparación.');
  form.inert=true;
  const fresh=await changeState(active.user.document,current=>{
   const records=prepareConsumptionRows(lines,shared,current,active.user).map(row=>({...row,syncState:'pending',registradoPorNombre:active.user.name,registradoPor:active.user.document,registradoPorId:active.user.personId,id:crypto.randomUUID(),createdAt:new Date().toISOString()}));
   for(const row of records)window.SKRecordLimits?.check(row);
   return {...current,pending:[...(current.pending||[]),...records]};
  });
  if(session===active){
   state=fresh;draft=[];form.reset();byId('inventoryOrigin').value=inventoryOrigin;
   fields.assetId.value='';selectedMachineLabel='';closeMachine();closeParts();
   fields.responsableId.value='';personSearch.value='';responsibleOptions.hidden=true;
   fields.fechaISO.value=displayDate(today());manualShift=false;refreshShift();paint();status('CONSUMOS GUARDADOS EN ESTE EQUIPO · PENDIENTES DE SINCRONIZAR.');scheduleSync(300);}
 }catch(error){status(error.message)}
 finally{saving=false;form.inert=false;form.querySelector('[type=submit]').disabled=!draft.length}
};
function submitAccess(id,handler){
 const feedback=byId('accessStatus');
 byId(id).onsubmit=async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button'),values=Object.fromEntries(new FormData(event.currentTarget));
  if(button.disabled)return;
  button.disabled=true;feedback.textContent=id==='login'?'Verificando acceso…':'Activando acceso…';
  try{await handler(values);feedback.textContent=''}catch(error){feedback.textContent=error.message}finally{button.disabled=false}
 };
}
submitAccess('login',async values=>{
 const {document,password}=values;
 let nextSession,offlineAccess=false;
 try{
  const data=await api('productionLogin',values);
  nextSession={token:data.token,expiresAt:data.expiresAt,user:data.user};
  sessionPolicy.signedIn(nextSession.token);
  await deviceAccess.remember(document,password,nextSession);
 }catch(error){
  if(error.centralResponse){
   if(/documento o contraseña incorrectos|usuario o contraseña incorrectos|colaborador no disponible|no tiene acceso/i.test(error.message))deviceAccess.remove(document);
   throw error;
  }
  nextSession=await deviceAccess.verify(document,password);
  offlineAccess=true;
  if(nextSession&&!sessionPolicy.allows(nextSession.token))throw new Error(sessionPolicy.loginMessage);
  if(!nextSession)throw new Error(navigator.onLine?error.message:'Acceso local no disponible. Verifica la contraseña o inicia sesión con internet en este dispositivo.');
 }
 session=nextSession;
 localStorage.setItem(sessionKey,JSON.stringify(session));
 await openWorkspace({offlineAccess});byId('login').reset();
});
byId('login').querySelector('button').disabled=false;
byId('accessStatus').textContent=sessionPolicy.notice();
setInterval(refreshShift,15000);
window.addEventListener('focus',refreshShift);
byId('logout').onclick=()=>closeSession(false);
function closeSession(forced,message=''){
 if(!forced)sessionPolicy.signedOut?.();
 window.SKProductionWarehouse?.close?.();
 countAccount='';countReport=null;
 fields.responsableId.value='';personSearch.value='';responsibleOptions.hidden=true;
 placeInstallControls(byId('installBeforeLogin'));
 try{if(JSON.parse(localStorage.getItem(sessionKey)||'null')?.token===session?.token)localStorage.removeItem(sessionKey);}catch{localStorage.removeItem(sessionKey);}
 session=null;state={};draft=[];fields.assetId.value='';closeParts();closeMachine();
 byId('offlineEntry').hidden=true;byId('workspace').hidden=true;byId('productionHeader').hidden=true;byId('productionSync').hidden=true;byId('access').hidden=false;status('Sesión cerrada.');byId('accessStatus').textContent=message;
}
byId('sync').onclick=()=>{retryAfter=0;sync();};
for(const radio of fields.tipoEquipo)radio.onchange=()=>{
 byId('machineSearch').value='';
 paint();
};
partSearch.oninput=openParts;personSearch.oninput=()=>{fields.responsableId.value='';paintPeople()};
function syncAge(lastSyncAt,now=Date.now()){
 const stamp=Date.parse(lastSyncAt);
 if(!Number.isFinite(stamp))return 'SIN SINCRONIZACIONES GUARDADAS';
 const elapsed=now-stamp;
 if(elapsed < -60000)return 'REVISA LA FECHA Y HORA DEL DISPOSITIVO';
 const minutes=Math.max(0,Math.floor(elapsed/60000));
 if(minutes<1)return 'Hace menos de un minuto';
 if(minutes<60)return 'Hace '+minutes+(minutes===1?' minuto':' minutos');
 const hours=Math.floor(minutes/60);
 if(hours<24)return 'Hace '+hours+(hours===1?' hora':' horas');
 const days=Math.floor(hours/24),remaining=hours%24;
 return 'Hace '+days+(days===1?' día':' días')+(remaining?' y '+remaining+(remaining===1?' hora':' horas'):'');
}
function paintOfflineEntry(){
 if(byId('offlineEntry').hidden)return;
 const lastSyncAt=window.SKProductionWarehouse?.module==='warehouse'?window.SKProductionWarehouse.snapshot.syncedAt:state.lastSyncAt;
 const stamp=Date.parse(lastSyncAt),date=new Date(stamp),valid=Number.isFinite(stamp);
 byId('offlineLastSync').textContent=valid?date.toLocaleString('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'AÚN NO SE HA SINCRONIZADO';
 byId('offlineDataAge').textContent=syncAge(lastSyncAt);
 byId('offlineSyncAdvice').textContent=valid?
  'La ventana offline dura hasta 36 horas desde el último ingreso confirmado o sincronización completa. Para enviar pendientes, necesitas conexión y una sesión central vigente.':
  'La ventana offline dura hasta 36 horas desde el último ingreso confirmado, pero aún falta descargar los datos. Conéctate e inicia sesión para completar la primera sincronización.';
}
function showOfflineEntry(){
 if(!session)return;
 byId('workspace').hidden=true;byId('productionSync').hidden=true;
 byId('status').textContent='';
 byId('offlineEntry').hidden=false;byId('offlineEntryStatus').textContent='';
 paintOfflineEntry();byId('offlineEntryTitle').focus();
}
byId('continueOffline').onclick=()=>{
 if(!session)return;
 byId('offlineEntry').hidden=true;byId('workspace').hidden=false;byId('productionSync').hidden=false;
 paint();
 const module=window.SKProductionWarehouse?.module;
 if(module===undefined||module==='mechanic')byId('mechanicTitle').focus();
 else byId(module==='warehouse'?'warehousePanel':'productionModuleHome')?.querySelector('button:not([hidden])')?.focus();
};
byId('refreshOfflineData').onclick=async event=>{
 const active=session,button=event.currentTarget,feedback=byId('offlineEntryStatus');
 if(!active)return;
 if(syncing){feedback.textContent='Actualizando los datos…';return;}
 if(!navigator.onLine){feedback.textContent='Todavía no hay conexión. Puedes continuar con los datos guardados.';paintOfflineEntry();return;}
 if(!canSync()){
  byId('logout').click();
  byId('login').elements.document.value=active.user.username||active.user.document;
  byId('accessStatus').textContent='Inicia sesión con conexión para renovar el acceso y obtener datos recientes.';
  byId('login').elements.document.dispatchEvent(new Event('input'));byId('login').elements.document.focus();return;
 }
 button.disabled=true;feedback.textContent='Actualizando los datos…';
 try{
  const result=await sync();
  if(session!==active)return;
  if(syncFailed||result?.ok===false){feedback.textContent=result?.error||byId('status').textContent||'No se pudo actualizar. Puedes continuar con los datos guardados.';paintOfflineEntry();}
  else byId('continueOffline').click();
 }finally{button.disabled=false}
};
window.addEventListener('focus',paintOfflineEntry);
window.addEventListener('online',paintOfflineEntry);
setInterval(paintOfflineEntry,60000);
function redirectLegacyInvitation(){
 const hash=new URLSearchParams(location.hash.slice(1));
 if(!hash.has('invitation'))return false;
 byId('access').hidden=true;
 const url=new URL('../crear-acceso.html?app=production',location.href);
 url.hash='invite='+encodeURIComponent(hash.get('invitation'));
 location.replace(url.href);
 return true;
}
window.addEventListener('hashchange',redirectLegacyInvitation);
if(!redirectLegacyInvitation()){
 if(document.readyState!=='complete')document.addEventListener('DOMContentLoaded',()=>openWorkspace().catch(error=>status(error.message)),{once:true});
 else openWorkspace().catch(error=>status(error.message));
}
const workerRegistration=navigator.serviceWorker?.register('sw.js',{updateViaCache:'none'})
 .catch(error=>console.error(error));

for(const date of [fields.fechaISO,incomeForm.elements.fechaISO]){
 date.addEventListener('input',()=>{date.dataset.updateEdited='1'});
}
function hasMechanicDraft(){
 const income=incomeForm.elements;
 const dateChanged=input=>input.dataset.updateEdited==='1'&&input.value!==displayDate(today());
 return Boolean(draft.length||fields.assetId.value||manualShift||dateChanged(fields.fechaISO)||
  session?.user.role!=='mechanic'&&fields.responsableId.value||income.cantidad.value||income.partId.value||
  income.search.value.trim()||dateChanged(income.fechaISO)||byId('incomeEditDialog').open);
}
function mechanicQueueSize(local){
 return (local.pending?.length||0)+(local.countQueue?.length||0)+(local.incomeChanges?.length||0);
}
async function prepareProductionUpdate(){
 const active=session,warehouse=window.SKProductionWarehouse;
 if(!active||!warehouse?.prepareUpdate)return false;
 try{
  while(saving&&session===active)await new Promise(resolve=>setTimeout(resolve,40));
  if(sync.promise)await sync.promise;
  if(session!==active||hasMechanicDraft())return false;
  const account=active.user.document;
  let remaining=mechanicQueueSize(await changeState(account));
  while(remaining&&session===active&&warehouse.permits(active.user,'mechanic')&&canSync()&&navigator.onLine){
   await sync(true);
   if(session!==active)return false;
   const count=mechanicQueueSize(await changeState(account));
   if(count>=remaining)break;
   remaining=count;
  }
  if(session!==active||!await warehouse.prepareUpdate(active))return false;
  const revision=changeState.revision,warehouseRevision=warehouse.updateRevision;
  const [final,warehouseReady]=await Promise.all([changeState(account),warehouse.prepareUpdate(active,false)]);
  return warehouseReady&&!warehouse.updateBusy&&warehouseRevision===warehouse.updateRevision&&session===active&&revision===changeState.revision&&
   !saving&&!sync.promise&&!hasMechanicDraft()&&!mechanicQueueSize(final);
 }catch{return false}
}
window.SKPrepareUpdate=prepareProductionUpdate;

byId('updateProduction').onclick=async event=>{
 const button=event.currentTarget;
 const active=session;
 button.disabled=true;
 button.setAttribute('aria-busy','true');
 const postponed=()=>status('Actualización aplazada. Revisa los registros pendientes y termina los formularios abiertos.');
 try{
  status('Comprobando los registros de Mecánica y Bodega…');
  if(!await window.SKPrepareUpdate()||session!==active)return postponed();
  status('Buscando la versión más reciente de Producción…');
  const url=new URL(location.href);
  url.searchParams.set('_appUpdate',Date.now());
  const response=await fetch(url,{cache:'no-store'});
  if(!response.ok)throw new Error('No se pudo abrir Producción.');
  const registration=await workerRegistration;
  await registration?.update();
  if(session!==active||!await window.SKPrepareUpdate()||session!==active)return postponed();
  if(!await window.SKEntry.activateUpdate(registration)||session!==active)return postponed();
  location.replace(url.href);
 }catch{
  status('No se pudo actualizar Producción. Revisa la conexión y vuelve a intentarlo.');
 }finally{
  button.disabled=false;button.removeAttribute('aria-busy');
 }
};
