(()=>{
  'use strict';
  let localSaveTask=null,activeSyncDone=null,updatePreparation=null,appReady=false,collaboratorRevisionApi='',lastSyncAttempt=Date.now(),syncRenderPending=false;
  const $=selector=>document.querySelector(selector),api=()=>window.SK_SYNC_CONFIG?.apiUrl||'',uuid=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`,nativeAlert=window.alert.bind(window);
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
        refresh(token, session) { const rows = read(); for (const row of Object.values(rows))
            if (row.session?.token === token) {
                row.session = session;
                row.confirmedAt = new Date().toISOString();
            } write(rows); },
        remove(username) { const rows = read(); delete rows[id(username)]; write(rows); },
        revokeToken(token) { const rows = read(); for (const name of Object.keys(rows))
            if (rows[name].session?.token === token)
                delete rows[name]; write(rows); }
    };
}

const deviceAccess=createDeviceAccess('sk-plaza');
  let token=sessionStorage.getItem('skPlazaToken')||'',user=JSON.parse(sessionStorage.getItem('skPlazaUser')||'null'),data={},deliveryMode='assignment',warehouseId='production',deliveryDraft=[],incomeDraft=[],incomeAssetItemId='',currentView='home',navigationRoute='home',syncRunning=false,syncQueued=false,retryTimer=0,retryAttempts=0,deliverySaving=false,incomeSaving=false,pendingDeliveryAfterCollaborator=false;
  const sessionPolicy=window.SKEntry.sessionPolicy('plaza',()=>token,()=>logout());
  if(token)sessionPolicy.check();else if(sessionPolicy.notice())$('#loginStatus').textContent=sessionPolicy.notice();
  async function post(body){
    if(!api())throw new Error('El servicio central todavía no está configurado.');
    const controller=new AbortController();let timeout;
    const expired=new Promise((_,reject)=>{timeout=setTimeout(()=>{reject(new Error('La base central tardó demasiado en responder. Los pendientes se conservan y se reintentará automáticamente.'));controller.abort()},45000)});
    try{
      const exchange=(async()=>{
        const response=await fetch(api(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body),redirect:'follow',signal:controller.signal,cache:'no-store',credentials:'omit'});
        const text=await response.text();let result;
        try{result=JSON.parse(text)}catch{throw new Error('El servicio central devolvió una respuesta incompleta. Se reintentará automáticamente.')}
        if(!response.ok)throw new Error(result.error||`El servicio respondió ${response.status}`);
        if(!result.ok){if(window.SKEntry.rejected(result.error))sessionPolicy.reject(body.token);throw new Error(result.error||'Solicitud rechazada');}return result;
      })();
      return await Promise.race([exchange,expired]);
    }finally{clearTimeout(timeout)}
  }
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const norm=value=>String(value||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  let historyService;
  const historyQueries=new Map(),historyEnabled=()=>data.historyState?.version===1||data.capabilities?.operationalHistoryV1===true;
  const historyVersion=()=>[data.historyState?.epoch||0,data.updatedAt||''].join('|');
  const historyOwner=()=>token+'|'+historyVersion();
  function plazaHistory(){
    if(!window.SKHistoryQuery)throw new Error('Actualiza la aplicación para consultar el historial.');
    return historyService||(historyService=window.SKHistoryQuery.create({request:post,session:()=>token,version:historyVersion,warehouse:'plaza',sessionScope:'plaza',
      relatedIds:entry=>['blendingIncomes','blendingDeliveries'].includes(entry.series)?[entry.row.reversalOf,entry.row.reversalMovementId]:[]}));
  }
  function plazaQueryData(name){
    const entry=historyQueries.get(name);
    return entry?.owner===historyOwner()?window.SKHistoryQuery.merge(data,entry.rows):data;
  }
  function plazaHistoryData(query,node,redraw,name='query',allowLocal=false){
    if(!historyEnabled()){node.hidden=true;return data;}
    let entry;try{entry=plazaHistory().view(query,redraw)}catch(error){entry={status:'error',error:error.message}}
    if(entry.status!=='ready'){
      const local=allowLocal&&token&&!/no autorizad|sin permiso|no (?:tiene|tienes) acceso|sesión (?:no válida|venci)|inicia sesión/i.test(entry.error||'');
      node.hidden=false;
      node.textContent=(local?'Se muestran los registros guardados en este dispositivo. ':'')+
        (entry.status==='error'?entry.error:'Consultando historial…');
      if(entry.status==='error'){
        const retry=document.createElement('button');retry.type='button';retry.textContent='REINTENTAR';
        retry.onclick=()=>{plazaHistory().load(query,{force:true}).catch(()=>{});redraw();};node.append(retry);
      }
      historyQueries.delete(name);
      return local?data:null;
    }
    node.hidden=true;historyQueries.set(name,{owner:historyOwner(),rows:entry.rows});
    return window.SKHistoryQuery.merge(data,entry.rows);
  }
  function recentHistoryData(kind,showLocal=false){
    const query={series:[kind==='income'?'blendingIncomes':'blendingDeliveries'],from:$('#'+kind+'DateFrom')?.value||'',to:$('#'+kind+'DateTo')?.value||''};
    const count=$('#'+(kind==='income'?'recentIncomesCount':'recentDeliveriesCount'));
    let note=$('#'+kind+'ArchiveStatus');
    if(!note){note=document.createElement('p');note.id=kind+'ArchiveStatus';note.setAttribute('role','status');count.before(note);}
    if(query.from&&query.to&&query.from>query.to){note.hidden=true;return data;}
    const result=plazaHistoryData(query,note,renderRecentQueries,'recent-'+kind,showLocal);
    for(const suffix of ['Excel','Pdf']){const button=$('#export'+(kind==='income'?'Incomes':'Deliveries')+suffix);if(button)button.disabled=!note.hidden;}
    return result;
  }
  function authMessage(message){const text=String(message||'').trim();if(/contraseña incorrecta|pin incorrecto/i.test(text))return 'Contraseña incorrecta';if(/usuario no habilitado/i.test(text))return 'Usuario no habilitado para Plaza Blending';if(/documento y (contraseña|pin).*obligatorios/i.test(text))return 'Documento y contraseña son obligatorios';if(/servicio central|base central|conectar/i.test(text))return 'El servicio central no está disponible en este momento. Intenta nuevamente.';return text.replace(/\bPIN\b/gi,'contraseña')||'No fue posible iniciar sesión.'}
  const itemName=item=>String(item?.name||item?.nombre||item?.element||item?.elemento||item?.CI_ELEMENTO||item?.ciElemento||item?.itemName||'').trim();
  const itemRecordName=item=>window.SKSpareGroups?.recordName(item)||itemName(item);
  const itemAliases=item=>window.SKSpareGroups.aliases(item);
  const itemSearchLabel=item=>[itemName(item)||'Elemento',...itemAliases(item)].join(' · ');
  const assetNumber=asset=>String(asset.numeroClase||asset.numeroYT||asset.orden||'').trim();
  function options(rows,label){return '<option value="">Seleccionar…</option>'+rows.filter(row=>!row.deleted).map(row=>`<option value="${esc(row.id)}">${esc(label(row))}</option>`).join('')}
  function isRetired(asset){return window.SKAssetHistory.isRetired(asset)}
  function isFixedItem(item){const value=item?.isFixedAsset??item?.esActivoFijo??item?.fixedAsset??item?.CI_ES_A_FIJO;return value===true||['true','si','sí','1','yes'].includes(norm(value))}
  function isEppDeliveryItem(item){return item?.isEpp===true&&!isFixedItem(item)}
  function replacementApplies(item,row={}){return isEppDeliveryItem(item)&&!row.assetId&&norm(row.deliveryType)!=='prestamo'}
  const replacementAnswers={yes:true,no:false,first:'first-delivery'};
  const validReplacement=value=>value===true||value===false||value==='first-delivery';
  const externalAssetDestination='A cargo de ARIS MINING';
  function deliveryItems(){return(data.inventoryCriteria||[]).filter(item=>!item.deleted&&item.active!==false).sort((a,b)=>{const group=item=>item?.isEpp===true?0:isFixedItem(item)?2:1;return group(a)-group(b)||itemName(a).localeCompare(itemName(b),'es',{numeric:true,sensitivity:'base'})})}
  function permitsLoan(item){return item&&!isEppDeliveryItem(item)&&!item.deleted&&item.active!==false&&[true,'true','si','sí','1','yes'].includes(typeof item.allowLoan==='string'?norm(item.allowLoan):item.allowLoan)}
  const satellites={desmin:{label:'DESMIN',location:'Bodega DESMIN',route:'desminTransfer'},obras:{label:'Sostenimiento',location:'Bodega Sostenimiento',route:'obrasTransfer'},selectivos:{label:'Selectivos',location:'Bodega Selectivos',route:'selectivosTransfer'}};
  const warehouseDestination=()=>satellites[warehouseId]?.location||'Producción';
  const warehouseLabel=()=>satellites[warehouseId]?.label||'Producción';
  const warehouseForRoute=route=>Object.keys(satellites).find(id=>satellites[id].route===route);
  function allowsWarehouseItem(item,target){
    return Boolean(item)&&!window.SKSpareGroups.transferRestriction(item,{satellite:Boolean(satellites[target]),source:'plaza',destination:target});
  }
  function allowsDeliveryItem(item){
    if(item?.allowedWarehouses!==undefined&&window.SKSpareGroups.warehouseRestriction(item,'plaza'))return false;
    if(deliveryMode!=='warehouse'&&window.SKSpareGroups.isChainsawChain(item))return false;
    if(deliveryMode==='loan')return permitsLoan(item);
    if(deliveryMode==='warehouse')return allowsWarehouseItem(item,warehouseId);
    return item&&!isFixedItem(item);
  }
  function deliveryCatalog(){return deliveryItems().filter(allowsDeliveryItem)}
  function deliveryPickerItems(){
    if(deliveryMode==='warehouse')return deliveryItems().filter(item=>item.id&&item.id!=='SYSTEM-FORM-OPTIONS-V1'&&item.recordType!=='formOptions');
    if(deliveryMode==='loan')return deliveryItems().filter(item=>permitsLoan(item)&&!window.SKSpareGroups.isChainsawChain(item));
    return deliveryItems().filter(item=>item.id&&item.id!=='SYSTEM-FORM-OPTIONS-V1'&&
      item.recordType!=='formOptions'&&!window.SKSpareGroups.isChainsawChain(item));
  }
  const exitRouteList=new Intl.ListFormat('es',{type:'disjunction'});
  function deliveryItemInfo(item){
    if(deliveryMode!=='assignment'||!isFixedItem(item))return '';
    const routes=[];
    if(permitsLoan(item))routes.push('«Préstamos → Prestar elementos»');
    if(allowsWarehouseItem(item,'production')){
      const route=allowsWarehouseItem(item,'desmin')?'Traslado a bodegas':'Traslado a bodegas → Producción';
      routes.push('«'+route+'»');
    }
    if(!/auto[\s-]*r{1,2}escatador/.test(norm(itemName(item))))routes.push('«Fuera de mina»');
    const message='Este elemento es un activo fijo.';
    return routes.length?message+' Para registrar su salida, usa '+exitRouteList.format(routes)+'.':message+' En Entregas solo se puede consultar.';
  }
  function findItem(id){return(data.inventoryCriteria||[]).find(item=>item.id===id)||deliveryItems().find(item=>item.id===id)}
  function plazaAssetProjection(original,snapshot=data,projection){
    if(!projection){
      const usable={...snapshot};
      for(const name of ['novelties','blendingIncomes','blendingDeliveries'])usable[name]=(snapshot[name]||[]).filter(row=>row&&movementUsable(row));
      projection=window.SKAssetHistory.project(original,usable);
    }
    const marker=original.warehouseLastMovement,markedAt=marker&&marker.location===original.ubicacion?Date.parse(marker.at)||0:0;
    const legacyAt=original.syncState!=='pending'&&Object.keys(original).some(key=>/MovementRevision$/.test(key)&&Number(original[key])>0)?Date.parse(original.updatedAt)||0:0;
    const lastConfirmed=projection.events.find(event=>!event.pending&&!event.reversed&&!event.raw.historyOnly)?.epoch||0;
    const warehouseAt=markedAt||(legacyAt>lastConfirmed?legacyAt:0);
    if(!warehouseAt)return projection;
    const current={...original};
    // Un puente anterior puede conservar el responsable de Plaza aunque el activo ya esté entregado en otra bodega.
    if(!markedAt&&/^(?:produccion|desmin|obras civiles|sostenimiento|selectivos)\s*·\s*/.test(norm(current.ubicacion))){
      Object.assign(current,{asignadaId:'',nombreResponsable:'',documentoResponsable:'',areaAsignada:''});
      delete current.areaAsignadaRevision;
    }
    const later=projection.events.filter(event=>event.epoch>warehouseAt&&!event.reversed&&!event.raw.historyOnly);
    if(!later.length)return {asset:current,assigned:null,events:projection.events};
    const scoped={personal:snapshot.personal,novelties:[],blendingIncomes:[],blendingDeliveries:[]};
    for(const event of later)scoped[event.source].push(event.raw);
    return window.SKAssetHistory.project(current,scoped);
  }
  function assetDeliveryBlockReason(asset,options={},projected){
    if(!asset||asset.deleted)return 'El activo ya no está disponible.';
    if(!movementUsable(asset))return 'La ficha está pendiente de confirmación. Sincroniza Plaza Blending y revisa el resultado.';
    if(asset.syncState==='pending'&&(data.blendingIncomes||[]).some(row=>row.assetId===asset.id&&row.syncState==='pending'&&!row.deleted&&!movementUsable(row)))
      return 'El ingreso requiere revisión. Sincroniza y confirma la ubicación antes de la salida.';
    const current=projected||plazaAssetProjection(asset).asset;
    const allowRetired=user?.principal===true;
    if(isRetired(current)&&!allowRetired)return 'Dado de baja · Solo consulta.';
    if(window.SKAssetHistory.isLost(current))return 'Extravío registrado. Si el activo fue recuperado, registra su recepción en Ingresos.';
    if(asset.requiresWarehouseIncome===true){
      const repairExit=options?.allowNonOperational===true&&norm(current.estado)==='en reparacion';
      const requiredAt=Date.parse(asset.warehouseIncomeRequiredAt)||0;
      const received=(data.blendingIncomes||[]).some(row=>row.assetId===asset.id&&row.syncState==='pending'&&
        !row.deleted&&!row.reversed&&!row.reversado&&!row.reversedAt&&!row.reversalOf&&norm(row.movementType)!=='reversion'&&
        !row.syncRejected&&!row.syncError&&!row.bridgePending&&row.status!=='rejected'&&row._historyConfirmed!==false&&
        Date.parse(row.createdAt)>requiredAt&&norm(row.receivedState)==='operativo/a'&&row.paraReparacion!==true&&norm(row.incomeType)!=='reparacion');
      if(!received&&!repairExit){
        const incident={loss:'al extravío',repair:'al registro de reparación',external:'a la salida fuera de mina'}[asset.warehouseIncomeReason];
        return incident?'Falta confirmar un ingreso posterior '+incident+'. Revisa ese movimiento en el historial.':
          'La base central indica que este activo requiere ingreso. Revisa el último movimiento de su ficha.';
      }
    }
    // La ficha proyectada muestra «Desechado/a» al dar de baja. Solo un ingreso real acredita Plaza.
    const location=allowRetired&&isRetired(current)&&isRetired(asset)?asset.ubicacion:current.ubicacion;
    if(window.SKAssetHistory.availableInWarehouse(current,location,{...options,allowRetired}))return '';
    if(window.SKAssetHistory.isPlazaLocation(location))return 'El estado «'+current.estado+'» impide esta salida.';
    const recorded=String(location||'').trim();
    return recorded?'La ubicación registrada para movimientos es «'+recorded+'». Revisa la ficha antes de registrar la salida.':
      'La ficha no tiene registrada una ubicación física para la salida. Revisa la última novedad.';
  }
  function assetAvailableForDelivery(asset,options={}){
    return !assetDeliveryBlockReason(asset,options);
  }
  function availableAssets(item){const className=norm(itemName(item)),reserved=new Set(deliveryDraft.map(row=>row.assetId).filter(Boolean));return(data.assets||[]).filter(asset=>norm(asset.clase)===className&&!reserved.has(asset.id)&&assetAvailableForDelivery(asset)).sort((a,b)=>(Number(assetNumber(a))||Number.MAX_SAFE_INTEGER)-(Number(assetNumber(b))||Number.MAX_SAFE_INTEGER)||assetNumber(a).localeCompare(assetNumber(b),'es',{numeric:true})||(a.serial||'').localeCompare(b.serial||'','es',{numeric:true}))}
  function movementLocation(row){
    if(!row.assetId||!row.destination||(!row.minaActual&&!row.areaActual))return window.SKAssetRules.displayLocation(row.destination);
    // Mostrar el destino del movimiento aunque la ficha haya cambiado después.
    return window.SKAssetRules.custody({ubicacion:row.destination,minaActual:row.minaActual,areaActual:row.areaActual}).location;
  }
  function movementAssetLabel(row){return window.SKAssetRules.movementLabel(row,data.assets||[],assetLabel)}
  function assetLabel(asset){const heading=window.SKAssetRules?.equipmentHeading?.(asset)||asset.clase;if(window.SKAssetRules?.isColumn(asset))return window.SKAssetRules.columnLabel(asset,heading);return[heading,assetNumber(asset)&&`# ${assetNumber(asset)}`,asset.marcaActual||asset.marcaInterna||asset.marcaAnterior,(window.SKAssetRules?.searchSerial(asset.serial)??asset.serial)?`Serial ${asset.serial}`:'',asset.minaOrigen&&`Origen: ${asset.minaOrigen}`].filter(Boolean).join(' · ')}
  function assetSelectionLabel(asset){
    const clean=value=>/^no aplica$/i.test(String(value??'').trim())?'':String(value??'').trim();
    const newMark=[asset.nuevaMarca,asset.marcaActual,asset.marcaInterna].map(clean).find(value=>/^(?:[a-z]{3}|[a-z]-[a-z]{2})$/i.test(value));
    const usesPreviousMark=/^(?:yt(?:\b|\d)|columnas?\b|autorrescatador(?:es)?\b)/i.test(clean(asset.clase));
    const previousMark=usesPreviousMark?[asset.marcaPrevia,asset.marcaAnterior,asset.numeroMarcaActual,asset.marcaActual,asset.marcaInterna].map(clean).find(Boolean):'';
    const heading=window.SKAssetRules?.equipmentHeading?.(asset);
    return[heading,clean(asset.fabricante||asset.marcaComercial),window.SKAssetRules.isColumn(asset)?'':window.SKAssetRules.searchSerial(asset.serial),newMark||previousMark,heading?'':clean(asset.modelo)].filter(Boolean).join(' · ')||'Sin datos de identificación';
  }
  function deliveryPickerRows(item,query){
    const key=norm(itemName(item));
    const rows=assetPickerRows((data.assets||[]).filter(asset=>asset&&!asset.deleted&&norm(asset.clase)===key),query);
    const reserved=new Set(deliveryDraft.map(row=>row.assetId));
    const allowed=new Set();
    for(const {original,asset} of rows){
      if(original.id&&!reserved.has(original.id)&&!assetDeliveryBlockReason(original,{},asset))allowed.add(original.id);
    }
    return {rows,allowed};
  }
  function setupDeliveryAssetSearch(){
    const form=$('#deliveryForm'),field=$('#deliveryAssetField'),select=$('#deliveryAssetId');
    if(!field||field._refreshAssetSearch)return;
    const input=document.createElement('input'),menu=document.createElement('div');
    field.classList.add('itemSearchField');
    input.id='deliveryAssetSearch';input.type='search';input.className='itemSearchInput';input.autocomplete='off';input.placeholder='Buscar por marca, serial, modelo, mina u observaciones…';
    input.setAttribute('aria-label','Buscar y seleccionar el activo específico');input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls','deliveryAssetOptions');input.setAttribute('aria-expanded','false');
    menu.id='deliveryAssetSearchMenu';menu.className='itemSearchMenu';menu.hidden=true;
    select.hidden=true;select.required=false;field.insertBefore(input,select);field.append(menu);
    const warning=document.createElement('p');
    warning.className='permission';warning.hidden=true;warning.setAttribute('role','status');
    warning.style.cssText='margin:8px 0;color:#7a350d;background:#fff2d9;white-space:pre-wrap';
    const testNotice=document.createElement('small');testNotice.textContent='Prueba';testNotice.hidden=true;
    field.append(testNotice,warning);
    let editing=false,typing=false,lastItemId='',visibleRows=[],matchCount=0,activeIndex=-1;
    const close=()=>{menu.hidden=true;field.classList.remove('isOpen');input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');activeIndex=-1};
    const draw=()=>{
      if(input.disabled)return close();
      const item=findItem(form.elements.itemId.value),query=assetQueryMatcher(input.value);
      const {rows,allowed}=deliveryPickerRows(item,query);
      visibleRows=[];matchCount=rows.length;activeIndex=-1;input.removeAttribute('aria-activedescendant');
      renderAssetPicker(menu,rows,query,draw,(asset,row)=>{
        if(!allowed.has(asset.id)){
          if(isRetired(row.asset))return {attributes:'data-preview-retired="'+esc(asset.id)+'" role="option" aria-disabled="true"',message:'Dado de baja · Solo consulta'};
          const location=row.values.location||'Sin ubicación registrada';
          const message=deliveryDraft.some(entry=>entry.assetId===asset.id)?'Ya agregado a esta entrega':
            window.SKAssetHistory.isLost(row.asset)?'Extravío · Registra primero su ingreso en Plaza Blending.':
            asset.requiresWarehouseIncome===true?'Solo consulta · Requiere ingreso · '+location:'Solo consulta · '+location;
          return {attributes:'role="option" disabled aria-disabled="true"',message};
        }
        const index=visibleRows.push(asset)-1;
        return {attributes:'role="option" tabindex="-1" id="deliveryAssetOption-'+index+'" data-asset-id="'+esc(asset.id)+'" aria-selected="'+(asset.id===select.value)+'"'};
      },'No hay activos que coincidan con la búsqueda.',allowed.size);
      menu.hidden=false;field.classList.add('isOpen');input.setAttribute('aria-expanded','true');
    };
    const refresh=()=>{
      const item=findItem(form.elements.itemId.value),fixed=isFixedItem(item),changed=lastItemId!==form.elements.itemId.value;
      lastItemId=form.elements.itemId.value;select.required=false;input.disabled=!fixed;input.required=fixed;
      if(!fixed||changed){editing=false;input.value='';close()}
      const asset=fixed?availableAssets(item).find(row=>row.id===select.value):null;
      if(asset){input.value=assetSelectionLabel(asset);editing=false}else if(!editing)input.value='';
      const damaged=asset&&window.SKAssetHistory.damaged(asset);
      const note=damaged?window.SKAssetHistory.latestIncomeNote(asset,data):'';
      testNotice.hidden=asset?.isTestAsset!==true;
      warning.hidden=!damaged;
      warning.textContent=damaged?'Estado del activo: '+asset.estado+'.'+(note?'\nObservación del ingreso: '+note:''):'';
      input.setCustomValidity(fixed&&!asset?'Selecciona un activo de la lista.':'');
      if(!menu.hidden)draw();
    };
    const choose=id=>{
      if(deliveryDraft.some(row=>row.assetId===id)){showDuplicateDeliveryItem({assetId:id});return}
      const item=findItem(form.elements.itemId.value),asset=availableAssets(item).find(row=>row.id===id);
      if(!asset){refresh();draw();return}
      if(!Array.from(select.options).some(option=>option.value===id))select.add(new Option(assetSelectionLabel(asset),id));
      select.value=id;editing=false;select.dispatchEvent(new Event('change',{bubbles:true}));if(form.dataset.assetStep!=='selected')input.focus();close();
    };
    input.addEventListener('focus',()=>{if(select.value)input.select();draw()});input.addEventListener('click',draw);
    input.addEventListener('input',()=>{editing=true;select.value='';typing=true;try{select.dispatchEvent(new Event('change',{bubbles:true}))}finally{typing=false}draw()});
    select.addEventListener('change',()=>{if(!typing)editing=false;refresh();if(!typing)close()});
    input.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();close();return}
      if(event.key==='Tab'){if(form.dataset.assetStep!=='search')close();return}
      if(event.key==='Enter'&&!menu.hidden){event.preventDefault();if(activeIndex>=0)choose(visibleRows[activeIndex].id);else if(matchCount===1&&visibleRows.length===1)choose(visibleRows[0].id);return}
      if(!['ArrowDown','ArrowUp'].includes(event.key))return;
      event.preventDefault();const opening=menu.hidden;if(opening)draw();if(!visibleRows.length)return;
      activeIndex=opening||activeIndex<0?(event.key==='ArrowDown'?0:visibleRows.length-1):(activeIndex+(event.key==='ArrowDown'?1:-1)+visibleRows.length)%visibleRows.length;
      menu.querySelectorAll('[data-asset-id]').forEach((button,index)=>{button.dataset.active=String(index===activeIndex)});
      const button=menu.querySelector(`#deliveryAssetOption-${activeIndex}`);input.setAttribute('aria-activedescendant',button.id);button.scrollIntoView({block:'nearest'});
    });
    menu.addEventListener('click',event=>{
      const preview=event.target.closest('[data-preview-retired]');
      if(preview){preview.focus();return}
      const button=event.target.closest('[data-asset-id]');if(button)choose(button.dataset.assetId)
    });
    document.addEventListener('click',event=>{if(form.dataset.assetStep!=='search'&&!field.contains(event.target))close()});
    field._openAssetSearch=draw;field._refreshAssetSearch=refresh;refresh();
  }
  function injectItemSearchStyle(){if(document.querySelector('#itemSearchStyle'))return;const style=document.createElement('style');style.id='itemSearchStyle';style.textContent='.itemSearchField{position:relative}.itemSearchBalance{font-weight:600;letter-spacing:normal}.itemSearchField>select[hidden]{display:none}.itemSearchMenu{position:absolute;z-index:30;left:0;right:0;top:100%;max-height:360px;overflow:auto;margin-top:4px;padding:5px;background:#fff;border:1px solid #b9c6d1;border-radius:9px;box-shadow:0 12px 28px rgba(23,61,89,.18)}.itemSearchMenu[hidden]{display:none}.itemSearchMenu button:not([data-sort-key]){display:grid;width:100%;grid-template-columns:minmax(0,1fr) auto;gap:3px 12px;padding:11px 12px;border-radius:7px;background:#fff;color:#21344b;text-align:left;font-weight:600}.itemSearchMenu button:hover,.itemSearchMenu button:focus{background:#eaf1f6}.itemSearchMenu button:disabled{opacity:.72;cursor:not-allowed;background:#fff7f7}.itemSearchNames{display:grid;gap:2px;min-width:0}.itemSearchNames strong{font-size:.86rem}.itemSearchNames strong,.itemSearchNames span{overflow:hidden;text-overflow:ellipsis}.itemSearchNames span{font-size:.82rem;color:#7a8792;font-weight:500}.itemSearchNames mark{padding:0 2px;border-radius:3px;background:#ffe58a;color:#243746;font-weight:850}.itemStock{grid-column:2;grid-row:1/4;align-self:center;white-space:nowrap;font-size:.86rem;font-weight:850}.itemStock:before{content:"";display:inline-block;width:9px;height:9px;margin-right:5px;border-radius:50%;background:currentColor}.itemStock.available{color:#258653}.itemStock.low{color:#dc7924}.itemStock.empty{color:#c52c32}.itemSearchMenu p{margin:8px;color:#667085;font-weight:500}.itemSearchField.isOpen .itemSearchInput{border-color:#397497;box-shadow:0 0 0 3px rgba(57,116,151,.14)}';document.head.append(style)}
  function highlightMatch(value,query){const text=String(value||''),index=norm(text).indexOf(query);if(!query||index<0)return esc(text);return`${esc(text.slice(0,index))}<mark>${esc(text.slice(index,index+query.length))}</mark>${esc(text.slice(index+query.length))}`}
  function stockForItem(item,source=data){const rows=source.inventoryStock||[],id=String(item?.id||''),name=norm(itemName(item));return rows.find(row=>String(row.itemId||row.criteriaId||row.idElemento||'')===id)||rows.find(row=>name&&norm(row.nombre||row.name||row.elemento||row.itemName)===name)}
  function itemAvailability(item){if(isFixedItem(item))return availableAssets(item).length;const stock=stockForItem(item);return Number(stock?.quantity??stock?.cantidad??stock?.stock??stock?.existencia??0)||0}
  function stockBadge(quantity){if(quantity<=0)return{className:'empty',text:'SIN EXISTENCIAS'};if(quantity<=3)return{className:'low',text:`${quantity===1?'QUEDA':'QUEDAN'}: ${quantity}`};return{className:'available',text:`HAY: ${quantity}`}}
function matchesItemSearch(text,number,query){
 const q=norm(query),haystack=norm(text);
 const requested=q.match(/\bitem\s*(\d+)\b/);
 if(requested){
  const actual=String(number??'').trim()||haystack.match(/\bitem\s*(\d+)\b/)?.[1]||'';
  const rest=q.replace(requested[0],' ').replace(/\s+/g,' ').trim();
  return actual===requested[1]&&(!rest||haystack.includes(rest));
 }
 if(/^\d+$/.test(q)&&String(number??'').trim())return String(number).trim()===q;
 return !q||haystack.includes(q);
}
  function setupDeliveryDropdowns(form=$('#deliveryForm')){
    const panels=form.querySelectorAll('.plazaItemViewport');
    const wide=window.matchMedia('(min-width:721px)');
    // Medir al abrir y al mover el formulario. El desplazamiento interno de la lista
    // no cambia la posición del campo ni debe volver a calcular el alto.
    function fit(){
      if(!wide.matches||(form.id!=='incomeForm'&&form.dataset.deliveryMode!=='assignment'))return;
      const panel=Array.from(panels).find(node=>node.getClientRects().length);
      if(!panel)return;
      const field=panel.parentElement.getBoundingClientRect(),bounds=form.getBoundingClientRect();
      const outside=field.bottom<=0||field.top>=window.innerHeight;
      panel.classList.toggle('fieldOffscreen',outside);
      if(outside)return;
      const back=$('#plazaBack')?.getBoundingClientRect();
      const bottom=Math.min(window.innerHeight,back?.height?back.top:window.innerHeight)-8;
      const below=bottom-field.bottom-4,above=field.top-12;
      const flip=below<160&&above>below;
      panel.classList.toggle('aboveField',flip);
      panel.style.setProperty('--picker-left',bounds.left+'px');
      panel.style.setProperty('--picker-width',bounds.width+'px');
      panel.style.setProperty('--picker-top',(flip?field.top-4:field.bottom+4)+'px');
      panel.style.setProperty('--picker-room',Math.max(0,flip?above:below)+'px');
    }
    const visibility=new MutationObserver(fit);
    for(const panel of panels){
      visibility.observe(panel,{attributes:true,attributeFilter:['hidden']});
      visibility.observe(panel.parentElement,{attributes:true,attributeFilter:['class']});
    }
    new ResizeObserver(fit).observe(form);
    window.addEventListener('resize',fit);
    window.addEventListener('scroll',fit,{passive:true});
  }
  function incomeWarehouseRestriction(item,assetId){
    const reason=window.SKSpareGroups.warehouseRestriction(item,'plaza');
    if(!reason||!isFixedItem(item))return reason;
    const returns=window.SKPlazaReturns;
    const repayment=returns?.loans(data).some(loan=>loan.itemId===item.id&&loan.assetId&&(!assetId||loan.assetId===assetId)&&!returns.returned(data,loan));
    return repayment?'':reason;
  }
  function setupItemSearch(form,title){
    const delivery=form.id==='deliveryForm';
    const showAllItems=()=>form.id==='incomeForm'||(delivery&&['assignment','warehouse'].includes(deliveryMode));
    const transferRestriction=item=>delivery?(deliveryMode==='warehouse'?window.SKSpareGroups.transferRestriction(item,{satellite:Boolean(satellites[warehouseId]),source:'plaza',destination:warehouseId}):window.SKSpareGroups.warehouseRestriction(item,'plaza')):form.id==='incomeForm'?incomeWarehouseRestriction(item):'';
    const itemInfo=item=>delivery?deliveryItemInfo(item):'';
    if((delivery||form.id==='incomeForm')&&window.SKSparePicker&&window.SKSpareGroups){
      return window.SKSparePicker.mount(form,{
        title,isDelivery:delivery,loan:()=>deliveryMode==='loan',showAllItems,itemInfo,transferRestriction,restrictionLabel:()=>delivery&&deliveryMode==='warehouse'?'Traslado no permitido':'Operación no permitida',
        items:()=>delivery?deliveryPickerItems():deliveryItems(),
        fixed:isFixedItem,availability:itemAvailability,aliases:itemAliases,badge:stockBadge
      });
    }
    const label=form.elements.itemId.closest('label'),select=form.elements.itemId,input=document.createElement('input'),menu=document.createElement('div'),isDelivery=form.id==='deliveryForm',isMovement=isDelivery||form.id==='incomeForm',balance=isMovement?document.createElement('small'):null,isRecent=/^(delivery|income)HistoryQueryForm$/.test(form.id);label.classList.add('itemSearchField');if(isDelivery)input.id='deliveryFormItemSearch';input.type='search';input.className='itemSearchInput';input.placeholder=isRecent?'Todos los elementos · escribe para buscar…':'Escribe para buscar un elemento…';input.autocomplete='off';input.setAttribute('aria-label',title);menu.className='itemSearchMenu';menu.hidden=true;select.hidden=true;select.required=false;label.insertBefore(input,select);label.append(menu);if(balance){balance.className='itemSearchBalance';balance.setAttribute('aria-live','polite');label.append(balance)}const refreshBalance=()=>{if(!balance)return;const item=findItem(select.value);balance.textContent=item?`Existencia disponible: ${itemAvailability(item)} ${isFixedItem(item)?'activos':item.unit||item.CI_UNIDAD_MEDIDA||'unidades'}`:'';balance.hidden=!item};select.addEventListener('change',refreshBalance);label._refreshItemAvailability=()=>{refreshBalance();if(!menu.hidden)draw()};const close=()=>{menu.hidden=true;label.classList.remove('isOpen')};const draw=()=>{const query=norm(input.value),rows=(isDelivery?deliveryPickerItems():deliveryItems()).filter(item=>matchesItemSearch([itemName(item),...itemAliases(item),item.spareItemName,item.spareItemNumber,item.spareEquipment,item.spareItemNumber?'item '+item.spareItemNumber:''].join(' '),item.spareItemNumber,query));
      const options=(showAllItems()?rows:rows.slice(0,80)).map(item=>{
        const info=itemInfo(item);
        const aliases=itemAliases(item),availability=info?0:/QueryForm$/.test(form.id)?queryStock(item):itemAvailability(item),fixed=isFixedItem(item);
        const status=fixed&&availability<=0?{className:'empty',text:'SIN ACTIVOS DISPONIBLES'}:stockBadge(availability);
        const button=document.createElement('button'),name=itemName(item)||'Elemento';
        button.type='button';button.dataset.itemId=item.id;button.disabled=Boolean(info)||(!transferRestriction(item)&&isDelivery&&!fixed&&availability<=0);
        button.innerHTML=`<span class="itemSearchNames"><strong>${window.SKSpareGroups.itemBadges(item)}${highlightMatch(name,query)}</strong>${info?`<small>${esc(info)}</small>`:query?window.SKSpareGroups.aliasLine(item,query):aliases.slice(0,2).map(alias=>`<span>${esc(alias)}</span>`).join('')}</span>${info?'':`<span class="itemStock ${status.className}">${status.text}</span>`}`;
        if(transferRestriction(item)){button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-label',name+' · Traslado no permitido');button.innerHTML='<span class="itemSearchNames"></span><span class="transferProhibited" aria-hidden="true">⊘</span>';button.firstElementChild.textContent=name;}
        return window.SKInventoryReference.searchResult(button,item.referenceUrl,name);
      });
      if(!options.length){
        const message=document.createElement('p');message.textContent='No hay elementos que coincidan.';options.push(message);
      }
      if(isRecent){
        const all=document.createElement('button');all.type='button';all.dataset.clearItem='';all.textContent='Todos los elementos';options.unshift(all);
      }
      menu.replaceChildren(...options);menu.hidden=false;label.classList.add('isOpen');
    };
    input.addEventListener('focus',draw);input.addEventListener('input',()=>{select.value='';draw();refreshBalance();if(isDelivery)updateDeliveryFields();else select.dispatchEvent(new Event('change',{bubbles:true}))});input.addEventListener('keydown',event=>{if(event.key==='Escape')close()});menu.addEventListener('click',event=>{if(isRecent&&event.target.closest('[data-clear-item]')){select.value='';input.value='';close();select.dispatchEvent(new Event('change',{bubbles:true}));return}const button=event.target.closest('[data-item-id]');if(!button||button.disabled)return;const item=findItem(button.dataset.itemId);if(transferRestriction(item)){alert(transferRestriction(item));return}select.value=button.dataset.itemId;input.value=itemName(item);close();select.dispatchEvent(new Event('change',{bubbles:true}))});document.addEventListener('click',event=>{if(!label.contains(event.target))close()});label._refreshItemSearch=()=>{const item=findItem(select.value);if(item||menu.hidden)input.value=item?itemName(item):'';refreshBalance()};label._clearItemSearch=()=>{select.value='';input.value='';close();refreshBalance()};refreshBalance()}
  function refreshItemSearches(){document.querySelectorAll('.itemSearchField').forEach(label=>label._refreshItemSearch?.())}
  function clearItemSearch(form){form.elements.itemId.closest('label')?._clearItemSearch?.()}
  function deliveryAreaField(){
    const field=document.createElement('label'),select=document.createElement('select');
    field.id='deliveryAreaField';field.hidden=true;field.textContent='ÁREA QUE RECIBE';
    select.name='areaActual';select.disabled=true;
    select.add(new Option('Sin especificar',''));
    for(const area of window.SKAssetRules.custodyAreas())select.add(new Option(area,area));
    field.append(select);
    return field;
  }
  function setupDeliveryForm(){const form=$('#deliveryForm'),itemLabel=form.elements.itemId.closest('label'),quantityLabel=form.elements.quantity.closest('label'),recipientLabel=$('#recipientSearch').closest('label'),submit=form.querySelector('button[type="submit"],button:not([type])');itemLabel.id='deliveryItemField';quantityLabel.id='deliveryQuantityField';recipientLabel.id='deliveryRecipientField';const assetLabelElement=document.createElement('label');assetLabelElement.id='deliveryAssetField';assetLabelElement.hidden=true;assetLabelElement.innerHTML='SELECCIONE EL ACTIVO ESPECÍFICO<select name="assetId" id="deliveryAssetId"><option value="">Seleccionar…</option></select>';itemLabel.after(assetLabelElement);const destination=form.elements.destination.closest('label'),notes=form.elements.notes.closest('label'),editButton=$('#editRecipientBtn'),addButton=document.createElement('button'),draft=document.createElement('div');destination.id='deliveryDestinationField';destination.childNodes[0].textContent='¿DÓNDE VA A ESTAR EL ACTIVO?';form.elements.destination.add(new Option('Socavón','Socavón'));const levelField=document.createElement('label');levelField.id='deliveryLevelField';levelField.hidden=true;levelField.innerHTML='NIVEL (OPCIONAL)<select name="destinationLevel"><option value="">Sin especificar</option>'+Array.from({length:15},(_,i)=>'<option value="'+(i+1)+'">Nivel '+(i+1)+'</option>').join('')+'</select>';form.elements.destination.addEventListener('change',()=>{if(form.elements.destination.dataset.assignmentArea==='1')form.elements.destination.dataset.manualArea='1';updateDestinationLevel()});notes.id='deliveryNotesField';addButton.type='button';addButton.id='addDeliveryItem';addButton.disabled=true;addButton.textContent='+ AGREGAR ELEMENTO';draft.id='deliveryDraft';draft.className='deliveryDraft';editButton.textContent='Editar colaborador';submit.type='submit';submit.disabled=true;submit.textContent='REGISTRAR ENTREGA';const actions=document.createElement('div'),cancel=document.createElement('button');actions.className='deliveryFormActions';cancel.type='button';cancel.id='cancelDeliveryBtn';cancel.textContent='CANCELAR';cancel.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();goBackPlaza()});actions.append(submit,cancel);const replacementField=document.createElement('fieldset');replacementField.id='deliveryReplacementField';replacementField.className='recipientCompany';replacementField.hidden=true;replacementField.disabled=true;replacementField.innerHTML='<legend>TRAE REPOSICIÓN</legend><label><input type="radio" name="bringsReplacement" value="yes"><span>SÍ</span></label><label><input type="radio" name="bringsReplacement" value="no"><span>NO</span></label><label><input type="radio" name="bringsReplacement" value="first"><span>PRIMERA ENTREGA</span></label>';form.append(itemLabel,assetLabelElement,quantityLabel,replacementField,$('#deliveryWarehouseField'),$('#deliveryRecipientCard'),destination,levelField,deliveryAreaField(),notes,addButton,draft,actions);form.dataset.deliveryMode=deliveryMode;arrangeDeliveryFields(form);form.elements.itemId.addEventListener('change',selectDeliveryItem);
    draft.addEventListener('change',event=>{
      const index=event.target.dataset.deliveryReplacement;
      if(index!==undefined&&deliveryDraft[index]&&Object.hasOwn(replacementAnswers,event.target.value)){
        deliveryDraft[index].bringsReplacement=replacementAnswers[event.target.value];
      }
    });
    draft.addEventListener('input',event=>{
      const index=event.target.dataset.deliveryQuantity;
      if(index===undefined)return;
      const row=deliveryDraft[index];
      if(row&&!row.assetId)row.quantity=event.target.value===''?'':event.target.valueAsNumber;
    });
    addButton.addEventListener('click',addDeliveryItem);
    draft.addEventListener('click',stepDraftQuantity);
    draft.addEventListener('click',event=>{
      const button=event.target.closest('[data-remove-delivery]');if(!button)return;
      const index=Number(button.dataset.removeDelivery);
      deliveryDraft.splice(index,1);renderDeliveryDraft();updateDeliveryFields();
      if(deliveryMode==='assignment'){
        const next=draft.children[Math.min(index,deliveryDraft.length-1)]||itemLabel.querySelector('.itemSearchInput');
        next?.focus();
      }
    });
  }
  function assignmentAreas(){
    const record=(data.inventoryCriteria||[]).find(row=>row.id==='SYSTEM-FORM-OPTIONS-V1'||row.recordType==='formOptions');
    const configured=record?.options?.['personal.area'],fallback=['Seguridad física','Desmin - Obras civiles','Producción','Producción - Selectivo (Corteros)','Administrativa'];
    return window.SKAssetRules.assignmentAreas(Array.isArray(configured)?configured:window.SKFormOptions?.values?.('personal.area',fallback)||fallback);
  }
  function matchedAssignmentArea(area){return assignmentAreas().find(value=>norm(value)===norm(area))||''}
  function selectedRecipientArea(){const person=(data.personal||[]).find(row=>row.id===$('#recipientId')?.value&&!row.deleted);return matchedAssignmentArea(person?.area)}
  function configureDeliveryDestination(){
    const form=$('#deliveryForm'),item=findItem(form.elements.itemId.value),select=form.elements.destination,fixed=isFixedItem(item),assignment=fixed&&deliveryMode!=='loan',current=select.value;
    if(deliveryMode==='warehouse'){
      const destination=warehouseDestination();
      select.replaceChildren(new Option(destination,destination));select.dataset.assignmentArea='1';
      select.value=destination;select.disabled=true;updateDestinationLevel();return;
    }
    if(assignment){
      const manual=select.dataset.assignmentArea==='1'&&select.dataset.manualArea==='1',areas=assignmentAreas();
      select.replaceChildren(new Option('Seleccionar inventario del área…',''),...areas.map(area=>new Option('Inventario de '+area,'Inventario de '+area)),new Option(externalAssetDestination,externalAssetDestination));
      select.dataset.assignmentArea='1';select.disabled=false;
      const preferred=manual?current:'Inventario de '+selectedRecipientArea();
      select.value=[...select.options].some(option=>option.value===preferred)?preferred:'';
      if(!manual)delete select.dataset.manualArea;
    }else{
      if(select.dataset.assignmentArea==='1'){
        select.replaceChildren(new Option('Seleccionar…',''),...(window.SKFormOptions?.values?.('delivery.destination')||['Operación','Traslado','Reparación']).map(value=>new Option(value,value)),new Option('Socavón','Socavón'),new Option('Producción','Producción'));
        delete select.dataset.assignmentArea;delete select.dataset.manualArea;
      }
      if(!Array.from(select.options).some(option=>option.value===externalAssetDestination))select.add(new Option(externalAssetDestination,externalAssetDestination));
      const spare=deliveryMode==='loan'&&item?.isYtSpare===true;
      if(spare){select.value='Producción';select.dataset.productionOnly='1'}
      else if(select.dataset.productionOnly==='1'){select.value='';delete select.dataset.productionOnly}
      if(!fixed&&!spare)select.value='';select.disabled=!fixed||spare;
    }
    updateDestinationLevel();
  }
  function recipientDestinationChanged(){
    configureDeliveryDestination();const area=selectedRecipientArea();
    for(const row of deliveryDraft)if(row.assetId&&row.deliveryType==='ASIGNACIÓN'&&row.destinationAreaMode!=='manual'&&row.destination!==externalAssetDestination){row.destinationArea=area;row.destination=area?'Inventario de '+area:'';}
    renderDeliveryDraft();
  }
  function updateDestinationLevel(){
    const form=$('#deliveryForm'),fixed=isFixedItem(findItem(form.elements.itemId.value)),destination=form.elements.destination.value;
    const show=fixed&&destination==='Socavón',field=$('#deliveryLevelField');
    if(field){
      field.hidden=!show;field.style.display=show?'flex':'none';form.elements.destinationLevel.disabled=!show;
      if(!show)form.elements.destinationLevel.value='';
    }
    const area=form.elements.areaActual;
    const production=fixed&&/^(?:bodega de )?produccion$/.test(norm(destination));
    area.disabled=!fixed||deliveryMode==='warehouse'||production;
    if(production){area.value='Producción';area.dataset.automatic='1'}
    else if(area.dataset.automatic){area.value='';delete area.dataset.automatic}
  }
  function deliveryDestination(form){const item=findItem(form.elements.itemId.value);if(deliveryMode==='warehouse')return warehouseDestination();if(deliveryMode==='loan'&&item?.isYtSpare===true)return 'Producción';if(deliveryMode!=='loan')return '';if(!isFixedItem(item))return form.elements.destinationWarehouseId?.value==='production'?'Producción':'';const destination=form.elements.destination.value,level=form.elements.destinationLevel.value;if(destination==='Socavón'&&level){if(!/^(?:[1-9]|1[0-5])$/.test(level))throw new Error('El nivel debe estar entre 1 y 15.');return destination+' · Nivel '+level;}return destination;}
  function updateDeliveryReplacementField(item){
    const field=$('#deliveryReplacementField');if(!field)return;
    const required=deliveryMode==='assignment'&&replacementApplies(item),itemId=required?String(item.id):'',changed=field.dataset.itemId!==itemId;
    field.hidden=!required;field.disabled=!required;field.style.display=required?'flex':'none';
    field.querySelectorAll('input').forEach(input=>{input.required=required;if(changed||!required)input.checked=false});
    field.dataset.itemId=itemId;
  }
  function updateDeliveryButtons(form){
    const selected=Boolean(form.elements.itemId.value);
    const add=$('#addDeliveryItem');
    if(add)add.disabled=deliverySaving||!selected;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=deliverySaving||(!selected&&!deliveryDraft.length);
    if(deliverySaving)submit.textContent='GUARDANDO…';
    else if(deliveryMode==='loan')submit.textContent='REGISTRAR PRÉSTAMO';
    else if(deliveryMode==='warehouse')submit.textContent='REGISTRAR TRASLADO';
    else submit.textContent='REGISTRAR ENTREGA';
  }
  function updateDeliveryFields(){
    const form=$('#deliveryForm'),item=findItem(form.elements.itemId.value),fixed=Boolean(item&&isFixedItem(item)),loan=deliveryMode==='loan',needsQuantity=Boolean(item&&!fixed),wholeUnits=wholeDeliveryUnits(item);
    const companyGroup=form.elements.recipientCompany[0].closest('fieldset'),transfer=deliveryMode==='warehouse';
    companyGroup.hidden=transfer;companyGroup.disabled=transfer;companyGroup.style.display=transfer?'none':'';
    if(transfer)companyGroup.querySelectorAll('input').forEach(input=>{input.checked=false});
    const companyField=$('#loanRecipientCompanyField'),companyInput=$('#loanRecipientCompanyInput');
    if(companyField&&companyInput){companyField.hidden=!loan;companyField.style.display=loan?'flex':'none';companyInput.disabled=!loan;companyInput.required=loan;if(!loan)companyInput.checked=false;}
    $('#delivery>h2').textContent=loan?'PRESTAR ELEMENTOS':deliveryMode==='warehouse'?'TRASLADO A '+warehouseLabel().toUpperCase():'REGISTRAR ENTREGA';
    $('#deliveryItemField').childNodes[0].textContent=loan?'SELECCIONE ELEMENTO A PRESTAR':deliveryMode==='warehouse'?'SELECCIONE ELEMENTO A TRASLADAR':'ELEMENTO';
    updateDeliveryButtons(form);
    for(const [selector,visible] of [['#deliveryAssetField',fixed],['#deliveryQuantityField',needsQuantity],['#deliveryDestinationField',fixed&&deliveryMode!=='warehouse'],['#deliveryAreaField',fixed&&deliveryMode!=='warehouse'],['#deliveryNotesField',fixed||loan]]){const field=$(selector);field.hidden=!visible;field.style.display=visible?'flex':'none'}
    const receivingArea=form.elements.areaActual;
    if(!fixed||deliveryMode==='warehouse'||receivingArea.dataset.itemId!==item?.id)receivingArea.value='';
    receivingArea.dataset.itemId=item?.id||'';
    // A selected asset always represents one unit; an added draft needs no extra quantity.
    form.elements.quantity.required=needsQuantity;form.elements.quantity.disabled=!needsQuantity;form.elements.destination.required=fixed;
    const warehouseField=$('#deliveryWarehouseField');
    if(warehouseField&&form.elements.destinationWarehouseId){const visible=Boolean(loan&&item&&!fixed&&!item.isYtSpare);warehouseField.hidden=!visible;warehouseField.style.display=visible?'flex':'none';const picker=form.elements.destinationWarehouseId;if(warehouseField.dataset.itemId!==item?.id||!visible)picker.value='';warehouseField.dataset.itemId=item?.id||'';}
    updateDeliveryReplacementField(item);
    configureDeliveryDestination();
    form.elements.quantity.min=wholeUnits?'1':'0.01';form.elements.quantity.step=wholeUnits?'1':'any';
    updateDestinationLevel();
    const assetSelect=$('#deliveryAssetId'),selectedAsset=assetSelect.value;assetSelect.required=fixed;assetSelect.disabled=!fixed;
    if(fixed){form.elements.quantity.value='1';const rows=availableAssets(item);assetSelect.innerHTML=options(rows,assetSelectionLabel);if(rows.some(asset=>asset.id===selectedAsset))assetSelect.value=selectedAsset;if(!rows.length)assetSelect.innerHTML='<option value="">No hay activos disponibles de esta clase</option>'}
    else{assetSelect.value='';assetSelect.dispatchEvent(new Event('change',{bubbles:true}));if(!loan)form.elements.notes.value='';if(!form.elements.quantity.value)form.elements.quantity.value='1'}
    $('#deliveryAssetField')._refreshAssetSearch?.();
  }
  function arrangeDeliveryFields(form){
    const company=form.elements.recipientCompany[0].closest('fieldset'),draft=$('#deliveryDraft');
    const itemFields=[$('#deliveryItemField'),...form.querySelectorAll(':scope > .spareItemField')];
    if(deliveryMode==='assignment'){
      // Mantener el orden de tabulación de la primera fila antes del buscador.
      company.id='deliveryRecipientCompany';
      form.querySelector('.plazaMovementTime').after(company);
      $('#deliveryDestinationField').before(draft,...itemFields);
      return;
    }
    form.querySelector('.plazaMovementTime').after(...itemFields);
    form.querySelector('.deliveryFormActions').before(draft);
    const quantity=$('#deliveryQuantityField'),replacement=$('#deliveryReplacementField');
    if(deliveryMode==='loan'){
      itemFields[0].before(company);
      $('#deliveryRecipientCard').after(quantity,replacement);
    }else{
      ($('#deliveryAssetDetails')||$('#deliveryAssetField')).after(quantity,replacement,company);
    }
  }
  function openDeliveryMode(mode,target='production'){
    const form=$('#deliveryForm');
    form.dataset.deliveryMode=mode;
    const search=$('#deliveryFormItemSearch');
    if(search){
      search.dataset.defaultPlaceholder??=search.placeholder;
      search.placeholder=mode==='assignment'?'Buscar y agregar…':search.dataset.defaultPlaceholder;
    }
    if(deliveryMode!==mode||warehouseId!==target){
      discardDeliveryForm();deliveryMode=mode;warehouseId=target;
      arrangeDeliveryFields(form);
      clearItemSearch(form);
    }
    $('#deliveryForm').elements.itemId.innerHTML=options(deliveryCatalog(),item=>itemName(item)||'Elemento');
    updateDeliveryFields();renderDeliveryDraft();
  }
  function wholeDeliveryUnits(item){
    return (deliveryMode==='loan'||deliveryMode==='warehouse')&&item?.fractionable!==true;
  }
  function deliveryQuantityError(item,quantity){
    if(!Number.isFinite(quantity)||quantity<0.01)return 'Cantidad mínima no válida';
    if(wholeDeliveryUnits(item)&&!Number.isInteger(quantity))return 'Este elemento requiere una cantidad entera.';
    return '';
  }
  function deliveryLineKey(row){
    return row.assetId?'asset:'+row.assetId:'item:'+row.itemId;
  }
  function showDuplicateDeliveryItem(row){
    const message='No puedes agregar el mismo elemento en una misma entrega.';
    if(row.assetId){alert(message+' Este activo fijo ya está agregado.');return}
    alert(message+' Aumenta la cantidad en el renglón que ya agregaste.');
    const index=deliveryDraft.findIndex(draft=>!draft.assetId&&draft.itemId===row.itemId);
    $('#deliveryDraft [data-delivery-quantity="'+index+'"]')?.focus?.();
  }
  function draftQuantityControl(kind,row,index){
    const item=findItem(row.itemId),delivery=kind==='delivery',whole=delivery&&wholeDeliveryUnits(item);
    const id=kind+'DraftQuantity'+index,name=esc(row.itemName);
    const max=delivery?' max="'+esc(itemAvailability(item))+'"':'';
    return `<span class="draftQuantity"><label for="${id}">Cantidad</label>
      <input id="${id}" type="number" aria-label="Cantidad de ${name}" data-${kind}-quantity="${index}"
        required min="${whole?'1':'0.01'}" step="${whole?'1':'any'}"${max} value="${esc(row.quantity)}">
      <button type="button" data-quantity-step="-1" aria-controls="${id}" aria-label="Disminuir cantidad de ${name}">−</button>
      <button type="button" data-quantity-step="1" aria-controls="${id}" aria-label="Aumentar cantidad de ${name}">+</button></span>`;
  }
  function stepDraftQuantity(event){
    const button=event.target.closest('[data-quantity-step]');
    if(!button||incomeSaving||deliverySaving)return;
    const input=button.parentElement.querySelector('input'),current=input.valueAsNumber;
    const direction=Number(button.dataset.quantityStep);
    const row=input.hasAttribute('data-delivery-quantity')?deliveryDraft[input.dataset.deliveryQuantity]:incomeDraft[input.dataset.incomeQuantity];
    if(!row)return;
    const whole=input.step==='1',minimum=Number(input.min);
    const max=input.max===''?Infinity:Number(input.max),maximum=whole?Math.floor(max):max;
    if(maximum<minimum)return;
    // Para piezas contadas, detenerse en una unidad. Conservar también las fracciones ingresadas a mano.
    const fractional=!whole&&(findItem(row.itemId)?.fractionable===true||Number.isFinite(current)&&!Number.isInteger(current));
    const floor=fractional?minimum:Math.min(1,maximum);
    let next=1;
    if(Number.isFinite(current)){
      const base=whole?(direction>0?Math.floor(current):Math.ceil(current)):current;
      next=Number((base+direction).toPrecision(15));
    }
    input.value=String(Math.min(maximum,Math.max(floor,next)));
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function deliveryDraftQuantity(row,index){
    return row.assetId?'<small>'+esc(movementAssetLabel(row))+'</small>':draftQuantityControl('delivery',row,index);
  }
  function selectDeliveryItem(){
    const form=$('#deliveryForm');
    const item=findItem(form.elements.itemId.value);
    if(item&&!isFixedItem(item)&&deliveryDraft.some(row=>!row.assetId&&row.itemId===item.id)){
      clearItemSearch(form);
      updateDeliveryFields();
      showDuplicateDeliveryItem({itemId:item.id});
      return;
    }
    if(item&&deliveryMode==='assignment'&&allowsDeliveryItem(item)){
      deliveryDraft.push(stockDeliveryLine(item,1));
      clearItemSearch(form);
      renderDeliveryDraft();
      updateDeliveryFields();
      $('#deliveryDraft').lastElementChild?.focus();
      return;
    }
    updateDeliveryFields();
  }
  function stockDeliveryLine(item,quantity){
    return {itemId:item.id,itemName:itemRecordName(item),quantity,exitKind:'delivery',assetId:'',assetLabel:'',destination:'',notes:''};
  }
  function deliveryCard(row,index){
    const item=findItem(row.itemId),unit=item?.unit||item?.CI_UNIDAD_MEDIDA||'unidades';
    let replacement='';
    if(replacementApplies(item,row)){
      const choices=[['yes','SÍ'],['no','NO'],['first','PRIMERA ENTREGA']];
      replacement='<fieldset class="recipientCompany cardReplacement"><legend>TRAE REPOSICIÓN</legend>'+choices.map(([value,label])=>
        `<label><input type="radio" data-delivery-replacement="${index}" name="replacement-${index}" value="${value}" required ${row.bringsReplacement===replacementAnswers[value]?'checked':''}><span>${label}</span></label>`
      ).join('')+'</fieldset>';
    }
    return `<article class="deliverySelectionCard" tabindex="-1" aria-labelledby="deliveryCardTitle-${index}">
      <div class="deliveryCardHead"><h3 id="deliveryCardTitle-${index}">${window.SKSpareGroups.itemBadges(item)}${esc(row.itemName)}</h3><button type="button" data-remove-delivery="${index}" aria-label="Quitar ${esc(row.itemName)}">Quitar</button></div>
      <small>Existencia disponible: ${esc(itemAvailability(item))} ${esc(unit)}</small>
      ${deliveryDraftQuantity(row,index)}${replacement}</article>`;
  }
  function renderDeliveryDraft(){const host=$('#deliveryDraft');$('#deliveryForm').elements.itemId.required=false;
    if(deliveryMode==='assignment'){
      host.hidden=!deliveryDraft.length;
      host.innerHTML=deliveryDraft.map(deliveryCard).join('');
      return;
    }
    host.hidden=false;host.innerHTML=deliveryDraft.length?`<p><b>${deliveryDraft.length} ${deliveryDraft.length===1?'elemento agregado':'elementos agregados'}</b></p>${deliveryDraft.map((row,index)=>`<article><span><b>${window.SKSpareGroups.itemBadges(findItem(row.itemId))}${esc(row.itemName)}</b>${deliveryDraftQuantity(row,index)}${row.destination?`<small>Ubicación: ${esc(movementLocation(row))}</small>`:''}${row.deliveryType?`<small>Tipo de entrega: ${esc(row.deliveryType)}</small>`:''}${deliveryReplacementLabel(row)?`<small>Trae reposición: ${esc(deliveryReplacementLabel(row))}</small>`:''}</span><button type="button" data-remove-delivery="${index}">Quitar</button></article>`).join('')}`:`<p class="permission">Aún no has agregado elementos a ${deliveryMode==='loan'?'este préstamo':'esta entrega'}.</p>`}
  function currentDeliveryItem(){
    const form=$('#deliveryForm'),item=findItem(form.elements.itemId.value),loan=deliveryMode==='loan';
    if(!item){alert(loan?'Selecciona el elemento a prestar.':'Selecciona el elemento a entregar.');return null}
    if(!allowsDeliveryItem(item)){
      if(window.SKSpareGroups.isChainsawChain(item))alert('La cadena 3/8 para motosierra solo puede salir de Plaza Blending por Traslado a bodegas.');
      else if(loan)alert('Este elemento no permite préstamos en Criterios de inventario.');
      else alert(deliveryMode==='warehouse'?warehouseLabel()+' no recibe este elemento.':'Los activos fijos se registran en otra opción de salida.');
      return null;
    }
    const fixed=isFixedItem(item),quantity=fixed?1:Number(form.elements.quantity.value),asset=fixed?(data.assets||[]).find(row=>row.id===form.elements.assetId.value):null;
    const selected={itemId:item.id,assetId:asset?.id};
    if((!fixed||asset)&&deliveryDraft.some(row=>deliveryLineKey(row)===deliveryLineKey(selected))){
      showDuplicateDeliveryItem(selected);return null;
    }
    const epp=!loan&&replacementApplies(item),replacement=form.elements.bringsReplacement?.value;
    if(epp&&!Object.hasOwn(replacementAnswers,replacement)){alert('Selecciona SÍ, NO o PRIMERA ENTREGA en TRAE REPOSICIÓN para este elemento EPP.');return null}
    if(fixed&&(!asset||!availableAssets(item).some(row=>row.id===asset.id))){alert('Selecciona un activo disponible.');return null}
    const error=deliveryQuantityError(item,quantity);
    if(error){alert(error);return null}
    if(fixed&&!form.elements.destination.value){alert('Selecciona dónde va a estar el activo.');return null}
    if(!fixed&&quantity>itemAvailability(item)){alert('La cantidad ingresada supera la disponibilidad');return null}
    if(deliveryMode==='assignment'&&!fixed){
      const row=stockDeliveryLine(item,quantity);
      if(epp)row.bringsReplacement=replacementAnswers[replacement];
      return row;
    }
    const destination=deliveryDestination(form);
    if(loan&&destination==='Producción'&&item.allowedWarehouses!==undefined){
      const reason=window.SKSpareGroups.warehouseRestriction(item,'production');
      if(reason){alert(reason);return null}
    }
    const areaActual=fixed&&(deliveryMode==='warehouse'?warehouseLabel():form.elements.areaActual.value);
    return{itemId:item.id,itemName:itemRecordName(item),quantity,assetId:asset?.id||'',assetLabel:asset?assetLabel(asset):'',...(fixed?{areaActual,minaActual:'Sandra K'}:{}),...(deliveryMode==='warehouse'?{exitKind:'warehouse',destinationWarehouseId:warehouseId,deliveryType:'TRASLADO A BODEGAS'}:loan?{deliveryType:'PRÉSTAMO',loanProtocol:1,unit:item.unit||item.CI_UNIDAD_MEDIDA||'Unidad'}:fixed?{deliveryType:'ASIGNACIÓN',destinationArea:matchedAssignmentArea(form.elements.destination.value.replace(/^Inventario de /,'')),destinationAreaMode:form.elements.destination.dataset.manualArea==='1'||form.elements.destination.value===externalAssetDestination?'manual':'recipient'}:{}),destination,notes:fixed||loan?form.elements.notes.value.trim():''};
  }
  function addDeliveryItem(){const form=$('#deliveryForm');if(deliverySaving||!form.elements.itemId.value)return;const row=currentDeliveryItem();if(!row)return;deliveryDraft.push(row);clearItemSearch(form);form.elements.quantity.value='1';form.elements.destination.value='';delete form.elements.destination.dataset.manualArea;form.elements.destinationLevel.value='';form.elements.notes.value='';renderDeliveryDraft();updateDeliveryFields()}
  function setupIncomeForm(){
    const form=$('#incomeForm'),itemLabel=form.elements.itemId.closest('label'),notesLabel=form.elements.notes.closest('label');
    const draft=document.createElement('div'),cancel=document.createElement('button'),actions=document.createElement('div');
    itemLabel.id='incomeItemField';notesLabel.id='incomeNotesField';
    draft.id='incomeDraft';draft.className='deliveryDraft';draft.hidden=true;
    cancel.type='button';cancel.id='cancelIncomeBtn';cancel.textContent='CANCELAR';cancel.addEventListener('click',goBackPlaza);
    actions.className='deliveryFormActions';actions.append(form.querySelector('button[type="submit"]'),cancel);
    form.append(draft,notesLabel,itemLabel,actions);
    form.elements.itemId.addEventListener('change',selectIncomeItem);
    draft.addEventListener('input',event=>{
      const row=incomeDraft[event.target.dataset.incomeQuantity];
      if(row&&!incomeSaving)row.quantity=event.target.value;
    });
    draft.addEventListener('click',stepDraftQuantity);
    draft.addEventListener('click',event=>{
      const button=event.target.closest('[data-remove-income]');
      if(!button||incomeSaving)return;
      const index=Number(button.dataset.removeIncome);
      incomeDraft.splice(index,1);renderIncomeDraft();
      (draft.children[index]||draft.lastElementChild||itemLabel.querySelector('.itemSearchInput'))?.focus();
    });
  }
  function clearIncomeAsset(){
    incomeAssetItemId='';
    const form=$('#incomeForm');
    form.elements.notes.value='';
    form.dispatchEvent(new Event('income-asset-change'));
    renderIncomeDraft();
  }
  function currentIncomeAsset(){
    const item=findItem(incomeAssetItemId);
    if(!item||item.deleted||item.active===false){alert('Este activo ya no está habilitado para ingresar.');return null}
    const asset=window.SKPlazaIncomeAsset?.captureCurrent?.();
    if(!asset?.assetId&&!asset?.assetCandidate)return null;
    return {itemId:item.id,itemName:itemRecordName(item),quantity:1,notes:$('#incomeForm').elements.notes.value.trim(),...asset};
  }
  function selectIncomeItem(){
    const form=$('#incomeForm'),item=findItem(form.elements.itemId.value);
    if(!item||incomeSaving)return;
    if(item.allowedWarehouses!==undefined&&incomeWarehouseRestriction(item)){clearItemSearch(form);alert(incomeWarehouseRestriction(item));return}
    clearItemSearch(form);
    if(incomeAssetItemId){
      const previous=currentIncomeAsset();
      if(!previous)return;
      try{window.SKPlazaIncomeAsset.validateBatch([...incomeDraft,previous])}
      catch(error){alert(error.message);return}
      incomeDraft.push(previous);
      clearIncomeAsset();
    }
    if(isFixedItem(item)){
      incomeAssetItemId=item.id;
      form.dispatchEvent(new Event('income-asset-change'));
      renderIncomeDraft();
      return;
    }
    const existing=incomeDraft.findIndex(row=>row.itemId===item.id&&!row.assetId&&!row.assetCandidate);
    if(existing!==-1){
      alert('Este elemento ya está en el ingreso. Ajusta la cantidad en su tarjeta.');
      $('#incomeDraft [data-income-quantity="'+existing+'"]')?.focus();
      return;
    }
    incomeDraft.push({itemId:item.id,itemName:itemRecordName(item),quantity:1,notes:''});
    renderIncomeDraft();
    $('#incomeDraft').lastElementChild?.focus();
  }
  function validateIncomeBatch(batch){
    for(const draft of batch){
      const item=findItem(draft.itemId),quantity=Number(draft.quantity);
      if(!item||item.deleted||item.active===false)throw new Error('Un elemento ya no está habilitado para ingresar. Revisa el registro.');
      if(item.allowedWarehouses!==undefined){
        const reason=draft.assetCandidate?window.SKSpareGroups.warehouseRestriction(item,'plaza'):incomeWarehouseRestriction(item,draft.assetId);
        if(reason)throw new Error(reason);
      }
      if(!Number.isFinite(quantity)||!(quantity>0))throw new Error((draft.itemName||itemName(item))+' · Cantidad mínima no válida');
      const fixed=isFixedItem(item),hasAsset=Boolean(draft.assetId||draft.assetCandidate);
      if(fixed!==hasAsset||fixed&&quantity!==1)throw new Error('Selecciona cada activo fijo por separado, con cantidad 1.');
      draft.quantity=quantity;
    }
    window.SKPlazaIncomeAsset?.validateBatch?.(batch);
  }
  function updateIncomeButtons(form){
    const selected=Boolean(incomeAssetItemId);
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=incomeSaving||(!selected&&!incomeDraft.length);
    submit.textContent=incomeSaving?'GUARDANDO…':'REGISTRAR INGRESO';
  }
  function incomePurpose(row){
    if(row.paraReparacion===true)return 'Para reparación';
    return row.incomeType||(row.paraReparacion===false?'Normal o retorno':'');
  }
  function incomeCard(row,index){
    const fixed=Boolean(row.assetId||row.assetCandidate),item=findItem(row.itemId);
    const details=fixed?[movementAssetLabel(row),incomePurpose(row),row.originMine,row.receivedState,row.notes].filter(Boolean).join(' · '):
      'Existencia disponible: '+itemAvailability(item)+' '+(item?.unit||item?.CI_UNIDAD_MEDIDA||'unidades');
    const quantity=fixed?'':draftQuantityControl('income',row,index);
    return `<article class="incomeSelectionCard deliverySelectionCard" tabindex="-1" aria-labelledby="incomeCardTitle-${index}">
      <div class="deliveryCardHead"><h3 id="incomeCardTitle-${index}">${window.SKSpareGroups.itemBadges(item)}${esc(row.itemName)}</h3>
        <button type="button" data-remove-income="${index}" aria-label="Quitar ${esc(row.itemName)}">Quitar</button></div>
      <small>${esc(details)}</small>${quantity}</article>`;
  }
  function renderIncomeDraft(){
    const host=$('#incomeDraft'),form=$('#incomeForm'),notes=form.elements.notes;
    updateIncomeButtons(form);
    notes.disabled=!incomeAssetItemId;
    notes.closest('label').hidden=notes.disabled;
    host.hidden=!incomeDraft.length;
    host.innerHTML=incomeDraft.map(incomeCard).join('');
  }
  const incomeSupplier = Object.freeze({id:'external:supplier', nombre:'Proveedor - Vendedor'});
  function incomeSource(id){
    return id===incomeSupplier.id ? incomeSupplier : (data.personal||[]).find(row=>row.id===id&&!row.deleted);
  }
  async function saveIncomeBatch(form){
    if(incomeSaving||(!incomeDraft.length&&!incomeAssetItemId))return false;
    if(form.elements.itemId.closest?.('label')?._validateItemSearch?.()===false)return false;
    let shift;try{shift=movementShift()}catch(error){alert(error.message);return false}
    incomeSaving=true;updateIncomeButtons(form);
    try{
      const batch=incomeDraft.map(row=>({...row}));
      if(incomeAssetItemId){const row=currentIncomeAsset();if(!row)return false;batch.push(row)}
      if(!batch.length){alert('Agrega por lo menos un elemento al ingreso.');return false}
      const broughtById=form.elements.broughtById.value;
      if(!broughtById){alert('Busca y selecciona quién trae.');return false}
      if(!validateIncomeCollaborator(broughtById))return false;
      validateIncomeBatch(batch);
      const stockItems=batch.filter(row=>!row.assetId&&!row.assetCandidate).map(row=>row.itemId);
      const stockIds=stockItems.map(id=>stockForItem(findItem(id),data)?.id).filter(Boolean);
      const next=movementSnapshot(data,'blendingIncomes',batch.map(row=>row.assetId).filter(Boolean),[...stockItems,...stockIds]);
      const person=incomeSource(broughtById),times=movementTimes(form),syncEventId=uuid(),newMarkedAssets=[];
      for(const draft of batch){
        let asset=null,balance={};
        if(draft.assetId||draft.assetCandidate){
          asset=window.SKPlazaIncomeAsset?.commit?.(draft,times.createdAt,person,next,times.recordedAt,shift)||null;
          if(!asset)throw new Error(`No fue posible preparar el activo ${draft.itemName}.`);
          if(draft.assetCandidate&&asset.markingPolicy==='letters-v1'&&!newMarkedAssets.some(row=>row.id===asset.id))newMarkedAssets.push(asset);
        }else{
          const item=findItem(draft.itemId),stocks=next.inventoryStock||(next.inventoryStock=[]);
          let stock=stockForItem(item,next);
          if(!stock){stock={id:'stock-'+draft.itemId,itemId:draft.itemId,quantity:0};stocks.push(stock)}
          const before=Number(stock.quantity??stock.cantidad??stock.stock??stock.existencia??0),after=before+draft.quantity;
          if(!Number.isFinite(before)||!Number.isFinite(after))throw new Error('Revisa la cantidad y la existencia de '+(draft.itemName||itemName(item))+'.');
          stock.quantity=after;stock.updatedAt=times.recordedAt;
          balance={balanceBefore:before,balanceAfter:after};
        }
        const row={id:uuid(),syncEventId,itemId:draft.itemId,itemName:draft.itemName,quantity:draft.quantity,notes:draft.notes||'',
          broughtById:person===incomeSupplier?'':broughtById,broughtByName:person?.nombre||'',broughtByDocument:person?.documento||'',
          assetId:asset?.id||draft.assetId||'',assetLabel:asset?assetLabel(asset):draft.assetLabel||'',
          ...(asset?{paraReparacion:draft.paraReparacion,minaActual:asset.minaActual,areaActual:asset.areaActual}:{}),
          ...(draft.incomeType?{incomeType:draft.incomeType,originMine:draft.originMine}:{}),
          ...(draft.receivedState?{receivedState:draft.receivedState}:{}),...(draft.recoveredLoss?{recoveredLoss:true}:{}),
          ...(draft.assetAvailabilityVersion===1?{assetAvailabilityVersion:1}:{}),...(draft.loanId?{loanId:draft.loanId}:{}),
          operatorId:user?.id||'',operatorDocument:user?.documento||'',operatorName:user?.nombre||'',...shift,...times,...balance,syncState:'pending'};
        (next.blendingIncomes||(next.blendingIncomes=[])).push(row);
      }
      form.inert=true;await persistLocalChange(next,['blendingIncomes','assets','inventoryStock']);
      incomeDraft=[];discardIncomeForm();renderRecentQueries();updatePendingBadge();
      if(!window.SKAssetMarking.saved(newMarkedAssets))await showSavedCheck('INGRESO REGISTRADO');
      setTimeout(()=>sync(true),0);return true;
    }catch(error){alert(error.message||'No fue posible guardar el registro.');return false}
    finally{form.inert=false;incomeSaving=false;updateIncomeButtons(form)}
  }
  function catalogHas(key,value){const clean=String(value||'').trim();if(!clean)return false;const catalog=window.SKFormOptions?.values?.(key)||[];return !catalog.length||catalog.some(option=>norm(option)===norm(clean))}
  function deliveryRecipientIssues(person){if(!person)return['funcionario'];const company=String(person.empresa||person.EMPRESA||'').trim(),area=String(person.area||person.AREA||'').trim(),cargo=String(person.cargo||person.CARGO||'').trim(),fields=[];if(!catalogHas('personal.company',company))fields.push('empresa');const validArea=area&&(window.SKFormOptions?.validPersonalArea?window.SKFormOptions.validPersonalArea(company,area):catalogHas('personal.area',area));if(!validArea)fields.push('área');if(!catalogHas('personal.role',cargo)||norm(cargo)==='no informado')fields.push('cargo');if(norm(area)==='seguridad fisica'&&norm(company)==='desmin')fields.push('empresa','área');return[...new Set(fields)]}
  function validateDeliveryRecipient(recipientId,{announce=true}={}){const person=(data.personal||[]).find(row=>row.id===recipientId&&!row.deleted);if(!person){if(announce)alert('No se puede registrar la entrega porque el funcionario seleccionado no aparece en Personal. Busca y selecciona nuevamente el funcionario.');return false}const fields=deliveryRecipientIssues(person);if(!fields.length)return true;const name=person.nombre||person.documento||'El funcionario seleccionado',securityConflict=norm(person.area||person.AREA)==='seguridad fisica'&&norm(person.empresa||person.EMPRESA)==='desmin';window.SKPlaza?.showRecipientEdit?.(person.id,fields);if(announce){const cause=securityConflict?'La combinación EMPRESA DESMIN y ÁREA Seguridad física no es válida.':'Uno o más datos ya no coinciden con las opciones vigentes del formulario de Personal.';alert(`Hay información del funcionario por actualizar.\n\n${name}\n\n${cause}\n\nCampo${fields.length>1?'s':''} a actualizar: ${fields.join(', ').toUpperCase()}.\n\n${window.SKPlaza?.canEditPerson?.(person)?'Usa EDITAR COLABORADOR para corregir la información.':'Solicita la corrección a un auxiliar o administrador.'}`)}return false}
  function validateIncomeCollaborator(personId,{announce=true}={}){const person=incomeSource(personId);if(person===incomeSupplier)return true;if(!person){if(announce)alert('No se puede registrar el ingreso porque la persona seleccionada no aparece en Personal. Busca y selecciona nuevamente quién trae.');return false}const fields=deliveryRecipientIssues(person);if(!fields.length)return true;const name=person.nombre||person.documento||'La persona seleccionada',securityConflict=norm(person.area||person.AREA)==='seguridad fisica'&&norm(person.empresa||person.EMPRESA)==='desmin';window.SKPlaza?.showIncomeCollaboratorEdit?.(person.id,fields);if(announce){const cause=securityConflict?'La combinación EMPRESA DESMIN y ÁREA Seguridad física no es válida.':'Uno o más datos ya no coinciden con las opciones vigentes del formulario de Personal.';alert(`Hay información de quien trae por actualizar.\n\n${name}\n\n${cause}\n\nCampo${fields.length>1?'s':''} a actualizar: ${fields.join(', ').toUpperCase()}.\n\n${window.SKPlaza?.canEditPerson?.(person)?'Usa EDITAR COLABORADOR para corregir la información.':'Solicita la corrección a un auxiliar o administrador.'}`)}return false}
  function recipientSnapshot(id){const person=(data.personal||[]).find(row=>row.id===id);return {recipientName:person?.nombre||[person?.primerNombre,person?.segundoNombre,person?.primerApellido,person?.segundoApellido].filter(Boolean).join(' '),recipientDocument:person?.documento||person?.document||'',recipientArea:person?.area||'',recipientCargo:person?.cargo||''}}
  async function saveDeliveryBatch(form){if(deliverySaving||(!deliveryDraft.length&&!form.elements.itemId.value))return false;if(form.elements.itemId.closest?.('label')?._validateItemSearch?.()===false)return false;let shift;try{shift=movementShift()}catch(error){alert(error.message);return false}deliverySaving=true;updateDeliveryButtons(form);try{const recipientCompany=deliveryMode==='warehouse'?'':form.elements.recipientCompany.value,recipientCompanies=deliveryMode==='loan'?['SK','DESMIN','ARIS MINING']:['SK','DESMIN'];if(deliveryMode!=='warehouse'&&!recipientCompanies.includes(recipientCompany)){alert('Selecciona la EMPRESA RECEPTORA: '+recipientCompanies.join(', ')+'.');return false}const batch=deliveryDraft.map(row=>({...row}));if(form.elements.itemId.value){const row=currentDeliveryItem();if(!row)return false;batch.push(row)}if(!batch.length){alert('Agrega por lo menos un elemento a la entrega.');return false}if(batch.some(row=>!allowsDeliveryItem(findItem(row.itemId)))){alert('Un elemento ya no está habilitado para esta salida. Revisa el registro.');return false}if(recipientCompany==='ARIS MINING'&&batch.some(row=>norm(row.deliveryType)!=='prestamo')){alert('ARIS MINING solo está disponible para préstamos.');return false}const incompleteEpp=batch.find(row=>replacementApplies(findItem(row.itemId),row)&&!validReplacement(row.bringsReplacement));if(incompleteEpp){alert(`Falta TRAE REPOSICIÓN para ${incompleteEpp.itemName||itemName(findItem(incompleteEpp.itemId))}. Selecciona SÍ, NO o PRIMERA ENTREGA en su tarjeta.`);return false}for(const row of batch)if(!replacementApplies(findItem(row.itemId),row))delete row.bringsReplacement;if(batch.some(row=>row.deliveryType==='PRÉSTAMO'&&!permitsLoan(findItem(row.itemId)))){alert('Uno de los elementos ya no permite préstamo. Revisa Criterios de inventario.');return false}const recipientId=form.elements.recipientId.value;if(!recipientId){alert('Busca y selecciona el colaborador que recibe.');return false}if(!validateDeliveryRecipient(recipientId)){pendingDeliveryAfterCollaborator=true;return false}pendingDeliveryAfterCollaborator=false;const seen=new Set();
    for(const draft of batch){
      if(draft.deliveryType==='PRÉSTAMO'&&draft.destination==='Producción'&&findItem(draft.itemId)?.allowedWarehouses!==undefined){
        const reason=window.SKSpareGroups.warehouseRestriction(findItem(draft.itemId),'production');
        if(reason){alert(reason);return false}
      }
      if(window.SKSpareGroups.isChainsawChain(findItem(draft.itemId))&&
          (draft.exitKind!=='warehouse'||draft.destinationWarehouseId!==warehouseId||draft.deliveryType!=='TRASLADO A BODEGAS')){
        alert('Vuelve a seleccionar la cadena 3/8 en Traslado a bodegas.');return false;
      }
      const key=deliveryLineKey(draft);
      if(seen.has(key)){showDuplicateDeliveryItem(draft);return false}
      seen.add(key);
      const quantityError=deliveryQuantityError(findItem(draft.itemId),draft.quantity);
      if(quantityError){alert(draft.itemName+' · '+quantityError);return false}
      if(!draft.assetId)continue;
      if(draft.areaActual&&!window.SKAssetRules.custodyAreas().includes(draft.areaActual)){alert('Selecciona el área que recibe el activo.');return false}
      if(draft.quantity!==1){alert('Cada activo fijo se entrega por separado con cantidad 1.');return false}
      const asset=(data.assets||[]).find(row=>row.id===draft.assetId);if(window.SKAssetHistory?.isLost?.(asset)){alert('Extravío · Entrega bloqueada. Registra su ingreso en Plaza Blending.');return false}if(!assetAvailableForDelivery(asset)){alert('El activo '+(draft.assetLabel||draft.itemName||'seleccionado')+' ya no está disponible en Bodega de Superficie. Revisa su última novedad antes de entregarlo.');return false}if(draft.deliveryType==='ASIGNACIÓN'){if(draft.destination===externalAssetDestination){delete draft.destinationArea;draft.destinationAreaMode='manual';continue}const person=(data.personal||[]).find(row=>row.id===recipientId),area=matchedAssignmentArea(draft.destinationAreaMode==='manual'?draft.destinationArea:person?.area);if(!area){alert('Selecciona el inventario del área para '+(draft.itemName||'el activo')+'. Puedes elegirlo manualmente aunque el funcionario tenga otra área.');return false}draft.destinationArea=area;draft.destination='Inventario de '+area;}}const stockIds=batch.map(row=>{const item=findItem(row.itemId);return item&&stockForItem(item,data)?.id}).filter(Boolean);
    const next=movementSnapshot(data,'blendingDeliveries',batch.map(row=>row.assetId).filter(Boolean),[...stockIds,...batch.map(row=>row.itemId)]);const times=movementTimes(form),syncEventId=uuid(),runningBalances=new Map();for(const draft of batch){const rowId=uuid(),item=findItem(draft.itemId),stock=item?stockForItem(item,next):null,isFixed=Boolean(draft.assetId)||Boolean(item&&isFixedItem(item));let balanceBefore=null,balanceAfter=null;if(!isFixed){const stockKey=String(stock?.id||stock?.itemId||draft.itemId||itemName(item));const starting=runningBalances.has(stockKey)?runningBalances.get(stockKey):Number(stock?.quantity??stock?.cantidad??stock?.stock??stock?.existencia??0);balanceBefore=Number.isFinite(starting)?starting:0;balanceAfter=balanceBefore-Number(draft.quantity||0);if(balanceAfter<0)throw new Error('La cantidad ingresada supera la disponibilidad de '+(draft.itemName||'este elemento')+'.');runningBalances.set(stockKey,balanceAfter);if(stock){stock.quantity=balanceAfter;stock.updatedAt=times.recordedAt}}const row={id:rowId,syncEventId,...draft,recipientId,...(draft.exitKind==='warehouse'?{}:{recipientCompany}),...recipientSnapshot(recipientId),operatorId:user?.id||'',operatorDocument:user?.documento||'',operatorName:user?.nombre||'',...shift,...times,syncState:'pending',...(isFixed?{}:{balanceBefore,balanceAfter})};(next.blendingDeliveries||(next.blendingDeliveries=[])).push(row);const asset=(next.assets||[]).find(item=>item.id===draft.assetId);if(asset){asset.ubicacion=draft.destination||'Operación';asset.minaActual='Sandra K';asset.areaActual=draft.areaActual||'';asset.updatedAt=times.recordedAt;asset.syncState='pending'}}form.inert=true;await persistLocalChange(next,['blendingDeliveries','assets','inventoryStock']);deliveryDraft=[];discardDeliveryForm();renderRecentQueries();updatePendingBadge();await showSavedCheck(deliveryMode==='loan'?'PRÉSTAMO REGISTRADO':deliveryMode==='warehouse'?'TRASLADO A '+warehouseLabel().toUpperCase()+' REGISTRADO':'ENTREGA REGISTRADA');setTimeout(()=>sync(true),0);return true}catch(error){alert(error.message||'No fue posible guardar el registro.');return false}finally{form.inert=false;deliverySaving=false;updateDeliveryButtons(form)}}
  function pendingCount(){const events=new Set();for(const name of ['personal','assets','blendingIncomes','blendingDeliveries'])for(const row of data[name]||[])if(row.syncState==='pending')events.add(`${name}:${row.syncEventId||row.id}`);return events.size}
  function setSyncButtonText(value){const label=$('#syncBtnLabel'),button=$('#syncBtn');if(label)label.textContent=value.replace(/^☁\s*/, '');if(button){button.setAttribute('aria-label',label?.textContent||value);button.title=label?.textContent||value}}
  function updatePendingBadge(state='idle'){const badge=$('#pendingBadge');if(!badge)return;const count=pendingCount();badge.hidden=false;badge.className='pendingBadge';badge.removeAttribute('title');badge.removeAttribute('aria-label');if(state==='syncing'){badge.classList.add('retrying');badge.textContent=count?String(count):'↻';badge.title=count?`${count} ${count===1?'evento pendiente':'eventos pendientes'} · sincronizando`:'Sincronizando';badge.setAttribute('aria-label',badge.title);return}if(state==='retrying'){badge.classList.add('retrying');badge.textContent=count?String(count):'↻';badge.title=count?`${count} ${count===1?'evento pendiente':'eventos pendientes'} · reintentando`:'Reconectando';return}if(state==='error'){badge.classList.add('error');badge.textContent=count?String(count):'!';badge.title=count?`${count} ${count===1?'evento pendiente':'eventos pendientes'}`:'Sin conexión con la base central';return}if(count){badge.classList.add('pending');badge.textContent=String(count);badge.title=`${count} ${count===1?'evento por sincronizar':'eventos por sincronizar'}`;badge.setAttribute('aria-label',badge.title)}else{badge.classList.add('synced');badge.textContent='✓';badge.title='Todo sincronizado';badge.setAttribute('aria-label','Todo sincronizado')}}
  function showLastSync(value){const el=$('#headerLastSync');if(!el)return;const stamp=value||localStorage.getItem('skPlazaLastSync');if(!stamp){el.textContent='SIN SINCRONIZAR';return}const date=new Date(stamp);el.textContent=Number.isNaN(date.getTime())?'SIN SINCRONIZAR':`Sinc. ${date.getDate()}/${date.getMonth()+1} ${date.toLocaleTimeString('es-CO',{hour:'numeric',minute:'2-digit'})}`}

  // El calendario usa la hora de la operación en Colombia, independiente del dispositivo.
  function canEditMovementTime(){
    return ['plaza_assistant','plaza_supervisor','plaza_admin'].includes(user?.role);
  }
  function movementTimeChanged(form){
    const {movementDay, movementHour}=form.elements;
    return movementDay.value!==movementDay.defaultValue || movementHour.value!==movementHour.defaultValue;
  }
  function resetMovementTime(form){
    const {movementDay, movementHour}=form.elements;
    const {date,time}=window.SKAssetHistory.localTime(new Date());
    const locked=!canEditMovementTime();
    movementHour.step='1';
    movementDay.disabled=movementHour.disabled=locked;
    movementDay.defaultValue=movementDay.value=date;
    movementHour.defaultValue=movementHour.value=time;
  }
  function refreshMovementTimeAccess(){
    for(const day of document.querySelectorAll('input[name="movementDay"]')){
      if(!day.defaultValue || day.disabled===canEditMovementTime())resetMovementTime(day.form);
    }
  }
  function movementTimes(form, now=new Date()){
    const recordedAt=now.toISOString();
    let createdAt=recordedAt;
    if(canEditMovementTime() && movementTimeChanged(form)){
      const day=form.elements.movementDay.value, hour=form.elements.movementHour.value;
      const occurred=new Date(day+'T'+hour+'-05:00');
      if(!Number.isFinite(occurred.getTime()))throw new Error('Completa la fecha y la hora del movimiento.');
      const {date,time}=window.SKAssetHistory.localTime(occurred);
      if(date!==day || time!==hour.slice(0,5))throw new Error('Revisa la fecha y la hora del movimiento.');
      if(occurred>now)throw new Error('La fecha y la hora del movimiento no pueden ser futuras.');
      createdAt=occurred.toISOString();
    }
    return {createdAt,recordedAt,updatedAt:recordedAt};
  }
  // Turnos de ocho horas desde las 06:00 en Colombia (11:00 UTC).
  const plazaShiftId=(now=Date.now())=>Math.floor((now-11*3600000)/(8*3600000));
  const shiftStorageKey=()=>`skPlazaShift:${user?.documento||''}`;
  const shiftPeople=()=> (data.personal||[]).filter(person=>!person.deleted&&person.active!==false&&String(person.documento||'').trim());
  const shiftName=person=>person.nombre||[person.primerNombre,person.segundoNombre,person.primerApellido,person.segundoApellido].filter(Boolean).join(' ')||String(person.documento);
  function selectedShiftPerson(){
    if(!user)return null;
    let selection;
    try{selection=JSON.parse(sessionStorage.getItem(shiftStorageKey())||'null')}catch(_){}
    if(selection?.shift===plazaShiftId()){
      return shiftPeople().find(person=>String(person.documento)===selection.document)||null;
    }
    return null;
  }
  function renderShiftStatus(){
    const field=$('#plazaShift'),search=$('#plazaShiftSearch'),clear=$('#plazaShiftClear'),results=$('#plazaShiftResults'),status=$('#plazaShiftStatus');
    if(!field||!search)return;
    const person=selectedShiftPerson(),wasSelected=search.readOnly;
    field.hidden=!user||currentView!=='home';
    search.readOnly=Boolean(person);
    if(person)search.value=shiftName(person);
    else if(wasSelected)search.value='';
    clear.hidden=!person;
    if(field.hidden||person||wasSelected){results.innerHTML='';results.hidden=true}
    status.hidden=Boolean(person);
    status.textContent=person?'':'Selecciona quién está de turno antes de guardar un movimiento.';
    const summary=$('#plazaShiftSummary');
    summary.hidden=!user||currentView==='home';
    $('#plazaShiftName').textContent=person?shiftName(person):'Sin seleccionar';
  }
  function renderShiftResults(){
    if(currentView!=='home'||!user||selectedShiftPerson())return;
    const search=$('#plazaShiftSearch'),results=$('#plazaShiftResults'),query=norm(search.value);
    const matches=shiftPeople().filter(person=>norm(shiftName(person)+' '+person.documento).includes(query))
      .sort((a,b)=>shiftName(a).localeCompare(shiftName(b),'es')).slice(0,30);
    results.innerHTML=matches.map(person=>`<button type="button" data-shift-person="${esc(person.documento)}"><b>${esc(shiftName(person))}</b><span>${esc(person.documento)}</span></button>`).join('')||'<small>Sin coincidencias</small>';
    results.hidden=false;
  }
  function movementShift(){
    const person=selectedShiftPerson();
    if(!person){
      renderShiftStatus();
      throw new Error('Selecciona al bodeguero o bodeguera de turno en Inicio antes de guardar.');
    }
    return {shiftKeeperId:person.id,shiftKeeperDocument:String(person.documento),shiftKeeperName:shiftName(person)};
  }
  function saveShiftSelection(documento){
    if(documento)sessionStorage.setItem(shiftStorageKey(),JSON.stringify({shift:plazaShiftId(),document:documento}));
    else sessionStorage.removeItem(shiftStorageKey());
    renderShiftStatus();
  }
  $('#plazaShiftSearch')?.addEventListener('input',renderShiftResults);
  $('#plazaShiftSearch')?.addEventListener('focus',renderShiftResults);
  $('#plazaShift')?.addEventListener('focusout',event=>{
    if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))$('#plazaShiftResults').hidden=true;
  });
  $('#plazaShiftResults')?.addEventListener('pointerdown',event=>{
    if(event.button===0&&event.target.closest('[data-shift-person]'))event.preventDefault();
  });
  $('body')?.addEventListener('pointerdown',event=>{
    const results=$('#plazaShiftResults');
    if(!results.hidden&&!$('#plazaShift').contains(event.target))results.hidden=true;
  });
  $('#plazaShiftResults')?.addEventListener('click',event=>{
    const button=event.target.closest('[data-shift-person]');
    if(!user||currentView!=='home'||!button)return;
    if(!shiftPeople().some(person=>String(person.documento)===button.dataset.shiftPerson)){renderShiftResults();return}
    saveShiftSelection(button.dataset.shiftPerson);
    $('#plazaShiftSearch').focus();
  });
  $('#plazaShiftClear')?.addEventListener('click',()=>{
    if(!user||currentView!=='home')return;
    saveShiftSelection('');
    $('#plazaShiftSearch').focus();
    renderShiftResults();
  });
  $('#plazaShiftInfo')?.addEventListener('click',()=>{
    const help=$('#plazaShiftHelp');
    help.hidden=!help.hidden;
    $('#plazaShiftInfo').setAttribute('aria-expanded',String(!help.hidden));
  });
  function render(){showLastSync();renderShiftStatus();const incomeId=$('#incomeForm').elements.itemId.value,deliveryId=$('#deliveryForm').elements.itemId.value;const criteria=(data.inventoryCriteria||[]).filter(item=>!item.deleted&&item.active!==false);$('#incomeForm').elements.itemId.innerHTML=options(criteria,item=>itemName(item)||'Elemento');$('#deliveryForm').elements.itemId.innerHTML=options(deliveryCatalog(),item=>itemName(item)||'Elemento');$('#incomeForm').elements.itemId.value=incomeId;$('#deliveryForm').elements.itemId.value=deliveryId;refreshRecentItemFilters();refreshItemSearches();renderIncomeDraft();window.SKPlaza?.renderRecipients?.();const collaborator=(data.personal||[]).find(person=>person.id===user?.id||String(person.documento||'')===String(user?.documento||''));$('#userName').textContent=collaborator?.nombre||user?.nombre||user?.documento||'';$('#homeUserRole').textContent='Rol en Plaza: '+({plaza_assistant:'Auxiliar',plaza_admin:'Administrador',plaza_supervisor:'Supervisor/a',plaza_operator:'Bodeguero/a'}[user?.role]||'Sin confirmar');updateDeliveryFields();updatePendingBadge();renderRecentQueries();renderInventoryQueries();window.SKPlazaReturns?.refresh()}
  function overlayPendingStock(snapshot){
    const stocks=snapshot.inventoryStock||(snapshot.inventoryStock=[]);
    const changes=[...(snapshot.blendingIncomes||[]).map(row=>({row,sign:1})),...(snapshot.blendingDeliveries||[]).map(row=>({row,sign:row.movementType==='DEVOLUCIÓN'?1:-1}))];
    for(const {row,sign} of changes){if(row.syncState!=='pending'||row.assetId||!row.itemId)continue;let stock=stocks.find(entry=>entry.itemId===row.itemId);if(!stock){stock={id:'stock-'+row.itemId,itemId:row.itemId,quantity:0};stocks.push(stock)}stock.quantity=(Number(stock.quantity)||0)+sign*Number(row.quantity||0);stock.updatedAt=row.updatedAt;}
  }
  function scheduleRetry(){clearTimeout(retryTimer);const delays=[3000,8000,20000,45000],delay=delays[Math.min(retryAttempts,delays.length-1)];retryAttempts++;const state=retryAttempts>=4?'error':'retrying';updatePendingBadge(state);$('#syncStatus').textContent=state==='error'?'Sincronización pendiente · se reintentará automáticamente':'Reconectando automáticamente…';retryTimer=setTimeout(()=>sync(true),delay)}
  const syncStores=['assets','blendingIncomes','blendingDeliveries'];
  // Las copias antiguas pueden conservar huecos entre filas válidas.
  function compactPlazaRows(snapshot){
    for(const name of ['personal','inventoryCriteria','inventoryStock','warehouseQuantityHistory','novelties','closedTestAssets',...syncStores]){
      const rows=snapshot[name];
      if(Array.isArray(rows)&&rows.findIndex(row=>row==null)!==-1)
        snapshot[name]=rows.filter(row=>row!=null);
    }
  }
  function closedPlazaAssetIds(snapshot){
    return new Set((snapshot.closedTestAssets||[]).map(asset=>asset.id).filter(Boolean));
  }
  function isClosedPlazaRow(closed,name,row){
    return closed.has(name==='assets'?row.id:row.assetId);
  }
  // Un servidor anterior reasignaría la propiedad al recibir un TRASLADO.
  function requiresAssetCustody(row){
    return Boolean(row.assetId)&&(typeof row.paraReparacion==='boolean'||row.areaActual!==undefined||
      row.incomeType==='TRASLADO'||row.exitKind==='mine'&&row.deliveryType==='TRASLADO');
  }
  function samePendingRow(a,b){
    const clean=row=>{const copy={...row};delete copy.syncError;return JSON.stringify(copy)};
    return Boolean(a&&b&&clean(a)===clean(b));
  }
  function reconcilePlazaSnapshot(result,sent,previous){
    if(!result||result.ok!==true||!result.data||typeof result.data!=='object'||Array.isArray(result.data))throw new Error('La base central no devolvió los registros confirmados. Los pendientes se conservaron.');
    const incoming=JSON.parse(JSON.stringify(result.data));
    if(previous?.historyState?.version===1&&incoming.historyState?.version!==1)throw new Error('El servicio no confirmó la base del historial. Se conservó la copia anterior.');
    if(!Array.isArray(incoming.warehouseQuantityHistory)&&Array.isArray(previous?.warehouseQuantityHistory))
      incoming.warehouseQuantityHistory=previous.warehouseQuantityHistory;
    const aliases={personal:['people','personnel'],inventoryCriteria:['criteria','criteriosInventario'],inventoryStock:['stock','existencias'],assets:['fixedAssets','activosFijos']};
    for(const [name,alternatives] of Object.entries(aliases))if(!Array.isArray(incoming[name]))incoming[name]=alternatives.map(key=>incoming[key]).find(Array.isArray);
    for(const name of ['personal','inventoryCriteria','inventoryStock',...syncStores])if(!Array.isArray(incoming[name]))throw new Error('La respuesta central está incompleta. Los pendientes se conservaron.');
    compactPlazaRows(incoming);
    const closed=closedPlazaAssetIds(previous);
    for(const id of closedPlazaAssetIds(incoming))closed.add(id);
    incoming.closedTestAssets=Array.from(closed,id=>({id}));
    const receipts=result.syncProtocol==='plaza-receipts-v1';
    if(receipts&&syncStores.some(name=>!Array.isArray(result.acknowledgements?.[name])||result.acknowledgements[name].some(receipt=>!receipt?.id)))throw new Error('Faltan las confirmaciones individuales. Los pendientes se conservaron.');
    if(receipts)for(const name of syncStores){
      const acknowledgements=new Map(result.acknowledgements[name].map(row=>[row.id,row]));
      const remote=new Map(incoming[name].map(row=>[row.id,row]));
      for(const row of sent[name]){
        const receipt=acknowledgements.get(row.id),accepted=['accepted','already-applied'].includes(receipt?.status);
        if(isClosedPlazaRow(closed,name,row)&&receipt?.code==='test-asset-closed'&&receipt.status==='rejected')continue;
        if(!receipt||(!accepted&&receipt.status!=='rejected')||(accepted&&(!remote.has(row.id)||remote.get(row.id).syncState==='pending'))||(!accepted&&remote.has(row.id)))throw new Error('La confirmación individual está incompleta o no coincide con los registros centrales. Los pendientes se conservaron.');
      }
    }
    // Los movimientos se concilian antes de los activos: un activo con un movimiento
    // aún pendiente debe conservar también su estado local.
    for(const name of ['blendingIncomes','blendingDeliveries','assets']){
      const sentRows=new Map(sent[name].map(row=>[row.id,row])),remote=new Map(incoming[name].filter(row=>!isClosedPlazaRow(closed,name,row)).map(row=>[row.id,row]));
      const acknowledgements=new Map(receipts?result.acknowledgements[name].map(row=>[row.id,row]):[]);
      for(const row of previous[name]||[]){
        if(row.syncState!=='pending'||isClosedPlazaRow(closed,name,row))continue;
        const original=sentRows.get(row.id),receipt=acknowledgements.get(row.id),central=remote.get(row.id);
        const dependent=name==='assets'&&['blendingIncomes','blendingDeliveries'].some(store=>incoming[store].some(movement=>movement.assetId===row.id&&movement.syncState==='pending'));
        const unchanged=samePendingRow(row,original),confirmed=unchanged&&!dependent&&central&&central.syncState!=='pending'&&(!receipts||['accepted','already-applied'].includes(receipt?.status));
        if(confirmed){const accepted={...central,syncState:'synced'};delete accepted.syncError;remote.set(row.id,accepted)}
        else{
          const pending={...row,syncState:'pending'};
          if(name==='assets'&&central){
            // La ficha pendiente pudo originarse antes de conocer el área del alta.
            if(central.isTestAsset===true)pending.isTestAsset=true;
            else delete pending.isTestAsset;
            const initial=window.SKAssetRules.custody(central).initial;
            if(initial)pending.areaInicial=initial;
          }
          if(name==='assets'&&central&&typeof central.requiresWarehouseIncome==='boolean'){
            pending.requiresWarehouseIncome=central.requiresWarehouseIncome;
            pending.warehouseIncomeReason=central.warehouseIncomeReason||'';
            pending.warehouseIncomeRequiredAt=central.warehouseIncomeRequiredAt||'';
            pending.repairStartedAt=central.repairStartedAt||'';
          }
          // Se conserva el movimiento rechazado para revisión, sin desbloquear la ficha central.
          if(dependent&&window.SKAssetHistory.isLost(central)&&['blendingIncomes','blendingDeliveries'].some(store=>
            incoming[store].some(movement=>movement.assetId===row.id&&movement.syncState==='pending'&&movement.syncError))){
            window.SKAssetHistory.preserveLastNovelty(pending,central);
          }
          if(unchanged&&!dependent)pending.syncError=receipt?.error||'La base central no confirmó este registro; se conserva pendiente.';
          remote.set(row.id,pending);
        }
      }
      incoming[name]=[...remote.values()];
    }
    const people=new Map(incoming.personal.map(row=>[row.id,row]));
    for(const row of previous.personal||[])if(row.syncState==='pending')people.set(row.id,row);
    incoming.personal=[...people.values()];
    overlayPendingStock(incoming);
    return {...previous,...incoming,capabilities:result.capabilities||{}};
  }
  async function syncPendingCollaborators(){
    const pending=(data.personal||[]).filter(person=>person.syncState==='pending'&&!person.deleted&&!person.pendingConflict);
    for(const person of pending){
      const sent=JSON.parse(JSON.stringify(person)),localId=person.id;
      try{
        const result=await post({action:'plazaCollaborator',token,collaborator:sent,update:person.pendingOperation!=='create'});
        const collision=result.exists&&person.pendingOperation==='create'&&['nombre','empresa','area','cargo','telefono'].some(field=>norm(sent[field]||(field==='cargo'?'No informado':''))!==norm(result.user?.[field]||(field==='cargo'?'No informado':'')));
        if(!result?.user?.id)throw new Error('No fue posible confirmar el colaborador en la base central.');if(localSaveTask)await localSaveTask;
        const index=(data.personal||[]).findIndex(row=>row.id===localId),current=index>=0?data.personal[index]:person;
        const confirmed=collision?{...result.user,...current,id:result.user.id,syncState:'pending',pendingOperation:'update',pendingConflict:true,syncError:'El documento ya existe con otros datos. Requiere revisión administrativa.'}:samePendingRow(current,sent)?{...sent,...result.user}:{...result.user,...current,id:result.user.id};
        if(!collision&&samePendingRow(current,sent)){delete confirmed.syncState;delete confirmed.pendingOperation;delete confirmed.syncError}
        if(index>=0)data.personal[index]=confirmed;else(data.personal||(data.personal=[])).push(confirmed);
        data.personal=data.personal.filter(row=>row.id!==confirmed.id||row===confirmed);
        if(localId!==confirmed.id){for(const delivery of data.blendingDeliveries||[]){if(delivery.recipientId===localId)delivery.recipientId=confirmed.id;if(delivery.returnedById===localId)delivery.returnedById=confirmed.id}for(const income of data.blendingIncomes||[])if(income.broughtById===localId)income.broughtById=confirmed.id}
      }catch(error){
        if(/no tiene acceso (?:a Plaza Blending|operativo)|(?:cuenta|equipo) ya no tiene acceso/i.test(error.message)){deviceAccess.revokeToken(token);logout();return false}
      if(/sesión venció|sesión no válida/i.test(error.message))throw error;
        const current=(data.personal||[]).find(row=>row.id===localId);if(current)current.syncError=String(error.message||error);
      }
      await window.SKPlazaLocal.write(data);
    }
  }
  async function sync(silent=false){
    if(!appReady||!token||!user||!sessionPolicy.check())return false;
    if(syncRunning){syncQueued=true;return false}
    if(!navigator.onLine){scheduleRetry();return false}
    const syncButton=$('#syncBtn'),ownsButton=Boolean(syncButton&&syncButton.dataset.busy!=='true');
    if(ownsButton){syncButton.disabled=true;syncButton.classList.add('isSyncing');setSyncButtonText('☁ SINCRONIZANDO')}
    let finishSync;
    activeSyncDone=new Promise(resolve=>{finishSync=resolve;});
    syncRunning=true;lastSyncAttempt=Date.now();clearTimeout(retryTimer);retryTimer=0;
    try{
      $('#syncStatus').textContent='Sincronizando…';updatePendingBadge('syncing');if(localSaveTask)await localSaveTask;
      await syncPendingCollaborators();
      const sent=JSON.parse(JSON.stringify(Object.fromEntries(syncStores.map(name=>[name,(data[name]||[]).filter(row=>row.syncState==='pending')]))));
      let loanServiceError='';
      const loanRow=row=>row.movementType==='DEVOLUCIÓN'||norm(row.deliveryType)==='prestamo';
      const custodyRows=[...sent.blendingIncomes,...sent.blendingDeliveries].filter(requiresAssetCustody);
      if(custodyRows.length||sent.blendingDeliveries.some(row=>row.exitKind==='mine'||satellites[row.destinationWarehouseId]||loanRow(row))){
        const probe=await post({action:'plazaSync',token,data:{},operationalHistoryV1:true});
        const holdCustody=custodyRows.length&&probe.capabilities?.assetCustodyV1!==true;
        const held=sent.blendingDeliveries.filter(row=>{
          if(satellites[row.destinationWarehouseId])return probe.capabilities?.[row.destinationWarehouseId+'WarehouseV1']!==true;
          if(row.exitKind!=='mine')return loanRow(row)&&probe.capabilities?.inventoryLoansV1!==true;
          if(row.deliveryType==='SALIDA A REPARACIÓN'&&row.destinationMine!=='Segovia')return probe.capabilities?.mineRepairDestinationV1!==true;
          if(row.destinationMine==='Segovia'&&row.deliveryType!=='SALIDA A REPARACIÓN')return probe.capabilities?.mineSegoviaRepairOnly!==true;
          return probe.capabilities?.mineReturnOwnerV2!==true||row.destinationMine==='Segovia'&&probe.capabilities?.mineSegoviaV1!==true;
        });
        if(holdCustody||held.length){
          loanServiceError=holdCustody?'Movimiento guardado. Falta actualizar el servicio central para sincronizar la ubicación sin cambiar la propiedad.':held.some(row=>satellites[row.destinationWarehouseId])?'Traslado guardado. Actualiza el servicio central para sincronizar los traslados a esta bodega.':held.some(row=>row.exitKind==='mine')?'Salida guardada. Falta actualizar el servicio central para sincronizar Fuera de mina.':'El registro está guardado. Falta actualizar el servicio central para sincronizar préstamos y retornos.';
          const heldAssets=new Set(held.map(row=>row.assetId).filter(Boolean)),heldIds=new Set(held.map(row=>row.id));
          if(holdCustody)for(const row of custodyRows)heldAssets.add(row.assetId);
          // Mantener juntos los movimientos sucesivos del mismo activo mientras espera el servidor.
          for(const name of syncStores)sent[name]=sent[name].filter(row=>!heldAssets.has(name==='assets'?row.id:row.assetId)&&!heldIds.has(row.id));
          for(const row of data.blendingDeliveries||[])if(heldIds.has(row.id))row.syncError=loanServiceError;
          await window.SKPlazaLocal.write(data);
          if(!syncStores.some(name=>sent[name].length))throw new Error(loanServiceError);
        }
      }
      const syncToken=token;
      const result=await post({action:'plazaSync',token:syncToken,includeQuantityHistory:!Array.isArray(data.warehouseQuantityHistory),syncProtocol:'plaza-receipts-v1',since:silent&&collaboratorRevisionApi&&collaboratorRevisionApi===api()?(localStorage.getItem('skPlazaServerUpdatedAt')||''):'',data:sent,operationalHistoryV1:true,...(data.capabilities?.assetAvailabilityV1===true?{assetAvailabilityVersion:1}:{})});
      if(!result||result.ok!==true)throw new Error('No se recibió confirmación de la base central.');
      const principalChanged=typeof result.sessionPrincipal==='boolean' && result.sessionPrincipal!==(user?.principal===true);
      if(syncToken===token && ['plaza_operator','plaza_assistant','plaza_supervisor','plaza_admin'].includes(result.sessionRole) && (result.sessionRole!==user?.role||principalChanged)){
        user={...user,role:result.sessionRole,...(principalChanged?{principal:result.sessionPrincipal}:{})};
        sessionStorage.setItem('skPlazaUser',JSON.stringify(user));
        const cached=deviceAccess.byToken(token);
        if(cached)deviceAccess.refresh(token,{...cached,user});
        refreshMovementTimeAccess();
      }
      if(result.notModified){
        if(syncStores.some(name=>sent[name].length))throw new Error('La base central no confirmó los registros enviados. Se conservaron pendientes.');
        data.capabilities=result.capabilities||data.capabilities||{};
      }else{
        // A new local record can be saved while IndexedDB commits the response.
        // Reconcile again if memory changed during that write, retaining those pending rows.
        for(;;){
          if(localSaveTask)await localSaveTask;
          const before=JSON.stringify(data),reconciled=reconcilePlazaSnapshot(result,sent,data);
          await window.SKPlazaLocal.write(reconciled);
          if(localSaveTask)await localSaveTask;
          if(JSON.stringify(data)===before){data=reconciled;break}
        }
      }
      collaboratorRevisionApi=result.capabilities?.collaboratorRevisionsV1===true?api():'';
      const serverUpdatedAt=result.updatedAt||result.data?.updatedAt;
      if(serverUpdatedAt)localStorage.setItem('skPlazaServerUpdatedAt',serverUpdatedAt);
      if(!silent){historyService?.clear();historyQueries.clear();}
      const pending=pendingCount();syncRenderPending=true;refreshSyncedView();
      if(currentView==='income'||currentView==='delivery')$('#'+currentView+'ItemField')._refreshItemAvailability?.();
      if(pending){
        scheduleRetry();
        const firstError=loanServiceError||['personal',...syncStores].flatMap(name=>data[name]||[]).find(row=>row.syncState==='pending'&&row.syncError)?.syncError||'';
        $('#syncStatus').textContent=`Sincronización parcial · ${pending} ${pending===1?'evento pendiente':'eventos pendientes'}${firstError?' · '+firstError:''}`;
        if(firstError)window.SKPlazaReturns?.setSyncError?.(firstError);
        if(!silent&&firstError)alert($('#syncStatus').textContent);
        return false;
      }
      sessionPolicy.synced(syncToken);const syncedAt=new Date().toISOString();localStorage.setItem('skPlazaLastSync',syncedAt);retryAttempts=0;
      updatePendingBadge();showLastSync(syncedAt);$('#syncStatus').textContent=`Sincronizado${result.notModified?' · sin cambios':''} · ${new Date().toLocaleString('es-CO')}`;
      return true;
    }catch(error){
      if(/no tiene acceso (?:a Plaza Blending|operativo)|(?:cuenta|equipo) ya no tiene acceso/i.test(error.message)){deviceAccess.revokeToken(token);logout();return false}
      if(window.SKEntry.rejected(error.message))return false;
      scheduleRetry();$('#syncStatus').textContent='Sincronización pendiente · '+String(error.message||error);
      const hasReturns=(data.blendingDeliveries||[]).some(row=>row.syncState==='pending'&&(row.movementType==='DEVOLUCIÓN'||norm(row.deliveryType)==='prestamo'));
      if(hasReturns)window.SKPlazaReturns?.setSyncError?.(error.message);
      if(!silent)alert('Los registros pendientes se conservan en este dispositivo. '+String(error.message||error));
      return false;
    }finally{
      syncRunning=false;activeSyncDone=null;finishSync();
      if(ownsButton){syncButton.disabled=false;syncButton.classList.remove('isSyncing');setSyncButtonText('☁ SINCRONIZAR')}
      if(syncQueued){syncQueued=false;setTimeout(()=>sync(true),0)}
    }
  }

  function refreshSyncedView(){
    if(!syncRenderPending||document.hidden||hasUnsavedData()||$('#collaboratorDialog')?.hidden===false)return;
    syncRenderPending=false;render();window.dispatchEvent(new Event('skplaza-synced'));
  }
  function refreshSharedData(){
    refreshSyncedView();
    if(!token||!user||!navigator.onLine||document.hidden||syncRunning||retryTimer||Date.now()-lastSyncAttempt<30000)return;
    sync(true);
  }
  function periodicSync(){
    if(user)renderShiftStatus();
    if(token&&user&&navigator.onLine&&!syncRunning)sync(true);
  }

  async function prepareUpdate(){
    const session=token,status=$('#syncStatus');
    const stop=message=>{status.textContent=message;return false;};
    const authorized=()=>Boolean(session&&session===token&&appReady&&user&&sessionPolicy.check());
    const hasDraft=()=>hasUnsavedData()||incomeSaving||deliverySaving||incomeDraft.length||deliveryDraft.length||$('#collaboratorDialog')?.hidden===false;
    const dirty=row=>row&&(row.syncState==='pending'||row.syncState==='rejected'||row.syncState==='error'||row.syncError||row.syncRejected||row.pendingConflict||row.pending||row.bridgePending||['pending','error','rejected'].includes(row.status));
    const outstanding=snapshot=>['personal',...syncStores].flatMap(name=>(snapshot[name]||[]).filter(dirty));
    async function readWhenIdle(){
      for(;;){
        if(localSaveTask)await localSaveTask;
        if(activeSyncDone)await activeSyncDone;
        const snapshot=await window.SKPlazaLocal.peek();
        if(!localSaveTask&&!activeSyncDone)return snapshot;
      }
    }
    try{
      if(!authorized())return stop('Inicia sesión en Plaza Blending para sincronizar antes de actualizar.');
      const before=await readWhenIdle();
      if(!authorized())return false;
      if(hasDraft())return stop('Guarda o cancela el registro abierto antes de actualizar Plaza Blending.');
      if(!navigator.onLine)return stop('Conéctate para sincronizar antes de actualizar Plaza Blending.');
      for(const name of ['personal',...syncStores]){
        const stored=(before[name]||[]).filter(dirty);
        if(!stored.length)continue;
        const queued=new Map((data[name]||[]).filter(row=>row.syncState==='pending').map(row=>[row.id,row]));
        for(const row of stored){
          if(!row.id||!samePendingRow(row,queued.get(row.id)))return stop('Actualización aplazada. '+(row.syncError||'Hay un registro local pendiente de revisión.'));
        }
      }
      // El envío habitual conserva sus validaciones y recibos individuales.
      if(!await sync(true))return stop('Actualización aplazada. '+(status.textContent||'La sincronización no se confirmó.'));
      const after=await readWhenIdle();
      if(!authorized())return false;
      if(hasDraft())return stop('Guarda o cancela el registro abierto antes de actualizar Plaza Blending.');
      const pending=[...outstanding(after),...outstanding(data)];
      if(pending.length)return stop('Actualización aplazada. '+(pending.find(row=>row.syncError)?.syncError||'Hay registros por sincronizar o revisar.'));
      return true;
    }catch(error){return stop('Actualización aplazada. '+(error?.message||'No se pudo verificar la copia local.'));}
  }
  window.SKPrepareUpdate=()=>{
    if(!updatePreparation)updatePreparation=prepareUpdate().finally(()=>{updatePreparation=null;});
    return updatePreparation;
  };

  async function syncDataAndApp(){
    const button=$('#syncBtn');if(button?.dataset.busy==='true')return;
    if(button){button.dataset.busy='true';button.disabled=true;button.classList.add('isSyncing');setSyncButtonText('☁ SINCRONIZANDO');}
    try{
      if(!await window.SKPrepareUpdate())return;
      if(window.SKPlazaInstall?.updateApp){
        if(button)setSyncButtonText('↻ ACTUALIZANDO APP');
        await window.SKPlazaInstall.updateApp();
      }
    }catch(error){alert(error?.message||'No se pudo actualizar Plaza Blending.');}
    finally{if(button){button.dataset.busy='false';button.disabled=false;button.classList.remove('isSyncing');setSyncButtonText('☁ SINCRONIZAR');}}
  }
  async function showSavedCheck(message){
    const check=$('#plazaSavedCheck');
    if(!check || typeof check.showModal!=='function'){alert(message);return}
    if(check.open)return;
    check.setAttribute('aria-label',message);
    check.showModal();
    try{await new Promise(resolve=>setTimeout(resolve,800))}
    finally{check.close()}
  }
  function movementSnapshot(data, movement, assetIds, itemIds=[]){
    const next={...data,[movement]:[...(data[movement]||[])]};
    if(assetIds.length){
      const selected=new Set(assetIds);
      next.assets=(data.assets||[]).map(asset=>selected.has(asset.id)?{...asset}:asset);
    }else if(movement==='blendingIncomes')next.assets=[...(data.assets||[])];
    if(itemIds.length){
      const selected=new Set(itemIds);
      next.inventoryStock=(data.inventoryStock||[]).map(stock=>!stock.id||selected.has(stock.itemId)||selected.has(stock.id)?{...stock}:stock);
    }
    return next;
  }
  async function persistLocalChange(next,collections){
    sessionPolicy.requireActive(token);
    if(localSaveTask)throw new Error('Hay un registro guardándose. Espera a que termine y vuelve a intentar.');
    const task=(async()=>{
      if(collections){
        const patches=[];let appendOrUpdate=true;
        const closed=closedPlazaAssetIds(data);
        const testAssets=new Set((next.assets||[]).filter(asset=>asset.isTestAsset===true).map(asset=>asset.id));
        for(const name of collections){
          const before=data[name]||[],after=next[name]||[];
          if(after.length<before.length)appendOrUpdate=false;
          after.forEach((value,index)=>{
            if(index<before.length && value.id!==before[index].id)appendOrUpdate=false;
            if(value===before[index] || (index<before.length && JSON.stringify(value)===JSON.stringify(before[index])))return;
            if(value.syncState==='pending'){
              if(syncStores.includes(name)&&isClosedPlazaRow(closed,name,value))throw new Error('El activo de prueba ya fue cerrado.');
              if((name==='blendingIncomes'||name==='blendingDeliveries')&&testAssets.has(value.assetId))value.isTestAsset=true;
              const prior=before[index]?.id===value.id?before[index]:before.find(row=>row.id===value.id);
              window.SKRecordLimits?.check(value,prior);
            }
            patches.push({name,id:value.id,index,value});
          });
        }
        await window.SKPlazaLocal.write(next,appendOrUpdate && patches.every(patch=>typeof patch.id==='string' && patch.id)?patches:undefined);
      }else await window.SKPlazaLocal.write(next);
      data=next;
    })();
    localSaveTask=task;
    try{await task}finally{if(localSaveTask===task)localSaveTask=null}
  }
  async function readLocalData(){
    const snapshot=await window.SKPlazaLocal.read();
    compactPlazaRows(snapshot);
    const closed=closedPlazaAssetIds(snapshot);
    if(closed.size)for(const name of syncStores){
      if(Array.isArray(snapshot[name]))snapshot[name]=snapshot[name].filter(row=>!isClosedPlazaRow(closed,name,row));
    }
    return snapshot;
  }
  async function openApp(showGreeting=false){
    refreshMovementTimeAccess();
    const openingToken=token;appReady=false;data=await readLocalData();if(token!==openingToken||!sessionPolicy.check())return;appReady=true;$('#login').hidden=true;$('#app').hidden=false;$('#syncBtn').hidden=false;$('#logoutBtn').hidden=false;render();sync(true);if(showGreeting)showWelcomeMessage();
  }
  const welcomeMessages=['TU TRABAJO MANTIENE TODO EN MOVIMIENTO.','CADA REGISTRO PRECISO HACE LA DIFERENCIA.','ORDEN, COMPROMISO Y SEGURIDAD EN CADA TAREA.','HOY ES UNA NUEVA OPORTUNIDAD PARA HACERLO BIEN.','GRACIAS POR CUIDAR LOS RECURSOS QUE ESTÁN EN TUS MANOS.','RESPIRA: VAS MEJOR DE LO QUE CREES.','QUE HOY TE PASE ALGO BONITO.','CONFÍA EN TI; HAS SUPERADO DÍAS MÁS DIFÍCILES.','UN PASO A LA VEZ TAMBIÉN TE LLEVA LEJOS.','HOY TAMBIÉN CUENTA PARA EMPEZAR DE NUEVO.','NO OLVIDES REGALARTE UN MOMENTO DE CALMA.','TU SONRISA TAMBIÉN PUEDE CAMBIAR EL DÍA.','QUE TENGAS UN DÍA TRANQUILO Y LLENO DE COSAS BUENAS.'];
  function showWelcomeMessage(){const dialog=$('#sessionWelcome');if(!dialog)return;const firstName=String(user?.nombre||'').trim().split(/\s+/)[0];$('#sessionWelcomeTitle').textContent=firstName?`¡HOLA, ${firstName.toUpperCase()}!`:'¡HOLA!';$('#sessionWelcomeMessage').textContent=welcomeMessages[Math.floor(Math.random()*welcomeMessages.length)];dialog.hidden=false;requestAnimationFrame(()=>dialog.classList.add('visible'))}
  function closeWelcomeMessage(){const dialog=$('#sessionWelcome');if(!dialog)return;dialog.classList.remove('visible');setTimeout(()=>{dialog.hidden=true;if(currentView==='home'&&!selectedShiftPerson())$('#plazaShiftSearch').focus()},180)}
  let recordConfirmationTimer=0;
  function setupRecordConfirmation(){if($('#recordConfirmation'))return;const overlay=document.createElement('section');overlay.id='recordConfirmation';overlay.className='recordConfirmation';overlay.hidden=true;overlay.setAttribute('role','status');overlay.setAttribute('aria-live','assertive');overlay.innerHTML='<div class="recordConfirmationCard"><div class="recordConfirmationCheck" aria-hidden="true">✓</div><h2>REGISTRO GUARDADO</h2><p>Ya tenemos tu registro.<br>No necesitas volver a ingresarlo.</p><strong id="recordConfirmationCount"></strong><small>Toca cualquier lugar para continuar</small></div>';const close=()=>{clearTimeout(recordConfirmationTimer);overlay.classList.remove('visible');setTimeout(()=>{overlay.hidden=true},180)};overlay.addEventListener('pointerdown',close);overlay.addEventListener('click',close);document.addEventListener('keydown',event=>{if(!overlay.hidden&&(event.key==='Escape'||event.key==='Enter'||event.key===' '))close()});overlay._show=count=>{clearTimeout(recordConfirmationTimer);$('#recordConfirmationCount').textContent=`${count} ${count===1?'elemento guardado correctamente':'elementos guardados correctamente'}`;overlay.hidden=false;requestAnimationFrame(()=>overlay.classList.add('visible'));recordConfirmationTimer=setTimeout(close,3000)};document.body.append(overlay)}
  function showRecordConfirmation(count){setupRecordConfirmation();$('#recordConfirmation')._show(Math.max(1,Number(count)||1))}
  window.alert=message=>{const text=String(message||''),success=/^(INGRESO|ENTREGA) REGISTRAD[AO]/.test(text);if(!success)return nativeAlert(message);const match=text.match(/\n\n(\d+)\s/);showRecordConfirmation(match?Number(match[1]):1)};
  async function acceptLogin(result,greet=false,online=true){if(online)sessionPolicy.signedIn(result.token);else if(!sessionPolicy.allows(result.token))throw new Error(sessionPolicy.loginMessage);token=result.token;user=result.user;if(greet)sessionStorage.removeItem(shiftStorageKey());sessionStorage.setItem('skPlazaToken',token);sessionStorage.setItem('skPlazaUser',JSON.stringify(user));await openApp(greet)}
  async function renewLogin(document,pin,previousToken){try{const result=await loginWithRetry({action:'plazaLogin',document,pin});if(token!==previousToken)return;await acceptLogin(result);await deviceAccess.remember(document,pin,result)}catch(error){if(/contraseña|credenciales|desactiv|no tiene acceso|no habilitado|no autorizado|documento.*incorrect/i.test(error.message)&&token===previousToken){deviceAccess.remove(document);logout()}}}
  function logout(){
    appReady=false;
    token='';
    user=null;
    sessionStorage.removeItem('skPlazaToken');
    sessionStorage.removeItem('skPlazaUser');
    $('#app').hidden=true;
    $('#syncBtn').hidden=true;
    $('#logoutBtn').hidden=true;
    $('#sessionWelcome').hidden=true;
    $('#loginForm').reset();
    $('#login').hidden=false;
    location.reload();
  }
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function loginWithRetry(body){const delays=[0,1500,4000];let lastError;for(let attempt=0;attempt<delays.length;attempt++){if(delays[attempt]){const status=$('#loginStatus');status.classList.remove('status');status.textContent='Conexión inestable. Reintentando automáticamente…';await wait(delays[attempt])}try{return await post(body)}catch(error){lastError=error;if(!/servicio central no está disponible|no fue posible conectar/i.test(error.message))throw error}}throw lastError}
  $('#loginForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');button.disabled=true;const fields=new FormData(form);try{$('#loginStatus').classList.remove('status');$('#loginStatus').textContent='Verificando…';const document=String(fields.get('document')),pin=String(fields.get('pin')||''),cached=await deviceAccess.verify(document,pin);if(cached&&sessionPolicy.allows(cached.token)&&!(navigator.onLine&&document.trim().toLowerCase()==='admin')){await acceptLogin(cached,true,false);if(navigator.onLine)void renewLogin(document,pin,cached.token);}else{if(cached&&!navigator.onLine)throw new Error(sessionPolicy.loginMessage);if(!navigator.onLine)throw new Error('El primer acceso de esta cuenta en este dispositivo requiere conexión.');const result=await loginWithRetry({action:'plazaLogin',document,pin});await acceptLogin(result,true);await deviceAccess.remember(document,pin,result)}}catch(error){$('#loginStatus').classList.add('status');$('#loginStatus').textContent=authMessage(error.message)}finally{button.disabled=false}});
  function requireShiftAtHome(){
    if(selectedShiftPerson())return true;
    showView('home');
    $('#plazaShiftStatus').textContent='Selecciona al bodeguero/a de turno para abrir los registros.';
    $('#plazaShiftSearch').focus();
    return false;
  }
  function showView(view){
    if(view==='assetQuery'&&currentView!=='assetQuery'){
      $('#plazaAssetClass').value=$('#plazaAssetSearch').value=$('#plazaAssetState').value='';
      highlightedQueryAsset='';
      const table=$('#assetQuery .plazaAssetTableWrap');
      table.scrollLeft=table.scrollTop=0;
    }
    if(['income','delivery','loan','assetReturns','warehouses','productionTransfer','desminTransfer','obrasTransfer','selectivosTransfer','mineExit'].includes(view)&&!requireShiftAtHome())return;if(view!==navigationRoute){$('#plazaShiftHelp').hidden=true;$('#plazaShiftInfo').setAttribute('aria-expanded','false')}if(view==='stockQuery'&&currentView!=='stockQuery'){stockGroup='';stockRootFilter='';$('#stockSearch').value=''}navigationRoute=view;if(view==='recentDeliveries'){const allOption=$('#deliveryCategoryFilter input[value="all"]');if(allOption)allOption.checked=true}const returnsQuery=view==='loanHistory';if(returnsQuery||view==='assetReturns'){window.SKPlazaReturns?.setReadOnly(returnsQuery);view='assetReturns'}if(view==='mineExit')mineExitForm.reset();if(['loan','delivery','productionTransfer','desminTransfer','obrasTransfer','selectivosTransfer'].includes(view)){openDeliveryMode(view==='loan'?'loan':view==='delivery'?'assignment':'warehouse',warehouseForRoute(view)||'production');view='delivery'}if((view==='income'||view==='delivery') && currentView!==view){
      const form=$('#'+view+'Form');
      if(!movementTimeChanged(form))resetMovementTime(form);
    }currentView=view;const nav=$('nav'),queryViews=['contacts','movementLedger','recentDeliveries','recentIncomes','stockQuery','assetQuery','personHistory',...(returnsQuery?['assetReturns']:[])],homeButton=$('#plazaHeaderHome'),atHome=view==='home';renderShiftStatus();nav.hidden=atHome;if(homeButton){homeButton.disabled=atHome;homeButton.classList.toggle('isCurrent',atHome);homeButton.setAttribute('aria-label',atHome?'Ubicación actual: Inicio':'Volver a Inicio');homeButton.title=atHome?'':'Volver a Inicio'}document.querySelectorAll('nav button').forEach(button=>{const isHome=button.dataset.view==='home',isCurrent=button.dataset.view===view||(button.dataset.view==='contacts'&&queryViews.includes(view));button.style.display=view==='home'||isHome||isCurrent?'':'none';button.disabled=isCurrent&&!isHome;button.classList.toggle('active',isCurrent);button.classList.toggle('moduleIndicator',isCurrent&&!isHome)});document.querySelectorAll('.view').forEach(section=>section.classList.toggle('active',section.id===view));if(['home','contacts','personal','delivery','income','assetQuery'].includes(view))refreshSharedData();if(view==='movementLedger')refreshLedger();else if(queryViews.includes(view)&&!['stockQuery','assetQuery'].includes(view))renderRecentQueries();if(['stockQuery','assetQuery','personHistory'].includes(view))renderInventoryQueries();if(view==='assetReturns')window.SKPlazaReturns?.refresh();refreshSyncedView();const scrollTop=$('#deliveryScrollTop');if(scrollTop)scrollTop.hidden=!(view==='recentDeliveries'&&window.scrollY>480);paintPlazaNavigation()}
  function hasUnsavedData(){
    if(['mineExit','income','delivery'].includes(currentView)){
      if(canEditMovementTime() && movementTimeChanged($('#'+currentView+'Form')))return true;
    }
    if(currentView==='mineExit')return mineExitForm.dirty();if(currentView==='assetReturns')return window.SKPlazaReturns?.hasUnsaved()||false;if(currentView==='delivery'){const form=$('#deliveryForm');return Boolean(form.elements.recipientCompany.value||deliveryDraft.length||form.elements.itemId.closest('label')._hasItemSearchDraft?.()||form.elements.itemId.value||form.elements.recipientId.value||(deliveryMode!=='warehouse'&&form.elements.destination.value)||form.elements.notes.value||(String(form.elements.quantity.value||'').trim()&&!['0','1'].includes(String(form.elements.quantity.value))))}if(currentView==='income'){const form=$('#incomeForm');return Boolean(incomeAssetItemId||incomeDraft.length||form.elements.itemId.closest('label')._hasItemSearchDraft?.()||form.elements.itemId.value||form.elements.notes.value||$('#incomeCollaboratorSearch')?.value.trim())}return false}
  function discardDeliveryForm(){pendingDeliveryAfterCollaborator=false;deliveryDraft=[];const form=$('#deliveryForm');form.reset();resetMovementTime(form);delete form.elements.destination.dataset.manualArea;clearItemSearch(form);$('#recipientSearch').value='';$('#recipientId').value='';const info=$('#recipientInfo');if(info)info.hidden=true;const results=$('#recipientResults');if(results)results.hidden=true;const noMatch=$('#recipientNoMatch');if(noMatch)noMatch.hidden=true;const register=$('#newRecipientBtn');if(register)register.hidden=true;const edit=$('#editRecipientBtn');if(edit){edit.hidden=true;edit.disabled=true}renderDeliveryDraft();updateDeliveryFields()}
  function discardIncomeForm(){incomeDraft=[];const form=$('#incomeForm');form.reset();resetMovementTime(form);clearItemSearch(form);window.SKPlaza?.clearIncomeCollaborator?.();clearIncomeAsset()}
  function leavePlazaScreen(){
    if(deliverySaving||incomeSaving||mineExitForm.saving())return false;
    if(hasUnsavedData()&&!confirm('Hay datos sin registrar. ¿Descartarlos y volver?'))return false;
    if(currentView==='mineExit')mineExitForm.reset();else if(currentView==='delivery')discardDeliveryForm();else if(currentView==='income')discardIncomeForm();else if(currentView==='assetReturns')window.SKPlazaReturns?.reset();
    return true;
  }
  function discardAndGoHome(){if(leavePlazaScreen())showView('home')}
  function plazaParent(){
    if(navigationRoute==='personHistory')return 'contacts';
    if(navigationRoute==='productionTransfer'||warehouseForRoute(navigationRoute))return 'warehouses';
    if(['income','delivery','warehouses','mineExit','loan','assetReturns'].includes(navigationRoute))return 'register';
    if(['contacts','movementLedger','recentDeliveries','recentIncomes','stockQuery','assetQuery','loanHistory'].includes(navigationRoute))return 'query';
    return 'home';
  }
  function paintPlazaNavigation(){
    const bar=$('#plazaNavigation');if(!bar)return;bar.hidden=currentView==='home';
    const parent=plazaParent(),titles={warehouses:'Traslado a bodegas',productionTransfer:'Producción',desminTransfer:'DESMIN',obrasTransfer:'Sostenimiento',selectivosTransfer:'Selectivos',mineExit:'Fuera de mina',income:'Registrar ingresos',delivery:'Registrar entregas',loan:'Prestar elementos',assetReturns:'Retorno de elementos',loanHistory:'Préstamos y devoluciones',movementLedger:'Historial de movimientos',recentDeliveries:'Entregas recientes',recentIncomes:'Ingresos recientes',stockQuery:'Existencias',assetQuery:'Activos fijos',contacts:'Personal',personHistory:'Historial del funcionario',personal:'Registrar colaborador'};
    $('#plazaBreadcrumb').textContent=['Inicio',...(['register','query'].includes(parent)?[parent==='register'?'Hacer registros':'Hacer consultas']:parent==='contacts'?['Hacer consultas','Personal']:parent==='warehouses'?['Hacer registros','Traslado a bodegas']:[]),titles[navigationRoute]||'',navigationRoute==='stockQuery'&&stockGroup?window.SKSpareGroups.groupName(stockGroup):''].filter(Boolean).join(' / ');
  }
  function goBackPlaza(){
    if(!$('#plazaRegisterMenu').hidden){closeRegisterMenu();return}
    const cancelAsset=$('.view.active form[data-asset-step="search"] .assetSearchBar button');
    if(cancelAsset){cancelAsset.click();return}
    if(currentView==='stockQuery'&&stockGroup){changeStockGroup('');return}
    const returning=currentView==='assetReturns'&&window.SKPlazaReturns?.hasUnsaved();
    if(!leavePlazaScreen())return;
    if(returning)return;
    const parent=plazaParent();
    if(parent==='register')window.openPlazaRegisterMenu();else if(parent==='query')window.openPlazaQueryMenu();else showView(parent);
  }
  function setupSessionHeader(){$('#plazaHeaderHome').addEventListener('click',discardAndGoHome);const bar=document.createElement('div');bar.id='plazaNavigation';bar.hidden=true;bar.innerHTML='<button type="button" id="plazaBack" aria-label="Volver a la pantalla anterior" title="Volver"><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10 5 2 12l8 7v-5h3c4.2 0 7 1.8 9 5-.8-6.5-4-10-9-10h-3V5Z"/></svg></button><span id="plazaBreadcrumb"></span>';$('nav').after(bar);$('#plazaBack').addEventListener('click',goBackPlaza)}
  function closeRegisterMenu(view='home'){
    $('#plazaRegisterMenu').hidden=true;
    $('#plazaNavigation').prepend($('#plazaBack'));
    if(view==='home')$('#home [data-home-view="income"]').focus({preventScroll:true});
    else showView(view);
  }
  function setupRegisterMenu(){
    const overlay=$('#plazaRegisterMenu');
    overlay.addEventListener('click',event=>{
      const button=event.target.closest('[data-register-view]');
      if(button)closeRegisterMenu(button.dataset.registerView);
      else if(event.target===overlay)closeRegisterMenu();
    });
    window.openPlazaRegisterMenu=()=>{
      if(!requireShiftAtHome())return;
      showView('home');
      overlay.append($('#plazaBack'));
      overlay.hidden=false;
      overlay.querySelector('.registerMenu').scrollTop=0;
      overlay.querySelector('[data-register-view="income"]').focus({preventScroll:true});
    };
  }
  function movementDate(row){const date=new Date(row.createdAt||row.updatedAt||0);return Number.isNaN(date.getTime())?null:date}
  function movementItem(row){return row.itemName||itemName(findItem(row.itemId))||'Elemento sin nombre'}
  function localDateValue(date){const pad=value=>String(value).padStart(2,'0');return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`}
  const recentOrder={delivery:[],income:[]};
  const defaultRecentOrder=[{key:'date',dir:-1}];
  const activeRecentOrder=kind=>recentOrder[kind].length?recentOrder[kind]:defaultRecentOrder;
  const recentCollator=new Intl.Collator('es-CO',{sensitivity:'base',numeric:true});
  const categoryLabels={all:'Todo',epp:'Solo EPP',assets:'Activos fijos',reversals:'Reversiones'};
  function recentCategory(kind){
    return [...document.querySelectorAll('#'+kind+'CategoryFilter input')].find(input=>input.checked)?.value||'all';
  }
  function recentColumns(kind){
    const delivery=kind==='delivery';
    return {date:'Fecha y hora del movimiento',item:'Elemento',quantity:'Cantidad',
      ...(delivery?{balance:'Saldos'}:{origin:'Origen'}),person:delivery?'Recibe':'Quién trae',
      company:'Empresa / Área',keeper:'Bodeguero/a de turno',operator:'Registrado por'};
  }
  function recentSort(kind,key){
    if(!Object.hasOwn(recentColumns(kind),key))return;
    const order=recentOrder[kind],entry=order.find(column=>column.key===key);
    if(entry)entry.dir=-entry.dir;
    else order.push({key,dir:1});
  }
  function changeRecentPriority(kind,key,action){
    const order=recentOrder[kind],index=order.findIndex(entry=>entry.key===key);
    if(index<0)return;
    if(action==='remove'){order.splice(index,1);return}
    const next=index+({left:-1,right:1}[action]??0);
    if(next>=0&&next<order.length)[order[index],order[next]]=[order[next],order[index]];
  }
  function recentPeople(){
    const personal=data.personal||[];
    return {byId:new Map(personal.map(p=>[p.id,p])),
      byDocument:new Map(personal.filter(p=>p.documento).map(p=>[String(p.documento),p]))};
  }
  function recentDetails(kind,row,people){
    const delivery=kind==='delivery',person=people.byId.get(delivery?row.recipientId:row.broughtById);
    const document=String(row.actorDocument||row.operatorDocument||'');
    const operator=people.byDocument.get(document)||people.byId.get(row.operatorId);
    return {person:person?.nombre||(delivery?row.recipientName:row.broughtByName)||'',
      document:person?.documento||(delivery?row.recipientDocument:row.broughtByDocument),
      company:delivery&&row.exitKind==='warehouse'?(row.recipientCompany||'No aplica'):(delivery?row.recipientCompany:'')||person?.empresa||'',area:person?.area||'',
      keeper:row.shiftKeeperName||row.shiftKeeperDocument||'',operator:operator?.nombre||row.operatorName||document||''};
  }
  function sortRecentGroups(kind,groups,people){
    const order=activeRecentOrder(kind);
    const dateDirection=order.find(column=>column.key==='date')?.dir||0;
    const indexed=groups.map((rows,registrationOrder)=>{
      const row=rows[rows.length-1],details=recentDetails(kind,row,people);
      const values={...details,date:movementDate(row)?.getTime(),item:movementItem(row),
        quantity:row.quantity==null?null:Number(row.quantity),balance:row.balanceAfter==null?null:Number(row.balanceAfter),
        origin:row.originMine,company:[details.company,details.area].filter(Boolean).join(' / ')};
      return {rows,values,registrationOrder};
    });
    indexed.sort((a,b)=>{
      for(const {key,dir} of order){
        const x=a.values[key],y=b.values[key],missingX=x==null||x==='',missingY=y==null||y==='';
        if(missingX!==missingY)return missingX?1:-1;
        if(missingX)continue;
        const diff=typeof x==='number'?x-y:recentCollator.compare(x,y);
        if(diff)return dir*diff;
      }
      // Varios renglones del mismo guardado comparten incluso el milisegundo.
      return dateDirection*(a.registrationOrder-b.registrationOrder);
    });
    return indexed.flatMap(group=>group.rows);
  }
  function reversalGroups(rows,matches){
    const originals=new Map(rows.filter(row=>row.reversalMovementId).map(row=>[row.reversalMovementId,row.id]));
    const linkedIds=new Set(rows.map(row=>row.reversalOf).filter(Boolean)),groups=new Map();
    for(const row of rows){
      if(!(row.reversed||row.reversado||row.reversalOf||row.reversalMovementId||row.movementType==='REVERSIÓN'||linkedIds.has(row.id)||originals.has(row.id)))continue;
      const id=row.reversalOf||originals.get(row.id)||row.id;
      if(!groups.has(id))groups.set(id,[]);
      const group=groups.get(id);
      if(row.id===id)group.unshift(row);else group.push(row);
    }
    return [...groups.values()].filter(group=>group.some(matches));
  }
  function recentItemId(kind){return $('#'+kind+'HistoryQueryForm')?.elements?.itemId?.value||''}
  function refreshRecentItemFilters(){
    for(const kind of ['delivery','income']){
      const form=$('#'+kind+'HistoryQueryForm');if(!form)continue;
      const select=form.elements.itemId,selected=select.value;
      select.innerHTML=options(deliveryItems(),itemName);
      if(selected&&!deliveryItems().some(item=>item.id===selected)){const item=findItem(selected);if(item)select.add(new Option(itemName(item),selected))}
      select.value=selected;
      if(!select.closest('label').classList.contains('isOpen'))select.closest('label')._refreshItemSearch?.();
    }
  }
  function recentDateRange(kind){
    const fromValue=$('#'+kind+'DateFrom')?.value,toValue=$('#'+kind+'DateTo')?.value,fromTime=$('#'+kind+'TimeFrom')?.value||'00:00',toTime=$('#'+kind+'TimeTo')?.value||'23:59';
    return{from:fromValue?new Date(fromValue+'T'+fromTime+':00'):null,to:toValue?new Date(toValue+'T'+toTime+':59.999'):null};
  }
  function recentQueryRows(kind,people=recentPeople()){
    const {from,to}=recentDateRange(kind),itemId=recentItemId(kind),category=recentCategory(kind);
    if(from&&to&&from>to)return [];
    const rows=(plazaQueryData('recent-'+kind)[kind==='delivery'?'blendingDeliveries':'blendingIncomes']||[])
      .filter(row=>!row.deleted&&!(kind==='delivery'&&row.movementType==='DEVOLUCIÓN'));
    function matches(row){
      const date=movementDate(row);
      if(!date||from&&date<from||to&&date>to||itemId&&!queryMatchesItem(row,itemId))return false;
      if(category==='epp')return findItem(row.itemId)?.isEpp===true;
      if(category==='assets')return Boolean(row.assetId||isFixedItem(findItem(row.itemId)));
      return true;
    }
    const groups=category==='reversals'?reversalGroups(rows,matches):rows.filter(matches).map(row=>[row]);
    return sortRecentGroups(kind,groups,people);
  }
  function recentFilterLabel(kind){
    const item=findItem(recentItemId(kind)),labels=[item?itemName(item):'Todos los elementos'];
    labels.push(categoryLabels[recentCategory(kind)]);
    return labels.join(' · ');
  }
  function resetRecentFilters(kind){
    const today=new Date(),from=new Date(today);from.setDate(today.getDate()-29);
    $('#'+kind+'DateFrom').value=localDateValue(from);$('#'+kind+'DateTo').value=localDateValue(today);
    $('#'+kind+'TimeFrom').value='';$('#'+kind+'TimeTo').value='';
    clearItemSearch($('#'+kind+'HistoryQueryForm'));
    $('#'+kind+'CategoryFilter input[value="all"]').checked=true;
    recentOrder[kind]=[];
  }
  function loanReturnSummary(row){
    if(norm(row.deliveryType)!=='prestamo')return '';
    if(!movementUsable(row))return movementStateLabel(row)||'SIN CONFIRMAR';
    const source=plazaQueryData('recent-delivery'),back=window.SKPlazaReturns?.returned?.(source,row)||(source.blendingDeliveries||[]).find(event=>movementUsable(event)&&!event.deleted&&!event.reversed&&!event.reversado&&event.movementType==='DEVOLUCIÓN'&&event.loanId===row.id);
    if(back){
      const byIncome=back.movementType!=='DEVOLUCIÓN';
      return `DEVUELTO${byIncome?' · Recepción por Ingresos':''} · ${new Date(back.returnedAt||back.createdAt).toLocaleString('es-CO')} · ${byIncome?'Trae':'Devuelve'}: ${byIncome?(back.broughtByName||back.broughtByDocument||''):(back.returnedByName||back.returnedByDocument||'')} · Bodeguero/a de turno: ${back.shiftKeeperName||'Sin dato histórico'} · Registrado por: ${back.operatorName||back.actorDocument||back.operatorDocument||''}${back.notes?' · '+back.notes:''}`;
    }
    if(historyEnabled()&&!(data.blendingDeliveries||[]).some(current=>current.id===row.id))return 'Préstamo histórico · Consulta Préstamos y devoluciones.';
    return `Préstamo: ${window.SKPlazaReturns?.loanState(data,row)||'PENDIENTE'}`;
  }
  function deliveryReplacementLabel(row){
    if(row.movementType==='DEVOLUCIÓN'||row.queryType==='INGRESO'||row.assetId||isFixedItem(findItem(row.itemId))||norm(row.deliveryType)==='prestamo')return '';
    if(row.bringsReplacement==='first-delivery')return 'PRIMERA ENTREGA';
    if(typeof row.bringsReplacement==='boolean')return row.bringsReplacement?'SÍ':'NO';
    return isEppDeliveryItem(findItem(row.itemId))?'Sin registrar':'';
  }
  function deliveryReportRow(row){const personal=data.personal||[],recipient=personal.find(person=>person.id===row.recipientId),operatorDocument=String(row.actorDocument||row.operatorDocument||''),operator=personal.find(person=>String(person.documento||'')===operatorDocument)||personal.find(person=>person.id===row.operatorId);return{fecha:recentMovementTime(row),elemento:movementItem(row),activo:movementAssetLabel(row),tipoEntrega:row.deliveryType||(row.assetId?'No especificado':''),cantidad:row.quantity||1,reposicion:deliveryReplacementLabel(row)||'No aplica',funcionario:recipient?.nombre||row.recipientName||'No informado',documento:recipient?.documento||row.recipientDocument||'No informado',empresa:row.exitKind==='warehouse'?(row.recipientCompany||'No aplica'):row.recipientCompany||recipient?.empresa||'No informada',area:recipient?.area||'No informada',turno:row.shiftKeeperName||row.shiftKeeperDocument||'Sin dato histórico',entrego:operator?.nombre||row.operatorName||operatorDocument||'No informado',destino:movementLocation(row),observaciones:[movementStateLabel(row),row.notes,loanReturnSummary(row),row.reversed===true||row.reversado===true?'REVERSADO':'',row.movementType==='REVERSIÓN'?'REVERSIÓN · Movimiento original: '+new Date(row.originalCreatedAt).toLocaleString('es-CO')+' · Saldo: '+row.balanceBefore+' · '+(row.stockDelta>0?'+ Cantidad reintegrada: ':'− Cantidad retirada: ')+row.quantity+' · Nuevo saldo: '+row.balanceAfter:'',row.reversalRequestedBy?'Reversión solicitada por: '+row.reversalRequestedBy:''].filter(Boolean).join(' · ')}}
  function incomeReportRow(row){
    const person=(data.personal||[]).find(person=>person.id===row.broughtById);
    return{...deliveryReportRow(row),tipoIngreso:incomePurpose(row),origen:row.originMine||'',funcionario:person?.nombre||row.broughtByName||'No informado',documento:person?.documento||row.broughtByDocument||'No informado',empresa:person?.empresa||'No informada',area:person?.area||'No informada'};
  }
  function reportFileBase(kind='delivery'){
    const from=$('#'+kind+'DateFrom')?.value||'inicio',to=$('#'+kind+'DateTo')?.value||'hoy',suffix=({epp:'_EPP',assets:'_ACTIVOS_FIJOS',reversals:'_REVERSIONES'}[recentCategory(kind)]||''),item=findItem(recentItemId(kind)),element=item?'_'+norm(itemName(item)).replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,''):'';
    return`${kind==='delivery'?'entregas':'ingresos'}_${from}_a_${to}${suffix}${element}`;
  }
  function downloadBlob(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)}
  function xmlEsc(value){return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]))}
  function exportDeliveriesExcel(){return exportMovementExcel('delivery')}
  function exportIncomesExcel(){return exportMovementExcel('income')}
  function exportMovementExcel(kind){
  if(!recentHistoryData(kind))return;
  const income=kind==='income',rows=recentQueryRows(kind).map(income?incomeReportRow:deliveryReportRow);
  if(!rows.length)return alert('No hay '+(income?'ingresos':'entregas')+' para exportar con los filtros seleccionados.');
  const headers=income?['FECHA Y HORA','ELEMENTO','ACTIVO ESPECÍFICO','TIPO DE INGRESO','CANTIDAD','QUIÉN TRAE','DOCUMENTO','EMPRESA','ÁREA','BODEGUERO/A DE TURNO','REGISTRADO POR','MINA DE ORIGEN','OBSERVACIONES']:['FECHA Y HORA','ELEMENTO','ACTIVO ESPECÍFICO','TIPO DE ENTREGA','CANTIDAD','TRAE REPOSICIÓN','FUNCIONARIO','DOCUMENTO','EMPRESA','ÁREA','BODEGUERO/A DE TURNO','REGISTRADO POR','DESTINO','OBSERVACIONES'];
  const keys=income?['fecha','elemento','activo','tipoIngreso','cantidad','funcionario','documento','empresa','area','turno','entrego','origen','observaciones']:['fecha','elemento','activo','tipoEntrega','cantidad','reposicion','funcionario','documento','empresa','area','turno','entrego','destino','observaciones'];
  const widths=keys.map((key,index)=>{
    const longest=Math.max(headers[index].length,...rows.map(row=>String(row[key]??'').length));
    return Math.min(260,Math.max(55,longest*6.7+14));
  });
  const cell=(value,style='')=>`<Cell${style?` ss:StyleID="${style}"`:''}><Data ss:Type="${typeof value==='number'?'Number':'String'}">${xmlEsc(value)}</Data></Cell>`;
  const columns=widths.map(width=>`<Column ss:AutoFitWidth="1" ss:Width="${width.toFixed(1)}"/>`).join('');
  const table=`<Row ss:StyleID="Header">${headers.map(value=>cell(value,'Header')).join('')}</Row>`+rows.map(row=>`<Row>${keys.map(key=>cell(row[key])).join('')}</Row>`).join('');
  const xml=`<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="11"/></Style><Style ss:ID="Header"><Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/><Interior ss:Color="#D9EAF7" ss:Pattern="Solid"/><Alignment ss:Vertical="Center"/></Style></Styles><Worksheet ss:Name="${income?'INGRESOS':'ENTREGAS'}"><Table>${columns}${table}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet></Workbook>`;
  downloadBlob(new Blob(['\ufeff',xml],{type:'application/vnd.ms-excel;charset=utf-8'}),reportFileBase(kind)+'.xls');
}
  function pdfLiteral(value){return String(value??'').replace(/[–—]/g,'-').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').replace(/[^\x20-\x7E\xA0-\xFF]/g,'?').replace(/[\xA0-\xFF]/g,char=>'\\'+char.charCodeAt(0).toString(8).padStart(3,'0'))}
  function exportDeliveriesPdf(){return exportMovementPdf('delivery')}
  function exportIncomesPdf(){return exportMovementPdf('income')}
  function exportMovementPdf(kind){
  if(!recentHistoryData(kind))return;
  const income=kind==='income',rows=recentQueryRows(kind).map(income?incomeReportRow:deliveryReportRow);
  if(!rows.length)return alert('No hay '+(income?'ingresos':'entregas')+' para exportar con los filtros seleccionados.');
  const columns=[
    {label:'FECHA Y HORA',key:'fecha',width:66},
    {label:'ELEMENTO / ACTIVO',key:'elementoActivo',width:120},
    {label:'CANT.',key:'cantidad',width:34},
    {label:income?'QUIÉN TRAE / DOCUMENTO':'FUNCIONARIO / DOCUMENTO',key:'funcionarioDocumento',width:125},
    {label:'EMPRESA',key:'empresa',width:62},
    {label:'ÁREA',key:'area',width:92},
    {label:'BODEGUERO/A DE TURNO',key:'turno',width:55},
    {label:'REGISTRADO POR',key:'entrego',width:50},
    {label:income?'MINA DE ORIGEN':'DESTINO',key:income?'origen':'destino',width:70},
    {label:'OBSERVACIONES',key:'observaciones',width:108}
  ];
  const reportRows=rows.map(row=>({...row,elementoActivo:row.elemento+(row.activo?'\n'+row.activo:'')+(income?(row.tipoIngreso?'\nTipo de ingreso: '+row.tipoIngreso:''):(row.tipoEntrega?'\nTipo de entrega: '+row.tipoEntrega:'')),funcionarioDocumento:row.funcionario+'\n'+row.documento,observaciones:[!income&&row.reposicion!=='No aplica'?'Trae reposición: '+row.reposicion:'',row.observaciones].filter(Boolean).join('\n')}));
  const pageWidth=842,pageHeight=595,left=30,right=30,top=540,bottom=32,lineHeight=8,padding=3,fontSize=6.2;
  const wrap=(value,width)=>{
    const text=String(value??'').trim(),max=Math.max(4,Math.floor((width-padding*2)/(fontSize*.54))),paragraphs=text.split(/\n/),lines=[];
    for(const paragraph of paragraphs){
      const words=paragraph.split(/\s+/).filter(Boolean);
      if(!words.length){lines.push('');continue}
      let line='';
      for(let word of words){
        while(word.length>max){if(line){lines.push(line);line=''}lines.push(word.slice(0,max));word=word.slice(max)}
        if(!line)line=word;
        else if((line+' '+word).length<=max)line+=' '+word;
        else{lines.push(line);line=word}
      }
      if(line)lines.push(line);
    }
    return lines.length?lines:[''];
  };
  const textCommand=(text,x,y,size=fontSize,bold=false)=>`BT /${bold?'F2':'F1'} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${pdfLiteral(text)}) Tj ET`;
  const rectCommand=(x,y,width,height,fill=false)=>fill?`0.90 0.94 0.97 rg ${x.toFixed(1)} ${y.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)} re f 0 g 0 G`:`0.65 G 0.45 w ${x.toFixed(1)} ${y.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)} re S 0 G`;
  const drawTableRow=(values,yTop,isHeader=false)=>{
    const wrapped=columns.map(column=>wrap(values[column.key]??'',column.width));
    const height=Math.max(isHeader?2:1,...wrapped.map(lines=>lines.length))*lineHeight+padding*2;
    let x=left,commands=[];
    columns.forEach((column,index)=>{
      const yBottom=yTop-height;
      if(isHeader)commands.push(rectCommand(x,yBottom,column.width,height,true));
      commands.push(rectCommand(x,yBottom,column.width,height,false));
      wrapped[index].forEach((line,lineIndex)=>commands.push(textCommand(line,x+padding,yTop-padding-fontSize-lineIndex*lineHeight,fontSize,isHeader)));
      x+=column.width;
    });
    return{height,commands};
  };
  const from=$('#'+kind+'DateFrom')?.value||'inicio',to=$('#'+kind+'DateTo')?.value||'hoy',fromTime=$('#'+kind+'TimeFrom')?.value||'',toTime=$('#'+kind+'TimeTo')?.value||'',filterText=`RANGO: ${from} ${fromTime} A ${to} ${toTime}  |  ${recentFilterLabel(kind).toUpperCase()}`,filterLines=wrap(filterText,(pageWidth-left-right)*fontSize/8),tableTop=top-(filterLines.length-1)*10,pages=[];
  let commands=[],y=tableTop;
  const beginPage=()=>{
    commands=[
      textCommand((income?'INGRESOS':'ENTREGAS')+' PLAZA BLENDING',left,568,13,true),
      ...filterLines.map((line,index)=>textCommand(line,left,552-index*10,8,false)),
      textCommand(`REGISTROS: ${rows.length}`,pageWidth-right-100,568,8,true)
    ];
    const headerValues={};columns.forEach(column=>headerValues[column.key]=column.label);
    const header=drawTableRow(headerValues,y,true);commands.push(...header.commands);y-=header.height;
  };
  const finishPage=()=>{pages.push(commands.join('\n'));commands=[]};
  beginPage();
  for(const row of reportRows){
    const preview=drawTableRow(row,y,false);
    if(y-preview.height<bottom){finishPage();y=tableTop;beginPage()}
    const rendered=drawTableRow(row,y,false);commands.push(...rendered.commands);y-=rendered.height;
  }
  finishPage();
  pages.forEach((page,index)=>{pages[index]=page+'\n'+textCommand(`PÁGINA ${index+1} DE ${pages.length}`,pageWidth/2-28,16,7,false)});
  const objectCount=4+pages.length*2,objects=new Array(objectCount+1),fontId=3+pages.length*2,fontBoldId=fontId+1;
  objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
  const kids=[];
  pages.forEach((stream,index)=>{
    const pageId=3+index*2,contentId=pageId+1;
    kids.push(pageId+' 0 R');
    objects[pageId]=`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId]=`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objects[2]=`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  objects[fontId]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[fontBoldId]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  let pdf='%PDF-1.4\n',offsets=[0];
  for(let id=1;id<=objectCount;id++){offsets[id]=pdf.length;pdf+=`${id} 0 obj\n${objects[id]}\nendobj\n`}
  const xref=pdf.length;
  pdf+=`xref\n0 ${objectCount+1}\n0000000000 65535 f \n`;
  for(let id=1;id<=objectCount;id++)pdf+=String(offsets[id]).padStart(10,'0')+' 00000 n \n';
  pdf+=`trailer\n<< /Size ${objectCount+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  downloadBlob(new Blob([pdf],{type:'application/pdf'}),reportFileBase(kind)+'.pdf');
}
  function reversalAppearance(row){return row.reversed===true||row.reversado===true?' style="background:#fff3cd;border-left:4px solid #b7791f"':row.movementType==='REVERSIÓN'?' style="background:#e9f6ed;border-left:4px solid #2f855a"':''}
  function reversalStatus(row){return row.movementType==='REVERSIÓN'?`<span>Movimiento original: ${esc(new Date(row.originalCreatedAt).toLocaleString('es-CO'))}</span>`:row.reversed===true||row.reversado===true?`<span><b>REVERSADO</b>${row.reversedAt?' · '+esc(new Date(row.reversedAt).toLocaleString('es-CO')):''}</span>`:''}
  function reversalRequester(row){return row.reversalRequestedBy?`<span><b>Reversión solicitada por:</b> ${esc(row.reversalRequestedBy)}</span>`:''}
  function reversalBalance(row){return `<span><b>Saldo:</b> ${esc(row.balanceBefore)} · <b>${row.stockDelta>0?'+ Cantidad reintegrada:':'− Cantidad retirada:'}</b> ${esc(row.quantity)} · <b>Nuevo saldo:</b> ${esc(row.balanceAfter)}</span>`}
  function movementPeople(row,operatorName){
    const original=row.movementType==='REVERSIÓN';
    return `<span>Bodeguero/a de turno${original?' del movimiento original':''}: ${esc(row.shiftKeeperName||row.shiftKeeperDocument||'Sin dato histórico')}</span><span>${original?'Movimiento original registrado por':'Registrado por'}: ${esc(operatorName)}</span>`;
  }
  function movementPeopleFromPersonal(row){const people=data.personal||[],document=String(row.actorDocument||row.operatorDocument||''),operator=(document?people.find(person=>String(person.documento||'')===document):null)||people.find(person=>person.id===row.operatorId);return movementPeople(row,operator?.nombre||row.operatorName||document||'No informado')}
  function movementUsable(row){return row._historyConfirmed!==false&&!row.syncRejected&&!row.syncError&&!row.bridgePending&&row.status!=='rejected';}
  function movementStateLabel(row){
    const state=window.SKHistoryQuery?.rowStatus(row)||(row.syncState==='pending'?'pending':'confirmed');
    return ({review:'REQUIERE REVISIÓN',pending:'PENDIENTE DE SINCRONIZACIÓN',unconfirmed:'SIN CONFIRMAR',confirmed:''})[state];
  }
  function movementSyncStatus(row){const label=movementStateLabel(row);return label?`<span><b>${label}</b>${row.syncError?' · '+esc(row.syncError):''}</span>`:'';}
  const wideQueries=window.matchMedia?.('(min-width: 1000px)');
  const recentDateFormat=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'medium',timeZone:'America/Bogota'});
  function recentMovementTime(row){
    const date=movementDate(row);
    return date?recentDateFormat.format(date):'—';
  }
  function deliveryBatchNotes(rows){
    const groups=new Map(),notes=new Map();
    for(const row of rows){
      if(!row.syncEventId||!row.itemId||!row.id||row.movementType==='REVERSIÓN')continue;
      const key=JSON.stringify([row.syncEventId,row.itemId]);
      if(!groups.has(key))groups.set(key,new Set());
      groups.get(key).add(row.id);
    }
    for(const ids of groups.values()){
      if(ids.size<2)continue;
      for(const id of ids)notes.set(id,ids.size+' renglones de este elemento en el mismo guardado');
    }
    return notes;
  }
  function recentHeaderButton(kind,key,title){
    const order=recentOrder[kind],index=order.findIndex(entry=>entry.key===key);
    const dir=activeRecentOrder(kind).find(entry=>entry.key===key)?.dir;
    const name=key==='balance'?'Saldo nuevo':title;
    const hint=index<0?'Ordenar por '+name+' en orden ascendente':
      name+', prioridad '+(index+1)+'. Cambiar a '+(dir===1?'descendente':'ascendente');
    const arrow=dir===1?'↑':dir===-1?'↓':'↕';
    return '<button type="button" data-recent-sort="'+key+'" title="'+hint+'" aria-label="'+hint+'">'+
      title+' <span aria-hidden="true">'+arrow+(index<0?'':'<sup>'+(index+1)+'</sup>')+'</span></button>';
  }
  function recentMovementTable(kind,rows,people,batchNotes){
    const delivery=kind==='delivery',columns=recentColumns(kind),primary=activeRecentOrder(kind)[0];
    const head=Object.entries(columns).map(([key,title])=>{
      const aria=key===primary.key?' aria-sort="'+(primary.dir===1?'ascending':'descending')+'"':'';
      return '<th scope="col"'+aria+'>'+recentHeaderButton(kind,key,title)+'</th>';
    }).join('');
    const line=value=>value?'<span>'+esc(value)+'</span>':'';
    const body=rows.map(row=>{
      const detail=recentDetails(kind,row,people);
      const replacement=delivery?deliveryReplacementLabel(row):'';
      const isReversal=row.movementType==='REVERSIÓN';
      const asset=row.assetId||row.assetLabel?movementAssetLabel(row):'';
      const element='<strong>'+esc((isReversal?'REVERSIÓN · ':'')+movementItem(row))+'</strong>'+
        line(asset)+line(row.isTestAsset===true?'Prueba':'')+line(delivery?row.deliveryType:incomePurpose(row))+line(movementLocation(row))+
        line(replacement?'Trae reposición: '+replacement:'')+line(row.notes)+
        (delivery?line(loanReturnSummary(row)):'')+reversalStatus(row)+reversalRequester(row)+
        (isReversal?line('Bodeguero y registro del movimiento original'):'')+movementSyncStatus(row);
      const balances=delivery||isReversal?
        (row.balanceBefore!=null?line('Anterior: '+row.balanceBefore):'')+
        (row.balanceAfter!=null?line('Nuevo: '+row.balanceAfter):''):'';
      const quantity=esc(row.quantity??'—')+(isReversal?line(row.stockDelta>0?'Reintegrada':'Retirada'):'');
      const values=[esc(recentMovementTime(row))+(delivery?line(batchNotes.get(row.id)):''),element,quantity,
        (balances+(!delivery?line(row.originMine):''))||'—',
        (row.exitKind==='mine'?line('Quién transporta: '+(detail.person||'No informado')):line(detail.person||'No informado'))+line(detail.document),line(detail.company||'No informada')+line(detail.area),
        line(detail.keeper||'Sin dato histórico'),line(detail.operator||'No informado')];
      return '<tr'+reversalAppearance(row)+'>'+values.map(value=>'<td>'+value+'</td>').join('')+'</tr>';
    }).join('');
    const title=delivery?'Entregas recientes':'Ingresos recientes';
    return '<div class="recentTableScroll" tabindex="0" role="region" aria-label="'+title+'"><table aria-label="'+title+'"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  }
  wideQueries?.addEventListener('change',()=>{if($('#app')&&!$('#app').hidden)renderRecentQueries()});
  function renderRecentQueries(){if(currentView==='movementLedger'){refreshLedger();return}const deliveries=$('#recentDeliveriesList'),incomes=$('#recentIncomesList');if(!deliveries||!incomes)return;
    if(['recentDeliveries','recentIncomes'].includes(currentView)&&!recentHistoryData(currentView==='recentIncomes'?'income':'delivery',true)){(currentView==='recentIncomes'?incomes:deliveries).replaceChildren();return;}
    $('#recentDeliveriesCount').hidden=$('#recentIncomesCount').hidden=false;
    const directory=recentPeople(),people=directory.byId,peopleByDocument=directory.byDocument;
    const deliveryRows=recentQueryRows('delivery',directory),incomeRows=recentQueryRows('income',directory),batchNotes=deliveryBatchNotes(deliveryRows);const deliveryRange=recentDateRange('delivery'),incomeRange=recentDateRange('income');$('#recentDeliveriesCount').textContent=deliveryRange.from&&deliveryRange.to&&deliveryRange.from>deliveryRange.to?'La fecha inicial debe ser anterior o igual a la fecha final.':`${deliveryRows.length} ${deliveryRows.length===1?'entrega':'entregas'} · ${recentFilterLabel('delivery')}`;deliveries.innerHTML=wideQueries?.matches&&deliveryRows.length?recentMovementTable('delivery',deliveryRows,directory,batchNotes):deliveryRows.map(row=>{const person=people.get(row.recipientId),operatorDocument=String(row.actorDocument||row.operatorDocument||''),operator=peopleByDocument.get(operatorDocument)||people.get(row.operatorId),operatorName=operator?.nombre||row.operatorName||operatorDocument||'No informado';return `<article${reversalAppearance(row)}><div><b>${row.movementType==='REVERSIÓN'?'REVERSIÓN · ':''}${esc(movementItem(row))}</b>${reversalStatus(row)}${row.movementType==='REVERSIÓN'?reversalBalance(row):!row.assetId&&Number.isFinite(Number(row.balanceBefore))&&Number.isFinite(Number(row.balanceAfter))?`<span><b>Saldo:</b> ${esc(row.balanceBefore)} · <b>− Cantidad entregada:</b> ${esc(row.quantity||0)} · <b>Nuevo saldo:</b> ${esc(row.balanceAfter)}</span>`:''}<span>${esc(recentMovementTime(row))}</span>${batchNotes.has(row.id)?`<span>${esc(batchNotes.get(row.id))}</span>`:''}${deliveryReplacementLabel(row)?`<span>Trae reposición: ${esc(deliveryReplacementLabel(row))}</span>`:''}${movementSyncStatus(row)}<span>${row.exitKind==='mine'?'Quién transporta':'Recibe'}: ${esc(person?.nombre||row.recipientName||'No informado')}</span><span>Documento: ${esc(person?.documento||row.recipientDocument||'No informado')}</span><span>Empresa: ${esc(row.exitKind==='warehouse'?(row.recipientCompany||'No aplica'):row.recipientCompany||person?.empresa||'No informada')}</span><span>Área: ${esc(person?.area||'No informada')}</span>${reversalRequester(row)}${movementPeople(row,operatorName)}${row.assetLabel?`<span>Activo específico: ${esc(movementAssetLabel(row))}</span>`:''}${row.assetId||row.deliveryType?`<span>Tipo de entrega: ${esc(row.deliveryType||'No especificado')}</span>`:''}${row.destination?`<span>Destino: ${esc(movementLocation(row))}</span>`:''}${loanReturnSummary(row)?`<span>${esc(loanReturnSummary(row))}</span>`:''}</div></article>`}).join('')||'<p class="permission">No hay entregas que coincidan con el rango y los filtros seleccionados.</p>';$('#recentIncomesCount').textContent=incomeRange.from&&incomeRange.to&&incomeRange.from>incomeRange.to?'La fecha inicial debe ser anterior o igual a la fecha final.':`${incomeRows.length} ${incomeRows.length===1?'ingreso':'ingresos'} · ${recentFilterLabel('income')}`;incomes.innerHTML=wideQueries?.matches&&incomeRows.length?recentMovementTable('income',incomeRows,directory):incomeRows.map(row=>`<article${reversalAppearance(row)}><div><b>${row.movementType==='REVERSIÓN'?'REVERSIÓN · ':''}${esc(movementItem(row))}</b><span>${esc(recentMovementTime(row))} · Cantidad: ${esc(row.quantity||1)}</span>${reversalStatus(row)}${row.movementType==='REVERSIÓN'?reversalBalance(row)+reversalRequester(row):''}${movementPeopleFromPersonal(row)}${movementSyncStatus(row)}${row.assetLabel?`<span>${esc(movementAssetLabel(row))}</span>`:''}${row.incomeType?`<span>${esc(row.incomeType)} · Mina de origen: ${esc(row.originMine)}</span>`:''}${row.notes?`<span>Observaciones: ${esc(row.notes)}</span>`:''}</div></article>`).join('')||'<p class="permission">No hay ingresos que coincidan con el rango y los filtros seleccionados.</p>';
    updateRecentSort('delivery');updateRecentSort('income');
  }
  function recentControls(kind){
    const categories=kind==='delivery'?['all','epp','assets','reversals']:['all','reversals'];
    const choices=categories.map(key=>'<label><input type="radio" name="'+kind+'Category" value="'+key+'"'+
      (key==='all'?' checked':'')+'><span>'+categoryLabels[key].toLocaleUpperCase('es')+'</span></label>').join('');
    return '<fieldset id="'+kind+'CategoryFilter" class="deliveryCategoryFilter"><legend>MOSTRAR</legend>'+
      '<div class="deliveryCategoryOptions">'+choices+'</div></fieldset>';
  }
  function setupRecentSort(kind){
    const list=$('#'+(kind==='delivery'?'recentDeliveriesList':'recentIncomesList'));
    const controls=document.createElement('div');
    controls.className='recentSortControls';controls.id=kind+'SortControls';
    controls.setAttribute('role','group');controls.setAttribute('aria-label','Ordenar por columna');
    const status=document.createElement('div');status.id=kind+'SortStatus';status.className='recentSortStatus';
    status.tabIndex=-1;status.setAttribute('aria-label','Prioridad de orden');
    list.before(status,controls);
    const section=list.closest('section');
    section.addEventListener('click',event=>{
      const button=event.target.closest('[data-recent-sort],[data-priority]');
      if(!button)return;
      const key=button.dataset.recentSort||button.dataset.key,action=button.dataset.priority;
      const scroll=list.querySelector('.recentTableScroll')?.scrollLeft;
      if(action)changeRecentPriority(kind,key,action);
      else recentSort(kind,key);
      renderRecentQueries();
      const table=list.querySelector('.recentTableScroll');
      if(table&&scroll!=null)table.scrollLeft=scroll;
      let focus;
      if(action){
        focus=status.querySelector('[data-key="'+key+'"][data-priority="'+action+'"]:enabled')||
          status.querySelector('[data-key="'+key+'"]:enabled')||status.querySelector('button:enabled')||status;
      }else{
        focus=(wideQueries?.matches?list:controls).querySelector('[data-recent-sort="'+key+'"]');
      }
      focus?.focus({preventScroll:true});
    });
  }
  function updateRecentSort(kind){
    const order=recentOrder[kind],columns=recentColumns(kind);
    const controls=$('#'+kind+'SortControls');
    const headers=Object.entries(columns).map(([key,title])=>recentHeaderButton(kind,key,title)).join('');
    if(controls.innerHTML!==headers)controls.innerHTML=headers;
    const entries=order.map(({key},index)=>{
      const name=key==='balance'?'Saldo nuevo':columns[key];
      const control=(action,symbol,label)=>'<button type="button" data-key="'+key+'" data-priority="'+action+
        '" title="'+label+'" aria-label="'+label+'">'+symbol+'</button>';
      return '<span class="recentSortEntry"><span>'+(index+1)+'. '+name+'</span>'+
        (index>0?control('left','←','Subir prioridad de '+name):'')+
        (index+1<order.length?control('right','→','Bajar prioridad de '+name):'')+
        control('remove','×','Quitar '+name+' del orden')+'</span>';
    });
    const status=$('#'+kind+'SortStatus');
    const line='<span>Orden:</span> '+(entries.join(' ')||'Más recientes primero')+
      (recentCategory(kind)==='reversals'?'<span>Cada par se ordena por la reversión. Incluye ambos movimientos si uno está en el rango.</span>':'');
    if(status.innerHTML!==line)status.innerHTML=line;
  }
  let paintLedger;
  function refreshLedger(){
    const host=$('#plazaLedger');
    if(!paintLedger){
      paintLedger=window.SKPlazaLedger.mount(host);
      const first=new Date();first.setDate(first.getDate()-29);
      host.querySelector('[data-from]').value=localDateValue(first);host.querySelector('[data-to]').value=localDateValue(new Date());
      const note=document.createElement('p');note.id='plazaHistoryStatus';note.setAttribute('role','status');host.querySelector('.ledgerFilters').after(note);
      host.addEventListener('change',event=>{if(event.target.matches('[data-from],[data-to]'))refreshLedger();});
    }
    const from=host.querySelector('[data-from]').value,to=host.querySelector('[data-to]').value,note=$('#plazaHistoryStatus');
    if(from&&to&&from>to){note.hidden=false;note.textContent='Revisa el rango de fechas.';host.querySelector('.ledgerRows').hidden=true;return;}
    const source=plazaHistoryData({series:['blendingIncomes','blendingDeliveries','warehouseQuantityHistory'],from,to},note,refreshLedger,'ledger',true);
    host.querySelector('.ledgerRows').hidden=!source;
    if(source)paintLedger(source);
    else host.querySelector('.ledgerPages').hidden=true;
  }
  function setupQueryMenu(){
    $('#movementReports').addEventListener('click',event=>{
      const button=event.target.closest('[data-report]');if(button)showView(button.dataset.report);
    });
if(!$('#recentDeliveries')){const contacts=$('#contacts'),delivery=document.createElement('section'),income=document.createElement('section');delivery.id='recentDeliveries';delivery.className='view recentMovements';delivery.innerHTML='<div class="deliveryQueryTitle"><h2>ENTREGAS RECIENTES</h2><button type="button" id="clearDeliveryFilters">LIMPIAR FILTROS</button><button type="button" data-earlier-movements>VER HISTORIAL</button></div><div class="deliveryQueryFilters"><label>DESDE FECHA<input id="deliveryDateFrom" type="date"></label><label>DESDE HORA<input id="deliveryTimeFrom" type="time"></label><label>HASTA FECHA<input id="deliveryDateTo" type="date"></label><label>HASTA HORA<input id="deliveryTimeTo" type="time"></label><form id="deliveryHistoryQueryForm" class="recentElementFilter"><label>FILTRAR POR ELEMENTO<select name="itemId"></select></label></form>'+recentControls('delivery')+'<div class="deliveryExportActions"><button type="button" id="exportDeliveriesExcel">DESCARGAR EXCEL</button><button type="button" id="exportDeliveriesPdf">DESCARGAR PDF</button></div></div><p id="recentDeliveriesCount" class="permission"></p><div id="recentDeliveriesList" class="recentMovementList"></div>';income.id='recentIncomes';income.className='view recentMovements';income.innerHTML='<div class="deliveryQueryTitle"><h2>INGRESOS RECIENTES</h2><button type="button" id="clearIncomeFilters">LIMPIAR FILTROS</button><button type="button" data-earlier-movements>VER HISTORIAL</button></div><div class="deliveryQueryFilters"><label>DESDE FECHA<input id="incomeDateFrom" type="date"></label><label>DESDE HORA<input id="incomeTimeFrom" type="time"></label><label>HASTA FECHA<input id="incomeDateTo" type="date"></label><label>HASTA HORA<input id="incomeTimeTo" type="time"></label><form id="incomeHistoryQueryForm" class="recentElementFilter"><label>FILTRAR POR ELEMENTO<select name="itemId"></select></label></form>'+recentControls('income')+'<div class="deliveryExportActions"><button type="button" id="exportIncomesExcel">DESCARGAR EXCEL</button><button type="button" id="exportIncomesPdf">DESCARGAR PDF</button></div></div><p id="recentIncomesCount" class="permission"></p><div id="recentIncomesList" class="recentMovementList"></div>';contacts.after(delivery,income)}if(!$('#queryMenuStyle')){const style=document.createElement('style');style.id='queryMenuStyle';style.textContent='.queryMenuGrid{display:grid;grid-template-columns:1fr;gap:12px}.queryMenuGrid button{min-height:70px;font-size:1.02rem;background:linear-gradient(145deg,#f4f5f6,#d5dade);color:#263642;border:1px solid #c4cacf}.recentMovementList{display:grid;gap:10px}.recentMovementList article{border:1px solid #d7e0e7;border-radius:10px;padding:12px;background:#fff}.recentMovementList article>div{display:grid;gap:4px}.recentMovementList span{color:#52687a}.deliveryQueryFilters{display:grid;grid-template-columns:repeat(2,minmax(150px,1fr));gap:12px;margin:12px 0 16px}.deliveryQueryFilters label{display:flex;flex-direction:column;gap:6px;font-weight:800}.recentElementFilter{grid-column:1/-1;min-width:0}.deliveryCategoryFilter{grid-column:1/-1;min-width:0;margin:0;padding:0;border:0}.deliveryCategoryFilter legend{font-weight:800;font-size:.85rem;margin-bottom:7px;padding:0}.deliveryCategoryOptions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;padding:5px;background:#edf2f6;border:1px solid #d7e0e7;border-radius:10px}.deliveryCategoryOptions label{position:relative;min-width:0;cursor:pointer}.deliveryCategoryOptions input{position:absolute;opacity:0;width:1px;height:1px;margin:0}.deliveryCategoryOptions span{display:flex;align-items:center;justify-content:center;min-height:42px;padding:7px 5px;border:1px solid transparent;border-radius:7px;text-align:center;color:#334e62;font-size:.82rem;line-height:1.2;box-sizing:border-box}.deliveryCategoryOptions input:checked+span{background:#173d59;color:#fff;border-color:#173d59;box-shadow:0 1px 3px #173d5926}.deliveryCategoryOptions input:focus-visible+span{outline:3px solid #e7b45a;outline-offset:2px}.deliveryQueryTitle{display:flex;align-items:center;justify-content:space-between;gap:12px}.deliveryQueryTitle h2{margin:0}.deliveryQueryTitle button{width:auto;min-height:38px;padding:8px 14px;background:#eef3f7;color:#173d59;border:1px solid #b9c8d3;font-weight:800}.deliveryExportActions{grid-column:1/-1;display:flex;gap:10px;flex-wrap:wrap}.deliveryExportActions button{flex:1;min-width:160px;color:#fff}.deliveryExportActions #exportDeliveriesExcel,.deliveryExportActions #exportIncomesExcel{background:#217346;border:1px solid #185c37}.deliveryExportActions #exportDeliveriesExcel:hover,.deliveryExportActions #exportDeliveriesExcel:focus-visible,.deliveryExportActions #exportIncomesExcel:hover,.deliveryExportActions #exportIncomesExcel:focus-visible{background:#185c37}.deliveryExportActions #exportDeliveriesPdf,.deliveryExportActions #exportIncomesPdf{background:#c62828;border:1px solid #a91f1f}.deliveryExportActions #exportDeliveriesPdf:hover,.deliveryExportActions #exportDeliveriesPdf:focus-visible,.deliveryExportActions #exportIncomesPdf:hover,.deliveryExportActions #exportIncomesPdf:focus-visible{background:#a91f1f}@media(max-width:600px){.deliveryQueryFilters{grid-template-columns:1fr}.recentElementFilter,.deliveryCategoryFilter,.deliveryExportActions{grid-column:1}.deliveryExportActions{flex-direction:column}}';document.head.append(style)}const overlay=document.createElement('div');overlay.id='plazaQueryMenu';overlay.className='registerMenuOverlay';overlay.hidden=true;overlay.innerHTML='<div class="registerMenu"><div class="registerMenuHead"><h2>HACER CONSULTAS</h2><button type="button" data-close-query aria-label="Volver a Inicio">VOLVER</button></div><p>SELECCIONA LA CONSULTA.</p><div class="queryMenuGrid"><button type="button" data-query-view="stockQuery">CONSULTAR EXISTENCIAS</button><button type="button" data-query-view="assetQuery">ACTIVOS FIJOS</button><button type="button" data-query-view="contacts">PERSONAL</button><button type="button" data-query-view="loanHistory">PRÉSTAMOS Y DEVOLUCIONES</button><button type="button" data-query-view="movementLedger">HISTORIAL DE MOVIMIENTOS</button></div></div>';document.body.append(overlay);const close=()=>{overlay.hidden=true};overlay.addEventListener('click',event=>{if(event.target===overlay||event.target.closest('[data-close-query]'))close();const button=event.target.closest('[data-query-view]');if(button){close();showView(button.dataset.queryView)}});for(const kind of ['delivery','income']){const form=$('#'+kind+'HistoryQueryForm');setupItemSearch(form,'Filtrar '+(kind==='delivery'?'entregas':'ingresos')+' por elemento');form.addEventListener('submit',event=>event.preventDefault());form.addEventListener('change',renderRecentQueries);resetRecentFilters(kind);$('#clear'+(kind==='delivery'?'Delivery':'Income')+'Filters').addEventListener('click',()=>{resetRecentFilters(kind);renderRecentQueries()});for(const field of ['DateFrom','TimeFrom','DateTo','TimeTo'])$('#'+kind+field).addEventListener('change',renderRecentQueries);
    const dateFrom=$('#'+kind+'DateFrom'),dateTo=$('#'+kind+'DateTo');
    dateFrom.closest('section')?.querySelector('[data-earlier-movements]')?.addEventListener('click',()=>{
      const end=new Date(),start=new Date();
      end.setDate(end.getDate()-30);
      start.setDate(start.getDate()-59);
      dateFrom.value=localDateValue(start);
      dateTo.value=localDateValue(end);
      renderRecentQueries();
      dateFrom.focus();
    });
    setupRecentSort(kind);$('#'+kind+'CategoryFilter').addEventListener('change',renderRecentQueries)
  }$('#exportDeliveriesExcel').addEventListener('click',exportDeliveriesExcel);$('#exportDeliveriesPdf').addEventListener('click',exportDeliveriesPdf);$('#exportIncomesExcel').addEventListener('click',exportIncomesExcel);$('#exportIncomesPdf').addEventListener('click',exportIncomesPdf);let scrollTop=$('#deliveryScrollTop');if(!scrollTop){scrollTop=document.createElement('button');scrollTop.id='deliveryScrollTop';scrollTop.type='button';scrollTop.hidden=true;scrollTop.textContent='↑';scrollTop.setAttribute('aria-label','Volver al inicio de Entregas recientes');scrollTop.title='Volver arriba';document.body.append(scrollTop);scrollTop.addEventListener('click',()=>window.scrollTo({top:0,behavior:'smooth'}));window.addEventListener('scroll',()=>{scrollTop.hidden=!(currentView==='recentDeliveries'&&window.scrollY>480)},{passive:true})}window.openPlazaQueryMenu=()=>{showView('home');overlay.hidden=false}}
  let historyPersonId='';
  const validQueryRow=row=>!row.deleted&&!row.reversed&&!row.reversado;
  function queryPerson(row){return(data.personal||[]).find(person=>person.id===row.recipientId||person.id===row.broughtById)||null}
  function queryMatchesPerson(row,id){const person=(data.personal||[]).find(p=>p.id===id);return row.recipientId===id||row.broughtById===id||row.returnedById===id||Boolean(person?.documento&&[row.recipientDocument,row.broughtByDocument,row.returnedByDocument].includes(person.documento))}
  function queryMatchesItem(row,id){if(row.itemId)return String(row.itemId)===String(id);const item=findItem(id),asset=(data.assets||[]).find(a=>a.id===row.assetId);return Boolean(item&&norm(row.itemName||asset?.clase)===norm(itemName(item)))}
  function personHistoryRows(){
    const itemId=$('#personQueryForm').elements.itemId.value;
    const fromValue=$('#personFrom').value,toValue=$('#personTo').value;
    const from=fromValue?new Date(fromValue+'T00:00:00'):null,to=toValue?new Date(toValue+'T23:59:59.999'):null;
    if(!historyPersonId||from&&to&&from>to)return [];
    return (plazaQueryData('person-history').blendingDeliveries||[]).filter(row=>{
      const date=movementDate(row);
      return row.movementType!=='DEVOLUCIÓN'&&(validQueryRow(row)||!row.deleted&&row.reversalMovementId)&&date&&
        queryMatchesPerson(row,historyPersonId)&&(!itemId||queryMatchesItem(row,itemId))&&(!from||date>=from)&&(!to||date<=to);
    }).map(row=>({...row,queryType:row.movementType==='REVERSIÓN'?'REVERSIÓN':row.deliveryType||'ENTREGA'}))
      .sort((a,b)=>movementDate(b)-movementDate(a));
  }
  function queryMovementCard(row){if(row.movementType==='REVERSIÓN')return `<article${reversalAppearance(row)}><div><b>REVERSIÓN · ${esc(movementItem(row))}</b><span>${esc(movementDate(row)?.toLocaleString('es-CO'))}</span>${reversalBalance(row)}${reversalStatus(row)}${reversalRequester(row)}${movementPeopleFromPersonal(row)}${movementSyncStatus(row)}</div></article>`;const person=queryPerson(row),name=row.queryType==='INGRESO'?(row.broughtByName||person?.nombre):(row.recipientName||person?.nombre),unit=findItem(row.itemId)?.unit||findItem(row.itemId)?.CI_UNIDAD_MEDIDA||'unidades';return `<article${reversalAppearance(row)}><div><b>${esc(row.queryType)} · ${esc(movementItem(row))}</b>${reversalStatus(row)}<span>${esc(movementDate(row)?.toLocaleString('es-CO'))} · Cantidad: ${esc(row.quantity??1)} ${esc(unit)}</span><span>${row.queryType==='INGRESO'?'Trae':row.exitKind==='mine'?'Quién transporta':'Recibe'}: ${esc(name||'No informado')} · Documento: ${esc(person?.documento||row.recipientDocument||row.broughtByDocument||'No informado')}</span>${(row.exitKind!=='warehouse'||row.recipientCompany)&&!['INGRESO','DEVOLUCIÓN'].includes(row.queryType)?`<span>${row.exitKind==='mine'?'Empresa de quien transporta':'Empresa receptora'}: ${esc(String(row.recipientCompany||'').trim()||'Sin empresa registrada')}</span>`:''}${deliveryReplacementLabel(row)?`<span>Trae reposición: ${esc(deliveryReplacementLabel(row))}</span>`:''}${row.assetLabel?`<span>Activo: ${esc(movementAssetLabel(row))}</span>`:''}${row.destination?`<span>Destino: ${esc(movementLocation(row))}</span>`:''}${row.notes?`<span>Observaciones: ${esc(row.notes)}</span>`:''}${loanReturnSummary(row)?`<span>${esc(loanReturnSummary(row))}</span>`:''}${movementPeopleFromPersonal(row)}${movementSyncStatus(row)}</div></article>`}
  function queryStock(item){if(!isFixedItem(item))return itemAvailability(item);return(data.assets||[]).filter(asset=>asset.isTestAsset!==true&&norm(asset.clase)===norm(itemName(item))&&!isRetired(asset)&&assetAvailableForDelivery(asset)).length}
  let stockGroup='',stockRootFilter='';
  const stockBalances=new Map();
  function stockEntries(items,group,query){
    const groups=window.SKSpareGroups;
    const catalog=items.filter(item=>item.id&&!item.deleted&&item.active!==false&&item.recordType!=='formOptions'&&item.id!=='SYSTEM-FORM-OPTIONS-V1');
    if(group)return groups.parts(catalog,group,query).map(item=>({item}));
    const groupTypes=new Set(catalog.map(groups.key));
    const folderText=value=>norm(value).replace(/(yt|columna)\s+(?=\d)/g,'$1').replace(/\brepuestos\b/g,'repuesto');
    const words=folderText(query).split(/\s+/);
    const folders=groups.types.filter(type=>groupTypes.has(type)&&words.every(word=>folderText(groups.groupName(type)).includes(word)));
    const common=catalog.filter(item=>!groups.key(item)&&groups.matches(item,query))
      .sort((a,b)=>recentCollator.compare(itemName(a),itemName(b)));
    return [...folders.map(type=>({type})),...common.map(item=>({item}))];
  }
  function stockLayout(entries,wide){
    const rows=[],perRow=wide?2:1;
    for(let i=0;i<entries.length;i+=perRow)rows.push(entries.slice(i,i+perRow));
    return {rows,paired:perRow===2&&entries.length>1};
  }
  function stockFolderButton(type){
    const button=document.createElement('button');button.type='button';button.dataset.stockGroup=type;
    const folder=document.createElement('span');folder.textContent='📂';folder.setAttribute('aria-hidden','true');
    button.append(folder,window.SKSpareGroups.groupName(type));return button;
  }
  function appendStockCells(row,{type,item},query){
    if(type){
      row.insertCell().append(stockFolderButton(type));
      // La carpeta ocupa una entrada de la tabla, sin saldo ni ficha propios.
      row.insertCell();row.insertCell();return;
    }
    const groups=window.SKSpareGroups,name=stockGroup?groups.partName(item):itemName(item);
    const label=row.insertCell();label.textContent=name;
    const badges=groups.itemBadges(item);
    if(badges)label.insertAdjacentHTML('afterbegin',badges);
    label.insertAdjacentHTML('beforeend',groups.aliasLine(item,query));
    if(stockGroup&&item.sparePartCode){
      const code=document.createElement('small');code.textContent='Código: '+item.sparePartCode;label.append(code);
    }
    if(!stockBalances.has(item.id))stockBalances.set(item.id,queryStock(item));
    row.insertCell().textContent=stockBalances.get(item.id);
    row.insertCell().append(window.SKInventoryReference.link(item.referenceUrl,name));
  }
  function renderStockList(){
    const groups=window.SKSpareGroups,search=$('#stockSearch');
    $('#stockQueryTitle').textContent=stockGroup?groups.groupName(stockGroup):'CONSULTAR EXISTENCIAS';
    search.placeholder=stockGroup?'Buscar por ítem, código o nombre…':'Buscar elemento o carpeta…';
    const entries=stockEntries(data.inventoryCriteria||[],stockGroup,search.value);
    const layout=stockLayout(entries,wideQueries?.matches);
    const wrap=$('#stockQuery .stockTableWrap');
    wrap.hidden=!layout.rows.length;
    wrap.classList.toggle('stockPaired',layout.paired);
    for(const header of wrap.querySelectorAll('th:nth-child(n+4)'))header.hidden=!layout.paired;
    const rows=layout.rows.map(pair=>{
      const row=document.createElement('tr');
      for(const entry of pair)appendStockCells(row,entry,search.value);
      return row;
    });
    wrap.querySelector('tbody').replaceChildren(...rows);
    const empty=$('#stockEmpty');empty.hidden=entries.length>0;
    empty.textContent=search.value.trim()?'No hay coincidencias en esta lista.':'No hay elementos en esta lista.';
  }
  function changeStockGroup(type){
    const search=$('#stockSearch'),previous=stockGroup;
    if(type)stockRootFilter=search.value;
    stockGroup=type;search.value=type?'':stockRootFilter;
    renderStockList();paintPlazaNavigation();
    if(type)$('#stockQueryTitle').focus();
    else ($('#stockQuery [data-stock-group="'+previous+'"]')||search).focus();
  }
  const assetConsultationColumns=[
    ['number','#'],['label','Clase'],['model','Modelo'],['manufacturer','Fabricante'],
    ['mark','Marca'],['markNumber','N.º de marca'],['serial','Serial'],['owner','Mina propietaria'],
    ['area','Asignada a'],['location','Ubicación'],['state','Estado'],['responsible','Responsable'],
    ['observations','Observaciones']
  ];
  // Cada lista conserva sus prioridades al filtrar, sin compartirlas con otros movimientos.
  const assetOrders=new WeakMap();
  function assetOrder(host){
    if(!assetOrders.has(host))assetOrders.set(host,window.SKAssetSort.create(assetConsultationColumns));
    return assetOrders.get(host);
  }
  function orderedAssets(rows,order){
    return order.order(rows,row=>row.values,row=>row.external);
  }
  let assetConsultationSource=null,assetConsultationCache=[],highlightedQueryAsset='';
  function assetRepairDays(asset,at=Date.now()){
    if(!asset.repairStartedAt&&norm(asset.estado)!=='en reparacion')return '';
    const started=Date.parse(asset.repairStartedAt);
    if(!Number.isFinite(started)||started>at)return '';
    const first=window.SKAssetHistory.localTime(new Date(started).toISOString()).date;
    const current=window.SKAssetHistory.localTime(new Date(at).toISOString()).date;
    return Math.round((Date.parse(current+'T00:00:00Z')-Date.parse(first+'T00:00:00Z'))/86400000);
  }
  function assetConsultationStatus(row){
    if(row.syncRejected||row.syncError||row.status==='rejected')return 'REQUIERE REVISIÓN';
    if(row.bridgePending||row._historyConfirmed===false)return 'SIN CONFIRMAR';
    return row.syncState==='pending'?'PENDIENTE DE SINCRONIZACIÓN':'';
  }
  function assetConsultationRows(snapshot=data){
    const clean=value=>String(value??'').trim(),meaningful=value=>/^no aplica$/i.test(clean(value))?'':clean(value);
    const people=new Map((snapshot.personal||[]).map(person=>[String(person.id),person]));
    const activeCriteria=(snapshot.inventoryCriteria||[]).filter(item=>isFixedItem(item)&&!item.deleted&&item.active!==false);
    const criteriaById=new Map(activeCriteria.map(item=>[item.id,item]));
    const criteriaByName=new Map(activeCriteria.map(item=>[norm(itemName(item)),item]));
    const directory={...snapshot},states=new Map();
    const priority={'':0,'PENDIENTE DE SINCRONIZACIÓN':1,'SIN CONFIRMAR':2,'REQUIERE REVISIÓN':3};
    for(const name of ['novelties','blendingIncomes','blendingDeliveries']){
      directory[name]=(snapshot[name]||[]).filter(row=>row&&movementUsable(row));
      for(const row of snapshot[name]||[]){
        if(!row?.assetId||row.deleted||row.reversed||row.reversado||row.reversedAt)continue;
        const state=assetConsultationStatus(row),key=String(row.assetId);
        if(priority[state]>(priority[states.get(key)]||0))states.set(key,state);
      }
    }
    const project=window.SKAssetHistory.batchProjector(directory);
    // La consulta recorre el directorio completo, sin usar el catálogo ni el saldo de las salidas.
    return (snapshot.assets||[]).filter(asset=>asset&&!asset.deleted).map(original=>{
      const projection=plazaAssetProjection(original,directory,project(original));
      const asset=projection.asset,assigned=projection.assigned;
      const person=people.get(String(asset.asignadaId||''));
      const responsibleName=clean(asset.nombreResponsable||assigned?.name||person?.nombre);
      const responsibleDocument=clean(asset.documentoResponsable||assigned?.document||person?.documento);
      const ownState=assetConsultationStatus(original),eventState=states.get(String(asset.id))||'';
      const status=priority[ownState]>=priority[eventState]?ownState:eventState;
      const equipment=window.SKAssetRules.isColumn(asset)||window.SKAssetRules.isYtClass(asset.clase);
      const external=window.SKAssetRules.isExternalAsset(asset),custody=window.SKAssetRules.custody(asset,projection.events);
      // Las proyecciones antiguas pueden reemplazar el área del alta por la del receptor.
      const initial=original.areaAsignadaRevision ? window.SKAssetRules.custody(original).initial : custody.initial;
      const size=window.SKAssetRules.assetSize?.(asset);
      const criterion=criteriaById.get(asset.criteriaId)||criteriaByName.get(norm(asset.clase));
      const expectedUnit=window.SKAssetRules.sizeUnitFor?.(asset,criterion);
      const sizePending=!!expectedUnit&&size?.unit!==expectedUnit;
      const values={
        size:window.SKAssetRules.formatSize?.(size)||'',sizePending,
        label:clean(asset.clase)||'Sin clase',
        number:window.SKAssetRules.classNumberValue(asset),
        mark:(equipment?[asset.marcaActual,asset.marcaInterna,asset.nuevaMarca]:
          [asset.nuevaMarca,asset.marcaPrevia,asset.marcaActual,asset.marcaInterna,asset.marcaAnterior]).map(meaningful).find(Boolean)||'',
        markNumber:meaningful(asset.numeroMarcaActual)||(equipment?meaningful(asset.marcaAnterior):''),
        serial:window.SKAssetRules?.isColumn?.(asset)?'':clean(window.SKAssetRules?.searchSerial?.(asset.serial)??asset.serial)||clean(window.SKAssetRules?.serialStatusLabel?.(asset)),
        state:clean(asset.estado),location:custody.location,area:initial,owner:custody.owner,
        responsible:[responsibleName,responsibleDocument].filter(Boolean).join(' · '),
        model:[meaningful(asset.modelo),window.SKAssetRules.isColumn(asset)&&meaningful(asset.largo)&&asset.largo+' ft'].filter(Boolean).join(' · '),manufacturer:meaningful(asset.fabricante||asset.marcaComercial),
        observations:window.SKAssetRules.observations(asset,projection.events),
        responsibleName,responsibleDocument,status,
        repairStartedAt:clean(asset.repairStartedAt)
      };
      const visibleText=assetConsultationColumns.filter(([key])=>key!=='number').map(([key])=>values[key]).concat(values.size,sizePending?'Revisar tamaño':'').join(' ');
      const searchable=[visibleText,status,external?'externo externa externos externas transitorio':''].join(' ');
      const searchIndex=window.SKAssetSearch.indexText(asset,searchable,{ignoreClassNumber:true});
      return {original,asset,values,external,visibleText,searchIndex};
    }).sort((a,b)=>Number(a.external)-Number(b.external)||recentCollator.compare(a.values.label,b.values.label)||
      Number(!a.values.number)-Number(!b.values.number)||recentCollator.compare(a.values.number,b.values.number)||
      recentCollator.compare(a.values.mark,b.values.mark)||
      recentCollator.compare(a.values.serial,b.values.serial)||recentCollator.compare(String(a.asset.id||''),String(b.asset.id||'')));
  }
  function filteredAssetConsultation(refresh=false){
    const classes=$('#plazaAssetClass');
    if(refresh||assetConsultationSource!==data){
      assetConsultationCache=assetConsultationRows();assetConsultationSource=data;
      if(classes)window.SKAssetRules.updateDirectoryClasses(classes,data.assets||[]);
    }
    const query=assetQueryMatcher($('#plazaAssetSearch')?.value||'');
    const repairOnly=$('#plazaAssetState')?.value==='repair';
    const matches=assetConsultationCache.filter(row=>(!classes?.value||window.SKAssetRules.directoryClassKey(row.asset)===classes.value)&&
      (!repairOnly||Boolean(row.asset.repairStartedAt)||norm(row.asset.estado)==='en reparacion')&&query.matchesIndex(row.searchIndex));
    return {query,rows:orderedAssets(matches,assetOrder($('#assetQuery'))),total:assetConsultationCache.length};
  }
  function assetQueryMatcher(value){
    return window.SKAssetSearch.query(value,{ignoreClassNumber:true});
  }
  function assetDirectoryCells(row,query,mode){
    const {asset,values,external}=row,extra=query.extra(asset,row.visibleText);
    const tag=mode==='picker'?'span':'td';
    return assetConsultationColumns.map(([key])=>{
      const value=values[key]||(key==='location'?'Sin ubicación registrada':key==='state'?'Sin estado registrado':'—');
      let content=key==='number'?esc(value):query.html(value);
      if(key==='owner'&&external)content='<span class="assetExternalMine">'+content+'</span>';
      if(key==='label'){
        const grinder=mode!=='picker'?window.SKAssetAccessories?.summary?.(asset):'';
        if(mode==='query')content='<button type="button" class="plazaAssetHighlight" aria-pressed="'+(highlightedQueryAsset===asset.id)+'">'+content+'</button>';
        if(values.size&&!grinder)content+='<small>'+query.html('Tamaño '+values.size)+'</small>';
        if(values.sizePending&&!grinder)content+=' <span class="skSizeReminder">Revisar tamaño</span>';
        if(asset.isTestAsset===true)content+=' <small>Prueba</small>';
        if(grinder)content+=grinder;
        if(extra)content+='<small>'+query.html(extra)+'</small>';
      }
      if(key==='state'){
        if(asset.repairStartedAt||norm(asset.estado)==='en reparacion'){
          const days=assetRepairDays(asset);
          content+='<small class="plazaAssetRepairDays">'+(days===''?'Sin fecha de reparación registrada':days+' '+(days===1?'día':'días')+' en reparación')+'</small>';
        }
        if(values.status)content+='<small class="plazaAssetStatus">'+esc(values.status)+'</small>';
      }
      return '<'+tag+(key==='observations'?' class="plazaAssetObservations"':'')+'>'+content+'</'+tag+'>';
    }).join('');
  }
  function assetDirectoryHeading(tag,order){
    return assetConsultationColumns.map(([key])=>'<'+tag+(tag==='th'?' scope="col"':'')+'>'+order.heading(key)+'</'+tag+'>').join('');
  }
  // Los selectores consultan la misma ficha. Los permisos y la selección se resuelven sobre el activo original.
  function assetPickerRows(assets,query){
    if(!assets.length)return [];
    return assetConsultationRows({...data,assets}).filter(row=>query.matchesIndex(row.searchIndex));
  }
  function assetPickerHTML(rows,query,describe,order,delivery){
    const body=orderedAssets(rows,order).map(row=>{
      const {attributes,message}=describe(row.original,row);
      const retired=isRetired(row.asset)?' retiredPreview':'';
      return '<button type="button" class="plazaAssetChoice'+retired+'" '+attributes+'>'+
        assetDirectoryCells(row,query,'picker')+(message?'<small class="plazaAssetNotice">'+esc(message)+'</small>':'')+'</button>';
    }).join('');
    const options=delivery?'<div id="deliveryAssetOptions" role="listbox" aria-label="Activos de la clase seleccionada">'+body+'</div>':body;
    return '<div class="plazaAssetChoices" style="--asset-columns:'+assetConsultationColumns.length+'">'+
      '<div class="plazaAssetLabels">'+assetDirectoryHeading('span',order)+'</div>'+options+'</div>';
  }
  function renderAssetPicker(host,rows,query,redraw,describe,empty='',available){
    const order=assetOrder(host),left=host.querySelector('.plazaAssetScroll')?.scrollLeft||0;
    const contents=rows.length?assetPickerHTML(rows,query,describe,order,host.id==='deliveryAssetSearchMenu'):
      empty?'<p role="status">'+esc(empty)+'</p>':'';
    const count=host.id==='incomeAssetResults'?'':assetCountMarkup(rows.length,available);
    host.innerHTML=count+order.bar()+'<div class="plazaAssetScroll">'+contents+'</div>';
    host.querySelector('.plazaAssetScroll').scrollLeft=left;
    order.bind(host,redraw);
  }
  function assetCountMarkup(n,available){
    return '<small class="plazaAssetCount" role="status">'+esc(available===undefined?window.SKAssetRules.assetCount(n):window.SKAssetRules.assetAvailabilityCount(n,available))+'</small>';
  }
  function renderAssetConsultation(refresh=false){
    const section=$('#assetQuery');if(!section)return;
    const {query,rows,total}=filteredAssetConsultation(refresh),order=assetOrder(section);
    section.querySelector('.assetSortBar').innerHTML=order.priorities();
    section.querySelector('thead tr').innerHTML=assetDirectoryHeading('th',order);
    order.bind(section,()=>renderAssetConsultation());
    section.querySelector('tbody').innerHTML=rows.map(row=>{
      const {asset}=row;
      return '<tr data-plaza-query-asset="'+esc(asset.id)+'" class="'+[isRetired(asset)?'retiredPreview':'',highlightedQueryAsset===asset.id?'isHighlighted':''].join(' ')+'">'+assetDirectoryCells(row,query,'query')+'</tr>';
    }).join('');
    $('#plazaAssetCount').textContent=window.SKAssetRules.assetCount(rows.length);
    $('#plazaAssetEmpty').hidden=rows.length>0;
    $('#plazaAssetEmpty').textContent=total?'No hay activos que coincidan con esta búsqueda.':'No hay activos registrados en la copia de este equipo.';
    $('#plazaAssetExcel').disabled=!rows.length;
  }
  function exportAssetConsultation(){
    const {rows}=filteredAssetConsultation(true);if(!rows.length)return;
    const columns=assetConsultationColumns.flatMap(([key,title])=>{
      if(key==='label')return [[key,title.toLocaleUpperCase('es')],['size','TAMAÑO']];
      if(key==='responsible')return [['responsibleName','RESPONSABLE REGISTRADO'],['responsibleDocument','DOCUMENTO'],
        ['repairStartedAt','INICIO DE REPARACIÓN'],['repairDays','DÍAS EN REPARACIÓN'],['status','SINCRONIZACIÓN']];
      return [[key,title.toLocaleUpperCase('es')]];
    });
    const cell=value=>'<Cell><Data ss:Type="String">'+xmlEsc(value)+'</Data></Cell>';
    const widths=columns.map(([key])=>'<Column ss:Width="'+(key==='number'?44:key==='observations'||key==='location'?250:145)+'"/>').join('');
    const table='<Row ss:StyleID="Header">'+columns.map(([,label])=>cell(label)).join('')+'</Row>'+
      rows.map(row=>{
        const values={...row.values,repairDays:assetRepairDays(row.asset)};
        if(values.sizePending)values.size=[values.size,'Revisar tamaño'].filter(Boolean).join(' · ');
        return '<Row>'+columns.map(([key])=>cell(values[key])).join('')+'</Row>';
      }).join('');
    const xml='<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>'+
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'+
      '<Styles><Style ss:ID="Default"><Alignment ss:Vertical="Top" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>'+
      '<Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#D9EAF7" ss:Pattern="Solid"/></Style></Styles>'+
      '<Worksheet ss:Name="ACTIVOS FIJOS"><Table>'+widths+table+'</Table>'+
      '<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/>'+
      '<SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet></Workbook>';
    downloadBlob(new Blob(['\ufeff',xml],{type:'application/vnd.ms-excel;charset=utf-8'}),'activos_fijos_plaza_'+localDateValue(new Date())+($('#plazaAssetState')?.value==='repair'?'_en_reparacion':'')+'.xls');
  }
  function setupAssetConsultation(){
    if($('#assetQuery'))return;
    const section=document.createElement('section');section.id='assetQuery';section.className='view plazaAssetQuery';
    section.setAttribute('aria-labelledby','plazaAssetQueryTitle');
    section.innerHTML='<div class="plazaAssetQueryHeading"><h2 id="plazaAssetQueryTitle">CONSULTAR ACTIVOS FIJOS</h2>'+
      '<button type="button" id="plazaAssetExcel" disabled>DESCARGAR EXCEL</button></div>'+
      '<div class="plazaAssetFilters"><label for="plazaAssetClass">CLASE<select id="plazaAssetClass"><option value="">Todas las clases</option></select></label>'+
      '<label for="plazaAssetSearch">BUSCAR ACTIVO<input id="plazaAssetSearch" type="search" autocomplete="off" '+
      'aria-describedby="plazaAssetCount" placeholder="Clase, marca, serial, mina, estado, ubicación, área, responsable u observaciones…"></label>'+
      '<label for="plazaAssetState">ESTADO<select id="plazaAssetState"><option value="">Todos los estados</option><option value="repair">En reparación</option></select></label></div>'+
      '<p id="plazaAssetCount" role="status" aria-live="polite"></p>'+assetOrder(section).bar()+
      '<div class="plazaAssetTableWrap" role="region" aria-label="Activos fijos" tabindex="0"><table><thead><tr></tr></thead>'+
      '<tbody></tbody></table></div><p id="plazaAssetEmpty" class="permission" hidden></p>';
    $('#stockQuery').after(section);
    const filter=()=>{section.querySelector('.plazaAssetTableWrap').scrollTop=0;renderAssetConsultation()};
    $('#plazaAssetClass').addEventListener('change',filter);
    $('#plazaAssetSearch').addEventListener('input',filter);
    $('#plazaAssetState').addEventListener('change',filter);
    section.querySelector('tbody').addEventListener('click',event=>{
      if(event.target.closest('details'))return;
      const row=event.target.closest('[data-plaza-query-asset]');
      if(!row)return;
      highlightedQueryAsset=highlightedQueryAsset===row.dataset.plazaQueryAsset?'':row.dataset.plazaQueryAsset;
      for(const record of section.querySelectorAll('[data-plaza-query-asset]')){
        const selected=record.dataset.plazaQueryAsset===highlightedQueryAsset;
        record.classList.toggle('isHighlighted',selected);
        record.querySelector('.plazaAssetHighlight').setAttribute('aria-pressed',String(selected));
      }
    });
    $('#plazaAssetExcel').addEventListener('click',exportAssetConsultation);
  }
  function queryAssignedAssets(itemId){
    if(!historyPersonId)return [];
    const person=(data.personal||[]).find(p=>p.id===historyPersonId);
    const label=itemId&&norm(itemName(findItem(itemId)));
    return assetConsultationRows().filter(({asset})=>validQueryRow(asset)&&!isRetired(asset)&&
      (!itemId||norm(asset.clase)===label)&&!window.SKAssetHistory.isPlazaLocation(asset.ubicacion)&&
      (String(asset.asignadaId||'')===historyPersonId||person?.documento&&String(asset.documentoAsignado||'')===String(person.documento)));
  }
  function renderInventoryQueries(){
    if(currentView==='stockQuery'){stockBalances.clear();renderStockList();return}
    if(currentView==='assetQuery'){renderAssetConsultation(true);return}
    if(currentView!=='personHistory')return;
    const historyFrom=$('#personFrom').value,historyTo=$('#personTo').value;
    if(historyPersonId&&(!historyFrom||!historyTo||historyFrom<=historyTo)&&!plazaHistoryData({series:['blendingDeliveries'],from:historyFrom,to:historyTo},$('#personQueryStatus'),renderInventoryQueries,'person-history')){
      $('#personMovements').replaceChildren();$('#personTotals').replaceChildren();return;
    }
    $('#personQueryStatus').hidden=false;
    const form=$('#personQueryForm'),select=form.elements.itemId,selected=select.value,items=deliveryItems();
    select.innerHTML=options(items,itemName);
    if(selected&&!items.some(item=>item.id===selected)){
      const item=findItem(selected);if(item)select.add(new Option(itemName(item),selected));
    }
    select.value=selected;
    const label=select.closest('label');if(!label.classList.contains('isOpen'))label._refreshItemSearch?.();
    const rows=personHistoryRows(),from=$('#personFrom').value,to=$('#personTo').value,invalid=from&&to&&from>to;
    $('#personQueryStatus').textContent=invalid?'La fecha inicial debe ser anterior o igual a la fecha final.':!historyPersonId?'Selecciona un funcionario.':
      rows.length+(rows.length===1?' movimiento':' movimientos');
    $('#personMovements').innerHTML=historyPersonId&&!invalid?(rows.map(queryMovementCard).join('')||'<p>No hay movimientos en este rango.</p>'):'';
    // El historial incluye movimientos de transporte. Los subtotales son solo para quien recibe.
    const recipient=(data.personal||[]).find(p=>p.id===historyPersonId);
    const delivered=new Map(),borrowed=new Map();
    const reversedIds=new Set(rows.filter(r=>r.reversalOf&&movementUsable(r)&&validQueryRow(r)).map(r=>r.reversalOf));
    function personalGroup(row){
      if(!movementUsable(row)||!validQueryRow(row)||row.reversalOf||row.reversalMovementId||
        row.reversedAt||reversedIds.has(row.id)||row.confirmed===false)return null;
      const id=String(row.recipientId??'').trim(),doc=String(row.recipientDocument??'').trim();
      if(id?id!==String(historyPersonId):!doc||doc!==String(recipient?.documento??'').trim())return null;
      if(row.sourceDeliveryId||row.destinationWarehouseId||row.sourceWarehouseId||row.sourceWarehouseMovementId||
        row.sourceLoanId||row.loanId||row.destinationMine)return null;
      const types=[row.exitKind,row.deliveryType,row.movementType,row.kind].map(norm).filter(Boolean);
      if(types.some(t=>!['delivery','entrega','loan','prestamo'].includes(t)))return null;
      if(types.some(t=>t==='prestamo'||t==='loan'))return borrowed;
      if(row.assetId||row.destinationArea)return null;
      const dest=norm(row.destination).replace(/\s+/g,' ');
      if(/^(?:produccion|inventario de produccion|bodega (?:de )?produccion(?:\s*[-–—]?\s*(?:n\.?|nivel)\s*4)?|bodega (?:de )?(?:desmin|sostenimiento|obras civiles|selectivos))$/.test(dest))return null;
      return delivered;
    }
    for(const row of rows){
      const group=personalGroup(row);
      if(!group)continue;
      const key=row.itemId||row.itemName,entry=group.get(key)||{name:movementItem(row),quantity:0,count:0};
      const quantity=Number(row.quantity??1);
      if(!Number.isFinite(quantity)||quantity<=0)continue;
      entry.quantity+=quantity;entry.count++;group.set(key,entry);
    }
    function personalSummary(group,title,unit){
      const cards=[...group.values()].sort((a,b)=>b.quantity-a.quantity).map(entry=>
        '<article><div><b>'+esc(entry.name)+'</b><span>Cantidad: '+esc(entry.quantity)+' · '+unit+': '+esc(entry.count)+'</span></div></article>').join('');
      return '<h3>'+title+'</h3>'+(cards||'<p>Sin registros en este período.</p>');
    }
    $('#personTotals').innerHTML=historyPersonId&&!invalid?
      personalSummary(delivered,'ENTREGAS EN EL PERÍODO','Entregas')+
      personalSummary(borrowed,'PRÉSTAMOS EN EL PERÍODO','Préstamos')+
      (borrowed.size?'<p>Incluye los préstamos ya devueltos. Consulta los pendientes en Retorno de elementos.</p>':''):'';
    const person=(data.personal||[]).find(p=>p.id===historyPersonId);$('#personHistoryTitle').textContent=person?`ENTREGAS Y ASIGNACIONES · ${person.nombre||person.documento}`:'ENTREGAS Y ASIGNACIONES';
    renderAssignedAssets(queryAssignedAssets(select.value));
  }
  function renderAssignedAssets(rows){
    const host=$('#personAssigned'),order=assetOrder(host),query=assetQueryMatcher('');
    const left=host.querySelector('.plazaAssetTableWrap')?.scrollLeft||0;
    host.innerHTML='<h3>ACTIVOS ASIGNADOS ACTUALMENTE</h3>'+assetCountMarkup(rows.length)+
      (rows.length?order.bar()+'<div class="plazaAssetTableWrap" tabindex="0"><table><thead><tr>'+assetDirectoryHeading('th',order)+'</tr></thead><tbody>'+
        orderedAssets(rows,order).map(row=>'<tr>'+assetDirectoryCells(row,query,'assigned')+'</tr>').join('')+'</tbody></table></div>':'<p>No tiene activos asignados que coincidan.</p>');
    if(rows.length){
      host.querySelector('.plazaAssetTableWrap').scrollLeft=left;
      order.bind(host,()=>renderAssignedAssets(rows));
    }
  }
  function openPersonHistory(id){historyPersonId=id;clearItemSearch($('#personQueryForm'));resetInventoryDates('person');showView('personHistory')}
  function resetInventoryDates(prefix){const today=new Date(),start=new Date(today);start.setDate(start.getDate()-29);$('#'+prefix+'From').value=localDateValue(start);$('#'+prefix+'To').value=localDateValue(today)}
  function setupInventoryQueries(){
    setupAssetConsultation();
    $('#stockReferenceHeader').append(window.SKInventoryReference.heading());
    $('#stockReferenceRight').append(window.SKInventoryReference.heading());
    $('#stockSearch').addEventListener('input',renderStockList);
    wideQueries?.addEventListener('change',()=>{if(currentView==='stockQuery')renderStockList()});
    $('#stockQuery').addEventListener('click',event=>{
      const button=event.target.closest('[data-stock-group]');if(button)changeStockGroup(button.dataset.stockGroup);
    });
    const form=$('#personQueryForm');setupItemSearch(form,'Buscar elemento para consultar');
    form.addEventListener('submit',event=>event.preventDefault());
    form.addEventListener('change',renderInventoryQueries);resetInventoryDates('person');
    $('#personResetFilters').addEventListener('click',()=>{
      resetInventoryDates('person');clearItemSearch(form);renderInventoryQueries();
    });
    $('#backHistoryPeople').addEventListener('click',()=>showView('contacts'));
    const style=document.createElement('style');style.textContent='.recipientCompany{display:flex;gap:12px;border:1px solid #b9c8d3;border-radius:10px;padding:12px;grid-column:1/-1}.recipientCompany legend{font-weight:800}.recipientCompany label{flex:1;display:flex;align-items:center;gap:8px;padding:12px;border:1px solid #c4cacf;border-radius:8px;cursor:pointer}.recipientCompany input{width:20px;height:20px;margin:0}.recipientCompany label:has(input:checked){background:#e1eff8;border-color:#173d59}.inventoryQuery form{display:block}.inventoryQuery .recentMovementList{margin:16px 0}.stockBalance{font-weight:800;padding:16px;background:#eaf1f6;border-radius:10px}.inventoryQuery h3{margin-top:20px}';document.head.append(style);renderInventoryQueries();
  }

  injectItemSearchStyle();setupDeliveryForm();setupDeliveryAssetSearch();setupIncomeForm();setupItemSearch($('#deliveryForm'),'Buscar elemento a entregar');setupItemSearch($('#incomeForm'),'Buscar elemento a ingresar');setupDeliveryDropdowns();setupDeliveryDropdowns($('#incomeForm'));renderDeliveryDraft();renderIncomeDraft();setupRegisterMenu();setupQueryMenu();setupInventoryQueries();setupSessionHeader();$('#sessionWelcomeStart').addEventListener('click',closeWelcomeMessage);$('#sessionWelcome').addEventListener('click',event=>{if(event.target.id==='sessionWelcome')closeWelcomeMessage()});
  window.SKPlaza={assetPickerRows,renderAssetPicker,assetQueryMatcher,assetProjection:plazaAssetProjection,incomeSupplier,clearIncomeAsset,getIncomeAssetItem:()=>findItem(incomeAssetItemId),incomeHasAsset:id=>incomeDraft.some(row=>row.assetId===id),openPersonHistory,recipientDestinationChanged,post,getData:()=>data,getHistoryData:plazaHistoryData,getView:()=>currentView,getUser:()=>user,movementShift,movementTimes,resetMovementTime,saveData:persistLocalChange,sync,renderRecentQueries,refreshDelivery:updateDeliveryFields,updatePendingBadge,renderRecipients:null,validateDeliveryRecipient,validateIncomeCollaborator,resumeDeliveryAfterCollaborator:async()=>{if(!pendingDeliveryAfterCollaborator)return false;pendingDeliveryAfterCollaborator=false;return saveDeliveryBatch($('#deliveryForm'))}};
  const mineExitForm=window.SKPlazaMineExits.mount({...window.SKPlaza,uuid,esc,isFixedItem,itemName,assetLabel,assetSelectionLabel,assetAvailableForDelivery,assetDeliveryBlockReason,recipientSnapshot});
  $('#app').addEventListener('click',event=>{
    const action=event.target.closest('[data-exit-view]'),info=event.target.closest('[data-exit-help]');
    const satelliteId=warehouseForRoute(action?.dataset.exitView);
    if(satelliteId&&data.capabilities?.[satelliteId+'WarehouseV1']!==true){
      alert('Sincroniza Plaza Blending para habilitar '+satellites[satelliteId].label+'. Si continúa este aviso, actualiza la implementación de Code.gs.');return;
    }
    if(action)showView(action.dataset.exitView);
    if(info){const panel=document.getElementById(info.dataset.exitHelp);panel.hidden=!panel.hidden;info.setAttribute('aria-expanded',String(!panel.hidden))}
  });
  $('#incomeForm').addEventListener('submit',event=>{event.preventDefault();saveIncomeBatch(event.currentTarget)});
  $('#deliveryForm').addEventListener('submit',event=>{event.preventDefault();saveDeliveryBatch(event.currentTarget)});$('nav').addEventListener('click',event=>{const button=event.target.closest('[data-view]');if(!button)return;if(button.dataset.view==='home'){event.preventDefault();event.stopPropagation();discardAndGoHome()}else if(button.dataset.view==='contacts')window.openPlazaQueryMenu();else showView(button.dataset.view)});$('#home').addEventListener('click',event=>{const button=event.target.closest('[data-home-view]');if(!button)return;if(button.dataset.homeView==='income')window.openPlazaRegisterMenu();else if(button.dataset.homeView==='contacts')window.openPlazaQueryMenu();else showView(button.dataset.homeView)});$('#syncBtn').addEventListener('click',syncDataAndApp);$('#logoutBtn').addEventListener('click',()=>{sessionPolicy.signedOut?.();logout()});window.addEventListener('online',()=>sync(true));document.addEventListener('visibilitychange',refreshSharedData);window.addEventListener('focus',refreshSharedData);window.addEventListener('pageshow',refreshSharedData);setInterval(periodicSync,300000);setInterval(()=>{if(currentView==='income'||currentView==='delivery')refreshSharedData()},30000);showView('home');if(token&&user&&sessionPolicy.check())void openApp().catch(error=>{$('#login').hidden=false;$('#app').hidden=true;$('#loginStatus').textContent=error.message});
})();




