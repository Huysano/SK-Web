// SK: permisos de criterios v1
// Sincronización automática local-first. Una falla de red nunca impide registrar.
(()=>{
  const config=()=>window.SK_SYNC_CONFIG||{};let running=false,timer=0,activePromise=null,queued=false,collaboratorRevisionApi='',retryAfter=0,discarding=false,changingRecord=false;
  let testAssetApi='';
  const testAssetLifecycleAvailable=()=>Boolean(testAssetApi&&testAssetApi===config().apiUrl);
  function setTestAssetCapability(result){
    const endpoint=result?.capabilities?.testAssetLifecycleV1===true?config().apiUrl:'';
    if(testAssetApi===endpoint)return;
    testAssetApi=endpoint;window.dispatchEvent(new Event('skweb-test-asset-capability'));
  }
  const configured=()=>/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec(?:\?.*)?$/.test(config().apiUrl||'');
  const ui=(state,message)=>window.SKAdminSyncUI?.setState?.(state,message);const buttonText=value=>{const button=document.querySelector('#updateAppBtn');if(button){button.setAttribute('aria-label',value);button.title=value}};
  function buttonStart(){const b=document.querySelector('#updateAppBtn');if(!b||b.dataset.busy==='true')return null;b.disabled=true;b.dataset.autoSync='true';b.classList.add('isSyncing');buttonText('Sincronizando datos');return b}
  function buttonStop(b){if(!b||b.dataset.busy==='true')return;delete b.dataset.autoSync;b.disabled=false;b.classList.remove('isSyncing');buttonText('Sincronizar datos')}
  const canProcess=(store,row)=>window.SKAdminAuth.canWriteInventory(store,row);
  async function pendingSnapshot(){if(typeof repairPersonalIds==='function')await repairPersonalIds();const snapshot={schema:6,updatedAt:new Date().toISOString()};const rows=await Promise.all(stores.map(typeof storedRows==='function'?storedRows:all));stores.forEach((store,index)=>{snapshot[store]=rows[index].filter(row=>row?.syncState==='pending')});return snapshot}
  const pendingStores=typeof localStores==='undefined'?stores:localStores;
  const readAdjustments=()=>typeof quantityAdjustments==='undefined'?Promise.resolve([]):all(quantityAdjustments);
  async function pendingRecords(){
    if(!window.SKAdminAuth?.ready?.())throw new Error('Ingresa a SK Web Admin para consultar los pendientes.');
    if(typeof db==='undefined'||!db)throw new Error('El almacenamiento local todavía está iniciando. Intenta nuevamente.');
    const rows=await Promise.all(pendingStores.map(typeof storedRows==='function'?storedRows:all));
    return pendingStores.flatMap((store,index)=>rows[index].filter(row=>row?.syncState==='pending'&&canProcess(store,row)).map(row=>({store,row})));
  }
  async function discardPending(store,row){
    if(!canProcess(store,row))throw new Error('Solo el administrador maestro puede descartar este cambio de inventario.');
    if(!window.SKAdminAuth?.ready?.())throw new Error('Ingresa a SK Web Admin para descartar un pendiente.');
    if(!pendingStores.includes(store)||!row||row.syncState!=='pending')throw new Error('Selecciona un registro pendiente válido.');
    if(discarding)throw new Error('Ya se está descartando un registro. Espera un momento.');
    discarding=true;clearTimeout(timer);queued=false;
    try{
      // Let the current response finish before removing anything it may confirm.
      // Block new sends until the local transaction has completed.
      if(activePromise)await activePromise;
      if(!window.SKAdminAuth?.ready?.())throw new Error('Tu sesión cambió. Vuelve a ingresar para revisar los pendientes.');
      await new Promise((resolve,reject)=>{
        const related=store==='assets'||assetEventStores.includes(store),tx=db.transaction(related?[store,assetProfileStore]:store,'readwrite'),table=tx.objectStore(store),read=table.get(row.id);let failure;
        read.onsuccess=()=>{
          const current=read.result;
          if(current?.syncState!=='pending'||!canProcess(store,current)||JSON.stringify(current)!==JSON.stringify(row)){
            failure=new Error('El registro cambió o ya se sincronizó. Revisa la lista actualizada antes de descartarlo.');tx.abort();return;
          }
          // Local discard only: never send a deletion to the central database.
          if(related)tx.objectStore(assetProfileStore).clear();
          table.delete(row.id);
        };
        tx.oncomplete=resolve;tx.onerror=()=>reject(failure||tx.error);tx.onabort=()=>reject(failure||tx.error||new Error('No se pudo descartar el registro.'));
      });
      // Fetch the central version again if this was an edit of an existing row.
      collaboratorRevisionApi='';localStorage.removeItem('skWebServerUpdatedAt');retryAfter=0;
      syncIncomplete('Registro pendiente descartado · falta comprobar la sincronización con la base central.');
      window.dispatchEvent(new Event('skweb-local-change'));
      return true;
    }finally{discarding=false;schedule(300)}
  }
  async function markSnapshotSynced(snapshot){await Promise.all(stores.map(store=>new Promise((resolve,reject)=>{const rows=snapshot[store]||[];if(!rows.length)return resolve();const tx=db.transaction(store,'readwrite'),table=tx.objectStore(store);for(const row of rows){const read=table.get(row.id);read.onsuccess=()=>{const current=read.result;if(current?.syncState==='pending'&&JSON.stringify(current)===JSON.stringify(row))table.put({...current,syncState:'synced'})}}tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('No se confirmó el registro local'))}))) }
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function isTransient(error){const msg=String(error?.message||error||'').toLowerCase();return error?.name==='AbortError'||msg.includes('load failed')||msg.includes('failed to fetch')||msg.includes('network')||msg.includes('respondió 429')||msg.includes('respondió 5')}
  function phase(message){const status=document.querySelector('#syncStatus');if(status)status.textContent=message;}
  function syncIncomplete(message,state='error'){
    phase(message);
    ui(state,message);
    return false;
  }
  // Las revisiones proceden de la misma IndexedDB que las cantidades. Un registro antiguo leído
  // individualmente también se concilia en la primera sincronización del conjunto.
  async function productionVersions(){
    if(!window.SKAdminAuth?.isAdmin?.()||typeof productionQuantityCache==='undefined')return undefined;
    return (await all(productionQuantityCache)).filter(row=>row.itemId).map(row=>[row.itemId,row.updatedAt]);
  }
  async function applyProductionBalances(versions,reply){
    if(!reply)throw new Error('Actualiza Code.gs y publica la nueva versión para sincronizar los saldos de Producción.');
    if(reply.error)throw new Error(reply.error);
    const {enabled,sampledAt,count,rows,removed}=reply;
    const ids=new Set(),expected=new Map(versions);
    if(reply.protocol!=='production-balances-v1'||typeof enabled!=='boolean'||!Number.isFinite(Date.parse(sampledAt))||
      !Number.isSafeInteger(count)||count<0||!Array.isArray(rows)||!Array.isArray(removed))throw new Error('Respuesta de saldos de Producción incompleta.');
    for(const row of rows){
      if(!row?.itemId||ids.has(row.itemId)||!Number.isFinite(row.quantity)||!row.updatedAt)throw new Error('Saldo de Producción sin confirmar.');
      ids.add(row.itemId);expected.set(row.itemId,row.updatedAt);
    }
    for(const id of removed){
      if(ids.has(id)||!expected.delete(id))throw new Error('Retiro de saldo sin confirmar.');
    }
    if(expected.size!==count||!enabled&&count)throw new Error('La lista de saldos de Producción está incompleta.');
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(productionQuantityCache,'readwrite'),table=tx.objectStore(productionQuantityCache),req=table.getAll();
      let failure;
      req.onsuccess=()=>{
        const previous=req.result.find(row=>!row.itemId);
        if(previous?.sampledAt>sampledAt)return;
        const current=new Map(req.result.filter(row=>row.itemId).map(row=>[row.itemId,row.updatedAt]));
        if(current.size!==versions.length||versions.some(([id,rev])=>current.get(id)!==rev)){
          failure=new Error('Otra pestaña actualizó los saldos de Producción. Se comprobarán en la próxima sincronización.');
          tx.abort();return;
        }
        for(const id of removed)table.delete(id);
        for(const row of rows)table.put({id:row.itemId,itemId:row.itemId,quantity:row.quantity,updatedAt:row.updatedAt,sampledAt});
        table.put({id:productionBalanceMetaKey,enabled,sampledAt});
      };
      tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||new Error('No se guardaron los saldos de Producción.'));
    });
    window.dispatchEvent(new Event('skweb-production-balances'));
  }
  async function sendOnce(snapshot,attempt,forceFull=false,versions){
    const c=config(),controller=new AbortController();let timeout;
    phase(attempt===1?'Enviando cambios y consultando la base central…':'Reintentando la conexión con la base central…');
    const expired=new Promise((_,reject)=>{timeout=setTimeout(()=>{
      const error=new Error('Google tardó más de 45 segundos en responder. Los pendientes se conservan; pulsa la nube para reintentar.');
      error.code='SK_SYNC_TIMEOUT';reject(error);controller.abort();
    },45000)});
    try{
      // Abort alone is insufficient if a browser/redirect/body reader never settles.
      // Racing the entire exchange also ignores late replies without confirming data.
      const exchange=(async()=>{
        // La ficha local puede incluir una novedad que otro equipo ya eliminó.
        // La central decide si la novedad recibida es la vigente al aplicarla.
        if(stores.some(store=>snapshot[store]?.some(row=>!canProcess(store,row))))
          throw new Error('La sesión cambió. Vuelve a sincronizar los cambios de inventario.');
        const data=snapshot.novelties?.length?{...snapshot,novelties:snapshot.novelties.map(row=>{
          if(!row.datedNovelty||row.noveltyAction)return row;
          const {historyOnly,assetBefore,assetAfter,...event}=row;
          return event;
        })}:snapshot;
        // Los servidores anteriores asignan siempre una marca a las altas del auxiliar.
        const outgoing=data.inventoryCriteria?.some(row=>row._skPendingUnits)?
          {...data,inventoryCriteria:data.inventoryCriteria.map(({_skPendingUnits,...row})=>row)}:data;
        const hasTestAsset=snapshot.assets?.some(row=>row.isTestAsset===true);
        const legacyAssistant=snapshot.assets?.some(row=>row.legacyUnmarked===true)&&!window.SKAdminAuth?.isAdmin?.();
        if(snapshot.novelties?.some(otherNoveltyAuthor))throw new Error('La sesión cambió. Vuelve a sincronizar las novedades.');
        const r=await fetch(c.apiUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({operationalHistoryV1:true,productionBalanceVersions:versions,action:hasTestAsset?'syncTestAssetsV1':legacyAssistant?'syncLegacyAssets':snapshot.personal?.some(row=>row.deleted)?'syncPersonDeletion':snapshot.novelties?.some(row=>row.noveltyAction?.status==='pending')?'syncNoveltyChanges':snapshot.novelties?.some(row=>row.datedNovelty)?'syncDatedNovelties':'sync',key:c.apiKey,token:window.SKAdminAuth?.token?.()||'',since:forceFull||collaboratorRevisionApi!==c.apiUrl?'':(localStorage.getItem('skWebServerUpdatedAt')||''),data:outgoing}),signal:controller.signal,redirect:'follow',cache:'no-store',credentials:'omit'});
        if(!r.ok)throw new Error(`El servicio respondió ${r.status}`);
        let result;try{result=await r.json()}catch(error){if(controller.signal.aborted||error?.name==='AbortError')throw error;throw new Error('El servicio devolvió una respuesta incompleta. Pulsa la nube para reintentar.');}
        if(hasTestAsset&&!result?.ok&&/solicitud no válida/i.test(result?.error)){
          setTestAssetCapability(null);
          throw new Error('La central aún no admite activos de prueba. El registro queda pendiente en este equipo.');
        }
        if(legacyAssistant&&!result?.ok&&/solicitud no válida/i.test(result?.error))throw new Error('El activo antiguo sigue pendiente. Actualiza la implementación de Apps Script para sincronizar altas de auxiliares sin marca nueva.');
        if(!result?.ok)throw new Error(result?.error||'El servicio rechazó la sincronización');return result;
      })();
      return await Promise.race([exchange,expired]);
    }finally{clearTimeout(timeout)}
  }
  function sessionRejected(error){return /sesi[oó]n.*(?:venci[oó]|no v[aá]lida|revocada)|inicia sesi[oó]n/i.test(String(error?.message||''))}
  async function send(snapshot,forceFull=false,versions){
    let lastError;
    for(let attempt=1;attempt<=2;attempt++){
      window.SKAdminAuth?.requireOnlineSession?.();
      const sentToken=window.SKAdminAuth?.token?.()||'';
      try{return await sendOnce(snapshot,attempt,forceFull,versions)}catch(error){
        lastError=error;
        if(/(?:cuenta|equipo).*no tiene acceso/i.test(error.message))window.SKAdminAuth?.sessionRejected?.(sentToken);
        if(sessionRejected(error)&&attempt===1){
          // Cached login renews its token in the background. Use that result first.
          phase('Comprobando la renovación del acceso…');
          await window.SKAdminAuth?.waitForLoginRenewal?.();
          const currentToken=window.SKAdminAuth?.token?.()||'';
          if(currentToken&&currentToken!==sentToken)continue;
          window.SKAdminAuth?.sessionRejected?.(sentToken);
          throw new Error('Inicia sesión con internet y tu contraseña. Tus pendientes siguen guardados.');
        }
        if(!isTransient(error)||attempt===2)break;
        await wait(1200);
      }
    }
    throw lastError;
  }
  let custodyApi='';
  async function requireCustodyServer(){
    if(custodyApi&&custodyApi===config().apiUrl)return;
    const probe=await send({schema:6});
    if(probe?.capabilities?.assetCustodyV1!==true)throw new Error('Actualiza Code.gs para sincronizar la asignación y ubicación del activo. Los registros pendientes se conservan en este equipo.');
    custodyApi=config().apiUrl;
  }
  async function readCentralActas({allowMissing=false}={}){
    if(!configured()||!navigator.onLine||!window.SKAdminAuth?.ready?.())
      throw new Error('Conéctate e inicia sesión para verificar el acta en la base central.');
    const result=await send({schema:6},true);
    const rows=result.data?.actas;
    if(!Array.isArray(rows)&&!allowMissing)throw new Error('La base central no devolvió la lista de actas.');
    return {rows,index:result.data?.historyDocumentIndex||[],capabilities:result.capabilities};
  }
  function sameActaRevision(a,b){
    return a.updatedAt===b.updatedAt&&a.fecha===b.fecha&&Number(a.consecutivo)===Number(b.consecutivo)&&
      a.motivo===b.motivo&&a.area===b.area;
  }
  async function deletionCandidate(id,reviewed){
    if(window.SKAdminAuth?.isAdmin?.()!==true)throw new Error('Solo el administrador puede eliminar actas.');
    const localRows=await all('actas'),local=localRows.find(row=>row.id===id&&!row.deleted)||reviewed;
    if(!local||local.syncState==='pending')throw new Error('Sincroniza los cambios de esta acta antes de eliminarla.');
    const {rows,index,capabilities}=await readCentralActas();
    const active=[...new Map([...index,...rows].map(row=>[row.id,row])).values()].filter(row=>!row.deleted&&row.tipo!=='OFICIO');
    let selected=active.find(row=>row.id===id);
    if(selected&&!rows.some(row=>row.id===id)&&window.SKHistoryClient)selected=await window.SKHistoryClient.record({warehouse:'plaza',series:['actas'],id});
    if(!selected)throw new Error('El acta ya no está disponible en la base central. Sincroniza para actualizar la lista.');
    const {yearOf,compareActas}=window.SKActasAdmin,year=yearOf(selected.fecha);
    if(!year)throw new Error('Corrige la fecha del acta antes de eliminarla.');
    const annual=active.filter(row=>yearOf(row.fecha)===year);
    const last=annual.slice().sort(compareActas)[0];
    if(last.id!==id){
      const date=String(last.fecha).split('T')[0].replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
      throw new Error(`Solo se puede eliminar la última acta de ${year} (${last.sinNumero===true?'Acta sin número':'N.º '+last.consecutivo} del ${date}).`);
    }
    if(localRows.some(row=>row.syncState==='pending'&&!row.deleted&&row.tipo!=='OFICIO'&&yearOf(row.fecha)===year&&compareActas(row,selected)<0))
      throw new Error('Sincroniza las actas pendientes de '+year+' antes de eliminar esta acta.');
    if(capabilities?.actaYearDateDeletionV2!==true){
      const byYear=capabilities?.actaYearDeletionV1===true;
      const legacyLast=(byYear?annual:active).slice().sort((a,b)=>Number(b.consecutivo)-Number(a.consecutivo))[0];
      if(legacyLast.id!==id)
        throw new Error('Actualiza la implementación de Apps Script para eliminar la última acta de cada año por número y fecha.');
    }
    if(!sameActaRevision(selected,local)||reviewed&&!sameActaRevision(selected,reviewed))
      throw new Error('El acta cambió en la base central. Sincroniza y vuelve a seleccionarla.');
    return selected;
  }
  async function actaDeletionBlock(id,reviewed){
    try{await deletionCandidate(id,reviewed);return ''}
    catch(error){return error.message}
  }
  async function applyConfirmedActaChange(prepare,confirmed){
    if(changingRecord||discarding)throw new Error('Hay otra operación en curso. Intenta nuevamente en un momento.');
    if(!window.writeSyncedSnapshot)throw new Error('Actualiza la app para aplicar la confirmación central.');
    changingRecord=true;
    try{
      if(activePromise)await activePromise;
      const row=await prepare();
      const result=await send({schema:6,actas:[row]},true);
      const rows=result.data?.actas;
      if(!Array.isArray(rows)||!rows.some(remote=>remote.id===row.id&&confirmed(remote,row)))
        throw new Error('La base central no confirmó el cambio. Sincroniza para comprobar el estado del acta.');
      await window.writeSyncedSnapshot({actas:rows,historyState:result.data?.historyState,historyDocumentIndex:result.data?.historyDocumentIndex,updatedAt:result.data?.updatedAt||result.updatedAt});
      window.dispatchEvent(new Event('skweb-documents-changed'));
    }finally{changingRecord=false;schedule(300)}
  }
  async function editNovelty(request){
    if(!window.SKAdminAuth?.isAdmin?.())throw new Error('Solo un administrador puede editar novedades.');
    window.SKAdminAuth.requireActive();
    if(!navigator.onLine)throw new Error('Conéctate para guardar la corrección.');
    if(changingRecord||discarding)throw new Error('Hay otra operación en curso. Intenta nuevamente en un momento.');
    changingRecord=true;
    try{
      if(activePromise)await activePromise;
      const local=await idbResult(db.transaction('novelties').objectStore('novelties').get(request.id));
      if(!local||local.deleted||local.reversed||local.syncState==='pending')
        throw new Error('Sincroniza la novedad antes de editarla.');
      let result;
      if(request.values?.minaActual||request.values?.areaActual||local.minaActual||local.areaActual)await requireCustodyServer();
      try{result=await window.SKAdminAuth.request('adminEditNovelty',request)}
      catch(error){
        if(error.message==='Solicitud no válida')throw new Error('Para editar, actualiza Code.gs y publica la nueva versión de Apps Script.');
        throw error;
      }
      if(result.novelty?.id!==request.id||result.novelty.lastEditId!==request.operationId||result.asset?.id!==request.assetId)
        throw new Error('Sincroniza el historial para comprobar si se guardó la corrección.');
      // Solo se escriben las dos filas confirmadas. Se respetan pendientes de otras pestañas.
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['assets','novelties',assetProfileStore],'readwrite');
        for(const [name,row] of [['assets',result.asset],['novelties',result.novelty]]){
          const table=tx.objectStore(name),get=table.get(row.id);
          get.onsuccess=()=>{
            const cached=get.result;
            if(cached?.syncState!=='pending'&&!(Date.parse(cached?.updatedAt)>Date.parse(row.updatedAt)))table.put(row);
          };
        }
        tx.objectStore(assetProfileStore).delete(request.assetId);
        tx.oncomplete=resolve;tx.onabort=()=>reject(new Error('La corrección se guardó en la base central. Sincroniza para verla aquí.'));
      });
      window.dispatchEvent(new Event('skweb-local-change'));
      return result.novelty;
    }finally{changingRecord=false;schedule(300)}
  }
  function deleteActa(id,reviewed){
    return applyConfirmedActaChange(async()=>{
      const row=await deletionCandidate(id,reviewed);
      const stamp=new Date(Math.max(Date.now(),(Date.parse(row.updatedAt||row.createdAt)||0)+1)).toISOString();
      return {...row,deletionBaseRevision:row.updatedAt||'',enlace:'',deleted:true,deletedAt:stamp,updatedAt:stamp,syncState:'pending'};
    },remote=>remote.deleted===true);
  }
  function saveArchiveDate(row,original){
    return applyConfirmedActaChange(async()=>{
      const {rows,capabilities}=await readCentralActas();
      const current=rows.find(remote=>remote.id===row.id&&!remote.deleted)||(window.SKHistoryClient?await window.SKHistoryClient.record({warehouse:'plaza',series:['actas'],id:row.id}):null);
      if(!current||current.updatedAt!==original.updatedAt||current.fecha!==original.fecha||Number(current.consecutivo)!==Number(original.consecutivo))
        throw new Error('El acta cambió en la base central. Sincroniza antes de corregir su fecha.');
      if(capabilities?.archiveDateCorrectionV1!==true)
        throw new Error('Para corregir la fecha de un acta con número repetido, primero se debe actualizar el servicio de sincronización de SK Web.');
      return row;
    },(remote,row)=>!remote.deleted&&remote.fecha===row.fecha&&remote.updatedAt===row.updatedAt);
  }
  function otherNoveltyAuthor(row){
    // El servidor atribuye al auxiliar de la sesión las novedades nuevas que recibe.
    return !row.noveltyAction&&row.registeredBy&&window.SKAdminAuth?.isAdmin?.()===false&&
      row.registeredBy!==window.SKAdminAuth.user?.()?.username;
  }
  async function finishSync(label,detail,versions,balances,sentToken){
    let balanceError;
    if(versions){
      try{await applyProductionBalances(versions,balances);}
      catch(error){balanceError=error.message;}
    }
    await window.SKInventoryAdmin?.syncQuantities?.();
    const pending=await pendingSnapshot(),adjustments=await readAdjustments(),status=document.querySelector('#syncStatus');
    const count=stores.reduce((total,store)=>total+pending[store].length,adjustments.length);
    const adjustmentError=adjustments.find(row=>row.syncError)?.syncError;
    if(detail.noveltyWait&&pending.novelties?.some(row=>row.noveltyAction?.status==='pending'))
      return syncIncomplete('Hay una reversión o eliminación pendiente. Sincroniza como administrador en este dispositivo para confirmar los cambios de ese activo.','idle');
    if(detail.unnumberedWait)
      return syncIncomplete('Actas sin número y sus novedades guardadas en este dispositivo. Actualiza Apps Script para sincronizarlas.','idle');
    if(detail.deletionWait&&pending.personal?.some(row=>row.deleted))
      return syncIncomplete(detail.deletionWait,'idle');
    if(detail.waitingForServer&&pending.novelties?.some(row=>row.datedNovelty||row.noveltyAction))
      return syncIncomplete('Novedades guardadas en este dispositivo. Falta actualizar Apps Script para sincronizarlas.','idle');
    if(stores.some(store=>pending[store].some(row=>!canProcess(store,row)))||(adjustments.length&&!window.SKAdminAuth?.canManageCriteria?.()))
      return syncIncomplete('Hay cambios de inventario reservados al administrador maestro. Siguen pendientes en este dispositivo.','idle');
    const otherAuthor=pending.novelties?.find(otherNoveltyAuthor);
    if(otherAuthor)
      return syncIncomplete(`Sincronización parcial · ${count} ${count===1?'registro pendiente':'registros pendientes'}. Para enviar las novedades de ${otherAuthor.registeredBy}, inicia sesión con esa cuenta o como administrador.`,'idle');
    if(count){
      if(pending.personal?.length||detail.noveltyWait&&pending.novelties?.length)schedule(300);
      return syncIncomplete(`Sincronización parcial · ${count} ${count===1?'registro pendiente':'registros pendientes'}; se conservan en este dispositivo.${adjustmentError?' · '+adjustmentError:''}${balanceError?' · Producción: '+balanceError:''}`,'idle');
    }
    if(balanceError)return syncIncomplete('Sincronización parcial · Saldos de Producción pendientes. '+balanceError);
    if(status)status.textContent=`${label} · ${new Date().toLocaleString('es-CO')}`;
    window.SKAdminAuth?.synced?.(sentToken);ui('synced');window.dispatchEvent(new CustomEvent('skweb-synced',{detail:{source:'api',...detail}}));return true;
  }
  function confirmPersonal(snapshot,result){
    if(!snapshot.personal?.length)return;
    const central=result.data?.personal;
    if(!Array.isArray(central))throw new Error('La base central no confirmó los colaboradores. Se conservan pendientes en este dispositivo.');
    const missing=snapshot.personal.find(row=>!central.some(remote=>{
      if(!remote?.id||remote.syncState==='pending')return false;
      if(row.deleted)return remote.id===row.id&&remote.deleted===true;
      return remote.id===row.id||(!remote.deleted&&String(row.documento||'').trim()&&String(remote.documento||'').trim()===String(row.documento).trim());
    }));
    if(missing)throw new Error('La base central no confirmó al colaborador '+(missing.nombre||missing.documento||'registrado')+'. Se conserva pendiente; pulsa la nube para reintentar.');
  }
  function confirmAssetMarkRequests(snapshot,result,closedIds){
    const requested=(snapshot.assets||[]).filter(row=>!closedIds.has(row.id)&&row.markRequest==='existing-v1'&&row.markStatus==='pending');
    if(!requested.length)return;
    const central=result.data?.assets||[];
    if(requested.some(row=>!central.some(remote=>remote?.id===row.id&&(remote.deleted||String(remote.nuevaMarca||'').trim()))))throw new Error('La base central aún no confirmó la marca solicitada. Actualiza Code.gs y su implementación, y vuelve a sincronizar. La solicitud se conserva pendiente.');
  }
  async function performSync({silent=false,forceFull=false}={}){
    const sentToken=window.SKAdminAuth?.token?.();
    const b=buttonStart();
    try{
      running=true;ui('syncing');phase('Revisando los cambios guardados en este dispositivo…');
      const snapshot=await pendingSnapshot(),versions=await productionVersions();
      // Los pendientes reservados no se envían ni se confirman bajo otra cuenta.
      for(const store of stores)snapshot[store]=snapshot[store].filter(row=>canProcess(store,row));
      if(snapshot.novelties?.some(otherNoveltyAuthor)){
        // Un evento posterior del mismo activo debe conservar su antecedente, incluso al cambiar de cuenta.
        const heldAssets=new Set();
        snapshot.novelties=snapshot.novelties.slice().sort(window.SKAssetHistory.comparePendingNovelties).filter(row=>{
          if(otherNoveltyAuthor(row))heldAssets.add(row.assetId);
          return !heldAssets.has(row.assetId);
        });
      }
      const needsUnnumberedActas=snapshot.actas?.some(row=>row.sinNumero===true)||snapshot.novelties?.some(row=>row.actaSinNumero===true);
      let unnumberedWait=false;
      if(needsUnnumberedActas){
        const {capabilities}=await readCentralActas({allowMissing:true});
        unnumberedWait=capabilities?.unnumberedActasV1!==true;
        if(unnumberedWait){
          snapshot.actas=snapshot.actas.filter(row=>row.sinNumero!==true);
          snapshot.novelties=snapshot.novelties.filter(row=>row.actaSinNumero!==true);
        }
      }
      let heldActions=[];
      if(window.SKAdminAuth?.isAdmin?.()===false&&snapshot.novelties?.some(row=>row.noveltyAction?.status==='pending')){
        // Una acción del administrador debe llegar antes que los eventos del mismo activo.
        heldActions=snapshot.novelties.filter(row=>row.noveltyAction?.status==='pending');
        const heldAssets=new Set(heldActions.map(row=>row.assetId));
        snapshot.novelties=snapshot.novelties.filter(row=>!heldAssets.has(row.assetId));
      }
      const noveltyWait=heldActions.length>0;
      const changed=snapshot.novelties?.filter(row=>row.noveltyAction?.status==='pending')||[];
      const dated=snapshot.novelties?.filter(row=>row.datedNovelty&&!row.noveltyAction)||[];
      let waitingForServer=false,deletionWait='';
      const holdDeletions=message=>{
        snapshot.personal=snapshot.personal.filter(row=>!row.deleted);
        deletionWait=message;
      };
      if(snapshot.personal?.some(row=>row.deleted)&&!window.SKAdminAuth?.isAdmin?.())
        holdDeletions('Eliminación de personal pendiente. Inicia sesión como administrador para sincronizarla.');
      // A full response confirms each person and returns the canonical ID if the
      // document already exists centrally. A generic ACK cannot prove that.
      // Older servers do not change their shared revision after a Plaza person edit.
      // Negotiate that guarantee before trusting an unchanged snapshot.
      forceFull=forceFull||noveltyWait||!silent||Boolean(snapshot.personal?.length)||(snapshot.assets||[]).some(row=>
        row.markRequest==='existing-v1'&&row.markStatus==='pending'||
        row.classNumberPolicy==='auto-v1'&&window.SKAssetRules?.isYtClass?.(row.clase));
      if((snapshot.assets||[]).some(row=>row.areaInicial||row.minaActual||row.areaActual)||
         (snapshot.novelties||[]).some(row=>row.minaActual||row.areaActual))await requireCustodyServer();
      let result,recoveredActas=[];
      try{
        try{result=await send(snapshot,forceFull||dated.length>0||changed.length>0,versions);}
        catch(error){
          const rejectedActas=(snapshot.actas||[]).filter(row=>row.deleted);
          if(rejectedActas.length&&/^Solo puedes eliminar la última acta\./i.test(error.message)){
            snapshot.actas=snapshot.actas.filter(row=>!row.deleted);
            result=await send(snapshot,true,versions);
            const remoteIds=new Set((result.data?.actas||[]).map(row=>row.id));
            recoveredActas=rejectedActas.filter(row=>remoteIds.has(row.id));
          }else{
            if(!snapshot.personal?.some(row=>row.deleted)||!/solicitud no v[aá]lida/i.test(error.message))throw error;
            holdDeletions('Eliminación de personal pendiente. Actualiza la implementación de Apps Script para confirmarla.');
            result=await send(snapshot,true,versions);
          }
        }
      }
      catch(error){
        if(!(dated.length||changed.length)||!/solicitud no v[aá]lida/i.test(error.message))throw error;
        // El servicio anterior rechaza la acción antes de escribir. El resto de la cola puede avanzar.
        snapshot.novelties=snapshot.novelties.filter(row=>!row.datedNovelty&&!row.noveltyAction);
        waitingForServer=true;result=await send(snapshot,true,versions);
      }
      const hasPending=stores.some(store=>snapshot[store]?.length);
      const valid=result=>result&&(result.notModified||result.acknowledged||(result.data&&typeof result.data==='object'&&!Array.isArray(result.data)));
      if(!valid(result)||(result.notModified&&hasPending)){localStorage.removeItem('skWebServerUpdatedAt');result=await send(snapshot,true,versions)}
      if(!valid(result))throw new Error('El servicio no devolvió la confirmación de sincronización');
      if(result.notModified&&hasPending)throw new Error('El servicio no confirmó los cambios pendientes');
      // Las listas antiguas pueden contener huecos serializados como null.
      // Solo una fila con datos puede participar en la confirmación del envío.
      if(result.data){
        for(const name of stores){
          const rows=result.data[name];
          if(Array.isArray(rows)&&rows.includes(null))result.data[name]=rows.filter(row=>row!=null);
        }
      }
      setTestAssetCapability(result);
      const closedIds=new Set(result.capabilities?.testAssetLifecycleV1===true&&Array.isArray(result.data?.closedTestAssetIds)?result.data.closedTestAssetIds:[]);
      if(dated.length&&!waitingForServer&&dated.some(row=>!closedIds.has(row.assetId)&&!result.data?.novelties?.some(remote=>remote.id===row.id&&remote.datedNovelty&&typeof remote.historyOnly==='boolean')))
        throw new Error('La base central aún no confirmó las novedades fechadas. Se conservan pendientes.');
      if(!waitingForServer&&changed.some(row=>!closedIds.has(row.assetId)&&!result.data?.novelties?.some(remote=>remote.id===row.id&&(
        remote.deleted||remote.noveltyAction?.id===row.noveltyAction.id&&remote.noveltyAction.status==='applied'&&
        (row.noveltyAction.kind==='delete'?remote.deleted:remote.reversed)))))
        throw new Error('La base central aún no confirmó la reversión o eliminación. Se conserva pendiente en este dispositivo.');
      confirmPersonal(snapshot,result);
      confirmAssetMarkRequests(snapshot,result,closedIds);
      custodyApi=result.capabilities?.assetCustodyV1===true?config().apiUrl:'';
      collaboratorRevisionApi=result.capabilities?.collaboratorRevisionsV1===true?config().apiUrl:'';
      const serverUpdatedAt=result.updatedAt||result.data?.updatedAt||'';
      if(result.notModified){
        if(serverUpdatedAt)localStorage.setItem('skWebServerUpdatedAt',serverUpdatedAt);
        return await finishSync('Sincronizado · sin cambios',{notModified:true,waitingForServer,deletionWait,noveltyWait,unnumberedWait},versions,result.productionBalances,sentToken);
      }
      if(result.acknowledged){
        phase('Confirmando los registros guardados…');await markSnapshotSynced(snapshot);phase('Actualizando las listas…');await refresh();window.SKInventoryAdmin?.render?.();
        if(serverUpdatedAt)localStorage.setItem('skWebServerUpdatedAt',serverUpdatedAt);
        window.dispatchEvent(new Event('skweb-inventory-refresh'));
        return await finishSync('Sincronizado rápidamente',{acknowledged:true,waitingForServer,deletionWait,noveltyWait,unnumberedWait},versions,result.productionBalances,sentToken);
      }
      const merged=result.data,localAssetIds=new Set((await all('assets')).map(x=>x.id).filter(Boolean)),mergedAssetIds=new Set((merged.assets||[]).map(x=>x.id));
      for(const [store,rows] of Object.entries(merged))if(Array.isArray(rows))merged[store]=rows.map(row=>row?.syncState==='pending'?{...row,syncState:'synced'}:row);
      for(const id of localAssetIds)if(!mergedAssetIds.has(id)&&!closedIds.has(id))throw new Error('Protección local: un activo iba a perderse.');
      if(typeof window.writeSyncedSnapshot!=='function')throw new Error('No se cargó el conciliador local');
      if(noveltyWait){
        const applied=new Map((merged.novelties||[]).filter(row=>row.noveltyAction?.status==='applied').map(row=>[row.id,row]));
        for(const local of heldActions){
          const remote=applied.get(local.id),action=local.noveltyAction;
          if(remote?.assetId===local.assetId&&remote.noveltyAction.id===action.id&&remote.noveltyAction.kind===action.kind&&
             (action.kind==='delete'?remote.deleted:remote.reversed)){
            snapshot.novelties.push(local);
          }
        }
      }
      // Replace only rejected deletions that have a central copy and still match the original pending write.
      if(recoveredActas.length)snapshot.actas.push(...recoveredActas);
      phase('Aplicando la respuesta en este dispositivo…');await window.writeSyncedSnapshot(merged,snapshot);
      if(recoveredActas.length)window.dispatchEvent(new Event('skweb-documents-changed'));await seedParts();phase('Actualizando las listas…');await refresh();window.SKInventoryAdmin?.render?.();
      if(serverUpdatedAt)localStorage.setItem('skWebServerUpdatedAt',serverUpdatedAt);
      window.dispatchEvent(new Event('skweb-inventory-refresh'));
      const restored=(merged.actas||[]).filter(row=>!row.deleted&&recoveredActas.some(old=>old.id===row.id)).length;
      const label=restored===1?'Acta recuperada de la base central':restored>1?'Actas recuperadas de la base central':'Sincronizado automáticamente';
      return await finishSync(label,{waitingForServer,deletionWait,noveltyWait,unnumberedWait},versions,result.productionBalances,sentToken);
    }catch(e){
      retryAfter=Date.now()+60000;console.error('SK Web automatic sync:',e);
      const message=navigator.onLine?'Sincronización pendiente · '+(e?.message||e):'Sin conexión · cambios seguros en este dispositivo';
      syncIncomplete(message);
      if((await readAdjustments().catch(()=>[])).some(row=>!row.syncError))schedule(60000);
      if(!silent&&!document.querySelector('#home.active'))alert(message);
      return false;
    }finally{running=false;buttonStop(b)}
  }
  function sync(options={}){
    let unavailable;
    if(discarding||changingRecord)unavailable='Hay un cambio de registro en curso. Espera a que termine antes de sincronizar.';
    else if(!configured())unavailable='El servicio central de sincronización no está configurado.';
    else if(!navigator.onLine)unavailable='Sin conexión · cambios seguros en este dispositivo';
    else if(!window.SKAdminAuth?.ready?.())unavailable='Inicia sesión con internet para sincronizar SK Admin.';
    if(unavailable){
      if(!options.silent)syncIncomplete(unavailable);
      return Promise.resolve(false);
    }
    try{window.SKAdminAuth.requireOnlineSession?.()}catch(error){
      syncIncomplete(error.message,'idle');
      return Promise.resolve(false);
    }
    if(activePromise){queued=true;return activePromise}
    clearTimeout(timer);if(!options.silent)retryAfter=0;
    activePromise=performSync(options).finally(()=>{activePromise=null;if(queued){queued=false;schedule(300)}});return activePromise;
  }
  function schedule(delay=1500){if(!configured()||!window.SKAdminAuth?.ready?.())return;clearTimeout(timer);timer=setTimeout(()=>sync({silent:true}),Math.max(delay,retryAfter-Date.now()))}
  function resumeSync(){if(!document.hidden&&!activePromise)schedule(300)}
  let readyToken='';
  function accessReady(){const next=window.SKAdminAuth?.ready?.()?window.SKAdminAuth.token():'';if(next!==readyToken){readyToken=next;if(next)resumeSync()}}
  window.SKPrepareUpdate=async()=>{
    const auth=window.SKAdminAuth;
    if(!auth?.ready?.()||!db)return false;
    const token=auth.token();
    const pending=async()=>{
      const rows=await Promise.all(pendingStores.map(typeof storedRows==='function'?storedRows:all));
      return rows.some(list=>list.some(row=>row?.syncState==='pending'))||(await readAdjustments()).length>0;
    };
    if(activePromise)await activePromise;
    if(changingRecord||discarding||auth.token()!==token)return false;
    if(await pending()){
      if(!await sync({silent:true})||await pending())return false;
    }
    return auth.ready()&&auth.token()===token&&!changingRecord&&!discarding;
  };
  window.skSyncApi={configured,testAssetLifecycleAvailable,sync,schedule,pendingRecords,discardPending,actaDeletionBlock,deleteActa,saveArchiveDate,editNovelty};
  document.addEventListener?.('visibilitychange',resumeSync);
  for(const event of ['pageshow','focus'])window.addEventListener(event,resumeSync);
  window.addEventListener('skadmin-permissions',accessReady);
  window.addEventListener('skweb-db-ready',resumeSync);
  window.addEventListener('skweb-local-change',()=>schedule());
  window.addEventListener('online',()=>schedule(300));
  window.addEventListener('offline',()=>syncIncomplete('Sin conexión · cambios seguros en este dispositivo'));
  window.addEventListener('load',()=>{
    if(!configured())return;accessReady();schedule(300);
    // Cinco minutos como máximo, incluso si quedó una configuración antigua mayor.
    setInterval(()=>{if(!activePromise)schedule(0)},Math.min(300000,Math.max(60000,Number(config().intervalMs)||300000)));
    document.addEventListener('submit',()=>schedule(3500),true);
  });
})();

