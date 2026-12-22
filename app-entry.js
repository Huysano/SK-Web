(()=>{
 'use strict';
 const hour=3600000, offlineLimit=36*hour;
 const loginMessage='Sesión vencida. Conéctate a internet e inicia sesión con tu usuario y contraseña para registrar. Tus pendientes siguen guardados.';
 try{
  for(const key of Object.keys(localStorage)){
   if(key.startsWith('sk:entrada:v1:'))localStorage.removeItem(key);
  }
 }catch{}

 function tokenExpiry(token,scope){
  try{
   const bits=token.split('.'),principal=bits.length===3&&bits[0]==='sk2';
   if((!principal&&bits.length!==2)||!bits.at(-1))return 0;
   const payload=atob(bits[principal?1:0].replace(/-/g,'+').replace(/_/g,'/'));
   if(principal){
    const claims=JSON.parse(payload);
    return claims.type==='session'&&claims.kind==='principal'&&claims.scope===scope?Number(claims.expiresAt):0;
   }
   if(scope==='labor'||scope==='production'||scope==='desmin'||scope==='obras'||scope==='selectivos'){
    const parts=JSON.parse(payload);
    return parts.length===4&&parts[0]===scope?Number(parts[3]):0;
   }
   const parts=payload.split('|');
   const roles=scope==='admin'?['owner','admin','assistant']:['plaza_operator','plaza_assistant','plaza_supervisor','plaza_admin'];
   return parts.length===3&&roles.includes(parts[1])?Number(parts[2]):0;
  }catch{return 0;}
 }

 function sessionPolicy(scope,current,onExpired){
  const prefix='sk:offline-session:v1:'+scope+':',notice=prefix+'notice';
  const key=token=>prefix+token.split('.').at(-1);
  let timer,scheduled=0;
  // Una señal sólo informa presencia. Nunca renueva la sesión, marca como
  // sincronizado ni toca la cola de inventarios. Salir puede recargar la página.
  let announced='',lastSignal=0;
  async function signal(token,closing=false){
   const url=window.SK_SYNC_CONFIG?.apiUrl;
   if(!url||!token||end(token)<=Date.now()||navigator.onLine===false||(!closing&&document.hidden))return;
   if(!closing&&announced===token&&Date.now()-lastSignal<110000)return;
   announced=token;lastSignal=Date.now();
   try{
    await fetch(url,{method:'POST',cache:'no-store',credentials:'omit',keepalive:closing,
     headers:{'Content-Type':'text/plain;charset=utf-8'},
     body:JSON.stringify({action:closing?'sessionLogout':'sessionPulse',scope,token})});
   }catch{} // Sin red, el panel conserva la última señal recibida.
  }
  function signedOut(){
   const token=current();
   if(token&&allows(token))void signal(token,true);
   announced='';lastSignal=0;
  }
  if(typeof window.setInterval==='function'){
   window.setInterval(()=>{if(!document.hidden&&current())check()},120000);
  }
  function end(token){return tokenExpiry(token,scope);}
  function deadline(token){
   if(!token)return 0;
   const until=end(token),now=Date.now();
   if(!Number.isFinite(until)||until<=0)return 0;
   const raw=localStorage.getItem(key(token));
   // Las sesiones anteriores a esta versión fueron emitidas por el servidor por 12 horas.
   const last=raw===null?until-12*hour:Number(raw);
   // Solo signedIn y synced escriben una confirmación positiva para esta firma.
   // Una fecha estimada de una sesión antigua nunca da acceso después de su vencimiento.
   const confirmedOfflineScope=(scope==='admin'||scope==='production')&&raw!==null&&last>0&&last<until;
   const localEnd=confirmedOfflineScope?last+offlineLimit+1:Math.min(until,last+offlineLimit+1);
   if(!(last>0)||last>now||now>=localEnd){
    if(raw!=='0')localStorage.setItem(key(token),'0');
    return 0;
   }
   return localEnd;
  }
  function allows(token){return Boolean(deadline(token));}
  function onlineSessionValid(token){return allows(token)&&end(token)>Date.now();}
  function check(){
   const token=current();
   const next=deadline(token);
   if(next!==scheduled){
    clearTimeout(timer);scheduled=next;
    if(next)timer=setTimeout(()=>{scheduled=0;check();},Math.max(1,next-Date.now()));
   }
   if(token&&!next){
    sessionStorage.setItem(notice,'1');
    onExpired(loginMessage);
   }
   if(next)void signal(token);
   return Boolean(next);
  }
  function requireActive(token){
   if(!token||token!==current()||!check())throw new Error(loginMessage);
  }
  function signedIn(token){
   const until=end(token);
   if(!Number.isFinite(until)||until<=Date.now()||(scope==='admin'&&localStorage.getItem(key(token))==='0'))throw new Error(loginMessage);
   localStorage.setItem(key(token),String(Date.now()));
   sessionStorage.removeItem(notice);
   announced=token;lastSignal=Date.now();
   // Retirar comprobantes antiguos al recibir credenciales nuevas.
   for(const entry of Object.keys(localStorage)){
    if(entry.startsWith(prefix)&&entry!==key(token)){
     const stamp=Number(localStorage.getItem(entry));
     if(stamp>0&&Date.now()-stamp>7*24*hour)localStorage.removeItem(entry);
    }
   }
  }
  function synced(token){
   if(token&&token===current()&&check()&&end(token)>Date.now()){
    localStorage.setItem(key(token),String(Date.now()));check();
   }
  }
  function reject(token,savedLogin=false){
   if(!token)return;
   const active=token===current();
   if(!active&&!(scope==='admin'&&savedLogin&&end(token)>0))return;
   localStorage.setItem(key(token),'0');
   if(active)check();
  }
  function guardEvent(event){
   if(current()&&!check()){
    event.preventDefault();event.stopImmediatePropagation();
    if(scope==='admin'||scope==='plaza')window.alert('Debes renovar tu sesión para continuar. Inicia sesión nuevamente.');
   }
  }
  for(const name of ['focus','pageshow','online','storage'])window.addEventListener(name,check);
  document.addEventListener('visibilitychange',check);
  for(const name of ['submit','click'])window.addEventListener(name,guardEvent,true);
  return {allows,onlineSessionValid,check,signedIn,signedOut,synced,reject,requireActive,loginMessage,notice:()=>sessionStorage.getItem(notice)?loginMessage:''};
 }
 const rejected=message=>/sesi[oó]n.*(?:venci[oó]|vencida|no v[aá]lida|revocada)|inicia sesi[oó]n|(?:cuenta|equipo).*no tiene acceso/i.test(String(message||''));
 // Activar una versión con la sesión abierta requiere confirmar primero la cola del módulo.
 async function activateUpdate(registration){
  const worker=registration?.waiting||registration?.installing;
  if(!worker)return true;
  if(!await waitForWorker(worker,['installed','activating','activated']))return false;
  if(worker.state==='activated')return true;
  if(!await window.SKPrepareUpdate?.())return false;
  if(worker.state==='installed'){
   const approved=await new Promise(resolve=>{
    const channel=new MessageChannel();
    const finish=value=>{clearTimeout(timer);channel.port1.close();resolve(value)};
    const timer=setTimeout(()=>finish(worker.state==='activated'),4000);
    channel.port1.onmessage=event=>finish(event.data===true);
    try{worker.postMessage({type:'SK_APPLY_SYNCED_UPDATE'},[channel.port2])}
    catch{finish(false)}
   });
   if(!approved)return false;
  }
  return waitForWorker(worker,['activated']);
 }
 function waitForWorker(worker,states){
  return new Promise(resolve=>{
   const finish=value=>{clearTimeout(timer);worker.removeEventListener('statechange',inspect);resolve(value)};
   const inspect=()=>{if(states.includes(worker.state))finish(true);else if(worker.state==='redundant')finish(false)};
   const timer=setTimeout(()=>finish(false),45000);
   worker.addEventListener('statechange',inspect);inspect();
  });
 }
 window.SKEntry={sessionPolicy,rejected,activateUpdate};
 if(typeof navigator!=='undefined'&&navigator.serviceWorker?.ready){
  navigator.serviceWorker.ready.then(registration=>{
   if(registration.scope!==new URL('./',location.href).href)return;
   let applying=false;
   const consider=async()=>{
    if(applying||!navigator.serviceWorker.controller||!registration.waiting||!window.SKPrepareUpdate)return;
    applying=true;
    try{await activateUpdate(registration)}catch(error){console.warn('Actualización aplazada:',error.message)}
    finally{applying=false}
   };
   const observe=()=>registration.installing?.addEventListener('statechange',consider);
   registration.addEventListener('updatefound',observe);
   for(const event of ['online','focus','skweb-synced','skplaza-synced'])window.addEventListener(event,consider);
   observe();void consider();
  }).catch(()=>{});
 }
})();
