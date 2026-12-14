'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {createHash,randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');

const backend=path.resolve(__dirname,'../backend/apps-script');
const scripts=['Code.gs','Historial.gs','OperacionHistorial.gs'].map(file=>new vm.Script(fs.readFileSync(path.join(backend,file),'utf8'),{filename:file}));
const capturedAt='2026-12-13T20:30:40.000Z',synchronizedAt='2026-12-14T14:25:26.000Z';
const movementDay='2026-11-01';
const plain=value=>JSON.parse(JSON.stringify(value));
const digest=bytes=>createHash('sha256').update(Buffer.from(bytes)).digest('base64url');

function service(){
  const keeper={id:'keeper-test',documento:'900000',nombre:'Bodeguero de prueba',active:true};
  const recipient={id:'recipient-test',documento:'900001',nombre:'Receptor de prueba',active:true};
  const central={personal:[keeper,recipient],inventoryCriteria:[{id:'tool-test',name:'Elemento de prueba',unit:'Unidad',active:true,allowLoan:true}],assets:[]};
  const book={warehouseRevision:1,warehouseMovements:[{id:'test-opening-0000000001',kind:'income',itemId:'tool-test',quantity:10,delta:10,revision:1,status:'synced',fechaISO:'2026-10-01',createdAt:'2026-10-01T12:00:00.000Z'}]};
  const user={document:keeper.documento,personId:keeper.id,role:'warehouse'};
  const source={key:'obras',fileId:'json-obras-test',series:['warehouseMovements']};
  const props=new Map(),archives=new Map(),file={};let locked=false;
  const lock={waitLock(){assert.equal(locked,false);locked=true;},hasLock:()=>locked,releaseLock(){assert.equal(locked,true);locked=false;}};
  const context=vm.createContext({console,Map,Set,
    Date:class extends Date{constructor(...args){super(...(args.length?args:[synchronizedAt]));}static now(){return Date.parse(synchronizedAt);}},
    Utilities:{
      formatDate:value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(value),
      getUuid:randomUUID,DigestAlgorithm:{SHA_256:'sha256'},
      newBlob:value=>({getBytes:()=>Array.from(Buffer.from(value)),getDataAsString:()=>Buffer.from(value).toString('utf8')}),
      computeDigest:(_,bytes)=>Array.from(createHash('sha256').update(Buffer.from(bytes)).digest()),
      base64EncodeWebSafe:bytes=>Buffer.from(bytes).toString('base64url')
    },
    LockService:{getScriptLock:()=>lock},
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key)||null,setProperty:(key,value)=>props.set(key,value),deleteProperty:key=>props.delete(key)})},
    DriveApp:{getFileById:id=>({isTrashed:()=>false,getBlob:()=>({getBytes:()=>Array.from(archives.get(id))})})}
  });
  for(const script of scripts)script.runInContext(context);
  Object.assign(context,{
    productionWarehouseSettings_:()=>({enabled:true,allowSpareDelivery:false}),
    productionDataFile_:()=>file,productionReadData_:()=>book,productionSaveData_:()=>file,
    findFile_:()=> 'central-test',readFile_:()=>central,json_:value=>value,
    verifyProductionToken_:()=>user,historySources_:()=>[source],historyReadSource_:()=>book
  });
  function request(extra={}){
    return {id:randomUUID(),kind:'delivery',itemId:'tool-test',quantity:1,personId:recipient.id,
      shiftKeeperId:keeper.id,recordedBy:user.document,destination:'Lugar de prueba',notes:'Registro de prueba',
      fechaISO:movementDay,createdAt:capturedAt,...extra};
  }
  function apply(input,target='OBRAS_'){
    return context.productionWarehouseApply_(book,central,input,user,keeper,true,vm.runInContext(target,context));
  }
  function sync(pending=[],target='OBRAS_'){
    return context.productionWarehouseSync_({token:'test-token',shiftMovements:pending,operationalHistoryV1:true},vm.runInContext(target,context));
  }
  return {context,request,apply,sync,book,source,props,archives};
}

test('una entrega anterior sin hora sigue compatible y conserva sus tiempos reales',()=>{
  const h=service(),request=h.request(),before=JSON.stringify(request),result=h.apply(request);
  assert.equal(result.duplicate,false);assert.equal(Object.hasOwn(result.row,'horaRegistro'),false);
  assert.equal(result.row.recordedAt,capturedAt);assert.equal(result.row.createdAt,synchronizedAt);
  assert.equal(result.row.fechaISO,movementDay);assert.equal(result.row.requestSignature,before);
  assert.equal(JSON.stringify(request),before,'El servidor no muta la petición usada para idempotencia');
});

test('Entregas de Obras conserva la hora elegida sin reemplazar captura ni sincronización',()=>{
  for(const horaRegistro of ['00:00:00','06:15:20','23:59:59']){
    const h=service(),request=h.request({horaRegistro}),before=JSON.stringify(request),{row}=h.apply(request);
    assert.equal(row.horaRegistro,horaRegistro);assert.equal(row.fechaISO,movementDay);
    assert.equal(row.recordedAt,capturedAt);assert.equal(row.createdAt,synchronizedAt);
    assert.equal(row.requestSignature,before);assert.equal(JSON.stringify(request),before);
  }
});

test('rechaza horas no canónicas sin añadir filas o cambiar el saldo',()=>{
  for(const horaRegistro of ['',null,9,{},[],'6:15:20','06:15','24:00:00','12:60:00','12:00:60','06:15:20Z',' 06:15:20','06:15:20 ','06:15:20\n']){
    const h=service(),before=JSON.stringify(h.book);
    assert.throws(()=>h.apply(h.request({horaRegistro})),/hora válida/,JSON.stringify(horaRegistro));
    assert.equal(JSON.stringify(h.book),before);
  }
});

test('el campo nuevo solo se proyecta para Entregas de Obras',()=>{
  for(const [target,kind] of [['PROD_','delivery'],['DESMIN_','delivery'],['SELECTIVOS_','delivery'],['OBRAS_','income'],['OBRAS_','loan']]){
    const h=service(),{row}=h.apply(h.request({kind,horaRegistro:'06:15:20'}),target);
    assert.equal(Object.hasOwn(row,'horaRegistro'),false,target+' '+kind);
    assert.equal(row.recordedAt,capturedAt);assert.equal(row.createdAt,synchronizedAt);
  }
});

test('reintentar la misma hora no duplica y cambiarla bajo el mismo ID se rechaza',()=>{
  const h=service(),request=h.request({horaRegistro:'06:15:20'}),first=h.apply(request),before=JSON.stringify(h.book);
  assert.equal(h.apply(plain(request)).duplicate,true);assert.equal(JSON.stringify(h.book),before);
  assert.throws(()=>h.apply({...request,horaRegistro:'07:30:00'}),/identificador ya corresponde/);
  assert.equal(JSON.stringify(h.book),before);assert.equal(first.row.horaRegistro,'06:15:20');
  const legacy=service(),old=legacy.request();legacy.apply(old);const saved=JSON.stringify(legacy.book);
  assert.throws(()=>legacy.apply({...old,horaRegistro:'06:15:20'}),/identificador ya corresponde/);
  assert.equal(JSON.stringify(legacy.book),saved,'No se modifica un movimiento anterior para añadir la nueva hora');
});

test('sincronización anuncia la capacidad solo para Obras y confirma la hora sin cambiar protocolo',()=>{
  const h=service(),request=h.request({horaRegistro:'06:15:20'}),response=h.sync([request]);
  assert.equal(response.ok,true);assert.equal(response.protocol,'obras-warehouse-v1');
  assert.equal(response.capabilities.warehouseDeliveryTimeV1,true);assert.equal(response.capabilities.operationalHistoryV1,true);
  assert.equal(response.receipts[0].status,'accepted');
  const row=response.rows.find(row=>row.id===request.id);
  assert.equal(row.horaRegistro,'06:15:20');assert.equal(row.recordedAt,capturedAt);assert.equal(row.createdAt,synchronizedAt);
  assert.equal(h.sync([request]).receipts[0].status,'already-applied');
  for(const target of ['PROD_','DESMIN_','SELECTIVOS_']){
    const other=service().sync([],target);
    assert.equal(Object.hasOwn(other.capabilities,'warehouseDeliveryTimeV1'),false,target);
    assert.equal(other.capabilities.operationalHistoryV1,true);
  }
});

test('exportar/importar SQLite y consultar historia conserva horaRegistro aunque se retire requestSignature',t=>{
  const h=service(),request=h.request({horaRegistro:'06:15:20'}),row=h.apply(request).row;
  new vm.Script(fs.readFileSync(path.join(backend,'MotorHistorial.gs'),'utf8'),{filename:'MotorHistorial.gs'}).runInContext(h.context);
  const SQL=h.context.historySqlEngine_(),db=h.context.historyCreateDatabase_(SQL,h.source);
  let bytes;
  try{
    h.context.historyInsertRows_(db,h.source,{warehouseMovements:[row]},null,null,false);
    h.context.historyIntegrity_(db);bytes=Buffer.from(db.export());
  }finally{db.close();}
  assert.equal(bytes.subarray(0,16).toString('utf8'),'SQLite format 3\u0000');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'sk-obras-delivery-hour-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const destination=path.join(directory,'obras-hour.sqlite');fs.writeFileSync(destination,bytes);
  const native=new DatabaseSync(destination,{readOnly:true});
  try{
    const archived=native.prepare('SELECT hora_registro,datos,fecha_orden FROM registros WHERE serie=? AND id=?').get('warehouseMovements',row.id);
    assert.equal(archived.hora_registro,capturedAt,'La columna de auditoría del histórico conserva la captura real');
    assert.equal(archived.fecha_orden,'2026-11-01T20:30:40.000Z','No se modifica el orden SQL existente');
    const data=JSON.parse(archived.datos);
    assert.equal(data.horaRegistro,'06:15:20');assert.equal(data.recordedAt,capturedAt);assert.equal(data.createdAt,synchronizedAt);
    assert.equal(data.requestSignature,JSON.stringify(request));
  }finally{native.close();}

  // Volver a abrir el archivo exportado mediante el motor real, sin el movimiento en el operativo.
  const persisted=fs.readFileSync(destination);h.archives.set('archive-test',persisted);
  h.props.set('SK_HISTORY_SQL_obras',JSON.stringify({id:'archive-test',sourceKey:'obras',sha256:digest(persisted),at:synchronizedAt}));
  h.book.warehouseMovements=[];
  const response=h.context.historyQuery_({token:'test-token',sessionScope:'obras',warehouse:'obras',series:['warehouseMovements'],from:movementDay,to:movementDay,limit:200,offset:0});
  assert.equal(response.ok,true);assert.equal(response.protocol,'history-v1');assert.equal(response.total,1);
  const found=response.rows[0];assert.equal(found.confirmed,true);assert.equal(found.row.id,row.id);
  assert.equal(found.row.horaRegistro,'06:15:20');assert.equal(found.row.fechaISO,movementDay);
  assert.equal(found.row.recordedAt,capturedAt);assert.equal(found.row.createdAt,synchronizedAt);
  assert.equal(Object.hasOwn(found.row,'requestSignature'),false,'La API sigue eliminando la firma privada');
  const restored=h.context.historySqlRows_('obras','warehouseMovements',[row.id])[0];
  assert.equal(restored.horaRegistro,'06:15:20');assert.equal(restored.requestSignature,JSON.stringify(request));
});
