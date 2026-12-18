const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const owner={role:'owner',username:'principal'};
const criterion={id:'drill',name:'Taladro',isFixedAsset:true,unit:'Unidad',active:true};

function warehouseRuntime(modules){
  const centralName='sk-web-central.json',productionName='sk-web-production.json';
  const files=new Map([
    [centralName,{assets:[],inventoryCriteria:[criterion],personal:[{id:'worker',nombre:'Bodeguero de prueba',documento:'123'}],
      inventoryStock:[],blendingDeliveries:[],blendingIncomes:[],updatedAt:'2020-01-01T00:00:00.000Z'}],
    [productionName,{consumptions:[],incomes:[]}]
  ]);
  const file=name=>({
    getId:()=>name,getName:()=>name,getLastUpdated:()=>new Date(),
    getBlob:()=>({getDataAsString:()=>JSON.stringify(files.get(name))}),
    setContent:text=>files.set(name,JSON.parse(text))
  });
  let locked=false;
  const lock={hasLock:()=>locked,waitLock(){assert.equal(locked,false);locked=true;},releaseLock(){assert.equal(locked,true);locked=false;}};
  const props=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:'2020-01-01T00:00:00.000Z'})]]);
  const ctx=vm.createContext({
    console,LockService:{getScriptLock:()=>lock},
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key)||null,setProperty:(key,v)=>props.set(key,v),deleteProperty:key=>props.delete(key),getProperties:()=>Object.fromEntries(props)})},
    CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
    Utilities:{getUuid:randomUUID,formatDate:(d,zone)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(d)},
    DriveApp:{
      getFileById:name=>{assert.ok(files.has(name));return file(name);},
      getFilesByName:name=>{const matches=files.has(name)?[file(name)]:[];return {hasNext:()=>matches.length>0,next:()=>matches.shift()};},
      createFile(name,text){files.set(name,JSON.parse(text));return file(name);}
    },
    MimeType:{PLAIN_TEXT:'text/plain'}
  });
  const dir=path.join(__dirname,'../backend/apps-script');
  for(const name of modules){
    vm.runInContext(fs.readFileSync(path.join(dir,name),'utf8'),ctx,{filename:name});
  }
  ctx.json_=value=>JSON.parse(JSON.stringify(value));
  ctx.findFile_=()=>centralName;
  ctx.verifyToken_=()=>({document:'123',role:'plaza_operator'});
  ctx.verifyProductionToken_=()=>({document:'123',personId:'worker',role:'warehouse'});
  const stock=()=>ctx.productionWarehouseSync_({token:'warehouse',pending:[],operationalHistoryV1:true,warehouseCleanupV1:true});
  return {ctx,stock,props,central:()=>files.get(centralName),production:()=>files.get(productionName)};
}

const standalone=['Code.gs'],integrated=['Code.gs','Historial.gs','OperacionHistorial.gs','MotorHistorial.gs'];
for(const modules of [standalone,integrated])test('alta → traslado → recepción → cierre y reasignación ('+modules.join(', ')+')',()=>{
  const {ctx,stock,central,production}=warehouseRuntime(modules);
  assert.equal(ctx.collaboratorSyncCapabilities_(central()).testAssetLifecycleV1,true);

  const now=new Date().toISOString();
  const create=(id,extra={})=>({id,criteriaId:criterion.id,clase:criterion.name,mina:'Sandra K',serial:'SERIAL-'+id,
    ubicacion:'Bodega de Superficie',estado:'Operativo/a',markingPolicy:'letters-v1',markStatus:'pending',classNumberPolicy:'auto-v1',
    syncState:'pending',createdAt:now,updatedAt:now,...extra});
  const adminSync=assets=>ctx.adminSyncAuthorized_({assets},'',owner,undefined,true);
  const transfers=rows=>ctx.plazaSync_({token:'plaza',data:{blendingDeliveries:rows},syncProtocol:'plaza-receipts-v1',operationalHistoryV1:true});
  const active=id=>central().assets.find(row=>row.id===id);
  adminSync([create('trial',{isTestAsset:true}),create('operational')]);
  const testMark=active('trial').nuevaMarca,realMark=active('operational').nuevaMarca;
  assert.match(testMark,/^[A-Z]{3}$/);
  assert.match(realMark,/^[A-Z]{3}$/);
  assert.notEqual(testMark,realMark);

  const batch=['trial','operational'].map(assetId=>({id:'transfer-'+assetId,assetId,itemId:criterion.id,syncEventId:'shared-batch',
    quantity:1,exitKind:'warehouse',deliveryType:'TRASLADO A BODEGAS',destinationWarehouseId:'production',recipientId:'worker',
    syncState:'pending',createdAt:now,updatedAt:now}));
  const result=transfers(batch);
  assert.ok(result.acknowledgements.blendingDeliveries.every(r=>r.status==='accepted'),JSON.stringify(result.acknowledgements));
  assert.equal(central().blendingDeliveries.find(r=>r.assetId==='trial').isTestAsset,true);
  assert.equal(central().blendingDeliveries.find(r=>r.assetId==='operational').isTestAsset,undefined);
  const count=()=>stock().balances.find(row=>row.itemId===criterion.id)?.quantity;
  assert.equal(count(),1,'Solo el activo operativo incrementa las existencias de Producción');
  const receipts=production().warehouseMovements;
  assert.equal(receipts.length,2);
  assert.equal(receipts.find(r=>r.assetId==='trial').sourceDeliveryId,'transfer-trial');
  assert.equal(receipts.find(r=>r.assetId==='trial').isTestAsset,true);
  assert.equal(receipts.find(r=>r.assetId==='trial').delta,0);
  assert.equal(receipts.find(r=>r.assetId==='operational').delta,1);

  const before={
    receipt:structuredClone(receipts.find(r=>r.assetId==='operational')),
    movement:structuredClone(central().blendingDeliveries.find(r=>r.assetId==='operational')),
    asset:structuredClone(active('operational'))
  };
  const close={assetId:'trial',expectedUpdatedAt:active('trial').updatedAt,expectedMark:testMark};
  assert.equal(ctx.adminCloseTestAsset_(close,owner).markReleased,testMark);
  assert.equal(ctx.adminCloseTestAsset_(close,owner).alreadyClosed,true);
  assert.equal(active('trial'),undefined);
  assert.equal(count(),1);
  assert.deepEqual(production().warehouseMovements,[before.receipt]);
  assert.deepEqual(central().blendingDeliveries,[before.movement]);
  assert.deepEqual(active('operational'),before.asset);
  assert.equal(central().assetMarkRegistry.some(r=>r.id==='trial'),false);

  const stale=transfers(batch);
  assert.equal(stale.acknowledgements.blendingDeliveries.find(r=>r.id==='transfer-trial').code,'test-asset-closed');
  assert.equal(stale.acknowledgements.blendingDeliveries.find(r=>r.id==='transfer-operational').status,'already-applied');
  adminSync([create('next')]);
  assert.equal(active('next').nuevaMarca,testMark);
  assert.equal(active('operational').nuevaMarca,realMark);
  assert.equal(count(),1);
  assert.deepEqual(production().warehouseMovements,[before.receipt]);
});

test('una instalación parcial rechaza la prueba antes de modificar los archivos',()=>{
 for(const modules of [[...standalone,'OperacionHistorial.gs'],[...standalone,'Historial.gs'],[...standalone,'MotorHistorial.gs'],integrated.slice(0,-1)]){
  const {ctx,central}=warehouseRuntime(modules),before=structuredClone(central());
  assert.equal(ctx.collaboratorSyncCapabilities_(central()).testAssetLifecycleV1,false);
  assert.throws(()=>ctx.adminCloseTestAsset_({assetId:'trial',expectedUpdatedAt:'v1',expectedMark:'AAA'},owner),/módulos de historial/);
  assert.deepEqual(central(),before);
 }
});
test('una central JSON que contiene o referencia historial integrado exige los módulos',()=>{
 const {ctx,central,production,props}=warehouseRuntime(standalone);
 const af={id:'trial',isTestAsset:true,updatedAt:'v1'};
 central().assets.push(af);
 const close=()=>ctx.adminCloseTestAsset_({assetId:'trial',expectedUpdatedAt:'v1',expectedMark:''},owner);
 for(const key of ['historyState','historyReceipts']){
  central()[key]={};assert.equal(ctx.collaboratorSyncCapabilities_(central()).testAssetLifecycleV1,false);
  assert.throws(close,/historial|archivos del servicio central/);delete central()[key];
 }
 props.set('SK_HISTORY_SQL_production','{"id":"archivo"}');
 assert.throws(close,/historial/);props.delete('SK_HISTORY_SQL_production');
 production().historyReceipts={warehouseMovements:{}};
 assert.throws(close,/historial/);assert.equal(central().assets.length,1);assert.equal(central().closedTestAssets,undefined);
});
