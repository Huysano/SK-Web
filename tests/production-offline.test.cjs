const {policy:sessionPolicy}=require('./session-fixture.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const {indexedDB}=require('fake-indexeddb');
const app=fs.readFileSync('produccion/app.js','utf8');
async function database(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(randomUUID(),1);
  request.onupgradeneeded=()=>request.result.createObjectStore('accounts');
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
}
async function context(){
 const db=await database();
 const ctx=vm.createContext({sessionPolicy,session:{token:'local'}, database:Promise.resolve(db),window:{addEventListener(){}},document:{addEventListener(){}},setTimeout:()=>1,clearTimeout(){},setInterval(){},scheduleSync(){}});
 vm.runInContext(fs.readFileSync('produccion/sync-protocol.js','utf8'),ctx);
 vm.runInContext(app.slice(app.indexOf('async function changeState('),app.indexOf('async function api(')),ctx);
 return ctx;
}
test('transaction errors surface and do not erase previously saved offline data',async()=>{
 const c=await context();
 await c.changeState('account',()=>({pending:[{id:'first',cantidad:4}]}));
 await assert.rejects(c.changeState('account',()=>{throw new Error('Falló el guardado')}),/Falló/);
 assert.equal((await c.changeState('account')).pending[0].cantidad,4);
 await c.changeState('account',current=>({...current,pending:[...current.pending,{id:'second',cantidad:2}]}));
 assert.equal((await c.changeState('account')).pending.length,2);
});
test('an existing offline inventory draft survives storage reload and an administrative rejection',async()=>{
 const c=await context(),request={id:'old-count',action:'save',revision:'revision-old',origin:'YT29',date:'2026-11-10',values:[{partId:'part',physical:0}]};
 await c.changeState('account',()=>({inventoryCounts:[],countQueue:[request],pending:[]}));
 const before=await c.changeState('account');
 assert.equal(before.countQueue[0].values[0].physical,0);
 const result={ok:true,syncProtocol:c.window.SKProductionSync.protocol,personal:[],assets:[],parts:[],inventoryCriteria:[],incomes:[],consumptions:[],inventoryCounts:[],inventoryLatest:[],acknowledgements:[],inventoryResult:{error:'Los inventarios se administran en SK Web.'}};
 await c.changeState('account',current=>c.window.SKProductionSync.reconcile(result,[],current,request));
 const after=await c.changeState('account');
 assert.deepEqual(JSON.parse(JSON.stringify(after.countQueue)),[request]);
 assert.match(after.countSyncError,/SK Web/);
});
test('sync keeps a movement saved while an earlier request is in flight',async()=>{
 const c=await context();
 const initial={id:'one',cantidad:2},later={id:'two',cantidad:3};
 await c.changeState('account',()=>({pending:[initial]}));
 const active={user:{document:'account'}};
 let calls=0;
 Object.assign(c,{session:active,state:await c.changeState('account'),navigator:{onLine:true},canSync:()=>true,syncing:false,syncRequested:false,syncFailed:false,countSelection:'',countDirty:false,countSaving:false,
  paintSync(){},paint(){},status(){},console,
  api:async(action,{pending})=>{
   calls++;
   if(calls===1)await c.changeState('account',current=>({...current,pending:[...current.pending,later]}));
   return {ok:true,personal:[],assets:[],parts:[],inventoryCriteria:[],incomes:[],consumptions:calls===1?[initial]:[initial,later],ack:pending.map(row=>row.id),inventoryCounts:[],inventoryLatest:[]};
  }});
 vm.runInContext(app.slice(app.indexOf('let syncRequested=false'),app.indexOf('function showConsumptionView(')),c);
 await c.sync();
 assert.equal(calls,2);assert.equal((await c.changeState('account')).pending.length,0);
 assert.equal(c.syncFailed,false);
});
test('a server that echoes an ID without the corrected amount cannot mark it synced',async()=>{
 const c=await context();
 const request={id:'one',kind:'adjustment',cantidad:4};
 await c.changeState('account',()=>({pending:[request]}));
 Object.assign(c,{session:{user:{document:'account'}},state:await c.changeState('account'),navigator:{onLine:true},canSync:()=>true,syncing:false,syncRequested:false,syncFailed:false,
  paintSync(){},paint(){},status(){},console:{error(){}},api:async()=>({ok:true,personal:[],assets:[],parts:[],inventoryCriteria:[],incomes:[{id:'one',kind:'adjustment',cantidad:0,target:24}],consumptions:[],ack:['one']})});
 vm.runInContext(app.slice(app.indexOf('let syncRequested=false'),app.indexOf('function showConsumptionView(')),c);
 await c.sync();
 assert.equal((await c.changeState('account')).pending.length,1);assert.equal(c.syncFailed,true);
});
test('inventory export creates a readable XLSX with numeric zero and safe XML text',async()=>{
 let blob,filename;
 const src=fs.readFileSync('consumption-query-v2.js','utf8');
 const c=vm.createContext({Blob,TextEncoder,Uint8Array,window:{},URL:{createObjectURL:value=>{blob=value;return 'blob:test'},revokeObjectURL(){}},document:{body:{append(){}},createElement:()=>({click(){filename=this.download},remove(){}})},setTimeout(){}});
 vm.runInContext(src.slice(src.indexOf('function xml('),src.indexOf('const productionDates=')),c);
 c.downloadTableExcel([['REPUESTO','SALDO DE CIERRE'],['O-ring & sello',0]],'inventario.xlsx');
 assert.equal(filename,'inventario.xlsx');
 const buffer=Buffer.from(await blob.arrayBuffer()),files=new Map();let offset=0;
 while(buffer.readUInt32LE(offset)===0x04034b50){
  const size=buffer.readUInt32LE(offset+18),nameLength=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28);
  const name=buffer.subarray(offset+30,offset+30+nameLength).toString();
  const start=offset+30+nameLength+extra;files.set(name,buffer.subarray(start,start+size).toString());offset=start+size;
 }
 assert.ok(files.has('[Content_Types].xml'));
 const sheet=files.get('xl/worksheets/sheet1.xml');
 assert.match(sheet,/O-ring &amp; sello/);assert.match(sheet,/<c r="B2"><v>0<\/v><\/c>/);
 assert.doesNotMatch(sheet,/mergeCell/);
});
