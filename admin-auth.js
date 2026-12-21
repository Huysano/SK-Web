// SK: acceso Web Admin por documento v1
// SK: permisos de criterios v1
// Autenticación y permisos de SK Web Admin.
(()=>{
'use strict';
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
        async remember(username, password, session, stillCurrent) {
            const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
            const derived = await hash(password, salt);
            if (!stillCurrent()) return;
            const rows = read();
            rows[id(username)] = { salt, hash: derived, session, confirmedAt: new Date().toISOString() };
            write(rows);
        },
        async verify(username, password) { const row = read()[id(username)]; if (!row || await hash(password, row.salt) !== row.hash)
            return null; return row.session; },
        matches(identity,token) { return !!identity&&read()[id(identity)]?.session?.token===token; },
        byToken(token) { return Object.values(read()).find(row => row.session?.token === token)?.session || null; },
        refresh(token, session) { const rows = read(); for (const row of Object.values(rows))
            if (row.session?.token === token) {
                row.session = session;
                row.confirmedAt = new Date().toISOString();
            } write(rows); },
        revokeToken(token) { const rows = read(); for (const name of Object.keys(rows))
            if (rows[name].session?.token === token)
                delete rows[name]; write(rows); }
    };
}

const deviceAccess=createDeviceAccess('sk-admin');

const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=sessionStorage.getItem('skAdminToken')||'',user=null,validated=false,users=[];
const sessionPolicy=window.SKEntry.sessionPolicy('admin',()=>token,()=>logout());
let backgroundRenewal=null;
function startLoginRenewal(username,password,previousToken){
 const attempt=renewLogin(username,password,previousToken);backgroundRenewal=attempt;
 void attempt.finally(()=>{if(backgroundRenewal===attempt)backgroundRenewal=null});
}
async function waitForLoginRenewal(){
 if(!backgroundRenewal)return;
 let timeout;try{await Promise.race([backgroundRenewal,new Promise(resolve=>{timeout=setTimeout(resolve,18000)})])}finally{clearTimeout(timeout)}
}
try{user=JSON.parse(sessionStorage.getItem('skAdminUser')||'null')}catch(_){sessionStorage.removeItem('skAdminUser')}
function validUser(value){return Boolean(value&&typeof value==='object'&&typeof value.username==='string'&&value.username.trim()&&['owner','admin','assistant'].includes(value.role))}

const normalizeLogin=value=>String(value??'').trim().toLowerCase();
function validEntry(login,account,allowSetup=false){
 if(!validUser(account)||account.enabled===false)return false;
 const entered=normalizeLogin(login);
 if(!entered)return false;
 if(account.role==='owner'){
  if(account.principal===true)return entered==='admin'&&account.username==='admin';
  // La configuración inicial puede usar la cuenta anterior antes de activar admin.
  return allowSetup&&entered===normalizeLogin(account.username);
 }
 return entered!=='admin'&&account.principal!==true&&entered===normalizeLogin(account.document);
}
function requireEntry(login,account,allowSetup=false){
 if(!validEntry(login,account,allowSetup))
  throw new Error('Ingresa con tu documento de Personal. El acceso admin está reservado al titular.');
}
function checkSession(result,sessionToken){if(typeof sessionToken!=='string'||!sessionToken.trim()||!validUser(result?.user))throw new Error('El servidor no devolvió una sesión completa. Reintenta la comprobación de acceso.');return {...result.user,name:result.user.name||result.user.username}}
const assistantViews=new Set(['home','queries','inventoryStockQuery','assetQuery','assetOverview','assetNoveltyQuery','documentQuery','personQuery','plazaMovements','productionMovements','personal','assets','novelties','actas','optionCatalog']);
const api=()=>window.SK_SYNC_CONFIG?.apiUrl||'';
class AccessConnectionError extends Error{}
function rejectedCredentials(error){
 return error.centralResponse&&/contraseña|credenciales|desactiv|no (?:está habilitad|tiene acceso)|no autorizado|usuario.*incorrect/i.test(error.message);
}
const reconnectMessage='Acceso local activo. Para usar la base central, cierra sesión y vuelve a ingresar con internet. Tus pendientes siguen guardados.';
function requireOnlineSession(){
 if(token&&!sessionPolicy.onlineSessionValid(token))throw new Error(reconnectMessage);
}
async function request(action,body={},withKey=false){
 if(!api())throw new Error('El servicio central no está configurado');
 const payload={action,...body};
 checkInventoryRequest(payload);
 if(token&&!['adminLogin','adminBootstrap','adminStatus'].includes(action)){requireOnlineSession();payload.token=token}
 if(withKey)payload.key=window.SK_SYNC_CONFIG?.apiKey||'';
 const controller=new AbortController();let timer;
 const expired=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(new AccessConnectionError('El servicio no respondió en 30 segundos. Reintenta la conexión; los registros locales se conservan.'));controller.abort()},30000)});
 try{
  const exchange=(async()=>{
   let response,text;
   try{
    response=await fetch(api(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload),signal:controller.signal,redirect:'follow',cache:'no-store',credentials:'omit'});
    if(response.ok)text=await response.text();
   }catch{throw new AccessConnectionError('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.');}
   if(!response.ok){
    const message='El servicio respondió '+response.status+'. Reintenta la conexión.';
    if([502,503,504].includes(response.status))throw new AccessConnectionError(message);
    throw new Error(message);
   }
   let result;try{result=JSON.parse(text)}catch(_){throw new Error('El servidor no devolvió una respuesta válida. Reintenta la conexión.');}
   if(!result?.ok){if(action!=='adminLogin'&&window.SKEntry.rejected(result?.error))sessionPolicy.reject(payload.token);throw Object.assign(new Error(result?.error||'Solicitud rechazada'),{centralResponse:true});}return result;
  })();
  return await Promise.race([exchange,expired]);
 }finally{clearTimeout(timer)}
}
function ready(){return Boolean(validated&&token&&validUser(user)&&sessionPolicy.check())}
function isOwner(){return ready()&&user.role==='owner'}
function isAdmin(){return ready()&&['owner','admin'].includes(user.role)}
function retiredReadOnly(asset){return !!window.SKAssetHistory?.isRetired?.(asset)&&!isOwner()}
function requireAssetOperation(asset){
 if(retiredReadOnly(asset))throw new Error('Activo dado de baja. Solo el administrador maestro puede realizar operaciones con esta ficha.');
}
function canManageAssets(){return ready()}
// La cuenta de configuración inicial no habilita la gestión de criterios.
function canManageCriteria(){return isOwner()&&user.principal===true&&user.username==='admin'}
function canWriteInventory(store,row){
 if(row?.permanentSpareDeleted||store==='inventoryStock'||store==='inventoryQuantityAdjustments')return canManageCriteria();
 if(store!=='inventoryCriteria')return true;
 // Los otros catálogos del administrador comparten esta tabla.
 return canManageCriteria()||Boolean(isAdmin()&&row?.id==='SYSTEM-FORM-OPTIONS-V1'&&row.recordType==='formOptions'&&!row._skPendingUnits);
}
function checkInventoryRequest(payload){
 if(canManageCriteria())return;
 const blocked=payload.action==='adminSetInventoryQuantity'||
  (payload.action==='adminWarehouseQuantityV1'&&payload.mode!=='list')||
  (/^sync/.test(payload.action)&&Object.entries(payload.data||{}).some(([store,rows])=>
    Array.isArray(rows)&&rows.some(row=>!canWriteInventory(store,row))));
 if(blocked)throw new Error('Solo el administrador maestro puede modificar los criterios de inventario.');
}
function canView(view){if(view==='inventoryItems'||view==='inventoryQuantities')return canManageCriteria();return view!=='consumption'&&view!=='inventoryStockAdmin'&&ready()&&(isAdmin()||assistantViews.has(view))}
function openSession(result,identity){
 const nextUser=checkSession(result,result.token);
 if(!sessionPolicy.allows(result.token))throw new Error(sessionPolicy.loginMessage);
 sessionStorage.setItem('skAdminIdentity',normalizeLogin(identity));
 sessionStorage.setItem('skAdminToken',result.token);sessionStorage.setItem('skAdminUser',JSON.stringify(nextUser));
 token=result.token;user=nextUser;validated=true;
 applyPermissions();hideGate();
 window.dispatchEvent(new CustomEvent('skadmin-authenticated',{detail:{user}}));
 window.skSyncApi?.sync?.({silent:true});
}
async function confirmOnlineLogin(username,password,result,previousToken=token){
 requireEntry(username,result.user,true);
 checkSession(result,result.token);
 try{sessionPolicy.signedIn(result.token)}catch(error){
  if(error.message===sessionPolicy.loginMessage)throw error;
  throw new Error('El dispositivo no pudo guardar la sesión. Revisa el espacio disponible y vuelve a ingresar.');
 }
 const stillCurrent=()=>token===previousToken;
 let stored=true;
 try{await deviceAccess.remember(username,password,result,stillCurrent)}catch{stored=false}
 if(!stillCurrent())return;
 openSession(result,username);
 let warning=$('#adminOfflineLoginWarning');
 if(stored){warning?.remove();return;}
 if(!warning){
  warning=document.createElement('p');warning.id='adminOfflineLoginWarning';warning.setAttribute('role','status');
  $('#adminHomeUser')?.after(warning);
 }
 warning.textContent='Ingresaste con conexión. El dispositivo no pudo guardar tu acceso sin internet. Revisa el espacio disponible y vuelve a ingresar con conexión.';
}
function revokeSavedLogin(rejectedToken){
 try{deviceAccess.revokeToken(rejectedToken)}finally{sessionPolicy.reject(rejectedToken,true)}
}
async function renewLogin(username,password,previousToken){
 try{
  const result=await request('adminLogin',{username,password});
  if(token===previousToken)await confirmOnlineLogin(username,password,result,previousToken);
 }catch(error){
  if(rejectedCredentials(error))revokeSavedLogin(previousToken);
 }
}
function logout(){sessionStorage.removeItem('skAdminIdentity');sessionStorage.removeItem('skAdminToken');sessionStorage.removeItem('skAdminUser');token='';user=null;validated=false;location.reload()}
document.addEventListener('click',event=>{
 if(event.target.closest('#adminHomeLogout')){sessionPolicy.signedOut?.();logout()}
});
function styles(){if($('#adminAuthStyles'))return;const style=document.createElement('style');style.id='adminAuthStyles';style.textContent=`.adminAuthGate{position:fixed;inset:0;z-index:50000;display:grid;place-items:center;padding:18px;background:#eef3f7}.adminAuthGate[hidden]{display:none}.adminAuthGate{overflow-y:auto}.adminAuthCard{width:min(450px,100%);background:#fff;border:1px solid #647586;border-radius:17px;padding:28px;box-shadow:0 2px 5px rgba(16,47,69,.12)}.adminAuthMark{width:64px;height:64px;margin:0 auto 16px;display:grid;place-items:center;border-radius:15px;overflow:hidden}.adminAuthMark img{display:block;width:100%;height:100%;object-fit:contain}.adminAuthCard h1{text-align:center;margin:0;color:#102f45;font-size:1.5rem;line-height:1.25}.adminAuthCard>p{text-align:center;color:#647586;margin:8px 0 26px}.adminAuthCard form{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;padding:0;border:0;border-radius:0}.adminAuthCard form label{font-size:.875rem;font-weight:500;letter-spacing:normal;gap:7px}.adminAuthCard form input{background:#fff;min-height:42px}.adminAuthCard form button{grid-column:1}.adminAuthCard button{background:#102f45;color:#fff;min-height:48px}.adminAuthRecovery{display:flex;flex-wrap:wrap;gap:10px}.adminAuthRecovery button{flex:1 1 170px}.adminInitialSetup{display:block;margin-top:14px;text-align:center;font-size:.8rem;color:#647586}.adminAuthStatus{min-height:22px;color:#b42318;font-weight:700}.adminAuthCard>.adminAuthStatus{margin:14px 0 0;color:#b42318}.adminAuthCard>.adminAuthStatus:empty{display:none}.adminSession{display:flex;align-items:center;gap:10px;color:#fff}.adminSession span{display:grid;text-align:right;font-size:.82rem}.adminSession small{opacity:.82}.adminSession button{display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;min-width:38px;padding:5px!important;background:#fff;color:#102f45}.adminSession button svg{width:23px;height:23px}.adminUsersOverlay{position:fixed;inset:0;z-index:40000;display:grid;place-items:center;padding:18px;background:rgba(7,25,38,.62)}.adminUsersOverlay[hidden]{display:none}.adminUsersPanel{width:min(820px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:17px;padding:22px;box-shadow:0 22px 65px #0005}.adminUsersHead{display:flex;align-items:center;justify-content:space-between;gap:12px}.adminUsersHead h2{margin:0}.adminUsersHead button{background:#102f45;color:#fff}.adminUsersLayout{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:16px}.adminUserList{display:grid;gap:9px;align-content:start}.adminUserList button{display:grid;text-align:left;background:#f1f4f6;color:#102f45;border:1px solid #d5dee4}.adminUserList small{color:#637786}.adminUserForm{display:grid;gap:12px}.adminUserForm .adminUserActions{display:flex;gap:10px}.adminUserForm .adminUserActions button{flex:1}.adminUserDisable{background:#a62929!important}.adminUserHint{padding:11px;border-radius:9px;background:#eef4f7;color:#405a6d}.adminUsersBtn{grid-column:1/-1;background:linear-gradient(145deg,#e8eef3,#ccdbe5)!important;color:#173d59!important;border:1px solid #b8cad6!important}body:not([data-admin-role="owner"]):not([data-admin-role="admin"]) .homeAccess .adminAccessRow,body:not([data-admin-role="owner"]):not([data-admin-role="admin"]) .homeAccess .plazaAccessBtn,body:not([data-admin-role="owner"]):not([data-admin-role="admin"]) #adminUsersBtn{display:none!important}.assistantHidden{display:none!important}@media(max-width:680px){.adminUsersLayout{grid-template-columns:1fr}.adminSession span{display:none}.adminAuthCard,.adminUsersPanel{padding:19px}}#adminUsersOverlay{padding:clamp(8px,2vw,24px);overflow:hidden}
#adminUsersOverlay .adminUsersPanel{box-sizing:border-box;width:min(960px,100%);max-width:100%;min-width:0;max-height:calc(100dvh - 32px);overflow-y:auto;overflow-x:hidden;padding:22px}
#adminUsersOverlay .adminUsersHead{gap:12px;align-items:center}
#adminUsersOverlay .adminUsersHead h2{min-width:0;font-size:1.3rem;overflow-wrap:anywhere}
#adminUsersOverlay .adminUsersHead button{flex:0 0 42px;width:42px;height:42px;padding:0}
#adminUsersOverlay .adminUsersLayout{grid-template-columns:minmax(220px,.8fr) minmax(0,1.2fr);align-items:start;gap:20px}
#adminUsersOverlay .adminUsersLayout>*{min-width:0}
#adminUsersOverlay #adminUserForm{grid-template-columns:minmax(0,1fr);width:100%;min-width:0;margin:0;padding:18px;gap:14px}
#adminUsersOverlay #adminUserForm>*{min-width:0;grid-column:1/-1}
#adminUsersOverlay h3{font-size:1rem;margin:0 0 10px}
#adminUsersOverlay input{box-sizing:border-box;min-width:0;max-width:100%;font-size:1rem}
#adminUsersOverlay label{font-size:.85rem}
#adminUsersOverlay label small{font-size:.78rem;font-weight:400;text-transform:none;letter-spacing:normal;color:#647586}
#adminUsersOverlay .adminIdentityFields{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
#adminUsersOverlay .adminIdentityFields label{min-width:0}
#adminUsersOverlay .adminEnabled{display:flex;flex-direction:row;align-items:center;gap:10px}
#adminUsersOverlay .adminEnabled input{width:20px;height:20px;min-height:20px;flex:0 0 20px;margin:0;padding:0}
#adminUsersOverlay .adminUserActions{display:flex;flex-wrap:wrap;gap:10px}
#adminUsersOverlay .adminUserActions button{flex:1 1 145px;min-width:0;min-height:46px;white-space:normal}
#adminUsersOverlay .adminUserList,#adminUsersOverlay .adminPeopleList{display:grid;gap:8px;max-height:330px;overflow:auto;min-width:0}
#adminUsersOverlay .adminPeopleList{max-height:190px}
#adminUsersOverlay .adminPeopleList[hidden],#adminUsersOverlay button[hidden]{display:none!important}
#adminUsersOverlay .adminUserList button,#adminUsersOverlay .adminPeopleList button{display:grid;gap:4px;width:100%;min-width:0;text-align:left;background:#f1f4f6;color:#102f45;border:1px solid #d5dee4;overflow-wrap:anywhere}
#adminUsersOverlay .adminPeopleList button:focus,#adminUsersOverlay .adminPeopleList button:hover{background:#e0eef7}
#adminUsersOverlay .adminUserList small,#adminUsersOverlay .adminPeopleList small{font-weight:400;color:#52697a}
#adminUsersOverlay .adminUserTop{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
#adminUsersOverlay .adminUserTop b{min-width:0;overflow-wrap:anywhere}
#adminUsersOverlay .adminUserState{display:inline-flex;align-items:center;gap:7px;flex:0 0 auto;padding:5px 9px;border-radius:999px;font-size:.72rem;font-weight:800;letter-spacing:.02em}
#adminUsersOverlay .adminUserState::before{content:'';width:9px;height:9px;border-radius:50%;background:currentColor}
#adminUsersOverlay .adminUserState.active{color:#126638;background:#ddf6e6}
#adminUsersOverlay .adminUserState.active::before{box-shadow:0 0 0 3px #28ad5d33,0 0 8px 2px #28ad5d77}
#adminUsersOverlay .adminUserState.inactive{color:#687783;background:#e5e9ec}
#adminUsersOverlay .adminUserList button:disabled{opacity:1}
#adminUsersOverlay .adminAuthStatus{margin:0;font-size:.9rem;overflow-wrap:anywhere}
@media(max-width:700px){#adminUsersOverlay .adminUsersPanel{padding:14px;max-height:calc(100dvh - 16px)}#adminUsersOverlay .adminUsersLayout{grid-template-columns:minmax(0,1fr)}#adminUsersOverlay .adminUsersExisting{order:2}#adminUsersOverlay .adminIdentityFields{grid-template-columns:minmax(0,1fr)}#adminUsersOverlay #adminUserForm{padding:12px}}
`;document.head.append(style)}
function gate(){
  styles();
  let box=$('#adminAuthGate');
  if(box)return box;
  box=document.createElement('section');
  box.id='adminAuthGate';
  box.className='adminAuthGate';
  box.innerHTML=`<div class="adminAuthCard"><div class="skLoginHero">
    <h1>SK WEB ADMIN</h1>
    <div class="adminAuthMark"><img src="icons/sk-admin-dark-512.png" alt="Logo SK Admin" width="64" height="64"></div>
    <img class="adminVetaArt" src="branding/sk-admin/veta-segovia.webp" alt="" width="662" height="360">
    </div><p id="adminAuthIntro">Verificando acceso…</p><div id="adminAuthBody"></div><p id="adminAuthStatus" class="adminAuthStatus"></p></div>
    <img class="adminBrandSK" src="branding/logo-sk.webp" width="1180" height="307" alt="Asociación Minera SK 3.7">
    <img class="adminBrandDesmin" src="desmin/logo-desmin.webp?v=20261212-114858" width="1376" height="768" alt="DESMIN">`;
  document.body.append(box);
  if(new URLSearchParams(location.search).has('appUpdate'))$('#adminAuthIntro').textContent='Actualizando…';
  return box
}
function accessErrorMessage(error){const message=String(error?.message||error||'');return /load failed|failed to fetch|networkerror|network request failed|fetch failed/i.test(message)?'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.':message||'No se pudo completar la solicitud. Inténtalo de nuevo.'}
function showAccessRetry(error){$('#adminAuthIntro').textContent='No fue posible comprobar el acceso.';$('#adminAuthStatus').textContent=accessErrorMessage(error);$('#adminAuthBody').innerHTML='<div class="adminAuthRecovery"><button type="button" id="adminAuthRetry">REINTENTAR</button><button type="button" id="adminAuthOtherUser">INGRESAR DE NUEVO</button></div>';$('#adminAuthRetry').addEventListener('click',()=>{$('#adminAuthIntro').textContent='Comprobando acceso…';$('#adminAuthStatus').textContent='';$('#adminAuthRetry').disabled=true;init()});$('#adminAuthOtherUser').addEventListener('click',()=>{sessionStorage.removeItem('skAdminToken');sessionStorage.removeItem('skAdminUser');token='';user=null;validated=false;init()})}
async function login(username,password){
 username=username.trim();
 if(!username||!password)throw new Error('Ingresa tu documento o admin y tu contraseña.');
 const saved=await deviceAccess.verify(username,password);
 const cached=saved&&validEntry(username,saved.user)?saved:null;
 const available=cached&&sessionPolicy.allows(cached.token);
 if(!navigator.onLine){
  if(available)return openSession(cached,username);
  throw new Error(cached?sessionPolicy.loginMessage:'Acceso local no disponible. Verifica el documento o admin y la contraseña o ingresa primero con conexión en este dispositivo.');
 }
 if(available&&sessionPolicy.onlineSessionValid(cached.token)&&username.trim().toLowerCase()!=='admin'){
  openSession(cached,username);
  startLoginRenewal(username,password,cached.token);
  return;
 }
 let result;
 try{
  result=await request('adminLogin',{username,password});
 }catch(error){
  if(error instanceof AccessConnectionError&&cached){
   if(sessionPolicy.allows(cached.token))return openSession(cached,username);
   throw new Error(sessionPolicy.loginMessage);
  }
  if(cached&&rejectedCredentials(error))revokeSavedLogin(cached.token);
  throw error;
 }
 await confirmOnlineLogin(username,password,result);
}
function loginForm(){
 gate();
 $('#adminAuthIntro').textContent='INICIAR SESIÓN';
 $('#adminAuthBody').innerHTML='<form id="adminLoginForm"><label>Documento de Personal o admin<input name="username" autocomplete="username" autocapitalize="none" required></label><label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label><button>Ingresar</button></form>';
 $('#adminLoginForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.currentTarget.querySelector('button'),fields=new FormData(event.currentTarget);
  if(button.disabled)return;
  button.disabled=true;$('#adminAuthStatus').textContent='Verificando…';
  try{await login(String(fields.get('username')),String(fields.get('password')||''))}
  catch(error){$('#adminAuthStatus').textContent=accessErrorMessage(error)}
  finally{button.disabled=false}
 });
}
function bootstrapForm(){const box=gate();$('#adminAuthIntro').textContent='Crea tu cuenta de Administrador principal. Este paso se realiza una sola vez.';$('#adminAuthBody').innerHTML='<form id="adminBootstrapForm"><label>NOMBRE<input name="name" autocomplete="name" required></label><label>USUARIO<input name="username" minlength="4" autocomplete="username" autocapitalize="none" required></label><label>CONTRASEÑA<input name="password" type="password" minlength="8" autocomplete="new-password" required></label><label>CONFIRMAR CONTRASEÑA<input name="confirmPassword" type="password" minlength="8" autocomplete="new-password" required></label><button>CREAR ADMINISTRADOR PRINCIPAL</button></form>';$('#adminBootstrapForm').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button'),fields=new FormData(event.currentTarget),password=String(fields.get('password'));if(password!==String(fields.get('confirmPassword')))return $('#adminAuthStatus').textContent='Las contraseñas no coinciden.';button.disabled=true;$('#adminAuthStatus').textContent='Creando acceso seguro…';try{const result=await request('adminBootstrap',{name:fields.get('name'),username:fields.get('username'),password},true);try{await confirmOnlineLogin(String(fields.get('username')),password,result)}catch(error){loginForm();throw error}}catch(error){$('#adminAuthStatus').textContent=error.message}finally{button.disabled=false}})}
function hideGate(){$('#adminAuthGate')?.setAttribute('hidden','')}
function applyPermissions(){document.body.dataset.adminRole=ready()?user.role:'';const home=$('#home .homeAccess');if(home&&isAdmin()&&!$('#adminUsersBtn')){const button=document.createElement('button');button.id='adminUsersBtn';button.type='button';button.className='homeAccessBtn adminUsersBtn';button.innerHTML='<span class="adminAccessLock" aria-hidden="true">🔐</span><span>USUARIOS WEB ADMIN</span><img class="adminAccessLogo" src="icons/sk-admin-win-256.png" width="34" height="34" alt="">';button.addEventListener('click',openUsers);
 const row=home.querySelector('.adminAccessRow')||home;
 row.insertBefore(button,row.querySelector('.plazaAccessBtn'));
}document.querySelector('.adminAccessRow')?.classList.toggle('assistantHidden',!isAdmin());document.querySelector('.plazaAccessBtn')?.classList.toggle('assistantHidden',!isAdmin());$('#adminUsersBtn')?.classList.toggle('assistantHidden',!isAdmin());const homeUser=$('#adminHomeUser');if(homeUser){$('#adminHomeUserName').textContent=user?.name||user?.username||'';$('#adminHomeUserRole').textContent=isOwner()?'Desarrollador-administrador':isAdmin()?'Administrador':ready()?'Auxiliar administrativo':'';homeUser.hidden=!ready()}window.dispatchEvent(new CustomEvent('skadmin-permissions',{detail:{user}}))}
let adminPeople=[],adminInvitationUrl='';
const securityArea=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ')==='seguridad fisica';
const eligiblePerson=person=>person&&!person.deleted&&String(person.documento||'').trim()&&securityArea(person.area);
async function loadUsers(){const result=await request('adminUsersList');users=result.users||[];renderUsers()}
function renderUsers(){const list=$('#adminUserList');if(!list)return;list.innerHTML=users.map(row=>`<button type="button" data-admin-user="${esc(row.id)}" ${row.role==='owner'?'disabled':''}><span class="adminUserTop"><b>${esc(row.name)}</b><span class="adminUserState ${row.enabled?'active':'inactive'}">${row.enabled?'ACTIVO':'INACTIVO'}</span></span><span>${esc(row.username)}</span><small>${row.role==='owner'?'Desarrollador-administrador':row.role==='admin'?'Administrador':'Auxiliar administrativo'}</small></button>`).join('')||'<p>No hay usuarios.</p>'}
function renderAdminPeople(){const list=$('#adminPeopleList');if(!list)return;const query=String($('#adminPersonSearch').value||'').trim().toLocaleLowerCase('es');const rows=adminPeople.filter(eligiblePerson).filter(person=>[person.nombre,person.documento,person.cargo].join(' ').toLocaleLowerCase('es').includes(query));list.innerHTML=rows.map(person=>`<button type="button" data-admin-person="${esc(person.id)}"><b>${esc(person.nombre)}</b><small>${esc(person.documento)} · ${esc(person.cargo||'Seguridad física')}</small></button>`).join('')||'<p>No hay colaboradores de Seguridad física que coincidan.</p>'}
function selectAdminPerson(person){if(!eligiblePerson(person))return;const form=$('#adminUserForm');form.elements.personId.value=person.id;form.elements.name.value=person.nombre||'';form.elements.document.value=person.documento||'';form.elements.area.value=person.area||'';$('#adminPersonSearch').value=person.nombre||person.documento;$('#adminPeopleList').hidden=true;$('#adminUsersStatus').textContent='';}
function resetUserForm(){adminInvitationUrl='';const form=$('#adminUserForm');form.reset();form.elements.id.value='';form.elements.personId.value='';form.elements.enabled.checked=true;$('#adminCopyInvite').hidden=true;$('#adminUserDisable').hidden=true;$('#adminUserFormTitle').textContent='CONCEDER ACCESO';$('#adminPeopleList').hidden=false;$('#adminUsersStatus').textContent='';renderAdminPeople()}
function editAdminUser(row){if(!row||row.role==='owner')return;resetUserForm();const form=$('#adminUserForm');form.elements.id.value=row.id;$('#adminCopyInvite').hidden=true;form.elements.enabled.checked=row.enabled;form.elements.adminRole.value=row.role;const person=adminPeople.find(p=>p.id===row.personId||(row.document&&String(p.documento).trim()===String(row.document).trim()));if(eligiblePerson(person))selectAdminPerson(person);else{form.elements.name.value=row.name||'';$('#adminUsersStatus').textContent='Selecciona el colaborador de Personal para vincular esta cuenta. También puedes desactivarla.'}$('#adminUserDisable').hidden=false;$('#adminUserFormTitle').textContent='EDITAR ACCESO';form.scrollIntoView({block:'nearest',behavior:'smooth'})}
async function openUsers(){
 if(!isAdmin())return;styles();let overlay=$('#adminUsersOverlay');
 if(!overlay){
  overlay=document.createElement('section');overlay.id='adminUsersOverlay';overlay.className='adminUsersOverlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','adminUsersTitle');
  overlay.innerHTML=`<div class="adminUsersPanel"><div class="adminUsersHead"><h2 id="adminUsersTitle">USUARIOS WEB ADMIN</h2><button type="button" data-close-users aria-label="Cerrar">×</button></div><p class="adminUserHint">Selecciona un colaborador de Personal del área Seguridad física. Selecciona el rol del acceso.</p><div class="adminUsersLayout"><aside class="adminUsersExisting"><h3>ACCESOS REGISTRADOS</h3><small>Estado del acceso, no conexión en tiempo real.</small><div id="adminUserList" class="adminUserList"></div></aside><form id="adminUserForm" class="adminUserForm"><h3 id="adminUserFormTitle">CONCEDER ACCESO</h3><input type="hidden" name="id"><input type="hidden" name="personId"><label>ROL<select name="adminRole"><option value="assistant">Auxiliar administrativo</option><option value="admin">Administrador</option></select></label><label>BUSCAR COLABORADOR<input id="adminPersonSearch" type="search" placeholder="Nombre o documento" autocomplete="off"></label><div id="adminPeopleList" class="adminPeopleList" aria-label="Colaboradores de Seguridad física"></div><label>COLABORADOR<input name="name" readonly class="derived" placeholder="Selecciona de la lista"></label><div class="adminIdentityFields"><label>DOCUMENTO<input name="document" readonly class="derived"></label><label>ÁREA<input name="area" readonly class="derived"></label></div><p class="adminUserHint">El documento será el usuario. El colaborador creará su contraseña desde un enlace privado válido por 24 horas.</p><button type="button" id="adminCopyInvite" hidden>COPIAR ENLACE</button><label class="adminEnabled"><input name="enabled" type="checkbox" checked><span>ACCESO ACTIVO</span></label><div class="adminUserActions"><button type="submit">GENERAR ENLACE DE ACCESO</button><button id="adminUserDisable" class="adminUserDisable" type="button" hidden>DESACTIVAR</button></div><button type="button" data-new-user>NUEVO ACCESO</button><p id="adminUsersStatus" class="adminAuthStatus" role="status"></p></form></div></div>`;
  document.body.append(overlay);
  overlay.querySelector('[data-close-users]').addEventListener('click',()=>{overlay.hidden=true;$('#adminUsersBtn')?.focus()});
  overlay.querySelector('[data-new-user]').addEventListener('click',resetUserForm);
  $('#adminPersonSearch').addEventListener('input',()=>{const form=$('#adminUserForm');form.elements.personId.value='';form.elements.name.value='';form.elements.document.value='';form.elements.area.value='';$('#adminPeopleList').hidden=false;renderAdminPeople()});
  $('#adminPersonSearch').addEventListener('focus',()=>{$('#adminPeopleList').hidden=false;renderAdminPeople()});
  $('#adminPeopleList').addEventListener('click',event=>{const button=event.target.closest('[data-admin-person]');if(button)selectAdminPerson(adminPeople.find(p=>p.id===button.dataset.adminPerson))});
  $('#adminUserList').addEventListener('click',event=>{const button=event.target.closest('[data-admin-user]');if(button)editAdminUser(users.find(row=>row.id===button.dataset.adminUser))});
  $('#adminUserForm').addEventListener('submit',async event=>{
   event.preventDefault();if(!isAdmin())return;const form=event.currentTarget;if(form.dataset.saving==='1')return;
   const fields=Object.fromEntries(new FormData(form)),person=adminPeople.find(p=>p.id===fields.personId);
   if(!eligiblePerson(person)){$('#adminUsersStatus').textContent='Selecciona un colaborador de Personal del área Seguridad física.';return}
   const existing=users.find(row=>row.id===fields.id);if(existing?.personId&&existing.personId!==person.id){$('#adminUsersStatus').textContent='No se puede transferir una cuenta a otro colaborador.';return}
   const duplicate=users.find(row=>row.id!==fields.id&&(row.personId===person.id||(row.document&&String(row.document).trim()===String(person.documento).trim())));
   if(duplicate){$('#adminUsersStatus').textContent='Este colaborador ya tiene una cuenta. Selecciónala en Accesos registrados.';return}
   form.dataset.saving='1';const button=form.querySelector('[type="submit"]');button.disabled=true;$('#adminUsersStatus').textContent='Generando invitación…';
   try{const result=await request('accessInvitationCreate',{scope:'admin',personId:person.id,adminRole:fields.adminRole});if(fields.adminRole==='admin'&&result.adminRole!=='admin')throw new Error('Actualiza Code.gs y su implementación para asignar el rol Administrador.');resetUserForm();adminInvitationUrl=new URL('crear-acceso.html?invite='+encodeURIComponent(result.token),location.href).href;$('#adminCopyInvite').hidden=false;$('#adminUsersStatus').textContent='Enlace válido por 24 horas. Copia el enlace y envíalo al colaborador.'}catch(error){$('#adminUsersStatus').textContent=error.message}finally{delete form.dataset.saving;button.disabled=false}
  });
  $('#adminCopyInvite').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(adminInvitationUrl);$('#adminUsersStatus').textContent='Enlace copiado. Envíalo al colaborador.'}catch(_){prompt('Copia el enlace:',adminInvitationUrl)}});
  $('#adminUserDisable').addEventListener('click',async()=>{if(!isAdmin())return;const id=$('#adminUserForm').elements.id.value;if(!id||!confirm('¿Desactivar este acceso a Web Admin?'))return;const button=$('#adminUserDisable');button.disabled=true;try{await request('adminUserDisable',{id});await loadUsers();resetUserForm();$('#adminUsersStatus').textContent='Acceso desactivado.'}catch(error){$('#adminUsersStatus').textContent=error.message}finally{button.disabled=false}});
 }
 overlay.hidden=false;resetUserForm();$('#adminUsersStatus').textContent='Cargando personal y accesos…';
 try{const results=await Promise.all([loadUsers(),all('personal')]);adminPeople=results[1]||[];renderAdminPeople();$('#adminUsersStatus').textContent=''}catch(error){$('#adminUsersStatus').textContent=error.message}
}
async function refreshAccess(){if(!token||!sessionPolicy.check()||!navigator.onLine)return;
 if(!sessionPolicy.onlineSessionValid(token)){
  const status=$('#syncStatus');if(status)status.textContent=reconnectMessage;
  return;
 }
 const previousToken=token;try{const result=await request('adminWhoAmI');if(token!==previousToken)return;const current=checkSession(result,token);
 const identity=sessionStorage.getItem('skAdminIdentity')||(user?.role==='owner'?'admin':user?.document);
 if(current.username!==user.username||current.role!==user.role||!validEntry(identity,current,true)||
    (user.principal===true&&current.principal!==true)){
  deviceAccess.revokeToken(token);logout();return;
 }
 user=current;validated=true;sessionStorage.setItem('skAdminUser',JSON.stringify(user));deviceAccess.refresh(token,{token,user});applyPermissions();}catch(error){if(token!==previousToken)return;if(/cuenta.*no tiene acceso|acceso no autorizado|desactiv/i.test(error.message)){deviceAccess.revokeToken(token);logout();}else if(/sesión.*venció|inicia sesión/i.test(error.message)){const status=$('#syncStatus');if(status)status.textContent='Acceso local · vuelve a ingresar para renovar la sincronización';}}}

function restoreEntry(){
 if(!token)return;
 const identity=sessionStorage.getItem('skAdminIdentity');
 const saved=deviceAccess.byToken(token);
 const known=saved&&saved.user?.role==='owner'?'admin':saved?.user?.document;
 const matching=identity||deviceAccess.matches(known,token)&&known;
 if(validEntry(matching,user,!!identity))return;
 sessionStorage.removeItem('skAdminToken');sessionStorage.removeItem('skAdminUser');sessionStorage.removeItem('skAdminIdentity');
 token='';user=null;
}
async function init(){restoreEntry();gate().hidden=false;validated=false;applyPermissions();if(token&&!sessionPolicy.check())return;if(token&&validUser(user)){validated=true;applyPermissions();hideGate();window.dispatchEvent(new CustomEvent('skadmin-authenticated',{detail:{user}}));if(navigator.onLine)void refreshAccess();return;}if(token){try{const current=await request('adminWhoAmI');user=checkSession(current,token);validated=true;sessionStorage.setItem('skAdminUser',JSON.stringify(user));applyPermissions();hideGate();return;}catch{token='';user=null;sessionStorage.removeItem('skAdminToken');sessionStorage.removeItem('skAdminUser');}}
loginForm();$('#adminAuthStatus').textContent=sessionPolicy.notice();if(new URLSearchParams(location.search).get('setupAdmin')==='1'){try{const status=await request('adminStatus');if(status.configured===false&&!ready())bootstrapForm()}catch(error){if(!ready())$('#adminAuthStatus').textContent=accessErrorMessage(error)}}}
window.addEventListener('online',()=>void refreshAccess());window.addEventListener('skweb-synced',()=>void refreshAccess());

function polishAdminUsersButton(){const button=$('#adminUsersBtn');if(!button)return;if(!isAdmin()){button.style.setProperty('display','none','important');return;}button.style.setProperty('display','flex','important');button.style.setProperty('align-items','center','important');button.style.setProperty('justify-content','center','important');button.style.setProperty('gap','13px','important');button.style.setProperty('text-align','center','important');button.style.setProperty('background','linear-gradient(145deg,#173d59,#0d2a3e)','important');button.style.setProperty('color','#fff','important');button.style.setProperty('border','2px solid #f7b51b','important');button.style.setProperty('box-shadow','0 7px 17px rgba(13,42,62,.25)','important');}
window.addEventListener('skadmin-permissions',polishAdminUsersButton);
document.addEventListener('click',event=>{const button=event.target.closest?.('[data-view],[data-home-view],[data-open]');if(!button)return;const view=button.dataset.view||button.dataset.homeView||button.dataset.open;if(button.classList.contains('homeAccessRegister'))return;if(view&&!canView(view)){event.preventDefault();event.stopImmediatePropagation()}},true);
document.addEventListener('submit',event=>{const view=event.target.closest?.('main .view');if(view&&!canView(view.id)){event.preventDefault();event.stopImmediatePropagation()}},true);

window.SKAdminAuth={requireOnlineSession,waitForLoginRenewal,requireActive:()=>sessionPolicy.requireActive(token),sessionRejected:sessionPolicy.reject,synced:sessionPolicy.synced,token:()=>token,user:()=>user,ready,isOwner,isAdmin,retiredReadOnly,requireAssetOperation,canManageAssets,canManageCriteria,canWriteInventory,canView,request,logout,openUsers};
 function mountSettings(){
  const auth=window.SKAdminAuth,host=document.querySelector('#adminUserManagement .adminAccessRow');
  if(!host||!auth)return;
  let button=document.getElementById('entryPrincipalSettings');
  if(!auth.isOwner()){if(button)button.remove();document.querySelector('#entryPrincipalDialog[open]')?.close();return;}
  if(button)return;
  button=document.createElement('button');button.id='entryPrincipalSettings';button.type='button';button.className='homeAccessBtn';
  button.innerHTML='<span class="principalShield" aria-hidden="true"><span class="principalShieldFace"></span></span><span>CONFIGURAR USUARIO ADMIN</span>';
  host.prepend(button);
  button.onclick=()=>{
   const dialog=document.createElement('dialog');dialog.id='entryPrincipalDialog';dialog.className='entryDialog';
   dialog.setAttribute('aria-labelledby','entryPrincipalTitle');
   dialog.innerHTML=`
    <div class="entryDialogHeading">
     <h2 id="entryPrincipalTitle">Configurar usuario admin</h2>
     <button type="button" class="entryDialogInfo" aria-label="Información sobre el usuario admin" aria-controls="entryPrincipalHelp" aria-expanded="false"><span aria-hidden="true">i</span></button>
    </div>
    <p id="entryPrincipalHelp" hidden>Esta contraseña da acceso de administrador a las cuatro aplicaciones. Los registros quedan a nombre del colaborador identificado por el documento que ingreses.</p>
    <form>
     <div class="entryDialogFields">
      <label>Tu documento en Personal<input name="document" inputmode="numeric" required></label>
      <label>Contraseña actual<input name="currentPassword" type="password" autocomplete="current-password" required></label>
      <label>Nueva contraseña<input name="newPassword" type="password" minlength="8" autocomplete="new-password" required></label>
      <label>Confirmar nueva contraseña<input name="confirm" type="password" minlength="8" autocomplete="new-password" required></label>
     </div>
     <p role="status" aria-live="polite"></p>
     <div class="entryDialogActions"><button type="button" data-close>Cerrar</button><button type="submit">Guardar contraseña</button></div>
    </form>`;
   document.body.append(dialog);
   const form=dialog.querySelector('form'),status=form.querySelector('[role=status]'),submit=form.querySelector('[type=submit]');
   const info=dialog.querySelector('.entryDialogInfo'),help=dialog.querySelector('#entryPrincipalHelp');
   info.onclick=()=>{help.hidden=!help.hidden;info.setAttribute('aria-expanded',String(!help.hidden));};
   form.elements.document.value=auth.user()?.document||'';
   dialog.onclose=()=>{form.reset();dialog.remove();button.focus();};
   const close=form.querySelector('[data-close]');
   close.onclick=()=>dialog.close();
   form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled||!auth.isOwner())return;
    if(form.elements.newPassword.value!==form.elements.confirm.value){status.dataset.state='error';status.textContent='Las contraseñas no coinciden.';form.elements.confirm.focus();return;}
    submit.disabled=true;status.dataset.state='pending';status.textContent='Guardando…';
    try{
     const {document,currentPassword,newPassword}=Object.fromEntries(new FormData(form));
     const result=await auth.request('entryConfigure',{document,currentPassword,newPassword});
     if(result.username!=='admin')throw new Error('La base central no confirmó el cambio de contraseña.');
     form.reset();form.querySelector('.entryDialogFields').hidden=true;submit.hidden=true;
     status.dataset.state='success';status.textContent='Contraseña guardada. Ya puedes ingresar como admin en las cuatro apps.';close.focus();
    }catch(error){
     status.dataset.state='error';
     status.textContent=/^Solicitud no válida\.?$/i.test(error.message)?'La versión publicada de Code.gs aún no reconoce esta opción. Actualiza la implementación de Apps Script.':error.message;
    }finally{submit.disabled=false;}
   };
   dialog.showModal();
  };
 }
 window.addEventListener('skadmin-permissions',()=>queueMicrotask(mountSettings));
 document.addEventListener('DOMContentLoaded',mountSettings);
// El script se carga después de main: no esperar a Excel ni a los demás módulos.
if(document.querySelector('#home'))init();else document.addEventListener('DOMContentLoaded',init,{once:true});
})();

