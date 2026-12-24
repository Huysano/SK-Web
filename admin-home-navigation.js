// SK: permisos de criterios v1
// Navegación principal
(()=>{
'use strict';
const modules={personQuery:'person-query.js?v=20261020-person-query-fix-1',optionCatalog:'form-option-catalog.js?v=20261221-190204'};
let currentView='home';
const trail=[];
let viewObserver;
function recordView(id,opts={}){
  if(id===currentView)return;
  if(id==='home')trail.length=0;
  else if(opts.fromBack)trail.pop();
  else trail.push({view:currentView,menu:opts.sourceMenu});
  currentView=id;
  if(id==='novelties')void window.SKNoveltyForm?.refreshActas?.();
  if(id==='actas')void window.SKActasAdmin?.render?.();
}
function followActiveView(){
  const id=document.querySelector('main > .view.active')?.id;
  if(id&&id!==currentView){recordView(id);updateNav(id)}
}
function loadModule(id){return new Promise((resolve,reject)=>{if((id==='personQuery'&&window.SKPersonQuery)||(id==='optionCatalog'&&window.SKFormOptions))return resolve();const src=modules[id];if(!src)return resolve();let s=document.querySelector(`script[data-admin-module="${id}"]`);if(s){s.addEventListener('load',resolve,{once:true});s.addEventListener('error',reject,{once:true});return}s=document.createElement('script');s.src=src;s.dataset.adminModule=id;s.onload=resolve;s.onerror=error=>{s.remove();reject(error)};document.body.appendChild(s)})}
function setupHeader(){const header=document.querySelector('body>header');if(!header||header.dataset.adminCompact==='1')return;header.dataset.adminCompact='1';const brand=header.firstElementChild;if(brand){brand.classList.add('adminBrand');brand.innerHTML='<img src="icons/icon-sk-web.svg?v=20260924-8" alt="SK Admin"><span class="adminBrandText"><small>SYSTEM ADMIN</small></span>'}const center=document.createElement('div');center.className='adminHeaderCenter';center.innerHTML='<button type="button" class="adminHeaderHome" aria-label="Ir a Inicio">INICIO</button>';header.appendChild(center)}
function setupPersonArea(){const old=document.querySelector('#personalForm [name="area"]');if(!old||old.tagName==='SELECT')return;const sel=document.createElement('select');sel.name='area';sel.id='personArea';sel.required=true;sel.innerHTML='<option value="">SELECCIONAR…</option><option value="Desmin">DESMIN</option><option value="Desmin - Obras civiles">DESMIN - OBRAS CIVILES</option><option value="Producción">PRODUCCIÓN</option><option value="Producción - Selectivo (Corteros)">PRODUCCIÓN - SELECTIVO (CORTEROS)</option><option value="Seguridad física">SEGURIDAD FÍSICA</option><option value="Administrativa">ADMINISTRATIVA</option>';old.replaceWith(sel);document.querySelector('#personAreaOptions')?.remove()}
function updateNav(id){const backButton=document.getElementById('adminBack');if(backButton)backButton.hidden=id==='home';const nav=document.getElementById('nav');if(nav)nav.hidden=true;const home=document.querySelector('.adminHeaderHome');if(!home)return;const atHome=id==='home';home.classList.toggle('isCurrent',atHome);home.disabled=atHome;home.setAttribute('aria-current',atHome?'page':'false');home.setAttribute('aria-label',atHome?'Ubicación actual: Inicio':'Ir a Inicio');home.title=atHome?'':'Volver a Inicio';home.style.setProperty('background',atHome?'transparent':'#fff','important');home.style.setProperty('color',atHome?'#fff':'#102f45','important');home.style.setProperty('border-color',atHome?'transparent':'rgba(255,255,255,.9)','important');home.style.setProperty('box-shadow',atHome?'none':'0 2px 8px rgba(0,0,0,.18)','important');home.style.setProperty('cursor',atHome?'default':'pointer','important')}
function go(id,opts={}){if(id==='assetOverview')id='assetQuery';return (async()=>{if(!window.SKAdminAuth?.canView?.(id)){alert('Tu rol no tiene permiso para abrir este módulo.');id='home'}if(modules[id]){try{await loadModule(id)}catch(e){console.error(e);alert('No fue posible cargar el módulo. Sincroniza la aplicación e intenta nuevamente.');return}}if(id==='optionCatalog')window.SKFormOptions?.mountAdmin?.();if(id==='inventoryItems')window.SKInventoryAdmin?.openSearch?.(true,opts.criterionKind);if(id==='inventoryQuantities')await window.SKInventoryAdmin?.openQuantities?.(opts);if(id==='personQuery')window.SKPersonQuery?.mount?.();if(id==='warehouseInventory')window.SKWarehouseInventory?.mount?.();const target=document.getElementById(id);if(!target){console.warn('Vista no encontrada:',id);return}recordView(id,opts);document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===id));document.querySelectorAll('#nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===id));updateNav(id);if(id==='queries')window.dispatchEvent(new Event('skweb-open-queries'));if(id==='inventoryItems')window.SKInventoryAdmin?.render?.();if(id==='warehouseInventory')await window.SKWarehouseInventory?.open?.(opts);if(id==='inventoryStockQuery')await window.SKInventoryStockQuery.render();if(id==='personQuery')await window.SKPersonQuery?.render?.();if(id==='productionMovements')window.SKProductionMovements?.open();if(id==='plazaMovements')await window.SKPlazaMovements?.refresh();if(id==='assetQuery'){window.scrollTo(0,0);await window.SKAssetQuery?.render?.({list:true,prepared:opts.prepared});return}if(id==='assetNoveltyQuery')await window.SKAssetNoveltyQuery.render();if(id==='documentQuery')await window.SKDocumentQuery?.render?.();if(id==='optionCatalog'){await window.SKFormOptions?.load?.();window.SKFormOptions?.render?.()}window.scrollTo({top:0,behavior:'smooth'})})()}
async function back({restoreMenu=false}={}){
  const previous=trail.at(-1),leaving=currentView;
  await go(previous?.view||'home',{fromBack:true});
  if(!restoreMenu||!previous?.menu||currentView!==previous.view)return;
  if(previous.menu==='adminRegisterMenu')openRegisterMenu();else openQueryMenu();
  document.getElementById(previous.menu)?.querySelector(`[data-open="${leaving}"]`)?.focus();
}
function closeMenu(){document.getElementById('adminRegisterMenu')?.remove();document.getElementById('adminQueryMenu')?.remove()}
function ensureStyles(){if(document.getElementById('adminRegisterMenuStyles'))return;const s=document.createElement('style');s.id='adminRegisterMenuStyles';s.textContent=`body>header{position:relative!important;display:grid!important;grid-template-columns:1fr auto 1fr!important;align-items:center!important;min-height:74px!important;padding:10px 18px!important;gap:12px!important}body>header .adminBrand{grid-column:1;display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:flex-start!important;gap:6px!important;min-width:0;width:max-content}body>header .adminBrand img{width:64px!important;height:58px!important;object-fit:contain!important;object-position:left center!important;border-radius:0}body>header .adminBrand small{display:block!important;margin:0!important;color:#fff!important;font-size:.91rem!important;font-weight:850!important;letter-spacing:.045em!important;line-height:1.05!important;white-space:nowrap!important;text-transform:uppercase!important}body>header .adminBrandText{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0}body>header .adminBrand #appVersion{display:block!important;font-size:.75rem!important;font-weight:650!important;letter-spacing:0!important;opacity:.8!important}body>header .adminHeaderCenter{grid-column:2;grid-row:1;display:flex;align-items:center;justify-content:center}body>header .adminHeaderHome{min-height:36px;padding:6px 13px;border-radius:9px;background:#fff!important;color:#102f45!important;border:1px solid rgba(255,255,255,.72)!important;font-size:.88rem!important;font-weight:850!important;letter-spacing:.04em;text-transform:uppercase!important;transition:background .2s ease,color .2s ease,border-color .2s ease,box-shadow .2s ease}body>header .adminHeaderHome.isCurrent{background:transparent!important;color:#fff!important;border-color:transparent!important;box-shadow:none!important;cursor:default;opacity:1!important}body>header .headerActions{grid-column:3;grid-row:1;justify-self:end!important}#nav{display:none!important}main .view form button,.adminHomeMenu button{text-transform:uppercase!important;font-weight:800!important;letter-spacing:.025em}.invActions,.formActions,.actions,.adminFormActions{grid-column:1/-1;width:100%;display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;grid-auto-rows:1fr;align-items:stretch!important;gap:12px!important;margin-top:18px}.invActions>button,.formActions>button,.actions>button,.adminFormActions>button{grid-column:auto!important;grid-row:auto!important;width:100%!important;min-width:0!important;min-height:56px!important;height:100%!important;margin:0!important;padding:12px 16px!important;font-size:1rem!important;line-height:1.2!important;border-radius:10px!important;box-sizing:border-box!important;display:flex!important;align-items:center!important;justify-content:center!important;text-align:center!important}.adminFormActions>button[type="submit"]{margin:0!important}.adminFormCancel{margin:0!important;background:#fff!important;color:#102f45!important;border:1px solid #9fb0bd!important}.homeAccess .homeAccessBtn,.homeAccess .homeUpdateInline{font-family:inherit!important;font-size:1rem!important;font-weight:700!important;letter-spacing:.015em!important}.homeMovementRow{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;align-items:stretch;gap:18px;width:100%;min-width:0}.homeMovementRow>.plazaMovementsBtn,.homeMovementRow>.homeUpdateInline{display:flex!important;align-items:center!important;justify-content:center!important;gap:12px!important;width:100%!important;min-width:0!important;min-height:76px!important;padding:14px 18px!important;border-radius:14px!important;text-align:center!important;text-transform:uppercase!important;box-shadow:0 4px 10px rgba(16,47,69,.12)!important;white-space:normal!important}.homeMovementRow>.homeUpdateInline{background:#fff!important;color:#102f45!important;border:1px solid #d7e0e6!important}@media(max-width:720px){.homeMovementRow{grid-template-columns:1fr;gap:12px}.homeMovementRow>.plazaMovementsBtn{white-space:normal!important}}.adminHomeMenuOverlay{position:fixed;inset:0;z-index:10000;background:rgba(7,25,38,.58);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box}.adminHomeMenu{width:min(620px,100%);max-height:88vh;overflow:auto;background:#fff;border-radius:18px;padding:20px;box-shadow:0 22px 60px rgba(0,0,0,.28)}.adminHomeMenu .sectionHead{position:relative;display:flex;align-items:center;justify-content:center;min-height:68px;margin:-20px -20px 4px;padding:0 68px;background:#102f45!important;border-radius:18px 18px 0 0;overflow:hidden}.adminHomeMenu .sectionHead h2{width:100%;margin:0!important;padding:15px 0!important;color:#fff!important;background:transparent!important;text-align:center!important;font-size:1rem!important;font-weight:750!important;letter-spacing:.025em;text-transform:uppercase!important;line-height:1.15}.adminHomeMenu [data-close-menu]{position:absolute;right:14px;top:50%;transform:translateY(-50%);margin:0;width:40px;height:40px;padding:0;border-radius:50%;font-size:23px;background:#fff!important;color:#102f45!important}.adminHomeMenuGrid{display:grid;grid-template-columns:1fr;gap:8px;margin-top:13px}.adminHomeMenuGrid button{min-width:0;min-height:48px;white-space:normal;overflow-wrap:anywhere;display:flex!important;align-items:center!important;justify-content:center!important;text-align:center!important;padding:10px 14px;border:1px solid #d6dee4!important;border-radius:10px;background:#f0f1f2!important;box-shadow:0 1px 3px rgba(16,47,69,.13)!important;font-size:.9375rem!important;font-weight:650!important;color:#102f45!important;line-height:1.18;text-transform:uppercase!important;letter-spacing:.012em}.adminHomeMenuGrid .ytPair{border-color:rgba(31,83,112,.35)}@media(min-width:600px){.adminHomeMenuGrid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:720px){body>header{grid-template-columns:minmax(126px,1fr) auto minmax(70px,1fr)!important;min-height:66px!important;padding:7px 10px!important;gap:6px!important}body>header .adminBrand img{width:51px!important;height:47px!important}body>header .adminBrand small{font-size:.79rem!important;letter-spacing:.015em!important}body>header .adminBrand #appVersion{font-size:.68rem!important}body>header .adminHeaderHome{min-height:34px;padding:5px 10px;font-size:.82rem!important}body>header .headerActions button{padding:8px 10px!important;font-size:.82rem!important;white-space:nowrap}.invActions>button,.formActions>button,.actions>button,.adminFormActions>button{min-height:50px!important;padding:11px 18px!important;font-size:.96rem!important}.adminHomeMenu{padding:16px}.adminHomeMenu .sectionHead{margin:-16px -16px 4px;min-height:54px;padding:0 50px}.adminHomeMenu .sectionHead h2{padding:13px 0!important}.adminHomeMenu [data-close-menu]{right:11px;width:37px;height:37px;font-size:21px}.adminHomeMenuGrid{gap:7px;margin-top:11px}.adminHomeMenuGrid button{padding:8px 10px}}`;document.head.appendChild(s)}
function addCancelButtons(){
 for(const form of document.querySelectorAll('main .view form')){
  if(form.id==='productionConsumptionFilters'||form.querySelector('.adminFormCancel'))continue;
  const button=document.createElement('button');
  button.type=form.matches('#assetForm')?'reset':'button';
  button.className='adminFormCancel';
  button.textContent='CANCELAR';
  if(button.type==='button')button.addEventListener('click',back);
  let actions=form.querySelector('.invActions')||form.querySelector('.formActions')||form.querySelector('.actions')||form.querySelector('.adminFormActions');
  if(!actions){
   const submit=form.querySelector('button[type="submit"],input[type="submit"]');
   if(submit){
    actions=document.createElement('div');
    actions.className='adminFormActions';
    submit.before(actions);
    actions.appendChild(submit);
   }
  }
  (actions||form).appendChild(button);
 }
}
function menu(id,title,hint,buttons){closeMenu();ensureStyles();const box=document.createElement('div');box.id=id;box.className='adminHomeMenuOverlay';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.innerHTML=`<div class="adminHomeMenu"><div class="sectionHead"><h2>${title.toUpperCase()}</h2><button type="button" data-close-menu aria-label="Cerrar">×</button></div>${hint?`<p class="hint">${hint}</p>`:''}<div class="adminHomeMenuGrid">${buttons}</div></div>`;const arrow=document.getElementById('adminBack').cloneNode(true);
  arrow.removeAttribute('id');arrow.hidden=false;arrow.disabled=false;box.append(arrow);
  const assetOption=box.querySelector('[data-open="assetQuery"]');
  let prepared;
  if(assetOption){
    const prepare=()=>{if(!prepared?.valid())prepared=window.SKAssetQuery?.prepare?.()};
    for(const event of ['pointerenter','focus','pointerdown'])assetOption.addEventListener(event,prepare);
  }
  document.body.appendChild(box);box.addEventListener('click',ev=>{if(ev.target===box||ev.target.closest('[data-close-menu],.adminBackButton')){
    closeMenu();
    const opener=id==='adminRegisterMenu'?'.homeAccessRegister':'.homeAccessBtn[data-home-view="queries"]';
    if(currentView==='home')document.querySelector(opener)?.focus();
    else document.getElementById('adminBack')?.focus();
    return;
  }if(ev.target.closest('[data-open-formats]')){if(!window.SKAdminAuth?.isOwner?.())return;closeMenu();window.SKAdminFormats?.openManage?.();return;}const b=ev.target.closest('[data-open]');if(b){const target=b.dataset.open;if(!window.SKAdminAuth?.canView?.(target))return;closeMenu();go(target,{sourceMenu:id,prepared:target==='assetQuery'?prepared:null})}});box.querySelector('[data-open]')?.focus()}
function openRegisterMenu(e){e?.preventDefault?.();e?.stopPropagation?.();if(!window.SKAdminAuth?.ready?.())return;const limited=!window.SKAdminAuth.isAdmin();const buttons=limited?`<button type="button" data-open="assets">ACTIVOS FIJOS</button><button type="button" data-open="personal">PERSONAL</button><button type="button" data-open="novelties">NOVEDADES DE ACTIVOS</button><button type="button" data-open="actas"><img class="registerDocumentIcon" src="icons/registro-documentos.svg" alt="" width="40" height="40">REGISTRO DE DOCUMENTOS</button>`:`<button type="button" data-open="assets">ACTIVOS FIJOS</button><button type="button" data-open="novelties">NOVEDADES DE ACTIVOS</button><button type="button" data-open="personal">PERSONAL</button>${window.SKAdminAuth.canView('inventoryItems')?`<button type="button" data-open="inventoryItems"><span class="registerCriteriaIcon" aria-hidden="true"><i></i><i></i><i></i></span>CRITERIOS DE INVENTARIO</button>`:''}<button type="button" data-open="warehouseInventory"><img class="registerWarehouseIcon" src="icons/inventario-bodega.webp" alt="" width="40" height="40">INVENTARIO DE BODEGA</button>${window.SKAdminAuth.canView('optionCatalog')?'<button type="button" data-open="optionCatalog">CATÁLOGOS DE OPCIONES</button>':''}<button type="button" data-open="actas"><img class="registerDocumentIcon" src="icons/registro-documentos.svg" alt="" width="40" height="40">REGISTRO DE DOCUMENTOS</button><button type="button" data-open="importData">IMPORTAR EXCEL</button><button type="button" class="ytPair" data-open="incomes">INGRESOS DE REPUESTOS YT / COLUMNA</button>`;const formats=window.SKAdminAuth.isOwner()?'<button type="button" data-open-formats>FORMATOS</button>':'';menu('adminRegisterMenu','HACER REGISTROS','',buttons+formats)}
function openQueryMenu(e){
  e?.preventDefault?.();e?.stopPropagation?.();
  const analysis=window.SKAdminAuth?.isAdmin?.()?`
   <a class="adminAnalysisLink" href="./analisis/" target="_blank" rel="noopener noreferrer" aria-label="Análisis de datos (abre una pestaña nueva)">
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 18v-7m6 7V6m6 12V3"/><path d="M3 21h18" stroke="#f5c342"/></svg>
    ANÁLISIS DE DATOS
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 13 13 3M4 3h9v9"/></svg>
   </a>`:'';
  menu('adminQueryMenu','HACER CONSULTAS','Selecciona la información que deseas consultar.',`<button type="button" data-open="inventoryStockQuery">CONSULTAR EXISTENCIAS</button><button type="button" data-open="assetQuery">CONSULTAR ACTIVOS FIJOS</button><button type="button" data-open="assetNoveltyQuery">NOVEDADES ACTIVOS</button><button type="button" data-open="documentQuery">CONSULTAR DOCUMENTOS · ACTAS Y OFICIOS</button><button type="button" data-open="queries">CONSUMOS YT / COLUMNA · PRODUCCIÓN</button><button type="button" data-open="personQuery">CONSULTAR PERSONAL</button><button type="button" data-open="plazaMovements">MOVIMIENTOS P. BLENDING</button><button type="button" data-open="productionMovements">MOVIMIENTOS DE PRODUCCIÓN</button>${analysis}`)
}
function updateAssetShortcuts(){
  for(const [id,view] of [['openAssetNovelty','novelties'],['openAssetRegistry','assets']]){
    const button=document.getElementById(id);
    if(button)button.hidden=!window.SKAdminAuth?.canView?.(view);
  }
}
function mount(){ensureStyles();updateAssetShortcuts();
  const novelty=document.getElementById('openAssetNovelty');
  if(novelty)novelty.onclick=async()=>{
    const id=document.querySelector('#assetForm').elements.id.value;
    await go('novelties');
    if(id&&currentView==='novelties')await window.SKNoveltyForm?.selectAsset?.(id);
  };
  const registry=document.getElementById('openAssetRegistry');
  if(registry)registry.onclick=()=>go('assets',{fromBack:trail.at(-1)?.view==='assets'});
  setupHeader();setupPersonArea();followActiveView();updateNav(currentView);
  if(!viewObserver){
    // Accesos directos
    viewObserver=new MutationObserver(records=>{
      if(records.some(record=>record.target.classList.contains('view')))followActiveView();
    });
    viewObserver.observe(document.querySelector('main'),{subtree:true,attributes:true,attributeFilter:['class']});
    const arrow=document.getElementById('adminBack');
    arrow.addEventListener('click',async()=>{
      arrow.disabled=true;
      try{await back({restoreMenu:true})}finally{arrow.disabled=false}
    });
  }
  const consult=document.querySelector('.homeAccessBtn[data-home-view="queries"]');if(consult){consult.onclick=openQueryMenu;consult.setAttribute('aria-haspopup','dialog')}const register=document.querySelector('.homeAccessRegister');if(register){register.removeAttribute('data-home-view');register.onclick=openRegisterMenu;register.setAttribute('aria-haspopup','dialog')}addCancelButtons();setTimeout(addCancelButtons,500)}
document.addEventListener('click',e=>{const home=e.target.closest?.('.adminHeaderHome');if(home&&!home.disabled){e.preventDefault();e.stopPropagation();closeMenu();go('home');return}const register=e.target.closest?.('.homeAccessRegister');if(register){openRegisterMenu(e);return}const consult=e.target.closest?.('.homeAccessBtn[data-home-view="queries"]');if(consult)openQueryMenu(e)},true);document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu()});window.SKAdminNav={go,back,openRegisterMenu,openQueryMenu};window.addEventListener('skadmin-permissions',updateAssetShortcuts);
window.addEventListener('skadmin-permissions',()=>{
 if(window.SKAdminAuth?.canManageCriteria?.())return;
 if(document.querySelector('#adminRegisterMenu [data-open="inventoryItems"]'))closeMenu();
 if(currentView==='inventoryItems'||currentView==='inventoryQuantities'||currentView==='optionCatalog'){
  trail.length=0;
  if(window.SKAdminAuth?.ready?.())void go('home');
 }
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();window.addEventListener('load',mount,{once:true});
})();
