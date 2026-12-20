'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm'),crypto=require('node:crypto');
const source=readFileSync(join(__dirname,'../backend/apps-script/Code.gs'),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
function local(){
 const properties=new Map([['SK_AUTH_SECRET','test-secret'],['SK_AUTH_SALT','test-salt']]);
 const users=[
  {id:'master',username:'maestro',role:'owner'},
  {id:'ad',document:'109',username:'cuentaadmin',role:'admin',personId:'p2'},
  {id:'ax',username:'auxiliar',role:'assistant'}
 ];
 const person={id:'p1',documento:'0019',nombre:'Gerencia Prueba',active:true,area:'Dirección'};
 const cloud={personal:[person,{id:'p2',documento:'109',nombre:'Administración Prueba',active:true}]};
 function lock(){
  let held=false;
  return {hasLock:()=>held,waitLock(){assert.equal(held,false);held=true},releaseLock(){assert.equal(held,true);held=false}};
 }
 const script=lock(),user=lock();
 let t=Date.parse('2026-12-20T12:30:00-05:00');
 const props={getProperty:k=>properties.get(k)||null,setProperty:(k,v)=>properties.set(k,v),
  deleteProperty:k=>properties.delete(k),getProperties:()=>Object.fromEntries(properties)};
 const api=vm.createContext({console,Date:class extends Date{static now(){return t}},
  PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>script,getUserLock:()=>user},
  Utilities:{getUuid:crypto.randomUUID,DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
   computeDigest:(algorithm,v)=>Array.from(crypto.createHash(algorithm).update(v).digest()),
   computeHmacSha256Signature:(v,k)=>crypto.createHmac('sha256',k).update(v).digest(),
   base64EncodeWebSafe:v=>Buffer.from(v).toString('base64url'),base64DecodeWebSafe:v=>Buffer.from(v,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}
 });
 vm.runInContext(source,api);
 let writes=0,reads=0;
 Object.assign(api,{json_:clone,findFile_:()=>'demo',readFile_:(id,held)=>{
  if(held?.hasLock())writes++;
  reads++;return clone(cloud);
 },writeFile_:()=>{writes++;assert.fail('La consulta no escribe en Drive.')}});
 for(const u of users)u.passwordHash=api.hashPin_(u.username,'clave-web');
 api.saveAdminUsers_(users);
 const post=(action,params={})=>api.doPost({postData:{contents:JSON.stringify({action,...params})}});
 const admin=username=>post('adminLogin',{username,password:'clave-web'}).token;
 const token=admin('cuentaadmin');
 const invite=(opts={})=>post('accessInvitationCreate',{scope:'analisis',analisisRole:'reader',token,personId:'p1',document:'0019',...opts});
 const accept=(invitation,opts={})=>post('accessInvitationAccept',{invitation,document:'0019',password:'clave-lector',expectedScope:'analisis',...opts});
 const login=(document='0019',password='clave-lector')=>post('analisisLogin',{document,password});
 const list=()=>post('analisisUsers',{token}).users;
 const disable=opts=>post('analisisDisable',{token,document:'0019',...opts});
 const who=token=>post('analisisWhoAmI',{token});
 return {post,person,cloud,admin,token,users,properties,api,invite,accept,list,disable,login,who,
  advance:ms=>{t+=ms},reads:()=>reads,writes:()=>writes};
}
function ok(x){
 assert.equal(x.ok,true,x.error);
 return x;
}
function fail(x,regex){
 assert.equal(x.ok,false,JSON.stringify(x));
 if(regex)assert.match(x.error,regex);
}
test('invitación de solo lectura por documento, sin conceder permisos a otras apps',()=>{
 const r=local();
 assert.deepEqual(r.list(),[]);
 fail(r.invite({analisisRole:'admin'}),/solo permite consulta/);
 fail(r.invite({token:r.admin('auxiliar')}),/Administrador/);
 fail(r.invite({document:'019'}),/documento cambió/);
 fail(r.post('analisisUsers',{token:r.admin('auxiliar')}),/Administrador/);
 const inv=ok(r.invite());
 assert.equal(inv.analisisRole,'reader');
 assert.deepEqual(r.list(),[{personId:'p1',document:'0019',pending:true,revision:inv.revision,role:'reader'}]);
 assert.equal(ok(r.post('accessInvitationInfo',{invitation:inv.token})).scope,'analisis');
 fail(r.accept(inv.token,{document:'19'}),/documento/);
 fail(r.accept(inv.token,{expectedScope:'admin'}),/aplicación/);
 fail(r.accept(inv.token,{password:'corta'}),/8 caracteres/);
 fail(r.login());
 ok(r.accept(inv.token));fail(r.accept(inv.token),/usó/);
 assert.equal(r.list()[0].pending,undefined);
 assert.notEqual(r.list()[0].revision,inv.revision);
 assert.deepEqual(ok(r.post('appRolesForPerson',{token:r.token,personId:'p1'})).roles.analisis,['reader']);
 const session=ok(r.login()),token=session.token;
 assert.equal(session.scope,'analisis');
 assert.match(token,/^ska1\.[a-f0-9]{96}$/);
 assert.equal(session.user.role,'reader');
 assert.equal(session.user.document,'0019');
 assert.equal(session.user.name,r.person.nombre);
 assert.equal(typeof session.expiresAt,'number');
 assert.deepEqual(ok(r.who(token)).user,session.user);
 const before=r.reads();
 assert.deepEqual(clone(r.api.verifyAnalisisToken_(token,r.cloud)),session.user);assert.equal(r.reads(),before);
 assert.equal(r.api.laborAccount_('0019'),null);
 assert.equal(r.api.productionAccess_('0019'),null);
 assert.equal(r.person.pinHash,undefined);
 assert.deepEqual(clone(r.api.adminUsers_()),r.users);
 for(const action of ['adminWhoAmI','analisisUsers','analisisDisable','adminUserSave','adminUserDisable','sync',
 'adminSetInventoryQuantity','accessInvitationCreate','laborUsers','adminUsersList','sessionReport','delegatedAccessReport']){
  fail(r.post(action,{token,scope:'analisis',personId:'p1',document:'0019',data:{}}));
 }
 fail(r.post('adminLogin',{username:'0019',password:'clave-lector'}));
 fail(r.who(r.token));fail(r.who(''));fail(r.login('0019','clave-invalida'));
 assert.equal(r.writes(),0);
 assert.doesNotMatch(JSON.stringify([...r.properties]),new RegExp(token+'|'+inv.token+'|clave-lector'));
});
test('renovación, retiro y cierre individual invalidan sesiones y enlaces pendientes sin tocar otros permisos',()=>{
 const r=local(),other=ok(r.invite({scope:'labor'})),pend=ok(r.invite());
 const pendingRow=r.list()[0];
 ok(r.disable(pendingRow));fail(r.accept(pend.token));
 const another=ok(r.invite());
 fail(r.disable(pendingRow),/cambió/);
 ok(r.accept(another.token));
 fail(r.disable({pending:true}),/cambió/);
 const activeRow=r.list()[0];
 const a=ok(r.login()),b=ok(r.login());
 assert.notEqual(a.token,b.token);
 ok(r.post('analisisLogout',{token:a.token}));ok(r.post('analisisLogout',{token:a.token}));
 fail(r.who(a.token));ok(r.who(b.token));
 const renewed=ok(r.invite());
 ok(r.accept(renewed.token,{password:'clave-nueva'}));fail(r.who(b.token));fail(r.login());
 fail(r.disable(activeRow),/cambió/);
 const c=ok(r.login('0019','clave-nueva'));
 const reset=ok(r.invite());
 fail(r.disable({personId:'p2'}),/cambió/);
 ok(r.disable(r.list()[0]));fail(r.accept(reset.token));fail(r.who(c.token));fail(r.login('0019','clave-nueva'));
 assert.deepEqual(r.list(),[]);
 assert.equal(ok(r.post('accessInvitationInfo',{invitation:other.token})).scope,'labor');
 const report=ok(r.post('delegatedAccessReport',{token:r.admin('maestro')}));
 const rows=report.rows.filter(x=>x.scope==='analisis');
 for(const kind of ['activate','invite','disable'])assert(rows.some(x=>x.kind===kind&&x.actor.username==='cuentaadmin'));
 assert.doesNotMatch(JSON.stringify(report),/password|token|revision|clave-nueva/);
});
test('vigencia de 24 horas, sesiones de 12 horas y ficha vigente',()=>{
 const r=local();
 const first=ok(r.invite());
 r.advance(24*3600000+1);fail(r.accept(first.token),/venció/);
 const token=r.admin('maestro');
 r.person.active=false;fail(r.invite({token}),/inactivo/);
 r.person.active=true;r.cloud.personal.push({...r.person,id:'p3'});fail(r.invite({token}),/repetido/);
 r.cloud.personal.pop();
 const next=ok(r.invite({token}));
 r.person.active=false;fail(r.accept(next.token),/inactivo/);
 r.person.active=true;ok(r.accept(next.token));
 const s=ok(r.login());
 r.person.documento='999';fail(r.who(s.token));r.person.documento='0019';
 r.person.active=false;fail(r.who(s.token));fail(r.login());
 r.person.active=true;r.person.deleted=true;fail(r.who(s.token));
 r.person.deleted=false;
 r.advance(12*3600000);fail(r.who(s.token));
 assert.equal(r.writes(),0);
});
test('login unificado de administradores, sin emitir un token administrativo y con validación continua',()=>{
 const r=local();
 fail(r.login('auxiliar','clave-web'));
 fail(r.login('cuentaadmin','otra-clave'));
 const master=ok(r.login('maestro','clave-web'));
 const web=ok(r.login('cuentaadmin','clave-web'));
 const doc=ok(r.login('109','clave-web'));
 for(const {token,user} of [master,web,doc]){
  assert.equal(user.role,'reader');ok(r.who(token));fail(r.post('adminWhoAmI',{token}));
 }
 r.cloud.personal[1].active=false;fail(r.who(web.token));fail(r.login('109','clave-web'));
 r.cloud.personal[1].active=true;
 r.users[1].passwordHash=r.api.hashPin_('cuentaadmin','renovada');r.api.saveAdminUsers_(r.users);
 fail(r.who(doc.token));const changed=ok(r.login('109','renovada'));
 r.users[1].role='assistant';r.api.saveAdminUsers_(r.users);
 fail(r.who(changed.token));fail(r.login('109','renovada'));
 r.users[0].enabled=false;r.api.saveAdminUsers_(r.users);fail(r.who(master.token));
 assert.equal(r.writes(),0);
});
test('alias principal conserva la asociación vigente y las verificaciones de Personal',()=>{
 const r=local();
 const config={ownerId:'master',personId:'p1',document:'0019',revision:'revision-1',passwordHash:r.api.hashPin_('principal:admin','alias-seguro')};
 r.properties.set('SK_ENTRY_PRINCIPAL',JSON.stringify(config));
 fail(r.login('admin','clave-web'));
 const s=ok(r.login('admin','alias-seguro'));
 assert.equal(s.user.role,'reader');assert.equal(s.user.name,r.person.nombre);
 ok(r.who(s.token));fail(r.post('adminWhoAmI',{token:s.token}));
 config.revision='revision-2';r.properties.set('SK_ENTRY_PRINCIPAL',JSON.stringify(config));
 fail(r.who(s.token));
 r.person.active=false;fail(r.login('admin','alias-seguro'));
 assert.equal(r.writes(),0);
});
