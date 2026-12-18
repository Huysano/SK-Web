const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const vm=require('node:vm');
const source=readFileSync('backend/apps-script/Code.gs','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const stamp='2026-10-10T18:00:00.000Z',repairAt='2026-10-01T14:25:36.000Z';
const item={id:'fixed',name:'Pulidora',isFixedAsset:true,allowLoan:true,active:true,unit:'Unidad'};
const baseAsset={id:'asset',clase:'Pulidora',numeroClase:'7',serial:'SN-FICTICIO',marcaActual:'AAA',mina:'Sandra K',estado:'Operativo/a',disponibleEntrega:'Sí',ubicacion:'Bodega de Superficie',createdAt:'2026-09-01T12:00:00Z',updatedAt:'2026-09-01T12:00:00Z'};
function runtime(seed={}){
 const centralName='sk-web-central.json';
 const files=new Map([[centralName,{schema:6,updatedAt:'2026-10-01T00:00:00Z',personal:[
  {id:'keeper',documento:'100',nombre:'Bodeguera Ficticia',active:true},
  {id:'receiver',documento:'200',nombre:'Receptor Ficticio',area:'Desarrollo',active:true}
 ],inventoryCriteria:[plain(item)],assets:[plain(baseAsset)],blendingIncomes:[],blendingDeliveries:[],novelties:[],...plain(seed)}]]);
 const keys=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:'2020-01-01T00:00:00Z'})]]);
 let held=false,fail='';
 const lock={waitLock(){assert.equal(held,false);held=true},releaseLock(){held=false},hasLock:()=>held};
 const file=id=>({getId:()=>id,getName:()=>id,getBlob:()=>({getDataAsString:()=>JSON.stringify(files.get(id))}),setContent:body=>{if(fail===id){fail='';throw Error('Drive fixture failure')}files.set(id,JSON.parse(body))}});
 const c=vm.createContext({console,Date,Map,Set,LockService:{getScriptLock:()=>lock},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>keys.get(key)||null,setProperty:(key,value)=>keys.set(key,value),deleteProperty:key=>keys.delete(key),getProperties:()=>Object.fromEntries(keys)})},
  Utilities:{getUuid:randomUUID,formatDate:date=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(date)},
  MimeType:{PLAIN_TEXT:'text/plain'},CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
  DriveApp:{getFileById:file,getFilesByName:id=>{let exists=files.has(id);return{hasNext:()=>exists,next:()=>{exists=false;return file(id)}}},createFile:(id,body)=>{files.set(id,JSON.parse(body));return file(id)}}});
 vm.runInContext(source,c);
 Object.assign(c,{findFile_:()=>centralName,completePendingAssetMarks_:()=>false,json_:plain,
  verifyProductionToken_:()=>({document:'100',personId:'keeper',role:'warehouse',roles:['warehouse']}),
  verifyToken_:()=>({document:'100',role:'plaza_operator'})});
 const targets=vm.runInContext('[PROD_,...SATELLITES_]',c);
 const target=id=>targets.find(row=>row.id===id);
 return {c,files,target,fail:id=>{fail=id},get central(){return files.get(centralName)},
  book:id=>files.get(target(id).file),
  sync:(id,requests=[],extra={})=>c.productionWarehouseSync_({token:'fixture',shiftMovements:requests,...extra},target(id)),
  plaza:(data={},extra={})=>c.plazaSync_({token:'fixture',syncProtocol:'plaza-receipts-v1',data,...extra})};
}
const movement=(kind,extra={})=>({id:randomUUID(),kind,itemId:item.id,assetId:'asset',quantity:1,fechaISO:'2026-10-10',createdAt:stamp,personId:'receiver',recordedBy:'100',shiftKeeperId:'keeper',destination:'Frente ficticio',...extra});
const plazaIncome=(extra={})=>({id:randomUUID(),assetId:'asset',itemId:item.id,quantity:1,broughtById:'receiver',broughtByName:'Receptor Ficticio',broughtByDocument:'200',createdAt:stamp,updatedAt:stamp,syncState:'pending',assetAvailabilityVersion:1,...extra});
const plazaDelivery=(extra={})=>({id:randomUUID(),assetId:'asset',itemId:item.id,quantity:1,recipientId:'receiver',recipientName:'Receptor Ficticio',deliveryType:'ASIGNACIÓN',destination:'Socavón',createdAt:stamp,updatedAt:stamp,syncState:'pending',...extra});
const accepted=(response,series='receipts')=>assert.equal(response[series][0].status,'accepted',response[series][0].error);
function lostAfterLoan(r,location='Extraviado'){
 Object.assign(r.central.assets[0],{estado:'Extraviado',ubicacion:location,disponibleEntrega:'No',fechaNovedad:'2026-10-05',horaNovedad:'10:00:00',descripcionNovedad:'Extravío',currentNoveltyId:'loss',updatedAt:'2026-10-05T15:00:00Z'});
 r.central.novelties.push({id:'loss',assetId:'asset',descripcion:'Extravío',estado:'Extraviado',fechaNovedad:'2026-10-05',horaNovedad:'10:00:00',createdAt:'2026-10-05T15:00:00Z'});
}

test('las cinco bodegas consultan los mismos activos y solo dan salida a los de su ubicación actual',()=>{
 const scopes=['plaza','production','desmin','obras','selectivos'];
 const ids=rows=>rows.map(row=>row.id).sort();
 for(const scope of scopes){
  const r=runtime();
  r.central.assets=[...scopes,'sin-ubicacion'].map((id,i)=>({
   ...baseAsset,id,serial:'SN-'+i,numeroClase:i<scopes.length?String(i+1):'',marcaActual:'',
   mina:'Providencia',areaInicial:id==='production'?'Plaza Blending':'Producción',minaActual:'Sandra K',
   ubicacion:id==='plaza'?'Plaza Blending':r.target(id)?.location||''
  }));
  const expected=ids(r.central.assets);
  if(scope==='plaza')assert.deepEqual(ids(r.plaza().data.assets),expected);
  else{
   const {catalog}=r.sync(scope);
   assert.deepEqual(ids(catalog.assetDirectory),expected,scope);
   assert.deepEqual(ids(catalog.assets.filter(row=>row.inWarehouse&&row.canIssue)),[scope],scope);
  }
  for(const assetId of expected){
   const receipt=scope==='plaza'
    ?r.plaza({blendingDeliveries:[plazaDelivery({assetId})]}).acknowledgements.blendingDeliveries[0]
    :r.sync(scope,[movement('delivery',{assetId})]).receipts[0];
   assert.equal(receipt.status,assetId===scope?'accepted':'rejected',scope+' / '+assetId);
  }
 }
});

for(const scope of ['production','desmin','obras','selectivos']){
 test(scope+': el directorio global incluye bajas y clases inactivas sin convertirlas en existencia',()=>{
  const r=runtime();
  r.central.inventoryCriteria.push({id:'inactive',name:'Clase fuera de servicio',isFixedAsset:true,active:false});
  r.central.assets=[{...baseAsset,ubicacion:r.target(scope).location},
   {...baseAsset,id:'retired',estado:'Dado de baja',ubicacion:'Desechado/a'},
   {...baseAsset,id:'lost',estado:'Extraviado',ubicacion:'Extraviado'},
   {...baseAsset,id:'repair',estado:'En reparación',ubicacion:'Segovia'},
   {...baseAsset,id:'outside',ubicacion:'Socavón'},
   {...baseAsset,id:'inactive-class',clase:'Clase fuera de servicio'},
   {...baseAsset,id:'no-criterion',clase:'Clase sin criterio'},
   {...baseAsset,id:'deleted',deleted:true}];
  const before=plain(r.central),snapshot=r.sync(scope);
  assert.equal(snapshot.capabilities.assetDirectoryV1,true);
  assert.deepEqual(snapshot.catalog.assetDirectory.map(row=>row.id),['asset','retired','lost','repair','outside','inactive-class','no-criterion']);
  assert.equal(snapshot.balances.find(row=>row.itemId==='fixed').quantity,1);
  assert.equal(snapshot.catalog.assetDirectory.find(row=>row.id==='retired').ubicacion,'Desechado/a');
  assert.equal(snapshot.catalog.assetDirectory.find(row=>row.id==='outside').ubicacion,'Socavón');
  assert.deepEqual(r.central,before,'consultar no modifica activos ni movimientos');
  for(const assetId of ['retired','lost','repair','outside','inactive-class','no-criterion']){
   const result=r.sync(scope,[movement('delivery',{assetId})]);assert.equal(result.receipts[0].status,'rejected',assetId);
  }
  assert.equal(r.sync(scope,[],{catalogRevision:snapshot.catalogRevision}).catalog,undefined);
 });

 test(scope+': pérdida local se recibe con estado, cierra su préstamo real y permite ingreso→entrega offline',()=>{
  const r=runtime();r.central.assets[0].ubicacion=r.target(scope).location;
  const loan=movement('loan',{createdAt:'2026-10-03T12:00:00Z'});accepted(r.sync(scope,[loan]));lostAfterLoan(r);
  const pending=movement('income',{assetAvailabilityVersion:1,loanId:loan.id,receivedState:'Operativo/a'});
  assert.equal(r.sync(scope,[{...pending,id:randomUUID(),receivedState:undefined}]).receipts[0].status,'rejected');
  assert.equal(r.sync(scope,[{...pending,id:randomUUID(),loanId:'unrelated-loan'}]).receipts[0].status,'rejected');
  assert.equal(r.sync(scope,[movement('return',{loanId:loan.id})]).receipts[0].status,'rejected');
  const out=movement('delivery',{createdAt:'2026-10-10T18:01:00Z'}),result=r.sync(scope,[pending,out]);
  assert.deepEqual(result.receipts.map(row=>row.status),['accepted','accepted'],JSON.stringify(result.receipts));
  const saved=r.book(scope).warehouseMovements.find(row=>row.id===pending.id);
  assert.equal(saved.kind,'income');assert.equal(saved.loanId,loan.id);assert.equal(saved.recoveredLoss,true);
  assert.equal(saved.receivedState,'Operativo/a');assert.equal(saved.requestSignature,JSON.stringify(pending));
  assert.equal(r.central.assets[0].estado,'Operativo/a');
  assert.equal(r.central.assets[0].nombreResponsable,'Receptor Ficticio');
  assert.equal(r.central.assets[0].documentoResponsable,'200');
  assert.equal(r.central.assets[0].asignadaId,'receiver');
  assert.equal(r.sync(scope,[pending]).receipts[0].status,'already-applied');
  assert.equal(r.book(scope).warehouseMovements.filter(row=>row.id===pending.id).length,1);
  assert.equal(r.sync(scope,[movement('return',{loanId:loan.id})]).receipts[0].status,'rejected');
 });
}

test('los campos del directorio conservan identidad por mina y responsable aunque Personal esté inactivo',()=>{
 const r=runtime({assets:[{...baseAsset,mina:'Providencia',minaOrigen:'El Silencio',marcaActual:'',nuevaMarca:'P-AA',marcaAnterior:'',marcaPrevia:'LEGACY',fabricante:'',marcaComercial:'Fabricante de prueba',asignadaId:'historic',nombreResponsable:'',documentoResponsable:'',areaAsignada:''}]});
 r.central.personal.push({id:'historic',nombre:'Responsable histórico',documento:'300',area:'Área antigua',active:false});
 const row=r.sync('obras').catalog.assetDirectory[0];
 assert.equal(row.marcaActual,'P-AA');assert.equal(row.marcaAnterior,'LEGACY');assert.equal(row.fabricante,'Fabricante de prueba');
 assert.equal(row.mina,'Providencia');assert.equal(row.minaOrigen,'El Silencio');
 assert.equal(row.nombreResponsable,'Responsable histórico');assert.equal(row.documentoResponsable,'300');assert.equal(row.areaAsignada,'Área antigua');
});

test('Plaza fuerza una sola descarga inicial de flags y después respeta notModified',()=>{
 const r=runtime({assets:[{...baseAsset,estado:'Dada de baja',ubicacion:'Desechado/a'}]});
 const first=r.plaza({}, {since:r.central.updatedAt});
 assert.equal(first.notModified,undefined);assert.equal(first.capabilities.assetAvailabilityV1,true);
 assert.equal(first.data.assets.length,1);assert.equal(first.data.assets[0].requiresWarehouseIncome,false);
 assert.equal(r.plaza({}, {since:r.central.updatedAt,assetAvailabilityVersion:1}).notModified,true);
});

test('un préstamo receptor no muestra responsable antiguo si falta evidencia; el movimiento confirmado sí viaja a todas las consultas',()=>{
 const r=runtime({assets:[{...baseAsset,ubicacion:'Obras Civiles · Frente ficticio',nombreResponsable:'Responsable anterior de Plaza',documentoResponsable:'999',asignadaId:'receiver',areaAsignada:'Área antigua'}]});
 assert.equal(r.sync('desmin').catalog.assetDirectory[0].nombreResponsable,'');
 r.central.assets[0].ubicacion='Bodega Obras Civiles';
 const out=movement('loan');accepted(r.sync('obras',[out]));
 const other=r.sync('selectivos').catalog.assetDirectory[0];
 assert.equal(other.nombreResponsable,'Receptor Ficticio');assert.equal(other.documentoResponsable,'200');assert.equal(other.areaAsignada,'Desarrollo');
 assert.equal(r.central.assets[0].warehouseLastMovement.id,out.id);
});

test('reparado con ubicación de bodega sigue bloqueado hasta ingreso de Plaza; la consulta no lo libera',()=>{
 const r=runtime({assets:[{...baseAsset,ubicacion:'Bodega Obras Civiles',fechaNovedad:'2026-10-02',horaNovedad:'09:00',descripcionNovedad:'Reparado/a'}],novelties:[
  {id:'repair',assetId:'asset',estado:'En reparación',descripcion:'Reparación',createdAt:repairAt},
  {id:'fixed',assetId:'asset',estado:'Operativo/a',descripcion:'Reparado/a',createdAt:'2026-10-02T14:00:00Z'}
 ]});
 const row=r.sync('obras').catalog.assets[0];
 assert.equal(row.requiresWarehouseIncome,true);assert.equal(row.warehouseIncomeReason,'repair');assert.equal(row.canIssue,false);
 assert.equal(row.repairStartedAt,repairAt);
 for(const kind of ['delivery','loan'])assert.equal(r.sync('obras',[movement(kind,{requiresWarehouseIncome:false,warehouseReceipt:{at:'2099-01-01',warehouseId:'obras'}})]).receipts[0].status,'rejected');
 const attempt=r.sync('obras',[movement('income',{assetAvailabilityVersion:1,receivedState:'Operativo/a'})]);
 assert.equal(attempt.receipts[0].status,'rejected');assert.match(attempt.receipts[0].error,/Plaza Blending/);
});

for(const state of ['Operativo/a','Averiado/a']){
 test('Plaza recibe regreso de reparación '+state+'; termina el contador y conserva bloqueo si averiado',()=>{
  const r=runtime({assets:[{...baseAsset,estado:'En reparación',ubicacion:'Segovia',updatedAt:'2026-10-09T12:00:00Z'}],blendingDeliveries:[
   {id:'repair-exit',assetId:'asset',itemId:'fixed',quantity:1,exitKind:'mine',deliveryType:'SALIDA A REPARACIÓN',destination:'Segovia',createdAt:repairAt}
  ]});
  const first=r.plaza().data.assets[0];assert.equal(first.repairStartedAt,repairAt);assert.equal(first.warehouseIncomeReason,'repair');
  for(const receivedState of [undefined,'','En reparación','Operativo']){
   const result=r.plaza({blendingIncomes:[plazaIncome({receivedState})]});
   assert.equal(result.acknowledgements.blendingIncomes[0].status,'rejected');
  }
  const incoming=plazaIncome({receivedState:state}),result=r.plaza({blendingIncomes:[incoming]});
  accepted(result.acknowledgements,'blendingIncomes');
  assert.equal(result.data.assets[0].estado,state);assert.equal(result.data.assets[0].requiresWarehouseIncome,false);assert.equal(result.data.assets[0].repairStartedAt,'');
  assert.equal(r.central.assets[0].warehouseReceipt.state,state);
  const outgoing=r.plaza({blendingDeliveries:[plazaDelivery({createdAt:'2026-10-10T18:01:00Z'})]});
  assert.equal(outgoing.acknowledgements.blendingDeliveries[0].status,state==='Operativo/a'?'accepted':'rejected');
  assert.equal(r.plaza({blendingIncomes:[incoming]}).acknowledgements.blendingIncomes[0].status,'already-applied');
 });
}

test('las salidas fuera de mina vuelven por Plaza; minaOrigen por sí sola no bloquea una compra nueva',()=>{
 const r=runtime({assets:[{...baseAsset,ubicacion:'Mina Providencia'}],blendingDeliveries:[{id:'mine-exit',assetId:'asset',itemId:'fixed',quantity:1,exitKind:'mine',deliveryType:'TRASLADO',destination:'Mina Providencia',createdAt:repairAt}]});
 assert.equal(r.sync('desmin').catalog.assets[0].warehouseIncomeReason,'external');
 const input=movement('income',{assetAvailabilityVersion:1});
 assert.equal(r.sync('desmin',[input]).receipts[0].status,'rejected');
 const legacy={...input,id:randomUUID()};delete legacy.assetAvailabilityVersion;
 accepted(r.sync('desmin',[legacy]));
 assert.equal(r.sync('desmin').catalog.assets[0].canIssue,false,'una cola antigua no inventa la recepción de Plaza');
 const fresh=runtime({assets:[{...baseAsset,ubicacion:'Proveedor',minaOrigen:'Providencia'}]});
 accepted(fresh.sync('desmin',[movement('income',{assetAvailabilityVersion:1})]));
});

test('Plaza recupera un préstamo extraviado por ingreso ligado y rechaza una segunda devolución',()=>{
 const loan={id:'plaza-loan',assetId:'asset',itemId:'fixed',quantity:1,deliveryType:'PRÉSTAMO',recipientId:'receiver',destination:'Socavón',createdAt:'2026-10-03T12:00:00Z'};
 const r=runtime({blendingDeliveries:[loan]});lostAfterLoan(r);
 const row=plazaIncome({receivedState:'Averiado/a'}),result=r.plaza({blendingIncomes:[row]});
 accepted(result.acknowledgements,'blendingIncomes');
 const saved=r.central.blendingIncomes[0];assert.equal(saved.loanId,loan.id);assert.equal(saved.recoveredLoss,true);assert.equal(saved.receivedState,'Averiado/a');
 assert.equal(r.plaza({blendingIncomes:[row]}).acknowledgements.blendingIncomes[0].status,'already-applied');
 assert.throws(()=>r.c.applyPlazaLoanReturn_({loanId:loan.id,assetId:'asset',itemId:'fixed',quantity:1},r.central.assets[0],r.central.blendingDeliveries,r.central,{document:'100'}),/ya fue devuelto/);
});

test('segundos de la novedad se respetan; no se inventa inicio por updatedAt y se ignoran eventos rechazados',()=>{
 const r=runtime();
 const cloud={novelties:[{assetId:'asset',estado:'En reparación',descripcion:'Reparación',fechaNovedad:'2026-10-01',horaNovedad:'09:25:36',createdAt:'2026-10-09T10:00Z'}]};
 const policy=r.c.warehouseAssetIngressPolicy_(cloud);
 assert.equal(policy({...baseAsset,estado:'En reparación'}).repairStartedAt,repairAt);
 assert.equal(policy({...baseAsset,estado:'En reparación'}).warehouseIncomeRequiredAt,repairAt);
 assert.equal(r.c.warehouseAssetIngressPolicy_({})({...baseAsset,estado:'En reparación',updatedAt:stamp}).repairStartedAt,'');
 const ignored=r.c.warehouseAssetIngressPolicy_({novelties:[...cloud.novelties.map(row=>({...row,syncRejected:true}))]});
 assert.equal(ignored(baseAsset).requiresWarehouseIncome,false);
});

test('el puente durable recupera el perfil de pérdida y la recepción una sola vez tras fallo de Drive',()=>{
 const r=runtime();lostAfterLoan(r);
 const row=movement('income',{assetAvailabilityVersion:1,receivedState:'Operativo/a'});
 r.fail('sk-web-central.json');assert.throws(()=>r.sync('selectivos',[row]),/Drive fixture/);
 assert.equal(r.book('selectivos').warehouseMovements[0].bridgePending,true);
 assert.equal(r.sync('selectivos',[row]).receipts[0].status,'already-applied');
 assert.equal(r.central.assets[0].estado,'Operativo/a');assert.equal(r.central.assets[0].descripcionNovedad,'Ingreso a bodega · Recuperado tras extravío');
 assert.equal(r.central.assets[0].warehouseReceipt.movementId,row.id);
 assert.equal(r.book('selectivos').warehouseMovements.length,1);
});

test('actualizar una ficha no puede falsificar la recepción durable ni las fechas calculadas',()=>{
 const receipt={warehouseId:'plaza',movementId:'real-receipt',at:'2026-09-01T12:00:00Z',state:'Operativo/a'};
 const r=runtime({assets:[{...baseAsset,warehouseReceipt:receipt,estado:'Operativo/a',ubicacion:'Bodega de Superficie'}],novelties:[{id:'repair',assetId:'asset',estado:'En reparación',descripcion:'Reparación',createdAt:repairAt}]});
 const edited={...r.central.assets[0],warehouseReceipt:{warehouseId:'plaza',at:'2099-01-01T00:00:00Z'},requiresWarehouseIncome:false,warehouseIncomeRequiredAt:'',warehouseIncomeReason:'',repairStartedAt:stamp,modelo:'CORREGIDO',updatedAt:stamp,syncState:'pending'};
 r.c.adminSyncAuthorized_({assets:[edited]},'',{role:'owner',username:'fixture'});
 assert.deepEqual(r.central.assets[0].warehouseReceipt,receipt);
 assert.equal(r.central.assets[0].requiresWarehouseIncome,undefined);assert.equal(r.central.assets[0].repairStartedAt,undefined);
 assert.equal(r.plaza().data.assets[0].requiresWarehouseIncome,true);
 const outgoing=r.plaza({assets:[{...edited,updatedAt:'2099-01-01T00:00:00Z'}],blendingDeliveries:[plazaDelivery()]});
 assert.equal(outgoing.acknowledgements.blendingDeliveries[0].status,'rejected');
});

test('un ingreso legacy para reparación conserva firma y estado; su reintento no depende del contrato nuevo',()=>{
 const r=runtime({assets:[{...baseAsset,ubicacion:'Proveedor'}]});
 const old=movement('income',{incomeType:'REPARACIÓN'});
 accepted(r.sync('production',[old]));
 assert.equal(r.central.assets[0].estado,'En reparación');assert.equal(r.book('production').warehouseMovements[0].requestSignature,JSON.stringify(old));
 assert.equal(r.sync('production',[old]).receipts[0].status,'already-applied');
 assert.equal(r.sync('production',[{...old,id:randomUUID(),assetAvailabilityVersion:1}]).receipts[0].status,'rejected');
});

for(const scope of ['production','desmin','obras','selectivos']){
 for(const state of ['Averiado/a','En reparación']){
  test(scope+': reintegro local '+state+' conserva el bloqueo y permite enviarlo a Plaza',()=>{
   const r=runtime();r.central.assets[0].ubicacion=r.target(scope).location;
   const loan=movement('loan',{createdAt:'2026-10-03T12:00:00Z'});accepted(r.sync(scope,[loan]));
   Object.assign(r.central.assets[0],{estado:state,disponibleEntrega:'No',descripcionNovedad:'Reparación',fechaNovedad:'2026-10-05',horaNovedad:'10:00:00'});
   const before=r.sync(scope).catalog.assets[0];
   assert.equal(before.requiresWarehouseIncome,true);assert.equal(before.warehouseRequiresPlazaReturn,false);
   const back=movement('return',{loanId:loan.id}),result=r.sync(scope,[back]);accepted(result);
   const asset=result.catalog.assets[0];
   assert.equal(asset.inWarehouse,true);assert.equal(asset.canIssue,false);assert.equal(asset.requiresWarehouseIncome,true);assert.equal(asset.estado,state);
   assert.equal(r.sync(scope,[back]).receipts[0].status,'already-applied');
   const attempts=r.sync(scope,[movement('delivery'),movement('loan'),movement('transfer_out')]);
   assert.deepEqual(attempts.receipts.map(row=>row.status),['rejected','rejected','accepted'],JSON.stringify(attempts.receipts));
   assert.equal(r.central.assets[0].ubicacion,'Bodega de Superficie');assert.equal(r.central.assets[0].estado,state);
   assert.equal(r.book(scope).warehouseMovements.filter(row=>row.kind==='return'&&row.loanId===loan.id).length,1);
  });
 }
 test(scope+': un regreso real de fuera de mina no puede disfrazarse de reintegro local',()=>{
  for(const deliveryType of ['SALIDA A REPARACIÓN','TRASLADO']){
   const r=runtime();r.central.assets[0].ubicacion=r.target(scope).location;
   const loan=movement('loan',{createdAt:'2026-10-03T12:00:00Z'});accepted(r.sync(scope,[loan]));
   r.central.blendingDeliveries.push({id:'real-mine-exit',assetId:'asset',itemId:'fixed',quantity:1,exitKind:'mine',deliveryType,destination:'Segovia',createdAt:'2026-10-05T15:00:00Z'});
   Object.assign(r.central.assets[0],{estado:deliveryType==='SALIDA A REPARACIÓN'?'En reparación':'Averiado/a',ubicacion:'Segovia',disponibleEntrega:'No'});
   assert.equal(r.sync(scope).catalog.assets[0].warehouseRequiresPlazaReturn,true);
   const result=r.sync(scope,[movement('return',{loanId:loan.id,warehouseRequiresPlazaReturn:false})]);
   assert.equal(result.receipts[0].status,'rejected');assert.match(result.receipts[0].error,/Plaza Blending/);
   assert.equal(r.central.assets[0].ubicacion,'Segovia');
  }
 });
 test(scope+': Plaza no cierra por ingreso un préstamo ya importado por esa receptora',()=>{
  const loan={id:'imported-loan',assetId:'asset',itemId:'fixed',quantity:1,deliveryType:'PRÉSTAMO',destination:'Destino previo',createdAt:'2026-10-03T12:00:00Z'};
  const r=runtime({blendingDeliveries:[loan]});lostAfterLoan(r);
  r.files.set(r.target(scope).file,{warehouseRevision:1,warehouseMovements:[{id:'plaza-'+loan.id,revision:1,kind:'transfer_in',sourceDeliveryId:loan.id,assetId:'asset',itemId:'fixed',quantity:1,delta:1,status:'synced',createdAt:'2026-10-03T12:00:00Z'}]});
  const result=r.plaza({blendingIncomes:[plazaIncome({receivedState:'Operativo/a'})]});
  assert.equal(result.acknowledgements.blendingIncomes[0].status,'rejected');
  assert.match(result.acknowledgements.blendingIncomes[0].error,new RegExp(r.target(scope).label));
  assert.equal(r.central.blendingIncomes.length,0);assert.equal(r.central.assets[0].estado,'Extraviado');
 });
}
