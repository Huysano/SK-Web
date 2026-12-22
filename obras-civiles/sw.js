const CACHE='sk-obras-shell-20261222-global-menu-language';
if(typeof importScripts==='function')importScripts('../update-worker.js');
const files=['../plaza/icono-informacion.png','../asset-sort.js?v=20261218-002206','../asset-directory.css?v=20261217-234723','../produccion/history-query.js?v=20261213-170506',
 "../login.css?v=20261212-125457",
 "../branding/logo-sk.webp","../branding/armadillo-inicio.webp",
 "../desmin/logo-desmin.webp?v=20261212-114858",
 "./",
 "./index.html",
 "./delivery-ui.css?v=20261217-065314",
 "./delivery-ui.js?v=20261218-191600",
 "./icon-512.png?v=20261212-101602",
 "./icon.svg?v=20261217-065314",
 "manifest.webmanifest?v=20261217-065314",
 "icon-192.png?v=20261212-101602",
 "../styles.css?v=20261216-130434",
 "../app-update-icon.css?v=obras-20261211",
 "../inventory-reference.css?v=20261221-190204",
 "../date-calendar.css?v=obras-20261211",
 "../produccion/warehouse.css?v=20261218-111230",
 "../desmin/app.css?v=20261212-125457",
 "../sync-config.js",
 "../app-entry.js?v=20261222-113759",
 "../huy-sano-signature.css?v=20261222-global-menu-language",
 "../huy-sano-signature.js?v=20261222-global-menu-language",
 "../record-text-limits.js?v=obras-20261211","../quantity-input.js?v=20261218-191600",
 "../movement-time.js?v=obras-20261211",
 "../inventory-reference.js?v=20261218-070535",
 "../asset-record-rules.js?v=20261220-142948",
 "../asset-field-compat.js?v=obras-20261211",
 "../asset-search.js?v=20261216-033740",
 "../spare-groups.js?v=20261221-190204",
 "../plaza/spare-picker.js?v=20261221-190204",
 "../date-calendar.js?v=20261217-234723",
 "../consumption-query-v2.js?v=obras-20261211",
 "../desmin/app.js?v=20261221-190204",
 "../produccion/warehouse-store.js?v=20261220-142948",
 "../produccion/warehouse.js?v=20261221-190204",
 "../produccion/install-ui.js?v=20261217-065314"
];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await cache.addAll(files.map(file=>new Request(file,{cache:'reload'})));

})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith('sk-obras-shell-')&&key!==CACHE).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  const key=request.mode==='navigate'?'./index.html':request;
  try{
   const response=await fetch(request,{cache:'no-cache'});
   if(response.ok)return response;
   return await cache.match(key)||response;
  }catch{
   return await cache.match(key)||Response.error();
  }
 })());
});

