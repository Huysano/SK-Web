const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const app=fs.readFileSync('produccion/app.js','utf8');
function context(){
 const storage=new Map();
 const localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
 const ctx=vm.createContext({crypto:webcrypto,TextEncoder,localStorage,navigator:{onLine:false}});
 vm.runInContext(app.slice(app.indexOf('function createDeviceAccess('),app.indexOf('const deviceAccess=')),ctx);
 ctx.deviceAccess=ctx.createDeviceAccess('test-production');
 return ctx;
}
const productionSession=expires=>Buffer.from(JSON.stringify(['production','123','revision',expires])).toString('base64url')+'.signature';
const expires=Date.now()+12*3600000-3000;
const savedSession={token:productionSession(expires),expiresAt:expires,user:{document:'123',name:'Prueba',role:'admin'}};
function loginContext(){
 const c=context();
 let handler;
 Object.assign(c,{session:null,sessionKey:'session',submitAccess:(id,callback)=>{handler=callback},byId:()=>({reset(){}}),openWorkspace:async options=>{c.opened=options},api:async()=>{throw new Error('Sin conexión')}});
 vm.runInContext(app.slice(app.indexOf("submitAccess('login',"),app.indexOf("byId('login').querySelector('button').disabled=false")),c);
 c.window=c;c.addEventListener=()=>{};c.document={addEventListener(){}};c.atob=atob;
 c.sessionStorage={removeItem(){},getItem(){return null},setItem(){}};
 vm.runInContext(fs.readFileSync('app-entry.js','utf8'),c);
 c.sessionPolicy=c.SKEntry.sessionPolicy('production',()=>c.session?.token,()=>{c.session=null;});
 c.login=handler;return c;
}
test('offline login requires a previous successful login on the same device',async()=>{
 const c=loginContext();
 await assert.rejects(c.login({document:'123',password:'correcta'}),/Acceso local no disponible/);
 assert.equal(c.session,null);assert.equal(c.opened,undefined);
});
test('the remembered password permits offline login while the online token is valid',async()=>{
 const c=loginContext();
 await c.deviceAccess.remember('123','correcta',savedSession);
 await c.login({document:'123',password:'correcta'});
 assert.equal(c.session.token,savedSession.token);assert.equal(c.opened.offlineAccess,true);
});
test('an expired session requires online credentials, even with the remembered password',async()=>{
 const c=loginContext(),expired=Date.now()-1000;
 await c.deviceAccess.remember('123','correcta',{...savedSession,token:productionSession(expired),expiresAt:expired});
 await assert.rejects(c.login({document:'123',password:'correcta'}),/Sesión vencida/);
 assert.equal(c.opened,undefined);
});
test('offline login uses the confirmed 36-hour window after central token expiry',async()=>{
 const hour=3600000;
 for(const hoursAgo of [13,37]){
  const c=loginContext(),confirmedAt=Date.now()-hoursAgo*hour,expiresAt=confirmedAt+12*hour;
  const token=productionSession(expiresAt),cached={...savedSession,token,expiresAt};
  await c.deviceAccess.remember('123','correcta',cached);
  c.localStorage.setItem('sk:offline-session:v1:production:'+token.split('.').at(-1),String(confirmedAt));
  if(hoursAgo===13){
   await c.login({document:'123',password:'correcta'});
   assert.equal(c.session.token,token);assert.equal(c.opened.offlineAccess,true);
  }else{
   await assert.rejects(c.login({document:'123',password:'correcta'}),/Sesión vencida/);
   assert.equal(c.opened,undefined);
  }
 }
});
test('a wrong password or another account cannot open local records',async()=>{
 const c=loginContext();
 await c.deviceAccess.remember('123','correcta',savedSession);
 await assert.rejects(c.login({document:'123',password:'incorrecta'}),/Acceso local no disponible/);
 await assert.rejects(c.login({document:'456',password:'correcta'}),/Acceso local no disponible/);
 assert.equal(c.opened,undefined);
});
test('online login saves local access and skips the offline entry screen',async()=>{
 const c=loginContext();c.navigator.onLine=true;
 c.api=async()=>savedSession;
 await c.login({document:'123',password:'correcta'});
 assert.equal(c.opened.offlineAccess,false);
 assert.equal((await c.deviceAccess.verify('123','correcta')).token,savedSession.token);
});
test('a network failure uses the offline notice even when the browser reports online',async()=>{
 const c=loginContext();c.navigator.onLine=true;
 await c.deviceAccess.remember('123','correcta',savedSession);
 await c.login({document:'123',password:'correcta'});
 assert.equal(c.opened.offlineAccess,true);
});
test('an explicit server rejection is not bypassed using cached credentials',async()=>{
 const c=loginContext();c.navigator.onLine=true;
 await c.deviceAccess.remember('123','correcta',savedSession);
 c.api=async()=>{throw Object.assign(new Error('Documento o contraseña incorrectos'),{centralResponse:true})};
 await assert.rejects(c.login({document:'123',password:'correcta'}),/incorrectos/);
 assert.equal(c.opened,undefined);assert.equal(await c.deviceAccess.verify('123','correcta'),null);
});
test('online sync requires a live central session while offline work uses the local window',()=>{
 const c=vm.createContext({
  sessionPolicy:{check:()=>true,onlineSessionValid:token=>token==='vigente'},
  session:{token:'vigente'},navigator:{onLine:true},
 });
 vm.runInContext(app.slice(app.indexOf('const canSync='),app.indexOf('const database=')),c);
 assert.equal(vm.runInContext('canSync()',c),true);
 c.session.token='vencido';assert.equal(vm.runInContext('canSync()',c),false);
 c.navigator.onLine=false;assert.equal(vm.runInContext('canSync()',c),true);
});
test('sync age handles minutes, hours, days, missing dates and incorrect device clocks',()=>{
 const c=context();
 vm.runInContext(app.slice(app.indexOf('function syncAge('),app.indexOf('function paintOfflineEntry(')),c);
 const now=Date.parse('2026-11-10T20:00:00Z'),ago=minutes=>new Date(now-minutes*60000).toISOString();
 for(const [minutes,expected] of [[0,'Hace menos de un minuto'],[1,'Hace 1 minuto'],[59,'Hace 59 minutos'],[60,'Hace 1 hora'],[180,'Hace 3 horas'],[1440,'Hace 1 día'],[3060,'Hace 2 días y 3 horas']])assert.equal(c.syncAge(ago(minutes),now),expected);
 for(const value of [null,undefined,'','invalid'])assert.equal(c.syncAge(value,now),'SIN SINCRONIZACIONES GUARDADAS');
 assert.equal(c.syncAge(ago(-120),now),'REVISA LA FECHA Y HORA DEL DISPOSITIVO');
});
function noticeContext(){
 const nodes=new Map();
 const byId=id=>{
  if(!nodes.has(id))nodes.set(id,{hidden:true,textContent:'',focus(){this.focused=true},click(){return this.onclick?.({currentTarget:this})}});
  return nodes.get(id);
 };
 const c=vm.createContext({byId,session:savedSession,state:{lastSyncAt:'2026-11-10T19:52:00Z'},navigator:{onLine:false},syncing:false,syncFailed:false,canSync:()=>true,paint(){},window:{addEventListener(){}},setInterval(){}});
 vm.runInContext(app.slice(app.indexOf('function syncAge('),app.indexOf('function redirectLegacyInvitation(')),c);
 return c;
}
test('offline screen uses Spanish local dates and opens saved records without a network call',()=>{
 const c=noticeContext();c.showOfflineEntry();
 assert.equal(c.byId('offlineEntry').hidden,false);assert.equal(c.byId('workspace').hidden,true);
 assert.match(c.byId('offlineLastSync').textContent,/10\/11\/2026/);
 assert.match(c.byId('offlineSyncAdvice').textContent,/36 horas.*sincronización completa/);
 assert.equal(c.byId('offlineEntryTitle').focused,true);
 c.byId('continueOffline').click();
 assert.equal(c.byId('offlineEntry').hidden,true);assert.equal(c.byId('workspace').hidden,false);
});
test('missing sync date is never displayed as January 1970',()=>{
 const c=noticeContext();c.state.lastSyncAt=null;c.showOfflineEntry();
 assert.equal(c.byId('offlineLastSync').textContent,'AÚN NO SE HA SINCRONIZADO');
 assert.match(c.byId('offlineSyncAdvice').textContent,/completar la primera sincronización/);
});
test('refresh while offline keeps the notice and saved records available',async()=>{
 const c=noticeContext();c.showOfflineEntry();
 await c.byId('refreshOfflineData').click();
 assert.match(c.byId('offlineEntryStatus').textContent,/Todavía no hay conexión/);
 assert.equal(c.byId('offlineEntry').hidden,false);
});
test('successful refresh opens the workspace; failed refresh leaves the notice',async()=>{
 const c=noticeContext();c.navigator.onLine=true;c.showOfflineEntry();
 c.sync=async()=>{c.syncFailed=true};
 await c.byId('refreshOfflineData').click();
 assert.equal(c.byId('offlineEntry').hidden,false);assert.match(c.byId('offlineEntryStatus').textContent,/No se pudo actualizar/);
 c.sync=async()=>{c.syncFailed=false};
 await c.byId('refreshOfflineData').click();
 assert.equal(c.byId('offlineEntry').hidden,true);assert.equal(c.byId('workspace').hidden,false);
 assert.equal(c.byId('refreshOfflineData').disabled,false);
});
