const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const vm=require('node:vm');
const source=readFileSync('backend/apps-script/Code.gs','utf8');
const historySource=readFileSync('backend/apps-script/OperacionHistorial.gs','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
const now=new Date().toISOString();
const auth={role:'admin',username:'admin-fixture',name:'Administrador ficticio'};
const names={plaza:'sk-web-central.json',production:'sk-web-production.json',desmin:'sk-web-desmin.json',obras:'sk-web-obras.json',selectivos:'sk-web-selectivos.json'};

function service({spares=2,history=false}={}){
 const central={updatedAt:now,personal:[],assets:[],blendingDeliveries:[],blendingIncomes:[],parts:[],
  inventoryCriteria:[{id:'common',name:'Pernos',unit:'Unidad'},{id:'decimal',name:'Manguera',unit:'Metro',fractionable:true}],
  inventoryStock:[{id:'stock-common',itemId:'common',quantity:8,updatedAt:now},{id:'stock-decimal',itemId:'decimal',quantity:0.3,updatedAt:now}]};
 const initial={warehouseRevision:2,warehouseMovements:[
  {id:'common-in',itemId:'common',kind:'income',quantity:8,delta:8,revision:1,status:'synced'},
  {id:'decimal-in',itemId:'decimal',kind:'income',quantity:0.3,delta:0.3,revision:2,status:'synced'}
 ],incomes:[],consumptions:[]};
 for(let index=0;index<spares;index++){
  central.parts.push({id:'part-'+index,clase:'YT',detalle:'29',numero:String(index+1),nombre:'Pieza '+index});
  central.inventoryCriteria.push({id:'spare-'+index,name:'Pieza YT29 '+index,isYtSpare:true,spareEquipment:'YT 29',productionPartId:'part-'+index,spareItemNumber:String(index+1),spareItemName:'Pieza '+index});
  initial.incomes.push({id:'initial-'+index,partId:'part-'+index,origen:'YT29',kind:'initial',cantidad:10,fechaISO:'2020-01-01',createdAt:'2020-01-01T12:00:00Z'},
   {id:'income-'+index,partId:'part-'+index,origen:'YT29',kind:'income',cantidad:5,fechaISO:day,createdAt:now});
  initial.consumptions.push({id:'use-'+index,partId:'part-'+index,origen:'YT29',cantidad:2,fechaISO:day,createdAt:now});
 }
 const books=new Map(Object.entries(names).map(([key,name])=>[name,key==='plaza'?plain(central):plain(initial)]));
 const properties=new Map([['SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,transferStartAt:'2020-01-01T00:00:00Z'})]]);
 let locked=false,writes=0,failure='',afterWrite=false;
 const lock={hasLock:()=>locked,waitLock(){assert.equal(locked,false);locked=true},releaseLock(){assert.equal(locked,true);locked=false}};
 function write(id,body){
  assert.equal(locked,true);
  if(failure===id&&!afterWrite){failure='';throw Error('Drive failure before commit')}
  books.set(id,JSON.parse(body));writes++;
  if(failure===id){failure='';throw Error('Response lost after commit')}
 }
 const file=id=>({getId:()=>id,getName:()=>id,getBlob:()=>({getDataAsString:()=>JSON.stringify(books.get(id))}),setContent:body=>write(id,body)});
 const c=vm.createContext({Date,Map,Set,console,LockService:{getScriptLock:()=>lock},MimeType:{PLAIN_TEXT:'text/plain'},
  Utilities:{getUuid:randomUUID,formatDate:()=>day},CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties.get(key)||null,getProperties:()=>Object.fromEntries(properties),setProperty:(key,value)=>properties.set(key,value),deleteProperty:key=>properties.delete(key)})},
  DriveApp:{getFileById:file,createFile:(id,body)=>{write(id,body);return file(id)},getFilesByName:id=>{let found=books.has(id);return{hasNext:()=>found,next:()=>{found=false;return file(id)}}}}});
 vm.runInContext(source+(history?'\n'+historySource:''),c);
 Object.assign(c,{json_:plain,findFile_:()=>names.plaza,completePendingAssetMarks_:()=>false});
 const inventory=q=>c.adminWarehouseInventory_(q,auth);
 const snapshot=warehouse=>inventory({warehouse,mode:'get'});
 const request=(snap,values)=>({warehouse:snap.warehouse,mode:'save',operationId:randomUUID(),sampledAt:snap.sampledAt,
  rows:Object.entries(values).map(([itemId,quantity])=>{const row=snap.rows.find(entry=>entry.itemId===itemId);assert.ok(row,itemId);return{itemId,quantity,observedQuantity:row.quantity,stockRevision:row.stockRevision}})});
 const quantity=(warehouse,itemId)=>c.adminWarehouseQuantity_({warehouse,itemId,mode:'get'},auth).stock;
 return {c,books,inventory,snapshot,request,quantity,book:warehouse=>books.get(names[warehouse]),
  get writes(){return writes},fail:(warehouse,after=false)=>{failure=names[warehouse];afterWrite=after}};
}

function counters(r){
 const result={catalog:0,spareLookup:0,scalarBalance:0,bulkBalance:0};
 for(const [name,key] of [['productionCatalog_','catalog'],['productionSpare_','spareLookup'],['productionWarehouseBalance_','scalarBalance'],['productionPartBalancesByCriterion_','bulkBalance']]){
  const original=r.c[name];r.c[name]=(...args)=>{result[key]++;return original(...args)};
 }
 return result;
}

test('200 repuestos se guardan con reconstrucciones acotadas y una verificación global independiente',t=>{
 const r=service({spares:200}),values=Object.fromEntries(Array.from({length:200},(_,index)=>['spare-'+index,10+index%19]));
 const q=r.request(r.snapshot('production'),values),count=counters(r);
 const result=r.inventory(q),measured={...count};
 t.diagnostic('200 repuestos: '+JSON.stringify(measured));
 assert.equal(result.status,'accepted');assert.equal(result.inventory.count,200);assert.equal(r.writes,1);
 assert.equal(measured.scalarBalance,0,'el lote no recalcula saldos completos por fila');
 assert.equal(measured.spareLookup,0,'el lote no reconstruye el catálogo para resolver cada alias');
 assert.equal(measured.bulkBalance,2,'se calcula al inicio y se verifica de nuevo desde el libro antes de guardar');
 assert.ok(measured.catalog<=12,'los catálogos dependen de los cuatro orígenes, no de 200 filas');
 const book=r.book('production'),central=r.book('plaza');
 for(const row of q.rows){
  const item=central.inventoryCriteria.find(item=>item.id===row.itemId);
  assert.equal(r.c.productionWarehouseBalance_(book,item,central),row.quantity,row.itemId);
  const movement=book.warehouseMovements.find(item=>item.itemId===row.itemId);
  assert.equal(movement.balanceBefore,13);assert.equal(movement.balanceAfter,row.quantity);
  assert.equal(movement.requestSignature,JSON.stringify(['production',row.itemId,row.quantity,row.stockRevision,row.observedQuantity]));
 }
 assert.deepEqual(result.inventory.referenceCuts.map(row=>row.origin),['YT29']);
});

test('un efecto incorrecto en Mecánica se detecta al final y rechaza todo el lote sin escribir',()=>{
 const r=service(),q=r.request(r.snapshot('production'),{common:4,'spare-0':20,'spare-1':21});
 const before=plain(r.book('production')),append=r.c.productionWarehouseAppend_,count=counters(r);
 r.c.productionWarehouseAppend_=(book,row)=>{
  const saved=append(book,row);
  if(row.itemId==='spare-1')book.incomes.push({id:'incorrect-side-effect',kind:'income',partId:'part-1',origen:'YT29',cantidad:1,fechaISO:day});
  return saved;
 };
 assert.throws(()=>r.inventory(q),/ajuste no coincide/);
 assert.equal(count.bulkBalance,2);assert.equal(count.scalarBalance,0);
 assert.deepEqual(r.book('production'),before);assert.equal(r.writes,0);
});

test('un delta incorrecto en el libro de bodega también se detecta antes de guardar',()=>{
 const r=service(),q=r.request(r.snapshot('obras'),{common:4,decimal:0.75});
 const before=plain(r.book('obras')),append=r.c.productionWarehouseAppend_;
 r.c.productionWarehouseAppend_=(book,row)=>{const saved=append(book,row);if(row.itemId==='decimal')saved.delta+=0.25;return saved};
 assert.throws(()=>r.inventory(q),/ajuste no coincide/);
 assert.deepEqual(r.book('obras'),before);assert.equal(r.writes,0);
});

test('una sola revisión o cantidad observada distinta invalida el lote antes de aplicar filas',()=>{
 for(const change of ['revision','quantity']){
  const r=service(),q=r.request(r.snapshot('desmin'),{common:4,decimal:0.75});
  if(change==='revision'){
   r.book('desmin').warehouseMovements.push({id:'later',itemId:'decimal',revision:3,status:'synced',delta:0});r.book('desmin').warehouseRevision=3;
  }else q.rows[1].observedQuantity+=0.01;
  const before=plain(r.book('desmin'));let appended=0;const append=r.c.productionWarehouseAppend_;
  r.c.productionWarehouseAppend_=(...args)=>{appended++;return append(...args)};
  assert.throws(()=>r.inventory(q),/cantidad cambió/);assert.equal(appended,0);
  assert.deepEqual(r.book('desmin'),before);assert.equal(r.writes,0);
 }
});

test('los aliases mantienen un solo saldo y no se cuentan dos veces dentro del lote',()=>{
 const r=service(),central=r.book('plaza');
 central.inventoryCriteria.push({...central.inventoryCriteria.find(row=>row.id==='spare-0'),id:'alias-0',name:'Alias de pieza'});
 const q=r.request(r.snapshot('production'),{'spare-0':20});q.rows.push({...q.rows[0],itemId:'alias-0'});
 assert.throws(()=>r.inventory(q),/repetidos/);assert.equal(r.writes,0);
 q.rows=q.rows.slice(1);assert.equal(r.inventory(q).status,'accepted');
 assert.equal(r.quantity('production','spare-0').quantity,20);assert.equal(r.quantity('production','alias-0').quantity,20);
 const adjustments=r.book('production').incomes.filter(row=>row.source==='admin-quantity');
 assert.equal(adjustments.length,1);assert.equal(adjustments[0].partId,'part-0');assert.equal(adjustments[0].cantidad,7);
});

test('un recibo confirmado se reenvía sin reconstruir mapas ni sobrescribir un movimiento posterior',()=>{
 const r=service(),q=r.request(r.snapshot('production'),{common:7,'spare-0':20});
 r.fail('production',true);assert.throws(()=>r.inventory(q),/Response lost/);
 r.book('production').warehouseMovements.push({id:'later',itemId:'common',revision:5,status:'synced',delta:-1});r.book('production').warehouseRevision=5;
 const count=counters(r),before=plain(r.book('production')),writes=r.writes;
 const result=r.inventory(q);
 assert.equal(result.status,'already-applied');assert.deepEqual(r.book('production'),before);assert.equal(r.writes,writes);
 assert.deepEqual(count,{catalog:0,spareLookup:0,scalarBalance:0,bulkBalance:0});
 assert.throws(()=>r.inventory({...q,rows:q.rows.map((row,index)=>index?row:{...row,quantity:100})}),/identificador/);
});

test('un fallo de Drive conserva todo el lote pendiente y el reintento guarda una sola copia',()=>{
 const r=service(),q=r.request(r.snapshot('production'),{common:0,'spare-0':0,'spare-1':20});
 const before=plain(r.book('production'));r.fail('production');
 assert.throws(()=>r.inventory(q),/Drive failure/);assert.deepEqual(r.book('production'),before);
 assert.equal(r.inventory(q).status,'accepted');assert.equal(r.inventory(q).status,'already-applied');
 assert.equal(r.book('production').warehouseInventories.length,1);assert.equal(r.book('production').warehouseMovements.length,5);
 assert.equal(r.quantity('production','common').quantity,0);assert.equal(r.quantity('production','spare-0').quantity,0);
});

test('cierres, aliases históricos y filas futuras o eliminadas conservan el saldo de referencia',()=>{
 const r=service(),book=r.book('production');
 book.inventoryCounts=[{id:'closed',status:'closed',origin:'YT29',date:'2020-01-02',closedAt:'2020-01-02T12:00:00Z',rows:[{partId:'legacy-0',aliases:['part-0','spare-0'],physical:30}]}];
 book.incomes.push({id:'deleted',partId:'part-0',origen:'YT29',kind:'income',cantidad:1000,fechaISO:day,deleted:true},
  {id:'future',partId:'part-0',origen:'YT29',kind:'income',cantidad:2000,fechaISO:'2099-01-01'});
 const snap=r.snapshot('production');assert.equal(snap.rows.find(row=>row.itemId==='spare-0').quantity,33);
 const q=r.request(snap,{'spare-0':35});assert.equal(r.inventory(q).status,'accepted');
 assert.equal(r.quantity('production','spare-0').quantity,35);
 assert.equal(r.book('production').incomes.filter(row=>row.source==='admin-quantity')[0].cantidad,2);
});

test('el lote conserva bases archivadas y compensa los movimientos rehidratados sin duplicarlos',()=>{
 const r=service({history:true}),book=r.book('production');
 book.historyWarehouseBase={$common:8,$decimal:0.3};
 book.historySpareBase=[{origin:'YT29',partId:'part-0',aliases:['part-0','spare-0'],quantity:50,openingDate:'2020-01-01'}];
 book.historyReceipts={warehouseMovements:{'$common-in':{e:8},'$decimal-in':{e:0.3}},incomes:{'$initial-0':{e:0},'$income-0':{e:5}},consumptions:{'$use-0':{e:-2}}};
 const q=r.request(r.snapshot('production'),{common:10,'spare-0':55});
 assert.equal(q.rows[0].observedQuantity,8);assert.equal(q.rows[1].observedQuantity,50);
 assert.equal(r.inventory(q).status,'accepted');
 assert.equal(r.quantity('production','common').quantity,10);assert.equal(r.quantity('production','spare-0').quantity,55);
 assert.deepEqual(r.book('production').historySpareBase,book.historySpareBase);
});

test('un repuesto aún sin base histórica conserva los filtros aunque otro ya esté archivado',()=>{
 const r=service({history:true}),book=r.book('production');
 book.historySpareBase=[{origin:'YT29',partId:'part-0',aliases:['part-0','spare-0'],quantity:50,openingDate:'2020-01-01'}];
 book.incomes.push({id:'deleted',partId:'part-1',origen:'YT29',kind:'income',cantidad:1000,fechaISO:day,deleted:true},
  {id:'future',partId:'part-1',origen:'YT29',kind:'income',cantidad:2000,fechaISO:'2099-01-01'});
 const actual=r.quantity('production','spare-1');assert.equal(actual.quantity,13);
 const q={mode:'save',warehouse:'production',operationId:randomUUID(),sampledAt:now,
  rows:[{itemId:'spare-1',quantity:20,observedQuantity:actual.quantity,stockRevision:actual.updatedAt}]};
 assert.equal(r.inventory(q).status,'accepted');assert.equal(r.quantity('production','spare-1').quantity,20);
});
