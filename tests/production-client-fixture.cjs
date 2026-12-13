const {policy:sessionPolicy}=require('./session-fixture.cjs');
const fs=require('node:fs');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const source=fs.readFileSync('produccion/app.js','utf8');
const server=fs.readFileSync('backend/apps-script/Code.gs','utf8');
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
const part={id:'part10',clase:'YT',detalle:'29',numero:'10',nombre:'O-ring'};
const movement=(id,kind,cantidad,extra={})=>({id,kind,cantidad,partId:part.id,origen:'YT29',fechaISO:date,...extra});
function runtime(seed={}){
 let central={consumptions:[],incomes:[movement('initial-0000000001','initial',4),movement('income-00000000001','income',20)],...seed};
 const file={getBlob:()=>({getDataAsString:()=>JSON.stringify(central)}),setContent:value=>{central=JSON.parse(value)}};
 const stubs={productionWarehouseSettings_:()=>({enabled:false}),LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},verifyProductionToken_:()=>({role:'admin',document:'doc',personId:'person'}),findFile_:()=>1,
  readFile_:()=>({personal:[{id:'person',documento:'doc',nombre:'Administrador'}],assets:[{id:'machine',clase:'YT'}],parts:[part],inventoryCriteria:[]}),
  DriveApp:{getFilesByName:()=>{let done=false;return {hasNext:()=>!done,next:()=>{done=true;return file}}}},Utilities:{formatDate:()=>date},json_:x=>x,productionRole_:x=>x,cargoNorm_:x=>String(x||'').toLowerCase()};
 const backend=vm.createContext({...stubs});vm.runInContext(server,backend);Object.assign(backend,stubs);
 let local=structuredClone({...central,stockAdjustment:true,stockAdjustmentLocalV1:true,openingDateV1:true,parts:[part],pending:[],countQueue:[]});
 const c=vm.createContext({sessionPolicy,state:structuredClone(local),session:{token:'online',expiresAt:Date.now()+60000,user:{document:'doc',role:'admin'}},saving:false,syncing:false,syncFailed:false,syncConnectionFailed:false,
  window:{addEventListener(){}},document:{addEventListener(){},hidden:false},setTimeout:()=>1,clearTimeout(){},setInterval(){},navigator:{onLine:true},crypto:{randomUUID},today:()=>date,readDate:()=>date,displayDate:value=>value.split('-').reverse().join('/'),
  status:message=>{c.message=message},stockStatus:(form,message)=>{c.formMessage=message},paintSync(){},paint(){},console:{error(){}},
  changeState:async(document,update)=>{if(update)local=structuredClone(update(structuredClone(local)));return structuredClone(local)},
  api:async(action,payload)=>backend.productionSync_(payload)});
 c.canSync=()=>c.session?.expiresAt>Date.now();
 vm.runInContext(fs.readFileSync('spare-catalog.js','utf8'),c);vm.runInContext(fs.readFileSync('produccion/sync-protocol.js','utf8'),c);c.catalog=()=>[part];
 for(const [start,end] of [['function canSaveStock(','const trailingParts='],['const incomeMovements=','function filterParts('],['async function saveStock(','for(const view of stockViews){'],['let syncRequested=false','function showConsumptionView('],['function inventoryPendingRecords(','function paintInventoryPending(']])vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end)),c);
 const form={dataset:{},querySelector:()=>({}),elements:{search:{value:part.nombre},origen:{value:'YT29'},partId:{value:part.id},fechaISO:{value:'10/11/2026'},cantidad:{value:'4'}}};
 return {c,form,save:(kind='income')=>c.saveStock({preventDefault(){}},{form,kind}),read:()=>local,central:()=>central,backend,async queue(rows){await c.changeState('doc',current=>({...current,pending:rows}));c.state=await c.changeState('doc')}};
}
module.exports={runtime,movement,part,date,source};
