const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {randomUUID,createHmac}=require('node:crypto');
const source=readFileSync(require('node:path').join(__dirname,'../backend/apps-script/Code.gs'),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const initial=()=>({schema:6,updatedAt:'2026-01-01T00:00:00Z',personal:[{id:'p1',cargo:'Supervisor'}],inventoryStock:[{id:'s1',quantity:10}],inventoryCriteria:[{id:'item1',name:'Guantes'},{id:'SYSTEM-FORM-OPTIONS-V1',recordType:'formOptions',deleted:true,active:false,createdAt:'2026-01-01T00:00:00Z',options:{'personal.role':['Supervisor','Técnico de mina'],'personal.company':['SK 3.7'],'inventory.unit':['Unidad']}}]});
function service(seed=initial()){
 let cloud=clone(seed),writes=0,locked=false;
 cloud.personal??=[{id:'p1'}];cloud.personal[0].documento='111';
 const cache=new Map(),users=[{username:'ana',role:'assistant'},{username:'luis',role:'assistant'},{id:'owner1',username:'admin',role:'owner'},{username:'delegado',role:'admin'}];
 const context=vm.createContext({console,PropertiesService:{getScriptProperties:()=>({getProperty:key=>key==='SK_AUTH_SECRET'?'test-secret':'test-key'})},Utilities:{getUuid:randomUUID,base64EncodeWebSafe:value=>Buffer.from(value).toString('base64url'),base64DecodeWebSafe:value=>Buffer.from(value,'base64url'),newBlob:value=>({getDataAsString:()=>Buffer.from(value).toString()}),computeHmacSha256Signature:(value,key)=>createHmac('sha256',key).update(value).digest()},CacheService:{getScriptCache:()=>({get:key=>cache.get(key)||null,put:(key,value)=>cache.set(key,value),remove:key=>cache.delete(key)})},LockService:{getScriptLock:()=>({waitLock:()=>{assert.equal(locked,false);locked=true},releaseLock:()=>{locked=false}})}});
 vm.runInContext(source,context);
 context.adminUsers_=()=>users;
 context.entryPrincipal_=()=>({ownerId:'owner1',document:'111',personId:'p1',revision:'vigente'});
 context.findFile_=()=> 'central';context.readFile_=()=>clone(cloud);context.writeFile_=(_,value)=>{assert.equal(locked,true);cloud=clone(value);writes++};context.json_=clone;
 const token=(username='ana',role=users.find(user=>user.username===username)?.role||'assistant',expires=Date.now()+60000)=>{if(username==='admin')return context.entrySeal_({type:'session',kind:'principal',scope:'admin',document:'111',binding:'vigente',expiresAt:expires});const payload=[username,role,expires].join('|');return Buffer.from(payload).toString('base64url')+'.'+context.sign_(payload)};
 const post=(body,authToken=token())=>context.doPost({postData:{contents:JSON.stringify({token:authToken,...body})}});
 return{post,token,cache,users,cloud:()=>clone(cloud),writes:()=>writes};
}
const search=(s,query,token=s.token('admin'))=>s.post({action:'adminCargoSearch',query},token);
const add=(s,searchToken,extra={},token=s.token('admin'))=>s.post({action:'adminCargoAdd',searchToken,...extra},token);
test('buscar primero: vacío, cargo existente, tildes y espacios no habilitan altas',()=>{
 const s=service();
 for(const query of ['', '   ', 'a'.repeat(121)])assert.equal(search(s,query).ok,false);
 for(const query of ['TECNICO  DE MINA','  técnico ', 'supervisor']){const result=search(s,query);assert.equal(result.ok,true);assert.ok(result.matches.length);assert.equal(result.searchToken,'')}
 assert.equal(add(s,'').ok,false);assert.equal(add(s,randomUUID()).ok,false);assert.equal(s.writes(),0);
});
test('solo agrega el nombre buscado y conserva cargos, otros catálogos y registros',()=>{
 const s=service(),before=s.cloud(),result=search(s,'  Electricista  industrial  ');
 assert.equal(result.matches.length,0);assert.ok(result.searchToken);
 const saved=add(s,result.searchToken,{value:'Cargo manipulado',options:{'personal.company':[]},deleted:true});
 assert.equal(saved.ok,true);assert.equal(saved.value,'Electricista industrial');
 const expected=clone(before),record=expected.inventoryCriteria[1];
 record.options['personal.role'].push('Electricista industrial');record.updatedAt=saved.record.updatedAt;record.syncState='synced';expected.updatedAt=saved.record.updatedAt;
 assert.deepEqual(s.cloud(),expected);assert.equal(add(s,result.searchToken).ok,false);assert.equal(s.writes(),1);
});
test('la autorización de búsqueda pertenece al usuario y puede vencer',()=>{
 const s=service(),ticket=search(s,'Mecánico').searchToken;
 assert.equal(add(s,ticket,{},s.token('luis')).ok,false);s.cache.clear();assert.equal(add(s,ticket).ok,false);assert.equal(s.writes(),0);
});
test('el maestro no puede agregar duplicados tras búsquedas simultáneas',()=>{
 const s=service(),first=search(s,'Mecánico').searchToken,second=search(s,'MECANICO').searchToken;
 assert.equal(add(s,first).ok,true);assert.equal(add(s,second).ok,false);assert.equal(s.writes(),1);
});
test('sesión inválida, vencida, revocada o de Plaza no puede consultar ni agregar',()=>{
 const s=service(),ticket=search(s,'Mecánico').searchToken;
 for(const token of ['',s.token('ana'),s.token('delegado'),s.token('ana','assistant',1),s.token('ana','owner'),s.token('ana','plaza_operator')]){
  assert.equal(search(s,'Mecánico',token).ok,false);assert.equal(add(s,ticket,{},token).ok,false);
 }
 s.users.find(user=>user.username==='admin').enabled=false;assert.equal(add(s,ticket).ok,false);assert.equal(s.writes(),0);
});
test('la sincronización del auxiliar y del administrador delegado bloquea editar, eliminar o agregar catálogos completos',()=>{
 for(const mutation of [row=>{row.options['personal.role']=[]},row=>{row.options['personal.role'][0]='Cambio'},row=>{row.options['personal.role'].push('Otro')},row=>{row.options['personal.company'].push('Otra')}]){
  const s=service(),row=s.cloud().inventoryCriteria[1];mutation(row);row.syncState='pending';
  for(const name of ['ana','delegado'])assert.equal(s.post({action:'sync',data:{inventoryCriteria:[row]}},s.token(name)).ok,false);assert.equal(s.writes(),0);
 }
});
test('el maestro conserva la modificación de todos los catálogos',()=>{
 const s=service(),row=s.cloud().inventoryCriteria[1];row.options['personal.company'].push('Otra');row.options['personal.role']=[];row.syncState='pending';row.updatedAt=new Date().toISOString();
 assert.equal(s.post({action:'sync',data:{inventoryCriteria:[row]}},s.token('admin')).ok,true);assert.deepEqual(s.cloud().inventoryCriteria[1].options,row.options);
});
test('catálogo ausente: conserva los cargos predeterminados y agrega el nuevo',()=>{
 const s=service({inventoryCriteria:[{id:'item1',name:'Guantes'}]});assert.equal(search(s,'Supervisor').searchToken,'');
 const saved=add(s,search(s,'Mecánico').searchToken);assert.equal(saved.ok,true);assert.equal(saved.record.options['personal.role'].length,7);assert.equal(s.cloud().inventoryCriteria.length,2);
});


test('sincronizar motivos personalizados conserva los demás campos y el motivo del acta histórica',()=>{
 const seed=initial();
 seed.actas=[{id:'a1',tipo:'ACTA',consecutivo:1,motivo:'Visita'}];
 const s=service(seed),row=s.cloud().inventoryCriteria[1];
 row.options['acta.motive']=['Inspección'];row.syncState='pending';row.updatedAt=new Date().toISOString();
 const edit={action:'sync',data:{inventoryCriteria:[row]}};
 assert.equal(s.post(edit).ok,false);
 assert.equal(s.post(edit,s.token('admin')).ok,true);
 assert.deepEqual(s.cloud().inventoryCriteria[1].options,row.options);
 assert.equal(s.cloud().actas[0].motivo,'Visita');
});
