const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {createHash,randomUUID}=require('node:crypto');
const source=fs.readFileSync('backend/apps-script/Code.gs','utf8')+'\n'+fs.readFileSync('backend/apps-script/OperacionHistorial.gs','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const hash=row=>createHash('sha256').update(JSON.stringify(row)).digest('base64url');
const now=new Date().toISOString(),old=new Date(Date.now()-45*86400000).toISOString(),oldDay=old.slice(0,10);
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
const names={central:'sk-web-central.json',production:'sk-web-production.json',desmin:'sk-web-desmin.json',obras:'sk-web-obras.json',selectivos:'sk-web-selectivos.json'};
const common={id:'common',name:'Pernos',unit:'Unidad',allowLoan:true,active:true};
const spare={id:'spare',name:'Pieza YT29',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'10',spareItemName:'Pieza',productionPartId:'part'};
function service(){
 const central={updatedAt:now,personal:[{id:'person',documento:'123',nombre:'Operador',active:true}],assets:[{id:'machine',clase:'YT',modelo:'29',estado:'Operativo/a',ubicacion:'Producción'}],inventoryCriteria:[common,spare],parts:[{id:'part',clase:'YT',detalle:'29',numero:'10',nombre:'Pieza'}],inventoryStock:[{id:'stock-common',itemId:'common',quantity:50,updatedAt:old}],blendingIncomes:[],blendingDeliveries:[],actas:[],novelties:[]};
 const books=new Map(Object.entries(names).map(([key,name])=>[name,key==='central'?central:{consumptions:[],incomes:[],warehouseMovements:[],warehouseRevision:0}]));
 const archives=new Map(),props=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:'2020-01-01T00:00:00Z'})]]);
 let held=false,writes=0,queries=0,fail=false;
 const lock={hasLock:()=>held,waitLock(){assert.equal(held,false);held=true},releaseLock(){assert.equal(held,true);held=false}};
 const file=id=>({getId:()=>id,getName:()=>id,getLastUpdated:()=>new Date(),getBlob:()=>({getDataAsString:()=>JSON.stringify(books.get(id))}),setContent:body=>{assert.ok(held);if(fail)throw Error('Drive unavailable');books.set(id,JSON.parse(body));writes++;}});
 const c=vm.createContext({Date,console,Map,Set,LockService:{getScriptLock:()=>lock},DriveApp:{getFileById:file,getFilesByName:id=>{let exists=books.has(id);return{hasNext:()=>exists,next:()=>{exists=false;return file(id)}}}},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k),getProperties:()=>Object.fromEntries(props)})},
  Utilities:{formatDate:()=>day,getUuid:randomUUID,computeDigest:(_,value)=>Array.from(createHash('sha256').update(value).digest()),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'UTF-8'}},
  CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})}});
 vm.runInContext(source,c);
 Object.assign(c,{json_:value=>value,findFile_:()=>names.central,historyRowVersion_:hash,historyArchiveReceiptValid_:()=>true,completePendingAssetMarks_:()=>false,
  verifyAdminToken_:token=>{if(token!=='admin')throw Error('Sesión no válida');return{role:'owner',username:'admin'}},
  verifyProductionToken_:(token,cloud,scope)=>{if(token!=='prod')throw Error('Sesión no válida');return{document:'123',personId:'person',role:'admin'}},
  verifyToken_:token=>{if(token!=='plaza')throw Error('Sesión no válida');return{document:'123',role:'plaza_admin'}},
  historySqlRows_:(key,series,ids)=>{queries++;return ids.map(id=>archives.get(key)?.[series]?.find(row=>row.id===id)).filter(Boolean).map(plain)},
  historySqlQuery_:(key,q)=>{queries++;const rows=q.series.flatMap(series=>(archives.get(key)?.[series]||[]).filter(row=>!q.assetId||row.assetId===q.assetId).map(row=>({series,row:plain(row)})));return{rows:rows.slice(q.offset||0,(q.offset||0)+(q.limit||200)),total:rows.length,hasMore:(q.offset||0)+(q.limit||200)<rows.length}}});
 const book=key=>books.get(names[key]);
 function receipt(key,snapshot=plain(book(key))){
  const versions={};archives.set(key,plain(snapshot));
  for(const [series,rows] of Object.entries(snapshot))if(Array.isArray(rows))versions[series]=Object.fromEntries(rows.filter(row=>row.id).map(row=>[row.id,hash(row)]));
  return {snapshot,value:{verified:true,sourceKey:key,fileId:names[key],archiveId:'sql-'+key,sha256:'verified',archivedAt:now,rowVersions:versions}};
 }
 function compact(key,prepared=receipt(key)){return c.historyCompactVerified_(key,prepared.snapshot,prepared.value)}
 return{c,book,books,archives,receipt,compact,get writes(){return writes},get queries(){return queries},fail:()=>{fail=true}};
}
const movement=(id,delta,revision,extra={})=>({id,itemId:'common',kind:delta>0?'income':'delivery',quantity:Math.abs(delta),delta,revision,createdAt:old,fechaISO:oldDay,status:'synced',...extra});
const income=(id,quantity,extra={})=>({id,kind:'income',partId:'part',origen:'YT29',cantidad:quantity,fechaISO:oldDay,createdAt:old,registradoPor:'123',...extra});
test('el corte consolida saldos sin borrar préstamos abiertos, sus retornos parciales ni puentes',()=>{
 const r=service(),b=r.book('desmin');b.warehouseRevision=5;b.warehouseMovements=[movement('in',100,1),movement('out',-20,2),movement('loan',-10,3,{kind:'loan'}),movement('partial',4,4,{kind:'return',loanId:'loan'}),movement('bridge',-1,5,{bridgePending:true})];
 const before=r.c.productionWarehouseBalance_(b,common,r.book('central'),vm.runInContext('DESMIN_',r.c));
 assert.equal(before,73);assert.equal(r.compact('desmin').removed,2);
 const next=r.book('desmin');assert.deepEqual(next.warehouseMovements.map(row=>row.id),['loan','partial','bridge']);
 assert.equal(r.c.productionWarehouseBalance_(next,common,r.book('central'),vm.runInContext('DESMIN_',r.c)),73);
 assert.equal(next.historyState.warehouseBaseRevision,5);assert.equal(next.historyState.epoch,1);
 assert.equal(r.c.warehouseInventoryRows_({target:vm.runInContext('DESMIN_',r.c),central:r.book('central'),book:next})[0].quantity,73);
});
test('la consolidación de repuestos conserva apertura, consumo y movimientos posteriores',()=>{
 const r=service(),b=r.book('production');b.incomes=[income('initial',10,{kind:'initial'}),income('income',5)];b.consumptions=[{...income('used',3),kind:undefined}];
 const spareRef={partId:'part',origen:'YT29'};assert.equal(r.c.productionSpareBalance_(b,spareRef,r.book('central')),12);
 assert.equal(r.compact('production').removed,3);const after=r.book('production');
 assert.equal(after.incomes.length,0);assert.equal(after.consumptions.length,0);
 assert.equal(r.c.productionSpareBalance_(after,spareRef,r.book('central')),12);
 after.incomes.push(income('new-income',2,{createdAt:now,fechaISO:day}));
 after.consumptions.push({...income('new-consumption',4,{createdAt:now,fechaISO:day}),kind:undefined});
 assert.equal(r.c.productionSpareBalance_(after,spareRef,r.book('central')),10);
 assert.equal(r.c.productionPartBalancesByCriterion_(after,r.book('central')).get('spare').quantity,10);
 assert.equal(r.c.historyStockSnapshot_(after,r.book('central')).balances.find(row=>row.origin==='YT29').quantity,10);
});
test('un reintento archivado recupera la confirmación sin volver a sumar el movimiento',()=>{
 const r=service(),b=r.book('production');b.incomes=[income('initial',10,{kind:'initial'}),income('old-income-123456789',5)];r.compact('production');
 const after=r.book('production'),spareRef={partId:'part',origen:'YT29'};
 assert.equal(r.c.productionSpareBalance_(after,spareRef,r.book('central')),15);assert.equal(r.queries,0);
 r.c.historyRestoreRows_('production',after,'incomes',['old-income-123456789']);
 assert.equal(r.queries,1);assert.equal(r.c.productionSpareBalance_(after,spareRef,r.book('central')),15);
 after.incomes[0].cantidad=7;assert.equal(r.c.productionSpareBalance_(after,spareRef,r.book('central')),17);
 after.incomes[0].deleted=true;assert.equal(r.c.productionSpareBalance_(after,spareRef,r.book('central')),10);
});
test('un segundo corte y una posterior rehidratación no duplican el saldo de partida',()=>{
 const r=service(),b=r.book('desmin');b.warehouseMovements=[movement('one',10,1),movement('two',-2,2)];b.warehouseRevision=2;r.compact('desmin');
 const after=r.book('desmin');after.warehouseMovements.push(movement('three',5,3));after.warehouseRevision=3;
 const oldArchive=plain(r.archives.get('desmin'));const prepared=r.receipt('desmin');
 r.archives.set('desmin',{...prepared.snapshot,warehouseMovements:[...oldArchive.warehouseMovements,...prepared.snapshot.warehouseMovements.filter(row=>!oldArchive.warehouseMovements.some(old=>old.id===row.id))]});
 r.compact('desmin',prepared);const last=r.book('desmin');
 assert.equal(r.c.productionWarehouseBalance_(last,common,r.book('central'),vm.runInContext('DESMIN_',r.c)),13);
 r.c.historyRestoreRows_('desmin',last,'warehouseMovements',['one']);
 assert.equal(r.c.productionWarehouseBalance_(last,common,r.book('central'),vm.runInContext('DESMIN_',r.c)),13);
});
test('cambios concurrentes, registros recientes, futuros y confirmación ambigua se conservan',()=>{
 const r=service(),b=r.book('production'),tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
 b.incomes=[income('initial',10,{kind:'initial'}),income('changed',2),income('recent',1,{createdAt:now}),income('future',3,{fechaISO:tomorrow}),income('ambiguous',4,{syncState:'synced',status:'rejected'})];
 const prepared=r.receipt('production');b.incomes[1].cantidad=7;b.incomes[1].updatedAt=now;
 r.compact('production',prepared);assert.deepEqual(r.book('production').incomes.map(row=>row.id),['changed','recent','future','ambiguous']);
 assert.equal(r.c.productionSpareBalance_(r.book('production'),{partId:'part',origen:'YT29'},r.book('central')),22);
 r.c.Utilities.formatDate=()=>tomorrow;
 assert.equal(r.c.productionSpareBalance_(r.book('production'),{partId:'part',origen:'YT29'},r.book('central')),25);
});
test('sin copia verificada, con recibo obsoleto o error de Drive no se altera el operativo',()=>{
 for(const failure of ['unverified','stale','drive']){
  const r=service();r.book('desmin').warehouseMovements=[movement('one',10,1),movement('two',-2,2)];r.book('desmin').warehouseRevision=2;
  const prepared=r.receipt('desmin'),before=plain(r.book('desmin'));
  if(failure==='unverified')prepared.value.verified=false;if(failure==='stale')r.c.historyArchiveReceiptValid_=()=>false;if(failure==='drive')r.fail();
  assert.throws(()=>r.compact('desmin',prepared));assert.deepEqual(r.book('desmin'),before);assert.equal(r.writes,0);
 }
});
test('un cliente anterior al corte se rechaza antes de registrar movimientos',()=>{
 const r=service();r.book('desmin').warehouseMovements=[movement('one',10,1),movement('two',-2,2)];r.book('desmin').warehouseRevision=2;r.compact('desmin');
 const before=plain(r.book('desmin')),writes=r.writes;
 assert.throws(()=>r.c.productionWarehouseSync_({token:'prod',pending:[]},vm.runInContext('DESMIN_',r.c)),/Actualiza/);
 assert.deepEqual(r.book('desmin'),before);assert.equal(r.writes,writes);
 const response=r.c.productionWarehouseSync_({token:'prod',pending:[],operationalHistoryV1:true,cursor:0},vm.runInContext('DESMIN_',r.c));
 assert.equal(response.reset,true);assert.equal(response.historyBaseRevision,2);assert.equal(response.cursor,2);assert.equal(response.rows.length,0);assert.equal(response.pinnedRows.length,1);assert.equal(response.balances[0].quantity,8);assert.equal(r.queries,0);
});
test('la numeración de actas se conserva en un índice y no permite reutilizar un número archivado',()=>{
 const r=service(),b=r.book('central');b.actas=[{id:'acta-old',tipo:'ACTA',consecutivo:9,fecha:'2024-02-01',createdAt:old,updatedAt:old,syncState:'synced',titulo:'Documento histórico',observaciones:'detalle largo'}];
 r.compact('central');const after=r.book('central');assert.equal(after.actas.length,0);assert.equal(after.historyDocumentIndex[0].consecutivo,9);assert.equal(after.historyDocumentIndex[0].observaciones,undefined);
 assert.throws(()=>r.c.validateActaNumbers_({actas:[{id:'duplicate',tipo:'ACTA',consecutivo:9,fecha:'2024-02-01',syncState:'pending'}]},after),/ya está/);
});
test('la ficha vigente y el saldo central permanecen iguales después de retirar eventos antiguos',()=>{
 const r=service(),b=r.book('central');b.assets=[{id:'a',clase:'Taladro',estado:'Operativo/a',ubicacion:'Bodega de Superficie',fechaNovedad:oldDay,horaNovedad:'08:00',descripcionNovedad:'Ingreso a bodega',disponibleEntrega:'Sí'}];
 b.blendingIncomes=[{id:'older',assetId:'a',createdAt:'2020-01-01T13:00:00Z',syncState:'synced',notes:'anterior'},{id:'latest',assetId:'a',createdAt:oldDay+'T13:00:00Z',syncState:'synced',notes:'vigente'}];
 const before=plain(r.c.createAssetHistory().project(b.assets[0],b).asset);r.compact('central');const after=r.book('central');
 assert.equal(after.blendingIncomes.length,1);assert.deepEqual(plain(r.c.createAssetHistory().project(after.assets[0],after).asset),before);assert.equal(after.inventoryStock[0].quantity,50);
});
test('la mezcla de cambios nunca acepta metadatos de histórico enviados por el dispositivo',()=>{
 const r=service(),book={personal:[],historyState:{version:1,epoch:7},historyWarehouseBase:{$common:10},historyReceipts:{warehouseMovements:{$one:{v:'hash'}}}};
 const result=r.c.merge_(book,{historyState:[{id:'x',version:0}],historyWarehouseBase:[{id:'common',quantity:999}],historyReceipts:[]});
 assert.deepEqual(plain(result.historyState),book.historyState);assert.deepEqual(plain(result.historyWarehouseBase),book.historyWarehouseBase);
 const view=r.c.historyPublic_(result);assert.equal(view.historyReceipts,undefined);assert.equal(view.historyWarehouseBase,undefined);assert.equal(view.historyState.epoch,7);
});
test('el histórico valida la sesión y la bodega antes de consultar SQL',()=>{
 const r=service();
 assert.throws(()=>r.c.historyQuery_({sessionScope:'plaza',token:'plaza',warehouse:'desmin',series:['warehouseMovements']}),/autorizada/);
 assert.throws(()=>r.c.historyQuery_({sessionScope:'admin',token:'plaza',warehouse:'plaza',series:['actas']}),/Sesión/);
 assert.throws(()=>r.c.historyQuery_({sessionScope:'plaza',token:'plaza',warehouse:'plaza',series:['actas']}),/válida/);
 assert.equal(r.queries,0);
});
test('la consulta distingue registros confirmados, pendientes y rechazados sin exponer firmas',()=>{
 const r=service();r.archives.set('central',{blendingIncomes:[
  {id:'confirmed',syncState:'synced',requestSignature:'private'},
  {id:'pending',syncState:'pending'},
  {id:'rejected',syncState:'synced',status:'rejected'},
  {id:'bridge',syncState:'synced',bridgePending:true},
  {id:'legacy'}
 ]});
 const result=r.c.historyQuery_({token:'admin',warehouse:'plaza',series:['blendingIncomes']});
 assert.deepEqual(result.rows.map(entry=>entry.confirmed),[true,false,false,false,false]);
 assert.equal(result.rows[0].row.requestSignature,undefined);
 assert.equal(result.rows[1].row.syncState,'pending');
 assert.equal(r.archives.get('central').blendingIncomes[0].requestSignature,'private');
});
test('un traslado antiguo sigue operativo hasta que cada bodega tiene su recepción durable',()=>{
 const r=service(),b=r.book('central');
 b.blendingDeliveries=[{id:'old-ordinary',itemId:'common',quantity:1,createdAt:old,syncState:'synced'},...['production','desmin','obras','selectivos'].map(target=>({id:'transfer-'+target,itemId:'common',quantity:2,createdAt:old,syncState:'synced',exitKind:'warehouse',deliveryType:'TRASLADO A BODEGAS',destinationWarehouseId:target}))];
 r.compact('central');assert.equal(r.book('central').blendingDeliveries.length,4);
 for(const key of ['production','desmin','obras','selectivos'])r.book(key).historyReceipts={warehouseMovements:{['$plaza-transfer-'+key]:{v:'verified'}}};
 assert.equal(r.compact('central').removed,4);assert.equal(r.book('central').blendingDeliveries.length,0);
});
test('un repuesto sin catálogo y una apertura futura se conservan para revisión',()=>{
 const r=service(),b=r.book('production');b.incomes=[income('orphan',4,{partId:'removed-part'}),income('known',2)];
 r.compact('production');assert.equal(r.book('production').incomes[0].id,'orphan');
 const future=service();future.book('production').incomes=[income('initial-future',5,{kind:'initial',fechaISO:new Date(Date.now()+86400000).toISOString().slice(0,10)}),income('old',2)];
 assert.throws(()=>future.compact('production'),/fecha futura/);assert.equal(future.writes,0);
});
test('un cierre archivado sigue impidiendo movimientos de repuestos anteriores al inventario',()=>{
 const r=service(),b=r.book('production');
 b.inventoryCounts=[{id:'closed',origin:'YT29',status:'closed',date:'2020-06-01',closedAt:'2020-06-01T18:00:00Z',createdAt:'2020-06-01T18:00:00Z',rows:[{partId:'part',aliases:['part','spare'],physical:10}]}];
 b.incomes=[income('pre-count',100,{createdAt:'2020-01-01T12:00:00Z',fechaISO:'2020-01-01'})];
 r.compact('production');assert.equal(r.book('production').inventoryCounts.length,0);assert.equal(r.c.productionSpareBalance_(r.book('production'),{partId:'part',origen:'YT29'},r.book('central')),10);
 const response=r.c.productionWarehouseSync_({token:'prod',operationalHistoryV1:true,pending:[{id:randomUUID(),kind:'income',itemId:'spare',quantity:1,personId:'person',createdAt:'2020-01-01T12:00:00Z',fechaISO:'2020-01-01'}]});
 assert.equal(response.receipts[0].status,'rejected');assert.match(response.receipts[0].error,/inventario.*cerrado/);
});

test('el ingreso de recuperación cierra el préstamo de Plaza y ambos conservan su vínculo en SQL',()=>{
 const r=service(),book=r.book('central');
 book.blendingDeliveries=[
  {id:'lost-loan',assetId:'machine',deliveryType:'PRÉSTAMO',quantity:1,createdAt:old,syncState:'synced'},
  {id:'later-delivery',assetId:'machine',deliveryType:'ASIGNACIÓN',quantity:1,createdAt:now,syncState:'synced'}
 ];
 book.blendingIncomes=[
  {id:'recovery',assetId:'machine',loanId:'lost-loan',recoveredLoss:true,receivedState:'Operativo/a',quantity:1,createdAt:old,syncState:'synced'},
  {id:'later-income',assetId:'machine',quantity:1,createdAt:now,syncState:'synced'}
 ];
 assert.equal(r.compact('central').removed,2);
 assert.deepEqual(r.book('central').blendingDeliveries.map(row=>row.id),['later-delivery']);
 assert.deepEqual(r.book('central').blendingIncomes.map(row=>row.id),['later-income']);
 assert.equal(r.archives.get('central').blendingIncomes.find(row=>row.id==='recovery').loanId,'lost-loan');
});

test('un ingreso rechazado, reversado o de otro activo no cierra el préstamo al consolidar',()=>{
 for(const extra of [{status:'rejected'},{reversed:true},{assetId:'another-machine'}]){
  const r=service(),book=r.book('central');
  book.blendingDeliveries=[
   {id:'lost-loan',assetId:'machine',deliveryType:'PRÉSTAMO',quantity:1,createdAt:old,syncState:'synced'},
   {id:'later-delivery',assetId:'machine',deliveryType:'ASIGNACIÓN',quantity:1,createdAt:now,syncState:'synced'}
  ];
  book.blendingIncomes=[{id:'recovery',assetId:'machine',loanId:'lost-loan',recoveredLoss:true,quantity:1,createdAt:old,syncState:'synced',...extra}];
  assert.equal(r.c.historyPins_(book,'central').has('lost-loan'),true);
 }
});

test('el ingreso ligado a un préstamo de bodega consolida sin duplicar el saldo',()=>{
 const r=service(),book=r.book('desmin');book.warehouseRevision=3;
 book.warehouseMovements=[
  movement('lost-loan',-1,1,{kind:'loan',assetId:'machine'}),
  movement('recovery',1,2,{kind:'income',assetId:'machine',loanId:'lost-loan',recoveredLoss:true,receivedState:'Operativo/a'}),
  movement('later',1,3,{assetId:'machine',createdAt:now})
 ];
 const target=vm.runInContext('DESMIN_',r.c),before=r.c.productionWarehouseBalance_(book,common,r.book('central'),target);
 assert.equal(r.compact('desmin').removed,2);
 assert.equal(r.c.productionWarehouseBalance_(r.book('desmin'),common,r.book('central'),target),before);
 assert.deepEqual(r.book('desmin').warehouseMovements.map(row=>row.id),['later']);
 assert.equal(r.archives.get('desmin').warehouseMovements.find(row=>row.id==='recovery').loanId,'lost-loan');
});
