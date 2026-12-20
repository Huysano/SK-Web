const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
function frontend(file,exports){const context=vm.createContext({Intl,Date,console,window:{addEventListener(){}},document:{querySelector(){return null}}});let source=read(file);source=source.replace(/\}\)\(\);\s*$/,`window.testing={${exports}};})();`);vm.runInContext(source,context);return context.window.testing}
const plaza=frontend('plaza/asset-not-found.js','initialArrivalDetails'),admin=frontend('asset-admin-ui.js','arrivalDetails,restoreAssetValue');
const plain=value=>JSON.parse(JSON.stringify(value));
test('ficha y listado distinguen una fecha de ingreso desconocida de la fecha de registro',()=>{
 const host={querySelector:()=>null},window={addEventListener(){},SKAssetHistory:require('../asset-history.js')};
 const document={readyState:'loading',addEventListener(){},getElementById:()=>host};
 const ctx=vm.createContext({window,document,Date:class extends Date{static now(){return Date.parse('2026-12-20T16:00:00Z')}}});
 for(const file of ['date-calendar.js','asset-sort.js','asset-record-rules.js','asset-field-compat.js','asset-list-order.js'])
  vm.runInContext(read(file),ctx);
 vm.runInContext(read('asset-query.js').replace(/ mount\(\);\n\}\)\(\);/,' window.drawDetail=drawDetail;\n})();'),ctx);
 for(const fechaIngreso of [undefined,null,'','No registra','31/02/2026','2026-12-10','10/12/2026']){
  const asset=Object.freeze({id:'a',clase:'Pulidora',fechaIngreso,createdAt:'2026-12-19T14:00:00Z'});
  const known=['2026-12-10','10/12/2026'].includes(fechaIngreso);
  assert.equal(window.SKAssetOwnership.pickerValues(asset).arrival,known?'10/12/2026':'—');
  window.drawDetail({asset,events:[]});
  assert.match(host.innerHTML,known?/<dt>Fecha de ingreso<\/dt><dd>10\/12\/2026<\/dd>/:/<dt>Fecha de ingreso<\/dt><dd>—<\/dd>/);
  assert.match(host.innerHTML,known?/<dt>Desde que llegó<\/dt><dd>10 días<\/dd>/:/<dt>Desde que llegó<\/dt><dd><span [^>]*>∞<\/span><\/dd>/);
 }
});
test('la llegada inicial toma fecha/hora de Colombia y las personas del ingreso',()=>{
 const result=plain(plaza.initialArrivalDetails('2026-10-06T02:15:00Z',{documento:'123',nombre:'Quien trae'},{shiftKeeperDocument:'456',shiftKeeperName:'Bodeguera'}));
 assert.deepEqual(result,{fechaNovedad:'2026-10-05',horaNovedad:'21:15',descripcionNovedad:'Llegada a mina',documentoResponsable:'123',nombreResponsable:'Quien trae',documentoBodeguero:'456',nombreBodeguero:'Bodeguera'});
});
test('la consulta reconstruye la llegada desde el ingreso y no reemplaza una novedad posterior',()=>{
 const income={createdAt:'2026-10-06T02:15:00Z',broughtByName:'Quien trae',broughtByDocument:'123',shiftKeeperDocument:'456',shiftKeeperName:'Bodeguera',operatorDocument:'789',operatorName:'Auxiliar'};
 assert.equal(admin.arrivalDetails({},income).mina,'Sandra K');
 assert.equal(admin.arrivalDetails({},income).documentoBodeguero,'456');
 assert.equal(admin.arrivalDetails({},income).documentoResponsable,'123');
 assert.deepEqual(plain(admin.arrivalDetails({descripcionNovedad:'Reparación',fechaNovedad:'2026-10-06'},income)),{});
 assert.equal(admin.arrivalDetails({mina:'Providencia'},income).mina,'Providencia');
 assert.equal(admin.arrivalDetails({}, {...income,incomeType:'REPARACIÓN',originMine:'Providencia'}).mina,'Providencia');
 assert.deepEqual(plain(admin.arrivalDetails({},null)),{});
});
test('restaura valores históricos aunque el selector no incluya la marca y el usuario esté en consulta',()=>{
 const control={tagName:'SELECT',disabled:true,options:[],_classCatalog:[],append(option){this.options.push(option)}};
 const context=vm.createContext({window:{addEventListener(){}},document:{querySelector(){return null},createElement(){return {}}},Intl,Date});
 vm.runInContext(read('asset-admin-ui.js').replace(/\}\)\(\);\s*$/,'window.testing={restoreAssetValue};})();'),context);
 context.window.testing.restoreAssetValue(control,'DeWalt');
 assert.equal(control.value,'DeWalt');assert.equal(control.options[0].value,'DeWalt');assert.equal(control._classCatalog[0].value,'DeWalt');
});
test('la sincronización central conserva modelo, fabricante, propiedad y llegada completa del activo nuevo',()=>{
 let cloud={assets:[],inventoryCriteria:[{id:'pul',name:'Pulidora 7"',isFixedAsset:true,usesModel:true,usesManufacturer:true,usesSerial:true}]};
 const ctx=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});vm.runInContext(read('backend/apps-script/Code.gs'),ctx);
 ctx.findFile_=()=> 'file';ctx.readFile_=()=>plain(cloud);ctx.writeFile_=(_,data)=>{cloud=plain(data)};ctx.json_=plain;ctx.verifyToken_=()=>({document:'456',role:'plaza_operator'});
 const timestamp='2026-10-06T02:15:00Z',details=plain(plaza.initialArrivalDetails(timestamp,{documento:'123',nombre:'Quien trae'},{shiftKeeperDocument:'456',shiftKeeperName:'Bodeguera'}));
 const asset={id:'pul-1',criteriaId:'pul',clase:'Pulidora 7"',numeroClase:'1',numeroYT:'1',serial:'10647',modelo:'DWE491-B3 / 7"',fabricante:'DeWalt',mina:'Sandra K',fechaIngreso:'2026-10-05',...details,createdAt:timestamp,updatedAt:timestamp,syncState:'pending'};
 ctx.plazaSync_({token:'test',data:{assets:[asset],blendingIncomes:[{id:'ingreso',syncEventId:'ingreso',assetId:asset.id,itemId:'pul',quantity:1,broughtById:'123',broughtByDocument:'123',broughtByName:'Quien trae',createdAt:timestamp,updatedAt:timestamp,syncState:'pending'}]}});
 for(const key of ['modelo','fabricante','mina','fechaIngreso',...Object.keys(details)])assert.equal(cloud.assets[0][key],asset[key],key);
});
