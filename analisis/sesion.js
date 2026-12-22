// Sesión de consulta solo en memoria. El servidor comprueba el permiso en cada lectura.
(()=>{
 'use strict';
 const entrada='Inicia sesión de nuevo para consultar.';
 const conexion='No se pudo conectar con SK Web. Comprueba la conexión e inténtalo de nuevo.';
 const denegado='Revisa tu documento o usuario, la contraseña y el permiso de consulta.';
 const anterior=/^(?:Error:\s*)?(?:Acci[oó]n (?:desconocida|no v[aá]lida)|Solicitud no v[aá]lida)\.?$/i;
 const rechazo=/sesi[oó]n|permiso|acceso|autoriz|credencial|token|cuenta desactivada|inicia sesi[oó]n/i;
 const texto=v=>typeof v==='string'?v.trim():'';
 const error=mensaje=>{throw Error(mensaje);};
 const eventos={fin:new Set(),avance:new Set(),reintentar:new Set()};
 const escuchar=(tipo,fn)=>{if(typeof fn==='function')eventos[tipo].add(fn);};
 const avisar=(tipo,...args)=>{for(const fn of eventos[tipo])fn(...args);};
 let actual=null,verificando=null,reloj,revision,actualizando=false;
 const claveActualizacion='skAnalisisUpdateSession';
 function direccion(){
  let url;
  try{url=new URL(window.SK_SYNC_CONFIG?.apiUrl);}catch{}
  if(!url||url.origin!=='https://script.google.com'||url.username||url.password)error('El servicio central de SK Web no está configurado.');
  return url.href;
 }
 async function enviar(s,datos,{cierre=false,reintentar=false}={}){
  const url=direccion();
  for(let intento=0;;intento++){
   if(!cierre&&actual!==s&&verificando!==s)error(entrada);
   const control=new AbortController();
   if(!cierre)s.pendientes.add(control);
   const limite=setTimeout(()=>control.abort(),cierre?8000:60000);
   let respuesta,contenido;
   try{
    respuesta=await fetch(url,{method:'POST',mode:'cors',redirect:'follow',cache:'no-store',
     credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'text/plain;charset=utf-8'},
     body:JSON.stringify(datos),signal:control.signal,keepalive:cierre});
    if(respuesta.ok)contenido=await respuesta.text();
   }catch{respuesta=null;}
   finally{clearTimeout(limite);s.pendientes.delete(control);}
   if(!cierre&&actual!==s&&verificando!==s)error(entrada);
   if(respuesta?.ok){
    let valor;
    try{valor=JSON.parse(contenido);}catch{}
    if(!valor||typeof valor.ok!=='boolean')error('SK Web devolvió una respuesta incompleta. Vuelve a intentarlo.');
    if(reintentar&&s.token&&contenido.includes(s.token))error('No se pudo verificar la respuesta de la central.');
    return valor;
   }
   if([401,403].includes(respuesta?.status)){
    if(s===actual)void cerrar(true);
    error(entrada);
   }
   if(reintentar&&intento===0&&(!respuesta||[502,503,504].includes(respuesta.status))){
    avisar('reintentar');
    await new Promise(resolve=>setTimeout(resolve,1000));
    continue;
   }
   error(respuesta?.status===413?'Reduce el rango de la consulta.':conexion);
  }
 }
 function revocar(s){
  if(!s?.token)return Promise.resolve();
  const datos=s.scope==='analisis'?{action:'analisisLogout',token:s.token}:{action:'sessionLogout',scope:'admin',token:s.token};
  s.token='';
  return enviar(s,datos,{cierre:true}).then(()=>{},()=>{});
 }
 function cerrar(anunciar=false){
  const s=actual||verificando;
  actual=null;verificando=null;
  clearTimeout(reloj);clearTimeout(revision);
  if(!s)return Promise.resolve();
  for(const control of s.pendientes)control.abort();
  s.consultas=null;
  const cierre=revocar(s);
  if(anunciar)avisar('fin');
  return cierre;
 }
 function vigente(s){
  if(!s||s!==actual)error(entrada);
  if(s.vence<=Date.now()){void cerrar(true);error(entrada);}
 }
 function programar(s){
  if(s!==actual)return;
  const ms=s.vence-Date.now();
  if(ms<=0){void cerrar(true);return;}
  reloj=setTimeout(()=>programar(s),Math.min(ms,2147483647));
 }
 function identidad(s,r){
  const u=r?.user;
  if(!r?.ok||!u||!texto(u.username))return false;
  if(s.scope==='analisis')return r.scope==='analisis'&&u.role==='reader'&&!!texto(u.id);
  return ['admin','owner'].includes(u.role);
 }
 async function validar(s){
  const action=s.scope==='analisis'?'analisisWhoAmI':'adminWhoAmI';
  const r=await enviar(s,{action,token:s.token});
  if(!identidad(s,r)||r.user.username!==s.username||r.user.role!==s.rol||
     s.scope==='analisis'&&r.user.id!==s.id||s.vence<=Date.now()){
   if(s===actual)void cerrar(true);
   error(entrada);
  }
 }
 function prepararActualizacion(){
  vigente(actual);
  sessionStorage.setItem(claveActualizacion,JSON.stringify({token:actual.token,scope:actual.scope}));
  actualizando=true;
 }
 function cancelarActualizacion(){
  sessionStorage.removeItem(claveActualizacion);
  actualizando=false;
 }
 function hayActualizacionPendiente(){return sessionStorage.getItem(claveActualizacion)!==null;}
 function vencimientoAdmin(token){
  try{
   const parte=token.split('.')[0],texto=atob(parte.replace(/-/g,'+').replace(/_/g,'/'));
   const campos=texto.split('|'),vence=Number(campos[2]);
   return campos.length===3&&Number.isFinite(vence)?vence:0;
  }catch{return 0;}
 }
 async function reanudarActualizacion(){
  const guardado=sessionStorage.getItem(claveActualizacion);
  sessionStorage.removeItem(claveActualizacion);
  actualizando=false;
  if(!guardado)return null;
  let credencial;
  try{credencial=JSON.parse(guardado)}catch{error('No se pudo conservar la sesión. Inicia sesión de nuevo.');}
  const {token,scope}=credencial||{};
  if(typeof token!=='string'||token.length>16384||!['analisis','admin'].includes(scope)||
     (scope==='analisis')!==token.startsWith('ska1.'))error('No se pudo conservar la sesión. Inicia sesión de nuevo.');
  const s=verificando={scope,token,pendientes:new Set()};
  try{
   const r=await enviar(s,{action:scope==='analisis'?'analisisWhoAmI':'adminWhoAmI',token});
   s.vence=scope==='analisis'?Number(r.expiresAt):vencimientoAdmin(token);
   if(!identidad(s,r)||!Number.isFinite(s.vence)||s.vence<=Date.now())error(entrada);
   s.username=r.user.username;s.rol=r.user.role;s.id=r.user.id;
   await validar(s);
   if(s!==verificando)error(entrada);
   s.consultas=crearConsultasSK({
    token,lectura:(action,campos)=>lectura(s,action,campos),vigente:()=>vigente(s),
    validar:()=>validar(s),avance:(n,total)=>avisar('avance',n,total)
   });
   actual=s;verificando=null;programar(s);programarRevision(s);
   return {nombre:texto(r.user.name)||s.username,rol:'Solo consulta',...s.consultas.opciones()};
  }finally{
   if(s===verificando)verificando=null;
   if(s!==actual)void revocar(s);
  }
 }
 // El resumen ya descargado puede seguir en pantalla aunque no haya más consultas.
 function programarRevision(s){
  if(s!==actual||document.hidden)return;
  clearTimeout(revision);
  revision=setTimeout(()=>revisar(s),5*60*1000);
 }
 async function revisar(s){
  if(!s||s!==actual||s.revisando||document.hidden)return;
  s.revisando=true;
  try{
   vigente(s);
   await validar(s);
  }catch{
   // Una revocación cierra la sesión en validar. Un error de red admite reintento.
  }finally{
   s.revisando=false;
   programarRevision(s);
  }
 }
 async function lectura(s,action,campos){
  vigente(s);
  if(!['skAnalisisV1','historyQueryV1'].includes(action))error('Consulta no disponible.');
  const datos={...campos,action,token:s.token,sessionScope:s.scope};
  // El resumen anterior autentica al administrador sin admitir campos opcionales nuevos.
  if(s.scope==='admin'&&action==='skAnalisisV1'){delete datos.personal;delete datos.sessionScope;}
  const r=await enviar(s,datos,{reintentar:true});
  vigente(s);
  if(!r.ok&&rechazo.test(String(r.error||''))){void cerrar(true);error(entrada);}
  return r;
 }
 async function acceder(datos){
  if(actual||verificando)error('Ya hay una sesión abierta o en verificación.');
  const username=texto(datos?.username);
  let password=datos?.password;
  if(!username||username.length>100||typeof password!=='string'||!password||password.length>1024)error('Escribe tu documento o usuario y tu contraseña.');
  const s=verificando={scope:'analisis',pendientes:new Set()};
  try{
   let r=await enviar(s,{action:'analisisLogin',document:username,password});
   // Solo una central anterior que no reconoce la acción permite la compatibilidad de administrador.
   if(!r.ok&&anterior.test(texto(r.error))){
    s.scope='admin';
    r=await enviar(s,{action:'adminLogin',username,password});
   }
   password='';
   if(!r.ok)error(denegado);
   const token=texto(r.token);
   if(!token||token.length>16384||(s.scope==='analisis')!==token.startsWith('ska1.'))error(denegado);
   s.token=token;
   s.vence=typeof r.expiresAt==='number'?r.expiresAt:Date.parse(r.expiresAt);
   if(!identidad(s,r)||!Number.isFinite(s.vence)||s.vence<=Date.now())error(denegado);
   s.username=r.user.username;s.rol=r.user.role;s.id=r.user.id;
   await validar(s);
   if(s!==verificando)error(entrada);
   s.consultas=crearConsultasSK({
    token,lectura:(action,campos)=>lectura(s,action,campos),vigente:()=>vigente(s),
    validar:()=>validar(s),avance:(n,total)=>avisar('avance',n,total)
   });
   actual=s;verificando=null;programar(s);vigente(s);programarRevision(s);
   return {nombre:texto(r.user.name)||s.username,rol:'Solo consulta',...s.consultas.opciones()};
  }finally{
   password='';
   if(s===verificando)verificando=null;
   if(s!==actual)void revocar(s);
  }
 }
 async function usar(nombre,dato){
  const s=actual;
  vigente(s);
  const resultado=await s.consultas[nombre](dato);
  vigente(s);
  return resultado;
 }
 window.analisis=Object.freeze({
  comparar:q=>usar('comparar',q),
  acceder,reanudarActualizacion,prepararActualizacion,cancelarActualizacion,hayActualizacionPendiente,
  resumen:warehouse=>usar('resumen',warehouse),periodo:q=>usar('periodo',q),
  detalle:q=>usar('detalle',q),nueva:q=>usar('nueva',q),mover:paso=>usar('mover',paso),
  exportar:()=>usar('exportar'),salir:()=>cerrar(),
  alTerminar:fn=>escuchar('fin',fn),alExportar:fn=>escuchar('avance',fn),alReintentar:fn=>escuchar('reintentar',fn)
 });
 window.addEventListener('pagehide',()=>{if(!actualizando)void cerrar(true);});
 window.addEventListener('pageshow',()=>{if(actual&&actual.vence<=Date.now())void cerrar(true);});
 document.addEventListener('visibilitychange',()=>{
  clearTimeout(revision);
  if(!document.hidden)void revisar(actual);
 });
})();
