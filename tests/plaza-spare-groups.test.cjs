const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=path=>fs.readFileSync(path,'utf8');
const spare=(id,type,number,name='Resorte')=>({id,isYtSpare:true,spareEquipment:type,spareItemNumber:number,spareItemName:name,name:`Repuesto ${type} - Ítem ${number} - ${name}`,unit:'Unidad'});
const fixtures=()=>[spare('yt1','YT 29','1'),spare('yt12','YT 29','12'),spare('yt2','YT 29','2'),spare('yt28','YT 28','1'),spare('col29','Columna 29','1'),spare('col28','Columna 28','1'),spare('unnumbered','YT 29','','Lubricador'),{id:'common',name:'Guantes'}, {...spare('removed','YT 29','3'),deleted:true}];
function model(){const window={};vm.runInNewContext(read('spare-groups.js'),{window});return window.SKSpareGroups}
test('los indicadores reflejan los criterios sin modificar el nombre del elemento',()=>{
 const {itemBadges,itemBadgeText,recordName}=model();
 for(const item of [null,{isFixedAsset:false,isEpp:'No'},{isYtSpare:true},{isFixedAsset:false,esActivoFijo:true}]){
  assert.equal(itemBadges(item),'');
  assert.equal(itemBadgeText(item),'');
 }
 assert.equal(itemBadgeText({CI_ES_A_FIJO:'Sí'}),'$ ');
 assert.equal(itemBadgeText({isEpp:true}),'+ ');
 const item={name:'Autorrescatador',isFixedAsset:true,isEpp:true};
 assert.equal(itemBadgeText(item),'$ + ');
 assert.match(itemBadges(item),/aria-label="Activo fijo"/);
 assert.match(itemBadges(item),/aria-label="Elemento de protección personal"/);
 assert.equal(recordName(item),'Autorrescatador');
});
test('identifica la cadena de motosierra 3/8 por el nombre o un alias del catálogo',()=>{
 const {isChainsawChain}=model();
 for(const item of [{name:'Cadena 3/8 para motosierra'},{CI_ELEMENTO:'MOTOSIERRA · CADENA ⅜"'},{nombreSecundario:'Cadena de moto sierra 3 / 8 pulgadas'}])
   assert.equal(isChainsawChain(item),true);
 for(const name of ['Cadena 1/4 para motosierra','Cadena 3/8 de amarre','Lima para cadena de motosierra 3/8','Motosierra','Cadena 13/8 motosierra'])
   assert.equal(isChainsawChain({name}),false);
});
test('four distinct groups preserve item identities and numeric order without mutating the catalog',()=>{
 const api=model(),items=fixtures(),before=JSON.stringify(items),groups=api.entries(items);
 assert.deepEqual(Array.from(groups,x=>x.type||x.item.id),['YT 29','YT 28','Columna 29','Columna 28','common']);
 assert.deepEqual(Array.from(groups[0].items,x=>x.id),['yt1','yt2','yt12','unnumbered']);
 assert.equal(groups[0].items[0],items[0]);assert.equal(JSON.stringify(items),before);
});
test('exact numbers, accents, aliases and model names can locate a group or a specific spare',()=>{
 const api=model(),items=fixtures();items[0].secondaryName='Muelle';
 assert.deepEqual(Array.from(api.parts(items,'YT 29','1'),x=>x.id),['yt1']);
 assert.deepEqual(Array.from(api.parts(items,'YT 29','ítem 1 resórte'),x=>x.id),['yt1']);
 assert.deepEqual(Array.from(api.parts(items,'YT 29','muelle'),x=>x.id),['yt1']);
 assert.equal(api.entries(items,'YT29')[0].type,'YT 29');
 assert.equal(api.entries(items,'repuestos de columna 28')[0].type,'Columna 28');
 assert.equal(api.entries(items,'guantes')[0].item.id,'common');
 items.push({id:'machine-yt29',name:'YT 29',isFixedAsset:true});
 assert.ok(api.entries(items,'YT 29').some(entry=>entry.item?.id==='machine-yt29'));
 for(const query of ['Repuesto de YT29','REPUESTO DE YT 29','Repuestos de YT29']){
   const found=api.entries(items,query);
   assert.equal(found.length,1);assert.equal(found[0].label,'Repuestos de YT29');assert.equal(found[0].type,'YT 29');
 }
 assert.equal(api.entries(items,'Repuesto de YT28')[0].label,'Repuestos de YT28');
 assert.equal(api.entries(items,'Repuesto de columna 29')[0].label,'Repuestos de columna 29');
});
test('records describe a spare, including its model and number; common items and unknown metadata remain visible',()=>{
 const api=model(),items=fixtures();
 assert.equal(api.recordName(items[0]),'Repuesto de YT29 · Ítem 1 · Resorte');
 assert.equal(api.recordName(items[4]),'Repuesto de columna 29 · Ítem 1 · Resorte');
 assert.equal(api.recordName(items[6]),'Repuesto de YT29 · Lubricador');
 assert.equal(api.recordName(items[7]),'Guantes');
 const unusual={id:'unknown',name:'Pieza especial',isYtSpare:true,spareEquipment:'Otro'};
 assert.equal(api.entries([unusual])[0].item,unusual);
});

// DOM mínimo: se ejercitan los manejadores reales del selector sin red ni almacenamiento.
class Node {
 constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.dataset={};this.attributes={};this.style={};this.value='';this.textContent='';this.classList={add(){},remove(){}};this.disabled=false;this.hidden=false;}
 append(...nodes){for(const node of nodes){if(node.parent)node.parent.children=node.parent.children.filter(x=>x!==node);node.parent=this;this.children.push(node)}}
 after(node){this.parent.append(node)}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 insertAdjacentHTML(position,html){assert.ok(['beforeend','afterbegin'].includes(position));this.innerHTML=position==='afterbegin'?html+(this.innerHTML||''):(this.innerHTML||'')+html}
 getAttribute(k){return this.attributes[k]??null}
 setAttribute(k,v){this.attributes[k]=v}
 removeAttribute(k){delete this.attributes[k]}
 addEventListener(k,fn){(this.events[k]||=[]).push(fn)}
 dispatchEvent(event){event.stopPropagation??=()=>{};event.target??=this;for(const fn of this.events[event.type]||[])fn(event)}
 closest(tag){return this.tag===tag?this:this.parent?.closest(tag)}
 contains(node){return this===node||this.children.some(x=>x.contains(node))}
 querySelectorAll(query){
  const matches=node=>query.split(',').some(part=>{
   if(part.startsWith('.'))return node.className===part.slice(1);
   if(part==='button:not(:disabled)')return node.tag==='button'&&!node.disabled;
   if(part==='button[data-item-info]')return node.tag==='button'&&Boolean(node.dataset.itemInfo);
   return node.tag===part;
  });
  return this.children.flatMap(child=>[...(matches(child)?[child]:[]),...child.querySelectorAll(query)]);
 }
 querySelector(query){return this.querySelectorAll(query)[0]||null}
 focus(){this.focused=true;this.dispatchEvent({type:'focus'})}
 scrollIntoView(){}
 setCustomValidity(message){this.validityMessage=message}
 reportValidity(){return !this.validityMessage}
 add(node){this.append(node)}
 get options(){return this.children}
}
function picker(delivery=true,config={}){
 const form=new Node('form');form.id=delivery?'deliveryForm':'incomeForm';const label=new Node('label'),select=new Node('select');label.append(select);form.append(label);form.elements={itemId:select};
 const document={createElement:tag=>new Node(tag),addEventListener(){}};
 const window={},ctx={window,document,Event:class{constructor(type){this.type=type}},Option:class extends Node{constructor(text,value){super('option');this.textContent=text;this.value=value}}};
 ctx.URL=URL;vm.runInNewContext(read('inventory-reference.js'),ctx);
 vm.runInNewContext(read('asset-search.js'),ctx);vm.runInNewContext(read('spare-groups.js'),ctx);vm.runInNewContext(read('plaza/spare-picker.js'),ctx);
 let items=fixtures(),changes=0,quantity=5,loan=false;select.addEventListener('change',()=>changes++);
 const api=window.SKSparePicker.mount(form,{title:'ELEMENTO',isDelivery:delivery,items:()=>items,fixed:()=>false,availability:()=>quantity,aliases:()=>[],loan:()=>loan,badge:n=>({className:'available',text:String(n)}),...config});
 const click=(menu,key,value)=>{const button=menu.children.find(x=>x.dataset[key]===value);assert.ok(button,`${key}: ${value}`);menu.dispatchEvent({type:'click',target:button})};
 const group=type=>{api.main.open();click(api.main.menu,'spareGroup',type)};
 return{...api,select,label,group,window,items,changes:()=>changes,setItems:value=>{items=value},setQuantity:value=>{quantity=value},setLoan:value=>{loan=value},choose:id=>click(api.detail.menu,'itemId',id),type(value,target=api.detail){target.input.value=value;target.input.dispatchEvent({type:'input'})}};
}
test('selecting a group cannot be saved; selecting a child uses the original ID and clears when switching models',()=>{
 const c=picker();c.group('YT 29');assert.equal(c.select.value,'');assert.equal(c.label._validateItemSearch(),false);
 assert.equal(c.detail.input.required,true);assert.deepEqual(c.detail.menu.children.map(x=>x.dataset.itemId),['yt1','yt2','yt12','unnumbered']);
 c.choose('yt1');assert.equal(c.select.value,'yt1');assert.equal(c.label._validateItemSearch(),true);assert.equal(c.detail.input.required,false);
 c.group('YT 28');assert.equal(c.select.value,'');assert.equal(c.label._validateItemSearch(),false);assert.deepEqual(c.detail.menu.children.map(x=>x.dataset.itemId),['yt28']);
 c.choose('yt28');assert.equal(c.select.value,'yt28');assert.ok(c.changes()>=4);
});
test('typing clears a previous child, exact search does not select another item, and form clearing resets both fields',()=>{
 const c=picker();c.group('YT 29');c.choose('yt1');c.type('12');assert.equal(c.select.value,'');assert.deepEqual(c.detail.menu.children.map(x=>x.dataset.itemId),['yt12']);
 c.choose('yt12');c.clear();assert.equal(c.main.input.value,'');assert.equal(c.detail.input.value,'');assert.equal(c.detail.input.disabled,true);assert.equal(c.detail.input.required,false);assert.equal(c.label._hasItemSearchDraft(),false);
 c.group('YT 29');c.choose('yt1');c.type('Guantes',c.main);assert.equal(c.select.value,'');assert.equal(c.detail.input.disabled,true);
 c.main.menu.dispatchEvent({type:'click',target:c.main.menu.children[0]});assert.equal(c.select.value,'common');
});
test('zero stock is unavailable for delivery and selectable for income; refresh validates removed items',()=>{
 const c=picker();c.setQuantity(0);c.group('YT 29');c.choose('yt1');assert.equal(c.select.value,'');assert.equal(c.detail.menu.children[0].disabled,true);
 c.setQuantity(5);c.refresh();c.choose('yt1');c.setItems(c.items.filter(x=>x.id!=='yt1'));c.refresh();assert.equal(c.select.value,'');assert.equal(c.label._validateItemSearch(),false);
 const incoming=picker(false);incoming.setQuantity(0);incoming.group('YT 29');incoming.choose('yt1');assert.equal(incoming.select.value,'yt1');assert.equal(incoming.detail.input.attributes['aria-label'],'BUSCA EL ÍTEM A INGRESAR');
});
test('keyboard selects a concrete item and escape closes the menu; refreshing preserves selections and updates captions',()=>{
 const c=picker();c.group('YT 29');c.type('1');c.detail.input.dispatchEvent({type:'keydown',key:'Enter',preventDefault(){}});assert.equal(c.select.value,'yt1');
 c.refresh();assert.equal(c.select.value,'yt1');assert.equal(c.main.input.value,'Repuestos de YT29');
 c.setLoan(true);c.refresh();assert.equal(c.detail.input.attributes['aria-label'],'BUSCA EL ÍTEM A PRESTAR');
 c.detail.open();c.detail.input.dispatchEvent({type:'keydown',key:'Escape'});assert.equal(c.detail.menu.hidden,true);
});

test('the unchanged backend confirms each named spare once and Production receives its original criterion ID',()=>{
 const groups=model(),items=fixtures(),clone=value=>JSON.parse(JSON.stringify(value));
 let cloud={assets:[],parts:[{id:'legacy-yt1',clase:'YT',detalle:'29',numero:'1',nombre:'Resorte'}],personal:[{id:'recipient',documento:'123',nombre:'Prueba'}],inventoryCriteria:items.map(item=>item.id==='yt1'?{...item,productionPartId:'legacy-yt1'}:item),inventoryStock:items.map(item=>({id:'stock-'+item.id,itemId:item.id,quantity:10})),blendingIncomes:[],blendingDeliveries:[]};
 let locked=false;
 const ctx=vm.createContext({Utilities:{getUuid:()=>require('node:crypto').randomUUID()},LockService:{getScriptLock:()=>({waitLock(){assert.equal(locked,false);locked=true},releaseLock(){locked=false}})},DriveApp:{getFilesByName:()=>{let read=false;return{hasNext:()=>!read,next:()=>{read=true;return{getBlob:()=>({getDataAsString:()=>JSON.stringify({consumptions:[],incomes:[]})})}}}}}});
 vm.runInContext(read('backend/apps-script/Code.gs'),ctx);
 ctx.findFile_=()=> 'file';ctx.readFile_=()=>clone(cloud);ctx.writeFile_=(_,value)=>{assert.ok(locked);cloud=clone(value)};ctx.json_=clone;
 ctx.verifyToken_=()=>({document:'operator',role:'plaza_operator'});ctx.verifyProductionToken_=()=>({role:'admin',document:'123',personId:'recipient'});
 const movement=(item,id,quantity)=>({id,syncEventId:id,itemId:item.id,itemName:groups.recordName(item),quantity,destination:'Producción',recipientId:'recipient',createdAt:'2026-11-12T10:00:00.000Z',updatedAt:'2026-11-12T10:00:00.000Z',syncState:'pending'});
 const rows=[movement(items[0],'test-delivery-yt29',2),movement(items[3],'test-delivery-yt28',3)];
 for(let retry=0;retry<2;retry++){
   const reply=ctx.plazaSync_({token:'test',syncProtocol:'plaza-receipts-v1',data:{blendingDeliveries:rows}});
   assert.ok(reply.acknowledgements.blendingDeliveries.every(row=>row.status===(retry?'already-applied':'accepted')));
 }
 assert.equal(cloud.blendingDeliveries.length,2);
 assert.equal(cloud.inventoryStock.find(row=>row.itemId==='yt1').quantity,8);
 assert.equal(cloud.inventoryStock.find(row=>row.itemId==='yt28').quantity,7);
 assert.equal(cloud.inventoryStock.find(row=>row.itemId==='col29').quantity,10);
 assert.equal(cloud.blendingDeliveries[0].itemName,'Repuesto de YT29 · Ítem 1 · Resorte');
 const production=ctx.productionSync_({token:'test',pending:[]});
 assert.deepEqual(production.deliveries.map(row=>row.itemId),['yt1','yt28']);
 assert.ok(ctx.productionCatalog_(cloud.parts,cloud.inventoryCriteria,'YT29').get('legacy-yt1').aliases.includes('yt1'));
});

test('Production lists every eligible item, including later search matches and zero-stock rows',()=>{
 const items=Array.from({length:120},(_,i)=>({id:'tool-'+i,name:'Herramienta '+i}));
 const last=items.at(-1),ui=picker(true,{showAllItems:true});
 ui.setItems(items);ui.main.open();
 assert.equal(ui.main.menu.children.length,120);
 ui.type('Herramienta',ui.main);assert.equal(ui.main.menu.children.length,120);
 ui.main.menu.dispatchEvent({type:'click',target:ui.main.menu.children.at(-1)});
 assert.equal(ui.select.value,last.id);
 ui.clear();ui.setQuantity(0);ui.main.open();assert.equal(ui.main.menu.children.length,120);
 assert.equal(ui.main.menu.children.at(-1).disabled,true);
 const plaza=picker();plaza.setItems(items);plaza.main.open();assert.equal(plaza.main.menu.children.length,80);
 assert.match(read('produccion/warehouse.js'),/SKSparePicker\.mount\(form,\{[^}]*showAllItems:true/);
});

test('a saved alternative name opens the matching folder and keeps the matching child in view',()=>{
 const ui=picker(),items=fixtures();
 items[1].CI_NOMBRE_TERCIARIO='Émbolo antiguo';
 items[2].nombreSecundario='Muelle corto';
 ui.setItems(items);
 for(const [query,id] of [['embolo','yt12'],['muelle','yt2']]){
  ui.clear();ui.type(query,ui.main);
  assert.deepEqual(ui.main.menu.children.map(button=>button.dataset.spareGroup),['YT 29']);
  ui.group('YT 29');
  assert.deepEqual(ui.detail.menu.children.map(button=>button.dataset.itemId),[id]);
  ui.choose(id);assert.equal(ui.select.value,id);
 }
});

test('el selector encuentra y conserva el código del repuesto seleccionado',()=>{
 const c=picker();
 c.items[0].sparePartCode='YT25-3.20';c.items[1].sparePartCode='00102';
 c.group('YT 29');
 c.type('yt25-3.20');
 assert.deepEqual(c.detail.menu.children.map(x=>x.dataset.itemId),['yt1']);
 assert.ok(c.detail.menu.children[0].children[0].children.some(x=>x.textContent==='Código: YT25-3.20'));
 c.choose('yt1');assert.equal(c.detail.input.value,'1 · Resorte · YT25-3.20');
 c.type('00102');assert.deepEqual(c.detail.menu.children.map(x=>x.dataset.itemId),['yt12']);
});

test('la coincidencia del selector explica el nombre alternativo y conserva el ID del elemento',()=>{
 const c=picker(),row={id:'joy',name:'Pasteca minera tipo JOY',secondaryName:'Garrucha tipo JOY',CI_NOMBRE_TERCIARIO:'Polea minéra <A>'};
 c.setItems([row]);
 for(const [query,expected] of [['garru','<mark>Garru</mark>cha tipo JOY'],['polea minera','<mark>Polea</mark> <mark>minéra</mark> &#60;A&#62;']]){
  c.type(query,c.main);
  const button=c.main.menu.children[0],names=button.children[0];
  assert.equal(button.dataset.itemId,'joy');assert.equal(names.children[0].textContent,row.name);
  assert.ok(names.innerHTML.includes('Otro nombre: '+expected));
 }
 for(const query of ['','pasteca']){
  c.type(query,c.main);
  assert.equal(c.main.menu.children[0].children[0].innerHTML,undefined);
 }
});

test('VER remains available for a linked zero-stock item and never selects it',()=>{
 const ui=picker(),url='https://catalogo.example/ficha.html';
 ui.setItems([{id:'empty',name:'Sin saldo',referenceUrl:url},{id:'plain',name:'Sin enlace'},{id:'invalid',name:'Enlace inválido',referenceUrl:'javascript:void(0)'}]);
 ui.setQuantity(0);ui.main.open();
 const wrapper=ui.main.menu.children.find(node=>node.className==='inventoryReferenceResult');
 const [link,button]=wrapper.children;
 assert.equal(link.tag,'a');assert.equal(link.href,url);assert.equal(link.target,'_blank');assert.equal(link.textContent,'VER');
 assert.equal(button.disabled,true);assert.equal(button.dataset.itemId,'empty');
 assert.equal(ui.main.menu.children.filter(node=>node.tag==='button').length,2);
 ui.main.menu.dispatchEvent({type:'click',target:link});
 assert.equal(ui.select.value,'');assert.equal(ui.main.menu.hidden,false);assert.equal(ui.changes(),0);
});

test('las filas informativas permiten consultar la explicación con clic o teclado sin añadir el activo',()=>{
 const machine={id:'fixed',name:'Zeta Motosierra',isFixedAsset:true},message='Consulta este equipo en Préstamos o Traslados.';
 let informative=true;
 const c=picker(true,{showAllItems:()=>informative,itemInfo:row=>informative&&row.isFixedAsset?message:'',
  fixed:row=>row.isFixedAsset,availability:row=>{assert.ok(!informative||row!==machine,'la fila informativa no consulta existencias');return 1}});
 const ordinary=Array.from({length:85},(_,i)=>({id:'item-'+i,name:'Insumo '+i}));
 c.setItems([...ordinary,machine]);c.main.open();
 assert.equal(c.main.menu.children.length,86);
 const findInfo=()=>c.main.menu.querySelectorAll('button').find(node=>node.dataset.itemInfo==='fixed');
 const button=findInfo();
 assert.ok(button);assert.ok(!button.dataset.itemId);assert.equal(button.getAttribute('aria-expanded'),'false');
 const key=(control,key)=>control.dispatchEvent({type:'keydown',key,preventDefault(){}});
 const click=()=>c.main.menu.dispatchEvent({type:'click',target:button.querySelector('.itemInfoIcon'),preventDefault(){}});
 function checkHelp(open){
  assert.equal(button.getAttribute('aria-expanded'),String(open));
  const detail=button.querySelector('.itemInfoMessage');
  assert.equal(detail.id,button.getAttribute('aria-controls'));assert.equal(detail.textContent,message);assert.equal(detail.hidden,!open);
  assert.equal(c.select.value,'');assert.equal(c.changes(),0);assert.equal(c.main.menu.hidden,false);
 }
 key(c.main.input,'Tab');assert.equal(c.main.menu.hidden,false);
 click();checkHelp(true);click();checkHelp(false);
 key(c.main.input,'ArrowUp');assert.equal(c.main.input.getAttribute('aria-activedescendant'),button.id);
 key(c.main.input,'Enter');checkHelp(true);key(c.main.input,'Enter');checkHelp(false);
 key(c.main.input,'Escape');assert.equal(c.main.menu.hidden,true);
 informative=false;c.main.open();
 assert.equal(c.main.menu.children.length,80);assert.ok(!findInfo());
 c.type('Zeta',c.main);key(c.main.input,'Enter');
 assert.equal(c.select.value,'fixed');
});
