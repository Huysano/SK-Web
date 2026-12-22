
(()=>{
'use strict';
const auth=()=>window.SKAdminAuth;
function mount(){
 const home=document.querySelector('#home .homeAccess');
 if(!home||document.getElementById('productionUsersBtn'))return;
 const button=document.createElement('button');
 button.type='button';button.id='productionUsersBtn';button.className='homeAccessBtn';button.innerHTML='<span class="adminAccessLock" aria-hidden="true">🔐</span><span>USUARIOS DE PRODUCCIÓN</span><img class="adminAccessLogo" src="produccion/produccion-perforadora-512.png" width="34" height="34" alt="">';button.style.gridColumn='1 / -1';
 const desmin=document.createElement('button');
 desmin.type='button';desmin.id='desminUsersBtn';desmin.className='homeAccessBtn';
 desmin.innerHTML='<span class="adminAccessLock" aria-hidden="true">🔐</span><span>USUARIOS DE DESMIN</span><img class="adminAccessLogo" src="desmin/icon-192.png?v=20261212-114858" width="34" height="34" alt="">';
 const obras=document.createElement('button');
 obras.type='button';obras.id='obrasUsersBtn';obras.className='homeAccessBtn';
 obras.innerHTML='<span class="adminAccessLock" aria-hidden="true">🔐</span><span>USUARIOS DE SOSTENIMIENTO</span><img class="adminAccessLogo" src="obras-civiles/icon-192.png?v=20261212-101602" width="34" height="34" alt="">';
 const selectivos=document.createElement('button');
 selectivos.type='button';selectivos.id='selectivosUsersBtn';selectivos.className='homeAccessBtn';
 selectivos.innerHTML='<span class="adminAccessLock" aria-hidden="true">🔐</span><span>USUARIOS DE SELECTIVOS</span><img class="adminAccessLogo" src="selectivos/icon-192.png?v=20261212-182716" width="34" height="34" alt="">';
 const row=home.querySelector('.adminAccessRow')||home;
 const labor=row.querySelector('#laborUsersBtn');
 for(const access of [button,selectivos,obras,desmin])row.insertBefore(access,labor);
 const analisis=document.createElement('button');
 analisis.type='button';analisis.id='analisisUsersBtn';analisis.className='homeAccessBtn';
 analisis.setAttribute('aria-haspopup','dialog');
 analisis.innerHTML='<span class="adminAccessLock" aria-hidden="true">🔐</span><span>USUARIOS DE ANÁLISIS DE DATOS</span><svg class="adminAccessLogo" viewBox="0 0 48 48" aria-hidden="true"><rect x="4" y="4" width="40" height="40" rx="9" fill="#eef6fa"/><path d="M14 34v-9m10 9V18m10 16V11" stroke="#176b6b" stroke-width="6"/><path d="M10 37h28" stroke="#193c55" stroke-width="2"/></svg>';
 row.append(analisis);
}

const apps={
 analisis:{name:'Análisis de datos',roles:{reader:'Solo lectura'}},
 labor:{name:'Labor',roles:{reporter:'Registro de reportes',admin:'Administrador'}},
 admin:{name:'SK Web Admin',roles:{assistant:'Auxiliar administrativo',admin:'Administrador'}},
 plaza:{name:'Plaza Blending',roles:{assistant:'Auxiliar',operator:'Bodeguero/a',admin:'Administrador',supervisor:'Supervisor/a'}},
 selectivos:{name:'Selectivos',roles:{warehouse:'Bodeguero/a',assistant:'Auxiliar',admin:'Administrador'}},
 obras:{name:'Sostenimiento',roles:{warehouse:'Bodeguero/a',assistant:'Auxiliar',admin:'Administrador'}},
 desmin:{name:'DESMIN',roles:{warehouse:'Bodeguero/a',assistant:'Auxiliar',admin:'Administrador'}},
 production:{name:'Producción',roles:{mechanic:'Mecánico',warehouse:'Bodeguero/a',mechanic_warehouse:'Mecánico y bodeguero/a',assistant:'Auxiliar',admin:'Administrador'}}
};
window.SKAccessCatalog=apps;
const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const doc=person=>String(person?.documento??person?.document??'').trim();
const personName=person=>String(person?.nombre||person?.name||[person?.primerNombre,person?.segundoNombre,person?.primerApellido,person?.segundoApellido].filter(Boolean).join(' ')).trim();
const productionSelection=row=>row.roles?.includes('mechanic')&&row.roles?.includes('warehouse')?'mechanic_warehouse':row.role;
const labels=(scope,row)=>scope==='production'&&row.roles?.length?row.roles.map(role=>apps.production.roles[role]||role).join(' + '):String(apps[scope].roles[row.role]|| (row.role==='owner'?'Administrador principal':row.role||'Usuario')).trim();
const same=(a,b)=>Boolean((a.personId&&a.personId===b.personId)||(doc(a)&&doc(a)===doc(b)));
function button(label,action){
 const node=document.createElement('button');
 node.type='button';node.textContent=label;node.onclick=action;
 return node;
}
let dialog;
async function open(scope){
 if(!auth()?.isAdmin()||dialog?.open)return;
 const app=apps[scope],satellite=['desmin','obras','selectivos'].includes(scope),analysis=scope==='analisis';
 if(!dialog){
  dialog=document.createElement('dialog');
  dialog.className='appAccessDialog';
  dialog.setAttribute('aria-labelledby','appAccessTitle');
  document.body.append(dialog);
 }
 dialog.innerHTML=`
  <div class="sectionHead"><h2 id="appAccessTitle"></h2><button type="button" data-close>Cerrar</button></div>
  <section class="plazaAccessPeople">
   <h3>Nuevo acceso</h3>
   ${analysis?'<p class="analysisAccessNote">Solo lectura en todas las bodegas. Los administradores de SK Web ya pueden entrar con su cuenta.</p>':''}
   <div class="accessPersonField">
    <label for="accessPersonSearch">FUNCIONARIO</label>
    <input id="accessPersonSearch" type="search" placeholder="Buscar por nombre o documento…" autocomplete="off" aria-controls="accessPersonResults" aria-expanded="false">
    <div id="accessPersonResults" data-results class="accessPersonResults" hidden></div>
   </div>
   <div data-person-info class="accessPersonInfo" hidden>
    <label>DOCUMENTO<input data-document readonly tabindex="-1"></label>
    <label>EMPRESA DEL FUNCIONARIO<input data-company readonly tabindex="-1"></label>
   </div>
  </section>
  <section data-manage class="plazaAccessPeople" hidden></section>
  <p role="status" aria-live="polite"></p><div data-copy></div>
  <section class="plazaAccessPeople">
   <h3>Accesos activos</h3><div data-active class="list"></div>
  </section>
  <details data-invitations hidden>
   <summary></summary><div data-pending class="list"></div>
  </details>`;
 const find=selector=>dialog.querySelector(selector);
 const active=find('[data-active]'),results=find('[data-results]'),manage=find('[data-manage]'),search=find('#accessPersonSearch'),status=find('[role=status]'),copy=find('[data-copy]'),info=find('[data-person-info]');
 const invitations=find('[data-invitations]'),pending=find('[data-pending]');
 find('h2').textContent='Accesos a '+app.name;
 find('[data-close]').onclick=()=>dialog.close();
 const request=(action,data)=>auth().request(action,data);
 const current=()=>dialog.open&&dialog.querySelector('[data-active]')===active&&auth()?.isAdmin();
 const reload=()=>{dialog.close();return open(scope)};
 const expiredSession=error=>/sesi[oó]n.*(?:venci|caduc|expir)|inicia sesi[oó]n/i.test(error?.message||'');
 let people=[],selected=null,inviteUrl='',busy=false,adminRoles=['assistant'],warehouseV1=false;
 let access=null;
 function clearInvite(){inviteUrl='';copy.replaceChildren()}
 function identity(p){return [personName(p)||p.username||'Sin nombre',doc(p),p.cargo].filter(Boolean).join(' · ')}
 function showResults(show){results.hidden=!show;search.setAttribute('aria-expanded',String(show))}
 function showPerson(row){
  const person=people.find(p=>same({personId:p.id,document:doc(p)},row));
  search.value=personName(row)||doc(row);showResults(false);
  find('[data-document]').value=doc(row);
  find('[data-company]').value=row.empresa||person?.empresa||'';
  info.hidden=false;
 }
 function clearSelection(){
  selected=null;search.value='';info.hidden=true;manage.hidden=true;manage.replaceChildren();
  find('[data-document]').value='';find('[data-company]').value='';showResults(false);
 }
 function renderActive(){
  active.replaceChildren();pending.replaceChildren();
  invitations.hidden=true;
  if(!access){active.textContent='No se pudieron cargar los accesos de esta app.';return}
  for(const row of access){
   const card=document.createElement('div');
   card.className=row.pending?'accessInviteCard':'accessUserCard';
   const name=document.createElement('b'),roles=document.createElement('p');
   name.textContent=identity(row);
   roles.textContent=(row.pending?'Invitación pendiente de activar · ':app.name+' — ')+labels(scope,row);
   card.append(name,roles);
   if(row.role!=='owner'){
    const actions=document.createElement('div');
    actions.className='accessCardActions';
    actions.append(
     button(row.pending?'Renovar enlace':'Restablecer acceso',()=>generate(row,scope==='production'?productionSelection(row):row.role)),
     button('Gestionar accesos',()=>choose(row,true)),
     button(row.pending?'Cancelar invitación':'Quitar acceso',()=>disable(row))
    );
    card.append(actions);
   }
   (row.pending?pending:active).append(card);
  }
  if(!active.childElementCount)active.textContent='No hay accesos activos.';
  if(pending.childElementCount){
   invitations.querySelector('summary').textContent='Invitaciones pendientes ('+pending.childElementCount+')';
   invitations.hidden=false;
  }else invitations.open=false;
 }
 function eligible(person){return person.active!==false&&doc(person)&&(scope!=='admin'||normalize(person.area).replace(/\s+/g,' ')==='seguridad fisica')}
 function renderSearch(){
  results.replaceChildren();
  const query=normalize(search.value);
  if(scope!=='labor'&&!access)results.textContent='Carga los accesos activos antes de conceder un acceso.';
  else{
   const matches=people.filter(person=>eligible(person)&&normalize([personName(person),doc(person)].join(' ')).includes(query)&&!access?.some(row=>same(row,{personId:person.id,document:doc(person)}))).sort((a,b)=>personName(a).localeCompare(personName(b),'es',{sensitivity:'base'}));
   for(const person of matches.slice(0,60)){
    const row=button('',()=>choose({...person,personId:person.id},false)),name=document.createElement('b'),documentNumber=document.createElement('span');
    name.textContent=personName(person)||'Sin nombre';documentNumber.textContent=doc(person);
    row.append(name,documentNumber);results.append(row);
   }
   if(!matches.length)results.textContent='No hay colaboradores disponibles que coincidan.';
  }
  showResults(document.activeElement===search);
 }
 function addRoleLookup(row){
  if(!row.personId)return;
  const result=document.createElement('div');
  result.setAttribute('data-role-report','');result.setAttribute('aria-live','polite');
  manage.append(button('Ver roles en las apps',()=>run('Consultando roles…',async()=>{
   result.replaceChildren();
   const data=await request('appRolesForPerson',{personId:row.personId});
   if(!current()||selected!==row)return;
   if(data.personId!==row.personId||!Object.keys(apps).every(key=>['selectivos','analisis'].includes(key)&&data.roles?.[key]===undefined||Array.isArray(data.roles?.[key])))throw new Error('Actualiza la implementación de Code.gs para consultar los roles.');
   for(const [key,app] of Object.entries(apps)){
    const entry=document.createElement('p'),roles=data.roles[key];
    if(!roles){entry.textContent=app.name+' · Actualiza Code.gs para consultar el acceso.';result.append(entry);continue}
    entry.textContent=app.name+' · '+(roles.length?roles.map(role=>labels(key,{role})).join(' + '):'Sin acceso activo vinculado a este documento');
    result.append(entry);
   }
   if(!data.roles.admin.length){
    const hint=document.createElement('p');hint.className='hint';
    hint.textContent='Las cuentas principales creadas con un nombre de usuario se consultan en Usuarios de Web Admin.';
    result.append(hint);
   }
   const missing=Object.keys(apps).filter(key=>!data.roles[key]).map(key=>apps[key].name);
   status.textContent=missing.length?'Actualiza el servicio central para incluir '+missing.join(' y ')+'.':'Roles confirmados por la base central.';
  })),result);
 }
 function choose(row,existing){
  if(busy)return;
  selected=row;showPerson(row);clearInvite();status.textContent='';manage.hidden=false;
  const title=document.createElement('h3');
  title.textContent=(existing?'Gestionar accesos de ':'Nuevo acceso para ')+identity(row);
  manage.replaceChildren(title);
  if(analysis){
   const invite=button(existing?(row.pending?'Renovar enlace':'Restablecer acceso'):'Generar enlace de solo lectura',()=>generate(row,'reader'));
   manage.append(invite);
   if(existing)manage.append(button(row.pending?'Cancelar invitación':'Quitar acceso',()=>disable(row)));
   addRoleLookup(row);
   invite.focus({preventScroll:true});manage.scrollIntoView({block:'nearest'});return;
  }
  if(scope==='labor'){
   const role=document.createElement('select'),label=document.createElement('label');
   label.textContent='Rol en Labor';
   for(const [key,name] of Object.entries(app.roles))role.add(new Option(name,key));
   role.value=row.role||'reporter';label.append(role);manage.append(label);
   const invite=button('Generar enlace de Labor',()=>generate(row,role.value));
   invite.disabled=!access;
   manage.append(invite);
   if(invite.disabled){
    const note=document.createElement('p');
    note.textContent='Para generar el enlace, primero hay que verificar los accesos de Labor.';
    manage.append(note);
   }
   if(existing&&!row.pending){
    const save=button('Guardar rol',()=>run('Guardando rol…',async()=>{
     const requested=role.value;
     const result=await request('laborChangeActiveRole',{document:doc(row),personId:row.personId,previousRole:row.role,role:requested});
     if(!current()||selected!==row)return;
     if(result.personId!==row.personId||result.scope!=='labor'||result.role!==requested)throw new Error('La base central no confirmó el rol de Labor. Revisa la implementación de Code.gs.');
     manage.querySelector('[data-role-report]')?.replaceChildren();
     row.role=requested;role.value=requested;clearInvite();clearSelection();renderActive();
     status.textContent='Rol guardado. Sincroniza Labor para aplicarlo en la sesión abierta.';
    }));
    role.onchange=()=>{save.hidden=role.value===row.role};
    save.hidden=true;manage.append(save);
   }
   if(existing)manage.append(button(row.pending?'Cancelar invitación':'Quitar acceso a Labor',()=>disable(row)));
   addRoleLookup(row);
   if(!invite.disabled)invite.focus({preventScroll:true});manage.scrollIntoView({block:'nearest'});return;
  }
  const role=document.createElement('select'),label=document.createElement('label');
  label.textContent='Rol en '+app.name;
  for(const key of scope==='plaza'?['assistant','operator','admin']:Object.keys(app.roles))role.add(new Option(app.roles[key],key));
  if(scope==='plaza'&&row.role==='supervisor')role.add(new Option(app.roles.supervisor,'supervisor'));
  role.value=satellite&&!existing?'warehouse':(scope==='production'?productionSelection(row):row.role)||'assistant';label.append(role);manage.append(label);
  if(scope==='admin'&&!adminRoles.includes('admin')){
   const note=document.createElement('p');note.className='hint';note.textContent='Para habilitar el rol Administrador, actualiza Code.gs y publica una nueva versión del servicio central.';manage.append(note);
  }
  if(scope==='plaza'&&existing){
   const saveRole=button('Guardar rol',()=>run('Guardando rol…',async()=>{
    const person=people.find(p=>p.id===row.personId),updated=await window.SKPlazaAccess.changeActiveRole(person,role.value);
    Object.assign(person,updated);Object.assign(row,{plazaRole:updated.plazaRole,role:updated.plazaRole});
    if(!current())return;
    manage.querySelector('[data-role-report]')?.replaceChildren();
    clearInvite();clearSelection();renderActive();
    status.textContent='Rol guardado. Sincroniza Plaza Blending para aplicarlo en la sesión abierta.';
   }));
   saveRole.hidden=true;
   role.onchange=()=>{saveRole.hidden=role.value===row.role};
   manage.append(saveRole);
  }
  if(existing&&row.personId&&['admin','production','desmin','obras','selectivos'].includes(scope)){
   const previous=()=>scope==='production'?productionSelection(row):row.role;
   const save=button('Guardar rol',()=>run('Guardando rol…',async()=>{
    const requested=role.value;
    const result=await request('changeAppActiveRole',{scope,personId:row.personId,userId:row.id,role:requested,previousRole:previous()});
    if(!current()||selected!==row)return;
    const confirmed=scope==='production'?productionSelection(result):result.role;
    if(result.personId!==row.personId||result.scope!==scope||confirmed!==requested)throw new Error('La base central no confirmó el rol. Revisa la implementación de Code.gs.');
    manage.querySelector('[data-role-report]')?.replaceChildren();
    Object.assign(row,{role:result.role,roles:result.roles});role.value=confirmed;clearInvite();clearSelection();renderActive();
    status.textContent='Rol guardado. Vuelve a ingresar a '+app.name+' con la misma contraseña.';
   }));
   role.onchange=()=>{save.hidden=role.value===previous()};save.hidden=true;manage.append(save);
  }
  manage.append(button(existing?'Generar enlace con el rol seleccionado':'Generar enlace',()=>generate(row,role?.value||row.role)));
  if(existing)manage.append(button('Quitar acceso',()=>disable(row)));
  addRoleLookup(row);
  role.focus({preventScroll:true});
  manage.scrollIntoView({block:'nearest'});
 }
 async function run(message,fn){
  if(busy)return;
  busy=true;manage.inert=true;search.disabled=true;status.textContent=message;
  try{await fn()}catch(error){status.textContent=error.message||String(error)}finally{busy=false;manage.inert=false;search.disabled=analysis&&!access}
 }
 function generate(row,role){
  if(busy||!access)return;
  clearInvite();
  if(scope==='admin'&&role==='admin'&&!adminRoles.includes('admin')){status.textContent='Actualiza Code.gs y su implementación antes de generar un acceso de Administrador.';return}
  if(!row.personId){status.textContent='Esta cuenta no está vinculada a un colaborador de Personal.';return}
  run('Generando invitación para '+identity(row)+'…',async()=>{
   const data={scope,personId:row.personId};
   if(analysis){data.analisisRole='reader';data.document=doc(row)}
   if(satellite)data[scope+'Role']=role;
   if(scope==='labor')data.laborRole=role||'reporter';
   if(scope==='admin')data.adminRole=role||'assistant';
   if(scope==='plaza')data.plazaRole=role;
   if(scope==='production'){data.productionRoles=role==='mechanic_warehouse'?['mechanic','warehouse']:[role];data.productionRole=role==='mechanic_warehouse'?'mechanic':role;if(!warehouseV1&&data.productionRoles.includes('warehouse'))throw new Error('Actualiza Code.gs para habilitar Bodega y los roles combinados.');}
   let result;
   if(scope==='plaza'||analysis){
    await auth().waitForLoginRenewal?.();
    if(!current())return;
   }
   try{result=await request('accessInvitationCreate',data)}
   catch(error){
    if((scope==='plaza'||analysis)&&current()&&expiredSession(error)){
     copy.append(button('Renovar sesión de Admin',async()=>{
      dialog.close();
      const renewed=await auth().renewForSync();
      if(dialog.open||dialog.querySelector('[data-active]')!==active||!auth()?.isAdmin())return;
      dialog.showModal();
      if(renewed){clearInvite();status.textContent='Sesión renovada. Vuelve a generar el enlace para '+identity(row)+'.'}
     }));
    }
    throw error;
   }
   if(!current())return;
   if(analysis&&(result.scope!==scope||result.analisisRole!=='reader'||String(result.document)!==doc(row)))throw new Error('La central no confirmó el acceso de solo lectura para este documento. Sincroniza Personal y vuelve a intentarlo.');
   if(scope==='labor'&&result.scope!=='labor')throw new Error('El servicio central no confirmó una invitación de Labor.');
   if(scope==='labor'&&(result.laborRole??'reporter')!==data.laborRole)throw new Error('El servicio no confirmó el rol de Labor. Actualiza la implementación de Code.gs.');
   if(scope==='admin'&&((result.adminRole&&result.adminRole!==data.adminRole)||(data.adminRole==='admin'&&result.adminRole!=='admin')))throw new Error('El servicio no confirmó el rol seleccionado. Actualiza Code.gs y su implementación.');
   if(scope==='plaza'&&result.plazaRole!==role)throw new Error('El servicio devolvió un rol distinto. Revisa la versión de Code.gs.');
   if(scope==='production'&&(result.productionRole!==data.productionRole||(data.productionRoles.includes('warehouse')&&JSON.stringify(result.productionRoles)!==JSON.stringify(data.productionRoles))))throw new Error('Actualiza y despliega Code.gs para asignar roles de Producción.');
   if(satellite&&(result.scope!==scope||result[scope+'Role']!==role))throw new Error('La base central no confirmó el rol en '+app.name+'.');
   if(!result.token)throw new Error('El servicio no devolvió una invitación.');
   const url=new URL('crear-acceso.html',location.href);
   url.searchParams.set('app',scope);
   url.hash='invite='+encodeURIComponent(result.token);
   if(scope==='labor'||analysis){
    const invitedRole=analysis?data.analisisRole:data.laborRole;
    const account=access.find(other=>same(other,row));
    if(!account){
     access.push({...row,role:invitedRole,pending:true,...(analysis?{revision:result.revision}:{})});renderActive();
    }else if(account.pending){
     if(analysis)account.revision=result.revision;
     account.role=invitedRole;renderActive();
    }
   }
   clearSelection();inviteUrl=url.href;
   status.textContent='Invitación para '+identity(row)+'. Válida durante 24 horas y para un solo uso.';
   copy.append(button('Copiar enlace',async()=>{
    try{await navigator.clipboard.writeText(inviteUrl);status.textContent='Enlace copiado.'}
    catch{
     const field=document.createElement('textarea');
     field.value=inviteUrl;field.readOnly=true;
     field.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';
     dialog.append(field);field.select();field.setSelectionRange(0,field.value.length);
     let copied=false;
     try{copied=document.execCommand('copy')}catch{}finally{field.remove()}
     status.textContent=copied?'Enlace copiado.':'El navegador no permitió copiar. Vuelve a intentarlo desde el botón.';
    }
   }));
   copy.scrollIntoView({block:'nearest'});
  });
 }
 function disable(row){
  const cancelInvite=(scope==='labor'||analysis)&&row.pending;
  const question=cancelInvite?'¿Cancelar la invitación de '+identity(row)+' a '+app.name+'?':'¿Quitar a '+identity(row)+' el acceso a '+app.name+'?';
  if(busy||!confirm(question))return;
  clearInvite();
  run('Quitando acceso…',async()=>{
   if(analysis)await request('analisisDisable',{document:doc(row),personId:row.personId,pending:row.pending===true,revision:row.revision});
   if(scope==='labor')await request('laborDisable',{document:doc(row)});
   if(scope==='admin')await request('adminUserDisable',{id:row.id});
   if(satellite)await request(scope+'Disable',{document:doc(row)});
   if(scope==='production')await request('productionDisable',{document:doc(row)});
   if(scope==='plaza'){
    await request('plazaUserAdmin',{document:doc(row),enabled:false});
    for(const person of people.filter(person=>doc(person)===doc(row))){
     await put('personal',{...person,plazaEnabled:false,plazaRole:'',updatedAt:new Date().toISOString()});
    }
   }
   if(!current())return;
   access=access.filter(other=>other!==row);
   if(selected===row)clearSelection();
   renderActive();renderSearch();status.textContent=cancelInvite?'Invitación cancelada.':'Acceso retirado.';
  });
 }
 search.oninput=()=>{
  if(analysis&&!access)return;
  if(selected&&search.value===(personName(selected)||doc(selected)))return;
  selected=null;manage.hidden=true;manage.replaceChildren();clearInvite();status.textContent='';
  info.hidden=true;find('[data-document]').value='';find('[data-company]').value='';renderSearch();
 };
 search.onfocus=()=>{if(!selected)renderSearch()};
 search.onkeydown=event=>{
  if(event.key==='ArrowDown'){event.preventDefault();renderSearch();results.querySelector('button')?.focus()}
 };
 // Mantén el foco hasta recibir el clic. Un desplazamiento táctil no elige a nadie.
 results.onpointerdown=event=>{
  if(event.button===0&&event.target.closest('button'))event.preventDefault();
 };
 dialog.onpointerdown=event=>{if(!find('.accessPersonField').contains(event.target))showResults(false)};
 dialog.onkeydown=event=>{
  if(event.key==='Escape'&&!results.hidden){event.preventDefault();event.stopPropagation();search.focus();showResults(false)}
 };
 find('.accessPersonField').onfocusout=event=>{
  if(event.relatedTarget&&!find('.accessPersonField').contains(event.relatedTarget))showResults(false);
 };
 dialog.showModal();
 async function loadPeople(){
  people=(await all('personal')).filter(person=>!person.deleted).sort((a,b)=>String(a.nombre||'').localeCompare(String(b.nombre||''),'es'));
 }
 async function loadUsers(){
  await auth().waitForLoginRenewal?.();
  if(!current())return;
  const result=await request(scope==='admin'?'adminUsersList':scope+'Users');
  if(!Array.isArray(result?.users)||result.scope&&result.scope!==scope)throw new Error('El servicio no confirmó la lista de accesos de '+app.name+'.');
  if(analysis&&(result.scope!==scope||result.users.some(row=>!row?.personId||!row.document||row.role!=='reader')))throw new Error('La central no confirmó la lista de accesos de solo lectura.');
  return result;
 }
 function applyUsers(result){
  if(analysis){
   const byId=new Map(people.map(person=>[person.id,person]));
   access=result.users.filter(row=>row.enabled!==false).map(row=>{
    const person=byId.get(row.personId);
    return {...(doc(person)===doc(row)?person:{}),...row,pending:row.pending===true};
   }).sort((a,b)=>identity(a).localeCompare(identity(b),'es'));
   return;
  }
  if(scope==='admin'&&Array.isArray(result.adminRoles))adminRoles=result.adminRoles;
  if(scope==='production')warehouseV1=result.warehouseV1===true;
  access=result.users.filter(row=>!row.pending&&(scope==='admin'?row.enabled===true:row.enabled!==false)).map(row=>{
   const person=people.find(p=>same({personId:p.id,document:doc(p)},row));
   if(scope==='admin')return {...row,personId:row.personId||person?.id,document:doc(row)||doc(person),cargo:row.cargo||person?.cargo};
   return {...person,...row,nombre:person?.nombre||row.name||row.nombre,role:row.role||'assistant',pending:false};
  }).filter(row=>!satellite||row.active!==false);
 }
 if(scope==='labor'){
  search.disabled=true;
  active.textContent='Cargando usuarios e invitaciones de Labor…';
  try{await loadPeople()}
  catch(error){
   if(current()){
    status.textContent='No se pudo cargar Personal en este dispositivo.';
    active.replaceChildren(button('Reintentar consulta',reload));
   }
   return;
  }
  if(!current())return;
  search.disabled=false;
  renderSearch();
  async function loadLaborUsers(){
   active.textContent='Cargando usuarios e invitaciones de Labor…';
   try{
    await auth().waitForLoginRenewal?.();
    if(!current())return;
    const result=await request('laborUsers');
    if(!current())return;
    if(result?.scope!=='labor'||!Array.isArray(result.users))throw new Error('El servicio central no confirmó los usuarios de Labor.');
    const byId=new Map(people.map(p=>[p.id,p]));
    access=result.users.filter(row=>row.enabled!==false)
     .map(row=>({...byId.get(row.personId),...row,pending:row.pending===true}))
     .filter(row=>row.pending||row.active!==false)
     .sort((a,b)=>identity(a).localeCompare(identity(b),'es'));
    renderActive();
    if(selected){
     const existing=access.find(row=>same(row,selected));
     if(existing){
      clearSelection();status.textContent=identity(existing)+(existing.pending?' ya tiene una invitación pendiente.':' ya tiene acceso a Labor.');
     }else choose(selected,false);
    }else renderSearch();
   }catch(error){
    if(!current())return;
    const detail=/solicitud no válida/i.test(error.message)?'Actualiza la implementación de Code.gs para habilitar Labor.':error.message;
    active.textContent=['No se pudieron verificar los accesos de Labor.',detail].filter(Boolean).join(' ');
    active.append(button('Reintentar consulta',loadLaborUsers));
   }
  }
  await loadLaborUsers();
  return;
 }
 if(scope==='plaza'){
  // El acceso de Plaza ya está en Personal y puede consultarse sin conexión.
  await run('Cargando Personal…',async()=>{
   try{await loadPeople()}
   catch(error){copy.append(button('Reintentar consulta',reload));throw error}
   if(!current())return;
   access=people.filter(person=>person.plazaEnabled===true&&doc(person))
    .map(person=>({...person,personId:person.id,role:window.SKPlazaAccess.accessRole(person),pending:false}));
   renderActive();renderSearch();status.textContent='';
  });
  return;
 }
 await run('Cargando Personal y accesos…',async()=>{
  const [local,remote]=await Promise.allSettled([loadPeople(),loadUsers()]);
  if(!current())return;
  if(remote.status==='fulfilled')applyUsers(remote.value);
  renderActive();renderSearch();
  if(scope==='production'){
   const section=document.createElement('section');section.className='plazaAccessPeople accessWarehouse';section.append(Object.assign(document.createElement('h3'),{textContent:'Bodega de Producción'}));
   const settings=remote.status==='fulfilled'?remote.value.warehouseSettings:null;
   const settingsReady=warehouseV1&&typeof settings?.enabled==='boolean';
   const note=document.createElement('p');section.append(note);
   if(remote.status==='rejected')note.textContent='No se pudo consultar la activación de la bodega. Revisa el detalle de la consulta.';
   else if(!warehouseV1)note.textContent='Actualiza Code.gs y publica su nueva versión para habilitar Bodega.';
   else if(!settingsReady){note.textContent='El servicio respondió sin el estado de activación de la bodega.';section.append(button('Reintentar consulta',reload));}
   else note.textContent=settings.enabled?'Ingresos automáticos desde '+new Date(settings.transferStartAt).toLocaleString('es-CO',{timeZone:'America/Bogota'})+'. Las cantidades pertenecen únicamente a Producción.':'Al activar, solo se incorporarán nuevas salidas de Plaza. Las entregas históricas no se volverán a sumar.';
   if(settingsReady&&!settings.enabled)section.append(button('ACTIVAR BODEGA DE PRODUCCIÓN',()=>{
    if(!confirm('¿Activar Bodega de Producción? Solo se incorporarán salidas de Plaza registradas desde la activación. Los saldos actuales de repuestos se conservan; registra las aperturas de otros elementos en Producción.'))return;
    run('Activando bodega…',async()=>{const result=await request('productionWarehouseConfigure',{enabled:true});Object.assign(settings,result.warehouseSettings);status.textContent='Bodega activada. Los saldos de Producción no se comparten con Plaza.';dialog.close();open(scope);});
   }));
   const label=document.createElement('label'),toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=settings?.allowSpareDelivery===true;toggle.disabled=!settingsReady;label.append(toggle,document.createTextNode('Permitir entregar repuestos YT y Columna desde Bodega de Producción'));section.append(label);
   toggle.onchange=()=>{const value=toggle.checked;run('Guardando permiso…',async()=>{try{const result=await request('productionWarehouseConfigure',{allowSpareDelivery:value});toggle.checked=result.warehouseSettings.allowSpareDelivery;status.textContent='Permiso actualizado. Producción lo recibirá al sincronizar.';}catch(error){toggle.checked=!value;throw error}})};
   dialog.append(section);
  }
  const failures=new Map();
  for(const [name,result] of [['Personal local',local],[app.name,remote]]){
   if(result.status!=='rejected')continue;
   const reason=String(result.reason?.message||result.reason||'No se pudo completar la consulta.');
   const message=/failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(reason)?'No se pudo conectar con el servicio. Comprueba la conexión a internet.':reason;
   failures.set(message,[...(failures.get(message)||[]),name]);
  }
  status.textContent=Array.from(failures,([message,names])=>names.join(' y ')+' · '+message).join(' ');
  if(failures.size){
   copy.append(button('Reintentar consulta',reload));
   if(remote.status==='rejected'&&expiredSession(remote.reason)){
    copy.append(button('Renovar sesión de Admin',async()=>{
     dialog.close();
     await auth().renewForSync();
     if(auth()?.isAdmin()&&!dialog.open)open(scope);
    }));
   }
  }
 });
}
document.addEventListener('click',event=>{
 const trigger=event.target.closest('#adminUsersBtn,.plazaAccessBtn,#productionUsersBtn,#desminUsersBtn,#obrasUsersBtn,#selectivosUsersBtn,#laborUsersBtn,#analisisUsersBtn');
 if(!trigger||!auth()?.isAdmin())return;
 event.preventDefault();event.stopImmediatePropagation();
 open(trigger.id?trigger.id.replace(/UsersBtn$/,''):'plaza');
},true);
function permissions(){
 mount();
 const allowed=auth()?.isAdmin();
 if(allowed&&location.hash==='#adminUserManagement'){
  const panel=document.getElementById('adminUserManagement');
  if(panel){
   panel.open=true;
   panel.querySelector('summary')?.focus();
   history.replaceState(history.state,'',location.pathname+location.search);
  }
 }
 if(!allowed&&dialog?.open)dialog.close();
 for(const id of ['productionUsersBtn','desminUsersBtn','obrasUsersBtn','selectivosUsersBtn','analisisUsersBtn']){
  const button=document.getElementById(id);if(!button)continue;
  button.hidden=!allowed;
  if(button.hidden)button.style.setProperty('display','none','important');else button.style.removeProperty('display');
 }
}
window.addEventListener('skadmin-permissions',permissions);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',permissions);else permissions();
})();
