const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'../backend/apps-script/Code.gs'),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const bytes=value=>typeof value==='string'?Buffer.from(value):Buffer.from(value||[]);

function setup(){
 let book={schema:6,updatedAt:'2026-12-01T12:00:00Z',personal:[{id:'person',documento:'111',nombre:'Persona ficticia',active:true}],
  inventoryCriteria:[{id:'SYSTEM-FORM-OPTIONS-V1',options:{'personal.role':['Operador minero']}}],
  documentFormats:[{id:'FMT-fixture0000000001',name:'Formato ficticio',url:'https://example.invalid/formato',createdAt:'2026-12-01T12:00:00Z',updatedAt:'2026-12-01T12:00:00Z'}]};
 let users=['owner','admin','assistant'].map(role=>({id:role,username:role,name:role,role,enabled:true,personId:'person',document:'111'}));
 let principal={ownerId:'owner',personId:'person',document:'111',revision:'binding-1'},held=false,reads=[],writes=0,bridgeReads=[],raw=null,onLock=()=>{};
 const props=new Map([['SK_AUTH_SECRET','fixture-secret'],['SK_SYNC_KEY','fixture-sync-key']]),cache=new Map();
 const lock={waitLock(){assert.equal(held,false);held=true;onLock()},hasLock:()=>held,releaseLock(){assert.equal(held,true);held=false}};
 const api=vm.createContext({Date,console,LockService:{getScriptLock:()=>lock},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key)||null})},
  CacheService:{getScriptCache:()=>({put:(key,value)=>cache.set(key,value),get:key=>cache.get(key)||null,remove:key=>cache.delete(key)})},
  Utilities:{base64EncodeWebSafe:value=>bytes(value).toString('base64url'),base64DecodeWebSafe:value=>Array.from(Buffer.from(value,'base64url')),
   computeHmacSha256Signature:(payload,key)=>Array.from(crypto.createHmac('sha256',key).update(payload).digest()),
   newBlob:value=>({getDataAsString:()=>bytes(value).toString('utf8'),getBytes:()=>Array.from(bytes(value))}),getUuid:crypto.randomUUID},
  DriveApp:{getFileById:id=>({getBlob:()=>({getDataAsString:()=>{assert.equal(id,'central');reads.push({held,version:book.updatedAt});return raw??JSON.stringify(book)}}),
   setContent:value=>{assert.equal(id,'central');assert.equal(held,true);book=JSON.parse(value);writes++}})}
 });
 vm.runInContext(source,api);
 Object.assign(api,{findFile_:()=> 'central',adminUsers_:()=>clone(users),entryPrincipal_:()=>principal&&clone(principal),json_:clone,
  productionRecoverBridge_:(id,data,currentLock)=>{assert.equal(currentLock.hasLock(),true);bridgeReads.push(data.updatedAt);return data}});
 const token=(kind='assistant',scope='admin')=>kind==='sk2'?api.entrySeal_({type:'session',kind:'principal',scope,document:'111',binding:'binding-1',expiresAt:Date.now()+3600000}):
  (()=>{const payload=[kind,kind,Date.now()+3600000].join('|');return Buffer.from(payload).toString('base64url')+'.'+api.sign_(payload)})();
 const route=q=>api.doPost({postData:{contents:typeof q==='string'?q:JSON.stringify(q)}});
 return {api,token,route,lock,get book(){return book},get users(){return users},get principal(){return principal},get reads(){return reads},get writes(){return writes},get bridgeReads(){return bridgeReads},
  resetReads:()=>{reads=[];bridgeReads=[]},raw:value=>{raw=value},onLock:callback=>{onLock=callback},
  context:()=>vm.runInContext('typeof adminReadContext_ === "undefined" ? null : adminReadContext_',api)};
}
const list=token=>({action:'adminFormatsListV1',token});
const search=token=>({action:'adminCargoSearch',query:'Operador',token});
const save=token=>({action:'adminFormatsSaveV1',token,id:'FMT-newfixture00000001',operationId:'FMTOP-operation0000001',baseRevision:'',name:'Nuevo formato ficticio',url:'https://example.invalid/nuevo'});

test('lista de formatos y búsqueda de cargos leen el contenido central una sola vez por petición autenticada',()=>{
 for(const kind of ['owner','admin','assistant','sk2'])for(const request of [list,search]){
  const s=setup(),result=s.route(request(s.token(kind)));
  const permitted=request===list||kind==='sk2';
  assert.equal(result.ok,permitted,kind);if(!permitted)assert.match(result.error,/administrador maestro/);
  assert.equal(s.reads.length,1,kind+' '+request.name);
  assert.equal(s.reads[0].held,false);assert.equal(s.context(),null);assert.equal(s.writes,0);assert.equal(s.bridgeReads.length,0);
 }
});

test('la petición siguiente comprueba Personal de nuevo y rechaza inactivos o eliminados sin conservar autorización positiva',()=>{
 for(const kind of ['owner','admin','assistant','sk2'])for(const mutation of [{active:false},{deleted:true}]){
  const s=setup(),token=s.token(kind);assert.equal(s.route(list(token)).ok,true);
  Object.assign(s.book.personal[0],mutation);s.resetReads();
  const result=s.route(list(token));assert.equal(result.ok,false,kind+' '+JSON.stringify(mutation));
  assert.match(result.error,/acceso|cuenta principal/i);assert.equal(result.formats,undefined);
  assert.equal(s.reads.length,1);assert.equal(s.context(),null);assert.equal(s.writes,0);
 }
});

test('también revalida cuenta, rol, vínculo principal y ámbito firmado entre peticiones',()=>{
 for(const kind of ['assistant','sk2']){
  const s=setup(),token=s.token(kind);assert.equal(s.route(list(token)).ok,true);
  s.users.find(user=>user.username===(kind==='sk2'?'owner':'assistant')).enabled=false;
  const disabled=s.route(list(token));assert.equal(disabled.ok,false);assert.equal(s.context(),null);
 }
 const role=setup(),roleToken=role.token('assistant');assert.equal(role.route(list(roleToken)).ok,true);
 role.users.find(user=>user.username==='assistant').role='admin';assert.equal(role.route(list(roleToken)).ok,false);
 const binding=setup(),bindingToken=binding.token('sk2');assert.equal(binding.route(list(bindingToken)).ok,true);
 binding.principal.revision='binding-2';assert.equal(binding.route(list(bindingToken)).ok,false);
 for(const scope of ['production','plaza','obras']){
  const s=setup(),result=s.route(list(s.token('sk2',scope)));assert.equal(result.ok,false);assert.match(result.error,/otra aplicación/);
  assert.equal(s.reads.length,0);assert.equal(s.context(),null);
 }
});

test('firma inválida, sesión vencida y rol falsificado no aprovechan el contexto de lectura',()=>{
 const s=setup(),token=s.token('assistant');
 for(const invalid of ['',token+'.extra',token.slice(0,-3)+'bad']){
  const result=s.route({...list(invalid),role:'owner'});assert.equal(result.ok,false);assert.equal(s.context(),null);
 }
 assert.equal(s.reads.length,0);
 const payload=['assistant','assistant',Date.now()-1000].join('|'),expired=Buffer.from(payload).toString('base64url')+'.'+s.api.sign_(payload);
 assert.equal(s.route(list(expired)).ok,false);assert.equal(s.reads.length,0);
 for(const role of ['admin','assistant']){
  const result=s.route({...save(s.token(role)),role:'owner'});assert.equal(result.ok,false);assert.match(result.error,/administrador maestro/);
 }
 assert.equal(s.writes,0);assert.equal(s.context(),null);
});

test('se descarta el contexto en respuesta correcta, parseo fallido y excepción después de autenticar',()=>{
 const s=setup(),token=s.token('assistant');assert.equal(s.route(list(token)).ok,true);assert.equal(s.context(),null);
 assert.equal(s.route('{').ok,false);assert.equal(s.context(),null);
 assert.equal(s.route({...search(token),query:''}).ok,false);assert.equal(s.context(),null);
 s.book.personal[0].active=false;s.resetReads();
 assert.equal(s.route(list(token)).ok,false);assert.equal(s.reads.length,1);assert.equal(s.context(),null);
 const damaged=setup(),damagedToken=damaged.token('sk2');damaged.raw('{');
 assert.equal(damaged.route(list(damagedToken)).ok,false);assert.equal(damaged.context(),null);
 damaged.raw(null);damaged.book.documentFormats[0].name='Leído después del fallo';damaged.resetReads();
 const retry=damaged.route(list(damagedToken));assert.equal(retry.ok,true);assert.equal(retry.formats[0].name,'Leído después del fallo');assert.equal(damaged.reads.length,1);
});

test('una lectura con lock invalida el snapshot consultivo, lee Drive nuevo y no revive la copia previa después',()=>{
 const s=setup(),token=s.token('sk2');
 // Sonda de un lector que llegase a usar un lock durante una consulta: usa el mismo doPost y readFile_ reales.
 s.api.adminFormats_=()=>{
  const before=s.api.readFile_('central');assert.equal(before.updatedAt,'2026-12-01T12:00:00Z');
  s.onLock(()=>{s.book.updatedAt='2026-12-02T12:00:00Z'});s.lock.waitLock();
  try{const locked=s.api.readFile_('central',s.lock);assert.equal(locked.updatedAt,'2026-12-02T12:00:00Z');}
  finally{s.lock.releaseLock()}
  s.book.updatedAt='2026-12-03T12:00:00Z';const after=s.api.readFile_('central');
  return {ok:true,updatedAt:after.updatedAt};
 };
 const result=s.route(list(token));assert.equal(result.ok,true);assert.equal(result.updatedAt,'2026-12-03T12:00:00Z');
 assert.deepEqual(s.reads.map(row=>row.held),[false,true,false]);
 assert.ok(s.bridgeReads.length>0);assert.ok(s.bridgeReads.every(value=>value==='2026-12-02T12:00:00Z'));
 assert.equal(s.context(),null);
});

test('las escrituras mantienen lectura de autenticación y lectura fresca bajo lock, preservando cambios concurrentes',()=>{
 for(const kind of ['owner','sk2']){
  const s=setup(),token=s.token(kind);assert.equal(s.route(list(token)).ok,true);s.resetReads();
  s.onLock(()=>{s.book.updatedAt='2026-12-02T12:00:00Z';s.book.concurrentChange='Conservar'});
  const result=s.route(save(token));assert.equal(result.ok,true,kind);assert.equal(s.writes,1);
  assert.deepEqual(s.reads.map(row=>row.held),[false,true]);assert.equal(s.book.concurrentChange,'Conservar');
  assert.ok(s.bridgeReads.every(value=>value==='2026-12-02T12:00:00Z'));assert.equal(s.context(),null);
 }
});

test('quién soy y las llamadas fuera de doPost conservan su lectura normal sin caché residual',()=>{
 for(const kind of ['assistant','sk2']){
  const s=setup(),token=s.token(kind),result=s.route({action:'adminWhoAmI',token});
  assert.equal(result.ok,true);assert.equal(result.user.role,kind==='sk2'?'owner':'assistant');assert.equal(s.reads.length,1);
  s.resetReads();s.api.verifyAdminToken_(token);assert.equal(s.reads.length,1);
  s.book.personal[0].deleted=true;assert.throws(()=>s.api.verifyAdminToken_(token),/acceso|cuenta principal/i);
  assert.equal(s.reads.length,2);assert.equal(s.context(),null);
 }
});
