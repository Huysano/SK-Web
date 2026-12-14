// Navegación interna offline, instalación y actualización automática/manual de SK Web.
(()=>{
function show(view){if(!window.SKAdminAuth?.canView?.(view))return;document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===view));document.querySelectorAll('#nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));window.scrollTo({top:0,behavior:'instant'});if(view==='queries')window.dispatchEvent(new Event('skweb-open-queries'))}

async function protectStorage(){try{if(!navigator.storage)return;let persistent=await navigator.storage.persisted?.();if(!persistent&&navigator.storage.persist)persistent=await navigator.storage.persist();window.SKOfflineStorage={persistent:!!persistent};}catch(e){console.warn(e)}}
function closeRegisterMenu(){document.querySelector('#adminRegisterMenu')?.remove()}
const STORES={personal:'personal',assets:'assets',novelties:'novelties',incomes:'incomes'};
function chooseMethod(view,label){if(!window.SKAdminAuth?.canView?.(view))return;if(!window.SKAdminAuth.isAdmin()){show(view);return;}closeRegisterMenu();const box=document.createElement('div');box.id='adminRegisterMenu';box.className='registerMenuOverlay';box.innerHTML=`<div class="registerMenuPanel"><div class="sectionHead"><h2>${label}</h2><button type="button" data-close class="registerMenuClose">×</button></div><p class="hint">¿CÓMO VAS A REGISTRAR LOS DATOS?</p><div class="registerMenuGrid"><button type="button" data-individual>REGISTRO INDIVIDUAL</button><button type="button" data-excel>PEGAR DATOS DE EXCEL</button></div></div>`;document.body.append(box);box.addEventListener('click',async e=>{if(e.target===box||e.target.closest('[data-close]'))return closeRegisterMenu();if(e.target.closest('[data-individual]')){closeRegisterMenu();show(view);return}if(e.target.closest('[data-excel]')){closeRegisterMenu();const store=STORES[view];if(window.SKBulkImport?.open)await window.SKBulkImport.open(store);else{show('importData');const s=document.querySelector('#pasteStore');if(s)s.value=store}}})}
function openRegisterMenu(){return window.SKAdminNav?.openRegisterMenu?.()}
const ADMIN_LAST_SYNC='sk-admin-last-successful-sync';let adminSyncState='idle';
function showAdminLastSync(value){const el=document.querySelector('#adminLastSync'),stamp=value||localStorage.getItem(ADMIN_LAST_SYNC);if(!el)return;if(adminSyncState==='syncing'){el.textContent='Sincronizando...';return}if(!stamp){el.textContent='SIN SINCRONIZAR';return}const date=new Date(Number(stamp)||stamp);el.textContent=Number.isNaN(date.getTime())?'SIN SINCRONIZAR':`Sinc. ${date.getDate()}/${date.getMonth()+1} ${date.toLocaleTimeString('es-CO',{hour:'numeric',minute:'2-digit'})}`}
async function adminPendingCount(){if(typeof db==='undefined'||!db||typeof all!=='function')return null;let count=0;const names=Array.from(db.objectStoreNames||[]).filter(name=>!name.endsWith('QuantityCache')),results=await Promise.allSettled(names.map(all));results.forEach((result,index)=>{if(result.status==='fulfilled')count+=result.value.filter(row=>row?.syncState==='pending').length;else console.warn('No se pudo contar pendientes de',names[index],result.reason)});return count}
let adminPaintVersion=0;
async function paintAdminSync(state=adminSyncState){
 adminSyncState=state;const version=++adminPaintVersion,badge=document.querySelector('#adminSyncBadge');if(!badge)return;
 const count=await adminPendingCount();if(version!==adminPaintVersion)return;
 if(count===null){badge.hidden=true;return}
 badge.hidden=false;
 if(count>0){
  badge.className='adminSyncBadge '+(state==='error'?'error':'pending');badge.textContent=String(count);
  badge.title=count+' '+(count===1?'registro pendiente':'registros pendientes')+(state==='syncing'?' · sincronizando':state==='error'?' · no se pudo sincronizar':!navigator.onLine?' · sin conexión':'');
 }else if(state==='syncing'){badge.hidden=true}
 else if(state==='error'){badge.className='adminSyncBadge error';badge.textContent='!';badge.title='No se pudo comprobar la sincronización'}
 else{badge.className='adminSyncBadge synced';badge.textContent='✓';badge.title='Todo sincronizado'}
}
function setAdminSyncState(state,message){
 const issue=document.querySelector('#adminSyncIssue');
 if(state==='synced'){
  localStorage.setItem(ADMIN_LAST_SYNC,String(Date.now()));
  if(issue){issue.hidden=true;issue.textContent='';}
 }else if(issue&&message){
  issue.textContent=message;
  issue.hidden=false;
 }
 adminSyncState=state==='synced'?'idle':state;
 showAdminLastSync();paintAdminSync(adminSyncState);
}
window.SKAdminSyncUI={setState:setAdminSyncState,refresh:()=>paintAdminSync(),showLastSync:showAdminLastSync};
async function syncDataOnly(){
 try{
  if(!window.skSyncApi)throw new Error('No se cargó el servicio de sincronización. Actualiza SK Admin desde el engranaje de Inicio.');
  await window.skSyncApi.sync({silent:false});
 }catch(error){
  setAdminSyncState('error',error.message);
 }
}
async function setupUpdates(){if(!('serviceWorker'in navigator))return;try{const reg=await navigator.serviceWorker.register('./sw.js?v=20260917-8',{updateViaCache:'none'});await reg.update();if(reg.waiting)reg.waiting.postMessage({type:'SKWEB_SKIP_WAITING'});reg.addEventListener('updatefound',()=>{const w=reg.installing;if(w)w.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)w.postMessage({type:'SKWEB_SKIP_WAITING'})})})}catch(e){console.error(e)}}
window.addEventListener('load',()=>{protectStorage();showAdminLastSync();document.querySelector('#updateAppBtn')?.addEventListener('click',syncDataOnly);document.querySelectorAll('#nav [data-view]').forEach(b=>{if(b.dataset.view!=='home')b.hidden=true});document.querySelector('#nav')?.addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;e.preventDefault();show(b.dataset.view)},true);document.querySelector('.homeAccessBtn[data-home-view="queries"]')?.addEventListener('click',()=>{if(window.SKAdminNav?.openQueryMenu)window.SKAdminNav.openQueryMenu();else show('queries')});document.querySelector('.homeAccessRegister')?.addEventListener('click',openRegisterMenu);document.addEventListener('keydown',e=>{if(e.key==='Escape')closeRegisterMenu()});window.addEventListener('skweb-local-change',()=>paintAdminSync());window.addEventListener('skweb-inventory-refresh',()=>paintAdminSync());setTimeout(()=>paintAdminSync(),900);setupUpdates()});
})();

