const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'../backend/apps-script/Code.gs'),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const actor={username:'maestro',role:'owner'};
function setup(){
 let data={updatedAt:'2026-12-01T12:00:00.000Z',assets:[{id:'asset',estado:'Operativo/a'}]},held=false,writes=0,fail='';
 const lock={waitLock(){assert.equal(held,false);held=true},hasLock:()=>held,releaseLock(){assert.equal(held,true);held=false}};
 const api=vm.createContext({Date,console,LockService:{getScriptLock:()=>lock},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}});
 vm.runInContext(source,api);
 Object.assign(api,{json_:clone,findFile_:()=> 'central',readFile_:()=>clone(data),writeFile_:(_,next)=>{
  assert.equal(held,true);
  if(fail==='before')throw Error('Drive no disponible');
  data=clone(next);writes++;
  if(fail==='after')throw Error('Respuesta perdida');
 },adminUsers_:()=>[actor],verifyAdminToken_:token=>{
  if(!['owner','admin','assistant'].includes(token))throw Error('Sesión no válida');
  return {username:token,role:token};
 }});
 return {api,get data(){return clone(data)},get writes(){return writes},get held(){return held},fail:value=>{fail=value},call:(q,auth=actor)=>api.adminFormats_(q,auth),route:q=>api.doPost({postData:{contents:JSON.stringify(q)}})};
}
const create=(extra={})=>({action:'adminFormatsSaveV1',id:'FMT-'+randomUUID(),operationId:'FMTOP-'+randomUUID(),baseRevision:'',name:'Entrega de herramientas',url:'https://docs.google.com/document/d/formato/view?usp=sharing',...extra});
const change=(row,extra={})=>create({id:row.id,baseRevision:row.updatedAt,name:row.name,url:row.url,...extra});

test('todas las sesiones de SK Web consultan; sin sesión no hay acceso',()=>{
 const s=setup();s.call(create());
 for(const token of ['owner','admin','assistant']){
  const result=s.route({action:'adminFormatsListV1',token});
  assert.equal(result.ok,true);assert.equal(result.formats.length,1);
  assert.deepEqual(Object.keys(result.formats[0]).sort(),['createdAt','id','name','updatedAt','url']);
 }
 for(const token of ['',null,'production','invalid']){
  const result=s.route({action:'adminFormatsListV1',token,role:'owner'});
  assert.equal(result.ok,false);assert.match(result.error,/Sesión/);
 }
});

test('solo el maestro crea, modifica y retira aunque el cuerpo falsifique el rol',()=>{
 const s=setup(),saved=s.call(create()).formats[0];
 for(const token of ['admin','assistant']){
  for(const q of [create(),change(saved),change(saved,{action:'adminFormatsDeleteV1'})]){
   const result=s.route({...q,token,role:'owner'});
   assert.equal(result.ok,false);assert.match(result.error,/maestro/);
  }
 }
 assert.equal(s.writes,1);
});

test('creación y modificación mantienen otras colecciones y devuelven datos confirmados',()=>{
 const s=setup(),q=create({name:'  Entrega   de herramientas  '});
 const first=s.call(q).formats[0];assert.equal(first.name,'Entrega de herramientas');
 const second=s.call(change(first,{name:'Acta de entrega',url:'https://example.org/formato.pdf'})).formats[0];
 assert.equal(second.id,first.id);assert.equal(second.createdAt,first.createdAt);
 assert.notEqual(second.updatedAt,first.updatedAt);assert.equal(second.url,'https://example.org/formato.pdf');
 assert.deepEqual(s.data.assets,[{id:'asset',estado:'Operativo/a'}]);assert.equal(s.held,false);
});

test('reintento después de perder la respuesta no duplica ni vuelve a escribir',()=>{
 const s=setup(),q=create();s.fail('after');
 assert.throws(()=>s.call(q),/Respuesta perdida/);assert.equal(s.held,false);
 s.fail('');const retry=s.call(q);assert.equal(retry.status,'already-applied');
 assert.equal(retry.formats.length,1);assert.equal(s.writes,1);
 assert.throws(()=>s.call({...q,name:'Otro formato'}),/identificador/);
});

test('fallo de escritura conserva la base y permite repetir la misma operación',()=>{
 const s=setup(),q=create(),before=s.data;s.fail('before');
 assert.throws(()=>s.call(q),/Drive/);assert.deepEqual(s.data,before);assert.equal(s.held,false);
 s.fail('');assert.equal(s.call(q).status,'accepted');assert.equal(s.writes,1);
});

test('una edición concurrente rechaza el borrador antiguo sin pisar el cambio confirmado',()=>{
 const s=setup(),old=s.call(create()).formats[0];
 const latest=s.call(change(old,{name:'Última versión'})).formats[0];
 assert.throws(()=>s.call(change(old,{name:'Borrador antiguo'})),/otro dispositivo/);
 assert.throws(()=>s.call(change(old,{action:'adminFormatsDeleteV1'})),/otro dispositivo/);
 assert.equal(s.data.documentFormats[0].name,latest.name);assert.equal(s.writes,2);
});

test('retirar es lógico, idempotente y no permite resucitar con una copia vieja',()=>{
 const s=setup(),old=s.call(create()).formats[0],q=change(old,{action:'adminFormatsDeleteV1'});
 assert.deepEqual(s.call(q).formats,[]);assert.equal(s.data.documentFormats[0].deleted,true);
 assert.equal(s.call(q).status,'already-applied');assert.equal(s.writes,2);
 assert.throws(()=>s.call(change(old)),/retirado/);
 assert.throws(()=>s.call(create({id:old.id})),/retirado/);
});

test('nombres duplicados se comparan sin mayúsculas, tildes o espacios sobrantes',()=>{
 const s=setup();s.call(create({name:'Inspección de equipo'}));
 assert.throws(()=>s.call(create({name:'  INSPECCION   DE EQUIPO  '})),/Ya existe/);
 assert.equal(s.writes,1);
});

test('solo admite enlaces web y exige campos, identificadores y revisión válidos',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,test','file:///C:/formato.pdf','https://usuario:clave@example.org/doc','https://example.org/ a','https://example.org/\\evil','https://example.org/"onclick','https://example.org/<script>','', 'https://example.org/'+ 'a'.repeat(2050)]){
  const s=setup();assert.throws(()=>s.call(create({url})),/enlace/);assert.equal(s.writes,0);
 }
 for(const extra of [{name:''},{name:'x'.repeat(151)},{id:'x'},{operationId:'x'},{baseRevision:null}]){
  const s=setup();assert.throws(()=>s.call(create(extra)));assert.equal(s.writes,0);
 }
 const s=setup();assert.equal(s.call(create({url:'http://example.org/formato.pdf'})).formats.length,1);
});

test('la sincronización general no puede introducir, editar ni borrar formatos',()=>{
 const s=setup(),row=s.call(create()).formats[0],forged={...row,name:'Cambio sin permiso',deleted:true};
 const saved=s.api.merge_(s.data,{documentFormats:[forged]});
 assert.deepEqual(clone(saved.documentFormats),s.data.documentFormats);
 const empty=s.api.merge_({assets:[]},{documentFormats:[forged]});
 assert.equal(Object.hasOwn(empty,'documentFormats'),false);
});
