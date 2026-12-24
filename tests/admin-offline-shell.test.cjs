const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const scope='https://example.test/SK-Web/';
const worker=fs.readFileSync('sw.js','utf8');

function fixture({failInstall}={}){
 const events={},files=new Map();
 let available=true,status=200,installed=false;
 const href=value=>new URL(value.url||value,scope).href;
 const basename=value=>new URL(href(value)).pathname.split('/').pop();
 function precache(request){
  const file=basename(request);
  if(file===failInstall)throw Error('Falló '+file);
  files.set(href(request),file);
 }
 const cache={
  async addAll(requests){requests.forEach(precached=>precache(precached))},
  async add(request){precache(request)},
  async put(request,response){files.set(href(request),await response.text())},
  async match(request,options){
   const key=href(request);
   if(files.has(key))return new Response(files.get(key));
   if(options?.ignoreSearch){
    for(const [path,value] of files)if(path.split('?')[0]===key.split('?')[0])return new Response(value);
   }
  }
 };
 const self={registration:{scope},location:new URL('sw.js',scope),skipWaiting(){installed=true},addEventListener(type,handler){events[type]=handler}};
 const caches={async open(){return cache}};
 async function fetch(request){
  if(!available)throw new TypeError('Fallo de conexión');
  return new Response('red '+basename(request),{status});
 }
 vm.runInNewContext(worker,{self,caches,fetch,Response,Request:class{constructor(url){this.url=href(url)}},URL,console});
 function install(){let result;events.install({waitUntil(p){result=p}});return result}
 async function load(path,mode='navigate'){
  const pending=[];let response;
  events.fetch({request:{url:href(path),method:'GET',mode},respondWith(p){response=p},waitUntil(p){pending.push(p)}});
  const result=await response;
  await Promise.all(pending);
  return result;
 }
 return {install,load,offline(){available=false},failRequests(value){status=value},get installed(){return installed}};
}

test('abrir otra página en línea conserva el inicio de SK Web para el siguiente ingreso offline',async()=>{
 const app=fixture();
 await app.install();
 assert.equal(await (await app.load('privacidad.html')).text(),'red privacidad.html');
 app.offline();
 for(const path of ['./','index.html?source=pwa'])assert.equal(await (await app.load(path)).text(),'index.html');
 assert.equal(await (await app.load('privacidad.html')).text(),'red privacidad.html');
});
test('el icono de registro de documentos está disponible sin conexión',async()=>{
 const app=fixture();await app.install();app.offline();
 assert.equal(await (await app.load('icons/registro-documentos.svg','no-cors')).text(),'registro-documentos.svg');
});
test('una respuesta de pasarela sin conexión abre la pantalla y los scripts de ingreso precargados',async()=>{
 const app=fixture();await app.install();app.failRequests(504);
 assert.equal(await (await app.load('index.html?source=pwa')).text(),'index.html');
 for(const file of ['app-entry.js','admin-auth.js'])assert.equal(await (await app.load(file+'?v=actual','script')).text(),file);
});
test('una actualización incompleta del ingreso conserva el worker activo',async()=>{
 for(const file of ['index.html','app-entry.js','admin-auth.js']){
  const app=fixture({failInstall:file});
  await assert.rejects(app.install(),new RegExp('Falló '+file));
  assert.equal(app.installed,false);
 }
});
test('el worker de Web Admin deja la consulta de Análisis fuera de su caché',async()=>{
 const app=fixture();await app.install();
 for(const path of ['analisis/','analisis/index.html','analisis/consulta.js?v=1']){
  assert.equal(await app.load(path),undefined);
 }
});
test('Enlaces incluye el acceso público de Análisis y precarga su QR para mostrarlo sin red',async()=>{
 const dialog=fs.readFileSync('index.html','utf8').split('<dialog id="skLinksDialog"')[1].split('</dialog>')[0];
 const links=[...dialog.matchAll(/<details name="skAppLinks">([\s\S]*?)<\/details>/g)]
  .map(m=>m[1]).filter(panel=>panel.includes('<summary>Análisis de datos</summary>'));
 assert.equal(links.length,1);
 const href=links[0].match(/<a href="([^"]+)"/)[1];
 assert.equal(new URL(href,scope+'index.html?source=pwa').href,scope+'analisis/');
 assert.match(links[0],/data-copy-link aria-label="Copiar enlace de Análisis de datos"/);
 const qr=links[0].match(/<img src="([^"]+)"/)[1];
 assert.equal(qr,'branding/app-links/analisis.svg');
 assert.ok(fs.existsSync(qr));
 const app=fixture();await app.install();app.offline();
 assert.equal(await (await app.load(qr,'no-cors')).text(),'analisis.svg');
});
