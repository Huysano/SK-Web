const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const source=readFileSync('crear-acceso.js','utf8');
const production=readFileSync('produccion/app.js','utf8');
const home='https://example.test/SK-Web/';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function openInvite(suffix,reply){
 const location=new URL('crear-acceso.html'+suffix,home),calls=[];
 const status={replaceChildren(link){this.link=link}},intro={},button={};
 const form={hidden:true,addEventListener(type,handler){this[type]=handler},querySelector:()=>button,reset(){}};
 const nodes={'#status':status,'#intro':intro,'#form':form};
 const ctx={location,URLSearchParams,window:{addEventListener(){},SK_SYNC_CONFIG:{apiUrl:'/mock'}},
  document:{querySelector:key=>nodes[key],createElement:()=>({})},history:{replaceState(){}},
  FormData:class extends Map{constructor(){super([['document','123'],['password','clave1234'],['confirm','clave1234']])}},
  fetch:async(_,request)=>{const body=JSON.parse(request.body);calls.push(body);return {json:()=>reply(body)}}};
 vm.runInNewContext(source,ctx);await tick();
 return {form,intro,status,calls};
}
test('Crear acceso verifica el código y muestra el ingreso solo después de aceptar para esa app',async()=>{
 for(const suffix of ['?app=production#invite=abc%2Bdef','?app=production&invite=abc%2Bdef']){
  const s=await openInvite(suffix,()=>({ok:true,scope:'production'}));
  assert.equal(s.form.hidden,false);
  assert.match(s.intro.textContent,/crea una contraseña/);
  assert.equal(s.status.link,undefined);
  await s.form.submit({preventDefault(){}});
  assert.deepEqual(s.calls.map(body=>[body.action,body.invitation]),[['accessInvitationInfo','abc+def'],['accessInvitationAccept','abc+def']]);
  assert.equal(s.calls.at(-1).expectedScope,'production');
  assert.equal(s.form.hidden,true);
  assert.equal(s.status.link.href,'produccion/');
 }
});
test('un enlace incompleto, caducado o para otra app mantiene visible la explicación',async()=>{
 for(const [url,reply,message] of [
  ['?app=production',{},/enlace completo/],
  ['?app=production#invite=expired',{ok:false,error:'Invitación vencida'},/vencida/],
  ['?app=production#invite=wrong',{ok:true,scope:'plaza'},/no corresponde/]
 ]){
  const s=await openInvite(url,()=>reply);
  assert.equal(s.form.hidden,true);assert.equal(s.status.link,undefined);
  assert.match(s.intro.textContent,message);
 }
});
test('la invitación de Análisis confirma solo lectura y dirige a su web tras la activación',async()=>{
 const s=await openInvite('?app=analisis#invite=sintetica',()=>({ok:true,scope:'analisis'}));
 assert.equal(s.form.hidden,false);assert.match(s.intro.textContent,/solo lectura a Análisis de datos/);
 assert.equal(s.status.link,undefined);
 await s.form.submit({preventDefault(){}});
 assert.equal(s.calls.at(-1).expectedScope,'analisis');
 assert.equal(s.status.link.href,'./analisis/');
 const wrong=await openInvite('?app=analisis#invite=sintetica',()=>({ok:true,scope:'admin'}));
 assert.equal(wrong.form.hidden,true);assert.equal(wrong.status.link,undefined);
});
test('el enlace antiguo de Producción llega al alta incluso al abrirse en una pestaña de la app',()=>{
 const segment=production.slice(production.indexOf('function redirectLegacyInvitation('),production.indexOf('const workerRegistration='));
 const location=new URL('produccion/',home),access={},listeners={};
 let target,opens=0;
 location.replace=url=>{target=new URL(url)};
 const ctx={URL,URLSearchParams,location,byId:()=>access,window:{addEventListener:(name,fn)=>{listeners[name]=fn}},document:{readyState:'complete'},openWorkspace:async()=>{opens++}};
 vm.runInNewContext(segment,ctx);
 assert.equal(opens,1);assert.equal(target,undefined);
 location.hash='invitation=abc%2Bdef';listeners.hashchange();
 assert.equal(access.hidden,true);assert.equal(target.pathname,'/SK-Web/crear-acceso.html');
 assert.equal(target.searchParams.get('app'),'production');
 assert.equal(new URLSearchParams(target.hash.slice(1)).get('invite'),'abc+def');
 vm.runInNewContext(segment,ctx);assert.equal(opens,1);
});
