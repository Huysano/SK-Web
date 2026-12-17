const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');

const entry=fs.readFileSync('app-entry.js','utf8');
const auth=fs.readFileSync('admin-auth.js','utf8');
const hour=3600000;
const start=Date.UTC(2026,11,17,9);
const password='prueba-local';
const verifierKey='sk-admin:device-access:v1';

function storage(){
 const values=new Map();
 return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
}

// Abre la app con el almacenamiento del dispositivo y una pestaña nueva.
function open(device,{online=true,now=start,respond,tab=storage(),httpStatus=200,setup=false,onOpen}={}){
 const button={disabled:false},form={querySelector:()=>button,addEventListener:(type,fn)=>{form[type]=fn;}};
 const nodes=new Map(Object.entries({
  '#home':{},'#adminAuthStyles':{},'#adminAuthGate':{setAttribute(){this.hidden=true;}},
  '#adminAuthIntro':{},'#adminAuthBody':{},'#adminAuthStatus':{},'#adminLoginForm':form,'#adminBootstrapForm':form,
  '#adminHomeUser':{after(node){nodes.set('#'+node.id,node);}},'#adminHomeUserName':{},'#adminHomeUserRole':{}
 }));
 const document={createElement:()=>({setAttribute(){},remove(){nodes.delete('#'+this.id);}}),body:{dataset:{}},querySelector:selector=>nodes.get(selector)??null,addEventListener(){}};
 const window={SK_SYNC_CONFIG:{apiUrl:'https://example.test/login'},addEventListener(){},dispatchEvent(event){if(event.type==='skadmin-authenticated')onOpen?.(window.SKAdminAuth.token());}};
 const requests=[];
 const ctx=vm.createContext({
  document,window,localStorage:device,sessionStorage:tab,navigator:{onLine:online},location:{search:setup?'?setupAdmin=1':'',reload(){}},
  URLSearchParams,FormData:class{constructor(form){this.fields=form.fields;}get(name){return this.fields[name];}},
  CustomEvent:class{constructor(type){this.type=type;}},Date:class extends Date{
   constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}
  },crypto:webcrypto,TextEncoder,atob,
  AbortController,setTimeout:()=>1,clearTimeout(){},fetch:async(url,options)=>{
   const payload=JSON.parse(options.body);
   requests.push(payload.action);
   if(httpStatus!==200)return {ok:false,status:httpStatus};
   if(!respond)throw new TypeError('Failed to fetch');
   const result=await respond(payload);
   return {ok:true,text:async()=>JSON.stringify(result)};
  }
 });
 vm.runInContext(entry,ctx);
 vm.runInContext(auth,ctx);
 return {auth:window.SKAdminAuth,requests,tab,status:()=>nodes.get('#adminAuthStatus').textContent,warning:()=>nodes.get('#adminOfflineLoginWarning')?.textContent,
  async bootstrap(username){form.fields={username,password,confirmPassword:password,name:'Titular'};await form.submit({preventDefault(){},currentTarget:form});},
  async login(username,secret=password){form.fields={username,password:secret};await form.submit({preventDefault(){},currentTarget:form});}};
}

async function remember(device,username='admin',duration=12){
 const expiresAt=start+duration*hour;
 const principal=username==='admin';
 const claims={type:'session',kind:'principal',scope:'admin',expiresAt};
 const value=principal?JSON.stringify(claims):[username,'assistant',expiresAt].join('|');
 const token=(principal?'sk2.':'')+Buffer.from(value).toString('base64url')+'.saved';
 let savedAtOpen;
 const client=open(device,{onOpen:()=>{savedAtOpen=JSON.parse(device.getItem(verifierKey))?.[username]?.session.token;},respond:payload=>{
  assert.equal(payload.action,'adminLogin');
  assert.equal(payload.username,username);
  assert.equal(payload.password,password);
  return {ok:true,token,user:{username,role:principal?'owner':'assistant'}};
 }});
 await client.login(username);
 assert.ok(client.auth.ready(),client.status());
 assert.equal(savedAtOpen,token,'El verificador debe estar guardado antes de abrir la sesión');
 client.auth.logout();
 return token;
}

test('el mismo dispositivo permite reingresar después de salir sin conexión',async()=>{
 for(const username of ['admin','123']){
  const device=storage(),token=await remember(device,username);
  const client=open(device,{online:false,now:start+hour});
  await client.login(username);
  assert.equal(client.auth.token(),token,client.status());
  assert.equal(client.auth.isOwner(),username==='admin');
  assert.deepEqual(client.requests,[]);
 }
});

test('el administrador puede ingresar con wifi sin internet y conserva el plazo original',async()=>{
 const device=storage(),token=await remember(device);
 const client=open(device,{now:start+hour});
 await client.login('admin');
 assert.ok(client.auth.ready(),client.status());
 assert.equal(client.auth.token(),token);
 assert.equal(device.getItem('sk:offline-session:v1:admin:saved'),String(start));
});

test('un rechazo de credenciales del servidor impide el ingreso local con esa contraseña',async()=>{
 const device=storage();
 await remember(device);
 const otherTab=open(device,{online:false});
 await otherTab.login('admin');
 const client=open(device,{respond:()=>({ok:false,error:'Usuario o contraseña incorrectos'})});
 await client.login('admin');
 assert.equal(client.auth.ready(),false);
 assert.equal(otherTab.auth.ready(),false);
 const offline=open(device,{online:false});
 await offline.login('admin');
 assert.equal(offline.auth.ready(),false);
});

test('el modo sin conexión exige cuenta y contraseña verificadas en el dispositivo',async()=>{
 const device=storage();
 await remember(device,'123');
 const client=open(device,{online:false});
 for(const [username,secret] of [['123','incorrecta'],['456',password]]){
  await client.login(username,secret);
  assert.equal(client.auth.ready(),false);
  assert.match(client.status(),/Acceso local no disponible/);
 }
 assert.deepEqual(client.requests,[]);
});

test('reabrir una sesión sin red conserva los permisos y la confirmación original',async()=>{
 const device=storage(),token=await remember(device,'123');
 const client=open(device,{online:false,now:start+hour});
 await client.login('123');
 const reopened=open(device,{online:false,now:start+2*hour,tab:client.tab});
 assert.ok(reopened.auth.ready());
 assert.equal(reopened.auth.token(),token);
 assert.equal(reopened.auth.isAdmin(),false);
 assert.deepEqual(reopened.requests,[]);
 assert.equal(device.getItem('sk:offline-session:v1:admin:saved'),String(start));
});

test('el ingreso local funciona después del vencimiento central y hasta las 36 horas confirmadas',async()=>{
 for(const username of ['admin','123']){
  const device=storage(),token=await remember(device,username);
  const client=open(device,{online:false,now:start+36*hour});
  await client.login(username);
  assert.equal(client.auth.token(),token,client.status());
  assert.ok(client.auth.ready());assert.deepEqual(client.requests,[]);
  const late=open(device,{online:false,now:start+36*hour+1});
  await late.login(username);assert.equal(late.auth.ready(),false);
 }
});

test('un ingreso con el token vencido y wifi sin internet abre solo el acceso local',async()=>{
 for(const username of ['admin','123']){
  const device=storage(),token=await remember(device,username);
  const client=open(device,{now:start+15*hour});
  await client.login(username);
  assert.equal(client.auth.token(),token,client.status());
  await assert.rejects(client.auth.request('adminWhoAmI'),/Acceso local activo/);
  assert.ok(client.auth.ready());
  assert.deepEqual(client.requests,['adminLogin']);
  assert.equal(device.getItem('sk:offline-session:v1:admin:saved'),String(start));
 }
});

test('con red y el token anterior vencido se confirma un nuevo ingreso en el servidor',async()=>{
 const device=storage();await remember(device,'123');
 const end=start+27*hour,newToken=Buffer.from('123|assistant|'+end).toString('base64url')+'.fresh';
 const client=open(device,{now:start+15*hour,respond:payload=>{
  assert.equal(payload.action,'adminLogin');assert.equal(payload.username,'123');
  return {ok:true,token:newToken,user:{username:'123',role:'assistant'}};
 }});
 await client.login('123');assert.equal(client.auth.token(),newToken,client.status());
 assert.ok(client.auth.ready());assert.deepEqual(client.requests,['adminLogin']);
});

test('superar las 36 horas sin confirmación impide el ingreso incluso con token vigente',async()=>{
 const device=storage();
 await remember(device,'123',100);
 for(const online of [false,true]){
  const client=open(device,{online,now:start+36*hour+1});
  await client.login('123');
  assert.equal(client.auth.ready(),false);
  assert.match(client.status(),/sesión vencida/i);
 }
});

test('un error de pasarela permite ingreso local y un rechazo HTTP impide ese intento',async()=>{
 const device=storage(),token=await remember(device);
 for(const httpStatus of [502,503,504,401,403]){
  const client=open(device,{httpStatus});
  await client.login('admin');
  assert.equal(client.auth.token(),httpStatus>=500?token:'');
 }
});

test('intentar una contraseña distinta conserva el acceso guardado con la correcta',async()=>{
 const device=storage(),token=await remember(device);
 const client=open(device,{respond:()=>({ok:false,error:'Usuario o contraseña incorrectos'})});
 await client.login('admin','otra-clave');
 assert.equal(client.auth.ready(),false);
 const offline=open(device,{online:false});
 await offline.login('admin');
 assert.equal(offline.auth.token(),token);
});

test('la renovación y la creación del titular guardan su verificador antes de abrir',async()=>{
 for(const setup of [true,false]){
  const device=storage(),username=setup?'titular':'123';
  if(!setup)await remember(device,username);
  const role=setup?'owner':'assistant';
  const token=Buffer.from([username,role,start+24*hour].join('|')).toString('base64url')+'.renewed';
  const opened=[];
  const client=open(device,{setup,onOpen:active=>{
   opened.push({active,saved:JSON.parse(device.getItem(verifierKey))?.[username]?.session.token});
  },respond:payload=>payload.action==='adminStatus'?{ok:true,configured:false}:{ok:true,token,user:{username,role}}});
  if(setup){
   await new Promise(resolve=>setImmediate(resolve));
   await client.bootstrap(username);
  }else{
   await client.login(username);
   await client.auth.waitForLoginRenewal();
  }
  assert.equal(client.auth.token(),token,client.status());
  assert.deepEqual(opened.at(-1),{active:token,saved:token});
 }
});

test('si falla guardar el verificador, la cuenta validada entra en línea con un aviso',async()=>{
 const device=storage(),setItem=device.setItem;
 device.setItem=(key,value)=>{if(key===verifierKey)throw new Error('QuotaExceededError');setItem(key,value);};
 const token=Buffer.from('123|assistant|'+(start+12*hour)).toString('base64url')+'.saved';
 const client=open(device,{respond:()=>({ok:true,token,user:{username:'123',role:'assistant'}})});
 await client.login('123');
 assert.ok(client.auth.ready(),client.status());
 assert.match(client.warning(),/no pudo guardar tu acceso sin internet/);
 const offline=open(device,{online:false});
 await offline.login('123');
 assert.equal(offline.auth.ready(),false);
});
