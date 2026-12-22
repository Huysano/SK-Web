const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const server=fs.readFileSync('backend/apps-script/Code.gs','utf8'),hour=3600000;
const clone=v=>JSON.parse(JSON.stringify(v));
function service(){
 let now=Date.UTC(2026,11,13,12),cloud={personal:['Titular','Delegada','Auxiliar','Funcionario'].map((nombre,i)=>({
  id:'p'+i,documento:String(4000+i),nombre,active:true,area:'Seguridad física'
 }))};
 const values=new Map(),props={
  getProperties:()=>Object.fromEntries(values),getProperty:k=>values.get(k),
  deleteProperty:k=>values.delete(k),setProperty:(k,v)=>values.set(k,v)
 };
 const held=new Set(),lock=key=>({waitLock:()=>{assert(!held.has(key));held.add(key)},releaseLock:()=>held.delete(key)});
 const ctx=vm.createContext({
  console,Date:class extends Date{static now(){return now}},
  PropertiesService:{getScriptProperties:()=>props},
  LockService:{getUserLock:()=>lock('signal'),getScriptLock:()=>lock('central')},
  Utilities:{getUuid:randomUUID,base64EncodeWebSafe:s=>Buffer.from(s).toString('base64url'),
   base64DecodeWebSafe:s=>Buffer.from(s,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}
 });
 vm.runInContext(server,ctx);
 const hash=s=>createHash('sha256').update(s).digest('hex');
 Object.assign(ctx,{findFile_:()=>'central',readFile_:()=>clone(cloud),writeFile_:(_,c)=>{cloud=clone(c)},
  json_:clone,invitationKey_:s=>'SK_INVITE_'+hash(s),hashPin_:(d,p)=>hash(d+p),sign_:hash});
 ctx.saveAdminUsers_(['owner','admin','assistant'].map((role,i)=>({
  id:'a'+i,personId:'p'+i,username:String(4000+i),document:String(4000+i),name:cloud.personal[i].nombre,
  role,enabled:true,passwordHash:hash((4000+i)+'prueba-usuario')
 })));
 const post=(action,token,body={})=>ctx.doPost({postData:{contents:JSON.stringify({action,token,...body})}});
 const login=username=>post('adminLogin',null,{username,password:'prueba-usuario'}).token;
 const root=login('4000'),admin=login('4001'),assistant=login('4002');
 const invite=(scope,options={},by=admin)=>post('accessInvitationCreate',by,{scope,personId:'p3',...options});
 const activate=(invitation,options={})=>post('accessInvitationAccept',null,{invitation,document:'4003',password:'prueba-nueva',...options});
 const sessions=(token=root)=>post('sessionReport',token,{details:true});
 const grants=(params={})=>post('delegatedAccessReport',root,params);
 return {root,admin,assistant,post,login,invite,activate,sessions,grants,values,props,ctx,
  tick:duration=>now+=duration,cloud:()=>clone(cloud)};
}
test('sesiones del servidor, última señal, cierre idempotente y vencimiento',()=>{
 const s=service();
 const initial=s.sessions(s.admin);
 assert.equal(initial.count,3);
 assert.equal(s.post('sessionReport',s.root).sessions.length,0);
 assert(!s.sessions(s.assistant).ok);
 assert(!s.sessions('inválido').ok);
 assert(!s.post('delegatedAccessReport',s.admin,{role:'owner'}).ok);
 assert(!s.post('delegatedAccessReport',s.assistant).ok);
 assert(!s.post('adminLogin',null,{username:'4002',password:'incorrecta'}).ok);
 const pulse=(token=s.assistant,scope='admin')=>s.post('sessionPulse',token,{scope,name:'Falso',role:'owner',last:0});
 s.tick(300000);assert.equal(s.sessions().count,0);
 assert.equal(pulse(s.assistant,'plaza').tracked,false);
 assert.equal(pulse(s.assistant+'X').tracked,false);
 assert.equal(pulse().tracked,true);
 assert.equal(s.sessions().count,1);
 assert.equal(s.sessions().sessions[0].name,'Auxiliar');
 assert.equal(s.sessions().sessions.length,3);
 const close=()=>s.post('sessionLogout',s.assistant,{scope:'admin'});
 assert(close().tracked);s.tick(120000);assert(!close().tracked);assert(!pulse().tracked);
 const row=s.sessions().sessions.find(r=>r.name==='Auxiliar');
 assert.equal(row.closed,row.last);assert(!row.live);
 assert(!/token|password|4002|prueba|person/i.test(JSON.stringify(s.sessions().sessions)));
 s.tick(12*hour);assert(!pulse(s.admin).tracked);
 assert(!s.sessions().ok);
});
test('las siete apps registran la cuenta maestra una sola vez por persona y separan dispositivos',()=>{
 const s=service();
 const configured=s.post('entryConfigure',s.root,{document:'4000',currentPassword:'prueba-usuario',newPassword:'nueva-central'});
 assert(configured.ok,configured.error);
 for(const scope of ['admin','labor','plaza','production','desmin','obras','selectivos']){
  const result=s.post(scope+'Login',null,{username:'admin',document:'admin',password:'nueva-central',pin:'nueva-central'});
  assert(result.ok,result.error);
  assert(s.post('sessionLogout',result.token,{scope}).tracked);
 }
 s.tick(4);s.login('4002');
 assert.equal(s.sessions().sessions.length,11);assert.equal(s.sessions().count,3);
 assert.equal(s.sessions().sessions.filter(r=>r.closed).length,7);
 assert.equal(s.post('sessionReport',s.root,{details:true,currentOnly:true}).sessions.length,3);
});
test('purga a las 72 h sin tocar permisos, inventarios ni el historial reservado',()=>{
 const s=service(),original=s.cloud(),invite=s.invite('labor');
 assert(invite.ok);
 const keys=()=>[...s.values.keys()].filter(k=>k.startsWith('SK_PRESENCE_'));
 assert.equal(keys().length,3);
 s.tick(72*hour-1);s.ctx.limpiarSesionesSK();assert.equal(keys().length,3);
 s.tick(1);s.ctx.limpiarSesionesSK();assert.equal(keys().length,0);
 assert.deepEqual(s.cloud(),original);
 assert.equal(s.post('delegatedAccessReport',s.login('4000')).rows.length,1);
});
test('invitación y uso en siete apps quedan ligados al emisor verificado, sin secretos ni altas del maestro',()=>{
 const s=service();
 const mine=s.invite('labor',{},s.root);assert(s.activate(mine.token).ok);
 assert.equal(s.grants().rows.length,0);
 for(const [scope,roles] of Object.entries({admin:['admin'],labor:['reporter'],plaza:['operator'],production:['mechanic','warehouse'],desmin:['warehouse'],obras:['assistant'],selectivos:['admin']})){
  const invite=s.invite(scope,{[scope+'Role']:roles[0],...(scope==='production'?{productionRoles:roles}:{}),issuedBy:{role:'owner'},name:'Falso'});
  assert(invite.ok,invite.error);
  assert(!s.activate(invite.token,{document:'4000'}).ok);
  s.tick(1000);
  const done=s.activate(invite.token,{issuedBy:{name:'Falso'},role:'owner'});
  assert(done.ok,done.error);assert(!s.activate(invite.token).ok);
  const pair=s.grants().rows.filter(r=>r.scope===scope);
  assert.equal(pair.length,2);assert.equal(pair[0].kind,'activate');assert.equal(pair[1].kind,'invite');
  assert.equal(pair[0].grantId,pair[1].grantId);
  for(const r of pair){
   assert.equal(r.actor.name,'Delegada');assert.equal(r.actor.username,'4001');
   assert.equal(r.name,'Funcionario');assert.equal(r.document,'4003');assert.deepEqual(r.roles,roles);
  }
  const json=JSON.stringify(pair);
  for(const secret of [invite.token,s.admin,'prueba-nueva','passwordHash','pinHash','Falso'])assert(!json.includes(secret));
  const data=s.post(scope+'Login',null,{username:'4003',document:'4003',pin:'prueba-nueva',password:'prueba-nueva'});
  assert(data.ok,data.error);
  assert(s.post('sessionLogout',data.token,{scope}).tracked);
  s.tick(1000);
 }
 assert.equal(s.grants().rows.length,14);
});
test('altas directas, cambios de rol, intentos fallidos y operaciones sin cambios',()=>{
 const s=service();
 const save={personId:'p3',username:'4003',password:'prueba-nueva',adminRole:'assistant'};
 assert(!s.post('adminUserSave',s.assistant,save).ok);
 const user=s.post('adminUserSave',s.admin,save).user;
 assert(s.post('adminUserSave',s.admin,{...save,password:'',id:user.id}).ok);
 const body={scope:'admin',userId:user.id,personId:'p3',previousRole:'assistant',role:'admin'};
 assert(s.post('changeAppActiveRole',s.admin,body).ok);
 assert(s.post('changeAppActiveRole',s.admin,body).ok);
 assert(s.post('plazaUserAdmin',s.admin,{document:'4003',enabled:true,pin:'prueba-plaza',role:'operator'}).ok);
 assert(s.post('plazaChangeActiveRole',s.admin,{personId:'p3',previousRole:'operator',role:'assistant'}).ok);
 for(const scope of ['production','desmin','obras','selectivos','labor']){
  const previousRole=scope==='labor'?'reporter':'assistant';
  assert(s.activate(s.invite(scope,{[scope+'Role']:previousRole},s.root).token).ok);
  const change=s.post(scope==='labor'?'laborChangeActiveRole':'changeAppActiveRole',s.admin,
   {scope,document:'4003',personId:'p3',previousRole,role:scope==='production'?'mechanic_warehouse':'admin'});
  assert(change.ok,change.error);
 }
 const rows=s.grants().rows;
 assert.equal(rows.length,9);assert.equal(rows.filter(r=>r.kind==='role').length,7);
 assert.equal(rows.filter(r=>r.kind==='enable').length,2);
 assert(!JSON.stringify(rows).includes('prueba-'));
});
test('si no se puede reservar la bitácora no se concede un nuevo permiso delegado',()=>{
 const s=service(),set=s.props.setProperty;
 s.props.setProperty=(k,v)=>{if(k.startsWith('SK_GRANT_EVENT_'))throw Error('Sin espacio');set(k,v)};
 assert(!s.invite('labor').ok);
 assert(!s.post('plazaUserAdmin',s.admin,{document:'4003',enabled:true,pin:'prueba-plaza'}).ok);
 assert(!s.cloud().personal[3].plazaEnabled);assert(![...s.values.keys()].some(k=>k.startsWith('SK_INVITE_')));
});
test('la invitación y la activación caducan a los 30 días de cada evento sin deshabilitar la cuenta',()=>{
 const s=service(),link=s.invite('labor');
 s.tick(hour);assert(s.activate(link.token).ok);
 s.tick(29*24*hour+23*hour-1);
 const root=s.login('4000'),read=()=>s.post('delegatedAccessReport',root).rows;
 assert.equal(read().length,2);
 s.tick(1);assert.deepEqual(read().map(row=>row.kind),['activate']);
 s.tick(hour);s.ctx.limpiarSesionesSK();assert.deepEqual(read(),[]);
 assert(![...s.values.keys()].some(k=>k.startsWith('SK_GRANT_EVENT_')));
 assert(s.post('laborLogin',null,{document:'4003',password:'prueba-nueva'}).ok);
 assert.equal(s.sessions(root).sessions.length,2);assert.equal(s.sessions(root).count,1);
});
test('el autor de una invitación no se puede suplantar ni omitir si falta la reserva',()=>{
 const s=service(),link=s.invite('plaza'),[record]=s.grants().rows;
 const key=s.ctx.invitationKey_(link.token);
 assert(!s.values.get(key).includes('Delegada'));
 s.values.delete('SK_GRANT_EVENT_'+record.id);
 assert(!s.activate(link.token,{issuedBy:{name:'Otro'}}).ok);
 assert(!s.cloud().personal[3].plazaEnabled);
});
test('las sesiones abiertas antes de la publicación recuperan su hora original una sola vez',()=>{
 const s=service(),start=s.sessions().now;
 const remove=()=>{for(const k of s.values.keys())if(k.startsWith('SK_PRESENCE_'))s.values.delete(k)};
 const plaza=s.invite('plaza',{},s.root);assert(s.activate(plaza.token).ok);
 const token=s.post('plazaLogin',null,{document:'4003',pin:'prueba-nueva'}).token;
 remove();s.tick(2*hour);
 assert(s.post('sessionPulse',s.root,{scope:'admin'}).tracked);
 assert(s.post('sessionPulse',token,{scope:'plaza'}).tracked);
 assert(!s.post('sessionPulse',token,{scope:'admin'}).tracked);
 assert(!s.post('sessionPulse',token+'f',{scope:'plaza'}).tracked);
 const history=s.sessions();
 assert.equal(history.count,2);
 for(const row of history.sessions)assert.equal(row.start,start);
 s.tick(11*hour);remove();assert(!s.post('sessionPulse',token,{scope:'plaza'}).tracked);
});
test('el cliente informa presencia sólo visible y con red, sin adelantar la última sincronización',()=>{
 const calls=[],events={},local=new Map(),storage={
  getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)
 };
 let timer,now=Date.now();
 const window={addEventListener:(id,fn)=>events[id]=fn,SK_SYNC_CONFIG:{apiUrl:'prueba'},
  setInterval:(fn,ms)=>{assert.equal(ms,120000);timer=fn}};
 const document={hidden:false,addEventListener:window.addEventListener},navigator={onLine:true};
 const context={window,document,navigator,Date:{now:()=>now},sessionStorage:storage,localStorage:storage,
  setTimeout:()=>1,clearTimeout(){},atob,fetch:async(url,options)=>{calls.push({url,...options,body:JSON.parse(options.body)})}};
 vm.runInNewContext(fs.readFileSync('app-entry.js','utf8'),context);
 const token=Buffer.from('4000|owner|'+(now+12*hour)).toString('base64url')+'.sig';
 const policy=window.SKEntry.sessionPolicy('admin',()=>token,()=>assert.fail('No debe caducar'));
 policy.signedIn(token);policy.check();assert.equal(calls.length,0);
 const confirmed=[...local];now+=120000;timer();assert.equal(calls.length,1);
 assert.equal(calls[0].body.action,'sessionPulse');assert.equal(calls[0].body.scope,'admin');
 now+=120000;document.hidden=true;timer();events.focus();assert.equal(calls.length,1);
 document.hidden=false;navigator.onLine=false;timer();assert.equal(calls.length,1);
 navigator.onLine=true;events.online();timer();assert.equal(calls.length,2);
 policy.signedOut();assert(calls[2].keepalive);assert.equal(calls[2].body.action,'sessionLogout');
 assert.deepEqual([...local],confirmed);
});
test('las siete aplicaciones incluyen las versiones de sesión en la caché sin conexión',()=>{
 const read=file=>fs.readFileSync(file,'utf8');
 // El módulo de sesión es común, pero las versiones de las aplicaciones pueden avanzar por separado.
 for(const dir of ['','plaza/','produccion/','frentes/','desmin/','obras-civiles/','selectivos/']){
  const scope='https://example.test/SK-Web/'+dir;
  const html=read(dir+'index.html'),worker=read(dir+'sw.js');
  const entryPath=html.match(/src="([^"]*app-entry\.js\?v=[^"]+)"/)?.[1];
  const entryVersion=entryPath?.split('?v=')[1];
  const resources=vm.runInNewContext(worker+';typeof files!=="undefined"?files:typeof CORE!=="undefined"?CORE:shell',
   {URL,self:{registration:{scope},addEventListener(){}}});
  const precached=new Set(resources.map(url=>new URL(url,scope).href));
  const build=worker.match(/const (?:VERSION|CACHE)='(?:[\w-]+-shell-)?(\d{8}-\d{6})'/)[1];
  assert(entryPath,scope);
  assert(precached.has(new URL(entryPath,scope).href),scope);
  for(const [,path] of html.matchAll(/(?:src|href)="([^"]+[?]v=[^"]+)"/g)){
   if(path.endsWith('?v='+build)||path.endsWith('?v='+entryVersion))assert(precached.has(new URL(path,scope).href),dir+path);
  }
 }
});
