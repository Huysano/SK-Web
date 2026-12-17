const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const root=new URL('https://example.test/SK-Web/');
const read=path=>fs.readFileSync(path,'utf8');
const apps=[
  ['','SK WEB ADMIN','username','password'],
  ['plaza/','PLAZA BLENDING','document','pin'],
  ['produccion/','PRODUCCIÓN','document','password'],
  ['desmin/','DESMIN','document','password'],
  ['selectivos/','SELECTIVOS','document','password'],
  ['obras-civiles/','SOSTENIMIENTO','document','password'],
  ['frentes/','LABOR','identity','password']
];
for(const [dir,name,user,password] of apps)test(name+' conserva sus credenciales y puede cargar los logos sin red',()=>{
  const scope=new URL(dir,root).href;
  const html=read(dir+'index.html');
  const card=dir?html.match(/<section [^>]*skLoginCard[^>]*>([\s\S]*?)<\/section>/)[1]:read('admin-auth.js');
  const title='<h1>'+name+'</h1>';
  assert.ok(card.includes(title)&&card.indexOf(title)<card.indexOf('<img '),'El nombre debe estar encima del logo');
  assert.doesNotMatch(card,/Bodega · SK 3\.7/);
  assert.ok(card.includes('name="'+user+'"'));
  assert.ok(card.includes('name="'+password+'"'));
  assert.match(card,/autocomplete="current-password"/);
  assert.doesNotMatch(card,/id="adminLogin"|<button[^>]*>ADMIN<\/button>/);
  const username=card.match(/<input [^>]*autocomplete="username"[^>]*>/)[0];
  assert.doesNotMatch(username,/\b(?:readonly|disabled)\b|type="number"|inputmode="numeric"/i);
  const worker=read(dir+'sw.js');
  const resources=vm.runInNewContext(worker+';typeof files!=="undefined"?files:typeof CORE!=="undefined"?CORE:shell',
    {URL,self:{registration:{scope},addEventListener(){}}});
  const precached=new Set(resources.map(entry=>new URL(entry,scope).href));
  const style=new URL(html.match(/href="([^"]*login\.css\?v=[^"]+)"/)[1],scope);
  const mark=new URL(card.match(/<img [^>]*src="([^"]+)"/)[1],scope);
  const icon=fs.readFileSync(mark.pathname.slice(root.pathname.length));
  if(mark.pathname.endsWith('.svg')){
    assert.match(icon.toString(),/<svg [^>]*viewBox=/);
    assert.doesNotMatch(icon.toString(),/<image\b/i,'El logo debe ser vectorial');
  }else{
    assert.equal(icon.toString('ascii',1,4),'PNG');
    assert.ok(icon.readUInt32BE(16)>=512&&icon.readUInt32BE(20)>=512,'El logo de ingreso debe medir al menos 512 × 512');
  }
  const logos=[...read('login.css').matchAll(/url\("([^"]+)"\)/g)].map(m=>new URL(m[1],style));
  assert.match(card,/class="skLoginHero/);
  assert.ok(logos.some(url=>url.pathname.endsWith('/branding/armadillo-inicio.webp')));
  assert.equal(new Set(logos.map(url=>url.href)).size,3);
  if(!dir){
    const brands=[...card.matchAll(/<img class="adminBrand\w+" src="([^"]+)"[^>]+alt="([^"]+)"/g)];
    assert.deepEqual(brands.map(match=>match[2]),['Asociación Minera SK 3.7','DESMIN']);
    for(const [,src] of brands)assert.ok(precached.has(new URL(src,scope).href),src);
    const art=card.match(/<img class="adminVetaArt" src="([^"]+)"/)[1];
    assert.ok(precached.has(new URL(art,scope).href)&&fs.existsSync(art),'La veta debe estar disponible sin conexión');
  }
  for(const url of [style,mark,...logos]){
    assert.ok(precached.has(url.href),url.href);
    assert.ok(fs.existsSync(url.pathname.slice(root.pathname.length)),url.pathname);
  }
});
