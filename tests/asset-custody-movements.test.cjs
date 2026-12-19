const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const source=readFileSync(join(__dirname,'../backend/apps-script/Code.gs'),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
const at=n=>new Date(Date.UTC(2025,9,15,14,n)).toISOString();
const identity={mina:'Providencia',minaOrigen:'Providencia',areaInicial:'Selectivos'};
const base={...identity,id:'equipo',clase:'Motosierra',serial:'AF-123',numeroClase:'7',criteriaId:'ci',
  estado:'Operativo/a',ubicacion:'Socavón',minaActual:'Sandra K',areaActual:'Selectivos',createdAt:at(0)};
const move=(n,fields={})=>({id:'movimiento-prueba-'+n,itemId:'ci',assetId:'equipo',quantity:1,createdAt:at(n),syncState:'pending',...fields});
const receipt=(n,fields={})=>move(n,{assetAvailabilityVersion:1,receivedState:'Operativo/a',paraReparacion:false,...fields});
const delivery=(n,fields={})=>move(n,{recipientId:'p',deliveryType:'ENTREGA',...fields});
const mine=(n,destinationMine,deliveryType)=>move(n,{exitKind:'mine',destinationMine,deliveryType});
function checkAsset(asset,areaActual,ubicacion,minaActual='Sandra K'){
  for(const [key,value] of Object.entries({...identity,areaActual,ubicacion,minaActual}))assert.equal(asset[key],value,key);
}
// Solo Drive, las credenciales y el reloj de Apps Script son simulados.
function service(asset=base,clase=asset?.clase){
  let db={assets:asset?[clone(asset)]:[],inventoryCriteria:[{id:'ci',name:clase,isFixedAsset:true,allowLoan:true}],
    personal:[{id:'p',documento:'123',nombre:'Recibe',area:'Otra área'}]};
  let failBridgeConfirmation=false;
  const books=new Map(),settings=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:''})]]);
  const lock={waitLock(){},releaseLock(){},hasLock(){return true}};
  const ctx=vm.createContext({
    LockService:{getScriptLock:()=>lock},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>settings.get(k),setProperty:(k,v)=>settings.set(k,v),deleteProperty:k=>settings.delete(k)})},
    Utilities:{formatDate:d=>d.toISOString().slice(0,10)}
  });
  vm.runInContext(source,ctx);
  Object.assign(ctx,{
    json_:clone,findFile_:()=> 'file',readFile_:()=>clone(db),writeFile_:(_,next)=>{db=clone(next)},
    verifyToken_:()=>({role:'plaza_operator',document:'123'}),
    verifyProductionToken_:()=>({role:'warehouse',document:'123',personId:'p'}),
    productionDataFile_:target=>books.has(target.id)?target.id:null,
    productionReadData_:(_,target)=>clone(books.get(target.id)||{}),
    productionSaveData_:(_,data,target)=>{
      if(failBridgeConfirmation&&data.warehouseMovements?.some(row=>row.equipmentAssetId&&!row.bridgePending)){failBridgeConfirmation=false;throw new Error('Interrupción de Drive');}
      books.set(target.id,clone(data));return target.id}
  });
  const plaza=(data,options={})=>ctx.plazaSync_({data:clone(data),...options});
  const warehouse=(id,...requests)=>ctx.productionWarehouseSync_({shiftMovements:requests.map(row=>({
    fechaISO:'2025-10-15',shiftKeeperId:'p',recordedBy:'123',personId:'p',...row
  }))},ctx.satelliteWarehouse_(id)||undefined);
  const consume=(id,request)=>ctx.productionWarehouseSync_({chainMovements:[request]},ctx.satelliteWarehouse_(id)||undefined);
  return {plaza,warehouse,consume,interruptConfirmation:()=>{failBridgeConfirmation=true},get db(){return db},get asset(){return db.assets[0]},
    income:row=>plaza({blendingIncomes:[row]}),exit:row=>plaza({blendingDeliveries:[row]}),
    history:()=>ctx.createAssetHistory().timeline(db,'equipo')};
}

test('Alta por traslado y salida sin conexión mantienen la propiedad y secuencia de Providencia',()=>{
  const s=service(null,'YT');
  const asset={...base,clase:'YT',mina:'Sandra K',tipoIngresoInicial:'TRASLADO',incomeMarking:true,markingPolicy:'letters-v1',
    markStatus:'pending',registeredFrom:'plaza-income',createdAt:at(1),syncState:'pending'};
  const data={assets:[asset],blendingIncomes:[receipt(1,{incomeType:'TRASLADO',originMine:'Providencia'})],
    blendingDeliveries:[mine(2,'El Silencio','TRASLADO')]};
  const result=s.plaza(data,{syncProtocol:'plaza-receipts-v1'});
  for(const receipt of Object.values(result.acknowledgements).flat())assert.equal(receipt.status,'accepted',receipt.error);
  checkAsset(s.asset,'','Mina El Silencio','El Silencio');
  assert.match(s.asset.marcaActual,/^P-[A-Z]{2}$/);
  assert.equal(s.db.blendingIncomes[0].areaActual,'Plaza Blending');
  assert.equal(s.db.blendingDeliveries[0].ownerMineBefore,'Providencia');
  s.plaza(data,{syncProtocol:'plaza-receipts-v1'});
  assert.equal(s.history().length,2);
  s.income(receipt(3,{incomeType:'TRASLADO',originMine:'El Silencio'}));
  checkAsset(s.asset,'Plaza Blending','Bodega de Superficie');
  assert.throws(()=>s.exit(mine(4,'El Silencio','RETORNO')),/Providencia/);
  s.exit(mine(4,'Providencia','RETORNO'));
  checkAsset(s.asset,'','Mina Providencia','Providencia');
});

test('Motosierra para reparación, salida a Segovia, regreso operativo y entrega a otra área',()=>{
  const s=service();
  s.income(move(1,{paraReparacion:true,assetAvailabilityVersion:1}));
  checkAsset(s.asset,'Plaza Blending','Bodega de Superficie');
  assert.equal(s.db.blendingIncomes[0].receivedState,'En reparación');
  assert.equal(s.asset.disponibleEntrega,'No');
  assert.throws(()=>s.exit(delivery(2,{areaActual:'DESMIN'})),/impide la salida/);
  s.exit(mine(3,'Segovia','SALIDA A REPARACIÓN'));
  checkAsset(s.asset,'','Segovia','Segovia');
  assert.throws(()=>s.income(move(4,{assetAvailabilityVersion:1,paraReparacion:false})),/estado/);
  const arrival=s.income(receipt(4)).data.assets[0];
  checkAsset(arrival,'Plaza Blending','Bodega de Superficie');
  assert.equal(arrival.requiresWarehouseIncome,false);
  assert.equal(arrival.disponibleEntrega,'Sí');
  assert.throws(()=>s.exit(delivery(5,{areaActual:'Otra área'})),/área de destino/);
  s.exit(delivery(6,{minaActual:'Providencia',areaActual:'Obras Civiles'}));
  checkAsset(s.asset,'Sostenimiento','Operación');
  assert.deepEqual(Array.from(s.history(),event=>[event.raw.minaActual,event.raw.areaActual]),[
    ['Sandra K','Sostenimiento'],['Sandra K','Plaza Blending'],['Segovia',''],['Sandra K','Plaza Blending']
  ]);
});

test('La numeración automática usa la mina del alta aunque la ficha antigua haya llegado con Sandra K',()=>{
  const s=service({...base,id:'previo',clase:'YT',serial:'AF-000',numeroClase:'97'});
  const asset={...base,clase:'YT',mina:'Sandra K',minaOrigen:'',classNumberPolicy:'auto-v1',syncState:'pending'};
  s.plaza({assets:[asset],blendingIncomes:[receipt(1,{incomeType:'TRASLADO',originMine:'Providencia'})]});
  const registered=s.db.assets.find(a=>a.id===asset.id);
  checkAsset(registered,'Plaza Blending','Bodega de Superficie');
  assert.equal(registered.numeroClase,'98');
  s.plaza({assets:[{...registered,mina:'Carla',minaOrigen:'Carla',areaInicial:'DESMIN',syncState:'pending'}],
    blendingDeliveries:[delivery(2,{areaActual:'Producción'})]});
  checkAsset(s.db.assets.find(a=>a.id===asset.id),'Producción','Operación');
});

test('La reparación no admite indicadores contradictorios y sigue funcionando en YT y columnas anteriores',()=>{
  const s=service();
  assert.throws(()=>s.income(receipt(1,{paraReparacion:'sí'})),/reparación/);
  assert.throws(()=>s.income(receipt(2,{paraReparacion:true})),/reparación/);
  assert.throws(()=>s.income(receipt(3,{receivedState:'En reparación'})),/reparación/);
  assert.equal(s.history().length,0);
  const direct=service({...base,ubicacion:'Bodega de Superficie',areaActual:'Plaza Blending',disponibleEntrega:'Sí'});
  direct.exit(mine(1,'Segovia','SALIDA A REPARACIÓN'));
  assert.equal(direct.asset.disponibleEntrega,'No');
  direct.income(receipt(2));
  assert.equal(direct.asset.disponibleEntrega,'Sí');
  for(const clase of ['YT','Columna']){
    const old=service({...base,clase});
    old.income(move(1,{incomeType:'REPARACIÓN',originMine:'El Silencio'}));
    checkAsset(old.asset,'Plaza Blending','Bodega de Superficie');
    assert.equal(old.asset.estado,'En reparación');
    assert.throws(()=>old.exit(delivery(2)),/impide la salida/);
  }
});

test('Préstamo y devolución anteriores sin área, y recuperación de extravío, no alteran la asignación inicial',()=>{
  const s=service({...base,ubicacion:'Bodega de Superficie',areaInicial:undefined,areaAsignada:'Selectivos',areaAsignadaRevision:{at:at(0),value:'Selectivos'}});
  const loan=delivery(1,{deliveryType:'PRÉSTAMO'});
  s.exit(loan);
  checkAsset(s.asset,'','Operación');
  s.exit(move(2,{movementType:'DEVOLUCIÓN',loanId:loan.id,returnedAt:at(2),returnedById:'p'}));
  checkAsset(s.asset,'Plaza Blending','Bodega de Superficie');
  const lost=service({...base,estado:'Extraviado',ubicacion:'Extraviado',descripcionNovedad:'Extravío'});
  lost.income(receipt(3,{receivedState:'Averiado/a'}));
  checkAsset(lost.asset,'Plaza Blending','Bodega de Superficie');
  assert.equal(lost.asset.estado,'Averiado/a');
  assert.equal(lost.db.blendingIncomes[0].recoveredLoss,true);
});

test('El destino escrito de un préstamo personal antiguo no equivale a elegir la bodega de Producción',()=>{
  const s=service({...base,ubicacion:'Bodega de Superficie',areaActual:'Plaza Blending'});
  const loan=delivery(1,{deliveryType:'PRÉSTAMO',destination:'Inventario de Producción'});
  s.exit(loan);
  checkAsset(s.asset,'',loan.destination);
  assert.equal(s.db.blendingDeliveries[0].areaActual,'');
  s.exit(move(2,{movementType:'DEVOLUCIÓN',loanId:loan.id,returnedAt:at(2),returnedById:'p'}));
  checkAsset(s.asset,'Plaza Blending','Bodega de Superficie');
  s.exit(delivery(3,{deliveryType:'PRÉSTAMO',destination:'Producción',destinationWarehouseId:'production'}));
  checkAsset(s.asset,'Producción','Producción');
  const imported=s.warehouse('production');
  assert.equal(imported.rows.find(row=>row.sourceDeliveryId===loan.id).areaActual,undefined);
  assert.equal(imported.rows.find(row=>row.sourceDeliveryId==='movimiento-prueba-3').areaActual,'Producción');
});

test('Plaza y las cuatro bodegas comparten custodia, saldos e historial sin duplicar traslados',()=>{
  for(const [id,label,location] of [['production','Producción','Producción'],['selectivos','Selectivos','Bodega Selectivos'],
    ['obras','Sostenimiento','Bodega Sostenimiento'],['desmin','DESMIN','Bodega DESMIN']]){
    const s=service({...base,ubicacion:'Bodega de Superficie',areaActual:'Plaza Blending'});
    s.exit(delivery(1,{exitKind:'warehouse',deliveryType:'TRASLADO A BODEGAS',destinationWarehouseId:id}));
    checkAsset(s.asset,label,location);
    const view=s.warehouse(id);
    for(const list of [view.catalog.assets,view.catalog.assetDirectory])checkAsset(list[0],label,location);
    assert.equal(view.balances[0].quantity,1);
    assert.equal(view.rows[0].areaActual,label);
    const issue=s.warehouse(id,move(2,{kind:'loan',destination:'Socavón',areaActual:'Otra área'}));
    assert.equal(issue.receipts[0].status,'accepted',issue.receipts[0].error);
    assert.equal(issue.balances[0].quantity,0);
    checkAsset(s.asset,label,label+' · Socavón');
    const back=s.warehouse(id,move(3,{kind:'return',loanId:issue.receipts[0].id}));
    assert.equal(back.receipts[0].status,'accepted',back.receipts[0].error);
    checkAsset(s.asset,label,location);
    const transfer=move(4,{kind:'transfer_out'});
    const out=s.warehouse(id,transfer);
    assert.equal(out.receipts[0].status,'accepted',out.receipts[0].error);
    assert.equal(out.balances[0].quantity,0);
    checkAsset(s.asset,'Plaza Blending','Bodega de Superficie');
    assert.equal(s.asset.warehouseLastMovement.areaActual,'Plaza Blending');
    assert.equal(s.warehouse(id,transfer).receipts[0].status,'already-applied');
    assert.equal(s.db.blendingIncomes[0].areaActual,'Plaza Blending');
    assert.equal(s.history().length,2);
    assert.throws(()=>s.income(receipt(5)),/Ya existe un ingreso/);
  }
});

test('Alta directa en bodega valida el área inicial y guarda la que se eligió, sin deducirla de la receptora',()=>{
  for(const clase of ['YT','Motosierra']){
    const s=service(null,clase);
    const newAsset={id:'activo-bodega-123',serial:'B001',minaOrigen:'Providencia',areaInicial:'Selectivos'};
    const row=move(1,{assetId:newAsset.id,kind:'income',newAsset,incomeType:'TRASLADO'});
    const bad=s.warehouse('desmin',{...row,newAsset:{...newAsset,areaInicial:'Otra área'}});
    assert.equal(bad.receipts[0].status,'rejected');
    assert.equal(s.db.assets.length,0);
    const ok=s.warehouse('desmin',row);
    assert.equal(ok.receipts[0].status,'accepted',ok.receipts[0].error);
    assert.equal(ok.capabilities.assetCustodyV1,true);
    checkAsset(s.asset,'DESMIN','Bodega DESMIN');
    checkAsset(ok.catalog.assetDirectory[0],'DESMIN','Bodega DESMIN');
  }
  const old=service({...base,areaInicial:undefined,areaAsignada:'Cargo del responsable'});
  old.warehouse('obras',move(1,{kind:'income',assetAvailabilityVersion:1,receivedState:'Operativo/a'}));
  assert.equal(old.asset.areaInicial,undefined);
  assert.equal(old.asset.areaActual,'Sostenimiento');
});


test('Cadena 3/8 sale de Plaza por traslado y se consume una vez en la motosierra seleccionada',()=>{
  for(const id of ['production','obras','desmin','selectivos']){
    const s=service({...base,asignadaId:'operador',nombreResponsable:'Operador',disponibleEntrega:'No'});
    s.db.inventoryCriteria.push({id:'chain',name:'Cadena para moto sierra ⅜',unit:'Unidad',allowLoan:true});
    const chain=(n,changes)=>move(n,{assetId:'',itemId:'chain',...changes});
    s.income(chain(1,{quantity:3}));
    for(const exit of [{},{exitKind:'delivery'},{deliveryType:'PRÉSTAMO'},{exitKind:'mine'}])
      assert.throws(()=>s.exit(chain(2,{recipientId:'p',...exit})),/solo sale de Plaza/);
    s.exit(chain(3,{quantity:3,recipientId:'p',exitKind:'warehouse',deliveryType:'TRASLADO A BODEGAS',destinationWarehouseId:id}));
    const check=(result,n)=>assert.equal(result.balances.find(row=>row.itemId==='chain').quantity,n);
    const list=s.warehouse(id);check(list,3);assert.equal(list.capabilities.chainsawChainConsumptionV1,true);
    const request=chain(4,{kind:'delivery',destination:'Socavón',shiftKeeperId:'p',recordedBy:'123',personId:'p',fechaISO:'2025-10-14',
      equipmentAssetId:'equipo',...(id==='obras'?{horaRegistro:'07:12:24'}:{})});
    for(const extra of [{equipmentAssetId:undefined},{equipmentAssetId:'inexistente'},{kind:'loan'},{quantity:4}]){
      const result=s.consume(id,{...request,...extra});
      assert.equal(result.receipts[0].status,'rejected',JSON.stringify(extra));check(result,3);
    }
    s.interruptConfirmation();
    assert.throws(()=>s.consume(id,request),/Interrupción de Drive/);
    const retry=s.consume(id,request);
    assert.equal(retry.receipts[0].status,'already-applied');check(retry,2);
    const saved=retry.rows.find(row=>row.id===request.id);
    assert.equal(saved.assetId,'');assert.equal(saved.equipmentAssetId,'equipo');assert.equal(saved.bridgePending,false);
    assert.equal(s.db.novelties.length,1);
    const event=s.db.novelties[0];
    assert.equal(event.assetId,'equipo');assert.equal(event.quantity,1);assert.equal(event.sourceMovementId,request.id);
    assert.equal(event.id,s.asset.currentNoveltyId);assert.equal(event.historyOnly,false);
    assert.equal(event.fechaNovedad,'2025-10-14');if(id==='obras')assert.equal(event.horaNovedad,'07:12');
    checkAsset(s.asset,'Selectivos','Socavón');assert.equal(s.asset.asignadaId,'operador');
    assert.equal(s.asset.nombreResponsable,'Operador');assert.equal(s.asset.disponibleEntrega,'No');
    const older=s.consume(id,{...request,id:'movimiento-antiguo-11111',fechaISO:'2025-10-13'});
    check(older,1);assert.equal(s.db.novelties[1].historyOnly,true);assert.equal(s.asset.currentNoveltyId,event.id);
  }
});

test('una motosierra perdida, de prueba, dada de baja o un activo de otra clase no admite consumo',()=>{
  for(const overrides of [{estado:'Extraviado'},{estado:'Dado/a de baja'},{isTestAsset:true},{deleted:true},{clase:'Afilador de motosierra'}]){
    const s=service({...base,...overrides});
    s.db.inventoryCriteria.push({id:'cadena',name:'Cadena 3/8 para motosierra',unit:'Unidad'});
    const result=s.warehouse('obras',move(3,{kind:'delivery',assetId:'',itemId:'cadena',equipmentAssetId:'equipo',destination:'Corte'}));
    assert.equal(result.receipts[0].status,'rejected');assert.match(result.receipts[0].error,/motosierra/i);
    assert.equal(s.db.novelties?.length||0,0);
  }
});
