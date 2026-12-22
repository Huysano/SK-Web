const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app-entry.js','utf8'),hour=3600000;
function storage(){
 const rows=new Map();
 return {getItem:key=>rows.get(key)??null,setItem:(key,value)=>rows.set(key,String(value)),removeItem:key=>rows.delete(key)};
}
function fixture(scope='plaza'){
 let now=Date.UTC(2026,10,25),token,deadline,locks=0;
 const listeners={},tab=storage(),device=storage();
 const alerts=[],window={addEventListener:(name,fn)=>{listeners[name]=fn;},alert:message=>alerts.push(message)};
 vm.runInNewContext(source,{window,document:{addEventListener:window.addEventListener},Date:{now:()=>now},localStorage:device,sessionStorage:tab,atob,setTimeout:(fn,ms)=>{deadline={fn,ms};return 1;},clearTimeout(){}});
 const policy=window.SKEntry.sessionPolicy(scope,()=>token,()=>{locks++;token=null;});
 function session(duration,principal=false){
  const end=now+duration*hour;
  const value=principal?{type:'session',kind:'principal',scope,expiresAt:end}:
   scope==='admin'?'123|assistant|'+end:scope==='plaza'?'123|plaza_operator|'+end:[scope,'123','rev',end];
  return (principal?'sk2.':'')+Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')+'.sig'+end;
 }
 return {policy,device,session,listeners,alerts,active:t=>{token=t;},login(t){policy.signedIn(t);token=t;policy.check();},advance:h=>{now+=h*hour;},tick:ms=>{now+=ms;},timer:()=>deadline,get locks(){return locks;}};
}
for(const scope of ['plaza','labor','desmin','obras','selectivos']){
 test(scope+' acepta sesiones anteriores vigentes y respeta su vencimiento aunque sincronice antes',()=>{
  for(const principal of [false,true]){
   const c=fixture(scope),t=c.session(12,principal);
   c.active(t);assert.equal(c.policy.check(),true);c.advance(11);c.policy.synced(t);
   assert.equal(c.timer().ms,hour*12); // El temporizador original mantiene su vencimiento.
   c.advance(1);c.timer().fn();assert.equal(c.locks,1);assert.equal(c.policy.allows(t),false);
   assert.throws(()=>c.policy.requireActive(t),/Sesión vencida/);
  }
 });
}
test('una sesión heredada de Producción sin confirmación local no supera su vencimiento central',()=>{
 const c=fixture('production'),t=c.session(12);c.active(t);
 assert.equal(c.policy.check(),true);c.advance(12);
 assert.equal(c.policy.check(),false);
});
test('SK Web conserva 36 horas locales desde la confirmación e impide usar el token central vencido',()=>{
 for(const principal of [false,true]){
  const c=fixture('admin'),t=c.session(12,principal);c.login(t);
  c.advance(11);c.policy.synced(t);assert.equal(c.policy.onlineSessionValid(t),true);
  c.advance(1);assert.equal(c.policy.onlineSessionValid(t),false);c.policy.requireActive(t);
  c.advance(10);c.policy.synced(t);c.listeners.pageshow();c.listeners.online();c.policy.signedOut();
  c.advance(25);assert.equal(c.policy.check(),true);
  c.tick(1);c.timer().fn();assert.equal(c.locks,1);assert.equal(c.policy.allows(t),false);
 }
});
test('Producción mantiene 36 horas offline desde el ingreso confirmado, no desde el vencimiento central',()=>{
 const c=fixture('production'),t=c.session(12);c.login(t);
 c.advance(12);assert.equal(c.policy.onlineSessionValid(t),false);assert.equal(c.policy.check(),true);
 c.advance(24);c.policy.synced(t);assert.equal(c.policy.check(),true);
 c.tick(1);assert.equal(c.policy.allows(t),false);
});
test('una sincronización completa y vigente renueva las 36 horas offline de Producción',()=>{
 const c=fixture('production'),t=c.session(20);c.login(t);
 c.advance(11);c.policy.synced(t);
 c.advance(36);assert.equal(c.policy.check(),true);assert.equal(c.policy.onlineSessionValid(t),false);
 c.tick(1);assert.equal(c.policy.allows(t),false);
});
test('SK Web exige una confirmación real y vigente para ampliar el acceso local',()=>{
 const c=fixture('admin'),t=c.session(12);c.active(t);
 assert.equal(c.policy.check(),true); // Sesión antigua sin comprobante en este dispositivo.
 c.advance(12);assert.equal(c.policy.check(),false);
 assert.throws(()=>c.policy.signedIn(t),/Sesión vencida/);
 const confirmed=c.session(12,true);c.login(confirmed);
 c.advance(14);assert.equal(c.policy.allows(confirmed),true);
 c.policy.reject(confirmed);assert.equal(c.policy.allows(confirmed),false);
 c.policy.synced(confirmed);assert.equal(c.policy.allows(confirmed),false);
});
test('SK Web no admite una supuesta confirmación posterior al vencimiento central',()=>{
 const c=fixture('admin'),t=c.session(12);c.active(t);c.advance(14);
 const prefix='sk:offline-session:v1:admin:';
 c.device.setItem(prefix+t.split('.').at(-1),String(Date.UTC(2026,10,25)+13*hour));
 assert.equal(c.policy.check(),false);
});
test('la última sincronización confirmada mueve la ventana de 36 horas sin exceder la vigencia',()=>{
 const c=fixture(),t=c.session(100);c.login(t);
 c.advance(24);c.policy.synced(t);
 c.advance(36);assert.equal(c.policy.check(),true);
 c.tick(1);c.listeners.pageshow();assert.equal(c.locks,1);assert.equal(c.policy.allows(t),false);
 c.policy.synced(t);assert.equal(c.policy.allows(t),false);
 const fresh=c.session(12);c.login(fresh);assert.equal(c.policy.check(),true);
});
test('reabrir, recuperar conexión o usar otra sesión no renuevan el plazo',()=>{
 const c=fixture(),t=c.session(100);c.login(t);
 c.advance(35);c.listeners.online();c.listeners.visibilitychange();c.policy.synced('otro');
 c.advance(2);let prevented=false,stopped=false;
 c.listeners.submit({preventDefault(){prevented=true;},stopImmediatePropagation(){stopped=true;}});
 assert.ok(prevented&&stopped);assert.equal(c.locks,1);
 c.advance(-4);assert.equal(c.policy.allows(t),false);
});
test('Plaza y SK Web Admin avisan al bloquear una acción por sesión vencida',()=>{
 for(const scope of ['plaza','admin']){
  const c=fixture(scope),token=c.session(1);c.login(token);c.advance(40);let prevented=false;
  c.listeners.click({preventDefault(){prevented=true;},stopImmediatePropagation(){}});
  assert.equal(prevented,true,scope);assert.match(c.alerts[0],/Debes renovar tu sesión/);
 }
 const production=fixture('production'),token=production.session(1);production.login(token);production.advance(40);
 production.listeners.click({preventDefault(){},stopImmediatePropagation(){}});
 assert.equal(production.alerts.length,0);
});
test('el rechazo central y una fecha del dispositivo anterior a la confirmación exigen credenciales',()=>{
 const c=fixture(),t=c.session(12);c.login(t);c.policy.reject('otra');assert.equal(c.locks,0);
 c.advance(-1);c.listeners.focus();assert.equal(c.locks,1);c.advance(1);
 assert.equal(c.policy.allows(t),false);
 const newer=c.session(11);c.login(newer);c.policy.reject(newer);assert.equal(c.locks,2);
});
test('credenciales sin vencimiento comprobable se rechazan',()=>{
 const c=fixture();for(const t of ['', 'inválido','a.b'])assert.equal(c.policy.allows(t),false);
});
