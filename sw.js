const VERSION='20261222-161125';
if(typeof importScripts==='function')importScripts('./update-worker.js');
const CACHE=`sk-web-shell-${VERSION}`;
const appLogos=['./selectivos/icon-192.png?v=20261212-182716','./desmin/logo-desmin.webp?v=20261212-114858','./plaza/icon-volqueta.svg','./produccion/produccion-perforadora-512.png','./desmin/icon-192.png?v=20261212-114858','./obras-civiles/icon-192.png?v=20261212-101602','./frentes/labor-192.png'];
// El enlace público funciona también cuando solo está disponible la instalación local.
const sostenimientoPath=new URL('./sostenimiento/',self.registration.scope).pathname;
const analysisPath=new URL('./analisis/',self.registration.scope).pathname;
const laborRecoveryPath=new URL('./actualizar-labor.html',self.registration.scope).pathname;
const appLogoUrls=new Set(appLogos.map(path=>new URL(path,self.registration.scope).href));
const appLinkQrCodes=['admin','analisis','personal','plaza','produccion','sostenimiento','selectivos','desmin','frentes'].map(app=>'./branding/app-links/'+app+'.svg');
const CORE=[...appLinkQrCodes,'./admin-drive.js?v=1','./admin-drive.css?v=1','./asset-sort.js?v=20261218-002206','./asset-directory.css?v=20261220-121307','./admin-formats.js?v=20261214-formatos-registros','./admin-formats.css?v=1','./icons/enlaces-www-20261214.webp','./icons/inventario-bodega.webp','./history-client.js?v=20261217-065314','./history-client.css?v=20261213-170506','./admin-sessions.js?v=20261220-analisis-1','./admin-sessions.css?v=20261213-100906','./login.css?v=20261212-154811','./branding/logo-sk.webp','./branding/sk-admin/veta-segovia.webp','./branding/armadillo-inicio.webp','./record-text-limits.js?v=texto150-20261204-092549','./app-update-icon.css?v=20261127-arranque','./info-button.css?v=20261127','./plaza/icono-informacion.png','./production-movements-admin.js?v=20261213-170506','./admin-record-forms.js?v=20261212-174641','./plaza-movement-ledger.js?v=20261221-190204','./plaza-movement-ledger.css?v=20261126-resumen-saldos','./app-entry.js?v=20261222-113759','./huy-sano-signature.css?v=20261222-global-menu-language','./huy-sano-signature.js?v=20261222-global-menu-language','./inventory-reference.js?v=20261218-070535','./inventory-reference.css?v=20261221-190204',...appLogos,'./asset-search.js?v=20261216-033740','./date-calendar.js?v=20261217-234723','./date-calendar.css?v=4','./admin-language.js?v=20261222-global-menu-language','./','./index.html','./styles.css?v=20261218-000532','./bulk-import.css','./cargo-search.css','./cargo-search.js','./app.js?v=20261221-095733','./asset-history.js?v=20261220-152923','./asset-history-ui.js?v=20261220-152923','./inspection-location.js?v=20261217-235815','./novelty-edit.js?v=20261217-235815','./spare-catalog.js?v=20261221-095733','./asset-record-rules.js?v=20261220-142948','./asset-list-order.js?v=20261220-153309','./admin-install-ui.js?v=20261221-190204','./sync-config.js','./admin-auth.js?v=20261221-190204','./sync-api.js?v=20261221-190204','./admin-pending-records.js?v=20261212-182716','./asset-field-compat.js?v=20261211-112630','./asset-accessories.js?v=20261221-190204','./asset-person-pickers.js?v=20261129-bodeguero-documento','./asset-admin-ui.js?v=20261220-153309','./asset-novelty-query.js?v=20261220-152923','./asset-query.js?v=20261221-190204','./document-query.js?v=20261213-170506','./asset-marking.js?v=20261220-123120','./novelty-transport.js?v=20261215-070006','./novelty-form.js?v=20261218-000532','./offline-navigation.js?v=20261221-190204','./sync-latest.js?v=20261218-073921','./duplicate-person-dialog.js?v=20261218-103050','./duplicate-person-guard.js?v=20261218-103050','./production-access-admin.js?v=20261221-190204','./movement-time.js?v=1','./produccion/consumption-pdf.js?v=20261204-113418','./consumption-query-v2.js?v=20261212-174641','./production-consumption-query.js?v=20261213-170506','./income-module.js?v=20261221-190204','./bulk-import.js?v=20261220-121307','./personal-seed.js','./asset-seed-1.js','./asset-seed-2.js','./asset-seed-3.js','./asset-seed.js?v=20261220-152923','./spare-groups.js?v=20261221-190204','./inventory-admin.js?v=20261221-190204','./warehouse-inventory-admin.js?v=20261218-194920','./warehouse-inventory-admin.css?v=20261218-111230','./production-spares.js?v=20261221-095733','./form-option-catalog.js?v=20261221-190204','./actas-admin.js?v=20261217-210526','./inventory-stock-query.js?v=20261221-190204','./plaza-admin.js?v=20261125-guardado-apps','./plaza-movements-admin.js?v=20261222-110723','./plaza-admin.css?v=20261222-110723','./admin-home-navigation.js?v=20261221-190204','./person-query.js','./manifest.webmanifest','./icons/sk-admin-dark-180.png','./icons/sk-admin-dark-192.png','./icons/sk-admin-dark-512.png','./icons/sk-admin-win-favicon.ico','./icons/sk-admin-win-32.png','./icons/sk-admin-win-48.png','./icons/sk-admin-win-128.png','./icons/sk-admin-win-256.png'];
const adminIndex=new URL('./index.html',self.registration.scope);
const adminRoot=new URL('./',adminIndex);
const loginFiles=new Set(['./index.html','./styles.css','./login.css','./sync-config.js','./app-entry.js','./admin-auth.js','./app.js','./sync-api.js','./offline-navigation.js']);
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 const required=CORE.filter(url=>loginFiles.has(url.split('?')[0]));
 const reload=url=>new Request(url,{cache:'reload'});
 await cache.addAll(required.map(reload));
 await Promise.all(CORE.filter(url=>!required.includes(url)).map(async url=>{
  try{await cache.add(reload(url))}catch(error){console.warn('No se pudo precargar',url,error)}
 }));

})()));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('sk-web-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()).then(()=>self.clients.matchAll({type:'window'})).then(clients=>clients.forEach(client=>client.postMessage({type:'SKWEB_VERSION',version:VERSION})))));
self.addEventListener('message',event=>{if(event.data?.type==='SKWEB_GET_VERSION')event.source?.postMessage({type:'SKWEB_VERSION',version:VERSION})});
self.addEventListener('fetch',event=>{const request=event.request,url=new URL(request.url);if(request.method!=='GET')return;
 if(request.mode==='navigate'&&url.origin===self.location.origin&&url.pathname===sostenimientoPath){
  const target=new URL('./obras-civiles/',self.registration.scope);
  target.search=url.search;target.hash=url.hash;
  event.respondWith(Response.redirect(target.href,302));return;
 }
 if(url.origin!==self.location.origin||url.pathname===laborRecoveryPath||url.pathname.startsWith(analysisPath)||(/^\/SK-Web\/(?:plaza|produccion|desmin|obras-civiles|selectivos|frentes)(?:\/|$)/.test(url.pathname)&&!(request.destination==='image'&&appLogoUrls.has(url.href))))return;
 const isHome=request.mode==='navigate'&&(url.pathname===adminRoot.pathname||url.pathname===adminIndex.pathname);
 const key=isHome?adminIndex.href:request;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  let response;
  try{response=await fetch(request,{cache:'no-store'})}catch{} // Sin red, usar la copia de esta versión.
  if(!response||response.status>=500){
   const saved=await cache.match(key)||(!isHome&&await cache.match(key,{ignoreSearch:true}));
   if(saved)return saved;
  }
  if(response?.ok){
   const copy=response.clone();
   event.waitUntil(cache.put(key,copy).catch(()=>{}));
  }
  return response||Response.error();
 })());
});
