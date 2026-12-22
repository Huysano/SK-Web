(()=>{
 'use strict';
 const store=window.SKProductionWarehouseStore;
 const satellite={desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'}[window.SKWarehouseScope];
 const scope=satellite?window.SKWarehouseScope:'production',name=satellite||'Producción';
 const headingText=satellite?'BODEGA '+name.toUpperCase():'BODEGA DE PRODUCCIÓN';
 let account='',snapshot={},view='home',warehouseDirty=false,busy=false,savingMovement=false,module='',exportRows=[],timer,activeSync;
 let warehouseSyncFailed=false,updateRevision=0;
 const spareGroups=window.SKSpareGroups;
 const stockExpanded=new Map();
 let selectedReturnId='',openingHistoryFrom='home',selectedDirectoryId='',classSource;
 const openingHistoryLabel='CONSULTAR SALDOS DE APERTURA';
 const kinds={quantity_adjustment:'Ajuste de cantidad',income:'Ingreso externo',opening:'Saldo de apertura',delivery:'Entrega',loan:'Préstamo',return:'Reintegro',transfer_in:'Ingreso desde Plaza',transfer_out:'Traslado a Plaza'};
 const roles=user=>Array.isArray(user?.roles)?user.roles:[user?.role||'assistant'];
 function canEditMovementTime(){
  const user=session?.user;
  if(scope!=='obras'||!user)return false;
  const currentRoles=Array.isArray(user.roles)?user.roles:[user.role];
  return currentRoles.some(role=>role==='admin'||role==='assistant');
 }
 const permits=(user,scope)=>(!satellite||scope==='warehouse')&&roles(user).some(role=>role==='admin'||role==='assistant'||role===scope);
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
 const button=(text,action)=>{const node=el('button',text);node.type='button';node.onclick=action;return node};
 const host=byId('workspace'),toolbar=host.querySelector('.productionToolbar'),mechanics=el('div');mechanics.id='mechanicsWorkspace';
 let sibling=toolbar.nextElementSibling;while(sibling){const next=sibling.nextElementSibling;mechanics.append(sibling);sibling=next;}host.append(mechanics);
 const home=el('section');home.id='productionModuleHome';home.hidden=true;
 const title=el('h2','PRODUCCIÓN'),intro=el('p','Selecciona el módulo que vas a utilizar.'),modules=el('div');modules.className='productionModules';
 if(!satellite){
  modules.append(button('MECÁNICA',()=>choose('mechanic')),button('BODEGA',()=>choose('warehouse')));
  home.append(title,intro,modules);
 }
 const change=button('',goBack);change.id='changeProductionModule';change.hidden=true;change.setAttribute('aria-label','Volver a la pantalla anterior');change.title='Volver';change.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10 5 2 12l8 7v-5h3c4.2 0 7 1.8 9 5-.8-6.5-4-10-9-10h-3V5Z"/></svg>';
 const breadcrumb=byId('productionBreadcrumb');
 const navigation=el('nav');navigation.id='productionNavigation';navigation.setAttribute('aria-label','Navegación del módulo');navigation.append(change);
 const mechanicTitle=satellite?el('span'):byId('mechanicTitle');if(satellite)mechanicTitle.id='mechanicTitle';mechanicTitle.hidden=true;navigation.append(mechanicTitle);
 byId('productionHome').onclick=()=>choose('');
 const panel=el('section');panel.id='warehousePanel';panel.hidden=true;
 function personField(key,caption){
  const id=key==='keeper'?'warehouseKeeper':'warehousePerson';
  return `<div data-${key} class="productionField wide" ${key==='keeper'?'hidden':''}>
   <label for="${id}Search" data-${key}-label>${caption}</label>
   <div class="warehousePersonInput">
    <input id="${id}Search" name="${key}Search" type="text" placeholder="Buscar en Personal por nombre o documento…" autocomplete="off" aria-controls="${id}Results" aria-describedby="${id}Info">
    <button type="button" data-${key}-clear aria-label="Quitar ${caption.toLowerCase()}" hidden>×</button>
   </div>
   <input type="hidden" name="${key}Id">
   <div id="${id}Results" class="machineOptions" hidden></div>
   <small id="${id}Info" hidden></small>
  </div>`;
 }
 panel.innerHTML='<div class="warehouseHeading"><h2>BODEGA DE PRODUCCIÓN</h2><button type="button" id="warehouseInfoToggle" aria-label="Información de la bodega" aria-expanded="false" aria-controls="warehouseNote">i</button></div><p id="warehouseNote" class="warehouseHint" hidden></p><div class="warehouseActions" role="group" aria-label="Tareas de bodega"></div><p id="warehouseStatus" role="status" aria-live="polite"></p><div id="warehousePending"></div><div id="warehouseReturnPicker" hidden><label>BUSCAR PRÉSTAMO<input id="warehouseReturnSearch" type="search" placeholder="Elemento, marca, serial, nombre o documento" autocomplete="off"></label><div id="warehouseReturnList"></div></div><form id="warehouseForm" hidden>'+personField('keeper','BODEGUERO/A DE TURNO')+'<strong data-return-summary class="wide" hidden></strong><label class="wide" id="warehouseItemField"><span data-item-caption>SELECCIONE ELEMENTO A ENTREGAR</span><select name="itemId" required></select></label><label data-asset-mode class="wide" hidden>ACTIVO<select name="assetMode"><option value="registered">Registrado</option><option value="new">Registrar activo nuevo</option></select></label><div data-new-asset class="wide" hidden><label>SERIAL<input name="newSerial" maxlength="160"></label><label>MODELO<input name="newModel" maxlength="100"></label><label>MARCA COMERCIAL<input name="newBrand" maxlength="100"></label><label hidden>No. DE MARCA ACTUAL<input name="newMark" maxlength="100" disabled></label><label>NÚMERO DE CLASE (YT / COLUMNA)<input name="newNumber" maxlength="30"></label><label>MINA PROPIETARIA<input name="newMine" value="Sandra K" maxlength="100"></label><label>ASIGNADA A<select name="newInitialArea"></select></label><label>LONGITUD<input name="newLength" maxlength="40" placeholder="Cuando aplique"></label><label data-new-size hidden><span>TAMAÑO</span><input name="newSize" type="text" inputmode="decimal" maxlength="40" disabled></label></div><label data-asset class="wide" hidden>ACTIVO REGISTRADO<select name="assetId"></select></label><label data-chain-equipment class="wide" hidden>MOTOSIERRA QUE RECIBE LA CADENA<select name="equipmentAssetId" disabled></select></label><label data-source-loan class="wide" hidden>PRÉSTAMO DE PLAZA A DEVOLVER<select name="sourceLoanId"></select></label><label>FECHA<input name="fechaISO" type="text" placeholder="DD/MM/AAAA" inputmode="numeric" maxlength="10" required></label><label>CANTIDAD<input name="quantity" type="number" min="0.001" step="any" required></label>'+personField('person','QUIÉN RECIBE')+'<label data-destination class="wide">DÓNDE ESTARÁ EL ELEMENTO<input name="destination" maxlength="160" placeholder="Área, nivel o lugar"></label><label data-income class="wide" hidden>MOTIVO DEL INGRESO<select name="incomeType"><option value="ENTRADA">Entrada externa</option><option value="REPARACIÓN">Reparación</option></select></label><label class="wide">OBSERVACIONES<textarea name="notes" rows="2" maxlength="1000"></textarea></label><button class="wide" type="submit">GUARDAR</button><button type="button" class="wide" data-cancel-return hidden>CANCELAR</button></form><div id="warehouseFilters"><input type="search" id="warehouseSearch" placeholder="Buscar en la consulta"><select id="warehouseLoanFilter" aria-label="Estado de préstamos" hidden><option value="pending">PENDIENTES</option><option value="returned">DEVUELTOS</option><option value="all">TODOS</option></select></div><div id="warehouseExports"><button type="button" data-excel>EXPORTAR EXCEL</button><button type="button" data-pdf>EXPORTAR PDF</button></div><div class="tableWrap"><table id="warehouseTable"><thead></thead><tbody></tbody></table></div>';
 if(satellite){
  panel.querySelector('h2').textContent=headingText;
  panel.querySelector('[name=newNumber]').parentNode.firstChild.textContent='NÚMERO DE CLASE (SI APLICA)';
  toolbar.after(navigation,panel);
 }else toolbar.after(navigation,home,panel);
 const find=s=>panel.querySelector(s),form=find('form'),f=form.elements,feedback=find('#warehouseStatus');
 selectOptions(f.newInitialArea,window.SKAssetRules.custodyAreas().map(area=>[area,area]),'Sin área registrada');
 const receivedStateField=el('fieldset');receivedStateField.dataset.receivedState='';receivedStateField.className='wide';receivedStateField.hidden=true;receivedStateField.disabled=true;
 receivedStateField.innerHTML='<legend>ESTADO EN QUE LLEGA</legend><div class="warehouseReceivedStateOptions"><label><input type="radio" name="receivedState" value="Operativo/a"><span>Operativo</span></label><label><input type="radio" name="receivedState" value="Averiado/a"><span>Averiado</span></label></div><small>Solo el estado Operativo permite entregar o prestar el activo.</small>';
 const receivedStateInputs=Array.from(receivedStateField.querySelectorAll('input'));
 find('[data-income]').after(receivedStateField);
 const incomeRoute=el('p');incomeRoute.id='warehouseIncomeRoute';incomeRoute.className='wide warehouseHint';incomeRoute.hidden=true;
 receivedStateField.after(incomeRoute);
 f.incomeType.querySelector('[value="REPARACIÓN"]')?.remove();
 let historyService;
 const historyDates=el('div');historyDates.id='warehouseHistoryDates';
 historyDates.innerHTML='<label>Desde<input type="date" data-history-from></label><label>Hasta<input type="date" data-history-to></label>';
 const historyStatus=el('p');historyStatus.id='warehouseHistoryStatus';historyStatus.setAttribute('role','status');
 find('#warehouseFilters').append(historyDates,historyStatus);
 const assetDirectoryFilter=el('label');assetDirectoryFilter.id='warehouseAssetDirectoryFilter';assetDirectoryFilter.hidden=true;
 assetDirectoryFilter.innerHTML='ESTADO<select aria-label="Filtrar activos fijos por estado"><option value="">Todos los estados</option><option value="repair">En reparación</option></select>';
 const assetDirectoryState=assetDirectoryFilter.querySelector('select');
 const classFilter=el('label');classFilter.id='warehouseAssetClassFilter';classFilter.hidden=true;
 classFilter.innerHTML='CLASE<select aria-label="Filtrar activos fijos por clase"><option value="">Todas las clases</option></select>';
 const directoryClass=classFilter.querySelector('select');
 function filterDirectory(){find('#warehouseTable').parentElement.scrollTop=0;renderTable();}
 directoryClass.onchange=assetDirectoryState.onchange=filterDirectory;
 find('#warehouseFilters').append(classFilter,assetDirectoryFilter);
 const fromHistory=historyDates.querySelector('[data-history-from]'),toHistory=historyDates.querySelector('[data-history-to]');
 const firstHistory=new Date(today()+'T12:00:00Z');firstHistory.setUTCDate(firstHistory.getUTCDate()-29);
 fromHistory.value=firstHistory.toISOString().slice(0,10);toHistory.value=today();
 fromHistory.onchange=toHistory.onchange=()=>renderTable();
 function warehouseHistory(){
  if(!window.SKHistoryQuery)throw new Error('Actualiza la aplicación para consultar el historial.');
  return historyService||(historyService=window.SKHistoryQuery.create({request:({action,...payload})=>api(action,payload),session:()=>session,
   version:()=>[snapshot.historyState?.epoch||0,snapshot.warehouseCleanupRevision||0].join('|'),warehouse:scope==='production'?'produccion':scope,sessionScope:scope}));
 }
 function warehouseQuerySnapshot(){
  const historyQuery=historyQueries.get(view),loanFilter=historyQuery?.loanFilter||(view==='loans'?find('#warehouseLoanFilter').value:'');
  const historyView=Boolean(historyQuery&&!historyQuery.catalog)||view==='openingHistory'||view==='loans';
  historyDates.hidden=!historyView||Boolean(loanFilter);historyStatus.hidden=true;
  if(!historyView||loanFilter==='pending'||snapshot.historyState?.version!==1&&snapshot.capabilities?.operationalHistoryV1!==true)return snapshot;
  const query={series:['warehouseMovements'],...(loanFilter?{}:{from:fromHistory.value,to:toHistory.value})};
  if(query.from&&query.to&&query.from>query.to){historyStatus.hidden=false;historyStatus.textContent='Revisa el rango de fechas.';return null;}
  let result;try{result=warehouseHistory().view(query,renderTable)}catch(error){result={status:'error',error:error.message}}
  if(result.status!=='ready'){
   historyStatus.hidden=false;historyStatus.textContent=result.status==='error'?result.error:'Consultando historial…';
   if(result.status==='error')historyStatus.append(button('REINTENTAR',()=>{warehouseHistory().load(query,{force:true}).catch(()=>{});renderTable();}));
   return null;
  }
  const merged=window.SKHistoryQuery.merge({warehouseMovements:snapshot.records||[]},result.rows);
  return {...snapshot,records:merged.warehouseMovements};
 }
 const infoToggle=find('#warehouseInfoToggle'),warehouseNote=find('#warehouseNote');
 function showWarehouseInfo(expanded){
  warehouseNote.hidden=!expanded;
  infoToggle.setAttribute('aria-expanded',String(expanded));
 }
 infoToggle.onclick=()=>showWarehouseInfo(warehouseNote.hidden);
 const tell=(message,fromSync=false)=>{
  feedback.textContent=message;
  if(!satellite)feedback.toggleAttribute('data-sync-feedback',fromSync);
 };
 const openingHistoryButton=button(openingHistoryLabel,()=>setView('openingHistory'));
 openingHistoryButton.hidden=true;form.after(openingHistoryButton);
 form.addEventListener('input',()=>{warehouseDirty=true});form.addEventListener('change',()=>{warehouseDirty=true});
 const historySections=[
  ['INGRESOS',[
   {view:'ownIncomeHistory',label:'PROPIOS',kind:'income'},
   {view:'plazaIncomeHistory',label:'↓ DESDE PLAZA B.',kind:'transfer_in'}
  ]],
  ['ENTREGAS',[{view:'deliveryHistory',kind:'delivery'}]],
  ['PRÉSTAMOS',[
   {view:'pendingLoanHistory',label:'PENDIENTES',loanFilter:'pending'},
   {view:'completedLoanHistory',label:'COMPLETADOS',loanFilter:'returned'}
  ]]
 ];
 if(satellite)historySections.push(['A PLAZA',[{view:'plazaOutboundHistory',kind:'transfer_out'}]]);
 historySections.push(['ACTIVOS FIJOS',[{view:'assetDirectory',catalog:true}]]);
 const historyQueries=new Map();
 for(const [section,queries] of historySections){
  for(const query of queries)historyQueries.set(query.view,{...query,section});
 }
 const historyNav=el('nav'),historyTypes=el('div');
 historyNav.id='warehouseHistoryNav';
 historyNav.setAttribute('aria-label','Consultas de bodega');
 historyTypes.setAttribute('role','group');
 historyTypes.setAttribute('aria-label','Tipo de consulta');
 historyNav.append(historyTypes);
 find('#warehouseFilters').before(historyNav);
 const assetDirectoryIntro=el('section');assetDirectoryIntro.id='warehouseAssetDirectoryIntro';assetDirectoryIntro.hidden=true;
 const assetDirectoryCount=el('p');assetDirectoryCount.setAttribute('role','status');
 assetDirectoryIntro.append(el('h3','ACTIVOS FIJOS'),el('p','Ubicación y estado de todos los activos fijos, según la última sincronización.'),assetDirectoryCount);
 historyNav.after(assetDirectoryIntro);
 for(const [section,queries] of historySections){
  const category=button(section,()=>setView(queries[0].view));
  historyTypes.append(category);
  category.dataset.historySection=section;
  if(queries.length===1)continue;
  const options=el('div');
  options.dataset.historyOptions=section;
  options.setAttribute('role','group');
  options.setAttribute('aria-label',section==='INGRESOS'?'Origen del ingreso':'Estado del préstamo');
  historyNav.append(options);
  for(const query of queries){
   const choice=button(query.label,()=>setView(query.view));
   choice.dataset.historyView=query.view;
   options.append(choice);
  }
 }
 function paintHistoryNav(query){
  historyNav.hidden=view!=='history'&&!query;
  if(historyNav.hidden)return;
  for(const category of historyTypes.children)category.setAttribute('aria-pressed',String(category.dataset.historySection===query?.section));
  for(const options of historyNav.querySelectorAll('[data-history-options]')){
   options.hidden=options.dataset.historyOptions!==query?.section;
   for(const choice of options.children)choice.setAttribute('aria-pressed',String(choice.dataset.historyView===view));
  }
 }
 const flagged=value=>value===true||['true','si','sí','1','yes'].includes(String(value||'').trim().toLowerCase());
 const criteria=()=>(snapshot.catalog?.criteria||[]).filter(row=>!row.deleted&&row.active!==false&&!flagged(row.isEpp)&&(!satellite||!flagged(row.isYtSpare))),people=()=>snapshot.catalog?.personal||[];
 const pending=()=>snapshot.pending||[],records=()=>[...(snapshot.records||[])].sort((a,b)=>a.revision-b.revision);
 const item=id=>criteria().find(row=>row.id===id),assetLabel=row=>{
  const number=warehouseClassNumber(row);
  return [row.clase,row.marcaActual||row.marcaInterna||row.marcaAnterior,window.SKAssetRules.searchSerial(row.serial),number&&'# '+number].filter(Boolean).join(' · ');
 };
 const itemLabel=row=>row.isYtSpare?[row.spareEquipment,String(row.spareItemNumber??'').trim()?'Ítem '+row.spareItemNumber:'',row.spareItemName||row.name,row.spareApplication||row.application||row.ubicacionAplicacion].filter(Boolean).join(' · '):[row.name,row.application||row.ubicacionAplicacion].filter(Boolean).join(' · ');
 // Los préstamos y sus reintegros locales participan antes de que llegue la confirmación.
 function warehouseLoans(snapshot){
  const movements=new Map(),returned=new Map();
  const confirmed=[...(snapshot.records||[])].sort((a,b)=>a.revision-b.revision);
  for(const row of [...confirmed,...(snapshot.pending||[])]){
   if(!movements.has(row.id)&&!row.syncRejected&&!row.syncError&&!row.bridgePending&&row.status!=='rejected'&&row._historyConfirmed!==false)movements.set(row.id,row);
  }
  for(const row of movements.values()){
   if(row.kind==='return'||row.kind==='income'&&row.loanId)returned.set(row.loanId,(returned.get(row.loanId)||0)+Number(row.quantity));
  }
  const catalog=snapshot.catalog||{};
  const persons=new Map((catalog.personal||[]).map(row=>[row.id,row]));
  const items=new Map((catalog.criteria||[]).map(row=>[row.id,row]));
  const assets=new Map([...(catalog.assetDirectory||[]),...(catalog.assets||[])].map(row=>[row.id,row]));
  const loans=[];
  for(const loan of movements.values()){
   if(loan.kind!=='loan')continue;
   const person=persons.get(loan.personId),criterion=items.get(loan.itemId),asset=assets.get(loan.assetId);
   const name=loan.itemName||criterion?.name||'Elemento';
   const mark=loan.assetLabel||(asset&&assetLabel({...asset,clase:''}));
   const quantity=Number(loan.quantity),remaining=quantity-(returned.get(loan.id)||0);
   // Una diferencia de redondeo al sumar fracciones no abre otro reintegro.
   const left=remaining>2*Number.EPSILON*quantity?remaining:0;
   loans.push({...loan,asset,label:mark?name+' · '+mark:name,
    borrower:loan.personName||person?.nombre||'Sin nombre registrado',document:person?.documento||'',
    unit:loan.unit||criterion?.unit||'Unidad',left});
  }
  return loans.reverse();
 }
 let loanSnapshot,loanRows;
 function loans(){
  if(loanSnapshot!==snapshot){loanRows=warehouseLoans(snapshot);loanSnapshot=snapshot;}
  return loanRows;
 }
 function returnLoan(){return loans().find(row=>row.id===selectedReturnId&&row.left>0&&!inOtherWarehouse(row.asset)&&(!warehouseAssetRetired(row.asset)||session?.user?.principal===true));}
 const assetClass=value=>norm(value).trim().replace(/\s+/g,' ');
 // Usar el depósito físico, nunca el área de alta, la mina propietaria o el área del responsable.
 function physicalWarehouse(asset){
  const key=assetClass(asset?.ubicacion);
  if(['plaza blending','bodega de superficie'].includes(key))return 'plaza';
  if(['produccion','inventario de produccion','bodega de produccion'].includes(key)||
    /^bodega de produccion\s*[-–—]?\s*(?:n\.?|nivel)\s*4$/.test(key))return 'production';
  if(/^bodega (?:de )?(?:sostenimiento|obras civiles)$/.test(key))return 'obras';
  return /^bodega (?:de )?(desmin|selectivos)$/.exec(key)?.[1]||'';
 }
 function inOtherWarehouse(asset){
  const owner=physicalWarehouse(asset);
  return Boolean(owner&&owner!==scope);
 }
 function warehouseClassNumber(asset){
  const rules=window.SKAssetRules;
  if(rules.classNumberValue)return rules.classNumberValue(asset);
  if(rules.isYtClass(asset.clase))return rules.ytClassNumber(asset);
  return String(asset.numeroClase||asset.numeroYT||asset.orden||'').trim();
 }
 function warehouseAssetRetired(asset){
  return [asset?.estado,asset?.ubicacion].some(value=>/dad[oa](?:\/[oa])? de baja|retirad[oa]|desechad[oa]/.test(assetClass(value)));
 }
 const directoryColumns=Object.entries({number:'#',clase:'Clase',model:'Modelo',manufacturer:'Fabricante',mark:'Marca',
  serial:'Serial',mine:'Mina propietaria',initial:'Asignada a',location:'Ubicación',state:'Estado',responsible:'Responsable',observations:'Observaciones'});
 const directoryHeaders=directoryColumns.map(([,title])=>title.toLocaleUpperCase('es'));
 const assetOrder=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
 function compareWarehouseAssets(a,b){
  const rules=window.SKAssetRules;
  const group=Number(rules.isExternalAsset(a))-Number(rules.isExternalAsset(b));
  if(group)return group;
  const aNumber=warehouseClassNumber(a),bNumber=warehouseClassNumber(b);
  return assetOrder.compare(a.clase||'',b.clase||'')||Number(!aNumber)-Number(!bNumber)||
   assetOrder.compare(aNumber,bNumber)||assetOrder.compare(a.serial||'',b.serial||'')||
   assetOrder.compare(a.marcaActual||'',b.marcaActual||'');
 }
 function eligibleAssetDetails(assets,catalog){
  if(!assets.length)return [];
  // El directorio completa solo la etiqueta. Los permisos y la disponibilidad salen de fixedAssets.
  const directory=new Map((catalog?.assetDirectory||[]).filter(row=>row&&!row.deleted).map(row=>[row.id,row]));
  return assets.map(row=>({...directory.get(row.id),...row}));
 }
 function warehousePickerRows(criterion,catalog,eligible,query,stateFilter){
  // El directorio puede contener activos que no están en el catálogo operativo.
  const key=assetClass(criterion?.name),byId=new Map();
  for(const source of [catalog?.assetDirectory,catalog?.assets,eligible]){
   for(const row of source||[]){
    if(!row?.id||row.deleted||assetClass(row.clase)!==key)continue;
    byId.set(row.id,{...byId.get(row.id),...row});
   }
  }
  const allowed=new Set(eligible.map(asset=>asset.id));
  const directory=assetDirectoryRows({assetDirectory:[...byId.values()]},query,stateFilter);
  const available=directory.rows.filter(entry=>allowed.has(directory.assetsByRow.get(entry).id)).length;
  return {directory,allowed,available};
 }
 function warehouseAssetOptions(assets,catalog){
  return eligibleAssetDetails(assets,catalog).sort(compareWarehouseAssets).map(row=>{
   const number=warehouseClassNumber(row),custody=window.SKAssetRules.custody(row);
   const label=[number&&'# '+number,row.clase,row.modelo,row.fabricante||row.marcaComercial,
    row.marcaActual||row.marcaInterna||row.marcaAnterior,window.SKAssetRules.searchSerial(row.serial),
    custody.owner,custody.initial&&'Asignada a '+custody.initial,custody.location,
    warehouseAssetRetired(row)?'Dado de baja':row.estado,row.nombreResponsable,window.SKAssetRules.observations(row)];
   if(row.isTestAsset===true)label.push('Prueba');
   return [row.id,label.filter(Boolean).join(' · ')];
  });
 }
 const outgoing=kind=>['delivery','loan','transfer_out'].includes(kind);
 function assetIncomeReason(asset){
  if(!asset)return '';
  if(['loss','repair','external'].includes(asset.warehouseIncomeReason))return asset.warehouseIncomeReason;
  if(/^extraviad[oa](?:\/[oa])?$/.test(assetClass(asset.estado)))return 'loss';
  if(assetClass(asset.estado)==='en reparacion')return 'repair';
  return '';
 }
 function incomeAfterIncident(asset,row){
  const incident=Date.parse(asset.warehouseIncomeRequiredAt||'');
  return !Number.isFinite(incident)||Date.parse(row.createdAt||'')>incident;
 }
 function damagedAsset(asset){return /^(?:en reparacion|averiad[oa](?:\/[oa])?)$/.test(assetClass(asset?.estado));}
 function canReturnDamagedAsset(asset){
  return damagedAsset(asset)&&asset.warehouseRequiresPlazaReturn!==true&&assetIncomeReason(asset)!=='loss';
 }
 function groupWarehouseAssets(snapshot,allowRetired){
  const catalog=snapshot.catalog||{},latest=new Map(),states=new Map(),groups=new Map();
  const legacy=catalog.assets?.some(asset=>asset.inWarehouse===undefined);
  if(legacy)for(const row of snapshot.records||[]){
   if(row.assetId&&row.status!=='rejected'&&row.revision>(latest.get(row.assetId)?.revision||0))latest.set(row.assetId,row);
  }
  for(const asset of catalog.assets||[]){
   if(asset.deleted||!allowRetired&&warehouseAssetRetired(asset))continue;
   const last=latest.get(asset.id);
   if(inOtherWarehouse(asset))continue;
   const stored=asset.inWarehouse??((!last||last.delta>0)&&physicalWarehouse(asset)===scope);
   states.set(asset.id,{asset,stored,canIssue:asset.requiresWarehouseIncome!==true&&(asset.canIssue??(!assetIncomeReason(asset)&&!damagedAsset(asset)))});
  }
  for(const row of snapshot.pending||[]){
   if(row.syncRejected||row.syncError||row.status==='rejected'||row._historyConfirmed===false)continue;
   if(row.newAsset&&row.kind==='income'){
    const criterion=catalog.criteria?.find(item=>item.id===row.itemId);
    if(criterion)states.set(row.newAsset.id,{asset:{...row.newAsset,clase:criterion.name,estado:row.incomeType==='REPARACIÓN'?'En reparación':'Operativo/a'},stored:true,canIssue:row.incomeType!=='REPARACIÓN'});
    continue;
   }
   const state=states.get(row.assetId);
   if(!state||state.sentToPlaza)continue;
   if(row.kind==='transfer_out')state.sentToPlaza=true;
   if(row.kind==='income'&&['repair','external'].includes(assetIncomeReason(state.asset)))continue;
   if(row.kind==='return'&&state.asset.warehouseRequiresPlazaReturn===true)continue;
   if(state.asset.requiresWarehouseIncome===true){
    if(row.kind==='return'&&(!canReturnDamagedAsset(state.asset)||![...(snapshot.records||[]),...(snapshot.pending||[])].some(loan=>loan.kind==='loan'&&loan.id===row.loanId&&loan.assetId===row.assetId&&!loan.syncRejected&&!loan.syncError&&loan.status!=='rejected'&&loan._historyConfirmed!==false)))continue;
    if(row.kind==='income'&&(!incomeAfterIncident(state.asset,row)||row.incomeType!=='REPARACIÓN'&&!['Operativo/a','Averiado/a','En reparación'].includes(row.receivedState)))continue;
   }
   state.stored=!outgoing(row.kind);
   if(row.kind==='return'&&damagedAsset(state.asset))state.canIssue=false;
   if(row.kind==='income'){
    const receivedState=row.incomeType==='REPARACIÓN'?'En reparación':row.receivedState;
    if(['Operativo/a','Averiado/a','En reparación'].includes(receivedState)&&incomeAfterIncident(state.asset,row)){
     state.asset={...state.asset,estado:receivedState,requiresWarehouseIncome:false,warehouseIncomeReason:''};
     state.canIssue=receivedState==='Operativo/a';
    }
   }
  }
  for(const state of states.values()){
   if(state.sentToPlaza)continue;
   const key=assetClass(state.asset.clase);
   if(!groups.has(key))groups.set(key,{registered:[],stored:[],available:[]});
   const group=groups.get(key);group.registered.push(state.asset);
   if(state.stored){
    if(state.asset.requiresWarehouseIncome!==true||damagedAsset(state.asset))group.stored.push(state.asset);
    if(state.canIssue)group.available.push(state.asset);
   }
  }
  return groups;
 }
 let indexedSnapshot,indexedRetiredAccess,assetGroups;
 function fixedAssets(criterion,kind,allowRetired=false){
  if(!criterion?.isFixedAsset)return [];
  if(indexedSnapshot!==snapshot||indexedRetiredAccess!==allowRetired){
   assetGroups=groupWarehouseAssets(snapshot,allowRetired);indexedSnapshot=snapshot;indexedRetiredAccess=allowRetired;
  }
  const group=assetGroups.get(assetClass(criterion.name));
  if(kind==='transfer_out')return group?.stored||[];
  if(['stock','delivery','loan'].includes(kind))return group?.available||[];
  return group?.registered||[];
 }
 function eligibleChainsaws(catalog){
  return (catalog?.assetDirectory||[]).filter(asset=>asset?.id&&!asset.deleted&&asset.isTestAsset!==true&&
   /^moto\s*sierras?$/.test(assetClass(asset.clase))&&!warehouseAssetRetired(asset)&&
   ![asset.estado,asset.ubicacion].some(value=>/extraviad[oa]|no apareci[oó]/.test(assetClass(value))));
 }
 function chainEquipment(selected){
  const required=view==='delivery'&&spareGroups.isChainsawChain(selected);
  const field=find('[data-chain-equipment]'),select=f.equipmentAssetId;
  field.hidden=select.disabled=!required;select.required=required;
  if(!required){select.value='';return;}
  const machines=eligibleChainsaws(snapshot.catalog);
  selectOptions(select,warehouseAssetOptions(machines,snapshot.catalog),machines.length?'Seleccionar motosierra':'Sin motosierras disponibles. Sincroniza la bodega.');
 }
 function balance(criterion){
  if(criterion.isFixedAsset){
   const available=fixedAssets(criterion,view==='transfer_out'?view:'stock');
   return view==='stock'?available.filter(asset=>asset.isTestAsset!==true).length:available.length;
  }
  const id=criterion.id;
  let value=Number((snapshot.balances||[]).find(row=>row.itemId===id)?.quantity)||0;
  for(const row of pending())if(row.itemId===id&&!row.syncRejected)value+=Number(row.quantity)*(outgoing(row.kind)?-1:1);
  return value;
 }
 function selectOptions(select,options,placeholder){const before=select.value;select.replaceChildren(new Option(placeholder,''),...options.map(([value,label])=>new Option(label,value)));if(options.some(([value])=>String(value)===before))select.value=before;}
 let sourceLoanSnapshot,sourceLoansByItem;
 function openSourceLoans(itemId){
  if(sourceLoanSnapshot!==snapshot){
   const saved=records(),sent=new Set([...saved,...pending().filter(row=>!row.syncRejected)].map(row=>row.sourceLoanId).filter(Boolean));
   sourceLoansByItem=new Map();
   for(const row of saved){
    if(row.kind!=='transfer_in'||!row.sourceLoan||sent.has(row.sourceDeliveryId))continue;
    if(!sourceLoansByItem.has(row.itemId))sourceLoansByItem.set(row.itemId,[]);
    sourceLoansByItem.get(row.itemId).push(row);
   }
   sourceLoanSnapshot=snapshot;
  }
  return sourceLoansByItem.get(itemId)||[];
 }
 function warehouseTransferRestriction(row){
  if(view==='transfer_out'){
   const reason=spareGroups.transferRestriction(row,{satellite:Boolean(satellite),sparesDisabled:!snapshot.settings?.allowSpareDelivery,source:scope,destination:'plaza'});
   return reason&&(!satellite&&openSourceLoans(row.id).length)?'':reason;
  }
  if(!['income','loan','delivery'].includes(view))return '';
  const reason=spareGroups.warehouseRestriction(row,scope);
  if(reason&&view==='income'&&row.isFixedAsset&&loans().some(loan=>loan.itemId===row.id&&loan.left>0))return '';
  return reason;
 }
 function selectableCriteria(){
  const rows=['transfer_out','income','loan','delivery'].includes(view)?[...(snapshot.catalog?.criteria||[]),...(snapshot.catalog?.transferRestricted||[])]:criteria();
  const active=rows.filter(row=>!row.deleted&&row.active!==false&&row.id&&row.id!=='SYSTEM-FORM-OPTIONS-V1'&&row.recordType!=='formOptions');
  const sparesBlocked=['delivery','loan'].includes(view)&&!snapshot.settings?.allowSpareDelivery;
  return active.filter(row=>view==='transfer_out'||warehouseTransferRestriction(row)||(!sparesBlocked||!row.isYtSpare)&&(view!=='loan'||row.allowLoan&&!spareGroups.isChainsawChain(row))).sort((a,b)=>itemLabel(a).localeCompare(itemLabel(b),'es',{numeric:true,sensitivity:'base'}));
 }
 function choices(){
  const rows=selectableCriteria(),before=f.itemId.value;
  selectOptions(f.itemId,rows.filter(row=>!warehouseTransferRestriction(row)).map(row=>[row.id,spareGroups.itemBadgeText(row)+itemLabel(row)]),'Seleccionar elemento');
  if(before&&!rows.some(row=>row.id===before))itemPicker.clear();
  itemPicker.refresh();fieldsForItem();
 }
 function updateSaveButton(){
  const hasItem=view==='return'?Boolean(returnLoan()):Boolean(f.itemId.value);
  find('[type=submit]').disabled=savingMovement||!snapshot.settings?.enabled||!snapshot.catalog||!hasItem;
 }
 const directoryOrder=mountDirectoryOrder(find('#warehouseTable'));
 const assetPicker=mountWarehouseAssetPicker();
 function eligibleAssets(){
  return fixedAssets(item(f.itemId.value),view,session?.user?.principal===true);
 }
 function fieldsForItem(){
  updateSaveButton();
  const selected=item(f.itemId.value),fixed=selected?.isFixedAsset;
  chainEquipment(selected);
  const creating=fixed&&view==='income'&&f.assetMode.value==='new';
  find('[data-asset-mode]').hidden=!fixed||view!=='income';find('[data-new-asset]').hidden=!creating;
  find('[data-asset]').hidden=!fixed||creating;
  const showMarkNumber=creating&&(window.SKAssetRules.isYtClass(selected.name)||window.SKAssetRules.isColumn(selected.name));
  f.newMark.closest('label').hidden=!showMarkNumber;
  f.newMark.disabled=!showMarkNumber;
  const markItemId=showMarkNumber?f.itemId.value:'';
  if(!showMarkNumber||f.newMark.dataset.itemId!==markItemId)f.newMark.value='';
  f.newMark.dataset.itemId=markItemId;
  updateNewSizeField(creating ? selected : null);
  const wholeUnits=fixed||selected?.isYtSpare||selected&&!selected.fractionable;
  f.assetId.required=Boolean(fixed&&!creating);f.quantity.min=wholeUnits?'1':'0.000001';f.quantity.step=wholeUnits?'1':'any';f.quantity.readOnly=Boolean(fixed);if(fixed)f.quantity.value='1';
  const selectedAssets=eligibleAssets();
  selectOptions(f.assetId,warehouseAssetOptions(selectedAssets,snapshot.catalog),fixed&&outgoing(view)&&!selectedAssets.length?'Sin activos disponibles en '+name:'Seleccionar activo');
  if(creating)f.assetId.value='';
  find('[data-source-loan]').hidden=satellite||view!=='transfer_out';
  const sourceLoans=openSourceLoans(selected?.id);
  selectOptions(f.sourceLoanId,sourceLoans.map(row=>[row.sourceDeliveryId,`${displayDate(row.fechaISO)} · ${row.assetLabel||row.itemName} · ${row.quantity}`]),'Traslado normal / no corresponde a un préstamo');
  fieldsForAssetReceipt();
 }
 function updateNewSizeField(criterion){
  const field=find('[data-new-size]'),input=f.newSize,itemId=criterion?.id||'';
  const policy=warehouseSizePolicy(criterion);
  if(input.dataset.itemId!==itemId||!policy.update&&input.dataset.unit!==policy.unit)input.value='';
  input.dataset.itemId=itemId;
  if(!policy.update)input.dataset.unit=policy.unit;
  field.hidden=!policy.unit&&!policy.update;
  input.disabled=!policy.unit;
  input.required=policy.required;
  if(policy.update)field.querySelector('span').textContent=policy.update;
  else if(policy.unit)field.querySelector('span').textContent=policy.unit==='in'?'TAMAÑO (PULGADAS)':'TAMAÑO (PIES)';
 }
 function fieldsForAssetReceipt(){
  assetPicker.refresh();
  const asset=view==='income'&&f.assetMode.value!=='new'?eligibleAssets().find(row=>row.id===f.assetId.value):null;
  const reason=assetIncomeReason(asset),required=reason==='loss';
  const key=required?asset.id:'';
  if(receivedStateField.dataset.assetId!==key)for(const input of receivedStateInputs)input.checked=false;
  receivedStateField.dataset.assetId=key;receivedStateField.hidden=!required;
  receivedStateField.disabled=!required;for(const input of receivedStateInputs)input.required=required;
  const plazaRoute=['repair','external'].includes(reason);
  incomeRoute.hidden=view!=='income'||required||!item(f.itemId.value)?.isFixedAsset;
  incomeRoute.textContent=plazaRoute?'Este equipo debe recibirse en Plaza Blending. Después registra allí su traslado a esta bodega.':
   'Si es para reparación, registra el ingreso en Plaza Blending.';
  updateSaveButton();if(plazaRoute)find('[type=submit]').disabled=true;
 }
 const itemPicker=window.SKSparePicker.mount(form,{
  title:'SELECCIONE ELEMENTO A ENTREGAR',showAllItems:true,showPartCode:false,
  get isDelivery(){return ['delivery','loan','transfer_out'].includes(view)},loan:()=>view==='loan',
  items:selectableCriteria,transferRestriction:warehouseTransferRestriction,restrictionLabel:()=>view==='transfer_out'?'Traslado no permitido':'Operación no permitida',
  fixed:row=>row.isFixedAsset===true,availability:balance,
  aliases:row=>[...spareGroups.aliases(row),row.spareApplication||row.application||row.ubicacionAplicacion].filter(Boolean),
  badge:quantity=>quantity<=0?{className:'empty',text:'SIN EXISTENCIAS'}:quantity<=3?{className:'low',text:'QUEDAN: '+quantity}:{className:'available',text:'HAY: '+quantity}
 });
 itemPicker.main.input.placeholder='Nombre principal, secundario o terciario…';
 itemPicker.detail.input.closest('label').classList.add('wide');
 function itemCaption(){
  const action={delivery:'A ENTREGAR',income:'A INGRESAR',loan:'A PRESTAR',transfer_out:'A ENVIAR A PLAZA'}[view]||'';
  const caption='SELECCIONE ELEMENTO '+action;find('[data-item-caption]').textContent=caption;itemPicker.main.input.setAttribute('aria-label',caption);
 }
 function mountPersonPicker(key,onPick){
  const field=find('[data-'+key+']'),search=f[key+'Search'],id=f[key+'Id'];
  const personResults=field.querySelector('.machineOptions'),personInfo=field.querySelector('small'),clearPerson=field.querySelector('button');
  function selectedPerson(){
   return people().find(row=>row.id&&String(row.id)===id.value&&!row.deleted&&row.active!==false);
  }
  function selectPerson(person){
   id.value=person?.id||'';
   search.value=person?.nombre||'';
   search.setCustomValidity('');
   personInfo.textContent=[person?.documento&&'Documento: '+person.documento,person?.empresa].filter(Boolean).join(' · ');
   personInfo.hidden=!personInfo.textContent;clearPerson.hidden=!person;
   personResults.hidden=true;
  }
  function showPersonMatches(){
   const query=norm(search.value).trim();
   if(!query||id.value){personResults.hidden=true;return;}
   const tokens=query.split(/\s+/),digits=/^[\d.\s-]+$/.test(query)?query.replace(/\D/g,''):'';
   const matches=people().filter(person=>{
    if(!person.id||person.deleted||person.active===false)return false;
    const label=norm(personLabel(person));
    return tokens.every(token=>label.includes(token))||Boolean(digits&&String(person.documento||'').replace(/\D/g,'').includes(digits));
   }).sort((a,b)=>String(a.nombre||'').localeCompare(String(b.nombre||''),'es',{sensitivity:'base'}));
   personResults.replaceChildren(...matches.slice(0,20).map(person=>{
    const option=button('',()=>{selectPerson(person);onPick?.(person);warehouseDirty=true;search.focus();});
    option.append(el('strong',person.nombre),el('span',[person.documento,person.empresa].filter(Boolean).join(' · ')));
    return option;
   }));
   if(!matches.length)personResults.textContent=people().length?'Sin coincidencias.':'Sin personal descargado. Sincroniza la bodega para cargar el listado.';
   personResults.hidden=false;
  }
  setupPicker(search,personResults,showPersonMatches,()=>{personResults.hidden=true});
  search.oninput=()=>{
   if(id.value)onPick?.(null);
   id.value='';clearPerson.hidden=true;personInfo.hidden=true;personInfo.textContent='';
   search.setCustomValidity('');showPersonMatches();
  };
  search.addEventListener('keydown',event=>{
   if(personResults.hidden)return;
   const first=personResults.querySelector('button');
   if(event.key==='ArrowDown'&&first){event.preventDefault();first.focus();}
   if(event.key==='Enter'&&first&&personResults.childElementCount===1){event.preventDefault();first.click();}
  });
  clearPerson.onclick=()=>{selectPerson(null);onPick?.(null);warehouseDirty=true;search.focus();};
  function refreshPersonPicker(){
   if(id.value)selectPerson(selectedPerson());
   else if(document.activeElement===search)showPersonMatches();
  }
  return {selected:selectedPerson,select:selectPerson,refresh:refreshPersonPicker};
 }
 const recipientPicker=mountPersonPicker('person');
 const keeperPicker=mountPersonPicker('keeper',rememberKeeper);
 // Los turnos de Colombia cambian a las 06:00, 14:00 y 22:00.
 const currentShift=()=>Math.floor((Date.now()-11*3600000)/(8*3600000));
 const shiftKey=()=>`sk-${scope}-warehouse-shift:${session.user.document}`;
 let keeperShift=null;
 function rememberKeeper(person){
  keeperShift=currentShift();
  try{
   if(person)localStorage.setItem(shiftKey(),JSON.stringify({shift:keeperShift,id:person.id}));
   else localStorage.removeItem(shiftKey());
  }catch{}
 }
 function updateKeeper(reset=false){
  const required=Boolean(session)&&!roles(session.user).includes('warehouse');
  find('[data-keeper]').hidden=!required;f.keeperSearch.required=required;
  if(!required){keeperPicker.select(null);keeperShift=null;return;}
  if(!reset&&keeperShift===currentShift()){keeperPicker.refresh();return;}
  keeperShift=currentShift();
  let saved;
  try{saved=JSON.parse(localStorage.getItem(shiftKey()));}catch{}
  keeperPicker.select(saved?.shift===keeperShift?people().find(p=>p.id===saved.id&&!p.deleted&&p.active!==false):null);
 }
 function resetMovementForm(date){
  form.reset();
  recipientPicker.select(null);updateKeeper(true);
  itemPicker.clear();
  f.fechaISO.setCustomValidity('');f.fechaISO.value=displayDate(date);
  f.quantity.value='';
  warehouseDirty=false;
 }
 function renderReturns(){
  const selected=returnLoan();
  if(selectedReturnId&&!selected){
   selectedReturnId='';resetMovementForm(today());
   tell('El préstamo ya no está pendiente. La lista se actualizó.');
  }
  form.hidden=!selected;updateSaveButton();
  find('#warehouseReturnPicker').hidden=Boolean(selected);
  if(selected){
   find('[data-return-summary]').textContent=selected.label+' · Prestado a '+selected.borrower+' · Pendiente: '+selected.left+' '+selected.unit;
   f.quantity.max=selected.left;
   return;
  }
  const query=norm(find('#warehouseReturnSearch').value).trim();
  const rows=loans().filter(row=>row.left>0&&matchesQuery([row.label,row.borrower,row.document],row.itemId,query));
  const list=find('#warehouseReturnList');
  list.replaceChildren(...rows.map(loan=>{
   const card=el('article'),details=el('div');
   const title=el('strong',loan.label);
   title.insertAdjacentHTML('afterbegin',spareGroups.itemBadges(criteriaById().get(loan.itemId)));
   details.append(title,el('span','Prestado a: '+loan.borrower),
    el('span',displayDate(loan.fechaISO)+' · '+registrationHour(loan)+' · Pendiente: '+loan.left+' '+loan.unit));
   card.append(details);
   const retired=warehouseAssetRetired(loan.asset);
   if(retired){card.className='retiredAsset';details.append(el('span','Dado de baja'));}
   if(inOtherWarehouse(loan.asset))details.append(el('span','Solo consulta · El activo está en otra bodega.'));
   else if(!retired||session?.user?.principal===true)card.append(button('REINTEGRAR',()=>selectReturn(loan.id)));
   else card.tabIndex=0;
   return card;
  }));
  if(!rows.length)list.append(el('p',query?'No hay préstamos pendientes que coincidan con la búsqueda.':'No hay préstamos pendientes de reintegro.'));
 }
 function selectReturn(id){
  selectedReturnId=id;
  const loan=returnLoan();
  if(!loan){renderReturns();return;}
  resetMovementForm(today());
  const person=people().find(row=>row.id===loan.personId);
  if(person&&!person.deleted&&person.active!==false)recipientPicker.select(person);
  const fixed=Boolean(loan.assetId),criterion=item(loan.itemId);
  const wholeUnits=fixed||criterion?.isYtSpare||criterion&&!criterion.fractionable;
  f.quantity.readOnly=fixed;
  f.quantity.min=wholeUnits?'1':'0.000001';
  f.quantity.step=wholeUnits?'1':'any';
  f.quantity.value=loan.left;
  renderReturns();(f.keeperSearch.required&&!keeperPicker.selected()?f.keeperSearch:f.fechaISO).focus();
 }
 f.fechaISO.addEventListener('input',()=>f.fechaISO.setCustomValidity(''));
 find('#warehouseReturnSearch').oninput=renderReturns;
 find('[data-cancel-return]').onclick=()=>{
  if(!leaveCurrent())return;
  selectedReturnId='';renderReturns();find('#warehouseReturnSearch').focus();
 };
 function setView(next){
  if(next==='opening')return;
  if(savingMovement||next!==view&&!leaveCurrent())return;
  if(next!==view){
   assetPicker.close();showWarehouseInfo(false);
   if(next==='openingHistory')openingHistoryFrom=view;
   find('#warehouseSearch').value='';
   directoryClass.value=assetDirectoryState.value='';
   if(next==='assetDirectory'){
    const scroll=find('#warehouseTable').parentElement;
    scroll.scrollLeft=scroll.scrollTop=0;
   }
   selectedDirectoryId='';
  }
  stockExpanded.clear();view=next;warehouseDirty=false;selectedReturnId='';
  const historyQuery=historyQueries.get(view),historyMenu=view==='history';
  const returning=view==='return',queryView=Boolean(historyQuery)||['stock','openingHistory','loans'].includes(view);
  paintHistoryNav(historyQuery);
  form.hidden=view==='home'||historyMenu||queryView;
  openingHistoryButton.hidden=view!=='income';
  find('.warehouseActions').hidden=view!=='home';find('.tableWrap').hidden=view==='home'||historyMenu||returning;
  find('#warehouseLoanFilter').hidden=view!=='loans';find('#warehouseFilters').hidden=!queryView;find('#warehouseExports').hidden=!queryView;
  assetDirectoryIntro.hidden=view!=='assetDirectory';
  classFilter.hidden=assetDirectoryFilter.hidden=view!=='assetDirectory';
  find('#warehouseTable').classList.toggle('warehouseAssetDirectory',view==='assetDirectory');
  find('#warehouseSearch').placeholder=view==='assetDirectory'?'Nombre, serial, marca, ubicación, responsable u observaciones…':'Buscar en la consulta';
  find('#warehousePending').hidden=returning;
  find('#warehouseReturnSearch').value='';find('#warehouseReturnPicker').hidden=!returning;
  find('#warehouseItemField').hidden=returning;find('[data-return-summary]').hidden=!returning;find('[data-cancel-return]').hidden=!returning;
  for(const node of panel.querySelectorAll('[data-view]'))node.setAttribute('aria-pressed',String(node.dataset.view===view));
  if(!form.hidden){
   resetMovementForm(today());f.quantity.removeAttribute('max');f.personSearch.required=true;
   for(const node of panel.querySelectorAll('[data-person]'))node.hidden=false;
   find('[data-person-label]').textContent=returning?'QUIÉN DEVUELVE':view==='income'?'QUIÉN TRAE':view==='transfer_out'?'QUIÉN LLEVA EL ELEMENTO A PLAZA':view==='loan'?'QUIÉN RECIBE EL PRÉSTAMO':'QUIÉN RECIBE';
   find('[data-destination]').hidden=!['delivery','loan'].includes(view);f.destination.required=['delivery','loan'].includes(view);
   find('[data-income]').hidden=view!=='income'||f.incomeType.options.length<2;find('[type=submit]').textContent='GUARDAR '+kinds[view].toUpperCase();
   if(returning){
    chainEquipment(null);
    for(const selector of ['[data-asset-mode]','[data-new-asset]','[data-asset]','[data-source-loan]'])find(selector).hidden=true;
    updateNewSizeField(null);f.assetId.required=false;renderReturns();
   }else{itemCaption();choices();}
  }
  fieldsForAssetReceipt();
  renderTable();paintNavigation();
 }
 const actions=[['ENTREGAS','delivery'],['INGRESOS','income'],['PRÉSTAMOS','loan'],['REINTEGROS','return'],['PRÉSTAMOS PENDIENTES','loans'],['CONSULTAS','history'],['EXISTENCIAS','stock'],['ENVIAR A PLAZA','transfer_out'],[openingHistoryLabel,'openingHistory']];
 for(const [label,value] of actions){
  const node=button('',()=>setView(value));
  node.dataset.view=value;
  node.append(el('span',label));
  find('.warehouseActions').append(node);
 }
 const sourceLoanForItem=()=>f.sourceLoanId.value&&records().find(row=>row.sourceDeliveryId===f.sourceLoanId.value&&row.itemId===f.itemId.value);
 f.sourceLoanId.onchange=()=>{
  const loan=sourceLoanForItem();
  if(loan){f.quantity.value=loan.quantity;f.assetId.value=loan.assetId||'';fieldsForAssetReceipt();}
 };
 f.assetMode.onchange=fieldsForItem;f.itemId.onchange=fieldsForItem;
 f.assetId.onchange=()=>{
  const loan=sourceLoanForItem();
  if(loan&&loan.assetId!==f.assetId.value)f.sourceLoanId.value='';
  fieldsForAssetReceipt();
 };
 f.incomeType.onchange=fieldsForAssetReceipt;
 find('#warehouseSearch').oninput=()=>{stockExpanded.clear();if(view==='assetDirectory')filterDirectory();else renderTable()};find('#warehouseLoanFilter').onchange=renderTable;
 function matchesQuery(values,itemId,query){
  return !query||norm(values.join(' ')).includes(query)||spareGroups.aliases(criteriaById().get(itemId)).some(name=>norm(name).includes(query));
 }
 let indexedCatalog,indexedItems;
 function criteriaById(){
  if(!indexedItems||indexedCatalog!==snapshot.catalog){
   indexedCatalog=snapshot.catalog;
   indexedItems=new Map((indexedCatalog?.criteria||[]).map(row=>[row.id,row]));
  }
  return indexedItems;
 }
 function stockRows(query,matchLines,itemsByRow){
  const values=new Map();
  const items=criteria().filter(row=>{
   const cells=[[itemLabel(row),row.isYtSpare&&row.sparePartCode].filter(Boolean).join(' · '),balance(row)];
   values.set(row.id,[...cells,window.SKInventoryReference.url(row.referenceUrl)]);
   const type=spareGroups.key(row);
   if(type&&(/\bitem\s*\d+\b/.test(query)||/^\d+$/.test(query)))return spareGroups.matches(row,query);
   return !query||spareGroups.matches(row,query)||norm(cells.join(' ')).includes(query)||
    (type&&norm(spareGroups.groupName(type)).includes(query));
  });
  const rows=[],display=[];let commonCount=0,truncated=false;
  for(const entry of spareGroups.entries(items)){
   if(entry.item){
    const cells=values.get(entry.item.id);
    rows.push(cells);
    if(++commonCount<=250){
     display.push(cells);itemsByRow.set(cells,entry.item);matchLines.set(cells,spareGroups.aliasLine(entry.item,query));
    }else truncated=true;
   }else{
    const expanded=stockExpanded.get(entry.type)??Boolean(query);
    display.push({type:entry.type,label:entry.label,expanded});
    for(const [index,part] of entry.items.entries()){
     const cells=values.get(part.id);
     rows.push(cells);
     if(!expanded)continue;
     if(index>=250){truncated=true;continue;}
     const visibleCells=[[spareGroups.partName(part),part.spareApplication||part.application||part.ubicacionAplicacion,part.sparePartCode].filter(Boolean).join(' · '),...cells.slice(1)];
     display.push(visibleCells);itemsByRow.set(visibleCells,part);matchLines.set(visibleCells,spareGroups.aliasLine(part,query));
    }
   }
  }
  return {rows,display,truncated};
 }
 function assetDirectoryRows(catalog,query,stateFilter='',asOf=today(),classKey=''){
  if(!Array.isArray(catalog?.assetDirectory))return {ready:false,total:0,rows:[]};
  const text=value=>String(value??'').trim();
  const assets=catalog.assetDirectory.filter(asset=>asset&&!asset.deleted);
  const terms=norm(query||'').trim().split(/\s+/).filter(Boolean);
  const repairDateFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}),asOfDate=Date.parse(asOf+'T00:00:00Z');
  const assetsByRow=new Map();
  const rows=assets.sort(compareWarehouseAssets).flatMap(asset=>{
   if(classKey&&window.SKAssetRules.directoryClassKey(asset)!==classKey)return [];
   const repair=Boolean(text(asset.repairStartedAt))||norm(text(asset.estado))==='en reparacion';
   if(stateFilter==='repair'&&!repair)return [];
   const external=window.SKAssetRules.isExternalAsset(asset);
   const marks=[];
   for(const [field,label] of [['marcaActual',''],['marcaInterna','Interna: '],['marcaAnterior','Anterior: ']]){
    const value=text(asset[field]);
    if(value&&!marks.some(mark=>norm(mark.value)===norm(value)))marks.push({value,label});
   }
   const responsible=[text(asset.nombreResponsable),text(asset.documentoResponsable)&&'Documento: '+text(asset.documentoResponsable)].filter(Boolean).join(' · ');
   let state=text(asset.estado)||'Sin estado registrado';
   if(repair){
    const started=Date.parse(asset.repairStartedAt||'');
    const day=Number.isFinite(started)?repairDateFormat.format(new Date(started)):'';
    const days=day?Math.round((asOfDate-Date.parse(day+'T00:00:00Z'))/86400000):-1;
    state+=' · '+(days>=0?days+(days===1?' día':' días')+' en reparación · Desde '+day.split('-').reverse().join('/'):'Fecha de reparación no registrada');
   }
   const custody=window.SKAssetRules.custody(asset);
   const cells=[warehouseClassNumber(asset),text(asset.clase)||'Sin clase registrada',text(asset.modelo),text(asset.fabricante||asset.marcaComercial),
    marks.map(mark=>mark.label+mark.value).join(' · ')||'Sin marca registrada',text(asset.serial)||'Sin serial registrado',
    text(custody.owner),text(custody.initial)||'Sin área registrada',text(custody.location)||'Sin ubicación registrada',
    state,responsible||'Sin responsable registrado',window.SKAssetRules.observations(asset)];
   const searchable=norm([...cells.slice(1),external?'externo externa externos externas transitorio':''].join(' '));
   if(!terms.every(term=>searchable.includes(term)))return [];
   assetsByRow.set(cells,asset);
   return [cells];
  });
  return {ready:true,total:assets.length,rows,assetsByRow};
 }
 function mountDirectoryOrder(table){
  const host=el('div'),scroll=table.parentElement;
  host.className='warehouseOrder';
  scroll.before(host);host.append(scroll);
  return {host,sort:window.SKAssetSort.create(directoryColumns)};
 }
 function orderedDirectoryRows({rows,assetsByRow},sort){
  // Un marcador de dato ausente queda al final, independientemente del sentido.
  const values=row=>row.map(value=>/^Sin (?:clase|marca|serial|ubicación|estado|responsable|área) registrad[oa]$/.test(value)?'':value);
  return sort.order(rows,values,row=>window.SKAssetRules.isExternalAsset(assetsByRow.get(row)));
 }
 function renderAssetDirectory(table,directory,{order,redraw,pick,allowed}){
  const {sort,host}=order,{assetsByRow}=directory;
  const rows=orderedDirectoryRows(directory,sort),body=table.tBodies[0];
  if(!pick){
   exportRows=[directoryHeaders,...rows];
   if(selectedDirectoryId&&!rows.some(entry=>assetsByRow.get(entry).id===selectedDirectoryId))selectedDirectoryId='';
  }
  host.querySelector('.assetSortBar')?.remove();
  host.insertAdjacentHTML('afterbegin',sort.bar());
  const head=el('tr');
  for(const [key] of directoryColumns){
   const th=el('th');th.scope='col';th.innerHTML=sort.heading(key);
   head.append(th);
  }
  table.tHead.replaceChildren(head);
  sort.bind(host,redraw);
  const fragment=document.createDocumentFragment();
  for(const entry of rows){
   const asset=assetsByRow.get(entry),tr=el('tr');
   if(warehouseAssetRetired(asset))tr.classList.add('retiredAsset');
   entry.forEach((value,index)=>{
    const cell=el('td');cell.dataset.label=directoryHeaders[index];
    if(pick&&index===1&&!allowed.has(asset.id)){
     tr.setAttribute('aria-disabled','true');
     cell.append(value,el('small','Solo consulta'));
     if(asset.isTestAsset===true)cell.append(' ',el('small','Prueba'));
    }else if(asset.id&&index===1){
     const select=el('button',value);
     select.type='button';select.className='warehouseAssetSelect';
     const selected=asset.id===(pick?f.assetId.value:selectedDirectoryId);
     select.setAttribute('aria-pressed',String(selected));tr.classList.toggle('selectedAsset',selected);
     tr.onclick=()=>{
      if(pick)return pick(asset.id);
      const previous=body.querySelector('.selectedAsset');
      previous?.classList.remove('selectedAsset');
      previous?.querySelector('.warehouseAssetSelect').setAttribute('aria-pressed','false');
      const active=asset.id!==selectedDirectoryId;
      selectedDirectoryId=active?asset.id:'';
      select.setAttribute('aria-pressed',String(active));tr.classList.toggle('selectedAsset',active);
      select.focus({preventScroll:true});
     };
     cell.append(select);
     if(asset.isTestAsset===true)cell.append(' ',el('small','Prueba'));
    }else if(directoryHeaders[index]==='MINA PROPIETARIA'&&window.SKAssetRules.isExternalAsset(asset)){
     const mine=el('span',value);mine.className='assetExternalMine';cell.append(mine);
    }else cell.textContent=value;
    tr.append(cell);
   });
   fragment.append(tr);
  }
  body.replaceChildren(fragment);
  if(!rows.length){
   const td=body.insertRow().insertCell();td.colSpan=directoryHeaders.length;
   td.textContent=!directory.ready?'Sincroniza la bodega para consultar todos los activos fijos.':directory.total?'Revisa la búsqueda o los filtros.':pick?'No hay activos de esta clase.':'Aún no hay activos fijos registrados.';
  }
 }
 function mountWarehouseAssetPicker(){
  const dialog=el('dialog'),select=f.assetId;
  if(typeof dialog.showModal!=='function')return {refresh(){},close(){}};
  dialog.id='warehouseAssetPicker';dialog.setAttribute('aria-labelledby','warehouseAssetTitle');
  dialog.innerHTML='<div><h3 id="warehouseAssetTitle">Seleccionar activo</h3><button type="button">Cancelar</button></div>'+
   '<div><input type="search" autofocus autocomplete="off" aria-label="Buscar activo" placeholder="Clase, serial, marca, ubicación, responsable u observaciones…"></div>'+
   '<div class="tableWrap"><table class="warehouseAssetDirectory"><thead></thead><tbody></tbody></table></div>';
  panel.append(dialog);
  const input=dialog.querySelector('input'),table=dialog.querySelector('table'),state=assetDirectoryState.cloneNode(true);
  const order=mountDirectoryOrder(table),count=el('small');
  count.setAttribute('role','status');input.after(state,count);
  const close=()=>{if(dialog.open)dialog.close()};
  function pick(id){
   if(!dialog.open)return;
   if(!eligibleAssets().some(asset=>asset.id===id)){fieldsForItem();return;}
   select.value=id;
   close();select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function draw(){
   const {directory,allowed,available}=warehousePickerRows(item(f.itemId.value),snapshot.catalog,eligibleAssets(),input.value,state.value);
   count.textContent=window.SKAssetRules.assetAvailabilityCount(directory.rows.length,available);
   renderAssetDirectory(table,directory,{order,redraw:draw,pick,allowed});
  }
  function search(){table.parentNode.scrollTop=0;draw();}
  const launch=button('',()=>{
   input.value=state.value='';dialog.showModal();table.parentNode.scrollLeft=0;search();
  });
  launch.id='warehouseChooseAsset';launch.setAttribute('aria-haspopup','dialog');
  const label=select.parentNode;
  label.htmlFor=launch.id;label.after(select);label.append(launch);select.hidden=true;
  select.oninvalid=event=>{event.preventDefault();tell('Selecciona el activo registrado.');launch.focus();};
  dialog.querySelector('button').onclick=close;input.oninput=state.onchange=search;
  function refresh(){
   launch.textContent=select.selectedOptions[0]?.textContent||'Seleccionar activo';
   if(dialog.open){
    if(form.hidden||!select.required)close();
    else draw();
   }
  }
  form.addEventListener('reset',()=>{close();queueMicrotask(fieldsForAssetReceipt)});
  return {refresh,close};
 }
 function registrationHour(row){
  if(scope==='obras'&&row.kind==='delivery'&&/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(row.horaRegistro||''))return row.horaRegistro;
  return window.SKMovementTime.hour(window.SKMovementTime.warehouse(row))||'—';
 }
 function movementKind(row){
  if(row.kind!=='quantity_adjustment')return row.kind;
  if(row.id?.startsWith('opening-'))return 'opening';
  // En registros anteriores, la primera apertura de un elemento común conserva la revisión inicial.
  const criterion=criteriaById().get(row.itemId);
  if(criterion&&!criterion.isYtSpare&&row.balanceBefore===0&&row.requestSignature){
   try{
    const signature=JSON.parse(row.requestSignature);
    if(Array.isArray(signature)&&signature[0]==='production'&&signature[1]===row.itemId&&signature[3]==='0|0'&&signature[4]===0)return 'opening';
   }catch{}
  }
  return row.kind;
 }
 function movementInView(kind){
  if(view==='history')return false;
  const query=historyQueries.get(view);
  if(query)return !query.catalog&&kind===query.kind;
  if(view==='income')return kind==='income'||kind==='transfer_in';
  if(view==='openingHistory')return kind==='opening';
  if(view==='delivery'||view==='loan'||view==='transfer_out'||view==='return')return kind===view;
  return true;
 }
 function renderTable(){
  directoryOrder.host.querySelector('.assetSortBar')?.remove();
  renderRejected();
  if(view==='return'||view==='home')return;
  if(view==='history'){
   exportRows=[];find('thead').replaceChildren();find('tbody').replaceChildren();return;
  }
  const historyQuery=historyQueries.get(view),matchLines=new Map(),testRows=new Set(),itemsByRow=new Map();
  const querySnapshot=warehouseQuerySnapshot();
  for(const button of find('#warehouseExports').querySelectorAll('button'))button.disabled=!querySnapshot;
  if(!querySnapshot){exportRows=[];find('thead').replaceChildren();find('tbody').replaceChildren();return;}
  const query=find('#warehouseFilters').hidden?'':norm(find('#warehouseSearch').value).trim();let headers,rows,display,truncated;
  if(view==='assetDirectory'){
   const assets=querySnapshot.catalog?.assetDirectory;
   if(assets!==classSource){
    window.SKAssetRules.updateDirectoryClasses(directoryClass,assets||[]);
    classSource=assets;
   }
   const directory=assetDirectoryRows(querySnapshot.catalog,query,assetDirectoryState.value,today(),directoryClass.value);
   assetDirectoryCount.textContent=directory.ready?window.SKAssetRules.assetCount(directory.rows.length):'Sincroniza la bodega para descargar la consulta de activos fijos.';
   for(const button of find('#warehouseExports').querySelectorAll('button'))button.disabled=!directory.ready;
   renderAssetDirectory(find('#warehouseTable'),directory,{order:directoryOrder,redraw:renderTable});
   return;
  }else if(view==='stock'){
   headers=['ELEMENTO','Disp.','FICHA'];
   ({rows,display,truncated}=stockRows(query,matchLines,itemsByRow));
  }else if(view==='loans'||historyQuery?.loanFilter){
   headers=['FECHA','HORA REGISTRO','ELEMENTO / ACTIVO','QUIÉN RECIBIÓ','PRESTADO','PENDIENTE','ESTADO'];
   const filter=historyQuery?.loanFilter||find('#warehouseLoanFilter').value;
   rows=warehouseLoans(querySnapshot).filter(row=>filter==='all'||(filter==='pending'?row.left>0:row.left<=0)).flatMap(row=>{
    const cells=[displayDate(row.fechaISO),registrationHour(row),row.label,row.borrower,row.quantity,row.left,row.left>0?'PENDIENTE':'DEVUELTO'];
    if(!matchesQuery(cells,row.itemId,query))return [];
    if(row.isTestAsset===true||row.asset?.isTestAsset===true)testRows.add(cells);
    const criterion=criteriaById().get(row.itemId);
    itemsByRow.set(cells,criterion);
    if(query)matchLines.set(cells,spareGroups.aliasLine(criterion,query));
    return [cells];
   });
  }else{
   headers=['FECHA','HORA REGISTRO','MOVIMIENTO','ELEMENTO / ACTIVO','CANTIDAD','FUNCIONARIO','BODEGUERO/A DE TURNO','REGISTRADO POR','DESTINO','ESTADO'];
   rows=[...(querySnapshot.records||[]),...pending().map(row=>({...row,itemName:item(row.itemId)?.name,personName:people().find(p=>p.id===row.personId)?.nombre,pending:true}))].sort((a,b)=>String(b.fechaISO||'').localeCompare(String(a.fechaISO||''))||Number(b.revision||0)-Number(a.revision||0)).flatMap(row=>{
    const kind=movementKind(row);
    if(!movementInView(kind))return [];
    if(!historyDates.hidden&&(fromHistory.value&&row.fechaISO<fromHistory.value||toHistory.value&&row.fechaISO>toHistory.value))return [];
    const amount=kind==='quantity_adjustment'?row.balanceBefore+' → '+row.balanceAfter:
     kind==='opening'&&row.kind==='quantity_adjustment'?row.balanceAfter:row.quantity;
    const state=window.SKHistoryQuery?.rowStatus(row)||(row.syncRejected?'review':row.pending?'pending':'confirmed');
    const equipment=row.equipmentAssetId&&(row.equipmentAssetLabel||assetLabel((snapshot.catalog?.assetDirectory||[]).find(asset=>asset.id===row.equipmentAssetId)||{})||row.equipmentAssetId);
    const element=equipment?[row.itemName,equipment].filter(Boolean).join(' → '):row.assetLabel||row.itemName;
    const cells=[displayDate(row.fechaISO),registrationHour(row),equipment?'Consumo de repuesto':kinds[kind]||kind,element,amount,row.personName||'—',row.shiftKeeperName||'—',row.recordedByName||row.recordedBy||'—',row.destination||'—',({review:'REQUIERE REVISIÓN',pending:'PENDIENTE',unconfirmed:'SIN CONFIRMAR',confirmed:'CONFIRMADO'})[state]];
    if(!matchesQuery(cells,row.itemId,query))return [];
    if(row.isTestAsset===true)testRows.add(cells);
    const criterion=criteriaById().get(row.itemId);
    itemsByRow.set(cells,criterion);
    if(query)matchLines.set(cells,spareGroups.aliasLine(criterion,query));
    return [cells];
   });
  }
  exportRows=[headers,...rows];
  const head=el('tr');
  for(const label of headers){
   const th=el('th',label);th.scope='col';
   if(view==='stock'&&label==='Disp.')th.setAttribute('aria-label','Disponible');
   if(view==='stock'&&label==='FICHA')th.replaceChildren(window.SKInventoryReference.heading());
   head.append(th);
  }
  find('thead').replaceChildren(head);
  const body=find('tbody'),visible=display||rows.slice(0,250);
  const nameColumn=view==='stock'?0:headers.indexOf('ELEMENTO / ACTIVO');
  body.replaceChildren(...visible.map(entry=>{
   const tr=el('tr');
   if(Array.isArray(entry)){
    entry.forEach((value,index)=>{
     const cell=el('td');
     if(view==='stock'&&headers[index]==='FICHA')cell.append(window.SKInventoryReference.link(value,entry[0]));
     else cell.textContent=value??'';
     if(index===nameColumn){
      cell.insertAdjacentHTML('afterbegin',spareGroups.itemBadges(itemsByRow.get(entry)));
      if(testRows.has(entry))cell.append(' ',el('small','Prueba'));
      if(matchLines.get(entry))cell.insertAdjacentHTML('beforeend',matchLines.get(entry));
     }
     tr.append(cell);
    });
    return tr;
   }
   const cell=el('td'),toggle=button(entry.label,()=>{
    stockExpanded.set(entry.type,!entry.expanded);renderTable();
    body.querySelector('[data-stock-group="'+entry.type+'"]').focus();
   });
   toggle.dataset.stockGroup=entry.type;toggle.setAttribute('aria-expanded',String(entry.expanded));
   const icon=el('span',entry.expanded?'📂':'📁');icon.setAttribute('aria-hidden','true');toggle.prepend(icon);
   // La categoría se abre desde Elemento y no tiene cantidad ni ficha propias.
   cell.append(toggle);tr.append(cell,el('td'),el('td'));return tr;
  }));
  if(!rows.length&&(view==='openingHistory'||historyQuery)){
   const message=view==='openingHistory'?(query?'No hay saldos de apertura que coincidan.':'Aún no hay saldos de apertura registrados.')
    :query?'No hay registros que coincidan con la búsqueda.':'Aún no hay registros en esta consulta.';
   const tr=el('tr'),td=el('td',message);
   td.colSpan=headers.length;tr.append(td);body.append(tr);
  }
  if(truncated||(!display&&rows.length>250)){const tr=el('tr'),td=el('td','Hay más resultados. Filtra la consulta o exporta el listado completo.');td.colSpan=headers.length;tr.append(td);body.append(tr);}
 }
 function renderRejected(){
  const box=find('#warehousePending');box.replaceChildren();
  for(const row of pending().filter(row=>row.syncRejected&&movementInView(movementKind(row)))){
   const message=el('p',(item(row.itemId)?.name||row.itemId)+': '+row.syncError);
   message.append(button('RETIRAR RECHAZADO',async()=>{if(!confirm('¿Retirar este movimiento rechazado del equipo? No se modifican los registros confirmados.'))return;await store.discard(account,row);snapshot=await store.read(account);paintWarehouse();}));box.append(message);
  }
 }
 function paintWarehouse(){
  if(!satellite)window.paintProductionOperator?.();
  const ready=snapshot.settings?.enabled;
  if(!snapshot.catalog){
   warehouseNote.textContent='Para registrar movimientos, sincroniza una vez y descarga los criterios de la bodega. Mientras tanto, puedes abrir las pantallas.';
  }else if(satellite){
   warehouseNote.textContent=name+' lleva sus propias existencias. Los traslados confirmados en Plaza Blending se suman al sincronizar. Consúltalos en Consultas → Ingresos → Desde Plaza B.';
  }else if(!ready){
   warehouseNote.textContent='Bodega pendiente de activación. Puedes consultar los datos descargados. Para registrar movimientos, abre SK Web Admin → Usuarios de Producción → Bodega de Producción, pulsa «Activar Bodega de Producción» y sincroniza aquí.';
  }else{
   const start=new Date(snapshot.settings.transferStartAt).toLocaleString('es-CO',{timeZone:'America/Bogota'});
   const notes=['Producción lleva sus propias existencias. Los ingresos desde Plaza Blending se registran automáticamente desde '+start.replace(/\.$/,'')+'.'];
   if(!snapshot.settings.allowSpareDelivery){
    notes.push('La entrega de repuestos YT y Columna está bloqueada para toda la bodega en SK Web.');
    if(session?.user&&!roles(session.user).includes('mechanic'))notes.push('Tu cuenta no tiene asignado el rol de Mecánico.');
   }
   if(!String(snapshot.catalogRevision||'').startsWith('warehouse-assets-v2|'))notes.push('Para incluir los activos de la bodega del nivel 4, actualiza Code.gs y sincroniza.');
   warehouseNote.textContent=notes.join('\n');
  }
  for(const node of panel.querySelectorAll('[data-view]')){node.hidden=false;node.disabled=false;}
  updateSaveButton();
  if(view==='return'){renderReturns();if(!form.hidden)recipientPicker.refresh();}
  else if(!form.hidden){choices();recipientPicker.refresh();}
  if(!form.hidden)updateKeeper();
  renderTable();paintNavigation();paintHeader();
 }
 function syncSummary(){
  const rows=pending();
  return {name:'Bodega',total:rows.length,rejected:rows.filter(row=>row.syncRejected).length,
   at:snapshot.syncedAt,confirmed:snapshot.syncedAt,busy,failed:warehouseSyncFailed};
 }
 function paintHeader(){
  if(!satellite){paintProductionSyncHeader();return;}
  if(module!=='warehouse'||!session)return;
  const count=pending().length,badge=byId('pendingBadge');badge.textContent=count?String(count):busy?'↻':snapshot.syncedAt?'✓':'0';badge.className='pendingBadge'+(!count&&snapshot.syncedAt?' synced':'');badge.title=count+' movimientos de bodega pendientes';
  byId('headerLastSync').textContent=snapshot.syncedAt?'Sinc. '+new Date(snapshot.syncedAt).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'2-digit',hour:'numeric',minute:'2-digit'}):'SIN SINCRONIZAR';
  byId('sync').disabled=busy;
  if(busy)tell('Sincronizando…');
 }
 async function load(){
  if(!session)return;const active=session;account=active.user.document;const local=await store.read(account);if(session===active){snapshot=local;paintWarehouse();}
 }
 function paintNavigation(){
  const both=session&&permits(session.user,'warehouse')&&permits(session.user,'mechanic');
  const child=module==='warehouse'?view!=='home':module==='mechanic'&&mechanicMenu.hidden;
  change.hidden=!module||!both&&!child;
  mechanicTitle.hidden=module!=='mechanic';
  breadcrumb.hidden=false;
  if(module==='warehouse'){
   const query=historyQueries.get(view);
   const label=query?['Consultas',query.section,query.label].filter(Boolean).join(' / '):view==='home'?'':actions.find(([,key])=>key===view)?.[0]||view;
   breadcrumb.textContent=label?'Bodega / '+label:'Bodega';
  }else if(module==='mechanic'){
   const path=['Mecánica'];
   if(child)path.push(mechanicTitle.textContent);
   if(!byId('productionQueries').hidden){
    const tab=byId('productionQueries').querySelector('.productionViews button[aria-pressed="true"]');
    if(tab)path.push(tab.textContent);
   }
   breadcrumb.textContent=path.join(' / ');
  }else{
   breadcrumb.textContent='Inicio';
   breadcrumb.hidden=Boolean(satellite);
  }
  byId('productionHome').disabled=!module||!both&&!child;
 }
 async function prepareUpdate(active,send=true){
  if(!active||active!==session)return false;
  while(savingMovement&&session===active)await new Promise(resolve=>setTimeout(resolve,40));
  if(activeSync)await activeSync;
  if(session!==active||warehouseDirty)return false;
  const account=active.user.document;
  let local=await store.read(account);
  if(session!==active||warehouseDirty||savingMovement)return false;
  if(send&&local.pending?.length&&permits(active.user,'warehouse')&&canSync()&&navigator.onLine){
   await synchronize();
   if(session!==active)return false;
   local=await store.read(account);
  }
  return session===active&&!warehouseDirty&&!savingMovement&&!activeSync&&!local.pending?.length;
 }
 function leaveCurrent(){
  if(savingMovement||!satellite&&saving){status('Espera a que termine el guardado.');return false;}
  const stock=module==='mechanic'&&!mechanics.hidden?stockViews.find(row=>!row.panel.hidden):null;
  const stockDirty=stock&&stock.form.elements.cantidad.value!=='';
  const dirty=module==='warehouse'?warehouseDirty:module==='mechanic'&&(draft.length||stockDirty);
  if(dirty&&!confirm('Hay datos sin guardar en esta pantalla. ¿Descartarlos y volver?'))return false;
  if(module==='warehouse'&&warehouseDirty){form.reset();warehouseDirty=false;}
  if(module==='mechanic'){
   if(draft.length){draft=[];closeParts();paintDraft();}
   if(stockDirty){
    stock.form.elements.cantidad.value='';
   }
  }
  return true;
 }
 function goBack(){
  if(!session)return;
  if(module==='warehouse'&&view!=='home'){
   const query=historyQueries.get(view);
   if(query){
    setView('history');
    Array.from(historyTypes.children).find(node=>node.dataset.historySection===query.section)?.focus();
   }else setView(view==='openingHistory'?openingHistoryFrom:'home');
   return;
  }
  if(module==='mechanic'&&mechanicMenu.hidden){
   if(!leaveCurrent())return;
   const previous=mechanicMenu.querySelector('[aria-pressed="true"]');
   showConsumptionView();
   previous?.focus();return;
  }
  choose('');
 }
 function choose(next){
  if(!session||!leaveCurrent())return;
  if(satellite&&module==='warehouse'&&!next){setView('home');return;}
  const both=permits(session.user,'warehouse')&&permits(session.user,'mechanic');
  if(next&&!permits(session.user,next))return;
  showWarehouseInfo(false);
  module=next||(!both?(permits(session.user,'warehouse')?'warehouse':'mechanic'):'');
  home.hidden=Boolean(module);panel.hidden=module!=='warehouse';mechanics.hidden=module!=='mechanic';
  if(!satellite)byId('reviewIncomeConflicts').hidden=module!=='mechanic'||!window.SKProductionSync.pendingSummary(state).incomeRejected||session.user.role!=='admin';
  if(module==='warehouse'){
   setView('home');
   if(satellite){paintWarehouse();if(navigator.onLine)void synchronize();else tell('Sin conexión. Los cambios se guardan en este equipo.');}
   else void load().then(()=>{if(navigator.onLine)void synchronize()});
  }else if(module==='mechanic'){showConsumptionView();paint();paintSync();if(navigator.onLine)scheduleSync(0);}
  paintNavigation();
  if(!satellite)paintHeader();
 }
 async function synchronize(){
  if(activeSync)return activeSync;
  const active=session;if(!active||!permits(active.user,'warehouse'))return {ok:true};
  if(!navigator.onLine||!canSync()){
   const error=!navigator.onLine?'Sin conexión. Los movimientos siguen guardados en este equipo.':'Inicia sesión con conexión para sincronizar la bodega.';
   warehouseSyncFailed=true;paintHeader();tell(error,true);return {ok:false,error};
  }
  activeSync=(async()=>{
   busy=true;warehouseSyncFailed=false;paintHeader();
   try{
    let again;
    do{
     const local=await store.read(active.user.document),waiting=(local.pending||[]).filter(row=>!row.syncRejected).slice(0,1000);
     // Respeta el orden de captura cuando quedan pendientes de una versión anterior.
     // Una versión anterior del servidor ignora chainMovements y deja el consumo en la cola.
     const batchField=row=>{
      if(row?.newAsset?.tamano!=null)return 'sizeMovements';
      if(row?.equipmentAssetId)return 'chainMovements';
      return row?.recordedBy?'shiftMovements':'pending';
     };
     const field=batchField(waiting[0]),boundary=waiting.findIndex(row=>batchField(row)!==field);
     const sent=(boundary<0?waiting:waiting.slice(0,boundary)).map(store.clean);
     const reviewTestAssetIds=[...new Set((local.pending||[]).filter(row=>row.syncRejected).map(row=>row.assetId||row.newAsset?.id).filter(Boolean))];
     const result=await api(scope+'WarehouseSync',{token:active.token,protocol:scope+'-warehouse-v1',[field]:sent,cursor:local.cursor||0,catalogRevision:local.catalogRevision||'',historyEpoch:local.historyState?.epoch,operationalHistoryV1:true,warehouseCleanupV1:true,...(reviewTestAssetIds.length?{reviewTestAssetIds}:{})});
     if(field==='sizeMovements'&&!result.capabilities?.warehouseAssetSizeV1)throw new Error('La central aún no confirma el tamaño del activo. El ingreso sigue guardado en este equipo.');
     if(field==='chainMovements'&&!result.capabilities?.chainsawChainConsumptionV1)throw new Error('El servicio aún no confirma consumos de cadena. El registro sigue pendiente en este equipo.');
     if(field!=='pending'&&!result.shiftKeeperV1)throw new Error('Actualiza Code.gs y publica la nueva versión para sincronizar el bodeguero de turno. Los registros siguen guardados en este equipo.');
     await store.reconcile(active.user.document,result,sent);
     const fresh=await store.read(active.user.document);
     if(session!==active)return {ok:false};
     snapshot=fresh;session.user.roles=result.roles;
     if(typeof result.sessionPrincipal==='boolean')session.user.principal=result.sessionPrincipal;
     try{localStorage.setItem(sessionKey,JSON.stringify(session))}catch{}
     again=(fresh.pending||[]).some(row=>!row.syncRejected);
    }while(again&&navigator.onLine);
    if(!pending().length)sessionPolicy.synced(active.token);
    if(pending().length)tell(satellite?'Datos actualizados. Revisa los movimientos rechazados.':'Datos actualizados. Revisa los movimientos pendientes.',true);
    else if(satellite)tell('Bodega sincronizada. Todos los movimientos confirmados.');
    else if(feedback.hasAttribute('data-sync-feedback'))tell('');
    else if(feedback.textContent==='GUARDADO EN ESTE EQUIPO · PENDIENTE DE SINCRONIZAR.')tell('GUARDADO EN ESTE EQUIPO.');
    return {ok:!pending().length};
   }catch(error){
    const message=/Web Admin|Solicitud no válida/i.test(error.message)?'El servidor aún no reconoce la bodega de '+name+'. Actualiza Code.gs, publica una nueva versión de la implementación y vuelve a sincronizar. Tus registros pendientes se conservan.':error.message;
    if(session===active){warehouseSyncFailed=true;tell(message,true);}
    return {ok:false,error:message};
   }
   finally{busy=false;activeSync=null;if(session===active)paintWarehouse();}
  })();return activeSync;
 }
 function newWarehouseAsset(){
  const asset={id:crypto.randomUUID(),serial:f.newSerial.value,modelo:f.newModel.value,marcaComercial:f.newBrand.value,
   marcaAnterior:f.newMark.disabled?'':f.newMark.value,numeroClase:f.newNumber.value,minaOrigen:f.newMine.value,longitud:f.newLength.value};
  if(!f.newSize.disabled&&f.newSize.value.trim()){
   asset.tamano=f.newSize.value.trim();
   asset.unidadTamano=f.newSize.dataset.unit;
  }
  if(f.newInitialArea.value)asset.areaInicial=f.newInitialArea.value;
  return asset;
 }
 function prepareWarehouseMovement(request,criterion,currentDate,sourceLoan){
  if(!criterion||criterion.deleted||criterion.active===false)throw new Error('Selecciona un elemento disponible del catálogo.');
  if(request.kind==='transfer_out'&&!(request.sourceLoanId&&sourceLoan)){
   const restriction=spareGroups.transferRestriction(criterion,{satellite:Boolean(satellite),sparesDisabled:!snapshot.settings?.allowSpareDelivery,source:scope,destination:'plaza'});
   if(restriction)throw new Error(restriction);
  }else if(criterion.allowedWarehouses!==undefined&&['income','delivery','loan'].includes(request.kind)){
   const isRepayment=request.kind==='income'&&request.loanId&&loans().some(loan=>loan.id===request.loanId&&loan.itemId===criterion.id&&loan.assetId===request.assetId&&loan.left>0);
   const restriction=spareGroups.warehouseRestriction(criterion,scope);
   if(restriction&&!isRepayment)throw new Error(restriction);
  }
  const fixed=criterion.isFixedAsset===true,spare=flagged(criterion.isYtSpare),quantity=Number(request.quantity);
  if(!Number.isFinite(quantity)||quantity<0.000001||quantity>1000000000)throw new Error('Escribe una cantidad válida, hasta 1.000.000.000.');
  if(fixed&&quantity!==1)throw new Error('Registra una unidad por activo fijo.');
  if(!fixed&&(spare||!criterion.fractionable)&&!Number.isSafeInteger(quantity))throw new Error('Este elemento debe registrarse en cantidades enteras.');
  if(request.kind==='loan'&&!criterion.allowLoan)throw new Error('El criterio no permite préstamos.');
  const date=String(request.fechaISO||''),parsed=new Date(date+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date>currentDate)
   throw new Error('Escribe una fecha válida que no sea posterior a hoy.');
  const prepared={...request,quantity,destination:String(request.destination||'').trim()};
  if(['delivery','loan'].includes(request.kind)&&!prepared.destination)throw new Error('Indica dónde estará el elemento.');
  if(request.kind==='transfer_out'&&request.sourceLoanId){
   if(!sourceLoan||sourceLoan.sourceDeliveryId!==request.sourceLoanId||sourceLoan.kind!=='transfer_in'||!sourceLoan.sourceLoan||sourceLoan.itemId!==criterion.id||fixed&&sourceLoan.assetId!==request.assetId)
    throw new Error('Selecciona un préstamo de Plaza correspondiente a este elemento.');
   if(quantity!==sourceLoan.quantity)throw new Error('El préstamo de Plaza debe devolverse completo.');
  }
  if(request.newAsset){
   if(!fixed||request.kind!=='income')throw new Error('Solo se registran activos nuevos desde Ingresos.');
   const asset={...request.newAsset};
   for(const field of ['serial','modelo','marcaComercial','marcaAnterior','numeroClase','minaOrigen','longitud'])asset[field]=String(asset[field]||'').trim();
   asset.minaOrigen=asset.minaOrigen||'Sandra K';
   if(asset.areaInicial){
    if(!window.SKAssetRules.custodyAreas().includes(asset.areaInicial))throw new Error('Selecciona un área de asignación inicial válida.');
    if(snapshot.capabilities?.assetCustodyV1!==true)throw new Error('Sincroniza la bodega con el servidor actualizado antes de guardar el área inicial.');
   }
   for(const [flag,field,label] of [['usesLength','longitud','el largo'],['usesModel','modelo','el modelo'],['usesManufacturer','marcaComercial','el fabricante']])
    if(flagged(criterion[flag])&&!asset[field])throw new Error('Completa '+label+' del activo.');
   const sizePolicy=warehouseSizePolicy(criterion,asset.tamano!=null);
   if(sizePolicy.update)throw new Error(sizePolicy.update);
   if(sizePolicy.required||asset.tamano!=null){
    const size=window.SKAssetRules.positiveSize(asset.tamano);
    if(!size||!sizePolicy.unit||sizePolicy.unit!==asset.unidadTamano)throw new Error('Ingresa un tamaño mayor que cero en la unidad del criterio.');
    asset.tamano=size;
   }
   if(!window.SKAssetRules.hasIdentity({...asset,clase:criterion.name},criterion))throw new Error('Ingresa el SERIAL real o «No registra».');
   if(!window.SKAssetRules.automaticNumberEligible(criterion.name)&&!asset.numeroClase)throw new Error('Falta el número de clase del activo.');
   prepared.newAsset=asset;
  }
  return prepared;
 }
 function warehouseSizePolicy(criterion,hasMeasure=false){
  const unused={unit:'',required:false};
  if(!criterion||snapshot.capabilities?.warehouseAssetSizeV1!==true&&!hasMeasure)return unused;
  const rules=window.SKAssetRules;
  if(typeof rules?.sizeUnitFor!=='function'||typeof rules.sizeRequiredFor!=='function'||typeof rules.positiveSize!=='function'){
   const affected=hasMeasure||flagged(criterion.usesSize??criterion.CI_USA_TAMANO)||/^pulidoras?\b/i.test(String(criterion.name||criterion.CI_ELEMENTO||'').trim());
   return affected?{...unused,update:'Pulsa «Actualizar app» para registrar el tamaño de este activo.'}:unused;
  }
  return {unit:rules.sizeUnitFor(criterion.name,criterion),required:rules.sizeRequiredFor(criterion.name,criterion)};
 }
 function deliveryTime(date,capturedAt){
  if(scope!=='obras'||view!=='delivery'||!window.SKObrasDeliveryUI?.movementTime)return {};
  if(snapshot.capabilities?.warehouseDeliveryTimeV1!==true)throw new Error('Sincroniza la bodega antes de guardar la entrega.');
  if(!canEditMovementTime())return {horaRegistro:window.SKMovementTime.hour(capturedAt)};
  return window.SKObrasDeliveryUI.movementTime(date,capturedAt);
 }
 form.onsubmit=async event=>{
  event.preventDefault();if(form.hidden||savingMovement||!session||!['income','delivery','loan','return','transfer_out'].includes(view))return;
  const active=session,returning=view==='return',loan=returning?returnLoan():null;
  const automaticTime=scope==='obras'&&view==='delivery'&&!canEditMovementTime()?new Date().toISOString():'';
  const selected=item(returning?loan?.itemId:f.itemId.value),date=automaticTime?window.SKMovementTime.day(automaticTime):readDate(f.fechaISO);
  try{
   if(!snapshot.settings?.enabled)throw new Error('La bodega aún no está activa.');
   updateKeeper();
   const actor=active.user,keeper=roles(actor).includes('warehouse')?
    {id:actor.personId,documento:actor.document,nombre:actor.name}:keeperPicker.selected();
   if(!keeper){
    f.keeperSearch.setCustomValidity('Busca y selecciona al bodeguero o bodeguera de turno.');
    f.keeperSearch.reportValidity();return;
   }
   if(returning&&!loan)throw new Error('Selecciona un préstamo pendiente de reintegro.');
   if(returning&&!selected)throw new Error('El elemento de este préstamo ya no está habilitado en el catálogo.');
   if(returning&&!date)throw new Error('Escribe una fecha válida para el reintegro.');
   if(!returning&&(!find('#warehouseItemField')._validateItemSearch()||!selected||!date))throw new Error('Selecciona el elemento de la lista y una fecha válida.');
   if(!satellite&&selected.isYtSpare&&['delivery','loan','transfer_out'].includes(view)&&(state.pending||[]).some(row=>!row.kind&&!row.syncRejected))throw new Error('Hay consumos de Mecánica pendientes en este equipo. Sincronízalos antes de entregar repuestos desde Bodega.');
   if(!recipientPicker.selected()){
    f.personSearch.setCustomValidity('Busca y selecciona una persona del listado de Personal.');
    f.personSearch.reportValidity();return;
   }
   const quantity=Number(f.quantity.value);if(f.quantity.value===''||!Number.isFinite(quantity)||quantity<0.000001)throw new Error('Escribe una cantidad válida.');
   if(['delivery','loan','transfer_out'].includes(view)&&!selected.isFixedAsset&&quantity>balance(selected))throw new Error('La cantidad supera lo disponible en este equipo.');
   const assetId=returning?loan.assetId||'':f.assetId.value;
   if(returning&&quantity>loan.left)throw new Error('Revisa el préstamo y la cantidad pendiente.');
   const creating=selected.isFixedAsset&&view==='income'&&f.assetMode.value==='new';
   if(selected.isFixedAsset&&!assetId&&!creating)throw new Error('Selecciona el activo registrado.');
   if(selected.isFixedAsset&&outgoing(view)&&!fixedAssets(selected,view,actor.principal===true).some(asset=>asset.id===assetId))throw new Error('El activo no está disponible en la bodega de '+name+'.');
   const consumingChain=view==='delivery'&&spareGroups.isChainsawChain(selected);
   const equipmentAssetId=consumingChain?f.equipmentAssetId.value:'';
   if(consumingChain&&!eligibleChainsaws(snapshot.catalog).some(asset=>asset.id===equipmentAssetId))throw new Error('Selecciona la motosierra que recibe la cadena.');
   if(view==='loan'&&spareGroups.isChainsawChain(selected))throw new Error('Registra la cadena en Entregas e indica qué motosierra la recibe.');
   const receivedAsset=selected.isFixedAsset&&!creating?fixedAssets(selected,'income',actor.principal===true).find(asset=>asset.id===assetId):null;
   if(selected.isFixedAsset&&!creating&&!receivedAsset)throw new Error('El activo ya no está habilitado para este movimiento.');
   const incomeReason=assetIncomeReason(receivedAsset),recovery=view==='income'&&incomeReason==='loss';
   if(view==='income'&&['repair','external'].includes(incomeReason))throw new Error('Este equipo debe recibirse en Plaza Blending. Después registra allí su traslado a esta bodega.');
   const receivedState=recovery?f.receivedState.value:'';
   if(recovery&&!['Operativo/a','Averiado/a'].includes(receivedState))throw new Error('Selecciona el estado en que llega el activo.');
   const incomeLoans=view==='income'&&assetId?loans().filter(row=>row.assetId===assetId&&row.left>0):[];
   if(incomeLoans.length>1)throw new Error('El activo tiene más de un préstamo pendiente. Revisa su historial antes del ingreso.');
   const incomeLoan=incomeLoans[0];
   if(incomeLoan&&!recovery)throw new Error('El activo tiene un préstamo pendiente. Registra su reintegro.');
   if(returning&&incomeReason==='loss')throw new Error('Registra la recuperación de este activo en Ingresos e indica el estado en que llega.');
   if(returning&&(receivedAsset?.warehouseRequiresPlazaReturn===true||['repair','external'].includes(incomeReason))&&!canReturnDamagedAsset(receivedAsset))throw new Error('Este equipo debe recibirse en Plaza Blending. Después registra allí su traslado a esta bodega.');
   const sourceLoan=view==='transfer_out'?sourceLoanForItem():null;
   const createdAt=automaticTime||new Date().toISOString(),operationTime=deliveryTime(date,createdAt);
   if(recovery&&!incomeAfterIncident(receivedAsset,{createdAt}))throw new Error('Revisa la hora del equipo: el ingreso debe registrarse después de la novedad del activo.');
   const row=prepareWarehouseMovement({id:crypto.randomUUID(),kind:view,recordedBy:actor.document,recordedByName:actor.name,shiftKeeperId:keeper.id,shiftKeeperDocument:keeper.documento,shiftKeeperName:keeper.nombre,itemId:selected.id,quantity,fechaISO:date,assetId,...(consumingChain?{equipmentAssetId}:{}),personId:f.personId.value,destination:f.destination.value,loanId:loan?.id||incomeLoan?.id||'',sourceLoanId:view==='transfer_out'?f.sourceLoanId.value:'',incomeType:view==='income'?f.incomeType.value:'',...(view==='income'&&selected.isFixedAsset&&!creating?{assetAvailabilityVersion:1}:{}),...(receivedState?{receivedState}:{}),notes:f.notes.value.trim(),createdAt,...operationTime,...(creating?{newAsset:newWarehouseAsset()}:{})},selected,today(),sourceLoan);
   if(view==='transfer_out'&&!confirm('¿Enviar '+quantity+' '+selected.name+' a Plaza Blending? Al sincronizar se descontará en '+name+' y se registrará el ingreso en Plaza.'))return;
   updateRevision++;savingMovement=true;form.inert=true;find('[type=submit]').disabled=true;
   await store.queue(active.user.document,row,()=>sessionPolicy.requireActive(active.token));
   if(session!==active)return;
   snapshot={...snapshot,pending:[...pending(),row]};
   selectedReturnId='';if(returning)find('#warehouseReturnSearch').value='';
   resetMovementForm(today());
   tell('GUARDADO EN ESTE EQUIPO · PENDIENTE DE SINCRONIZAR.');
   if(navigator.onLine)void synchronize();
  }catch(error){if(session===active)tell(error.message);}
  finally{savingMovement=false;form.inert=false;if(session===active)paintWarehouse();}
 };
 find('[data-excel]').onclick=()=>window.SKDownloadTableExcel?.(exportRows,(view==='assetDirectory'?'Activos_fijos_':view==='openingHistory'?'Saldos_de_apertura_':'Bodega_')+(name.replace(/ /g,'_')+'_')+today()+'.xlsx',false,(view==='assetDirectory'?'ACTIVOS FIJOS · ':'')+headingText);
 find('[data-pdf]').onclick=()=>{
  const target=window.open('','_blank');if(!target){tell('Permite la ventana de impresión para guardar el PDF.');return;}
  target.document.title=headingText;const style=target.document.createElement('style');style.textContent='@page{size:A4 landscape;margin:12mm}body{font:12px sans-serif}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:6px}thead{display:table-header-group}';target.document.head.append(style);
  if(view==='assetDirectory')style.textContent+='table{font-size:9px;table-layout:fixed}th,td{padding:3px;overflow-wrap:anywhere}th:first-child{width:4%}th:nth-child(9){width:14%}th:nth-child(11){width:12%}th:last-child{width:17%}td:last-child{white-space:pre-wrap}';
  const heading=target.document.createElement('h1');heading.textContent=(view==='assetDirectory'?'ACTIVOS FIJOS · ':view==='openingHistory'?'SALDOS DE APERTURA · ':'')+headingText;const table=target.document.createElement('table');
  exportRows.forEach((values,index)=>{const tr=(index?table.tBodies[0]||table.createTBody():table.createTHead()).insertRow();values.forEach((value,column)=>{
   const cell=index?tr.insertCell():target.document.createElement('th');
   if(index&&view==='stock'&&exportRows[0][column]==='FICHA')cell.append(window.SKInventoryReference.link(value,values[0]));
   else cell.textContent=value;
   if(!index)tr.append(cell);
  });});target.document.body.append(heading,table);target.print();
 };
 window.SKProductionWarehouse={prepareUpdate,get updateRevision(){return updateRevision},get updateBusy(){return warehouseDirty||savingMovement||Boolean(activeSync)},permits,roles,canEditMovementTime,paintNavigation,leaveCurrent,get module(){return module},get snapshot(){return snapshot},async open(){await load();choose('')},choose,sync:synchronize,syncSummary,paintHeader,close(){assetPicker.close();account='';snapshot={};module='';warehouseDirty=false;warehouseSyncFailed=false;panel.hidden=true;home.hidden=true;mechanics.hidden=true;},resume(){if(session&&permits(session.user,'warehouse'))void synchronize()}};
 byId('sync').addEventListener('click',event=>{if(module==='warehouse'){event.stopImmediatePropagation();void synchronize();}},true);
 window.addEventListener('online',()=>{if(module==='warehouse')void synchronize()});
 timer=setInterval(()=>{if(module==='warehouse'&&!document.hidden)void synchronize()},300000);
 setView('home');
})();
