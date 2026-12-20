// Sólo se solicitan nombres e historial al abrir el diálogo. No se guardan en el dispositivo.
(()=>{
 'use strict';
 const auth=window.SKAdminAuth,apps=window.SKAccessCatalog;
 const byId=id=>document.getElementById(id);
 const badge=byId('sessionBadge'),panel=byId('sessionPanel'),list=byId('sessionList'),
  feedback=byId('sessionFeedback'),search=byId('sessionSearch'),
  refresh=byId('sessionRefresh'),tabs=[...panel.querySelectorAll('[data-report]')];
 const format=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const stamp=value=>format.format(value).replace(',',' ·');
 const grantDate=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const actions={invite:'Enlace generado',activate:'Acceso activado',enable:'Acceso directo',role:'Cambio de rol',reset:'Credenciales actualizadas',disable:'Acceso retirado'};
 const roles=(scope,values)=>values.map(value=>{
  const role=value.replace(/^plaza_/,'');
  return role==='owner'?'Administrador maestro':apps[scope]?.roles[role]||role;
 }).join(' + ');
 const normalized=value=>value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 let mode='live',rows=[],sequence=0,account='',busy=false,updated=0;
 function label(node,kind,value){
  const line=document.createElement('span');line.className=kind;line.textContent=value;node.append(line);
 }
 function render(){
  list.replaceChildren();
  const grants=mode==='grants',query=normalized(search.value.trim());
  if(grants&&!auth.isOwner())return;
  for(const row of rows){
   if(mode==='live'&&!row.live)continue;
   const item=document.createElement('li'),app=apps[row.scope]?.name||row.scope;
   const role=roles(row.scope,row.roles);
   label(item,'skSubject',row.name+(grants?' · '+row.document:''));
   if(grants){
    const action=row.kind==='disable'&&row.pending?'Invitación cancelada':actions[row.kind];
    label(item,'skState',row.unconfirmed?'Sin confirmar':action);
    const previous=row.previous?.length&&row.kind==='role'?roles(row.scope,row.previous)+' → ':'';
    label(item,'skDetail',app+' · '+previous+role);
    const author=row.actor.name+(row.actor.username!==row.actor.name?' ('+row.actor.username+')':'');
    label(item,'skMeta',(row.kind==='activate'?'Enlace de ':'Por ')+author+' · '+grantDate.format(row.at));
   }else{
    label(item,'skState'+(row.live?' live':''),row.live?'En línea':row.closed?'Cerró sesión':'Última señal');
    label(item,'skDetail',app+' · '+role);
    label(item,'skMeta','Ingreso '+stamp(row.start)+'  /  '+(row.closed?'Salida ':'Última señal ')+stamp(row.closed||row.last));
   }
   if(!query||normalized(item.textContent).includes(query))list.append(item);
  }
  if(!list.childElementCount){
   const empty=document.createElement('li');
   empty.textContent=query?'Sin coincidencias.':grants?'Sin accesos otorgados por otros administradores.':mode==='live'?'Sin usuarios en línea.':'Sin sesiones en las últimas 72 horas.';
   list.append(empty);
  }
 }
 function clear(){
  sequence++;busy=false;refresh.disabled=false;
  rows=[];search.value='';feedback.textContent='';list.replaceChildren();
 }
 function unknown(){
  badge.textContent='Sesiones';badge.classList.remove('current');updated=0;
 }
 async function load(){
  if(busy||!auth.isAdmin()||document.hidden)return;
  const details=panel.open,grants=details&&mode==='grants',id=++sequence,token=auth.token();
  if(grants&&!auth.isOwner())return;
  busy=true;refresh.disabled=true;
  if(details)feedback.textContent='Consultando…';
  try{
   if(!navigator.onLine)throw new Error('Sin conexión. Vuelve a consultar cuando tengas internet.');
   const result=grants?await auth.request('delegatedAccessReport'):
    await auth.request('sessionReport',{details,currentOnly:mode==='live'});
   if(id!==sequence||token!==auth.token()||!auth.isAdmin()||(grants&&!auth.isOwner()))return;
   if(grants){
    if(!Array.isArray(result.rows))throw new Error('Solicitud no válida');
    rows=result.rows;
    feedback.textContent='Otros administradores · Últimos 30 días · Hora de Colombia';
   }else{
    if(!Number.isInteger(result.count))throw new Error('Solicitud no válida');
    updated=Date.now();badge.textContent=result.count+' en línea';badge.classList.add('current');
    if(!details)return;
    rows=result.sessions;
    feedback.textContent=(mode==='live'?'Señal en los últimos 5 minutos':'Ingresos de las últimas 72 horas')+' · Hora de Colombia';
   }
   render();
  }catch(error){
   if(id!==sequence||token!==auth.token())return;
   if(!grants)unknown();
   if(details){
    list.replaceChildren();rows=[];
    feedback.textContent=/solicitud no v[aá]lida/i.test(error.message)?
     'Actualiza la implementación del Code.gs central para ver este registro.':
     'No se pudo actualizar. '+error.message;
   }
  }finally{
   if(id===sequence){busy=false;refresh.disabled=false}
  }
 }
 function show(next){
  if(!auth.isAdmin()||(next==='grants'&&!auth.isOwner()))return;
  clear();mode=next;
  for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.report===mode));
  if(!panel.open)panel.showModal();
  load();
 }
 function permissions(){
  const allowed=auth.isAdmin(),token=allowed?auth.token():'';
  badge.hidden=!allowed;
  tabs.find(t=>t.dataset.report==='grants').hidden=!auth.isOwner();
  if(token!==account||!allowed){
   account=token;clear();unknown();
   if(panel.open)panel.close();
   if(allowed)load();
  }
 }
 badge.onclick=()=>show('live');
 for(const tab of tabs)tab.onclick=()=>show(tab.dataset.report);
 refresh.onclick=()=>load();
 search.oninput=()=>{if(rows.length)render()};
 byId('sessionClose').onclick=()=>panel.close();
 panel.onclose=clear;
 function check(){
  if(document.hidden||!auth.isAdmin())return;
  if(Date.now()-updated>150000)unknown();
  if(panel.open||byId('home').classList.contains('active'))load();
 }
 window.addEventListener('skadmin-permissions',permissions);
 window.addEventListener('online',check);
 window.addEventListener('offline',()=>{clear();unknown();if(panel.open)feedback.textContent='Sin conexión. Conéctate para consultar.'});
 document.addEventListener('visibilitychange',check);
 window.setInterval(check,60000);
 permissions();
})();
