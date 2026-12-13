const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync('backend/apps-script/Code.gs','utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
function runtime(){
 const properties=new Map([['SK_AUTH_SECRET','secret'],['SK_AUTH_SALT','salt']]);
 let held=false,writes=0,locks=0;
 const lock={hasLock:()=>held,waitLock(){assert.equal(held,false);held=true;locks++},releaseLock(){assert.equal(held,true);held=false}};
 const cloud={updatedAt:'2026-12-01T00:00:00.000Z',personal:[],assets:[],inventoryStock:[],inventoryCriteria:[]};
 const c=vm.createContext({console,Date,LockService:{getScriptLock:()=>lock},Utilities:{
  getUuid:crypto.randomUUID,DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
  computeDigest:(algorithm,value)=>Array.from(crypto.createHash(algorithm).update(value).digest()),
  computeHmacSha256Signature:(value,key)=>crypto.createHmac('sha256',key).update(value).digest(),
  base64EncodeWebSafe:value=>Buffer.from(value).toString('base64url'),base64DecodeWebSafe:value=>Buffer.from(value,'base64url'),newBlob:value=>({getDataAsString:()=>Buffer.from(value).toString()})
 },PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties.get(key)||null,setProperty:(key,value)=>properties.set(key,value),getProperties:()=>Object.fromEntries(properties),deleteProperty:key=>properties.delete(key)})},
 DriveApp:{getFileById:()=>({getBlob:()=>({getDataAsString:()=>JSON.stringify(cloud)})})}});
 vm.runInContext(source,c);
 const readFile=c.readFile_;
 c.json_=clone;c.findFile_=()=> 'central';c.readFile_=()=>clone(cloud);c.writeFile_=(_,next)=>{assert.equal(held,true);Object.assign(cloud,clone(next));writes++};
 c.presenceLogin_=(_,result)=>result;
 const person={id:'person',documento:'1234',primerNombre:'Persona',segundoNombre:'',primerApellido:'Prueba',segundoApellido:'',nombre:'Persona Prueba',empresa:'SK 3.7',area:'Producción',cargo:'Operador',telefono:'',registeredBy:'original',plazaEnabled:true,plazaRole:'operator',pinHash:c.hashPin_('1234','password1')};
 cloud.personal.push(person);
 c.saveAdminUsers_([{id:'account',personId:'person',document:'1234',username:'1234',name:person.nombre,role:'admin',enabled:true,passwordHash:c.hashPin_('1234','password1')}]);
 c.productionAccess_=document=>document==='1234'?{document,personId:'person',revision:'revision',role:'admin',passwordHash:c.hashPin_('1234','password1')}:null;
 return {c,cloud,person,properties,lock,readFile,writes:()=>writes,locks:()=>locks};
}
test('las lecturas sin bloqueo adquirido no ejecutan recuperaciones ni escrituras',()=>{
 const r=runtime();let recovered=0;r.c.productionRecoverBridge_=()=>{recovered++;throw Error('No debe recuperar')};
 for(const lock of [undefined,null,{}, {hasLock:()=>false}])assert.equal(r.readFile('central',lock).personal[0].id,'person');
 assert.equal(recovered,0);assert.equal(r.writes(),0);assert.equal(r.locks(),0);
});
test('la lectura con bloqueo recupera Producción y cada bodega antes de devolver datos',()=>{
 const r=runtime(),targets=[];r.lock.waitLock();
 r.c.productionRecoverBridge_=(id,data,lock,target)=>{assert.equal(lock.hasLock(),true);targets.push(target?.id||'production');return {...data,recovered:(data.recovered||0)+1}};
 const result=r.readFile('central',r.lock);r.lock.releaseLock();
 assert.deepEqual(targets,['production','desmin','obras','selectivos']);assert.equal(result.recovered,4);
});
test('un objeto de bloqueo sin adquirir no autoriza la recuperación del puente',()=>{
 const r=runtime();r.properties.set('SK_PRODUCTION_BRIDGE','pending');
 const bridgeKey=vm.runInContext('PROD_.bridge',r.c);r.properties.set(bridgeKey,'pending');
 r.c.productionDataFile_=()=>{assert.equal(r.lock.hasLock(),true);return null};
 r.c.productionRecoverBridge_('central',clone(r.cloud),{hasLock:()=>false});
 assert.equal(r.locks(),1);assert.equal(r.lock.hasLock(),false);assert.equal(r.properties.has(bridgeKey),false);
});
test('un bodeguero crea colaboradores sin conceder acceso ni editar fichas existentes',()=>{
 const r=runtime();r.c.verifyToken_=()=>({document:'1234',role:'plaza_operator'});
 const input={...r.person,id:'local-new',documento:'5678',primerNombre:'Nueva',nombre:'Nueva Prueba',pinHash:'forged',plazaEnabled:true,plazaRole:'admin',active:true};
 const created=r.c.plazaCollaborator_({token:'test',collaborator:input});
 assert.equal(created.ok,true);const person=r.cloud.personal.find(row=>row.documento==='5678');
 assert.equal(person.pinHash,undefined);assert.equal(person.plazaEnabled,undefined);assert.equal(person.active,undefined);
 const writes=r.writes();
 assert.equal(r.c.plazaCollaborator_({token:'test',update:true,collaborator:person}).ok,true);assert.equal(r.writes(),writes);
 assert.throws(()=>r.c.plazaCollaborator_({token:'test',update:true,collaborator:{...person,area:'Seguridad física'}}),/no permite modificar/);
 assert.throws(()=>r.c.plazaCollaborator_({token:'test',update:true,collaborator:{...r.person,telefono:'999'}}),/no permite modificar/);
 assert.equal(r.writes(),writes);assert.equal(r.cloud.personal.find(row=>row.documento==='5678').area,'Producción');
});
for(const role of ['plaza_assistant','plaza_supervisor','plaza_admin'])test(role+' edita datos del colaborador y conserva los campos de acceso',()=>{
 const r=runtime();r.c.verifyToken_=()=>({document:'5678',role});
 r.c.plazaCollaborator_({token:'test',update:true,collaborator:{...r.person,telefono:'999',pinHash:'forged',plazaEnabled:false,plazaRole:'admin',active:false,registeredBy:'forged'}});
 const saved=r.cloud.personal[0];assert.equal(saved.telefono,'999');assert.equal(saved.pinHash,r.person.pinHash);
 assert.equal(saved.plazaEnabled,true);assert.equal(saved.plazaRole,'operator');assert.equal(saved.active,undefined);assert.equal(saved.registeredBy,'original');
});
test('inactivar Personal revoca el acceso Admin nuevo y una sesión ya emitida',()=>{
 const r=runtime(),session=r.c.adminLogin_({username:'1234',password:'password1'});
 assert.equal(r.c.verifyAdminToken_(session.token).role,'admin');r.person.active=false;
 assert.throws(()=>r.c.adminLogin_({username:'1234',password:'password1'}),/no tiene acceso/);
 assert.throws(()=>r.c.verifyAdminToken_(session.token),/no tiene acceso/);assert.equal(r.writes(),0);
});
test('el administrador principal sin vínculo histórico sigue pudiendo iniciar sesión',()=>{
 const r=runtime();r.c.saveAdminUsers_([{id:'owner',username:'principal',role:'owner',enabled:true,passwordHash:r.c.hashPin_('principal','password1')}]);
 r.person.active=false;const session=r.c.adminLogin_({username:'principal',password:'password1'});
 assert.equal(r.c.verifyAdminToken_(session.token).role,'owner');
});
test('inactivar Personal bloquea login y sincronización Plaza sin modificar registros',()=>{
 const r=runtime(),session=r.c.plazaLogin_({document:'1234',pin:'password1'});r.person.active=false;
 assert.throws(()=>r.c.plazaLogin_({document:'1234',pin:'password1'}),/no habilitado/);
 assert.throws(()=>r.c.plazaSync_({token:session.token,data:{blendingIncomes:[{id:'pending'}]}}),/no tiene acceso/);
 assert.equal(r.writes(),0);
});
for(const scope of ['production','desmin','obras','selectivos'])test('inactivar Personal bloquea acceso y tokens anteriores en '+scope,()=>{
 const r=runtime(),session=r.c.productionLogin_({document:'1234',password:'password1'},scope);
 assert.equal(r.c.verifyProductionToken_(session.token,r.cloud,scope).document,'1234');r.person.active=false;
 assert.throws(()=>r.c.productionLogin_({document:'1234',password:'password1'},scope),/no disponible/);
 assert.throws(()=>r.c.verifyProductionToken_(session.token,r.cloud,scope),/no tiene acceso/);
 if(scope==='production'){
  assert.throws(()=>r.c.productionSync_({token:session.token,pending:[{id:'pending'}]}),/no tiene acceso/);
  assert.throws(()=>r.c.productionWarehouseSync_({token:session.token,pending:[{id:'pending'}]}),/no tiene acceso/);
 }
 assert.equal(r.writes(),0);
});
