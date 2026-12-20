(()=>{
 'use strict';
 const params=new URLSearchParams(location.search);
 const token=new URLSearchParams(location.hash.slice(1)).get('invite')||params.get('invite')||'';
 window.addEventListener('hashchange',()=>location.reload());
 const destinations=new Map([
  ['analisis',{name:'Análisis de datos',href:'./analisis/'}],
  ['admin',{name:'SK Web Admin',href:'./'}],
  ['plaza',{name:'Plaza Blending',href:'plaza/'}],
  ['labor',{name:'Labor',href:'frentes/'}],
  ['selectivos',{name:'Selectivos',href:'selectivos/'}],
  ['obras',{name:'Sostenimiento',href:'sostenimiento/'}],
  ['desmin',{name:'DESMIN',href:'desmin/'}],
  ['production',{name:'Producción',href:'produccion/'}]
 ]);
 const form=document.querySelector('#form'),intro=document.querySelector('#intro'),status=document.querySelector('#status');
 let scope;
 async function call(action,body={}){
  const response=await fetch(window.SK_SYNC_CONFIG.apiUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,invitation:token,...body}),redirect:'follow',cache:'no-store'});
  const result=await response.json();
  if(!result.ok)throw new Error(result.error||'No se pudo completar la solicitud');
  return result;
 }
 async function init(){
  if(!token){intro.textContent='Falta el código de invitación. Abre el enlace completo que te enviaron.';return}
  try{
   const info=await call('accessInvitationInfo'),app=destinations.get(info.scope);
   if(!app||(params.has('app')&&params.get('app')!==info.scope))throw new Error('El enlace no corresponde a esta aplicación.');
   scope=info.scope;
   intro.textContent=(scope==='analisis'?'Acceso de solo lectura a ':'Acceso a ')+app.name+'. Escribe tu documento y crea una contraseña que solo tú conozcas.';
   form.hidden=false;
  }catch(error){
   intro.textContent=error instanceof TypeError?'No se pudo comprobar la invitación. Revisa la conexión y vuelve a abrir el enlace.':error.message;
  }
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();const button=form.querySelector('button');
  if(!scope||button.disabled)return;
  const fields=new FormData(form),password=String(fields.get('password'));
  if(password!==String(fields.get('confirm'))){status.textContent='Las contraseñas no coinciden.';return}
  button.disabled=true;status.textContent='Creando acceso…';
  try{
   const result=await call('accessInvitationAccept',{document:String(fields.get('document')).trim(),password,expectedScope:scope});
   if(result.scope!==scope)throw new Error('El servicio no confirmó el acceso a esta aplicación.');
   form.reset();form.hidden=true;history.replaceState({},'',location.pathname);
   const app=destinations.get(scope),link=document.createElement('a');
   link.href=app.href;link.textContent='Ingresar a '+app.name;
   intro.textContent='Tu usuario de '+app.name+' quedó creado.';status.replaceChildren(link);
  }catch(error){status.textContent=error.message}finally{button.disabled=false}
 });
 init();
})();
