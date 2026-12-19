const {entry}=require('./session-fixture.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../plaza/plaza.js'),'utf8').split('  injectItemSearchStyle();setupDeliveryForm();')[0];
function client(wide=false){
 const nodes=new Map(),alerts=[],downloads=[],radios={delivery:['all','epp','assets','reversals'],income:['all','reversals']};
 for(const kind of Object.keys(radios))radios[kind]=radios[kind].map(value=>({value,checked:value==='all'}));
 const blank=()=>({value:'',textContent:'',innerHTML:'',addEventListener(){},append(){},replaceChildren(){this.innerHTML=''},setAttribute(name,value){this[name]=value}});
 const node=key=>{if(!nodes.has(key))nodes.set(key,blank());return nodes.get(key)};
 for(const kind of ['delivery','income']){
  const label={classList:{contains:()=>false},_refreshItemSearch(){},_clearItemSearch(){select.value=''}},select={value:'',innerHTML:'',closest:()=>label};
  nodes.set('#'+kind+'HistoryQueryForm',{elements:{itemId:select}});
  node('#'+kind+'DateFrom').value='2026-10-01';node('#'+kind+'DateTo').value='2026-10-02';
 }
 const data={personal:[{id:'p',nombre:'Persona de prueba',documento:'1',empresa:'SK',area:'Producción'},{id:'op',nombre:'Bodega de prueba',documento:'2'}],assets:[],inventoryStock:[],inventoryCriteria:[{id:'b4',name:'Barreno 4 ft'},{id:'b6',name:'Barreno 6 ft'},{id:'epp',name:'Guantes',isEpp:true},{id:'asset',name:'Taladro',isFixedAsset:true}],blendingDeliveries:[],blendingIncomes:[]};
 const row=(id,itemId,date,extra={})=>({id,itemId,itemName:data.inventoryCriteria.find(x=>x.id===itemId)?.name,quantity:2,createdAt:date,recipientId:'p',broughtById:'p',operatorId:'op',operatorDocument:'2',notes:id,...extra});
 for(const [kind,store] of [['delivery','blendingDeliveries'],['income','blendingIncomes']])data[store]=[
  row(kind+'-start','b4','2026-10-01T00:00:00'),row(kind+'-end','b4','2026-10-02T23:59:59.999'),row(kind+'-other','b6','2026-10-02T12:00:00'),
  row(kind+'-old','b4','2026-09-01T12:00:00'),row(kind+'-later','b4','2026-10-03T00:00:00'),row(kind+'-deleted','b4','2026-10-02T12:00:00',{deleted:true}),
  row(kind+'-pending','b4','2026-10-02T14:00:00',{syncState:'pending'}),row(kind+'-reversed','b4','2026-10-02T13:00:00',{reversed:true}),
  row(kind+'-reversal','b4','2026-10-02T15:00:00',{movementType:'REVERSIÓN',originalCreatedAt:'2026-10-02T13:00:00',balanceBefore:5,balanceAfter:7,stockDelta:2}),
  row(kind+'-return','b4','2026-10-02T16:00:00',{movementType:'DEVOLUCIÓN'}),row(kind+'-legacy',undefined,'2026-10-02T10:00:00',{itemName:'BÁRRENO 4 FT'}),
  row(kind+'-different-id','b6','2026-10-02T11:00:00',{itemName:'Barreno 4 ft'}),row(kind+'-bad-date','b4','invalid'),
  row(kind+'-epp','epp','2026-10-02T11:00:00'),row(kind+'-asset','asset','2026-10-02T11:00:00')
 ];
 const ctx=vm.createContext({Blob,console,navigator:{onLine:true},alert:message=>alerts.push(message),document:{querySelector:key=>{const match=key.match(/^#(delivery|income)CategoryFilter input\[value="all"\]$/);return match?radios[match[1]][0]:node(key)},querySelectorAll:key=>{const match=key.match(/^#(delivery|income)CategoryFilter input$/);return match?radios[match[1]]:[]}},window:{SKEntry:entry,matchMedia:()=>({matches:wide,addEventListener(){}}),alert:message=>alerts.push(message)},sessionStorage:{getItem:()=>null},localStorage:{getItem:()=>null},setTimeout(){},clearTimeout(){},crypto:{}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../produccion/history-query.js'),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../asset-history.js'),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../asset-record-rules.js'),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../spare-groups.js'),'utf8'),ctx);
 ctx.window.SKSparePicker={mount:(form,options)=>options};
 vm.runInContext(source+`\ndownloadBlob=(blob,name)=>window.capture(blob,name);window.audit={picker:id=>setupItemSearch({id},'Elemento'),deliveryMode:value=>{deliveryMode=value},movementTimes,resetMovementTime,setRole:role=>{user={role}},set:value=>{data=value},sort:recentSort,priority:changeRecentPriority,rows:recentQueryRows,render:renderRecentQueries,reset:resetRecentFilters,excel:exportMovementExcel,pdf:exportMovementPdf,connectHistory:request=>{token='plaza-session';post=request},view:value=>{currentView=value},history:query=>plazaHistory().load(query)};})();`,ctx);
 ctx.window.capture=(blob,name)=>downloads.push({blob,name});ctx.window.audit.set(data);
 return{api:ctx.window.audit,data,node,alerts,downloads,select(kind,id){node('#'+kind+'HistoryQueryForm').elements.itemId.value=id},category(value,kind='delivery'){radios[kind].forEach(r=>r.checked=r.value===value)}};
}
test('exact catalog IDs and inclusive dates apply independently to deliveries and incomes',()=>{
 const c=client(),before=JSON.stringify(c.data);
 for(const kind of ['delivery','income']){
  c.select(kind,'b4');const ids=Array.from(c.api.rows(kind),r=>r.id);
  for(const suffix of ['start','end','pending','reversed','reversal','legacy'])assert.ok(ids.includes(kind+'-'+suffix),suffix);
  for(const suffix of ['other','old','later','deleted','different-id','bad-date'])assert.ok(!ids.includes(kind+'-'+suffix),suffix);
  assert.equal(ids.includes(kind+'-return'),kind==='income');
 }
 assert.equal(JSON.stringify(c.data),before,'consulting does not change movements, pending data or balances');
 c.select('delivery','b6');assert.ok(c.api.rows('delivery').every(r=>r.itemId==='b6'));assert.ok(c.api.rows('income').every(r=>r.itemId==='b4'||!r.itemId));
});
test('Plaza loads archived movements only for the requested view and exports without changing operational stock or queues',async()=>{
 const c=client(),calls=[];
 const pending={id:'pending',itemId:'b4',itemName:'Barreno 4 ft',quantity:2,createdAt:'2026-10-02T14:00:00',syncState:'pending'};
 c.data.historyState={version:1,epoch:1};c.data.blendingDeliveries=[pending];c.data.blendingIncomes=[];c.data.inventoryStock=[{itemId:'b4',quantity:7}];
 const archived={id:'archived',itemId:'b4',itemName:'Barreno 4 ft',quantity:3,createdAt:'2026-10-01T14:00:00',syncState:'synced'};
 c.api.connectHistory(async request=>{calls.push(request);return {ok:true,protocol:'history-v1',offset:0,total:2,hasMore:false,archivedAt:'2026-12-13T18:00:00Z',revision:'revision-1',rows:[{series:'blendingDeliveries',confirmed:true,row:archived},{series:'blendingDeliveries',confirmed:true,row:{...pending,quantity:99,syncState:'synced'}}]}});
 const before=JSON.stringify(c.data);c.api.render();assert.equal(calls.length,0);
 c.api.view('recentDeliveries');c.api.render();assert.equal(calls.length,1);assert.equal(c.node('#exportDeliveriesExcel').disabled,true);
 await c.api.history({series:['blendingDeliveries'],from:'2026-10-01',to:'2026-10-02'});
 assert.equal(calls[0].token,'plaza-session');assert.equal(calls[0].sessionScope,'plaza');assert.equal(calls[0].warehouse,'plaza');
 assert.deepEqual(Array.from(c.api.rows('delivery'),row=>[row.id,row.quantity]),[['pending',2],['archived',3]]);
 assert.equal(c.node('#exportDeliveriesExcel').disabled,false);c.api.excel('delivery');
 const text=await c.downloads.at(-1).blob.text();assert.match(text,/Barreno 4 ft/);assert.equal((text.match(/<Row[ >]/g)||[]).length,3);
 assert.equal(JSON.stringify(c.data),before);assert.equal(calls.length,1);
});
test('Plaza keeps archived reversal pairs together across dates and labels unconfirmed copies in exports',async()=>{
 const c=client(),calls=[],series='blendingDeliveries';
 c.data.historyState={version:1,epoch:1};c.data.blendingDeliveries=[];c.data.blendingIncomes=[];
 const original={id:'original',itemId:'b4',itemName:'Barreno 4 ft',quantity:3,createdAt:'2026-09-01T14:00:00',reversed:true,reversalMovementId:'reverse',syncState:'synced'};
 const reversal={...original,id:'reverse',createdAt:'2026-10-01T14:00:00',reversed:false,reversalMovementId:'',reversalOf:'original',movementType:'REVERSIÓN'};
 const ambiguous={...original,id:'unknown',createdAt:'2026-10-01T14:00:00',reversed:false,reversalMovementId:'',syncState:undefined};
 c.api.connectHistory(async request=>{calls.push(request);const rows=request.id?[{series,confirmed:true,row:original}]:[{series,confirmed:true,row:reversal},{series,confirmed:false,row:ambiguous}];return {ok:true,protocol:'history-v1',offset:0,total:rows.length,hasMore:false,archivedAt:'2026-12-13T18:00:00Z',revision:'revision-1',rows}});
 const before=JSON.stringify(c.data);c.api.view('recentDeliveries');c.api.render();
 await c.api.history({series:[series],from:'2026-10-01',to:'2026-10-02'});
 assert.equal(calls.length,2);assert.equal(calls[1].id,'original');assert.equal(calls[1].from,undefined);
 assert.match(c.node('#recentDeliveriesList').innerHTML,/SIN CONFIRMAR/);
 c.api.excel('delivery');assert.match(await c.downloads.at(-1).blob.text(),/SIN CONFIRMAR/);
 c.category('reversals');c.api.render();assert.deepEqual(Array.from(c.api.rows('delivery'),row=>row.id),['original','reverse']);
 c.api.excel('delivery');assert.equal((String(await c.downloads.at(-1).blob.text()).match(/<Row[ >]/g)||[]).length,3);
 assert.equal(JSON.stringify(c.data),before);
});
test('time, category, historical ranges, all elements and inverted dates compose with the element filter',()=>{
 const c=client();c.select('delivery','b4');c.node('#deliveryTimeFrom').value='12:00';c.node('#deliveryDateFrom').value='2026-10-02';c.node('#deliveryTimeTo').value='14:00';
 assert.deepEqual(Array.from(c.api.rows('delivery'),r=>r.id),['delivery-pending','delivery-reversed']);
 c.category('epp');assert.equal(c.api.rows('delivery').length,0);c.select('delivery','');assert.deepEqual(Array.from(c.api.rows('delivery'),r=>r.id),[]);
 c.node('#deliveryTimeFrom').value='';assert.deepEqual(Array.from(c.api.rows('delivery'),r=>r.id),['delivery-epp']);
 c.category('assets');assert.deepEqual(Array.from(c.api.rows('delivery'),r=>r.id),['delivery-asset']);
 c.category('all');c.select('income','b4');c.node('#incomeDateFrom').value='2026-09-01';c.node('#incomeDateTo').value='2026-09-01';assert.deepEqual(Array.from(c.api.rows('income'),r=>r.id),['income-old']);
 c.node('#incomeDateFrom').value='2026-10-03';assert.equal(c.api.rows('income').length,0);c.api.render();assert.match(c.node('#recentIncomesCount').textContent,/fecha inicial/);
 c.api.excel('income');assert.equal(c.downloads.length,0);assert.match(c.alerts.at(-1),/No hay ingresos/);
});
test('cards, Excel and PDF share the selected rows and retain reversal information',async()=>{
 const c=client();
 for(const kind of ['delivery','income']){
  c.select(kind,'b4');c.api.render();const list=c.node(kind==='delivery'?'#recentDeliveriesList':'#recentIncomesList').innerHTML;
  assert.match(list,/Barreno 4 ft/);assert.doesNotMatch(list,/Barreno 6 ft/);assert.match(list,/REVERSADO/);assert.match(list,/REVERSIÓN/);
  c.api.excel(kind);const excel=c.downloads.at(-1),xml=await excel.blob.text();
  assert.match(excel.name,/_barreno_4_ft\.xls$/);assert.equal((xml.match(/<Row[ >]/g)||[]).length,c.api.rows(kind).length+1);
  assert.match(xml,new RegExp(kind+'-start'));assert.match(xml,new RegExp(kind+'-end'));assert.doesNotMatch(xml,new RegExp(kind+'-other'));assert.doesNotMatch(xml,new RegExp(kind+'-old'));assert.doesNotMatch(xml,new RegExp(kind+'-deleted'));assert.match(xml,/REVERSADO/);
  if(kind==='income'){assert.match(xml,/QUIÉN TRAE/);assert.match(xml,/REGISTRADO POR/);assert.match(xml,/BODEGUERO\/A DE TURNO/);assert.match(xml,/Persona de prueba/);assert.doesNotMatch(xml,/TRAE REPOSICIÓN/)}
  c.api.pdf(kind);const pdf=c.downloads.at(-1),text=await pdf.blob.text();assert.match(pdf.name,/_barreno_4_ft\.pdf$/);assert.ok(text.startsWith('%PDF-1.4'));assert.match(text,new RegExp('REGISTROS: '+c.api.rows(kind).length));assert.match(text,/BARRENO 4 FT/);assert.doesNotMatch(text,new RegExp(kind+'-other'));assert.match(text,/REVERSADO/);
  if(process.env.PLAZA_QA_OUTPUT){fs.mkdirSync(process.env.PLAZA_QA_OUTPUT,{recursive:true});fs.writeFileSync(path.join(process.env.PLAZA_QA_OUTPUT,pdf.name),Buffer.from(await pdf.blob.arrayBuffer()));fs.writeFileSync(path.join(process.env.PLAZA_QA_OUTPUT,excel.name),xml)}
 }
});
test('clearing restores each default date range and removes the selected element and times',()=>{
 const c=client();c.category('epp');
 for(const kind of ['delivery','income']){c.select(kind,'b4');c.node('#'+kind+'TimeFrom').value='12:00';c.api.reset(kind);assert.equal(c.node('#'+kind+'HistoryQueryForm').elements.itemId.value,'');assert.equal(c.node('#'+kind+'TimeFrom').value,'');assert.equal(c.node('#'+kind+'TimeTo').value,'');const start=new Date(c.node('#'+kind+'DateFrom').value+'T12:00:00'),end=new Date(c.node('#'+kind+'DateTo').value+'T12:00:00');assert.equal(Math.round((end-start)/86400000),29)}
});

test('columns append in tap order, direction stays in place, and only the line changes priority',async()=>{
 for(const [kind,store] of [['delivery','blendingDeliveries'],['income','blendingIncomes']]){
  const c=client();
  const row=(id,itemName,quantity,hour)=>({id,itemName,quantity,createdAt:'2026-10-01T'+hour+':00:00'});
  c.data[store]=[row('a','Tuerca',2,'10'),row('b','Broca',10,'11'),row('c','Broca',3,'09')];
  const ids=()=>Array.from(c.api.rows(kind),r=>r.id);
  const tap=key=>c.api.sort(kind,key),change=(key,action)=>c.api.priority(kind,key,action);
  assert.deepEqual(ids(),['b','a','c']);
  tap('item');tap('date');assert.deepEqual(ids(),['c','b','a']);
  tap('date');assert.deepEqual(ids(),['b','c','a']);
  tap('item');assert.deepEqual(ids(),['a','b','c']);
  tap('quantity');change('quantity','left');assert.deepEqual(ids(),['a','c','b']);
  change('quantity','left');assert.deepEqual(ids(),['a','c','b']);
  tap('quantity');assert.deepEqual(ids(),['b','c','a']);
  change('quantity','right');change('item','remove');assert.deepEqual(ids(),['b','c','a']);
  c.api.render();
  assert.match(c.node('#'+kind+'SortStatus').innerHTML,/1\. Cantidad[\s\S]*2\. Fecha y hora/);
  c.api.excel(kind);const xml=await c.downloads.at(-1).blob.text();
  assert.ok(xml.indexOf('Broca')<xml.indexOf('Tuerca'));
  change('quantity','remove');change('date','remove');assert.deepEqual(ids(),['b','a','c']);
  c.api.render();assert.match(c.node('#'+kind+'SortStatus').innerHTML,/Más recientes primero/);
  tap('date');assert.deepEqual(ids(),['c','a','b']);
  c.api.reset(kind);c.api.render();assert.match(c.node('#'+kind+'SortStatus').innerHTML,/Más recientes primero/);
 }
});
test('entregas con la misma fecha exacta siguen el orden de registro en ambos sentidos',async()=>{
 const c=client(),time='2026-10-01T18:08:00.000';
 const delivery=(id,createdAt,before,quantity=1)=>({id,itemId:'epp',itemName:'Prefiltro FESI 7030',quantity,createdAt,
  balanceBefore:before,balanceAfter:before-quantity,notes:id});
 const rows=[delivery('anterior','2026-10-01T17:43:00',83),
  ...[82,81,80,79,78].map(n=>delivery('entrega-'+n,time,n)),delivery('posterior','2026-10-02T10:22:00',77)];
 c.data.blendingDeliveries=rows;
 const ids=()=>Array.from(c.api.rows('delivery'),r=>r.id),ascending=rows.map(r=>r.id),descending=ascending.slice().reverse();
 assert.deepEqual(ids(),descending);
 c.api.excel('delivery');
 const xml=await c.downloads.at(-1).blob.text();
 assert.ok(xml.indexOf('entrega-78')<xml.indexOf('entrega-82'));
 c.api.sort('delivery','date');assert.deepEqual(ids(),ascending);
 c.api.sort('delivery','date');assert.deepEqual(ids(),descending);
 c.api.sort('delivery','balance');c.api.sort('delivery','balance');
 assert.deepEqual(ids().slice(1,-1),ascending.slice(1,-1),'el criterio secundario explícito prevalece al desempatar');
 assert.deepEqual(rows.map(r=>r.id),ascending);
});
test('reversals include each matching original and counterpart across dates in the view and exports',async()=>{
 for(const [kind,store] of [['income','blendingIncomes'],['delivery','blendingDeliveries']]){
  const c=client(),base={itemId:'b4',itemName:'Barreno 4 ft',quantity:2,createdAt:'2026-10-01T12:00:00'};
  c.data[store]=[{...base,id:'first',notes:'original-uno',createdAt:'2026-09-05T12:00:00',reversalMovementId:'undo1',reversed:true},
   {...base,id:'other',notes:'movimiento-normal'}, {...base,id:'undo2',reversalOf:'second',movementType:'REVERSIÓN',createdAt:'2026-10-05T12:00:00'},
   {...base,id:'undo1',notes:'contra-uno',reversalOf:'first',createdAt:'2026-10-02T12:00:00',movementType:'REVERSIÓN'},
   {...base,id:'second',reversado:true},{...base,id:'legacy',reversado:true},
   {...base,id:'third',createdAt:'2026-10-07T10:00:00',reversado:true},
   {...base,id:'deleted',deleted:true,reversed:true},{...base,id:'unrelated',movementType:'DEVOLUCIÓN'}];
  c.category('reversals',kind);assert.deepEqual(Array.from(c.api.rows(kind),r=>r.id),['second','undo2','first','undo1','legacy']);
  c.api.render();assert.match(c.node(kind==='delivery'?'#recentDeliveriesCount':'#recentIncomesCount').textContent,/5 .*Reversiones/);
  for(const exportAs of ['excel','pdf']){
   c.api[exportAs](kind);const out=c.downloads.at(-1);assert.match(out.name,/_REVERSIONES\./);
   const content=await out.blob.text();assert.match(content,/original-uno/);assert.match(content,/contra-uno/);
   assert.doesNotMatch(content,/movimiento-normal/);
  }
  c.select(kind,'b6');assert.equal(c.api.rows(kind).length,0);
 }
});

test('hora del movimiento admite segundos o minutos y conserva la hora real del guardado',()=>{
 const {api}=client();api.setRole('plaza_assistant');
 const form={elements:{movementDay:{},movementHour:{}}};
 api.resetMovementTime(form);assert.equal(form.elements.movementHour.step,'1');
 const now=new Date('2026-11-25T19:15:32.481Z');
 assert.equal(api.movementTimes(form,now).createdAt,now.toISOString());
 form.elements.movementDay.value='2026-11-23';
 form.elements.movementHour.value='18:08:47';
 let time=api.movementTimes(form,now);
 assert.equal(time.createdAt,'2026-11-23T23:08:47.000Z');assert.equal(time.recordedAt,now.toISOString());
 form.elements.movementHour.value='18:08';
 assert.equal(api.movementTimes(form,now).createdAt,'2026-11-23T23:08:00.000Z');
 form.elements.movementDay.value='2026-11-25';form.elements.movementHour.value='14:15:33';
 assert.throws(()=>api.movementTimes(form,now),/futuras/);
});
test('consulta y exportación muestran los segundos; solo un identificador compartido vincula los renglones',async()=>{
 for(const wide of [false,true]){
  const c=client(wide),base={itemId:'epp',itemName:'Prefiltro FESI 7030',quantity:1,createdAt:'2026-10-01T23:08:17.500Z'};
  c.data.blendingDeliveries=[
   {...base,id:'a',syncEventId:'grupo'}, {...base,id:'b',syncEventId:'grupo'},
   {...base,id:'c',syncEventId:'separado'}, {...base,id:'antiguo'},
   {...base,id:'d',syncEventId:'grupo',itemId:'otro'}, {...base,id:'e',syncEventId:'otro',createdAt:'2026-10-01T23:08:42.000Z'}
  ];
  c.data.blendingIncomes=[{...base,id:'ingreso'}];
  c.api.render();
  const html=c.node('#recentDeliveriesList').innerHTML;
  assert.match(html,/6:08:42/);assert.match(html,/6:08:17/);
  assert.equal((html.match(/2 renglones de este elemento en el mismo guardado/g)||[]).length,2);
  assert.match(c.node('#recentIncomesList').innerHTML,/6:08:17/);
  for(const action of ['excel','pdf']){
   c.api[action]('delivery');assert.match(await c.downloads.at(-1).blob.text(),/6:08:42/);
  }
 }
});

test('solo Entregas de Plaza presenta los activos fijos como informativos, y conserva el catálogo de cada movimiento',()=>{
 const {data,api}=client(),asset=data.inventoryCriteria.find(row=>row.id==='asset');
 asset.allowLoan=true;
 const chain={id:'cadena',name:'Cadena 3/8 para motosierra'};
 data.inventoryCriteria.push(chain,{id:'borrado',name:'Pulidora',isFixedAsset:true,deleted:true});
 const delivery=api.picker('deliveryForm'),income=api.picker('incomeForm');
 const ids=picker=>Array.from(picker.items(),row=>row.id);
 assert.ok(ids(delivery).includes(asset.id));
 assert.ok(!ids(delivery).includes(chain.id)&&!ids(delivery).includes('borrado'));
 assert.ok(delivery.itemInfo(asset));assert.ok(!delivery.itemInfo(chain));
 assert.equal(delivery.showAllItems(),true);
 assert.equal(income.showAllItems(),true);
 assert.ok(ids(income).includes(asset.id)&&ids(income).includes(chain.id));
 assert.ok(!income.itemInfo(asset));
 for(const mode of ['loan','warehouse']){
  api.deliveryMode(mode);
  assert.ok(!delivery.itemInfo(asset));assert.ok(ids(delivery).includes(asset.id));
  assert.equal(ids(delivery).includes(chain.id),mode==='warehouse');
 }
});
