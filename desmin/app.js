'use strict';
const warehouseId=document.documentElement.dataset.warehouse||'desmin';
const warehouseApp={id:warehouseId,name:{desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'}[warehouseId]};
if(!warehouseApp.name)throw new Error('Bodega no configurada.');
window.SKWarehouseScope=warehouseApp.id;
const byId=id=>document.getElementById(id);
const status=message=>{byId('status').textContent=message};
const sessionKey='sk-'+warehouseApp.id+'-session';
let session=null;
const sessionPolicy=window.SKEntry.sessionPolicy(warehouseApp.id,()=>session?.token,message=>closeSession(true,message));
const roleLabels={admin:'Administrador',assistant:'Auxiliar',warehouse:'Bodeguero/a'};
const personLabel=row=>[row.nombre,row.documento].filter(Boolean).join(' · ');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const canSync=()=>session?.token&&sessionPolicy.check();
const displayDate=value=>value?value.split('-').reverse().join('/'):'';
function parseDate(value){
 const match=value.trim().match(/^(\d{2})(\/?)(\d{2})\2(\d{4})$/);
 if(!match)return '';
 const [,day,,month,year]=match,iso=year+'-'+month+'-'+day;
 const date=new Date(iso+'T00:00:00Z');
 return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===iso?iso:'';
}
function readDate(input){
 const iso=parseDate(input.value);
 input.setCustomValidity(input.value&&!iso?'Escribe una fecha válida en formato DD/MM/AAAA.':'');
 if(iso)input.value=displayDate(iso);
 return iso;
}
window.SKProductionDates={displayDate,readDate};
function createDeviceAccess(namespace) {
    const key = namespace + ':device-access:v1';
    const id = (value) => String(value).trim().toLowerCase();
    const read = () => { try {
        return Object.assign(Object.create(null), JSON.parse(localStorage.getItem(key) || '{}'));
    }
    catch {
        return Object.create(null);
    } };
    const write = (rows) => localStorage.setItem(key, JSON.stringify(rows));
    const hex = (bytes) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    async function hash(password, salt) { const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, material, 256))); }
    return {
        async remember(username, password, session) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))), derived = await hash(password, salt), rows = read(); rows[id(username)] = { salt, hash: derived, session, confirmedAt: new Date().toISOString() }; write(rows); },
        async verify(username, password) { const row = read()[id(username)]; if (!row || await hash(password, row.salt) !== row.hash)
            return null; return row.session; },
        byToken(token) { return Object.values(read()).find(row => row.session?.token === token)?.session || null; },
        remove(username) { const rows = read(); delete rows[id(username)]; write(rows); },
        revokeToken(token) { const rows = read(); for (const name of Object.keys(rows))
            if (rows[name].session?.token === token)
                delete rows[name]; write(rows); }
    };
}
const deviceAccess=createDeviceAccess('sk-'+warehouseApp.id);
async function api(action,data={}){
 if(!navigator.onLine){const error=new Error('Sin conexión. Conéctate a internet e inténtalo de nuevo.');error.connectionFailure=true;throw error;}
 const controller=new AbortController();let timeout;
 const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>{
  const error=new Error('El servidor tardó más de 45 segundos. Tus registros siguen guardados para reintentar.');
  error.connectionFailure=true;reject(error);controller.abort();
 },45000)});
 try{
  const exchange=(async()=>{
   let response,result;
   try{
    response=await fetch(window.SK_SYNC_CONFIG.apiUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...data}),signal:controller.signal,redirect:'follow',cache:'no-store',credentials:'omit'});
    if(response.ok)result=await response.json();
   }catch(cause){const error=new Error('No se pudo conectar con el servidor de '+warehouseApp.name+'. Los registros pendientes se conservan.');error.connectionFailure=true;throw error;}
   if(!response.ok)throw new Error('Error de conexión ('+response.status+')');
   if(result?.ok!==true){const error=new Error(result?.error||'No se pudo completar la solicitud');error.centralResponse=true;if(data.token&&window.SKEntry.rejected(error.message))sessionPolicy.reject(data.token);throw error;}
   return result;
  })();
  return await Promise.race([exchange,deadline]);
 }finally{clearTimeout(timeout)}
}

const login=byId('login'),feedback=byId('accessStatus');
function closeSession(forced,message=''){
 if(!forced&&!window.SKProductionWarehouse.leaveCurrent())return;
 if(!forced&&!message)sessionPolicy.signedOut?.();
 if(forced&&session)deviceAccess.revokeToken(session.token);
 try{
  if(JSON.parse(localStorage.getItem(sessionKey)||'null')?.token===session?.token)localStorage.removeItem(sessionKey);
 }catch{localStorage.removeItem(sessionKey)}
 session=null;
 window.SKProductionWarehouse?.close();
 byId('workspace').hidden=byId('productionHeader').hidden=byId('productionSync').hidden=true;
 byId('access').hidden=false;
 byId('operatorName').textContent=byId('operatorRole').textContent='';
 login.reset();
 status('');feedback.textContent=message;
}
async function openWorkspace(){
 const active=session;
 if(!active||!sessionPolicy.check())return;
 if(!roleLabels[active.user?.role]||!active.user.document)throw new Error('Verifica tu acceso en SK Admin.');
 byId('operatorName').textContent=active.user.name;
 byId('operatorRole').textContent=roleLabels[active.user.role];
 byId('warehouseStatus').textContent='';
 await window.SKProductionWarehouse.open();
 if(active!==session)return;
 byId('workspace').hidden=byId('productionHeader').hidden=byId('productionSync').hidden=false;
 byId('access').hidden=true;login.reset();
}
login.onsubmit=async event=>{
 event.preventDefault();
 if(byId('enter').disabled)return;
 byId('enter').disabled=true;
 const values=Object.fromEntries(new FormData(login));
 values.document=values.document.trim();
 feedback.textContent='Verificando acceso…';
 try{
  let next;
  try{
   const data=await api(warehouseApp.id+'Login',values);
   next={token:data.token,expiresAt:data.expiresAt,user:data.user};
   sessionPolicy.signedIn(next.token);
   await deviceAccess.remember(values.document,values.password,next);
  }catch(error){
   if(error.centralResponse){
    if(/Web Admin|Solicitud no válida/i.test(error.message))throw new Error('Falta actualizar el servicio central para habilitar '+warehouseApp.name+'.');
    deviceAccess.remove(values.document);throw error;
   }
   if(!error.connectionFailure)throw error;
   next=await deviceAccess.verify(values.document,values.password);
   if(!next)throw new Error(navigator.onLine?error.message:'Verifica tu usuario y contraseña. El primer ingreso requiere internet.');
   if(!sessionPolicy.allows(next.token))throw new Error(sessionPolicy.loginMessage);
  }
  session=next;
  localStorage.setItem(sessionKey,JSON.stringify(session));
  await openWorkspace();
 }catch(error){closeSession(false,error.message)}
 finally{byId('enter').disabled=false}
};
byId('logout').onclick=()=>closeSession(false);
window.SKPrepareUpdate=async()=>{
 const active=session;
 if(!active||!window.SKProductionWarehouse?.prepareUpdate)return false;
 try{return await window.SKProductionWarehouse.prepareUpdate(active)&&active===session}
 catch{return false}
};
byId('updateProduction').onclick=async event=>{
 const button=event.currentTarget;
 if(!navigator.onLine){status('Conéctate a internet para actualizar '+warehouseApp.name+'.');return}
 const active=session,postponed=()=>status('Actualización aplazada. Revisa los movimientos pendientes y termina el formulario abierto.');
 button.disabled=true;button.setAttribute('aria-busy','true');
 try{
  if(!await window.SKPrepareUpdate()||session!==active)return postponed();
  const registration=await navigator.serviceWorker?.getRegistration(location.href);
  const own=registration?.scope===new URL('./',location.href).href?registration:undefined;
  await own?.update();
  if(session!==active||!await window.SKPrepareUpdate()||session!==active)return postponed();
  if(!await window.SKEntry.activateUpdate(own)||session!==active)return postponed();
  location.reload();
 }catch{status('No se pudo actualizar '+warehouseApp.name+'. Inténtalo de nuevo con conexión.')}
 finally{button.disabled=false;button.removeAttribute('aria-busy')}
};
window.addEventListener('DOMContentLoaded',async()=>{
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>status('No se pudo preparar el inicio sin conexión. Vuelve a abrir '+warehouseApp.name+' con internet.'));
 if(!window.SKProductionWarehouse){feedback.textContent='Vuelve a cargar '+warehouseApp.name+' con internet.';return}
 feedback.textContent=sessionPolicy.notice();
 byId('enter').disabled=false;
 try{
  session=JSON.parse(localStorage.getItem(sessionKey)||'null');
  if(session)await openWorkspace();
 }catch(error){closeSession(true,error.message)}
});
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&session&&navigator.onLine&&sessionPolicy.check())window.SKProductionWarehouse.resume();
});
function setupPicker(input,container,open,close){
 input.onfocus=open;
 input.onclick=()=>{if(container.hidden)open()};
 input.onkeydown=event=>{
  if(event.key==='Enter')event.preventDefault();
  if(event.key==='Escape')input.blur();
 };
 input.closest('.productionField').onfocusout=event=>{
  if(!event.relatedTarget&&event.target.closest('a.inventoryReferenceLink'))return;
  if(!event.currentTarget.contains(event.relatedTarget))close();
 };
 container.onpointerdown=event=>{
  if(event.target.closest('button'))event.preventDefault();
 };
}
