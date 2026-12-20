const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../sync-api.js'),'utf8');
function client({role='assistant',pending=[],respond,background,requireOnlineSession,storeNames=['personal'],onWrite,refresh=async()=>{}}={}){
 let token='old',locks=0,waits=0,writes=0;const requests=[],status={textContent:''},states=[],alerts=[];
 const store=new Map(),window={SK_SYNC_CONFIG:{apiUrl:'https://script.google.com/macros/s/test/exec'},
 SKAdminSyncUI:{setState:state=>states.push(state)},
 SKAdminAuth:{requireOnlineSession,ready:()=>Boolean(token),user:()=>({role}),token:()=>token,
 waitForLoginRenewal:async()=>{waits++;if(background)await background(value=>{token=value})},
 sessionRejected:sent=>{if(token===sent){locks++;token=null;}}},
 addEventListener(){},dispatchEvent(){},writeSyncedSnapshot:async data=>{writes++;onWrite?.(data)}};
 vm.runInNewContext(source,{window,document:{querySelector:selector=>selector==='#syncStatus'?status:null},navigator:{onLine:true},
 localStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},
 stores:storeNames,all:async()=>pending,refresh,seedParts:async()=>{},AbortController,setTimeout,clearTimeout,
 CustomEvent:class{},Event:class{},console:{error(){}},alert:message=>alerts.push(message),
 fetch:async(_,options)=>{const payload=JSON.parse(options.body);requests.push(payload);return {ok:true,json:async()=>respond(payload,requests.length)}}});
 return {store,sync:options=>window.skSyncApi.sync(options),requests,status,states,alerts,get locks(){return locks},get waits(){return waits},get writes(){return writes}};
}
for(const role of ['assistant','admin','owner'])test(role+': expired cached token waits for ongoing login and retries with fresh token',async()=>{
 const c=client({role,background:async set=>set('fresh'),respond:(payload,n)=>n===1?{ok:false,error:'La sesión de Web Admin venció'}:{ok:true,notModified:true}});
 assert.equal(await c.sync({silent:true}),true);assert.deepEqual(c.requests.map(x=>x.token),['old','fresh']);assert.equal(c.locks,0);assert.equal(c.waits,1);
});
for(const silent of [true,false])test('expired session blocks further sync until online login, silent='+silent,async()=>{
 const pending=[{id:'p',syncState:'pending'}];
 const c=client({pending,respond:()=>({ok:false,error:'La sesión de Web Admin venció'})});
 assert.equal(await c.sync({silent}),false);assert.equal(c.locks,1);assert.equal(c.writes,0);
 assert.equal(pending[0].syncState,'pending');assert.match(c.status.textContent,/Inicia sesión con internet/);
 assert.equal(await c.sync({silent}),false);assert.equal(c.requests.length,1);
});
test('role restrictions remain enforced and show their actual error',async()=>{
 const pending=[{id:'p',syncState:'pending'}],c=client({pending,respond:()=>({ok:false,error:'Tu rol no permite modificar: inventoryCriteria'})});
 assert.equal(await c.sync({silent:true}),false);assert.equal(c.locks,0);assert.equal(c.requests.length,1);assert.equal(c.writes,0);assert.match(c.status.textContent,/Tu rol no permite modificar: inventoryCriteria/);assert.equal(pending[0].syncState,'pending');
});
test('revoked account is not treated as an expired session or retried',async()=>{
 const c=client({respond:()=>({ok:false,error:'La cuenta ya no tiene acceso a Web Admin'})});
 assert.equal(await c.sync({silent:true}),false);assert.equal(c.locks,1);assert.equal(c.waits,0);assert.equal(c.requests.length,1);assert.match(c.status.textContent,/cuenta ya no tiene acceso/);
});

test('Admin pide una copia completa a servidores que no anuncian revisiones de colaboradores',async()=>{
 const c=client({respond:q=>{assert.equal(q.since,'');return {ok:true,data:{personal:[],assets:[]},updatedAt:'same-old-revision'}}});
 c.store.set('skWebServerUpdatedAt','same-old-revision');assert.equal(await c.sync({silent:true}),true);assert.equal(c.writes,1);
});

test('Admin negocia revisiones fiables, reutiliza la revisión y fuerza la lectura al consultar manualmente',async()=>{
 const c=client({respond:()=>({ok:true,data:{personal:[],assets:[]},updatedAt:'new-revision',capabilities:{collaboratorRevisionsV1:true}})});
 assert.equal(await c.sync({silent:true}),true);assert.equal(await c.sync({silent:true}),true);assert.equal(await c.sync({silent:false}),true);
 assert.deepEqual(c.requests.map(q=>q.since),['','new-revision','']);
});

test('el acceso local permite conservar pendientes hasta renovar la sesión central',async()=>{
 const pending=[{id:'local',syncState:'pending'}];
 const c=client({pending,requireOnlineSession(){throw new Error('Acceso local activo. Vuelve a ingresar con internet.')}});
 assert.equal(await c.sync({silent:true}),false);
 assert.deepEqual(c.requests,[]);assert.equal(c.locks,0);assert.equal(c.writes,0);
 assert.match(c.status.textContent,/Acceso local activo/);assert.equal(pending[0].syncState,'pending');
});

test('una copia antigua con filas vacías conserva fichas con y sin medida',async()=>{
 const old={id:'a1',clase:'Pulidora'},measured={id:'a2',clase:'Pulidora',tamano:4.5,unidadTamano:'in'};
 let saved;
 const c=client({storeNames:['personal','assets','inventoryCriteria'],onWrite:data=>{saved=data},
  respond:()=>({ok:true,data:{assets:[null,old,null,measured],personal:[],inventoryCriteria:[null,{id:'p',name:'Pulidora'}]}})});
 assert.equal(await c.sync({silent:true}),true,c.status.textContent);
 assert.deepEqual(Array.from(saved.assets),[old,measured]);
 assert.deepEqual(Array.from(saved.inventoryCriteria,x=>x.id),['p']);
});

test('una fila vacía no confirma ni sustituye un activo pendiente del dispositivo',async()=>{
 const pending=[{id:'p1',clase:'Pulidora',syncState:'pending'}];
 const c=client({pending,storeNames:['assets'],respond:()=>({ok:true,data:{assets:[null]}})});
 assert.equal(await c.sync({silent:true}),false);
 assert.equal(c.writes,0);
 assert.equal(pending[0].syncState,'pending');
 assert.match(c.status.textContent,/activo iba a perderse/);
});

test('la primera descarga de la central no envía la copia inicial de AppSheet como altas nuevas',async()=>{
 const local=[],window={ASSET_SEED:[{id:'anterior',clase:'Pulidora'}],SK_SYNC_CONFIG:{apiUrl:'https://example.test'}};
 const ctx=vm.createContext({window,all:async()=>local,put:async(_,row)=>local.push(row),now:()=>'2026-12-20T13:00:00Z'});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../asset-seed.js'),'utf8'),ctx);
 assert.equal(await ctx.seedAssets(),false);
 assert.equal(local.length,0);
 delete window.SK_SYNC_CONFIG;
 assert.equal(await ctx.seedAssets(),true,'sigue disponible el arranque local sin central');
 assert.equal(await ctx.seedAssets(),false);
 assert.equal(local.length,1);assert.equal(local[0].id,'anterior');
 window.skSyncApi={configured:()=>true};
 assert.equal(await ctx.seedAssets(),false);
 assert.equal(local[0].syncState,'pending');
});

for(const legacy of [false,true])test('sincronizar y mostrar altas antiguas con historial '+(legacy?'del 18 de diciembre':'actual'),async()=>{
 const history={...require('../asset-history.js')};
 if(legacy){delete history.registroDeActivo;delete history.conRegistro}
 const list={},window={SKAssetHistory:history,addEventListener(){}};
 const document={addEventListener(){},querySelector:selector=>selector==='#noveltyList'?list:null,getElementById:()=>null};
 const assets=[
  {id:'a',clase:'Pulidora',registrationFingerprint:'anterior',createdAt:'2026-11-10T14:00:00Z'},
  {id:'b',clase:'Motosierra',initialRegistration:{source:'admin',at:'pendiente'}},
  {id:'c',clase:'Pulidora',tamano:4.5,unidadTamano:'in',initialRegistration:{source:'admin',at:'2026-12-10T14:00:00Z'}}
 ];
 const reply={assets:[null,...assets],blendingIncomes:[{id:'i',assetId:'a',createdAt:'2026-12-11T14:00:00Z'}]};
 let local;
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../asset-history-ui.js'),'utf8'),
  {window,document,all:async name=>local[name]||[]});
 const c=client({storeNames:['assets','blendingIncomes'],respond:()=>({ok:true,data:structuredClone(reply)}),
  onWrite:data=>{local=data},refresh:()=>window.SKAssetHistoryUI.renderList([],local.assets)});
 for(const silent of [true,false]){
  assert.equal(await c.sync({silent}),true,c.status.textContent);
  assert.equal(c.states.at(-1),'synced');
  assert.deepEqual(Array.from(local.assets),assets);
  assert.match(list.innerHTML,/Ingreso a bodega/);
  assert.equal((list.innerHTML.match(/assetRegistration/g)||[]).length,legacy?0:3);
  if(!legacy)assert.match(list.innerHTML,/Sin fecha/);
  assert.equal(window.SKAssetHistoryUI.latestNovelty({asset:assets[1],events:[]})?.title,legacy?undefined:'Registro');
 }
});
