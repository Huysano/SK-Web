const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');

const app=fs.readFileSync('produccion/app.js','utf8');
const warehouse=fs.readFileSync('produccion/warehouse.js','utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const part={id:'p1',clase:'YT',detalle:'29',numero:3,nombre:'Repuesto vigente'};
const machine={id:'m1',clase:'YT',modelo:'28',estado:'Operativo/a'};
const person={id:'person1',documento:'100',nombre:'Mecánico'};
const line={partId:part.id,itemId:'',noItem:'antiguo',nombreRepuesto:'Nombre anterior',cantidad:2,origen:'YT29',tipoEquipo:'YT'};
const shared={turno:'D',assetId:machine.id,responsableId:person.id,fechaISO:'2026-10-03',tipoEquipo:'YT'};
const snapshot=()=>({parts:[part],inventoryCriteria:[],assets:[machine],personal:[person],pending:[]});
function mechanics(){
 let saved=snapshot(),commits=0;
 const button={disabled:false},form={inert:false,querySelector:()=>button,reset(){}};
 const fields=Object.fromEntries(Object.entries(shared).map(([key,value])=>[key,{value,reportValidity(){}}]));
 const context=vm.createContext({window:{addEventListener(){}},form,fields,state:saved,draft:[clone(line)],saving:false,
  session:{token:'token',user:{document:'100',personId:person.id,role:'mechanic',name:person.nombre}},
  norm:value=>String(value||'').toLowerCase(),crypto:{randomUUID},selectedMachine:()=>machine,refreshShift(){},
  readDate:input=>input.value,status:message=>{context.message=message},today:()=>shared.fechaISO,displayDate:value=>value,
  inventoryOrigin:'29',byId:()=>({}),selectedMachineLabel:'',closeMachine(){},closeParts(){},
  personSearch:{value:''},responsibleOptions:{hidden:true},manualShift:false,paint(){},scheduleSync(){},
  changeState:async(account,update)=>{const next=update(clone(saved));saved=clone(next);commits++;return clone(saved);}
 });
 vm.runInContext(fs.readFileSync('spare-catalog.js','utf8'),context);
 vm.runInContext(app.slice(app.indexOf('function availableForConsumption('),app.indexOf('function pickerValue(')),context);
 vm.runInContext(app.slice(app.indexOf('function prepareConsumptionRows('),app.indexOf('function submitAccess(')),context);
 return {c:context,form,submit:()=>form.onsubmit({preventDefault(){}}),read:()=>saved,commits:()=>commits,seed(value){saved=value;context.state=clone(value)}};
}
function warehousePreparation(){
 const context=vm.createContext({window:{},snapshot:{},flagged:value=>value===true||['true','si','sí','1','yes'].includes(String(value||'').trim().toLowerCase())});
 vm.runInContext(fs.readFileSync('asset-record-rules.js','utf8'),context);
 vm.runInContext(fs.readFileSync('spare-groups.js','utf8'),context);
 context.spareGroups=context.window.SKSpareGroups;context.satellite=false;context.scope='production';context.snapshot.settings={allowSpareDelivery:true};
 vm.runInContext(warehouse.slice(warehouse.indexOf(' function prepareWarehouseMovement('),warehouse.indexOf(' form.onsubmit=')),context);
 return context.prepareWarehouseMovement;
}
const prepareWarehouse=warehousePreparation();
const item={id:'item1',name:'Cable',fractionable:true};
const movement=(extra={})=>({id:'movement-00000000001',kind:'delivery',itemId:item.id,quantity:2,fechaISO:'2026-10-03',destination:'Nivel 4',...extra});

test('consumption preparation uses the downloaded catalogue and keeps manual past dates',()=>{
 const r=mechanics(),input=clone(line),result=r.c.prepareConsumptionRows([input],shared,snapshot(),r.c.session.user);
 assert.equal(result[0].nombreRepuesto,part.nombre);assert.equal(result[0].noItem,part.numero);
 assert.equal(result[0].fechaISO,shared.fechaISO);assert.equal(result[0].cantidad,2);
 assert.equal(input.nombreRepuesto,'Nombre anterior');
});

test('selecting the same spare twice keeps a single draft row and asks to increase its quantity',()=>{
 let select,message;
 const draft=[clone(line)],context=vm.createContext({fields:{tipoEquipo:{value:'YT'}},inventoryOrigin:'29',draft,
  partCards:{hidden:false},partSearch:{value:'',blur(){}},partOptions:()=>[part],filterParts:rows=>rows,
  paintPartCards:(cards,rows,origin,query,onSelect)=>{select=onSelect},closeParts(){},paintDraft(){},status:value=>{message=value}});
 vm.runInContext(app.slice(app.indexOf('function paintParts(){'),app.indexOf('const personSearch=')),context);
 context.paintParts();select(part);assert.equal(draft.length,1);assert.equal(draft[0].cantidad,2);assert.match(message,/Aumenta la cantidad/);
 select({...part,id:'p2'});assert.equal(draft.length,2);
});

test('Consumos permite copiar el código con ceros iniciales sin seleccionar el repuesto',async()=>{
 const copied=[],manual=[],notice={};
 const node=tag=>({tag,children:[],firstChild:{},classList:{add(){}},setAttribute(){},
  append(...children){this.children.push(...children)}});
 const c=vm.createContext({
  document:{createElement:node},partLabel:p=>p.nombre,byId:()=>notice,
  window:{SKInventoryReference:{searchResult:button=>button},prompt:(_,code)=>manual.push(code)},
  navigator:{clipboard:{writeText:async code=>copied.push(code)}},clearTimeout(){},setTimeout(){}
 });
 vm.runInContext(app.slice(app.indexOf('let copyNoticeTimer'),app.indexOf('function paintPartCards(')),c);
 const select=node('button');select.onclick=()=>assert.fail('No se debe agregar el repuesto');
 assert.equal(c.partCodeButton({...part,sparePartCode:'  '}),null);
 const row=c.consumptionOption(select,{...part,sparePartCode:'  000345  '});
 assert.equal(row.children[0],select);
 const copy=row.children[1];
 assert.equal(copy.type,'button');
 await copy.onclick();
 assert.deepEqual(copied,['000345']);assert.match(notice.textContent,/000345/);
 delete c.navigator.clipboard;
 await copy.onclick();
 assert.deepEqual(manual,['000345']);
});

test('consumption rejects duplicate aliases, unavailable parts and invalid origin before queueing',()=>{
 const r=mechanics(),current=snapshot();
 current.inventoryCriteria=[{id:'criterion-p1',isYtSpare:true,spareEquipment:'YT29',productionPartId:'p1',spareItemName:'O-ring',spareItemNumber:3}];
 assert.throws(()=>r.c.prepareConsumptionRows([line,{...line,partId:'criterion-p1'}],shared,current,r.c.session.user),/Aumenta la cantidad/);
 assert.throws(()=>r.c.prepareConsumptionRows([{...line,partId:'missing'}],shared,current,r.c.session.user),/ya no está disponible/);
 assert.throws(()=>r.c.prepareConsumptionRows([{...line,origen:'YT28'}],shared,current,r.c.session.user),/ya no está disponible/);
 assert.throws(()=>r.c.prepareConsumptionRows([{...line,tipoEquipo:'Columna',origen:'Columna29'}],shared,current,r.c.session.user),/tipo de equipo/);
 assert.throws(()=>r.c.prepareConsumptionRows([{...line,cantidad:1.5}],shared,current,r.c.session.user),/cantidad entera/);
});

test('consumption verifies the responsible person and mechanic scope using the latest local snapshot',()=>{
 const r=mechanics(),current=snapshot();current.personal.push({id:'person2',documento:'200',nombre:'Auxiliar'});
 assert.throws(()=>r.c.prepareConsumptionRows([line],{...shared,responsableId:'missing'},current,r.c.session.user),/listado de Personal/);
 assert.throws(()=>r.c.prepareConsumptionRows([line],{...shared,responsableId:'person2'},current,r.c.session.user),/a su nombre/);
 assert.equal(r.c.prepareConsumptionRows([line],{...shared,responsableId:'person2'},current,{...r.c.session.user,roles:['mechanic','admin']})[0].responsableId,'person2');
 current.assets[0]={...machine,estado:'Dado/a de baja'};
 assert.throws(()=>r.c.prepareConsumptionRows([line],shared,current,{...r.c.session.user,role:'admin'}),/equipo habilitado/);
 assert.equal(r.c.prepareConsumptionRows([line],shared,current,{...r.c.session.user,role:'admin',principal:true})[0].assetId,machine.id);
});

test('a removed spare cannot enter the queue even if it was selected before local catalogue changed',async()=>{
 const r=mechanics(),current=snapshot();current.parts=[];r.seed(current);
 await r.submit();assert.equal(r.commits(),0);assert.equal(r.read().pending.length,0);assert.equal(r.c.draft.length,1);
 assert.equal(r.form.inert,false);assert.equal(r.c.saving,false);assert.match(r.c.message,/ya no está disponible/);
});

test('new consumption appends once and preserves older pending identifiers and contents',async()=>{
 const r=mechanics(),old={id:'old-pending',partId:'removed-part',cantidad:4,syncRejected:true,syncError:'Revisar'};
 r.seed({...snapshot(),pending:[old]});const first=r.submit();await r.submit();await first;
 assert.equal(r.commits(),1);assert.equal(r.read().pending.length,2);assert.deepEqual(r.read().pending[0],old);
 assert.match(r.read().pending[1].id,/^[0-9a-f-]{36}$/);assert.equal(r.read().pending[1].nombreRepuesto,part.nombre);
 assert.equal(r.c.draft.length,0);
});

test('warehouse quantities follow the criterion for all warehouses before local storage',()=>{
 assert.equal(prepareWarehouse(movement({quantity:0.25}),item,'2026-12-13').quantity,0.25);
 assert.throws(()=>prepareWarehouse(movement({quantity:0.25}),{...item,fractionable:false},'2026-12-13'),/cantidades enteras/);
 assert.throws(()=>prepareWarehouse(movement({quantity:1.5}),{...item,isYtSpare:true},'2026-12-13'),/cantidades enteras/);
 assert.throws(()=>prepareWarehouse(movement({quantity:2}),{...item,isFixedAsset:true},'2026-12-13'),/una unidad/);
 for(const quantity of [NaN,Infinity,0,-1,1e9+1])assert.throws(()=>prepareWarehouse(movement({quantity}),item,'2026-12-13'),/cantidad válida/);
});

test('warehouse keeps legitimate past dates, rejects future or invalid dates, and trims destinations',()=>{
 const input=movement({destination:'  Nivel 4  '});
 const row=prepareWarehouse(input,item,'2026-12-13');assert.equal(row.fechaISO,input.fechaISO);assert.equal(row.destination,'Nivel 4');assert.equal(input.destination,'  Nivel 4  ');
 for(const fechaISO of ['2026-12-14','2026-02-30','2026-2-3',''])assert.throws(()=>prepareWarehouse(movement({fechaISO}),item,'2026-12-13'),/fecha válida/);
 assert.throws(()=>prepareWarehouse(movement({destination:'   '}),item,'2026-12-13'),/dónde estará/);
 assert.equal(prepareWarehouse(movement({kind:'income',destination:''}),item,'2026-12-13').destination,'');
});

test('warehouse checks required new asset fields without assigning central class numbers',()=>{
 const criterion={...item,name:'Taladro',isFixedAsset:true,usesSerial:true,usesModel:true,usesManufacturer:true,usesLength:true};
 const asset={id:'new-asset-00000001',serial:' No registra ',modelo:'Modelo',marcaComercial:'Marca',longitud:'2 m'};
 const request=movement({kind:'income',quantity:1,newAsset:asset});
 const result=prepareWarehouse(request,criterion,'2026-12-13');assert.equal(result.newAsset.serial,'No registra');assert.equal(result.newAsset.numeroClase,'');assert.equal(result.newAsset.minaOrigen,'Sandra K');
 for(const field of ['modelo','marcaComercial','longitud'])assert.throws(()=>prepareWarehouse({...request,newAsset:{...asset,[field]:' '}},criterion,'2026-12-13'),/Completa/);
 assert.throws(()=>prepareWarehouse({...request,newAsset:{...asset,serial:''}},criterion,'2026-12-13'),/SERIAL/);
 assert.throws(()=>prepareWarehouse(request,{...criterion,name:'Columna'},'2026-12-13'),/número de clase/);
 assert.equal(prepareWarehouse({...request,newAsset:{...asset,numeroClase:'4'}},{...criterion,name:'Columna'},'2026-12-13').newAsset.numeroClase,'4');
});

test('warehouse detects an incomplete Plaza loan return while allowing ordinary transfers',()=>{
 const source={id:'received-loan',kind:'transfer_in',sourceLoan:true,itemId:item.id,sourceDeliveryId:'plaza-loan',quantity:5};
 assert.throws(()=>prepareWarehouse(movement({kind:'transfer_out',sourceLoanId:'plaza-loan',quantity:2}),item,'2026-12-13',source),/devolverse completo/);
 assert.equal(prepareWarehouse(movement({kind:'transfer_out',sourceLoanId:'plaza-loan',quantity:5}),item,'2026-12-13',source).quantity,5);
 assert.equal(prepareWarehouse(movement({kind:'transfer_out',quantity:2}),item,'2026-12-13').quantity,2);
});

test('Bodega de Producción revisa permisos de los criterios antes de registrar entregas, ingresos o traslados',()=>{
 const restricted={...item,allowedWarehouses:['plaza']};
 for(const kind of ['income','delivery','transfer_out'])assert.throws(()=>prepareWarehouse(movement({kind}),restricted,'2026-12-13'),/Producción/);
 assert.doesNotThrow(()=>prepareWarehouse(movement({kind:'delivery'}),{...item,allowedWarehouses:['production']},'2026-12-13'));
 assert.throws(()=>prepareWarehouse(movement({kind:'transfer_out'}),{...item,allowedWarehouses:['production']},'2026-12-13'),/Plaza Blending/);
 const source={kind:'transfer_in',sourceLoan:true,itemId:item.id,sourceDeliveryId:'original',quantity:5};
 assert.equal(prepareWarehouse(movement({kind:'transfer_out',sourceLoanId:'original',quantity:5}),restricted,'2026-12-13',source).quantity,5);
 assert.throws(()=>prepareWarehouse(movement({kind:'transfer_out',sourceLoanId:'otro',quantity:5}),restricted,'2026-12-13',source),/préstamo/);
});
