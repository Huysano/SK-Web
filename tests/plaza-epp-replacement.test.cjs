const {entry}=require('./session-fixture.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8'),clone=x=>JSON.parse(JSON.stringify(x));
const seed=()=>({personal:[{id:'person',nombre:'Persona de prueba',documento:'123'}],assets:[],inventoryCriteria:[{id:'gloves',name:'Guantes',isEpp:true,unit:'Par'},{id:'helmet',name:'Casco',isEpp:true,unit:'Unidad'},{id:'tool',name:'Herramienta',isEpp:false}],inventoryStock:['gloves','helmet','tool'].map(itemId=>({id:'stock-'+itemId,itemId,quantity:10})),blendingDeliveries:[],blendingIncomes:[]});
function client(){
 const nodes=new Map(),storage=new Map(),alerts=[],inputs=['yes','no','first'].map(value=>({value,checked:false,required:false}));
 const field={dataset:{},style:{},hidden:true,disabled:true,querySelectorAll:()=>inputs};
 const button={disabled:false},form={elements:Object.fromEntries(['itemId','assetId','quantity','destination','areaActual','destinationLevel','notes','recipientId','recipientCompany'].map(name=>[name,{value:'',dataset:{}}])),querySelector:()=>button};
 form.elements.quantity.value='1';form.elements.recipientId.value='person';form.elements.recipientCompany.value='SK';
 form.elements.bringsReplacement={get value(){return inputs.find(input=>input.checked)?.value||''}};
 nodes.set('#deliveryForm',form);nodes.set('#deliveryReplacementField',field);
 const ctx=vm.createContext({Blob,console,crypto:require('node:crypto').webcrypto,document:{querySelectorAll:()=>[],querySelector:key=>{if(!nodes.has(key))nodes.set(key,{value:'',hidden:false,textContent:'',addEventListener(){}});return nodes.get(key)}},alert:message=>alerts.push(message),window:{SKEntry:entry,alert:message=>alerts.push(message)},sessionStorage:{getItem:()=>null},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout(){},clearTimeout(){}});
 const start=read('plaza/plaza.js').split('  injectItemSearchStyle();setupDeliveryForm();')[0];
 vm.runInContext(read('spare-groups.js'),ctx);vm.runInContext(read('asset-record-rules.js'),ctx);vm.runInContext(read('asset-history.js'),ctx);
 vm.runInContext(start+`\nmovementShift=()=>({});validateDeliveryRecipient=()=>true;renderRecentQueries=()=>{};updatePendingBadge=()=>{};discardDeliveryForm=()=>{};sync=()=>{};clearItemSearch=form=>{form.elements.itemId.value=''};updateDeliveryFields=()=>updateDeliveryReplacementField(findItem($('#deliveryForm').elements.itemId.value));downloadBlob=(blob,name)=>window.lastDownload={blob,name};window.audit={mode:(value,target='production')=>{deliveryMode=value;warehouseId=target},income:validateIncomeBatch,catalog:deliveryCatalog,picker:deliveryPickerItems,get:()=>data,set:value=>{data=value},draft:()=>deliveryDraft,prepare:rows=>{deliveryDraft=rows},update:()=>updateDeliveryFields(),pick:selectDeliveryItem,capture:currentDeliveryItem,add:addDeliveryItem,save:()=>saveDeliveryBatch($('#deliveryForm')),label:deliveryReplacementLabel,report:deliveryReportRow,card:queryMovementCard,excel:exportDeliveriesExcel,pdf:exportDeliveriesPdf};})();`,ctx);
 ctx.window.SKPlazaLocal={write:async next=>storage.set('skPlazaData',JSON.stringify(next))};
 const api=ctx.window.audit;api.set(seed());
 return {api,ctx,form,field,inputs,storage,alerts,select(id){form.elements.itemId.value=id;api.update()},answer(value){inputs.forEach(input=>input.checked=input.value===value)}};
}
test('EPP requires an explicit answer and changing items clears it',()=>{
 const c=client();c.select('gloves');assert.equal(c.field.hidden,false);assert.equal(c.field.disabled,false);assert.ok(c.inputs.every(i=>i.required&&!i.checked));
 c.answer('yes');c.api.update();assert.equal(c.form.elements.bringsReplacement.value,'yes');
 c.select('helmet');assert.equal(c.form.elements.bringsReplacement.value,'');
 c.answer('no');c.select('tool');assert.equal(c.field.hidden,true);assert.equal(c.field.disabled,true);assert.ok(c.inputs.every(i=>!i.required&&!i.checked));
 c.select('gloves');assert.equal(c.form.elements.bringsReplacement.value,'');
});
test('capture rejects missing answers; YES and NO remain distinct; non-EPP has no field',()=>{
 const c=client();c.select('gloves');assert.equal(c.api.capture(),null);assert.match(c.alerts.at(-1),/TRAE REPOSICIÓN/);
 c.answer('yes');assert.equal(c.api.capture().bringsReplacement,true);c.answer('no');assert.equal(c.api.capture().bringsReplacement,false);
 c.select('tool');assert.equal(Object.hasOwn(c.api.capture(),'bringsReplacement'),false);
});
test('adding multiple items preserves each answer and clears the next item',()=>{
 const c=client();c.select('gloves');c.answer('yes');c.api.add();assert.equal(c.api.draft()[0].bringsReplacement,true);assert.equal(c.form.elements.bringsReplacement.value,'');assert.equal(c.field.hidden,true);
 c.select('helmet');c.answer('no');c.api.add();assert.equal(c.api.draft()[1].bringsReplacement,false);assert.equal(c.form.elements.bringsReplacement.value,'');
 c.select('tool');c.api.add();assert.equal(Object.hasOwn(c.api.draft()[2],'bringsReplacement'),false);
});
test('batch validation blocks an unanswered EPP before changing stock or saving',async()=>{
 const c=client(),before=clone(c.api.get());c.api.prepare([{itemId:'gloves',itemName:'Guantes',quantity:1}]);assert.equal(await c.api.save(),false);assert.deepEqual(clone(c.api.get()),before);assert.equal(c.storage.size,0);assert.match(c.alerts.at(-1),/TRAE REPOSICIÓN/);
 c.api.prepare([]);c.select('gloves');assert.equal(await c.api.save(),false);assert.deepEqual(clone(c.api.get()),before);
});
test('mixed batch persists all three answers offline and through the real sync merge',async()=>{
 const c=client(),initial=c.api.get();
 initial.inventoryCriteria.push({id:'filters',name:'Prefiltros',isEpp:true,unit:'Unidad'});
 initial.inventoryStock.push({id:'stock-filters',itemId:'filters',quantity:10});
 let cloud=clone(initial);
 for(const [id,answer] of [['gloves','yes'],['helmet','no'],['filters','first'],['tool',null]]){c.select(id);if(answer)c.answer(answer);c.api.add()}
 assert.equal(await c.api.save(),true);const local=JSON.parse(c.storage.get('skPlazaData'));
 assert.deepEqual(local.blendingDeliveries.map(r=>r.bringsReplacement),[true,false,'first-delivery',undefined]);assert.deepEqual(local.inventoryStock.map(r=>r.quantity),[9,9,9,9]);
 const ctx=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});vm.runInContext(read('backend/apps-script/Code.gs'),ctx);
 ctx.findFile_=()=> 'file';ctx.readFile_=()=>clone(cloud);ctx.writeFile_=(_,next)=>{cloud=clone(next)};ctx.json_=clone;ctx.verifyToken_=()=>({document:'operator',role:'plaza_operator'});
 const sync=()=>ctx.plazaSync_({token:'test',syncProtocol:'plaza-receipts-v1',data:{blendingDeliveries:clone(local.blendingDeliveries).map(row=>row.itemId==='tool'?{...row,bringsReplacement:'first-delivery'}:row)}});
 sync();sync();assert.deepEqual(cloud.blendingDeliveries.map(r=>r.bringsReplacement),[true,false,'first-delivery',undefined]);assert.deepEqual(cloud.inventoryStock.map(r=>r.quantity),[9,9,9,9]);
});
test('old records stay unrecorded, and queries and exports preserve the answer',async()=>{
 const c=client(),date=new Date().toISOString(),rows=[true,false,undefined,'first-delivery'].map((answer,i)=>({id:'r'+i,itemId:'gloves',itemName:'Guantes',recipientId:'person',quantity:1,createdAt:date,...(answer===undefined?{}:{bringsReplacement:answer})}));
 c.api.get().blendingDeliveries=rows;assert.deepEqual(rows.map(c.api.label),['SÍ','NO','Sin registrar','PRIMERA ENTREGA']);assert.equal(c.api.label({itemId:'tool'}),'');assert.equal(c.api.label({itemId:'gloves',queryType:'INGRESO'}),'');assert.equal(c.api.label({itemId:'gloves',movementType:'DEVOLUCIÓN'}),'');
 assert.deepEqual(rows.map(r=>c.api.report(r).reposicion),['SÍ','NO','Sin registrar','PRIMERA ENTREGA']);for(const row of rows)assert.match(c.api.card({...row,queryType:'ENTREGA'}),/Trae reposición:/);
 c.api.excel();let text=await c.ctx.window.lastDownload.blob.text();assert.match(text,/TRAE REPOSICIÓN/);assert.match(text,/>NO<\/Data>/);assert.match(text,/>Sin registrar<\/Data>/);assert.match(text,/>PRIMERA ENTREGA<\/Data>/);
 c.api.pdf();text=await c.ctx.window.lastDownload.blob.text();assert.match(text,/Trae reposici/);assert.match(text,/NO/);assert.match(text,/PRIMERA\) Tj ET\n[^\n]*\(ENTREGA\)/);assert.equal(Object.hasOwn(rows[2],'bringsReplacement'),false);
});

test('loans hide and clear replacement controls and exclude EPP even if the criterion enables loans',()=>{
 const c=client();c.api.get().inventoryCriteria.forEach(item=>item.allowLoan=true);
 c.select('gloves');c.answer('yes');c.api.mode('loan');c.api.update();
 assert.equal(c.field.hidden,true);assert.equal(c.field.disabled,true);assert.equal(c.field.style.display,'none');
 assert.ok(c.inputs.every(input=>!input.checked&&!input.required));
 assert.deepEqual(Array.from(c.api.catalog(),item=>item.id),['tool']);
 assert.equal(c.api.capture(),null);
 c.api.mode('assignment');c.api.update();assert.equal(c.field.hidden,false);
 assert.equal(c.api.capture(),null);c.answer('no');assert.equal(c.api.capture().bringsReplacement,false);
});

test('fixed assets never require replacement even when also flagged EPP',async()=>{
 const c=client(),criterion={id:'saw',name:'Motosierra',isFixedAsset:true,isEpp:true,allowLoan:true};
 c.api.get().inventoryCriteria.push(criterion);c.api.get().assets.push({id:'saw-1',clase:'Motosierra',serial:'TEST',ubicacion:'Bodega de Superficie'});
 c.select('gloves');c.answer('yes');c.select('saw');
 assert.equal(c.field.hidden,true);assert.ok(c.inputs.every(input=>!input.required&&!input.checked));
 c.form.elements.assetId.value='saw-1';c.form.elements.destination.value='A cargo de ARIS MINING';
 assert.equal(c.api.capture(),null);
 c.api.mode('loan');c.api.update();assert.equal(c.field.hidden,true);
 const loan=c.api.capture();assert.equal(loan.quantity,1);assert.equal(Object.hasOwn(loan,'bringsReplacement'),false);
 c.api.prepare([{...loan,bringsReplacement:true}]);c.form.elements.itemId.value='';
 assert.equal(await c.api.save(),true);
 assert.equal(Object.hasOwn(c.api.get().blendingDeliveries[0],'bringsReplacement'),false);
 assert.equal(c.api.get().assets[0].ubicacion,'A cargo de ARIS MINING');
});

test('consultations never request replacement for assets or loans with old replacement data',()=>{
 const c=client();
 for(const row of [{itemId:'gloves',assetId:'asset',bringsReplacement:true},{itemId:'gloves',deliveryType:'PRÉSTAMO',bringsReplacement:false},{itemId:'gloves',deliveryType:'PRÉSTAMO'}]){
  const before=clone(row);assert.equal(c.api.label(row),'');assert.equal(c.api.report(row).reposicion,'No aplica');assert.deepEqual(row,before);
 }
});

test('elegir un elemento crea la tarjeta y libera el selector antes de completar la reposición',async()=>{
 const c=client(),pick=id=>{c.form.elements.itemId.value=id;c.api.pick()};
 pick('gloves');
 assert.equal(c.form.elements.itemId.value,'');
 assert.equal(c.api.draft()[0].quantity,1);
 assert.equal(c.api.draft()[0].bringsReplacement,undefined);
 assert.equal(await c.api.save(),false);
 c.api.draft()[0].bringsReplacement=false;c.api.draft()[0].quantity=3;
 pick('tool');pick('gloves');
 assert.deepEqual(Array.from(c.api.draft(),row=>[row.itemId,row.quantity,row.bringsReplacement]),[['gloves',3,false],['tool',1,undefined]]);
 assert.match(c.alerts.at(-1),/No puedes agregar el mismo elemento/);
 assert.equal(await c.api.save(),true);
 const saved=JSON.parse(c.storage.get('skPlazaData'));
 assert.deepEqual(saved.blendingDeliveries.map(row=>[row.itemId,row.quantity,row.balanceAfter]),[['gloves',3,7],['tool',1,9]]);
});

test('En traslados, el EPP se ve en el buscador sin poder seleccionarse ni descontar existencias',async()=>{
 const c=client();c.api.mode('warehouse');const original=clone(c.api.get());
 assert.ok(c.api.picker().some(item=>item.id==='gloves'));
 assert.ok(!c.api.catalog().some(item=>item.id==='gloves'));
 c.api.prepare([{itemId:'gloves',quantity:1,exitKind:'warehouse',destinationWarehouseId:'production',deliveryType:'TRASLADO A BODEGAS'}]);
 c.form.elements.recipientCompany.value='';
 assert.equal(await c.api.save(),false);
 assert.deepEqual(clone(c.api.get()),original);
});

test('Un traslado de bodega se guarda sin empresa receptora y conserva el responsable y los saldos',async()=>{
 const c=client();c.api.mode('warehouse');c.form.elements.recipientCompany.value='';
 c.api.prepare([{itemId:'tool',quantity:2,exitKind:'warehouse',destinationWarehouseId:'production',deliveryType:'TRASLADO A BODEGAS'}]);
 assert.equal(await c.api.save(),true,c.alerts.join(' '));
 const movement=c.api.get().blendingDeliveries[0];
 assert.equal(movement.recipientId,'person');assert.equal(movement.balanceBefore,10);assert.equal(movement.balanceAfter,8);
 assert.equal(Object.hasOwn(movement,'recipientCompany'),false);
 assert.equal(c.api.report(movement).empresa,'No aplica');
});

test('La bodega autorizada controla ingresos y entregas, y ambos extremos de un traslado al trabajar offline',async()=>{
 const c=client(),tool=c.api.get().inventoryCriteria.find(item=>item.id==='tool');
 tool.allowedWarehouses=['plaza','production'];
 c.api.mode('warehouse','desmin');
 assert.ok(c.api.picker().some(item=>item.id==='tool'));assert.ok(!c.api.catalog().some(item=>item.id==='tool'));
 c.api.mode('warehouse','production');assert.ok(c.api.catalog().some(item=>item.id==='tool'));
 assert.doesNotThrow(()=>c.api.income([{itemId:'tool',quantity:1}]));
 tool.allowedWarehouses=['production'];
 assert.throws(()=>c.api.income([{itemId:'tool',quantity:1}]),/Plaza Blending/);
 for(const mode of ['warehouse','assignment']){
  c.api.mode(mode);assert.ok(!c.api.catalog().some(item=>item.id==='tool'));
  c.api.prepare([{itemId:'tool',quantity:2,...(mode==='warehouse'?{exitKind:'warehouse',destinationWarehouseId:'production',deliveryType:'TRASLADO A BODEGAS'}:{exitKind:'delivery'})}]);
  assert.equal(await c.api.save(),false);
 }
 assert.equal(c.api.get().blendingDeliveries.length,0);assert.equal(c.api.get().inventoryStock.find(row=>row.itemId==='tool').quantity,10);
 delete tool.allowedWarehouses;c.api.mode('warehouse','desmin');assert.ok(c.api.catalog().some(item=>item.id==='tool'));
});
