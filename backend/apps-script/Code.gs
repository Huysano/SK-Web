function ownerMine(asset) {
  const value=String(asset?.mina||'').trim()||String(asset?.minaOrigen||'').trim();
  const key=value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
  return !key||/^(?:sandrak|sk|sk37)$/.test(key.replace(/[.\s-]/g,''))?'sandra k':key;
}
function isYtClass(value) {
  return /^yt(?:[.\s-]*(?:28|29))?$/i.test(String(value??'').trim());
}
function ytClassNumber(row) {
  const text=value=>String(value??'').trim();
  const value=text(row.numeroClase)||text(row.numeroYT);
  // Prioridad de consecutivos provisionales.
  if(/^[a-z]*\d+[a-z]*$/i.test(value))return value;
  const order=text(row.orden);
  if(/^\d+$/.test(order))return order;
  return /^[ivxlcdm]+$/i.test(value)?'':value;
}
function nextYtNumber(rows,asset) {
  const mine=ownerMine(asset);
  let highest=0;
  for(const row of rows){
    if(!row||row.deleted||!isYtClass(row.clase)||ownerMine(row)!==mine)continue;
    const value=ytClassNumber(row);
    if(asset.id&&asset.id===row.id&&value)return value;
    if(/^\d+$/.test(value))highest=Math.max(highest,Number(value));
  }
  if(!Number.isSafeInteger(highest+1))throw new Error('Revisa el último número de clase de las YT de esta mina.');
  return String(highest+1);
}
function mineIdentifierConflict(rows,asset,old) {
  if(asset.deleted)return null;
  const key=value=>String(value??'').trim().toLowerCase(),type=key(asset.clase),mine=ownerMine(asset);
  const yt=isYtClass(asset.clase);
  const sameGroup=row=>(yt?isYtClass(row.clase):key(row.clase)===type)&&ownerMine(row)===mine;
  const number=row=>{
    if(!yt)return key(row.numeroClase||row.numeroYT)||key(row.orden);
    const value=key(ytClassNumber(row));
    return /^\d+$/.test(value)?value.replace(/^0+(?=\d)/,''):value;
  };
  const physical=row=>row.marcaActual||row.marcaInterna||(yt&&/^[ivxlcdm]+$/i.test(key(row.numeroYT))?row.numeroYT:'');
  const markNumber=row=>row.numeroMarcaActual||row.marcaAnterior;
  const fields=[['NÚMERO DE CLASE',number],['MARCA ACTUAL',physical]];
  if(/^(?:yt(?:\b|\d)|columnas?\b)/.test(type))fields.push(['NÚMERO DE MARCA',markNumber]);
  for(const [field,read] of fields){
    const value=read(asset),token=key(value);
    if(!token||token==='no aplica'||old&&sameGroup(old)&&key(read(old))===token)continue;
    const found=rows.find(row=>row&&!row.deleted&&(!asset.id||row.id!==asset.id)&&sameGroup(row)&&key(read(row))===token);
    if(found)return {field,value,found};
  }
  return null;
}

function automaticClassNumberEligible_(clase){return (value=>{const type=String(value??'').trim().toLowerCase();return isYtClass(type)||!!type&&!/^(?:autorrescatador(?:es)?\b|yt(?:\b|\d)|columnas?\b)/i.test(type)})(clase);}

  function automaticClassNumber_(rows, asset) {
    if(isYtClass(asset.clase))return nextYtNumber(rows,asset);
    const key=value=>String(value??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
    const number=row=>String(row.numeroClase||row.numeroYT||row.orden||'').trim();
    const old=rows.find(row=>row.id&&row.id===asset.id&&key(row.clase)===key(asset.clase));
    if(old&&number(old))return number(old);
    const peers=rows.filter(row=>key(row.clase)===key(asset.clase)&&ownerMine(row)===ownerMine(asset));
    const used=new Set(peers.map(number).filter(value=>/^\d+$/.test(value)).map(Number));
    if(old){const missing=peers.filter(row=>!number(row)).sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))||String(a.id).localeCompare(String(b.id)));let next=1;for(const row of missing){while(used.has(next))next++;if(row.id===asset.id)return String(next);used.add(next++);}}
    return String(Math.max(peers.length,0,...used)+1);
  }

const CLOUD_FILE='sk-web-central.json';
const PLAZA_READ=['warehouseQuantityHistory','personal','assets','inventoryCriteria','inventoryStock','blendingIncomes','blendingDeliveries'];
const PLAZA_WRITE=['blendingIncomes','blendingDeliveries'];
function doGet(){return json_({ok:true,service:'SK Web Sync',time:new Date().toISOString()})}
// Validación de textos
function createRecordTextLimits(){
 'use strict';
 const normalized=key=>String(key||'').normalize('NFD').replace(/[\u0300-\u036f\W_]/g,'').toLowerCase();
 const isNote=key=>/^(?:observacion(?:es)?|notas?|notes?|comments?|comentarios?)$/.test(normalized(key));
 function limit(key){
  const field=normalized(key);
  if(isNote(field))return 150;
  if(/url|enlace|link|^imagen(?:ficha)?$|^ciimagenficha$|^(?:image|photo|foto)$/.test(field))return 4096;
  if(/serial|^(?:codigo|code|partno|partnumber|numeroclase|numeroyt|marcaactual|marcainterna|marcaprevia|marcaanterior|nuevamarca|corte)$/.test(field))return 120;
  if(/^(?:(?:primer|segundo)(?:nombre|apellido)|empresa|cargo|area|clase|modelo|fabricante|ubicacion)$/.test(field))return 160;
  if(/^(?:telefono|phone|mobile|movil)$/.test(field))return 40;
  if(/^(?:asunto|titulo|title|dirigidoa|motivo)$/.test(field))return 240;
  return 500;
 }
 function error(message){throw new Error(message)}
 function check(record,previous,options={}){
  // Límite por registro.
  const budget=options.budget||65536;
  let cost=0,oldCost;
  function size(value){
   if(typeof value==='string')return value.length+1;
   if(!value||typeof value!=='object')return 1;
   return Object.keys(value).reduce((n,k)=>n+k.length+1+size(value[k]),1);
  }
  function charge(count){
   cost+=count;
   if(cost<=budget)return;
   if(oldCost===undefined)oldCost=previous?size(previous):0;
   if(cost>Math.max(budget,oldCost))error('El registro es demasiado extenso. Reduce el texto o la cantidad de detalles.');
  }
  function visit(value,old,key,depth){
   if(depth>32)error('La estructura del registro es demasiado profunda.');
   if(typeof value==='string'){
    const max=limit(key);
    if(value.length>max&&value!==old){
     const label=isNote(key)?'Observaciones':String(key||'Texto').slice(0,60);
     error(label+' admite hasta '+max+' caracteres.');
    }
    charge(value.length+1);return;
   }
   charge(1);
   if(!value||typeof value!=='object')return;
   const array=Array.isArray(value);
   for(const name in value){
    if(!Object.prototype.hasOwnProperty.call(value,name))continue;
    if(name.length>256)error('El nombre de un campo es demasiado largo.');
    charge(name.length+1);
    visit(value[name],old&&Object.prototype.hasOwnProperty.call(old,name)?old[name]:undefined,array?key:name,depth+1);
   }
  }
  visit(record,previous,'Registro',0);
 }
 return {limit,isNote,check};
}

const RECORD_TEXT_RULES_=createRecordTextLimits();
function checkPendingText_(incoming,cloud){
 for(const [name,entries] of Object.entries(incoming||{})){
  if(!Array.isArray(entries))continue;
  let prior;
  for(const row of entries){
   if(!row||row.syncState!=='pending')continue;
   try{RECORD_TEXT_RULES_.check(row)}
   catch(error){
    if(!prior)prior=new Map((Array.isArray(cloud[name])?cloud[name]:[]).map(item=>[item.id,item]));
    const saved=prior.get(row.id);
    if(!saved)throw error;
    RECORD_TEXT_RULES_.check(row,saved);
   }
  }
 }
}
function checkDirectRecordText_(q){

 const actions=['plazaCollaborator','adminUserSave','accessInvitationCreate','adminCargoAdd','adminSetInventoryQuantity','adminWarehouseQuantityV1','adminCorrectAssetMark','adminReleaseLegacyMark','adminReverseMovement','adminReverseMovementV2'];
 if(actions.includes(q.action)){
  const record=Object.assign({},q);delete record.token;delete record.key;delete record.password;delete record.pin;
  RECORD_TEXT_RULES_.check(record);
 }
}

let adminReadContext_=null;
function doPost(e){adminReadContext_=null;try{const q=JSON.parse(e.postData.contents||'{}');
if(['adminFormatsListV1','adminCargoSearch'].includes(q.action))adminReadContext_={id:'',data:null};
checkDirectRecordText_(q);
if(q.sessionScope==='analisis'&&['skAnalisisV1','historyQueryV1'].includes(q.action))return analisisConsulta_(q);
if(q.action==='analisisLogin')return analisisLogin_(q);
if(q.action==='analisisWhoAmI')return json_({ok:true,scope:'analisis',...analisisSession_(q.token)});
if(q.action==='analisisLogout')return analisisLogout_(q.token);
if(q.action==='analisisUsers'||q.action==='analisisDisable')return analisisAccessAdmin_(q,verifyAdminToken_(q.token));
if(q.action==='adminDriveV1')return adminDrive_(q,verifyAdminToken_(q.token));
if(q.action==='adminCloseTestAssetV1')return adminCloseTestAsset_(q,verifyAdminToken_(q.token));
if(q.action==='historyQueryV1'){if(typeof historyQuery_!=='function')throw new Error('Instala el módulo de historial en el servicio central.');return historyQuery_(q);}
if(q.action==='sessionPulse'||q.action==='sessionLogout')return presenceSignal_(q);
if(q.action==='sessionReport'||q.action==='delegatedAccessReport'){
 const actor=verifyAdminToken_(q.token);
 return q.action==='sessionReport'?presenceReport_(q,actor):delegatedAccessReport_(actor);
}
if(q.action==='laborLogin')return laborLogin_(q);if(q.action==='laborRoleDirectory')return laborRoleDirectory_(q);if(q.action==='workFrontSync')return workFrontSync_(q);if(q.action==='selectivosLogin')return productionLogin_(q,'selectivos');if(q.action==='selectivosWarehouseSync')return productionWarehouseSync_(q,SELECTIVOS_);if(q.action==='obrasLogin')return productionLogin_(q,'obras');if(q.action==='obrasWarehouseSync')return productionWarehouseSync_(q,OBRAS_);if(q.action==='desminLogin')return productionLogin_(q,'desmin');if(q.action==='desminWarehouseSync')return productionWarehouseSync_(q,DESMIN_);if(q.action==='productionLogin')return productionLogin_(q);if(q.action==='productionSync')return productionSync_(q);if(q.action==='productionWarehouseSync')return productionWarehouseSync_(q);if(q.action==='plazaLogin')return plazaLogin_(q);if(q.action==='plazaSync')return plazaSync_(q);if(q.action==='plazaCollaborator')return plazaCollaborator_(q);if(q.action==='adminStatus')return adminStatus_();if(q.action==='adminLogin')return adminLogin_(q);if(q.action==='accessInvitationInfo')return accessInvitationInfo_(q);if(q.action==='accessInvitationAccept')return accessInvitationAccept_(q);const expected=PropertiesService.getScriptProperties().getProperty('SK_SYNC_KEY');if(q.action==='adminBootstrap'){if(!expected||q.key!==expected)throw new Error('Acceso no autorizado');return adminBootstrap_(q)}const configured=adminUsers_().length>0,auth=configured?verifyAdminToken_(q.token):{username:'legacy-owner',name:'Administrador principal',role:'owner'};if(!configured&&(q.action==='syncTestAssetsV1'||q.data?.assets?.some(row=>row?.isTestAsset===true)))throw new Error('Configura el administrador maestro antes de registrar activos de prueba.');if(!configured&&(!expected||q.key!==expected))throw new Error('Acceso no autorizado');if(q.action==='entryConfigure')return entryConfigure_(q,auth);if(q.action==='adminCargoSearch')return adminCargoSearch_(q,auth);if(q.action==='adminCargoAdd')return adminCargoAdd_(q,auth);if(['adminFormatsListV1','adminFormatsSaveV1','adminFormatsDeleteV1'].includes(q.action))return adminFormats_(q,auth);if(q.action==='adminProductionMovements')return adminProductionMovements_(q);if(q.action==='adminWhoAmI')return json_({ok:true,user:{username:auth.username,name:auth.name,role:auth.role,document:auth.document||'',principal:auth.principal===true}});if(['desminUsers','desminDisable','obrasUsers','obrasDisable','selectivosUsers','selectivosDisable'].includes(q.action)){requireAdmin_(auth);return productionAccessAdmin_(q,q.action.replace(/(Users|Disable)$/,''))}if(q.action==='productionWarehouseConfigure'){requireAdmin_(auth);return productionWarehouseConfigure_(q)}if(q.action==='productionUsers'||q.action==='productionDisable'){requireAdmin_(auth);return productionAccessAdmin_(q)}if(q.action==='changeAppActiveRole'){requireAdmin_(auth);return changeAppActiveRole_(q,auth)}if(q.action==='appRolesForPerson'){requireAdmin_(auth);return appRolesForPerson_(q)}if(q.action==='laborChangeActiveRole'){requireAdmin_(auth);return laborChangeActiveRole_(q,auth)}if(q.action==='laborUsers'||q.action==='laborDisable'){requireAdmin_(auth);return laborAccessAdmin_(q)}if(q.action==='adminUsersList'){requireAdmin_(auth);return adminUsersList_()}if(q.action==='accessInvitationCreate'){requireAdmin_(auth);return accessInvitationCreate_(q,auth)}if(q.action==='adminUserSave'){requireAdmin_(auth);return adminUserSave_(q,auth)}if(q.action==='adminUserDisable'){requireAdmin_(auth);return adminUserDisable_(q)}if(q.action==='plazaUserAdmin'){requireAdmin_(auth);return plazaUserAdmin_(q,auth)}if(q.action==='plazaChangeActiveRole'){requireAdmin_(auth);return plazaChangeActiveRole_(q,auth)}if(q.action==='adminWarehouseInventoryV1')return adminWarehouseInventory_(q,auth);if(q.action==='adminWarehouseQuantityV1')return adminWarehouseQuantity_(q,auth);if(q.action==='adminSetInventoryQuantity')return adminSetInventoryQuantity_(q,auth);if(q.action==='adminReleaseLegacyMark')return adminReleaseLegacyMark_(q,auth);if(q.action==='adminCorrectAssetMark')return adminCorrectAssetMark_(q,auth);if(q.action==='adminReverseMovement'||q.action==='adminReverseMovementV2'){requireAdmin_(auth);return adminReverseMovement_(q)}if(q.action==='adminEditNovelty')return adminEditNovelty_(q,auth);if(q.action==='adminDeleteMovement'){requireAdmin_(auth);return adminDeleteMovement_(q)}if(!['sync','syncTestAssetsV1','syncDatedNovelties','syncNoveltyChanges','syncPersonDeletion','syncLegacyAssets'].includes(q.action)||!q.data)throw new Error('Solicitud no válida');return adminSyncAuthorized_(q.data,q.since,auth,q.productionBalanceVersions,q.operationalHistoryV1)}catch(e){return json_({ok:false,error:String(e&&e.message||e)})}finally{adminReadContext_=null}}

// Frentes de trabajo
function frontDocument_(value){
  return String(value || '').normalize('NFKC').replace(/[.\s-]/g,'').toUpperCase();
}
function frontPerson_(input, actor, now){
  const person = {};
  for (const key of ['documento','primerNombre','segundoNombre','primerApellido','segundoApellido','empresa','area','cargo','telefono']){
    const value = String(input[key] || '').trim();
    if (value.length > 160) throw new Error('Revisa el campo ' + key + '.');
    person[key] = value;
  }
  person.documento = frontDocument_(person.documento);
  if (!/^[0-9A-Z]{1,32}$/.test(person.documento) || !person.primerNombre || !person.primerApellido || !person.empresa || !person.area || !person.cargo)
    throw new Error('Completa documento, primer nombre, primer apellido, empresa, área y cargo.');
  person.nombre = [person.primerNombre,person.segundoNombre,person.primerApellido,person.segundoApellido].filter(Boolean).join(' ');
  return Object.assign(person,{id:'PERSONAL-FRENTE-'+Utilities.getUuid(),createdAt:now,updatedAt:now,registeredBy:actor,syncState:'synced'});
}
function frontReport_(cloud, input, actor, now){
  if (!input || !/^FT-[a-f0-9-]{36}$/.test(input.id) || input.owner !== actor) throw new Error('El reporte no corresponde a esta cuenta.');
  const reports = cloud.workFrontReports || [];
  const original = reports.find(row=>row.id===input.id);
  if (original){
    if (original.owner!==actor) throw new Error('El identificador ya está en uso.');
    return {id:input.id,status:'synced',personId:original.personId};
  }
  RECORD_TEXT_RULES_.check(input);
  const date = String(input.fecha || ''), day = new Date(date+'T12:00:00Z');
  const corte = String(input.corte || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0,10)!==date ||
      !['D','T','S'].includes(input.turno) || !Number.isInteger(input.nivel) || input.nivel<1 || input.nivel>16 || !corte || corte.length>120)
    throw new Error('Revisa la fecha, el turno, el nivel y el corte.');
  const people = cloud.personal || [];
  const key = frontDocument_(input.documento);
  let person;
  if (input.newPerson){
    if (!key || key!==frontDocument_(input.newPerson.documento) || !/^FP-[a-f0-9-]{36}$/.test(input.personId))
      throw new Error('Revisa el documento del nuevo funcionario.');
    person = people.find(p=>p && !p.deleted && frontDocument_(p.documento || p.document)===key);
    if (person && (person.frontRequestId!==input.personId || person.registeredBy!==actor || person.active===false))
      return {id:input.id,status:'review',reason:'duplicate',existing:publicPerson_(person),message:'Revisa tu reporte. El funcionario ya está registrado y no se puede volver a registrar.'};
    if (!person){
      person = frontPerson_(input.newPerson,actor,now);
      person.frontRequestId = input.personId;
      people.push(person);
      cloud.personal = people;
    }
  }else{
    person = people.find(p=>p && !p.deleted && p.active!==false && p.id===input.personId && frontDocument_(p.documento || p.document)===key);
    if (!person) throw new Error('El funcionario seleccionado cambió o ya no está disponible. Revisa tu reporte.');
  }
  reports.push({id:input.id,owner:actor,fecha:date,turno:input.turno,nivel:input.nivel,corte,personId:person.id,documento:person.documento||'',nombre:person.nombre||'',createdAt:now});
  cloud.workFrontReports = reports;
  return {id:input.id,status:'synced',personId:person.id,changed:true};
}
function workFrontSync_(q){
  if(q.access!=='labor')throw new Error('Ingresa con tu cuenta de Labor.');
  if (!Array.isArray(q.reports) || q.reports.length>50) throw new Error('Lote de reportes no válido.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const id=findFile_(), cloud=id ? readFile_(id,lock) : {};
    const account=verifyLaborToken_(q.token,cloud),actor='labor:'+account.document;
    if(typeof historyRestoreRows_==='function')historyRestoreRows_('central',cloud,'workFrontReports',q.reports.map(row=>row?.id));
    const now=nextRevision_(cloud.updatedAt);
    let changed=false;
    const receipts=q.reports.map(input=>{
      try{
        const receipt=frontReport_(cloud,input,actor,now);
        if(receipt.changed){changed=true; delete receipt.changed;}
        return receipt;
      }catch(error){return {id:input && input.id,status:'review',message:String(error.message || error)};}
    });
    if(changed){cloud.updatedAt=now;writeFile_(id,cloud);}
    const directory=(cloud.personal||[]).filter(p=>p && !p.deleted).map(p=>Object.assign(publicPerson_(p),{active:p.active!==false}));
    const formOptions=(cloud.inventoryCriteria||[]).find(row=>row.id==='SYSTEM-FORM-OPTIONS-V1');
    const options={};
    for(const key of ['personal.company','personal.area','personal.role'])if(Array.isArray(formOptions?.options?.[key]))options[key]=formOptions.options[key];
    return json_({ok:true,protocol:'work-front-v1',sessionRole:laborRole_(account.role),personal:directory,options,receipts,updatedAt:cloud.updatedAt||''});
  }finally{lock.releaseLock();}
}

function laborAccessKey_(document){return 'SK_LABOR_USER_'+invitationKey_(document).slice('SK_INVITE_'.length)}
function laborAccount_(document){
 const raw=PropertiesService.getScriptProperties().getProperty(laborAccessKey_(document));
 return raw?JSON.parse(raw):null;
}
// Administración de usuarios
function entryPrincipal_(){
 const raw=PropertiesService.getScriptProperties().getProperty('SK_ENTRY_PRINCIPAL');
 return raw?JSON.parse(raw):null;
}
function entryConfigure_(q,auth){
 if(auth.role!=='owner')throw new Error('Ingresa con tu cuenta principal de SK Web Admin.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const old=entryPrincipal_(),users=adminUsers_();
  const owner=users.find(u=>u.role==='owner'&&u.enabled!==false&&(auth.principal?u.id===old?.ownerId:u.username===auth.username));
  if(!owner)throw new Error('La cuenta principal debe estar activa.');
  if(users.some(u=>u.username==='admin'&&u.id!==owner.id&&u.enabled!==false))throw new Error('El usuario admin ya pertenece a otra cuenta de Web Admin.');
  const current=String(q.currentPassword||''),useAlias=auth.principal||(owner.username==='admin'&&old);
  if(!current||!safeEqual_(useAlias?old.passwordHash:owner.passwordHash,hashPin_(useAlias?'principal:admin':owner.username,current)))throw new Error('La contraseña actual es incorrecta.');
  const document=String(q.document||'').trim(),cloud=readFile_(findFile_(),lock);
  const matches=(cloud.personal||[]).filter(p=>!p.deleted&&p.active!==false&&String(p.documento||'').trim()===document);
  if(!document||matches.length!==1)throw new Error('El documento debe identificar a un solo colaborador activo de Personal.');
  if(owner.personId&&owner.personId!==matches[0].id)throw new Error('El documento no corresponde a la cuenta principal.');
  const password=String(q.newPassword||'');
  if(password.length<8)throw new Error('La contraseña nueva debe tener al menos 8 caracteres.');
  const settings={ownerId:owner.id,personId:matches[0].id,document,revision:Utilities.getUuid(),passwordHash:hashPin_('principal:admin',password)};
  PropertiesService.getScriptProperties().setProperty('SK_ENTRY_PRINCIPAL',JSON.stringify(settings));
  return json_({ok:true,username:'admin',name:matches[0].nombre||document});
 }finally{lock.releaseLock()}
}
// Control de sesiones
const PRESENCE_PREFIX_='SK_PRESENCE_1_', PRESENCE_TTL_=72*3600000, PRESENCE_LIVE_=5*60000;
function presenceKey_(scope,token){
 return PRESENCE_PREFIX_+invitationKey_(scope+'|'+token).slice('SK_INVITE_'.length);
}
const GRANT_PREFIX_='SK_GRANT_EVENT_', GRANT_TTL_=30*24*3600000;
// Caducidad de registros
function activityRows_(now,requested){
 const props=PropertiesService.getScriptProperties(),values=props.getProperties(),rows=[];
 for(const key of Object.keys(values)){
  const prefix=key.startsWith(PRESENCE_PREFIX_)?PRESENCE_PREFIX_:key.startsWith(GRANT_PREFIX_)?GRANT_PREFIX_:'';
  if(!prefix)continue;
  const row=JSON.parse(values[key]);
  const until=prefix===PRESENCE_PREFIX_?row.start+PRESENCE_TTL_:row.at+GRANT_TTL_;
  if(until<=now){props.deleteProperty(key);continue}
  if(requested===prefix)rows.push(row);
 }
 return rows;
}

function limpiarSesionesSK(){
 activityRows_(Date.now());
}
function presenceRow_(scope,user,start,expiry,now){
 const subject=String(user.documento||user.document||user.username||user.id);
 return {scope,name:String(user.nombre||user.name||subject).slice(0,160),
  person:invitationKey_('person|'+subject).slice(-32),roles:user.roles||[user.role],
  start,last:now,expiry};
}
function presenceLogin_(scope,result){
 try{
  const now=Date.now(),props=PropertiesService.getScriptProperties();
  const expiry=typeof result.expiresAt==='number'?result.expiresAt:Date.parse(result.expiresAt);
  activityRows_(now);
  props.setProperty(presenceKey_(scope,result.token),JSON.stringify(presenceRow_(scope,result.user,now,expiry,now)));
 }catch(_){console.warn('No se pudo registrar el inicio de sesión.')}
 return json_(result);
}
// Compatibilidad de sesiones
function presenceRestore_(scope,token,now){
 let user,expiry;
 if(token.startsWith('sk2.')){
  const claims=entryRead_(token,scope);
  user=entryVerifySession_(token,scope);
  expiry=claims.expiresAt;
  if(scope==='admin'||scope==='plaza'||scope==='labor')user.roles=[user.role];
 }else{
  const bits=token.split('.');
  if(bits.length!==2)return null;
  const payload=Utilities.newBlob(Utilities.base64DecodeWebSafe(bits[0])).getDataAsString();
  if(!safeEqual_(bits[1],sign_(payload)))return null;
  if(scope==='admin'){
   const auth=verifyAdminToken_(token);
   user=adminUsers_().find(account=>account.username===auth.username);
  }else{
   const cloud=readFile_(findFile_());
   const auth=scope==='plaza'?verifyToken_(token,cloud):
    scope==='labor'?verifyLaborToken_(token,cloud):verifyProductionToken_(token,cloud,scope);
   const person=entryPerson_(cloud,auth.document,auth.personId);
   if(!person)return null;
   user={document:auth.document,name:person.nombre,role:auth.role,roles:auth.roles};
  }
  expiry=scope==='admin'||scope==='plaza'?Number(payload.split('|')[2]):JSON.parse(payload)[3];
 }
 if(!Number.isFinite(expiry)||expiry<=now||expiry>now+12*3600000)return null;
 return presenceRow_(scope,user,expiry-12*3600000,expiry,now);
}
function presenceSignal_(q){
 const token=String(q.token||''),scope=q.scope;
 if(!token||token.length>4096||!['admin','plaza','labor','production','desmin','obras','selectivos'].includes(scope))
  throw new Error('Señal no válida.');
 // Las señales usan un bloqueo independiente del inventario.
 const lock=LockService.getUserLock();
 lock.waitLock(5000);
 try{
  const now=Date.now(),key=presenceKey_(scope,token),props=PropertiesService.getScriptProperties();
  const raw=props.getProperty(key);
  let row;
  try{row=raw?JSON.parse(raw):presenceRestore_(scope,token,now)}
  catch(_){return json_({ok:true,tracked:false})}
  if(!row||row.closed||!(row.expiry>now)||row.scope!==scope)return json_({ok:true,tracked:false});
  if(q.action==='sessionLogout')row.closed=now;
  else if(raw&&now-row.last<45000)return json_({ok:true,tracked:true});
  row.last=now;
  props.setProperty(key,JSON.stringify(row));

  if(Number(props.getProperty('SK_LAST_SESSION_SWEEP')||0)<=now-3600000){
   activityRows_(now);
   props.setProperty('SK_LAST_SESSION_SWEEP',String(now));
  }
  return json_({ok:true,tracked:true});
 }finally{lock.releaseLock()}
}
function presenceReport_(q,auth){
 requireAdmin_(auth);
 const now=Date.now(),online=new Set(),sessions=[],recent=new Map();
 for(const row of activityRows_(now,PRESENCE_PREFIX_)){
  const live=!row.closed&&row.expiry>now&&now-row.last<PRESENCE_LIVE_;
  if(live)online.add(row.person);
  if(q.details!==true)continue;
  const summary={scope:row.scope,name:row.name,roles:row.roles,
   start:row.start,last:row.last,closed:row.closed||0,live};
  if(q.currentOnly!==true)sessions.push(summary);
  else if(live){
   const key=row.person+'|'+row.scope;
   if(!recent.has(key)||recent.get(key).last<row.last)recent.set(key,summary);
  }
 }
 sessions.push(...recent.values());
 sessions.sort((a,b)=>b.last-a.last);
 return json_({ok:true,now,count:online.size,sessions});
}

function entrySeal_(claims){
 const payload=JSON.stringify(claims);
 return 'sk2.'+Utilities.base64EncodeWebSafe(payload)+'.'+sign_('sk2|'+payload);
}
function entryRead_(token,scope){
 const bits=String(token||'').split('.');
 if(bits.length!==3||bits[0]!=='sk2')throw new Error('Acceso no válido.');
 const payload=Utilities.newBlob(Utilities.base64DecodeWebSafe(bits[1])).getDataAsString();
 if(!safeEqual_(bits[2],sign_('sk2|'+payload)))throw new Error('Acceso no válido.');
 const claims=JSON.parse(payload);
 if(claims.scope!==scope)throw new Error('El acceso corresponde a otra aplicación.');
 return claims;
}
function entryPerson_(cloud,document,id){
 return (cloud.personal||[]).find(p=>!p.deleted&&p.active!==false&&String(p.documento||'').trim()===document&&(!id||p.id===id));
}
function entryPrincipalAccount_(config,cloud){
 if(!config||!adminUsers_().some(u=>u.id===config.ownerId&&u.role==='owner'&&u.enabled!==false))throw new Error('La cuenta principal no está habilitada.');
 const p=entryPerson_(cloud,config.document,config.personId);
 if(!p)throw new Error('La cuenta principal no tiene acceso. Revisa el documento en Personal.');
 return {document:config.document,personId:p.id,name:p.nombre||config.document,username:'admin',role:'admin',roles:['admin'],principal:true};
}
function entryVerifySession_(token,scope,cloud){
 const claims=entryRead_(token,scope);
 if(claims.type!=='session'||claims.kind!=='principal'||!Number.isFinite(claims.expiresAt)||claims.expiresAt<=Date.now())throw new Error('La sesión venció.');
 const settings=entryPrincipal_();
 if(!settings||settings.revision!==claims.binding||settings.document!==claims.document)throw new Error('La cuenta ya no tiene acceso.');
 const account=entryPrincipalAccount_(settings,cloud||readFile_(findFile_()));
 return {...account,role:scope==='plaza'?'plaza_admin':scope==='admin'?'owner':'admin'};
}
function entryLogin_(scope,password){
 const settings=entryPrincipal_();
 if(!settings&&scope==='admin')return null;
 if(!settings||!password||!safeEqual_(settings.passwordHash,hashPin_('principal:admin',String(password))))throw new Error('Usuario o contraseña incorrectos.');
 const account=entryPrincipalAccount_(settings,readFile_(findFile_()));
 const expiresAt=Date.now()+12*60*60*1000,document=account.document;
 const token=entrySeal_({type:'session',kind:'principal',scope,document,binding:settings.revision,expiresAt});
 let user;
 if(scope==='admin')user={username:'admin',name:account.name,role:'owner',personId:account.personId,document};
 else if(scope==='production'||satelliteWarehouse_(scope))user={username:'admin',name:account.name,role:'admin',roles:['admin'],personId:account.personId,document};
 else user={username:'admin',nombre:account.name,role:scope==='plaza'?'plaza_admin':'admin',id:account.personId,documento:document};
 user.principal=true;
 return presenceLogin_(scope,{ok:true,scope,user,token,expiresAt,warehouseV1:scope==='production'||Boolean(satelliteWarehouse_(scope))});
}
function laborRole_(role){return role==='admin'?'admin':'reporter'}
function assignableLaborRole_(role){
 if(!['reporter','admin'].includes(role))throw new Error('Selecciona un rol de Labor válido.');
 return role;
}
function laborChangeActiveRole_(q,auth){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const role=assignableLaborRole_(q.role),document=String(q.document||'').trim();
  const account=laborAccount_(document),cloud=readFile_(findFile_(),lock);
  if(!account||account.personId!==q.personId||!laborPerson_(account,cloud))throw new Error('La cuenta ya no está activa en Labor.');
  const previous=laborRole_(account.role);
  if(previous!==role){
   if(previous!==q.previousRole)throw new Error('El rol de Labor cambió. Vuelve a consultar los accesos.');
   revokeInvitations_('labor',document);
   account.role=role;
   grantCommit_(grantActor_(auth),laborPerson_(account,cloud),'labor','role',[role],
    ()=>PropertiesService.getScriptProperties().setProperty(laborAccessKey_(document),JSON.stringify(account)),{previous:[previous]});
  }
  return json_({ok:true,scope:'labor',personId:account.personId,role});
 }finally{lock.releaseLock()}
}
function laborRoleDirectory_(q){
 const cloud=readFile_(findFile_()),account=verifyLaborToken_(q.token,cloud);
 if(laborRole_(account.role)!=='admin')throw new Error('Se requiere el rol Administrador de Labor.');
 const users=[];
 for(const [key,raw] of Object.entries(PropertiesService.getScriptProperties().getProperties())){
  if(!key.startsWith('SK_LABOR_USER_'))continue;
  const entry=JSON.parse(raw),person=laborPerson_(entry,cloud);
  if(person)users.push({name:person.nombre||entry.document,role:laborRole_(entry.role)});
 }
 return json_({ok:true,scope:'labor',users});
}
function changeAppActiveRole_(q,auth){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const cloud=readFile_(findFile_(),lock),person=(cloud.personal||[]).find(p=>p.id===q.personId&&!p.deleted);
  const document=String(person?.documento||'').trim();
  if(!document)throw new Error('Selecciona un colaborador sincronizado con documento.');
  if(q.scope==='admin'){
   const users=adminUsers_(),user=users.find(u=>u.id===q.userId&&u.enabled!==false);
   if(!user||user.role==='owner'||(user.personId?user.personId!==person.id:user.document!==document))throw new Error('Selecciona una cuenta administrativa vinculada a este colaborador.');
   if(cargoNorm_(person.area)!=='seguridad fisica')throw new Error('Web Admin requiere personal de Seguridad física.');
   const role=assignableAdminRole_(q.role);
   if(user.role!==role){
    if(user.role!==q.previousRole)throw new Error('El rol cambió. Vuelve a consultar los accesos.');
    revokeInvitations_('admin',document);
    const previous=user.role;
    user.role=role;user.updatedAt=new Date().toISOString();
    grantCommit_(grantActor_(auth),person,'admin','role',[role],()=>saveAdminUsers_(users),{previous:[previous]});
   }
   return json_({ok:true,scope:'admin',personId:person.id,role});
  }
  if(satelliteWarehouse_(q.scope)){
   const scope=q.scope,account=productionAccess_(document,scope),role=desminRole_(q.role,scope);
   if(!account||account.personId!==person.id||!account.passwordHash||person.active===false)throw new Error('La cuenta ya no está activa en '+satelliteWarehouse_(scope).label+'.');
   if(role!==account.role){
    if(account.role!==q.previousRole)throw new Error('El rol cambió. Vuelve a consultar los accesos.');
    revokeInvitations_(scope,document);
    grantCommit_(grantActor_(auth),person,scope,'role',[role],
     ()=>saveProductionAccess_(person,account.passwordHash,role,scope),{previous:[account.role]});
   }
   return json_({ok:true,scope,personId:person.id,role,roles:[role]});
  }
  if(q.scope!=='production')throw new Error('Aplicación no válida.');
  const user=productionAccess_(document);
  if(!user||user.personId!==person.id||!user.passwordHash)throw new Error('La cuenta ya no está activa en Producción.');
  const selection=role=>role==='mechanic_warehouse'?['mechanic','warehouse']:productionRoles_({roles:[role]});
  const roles=selection(q.role),previous=productionRoles_(user);
  const match=(a,b)=>a.length===b.length&&a.every(role=>b.includes(role));
  if(!match(previous,roles)){
   if(!match(previous,selection(q.previousRole)))throw new Error('El rol cambió. Vuelve a consultar los accesos.');
   revokeInvitations_('production',document);
   grantCommit_(grantActor_(auth),person,'production','role',roles,
    ()=>saveProductionAccess_(person,user.passwordHash,roles),{previous});
  }
  return json_({ok:true,scope:'production',personId:person.id,role:productionPrimaryRole_(roles),roles});
 }finally{lock.releaseLock()}
}
// Análisis de datos. Las credenciales autorizadas se canjean por una sesión
// de lectura independiente. Esta sesión no sirve como sesión de Web Admin.
function analisisKey_(document){
 return 'SK_ANALISIS_USER_'+invitationKey_(document).slice('SK_INVITE_'.length);
}
function analisisAccount_(document){
 const raw=PropertiesService.getScriptProperties().getProperty(analisisKey_(document));
 const a=raw&&JSON.parse(raw);
 return a&&a.document===document&&a.role==='reader'&&a.personId&&a.revision&&a.passwordHash?a:null;
}
function analisisRoles_(document,person){
 const a=analisisAccount_(document);
 return a&&a.personId===person.id&&person.active!==false?['reader']:[];
}
function analisisInvitation_(q,auth,person,document,cloud){
 requireAdmin_(auth);
 if(q.analisisRole!==undefined&&q.analisisRole!=='reader')throw new Error('Análisis de datos solo permite consulta.');
 if(person.active===false)throw new Error('El funcionario está inactivo.');
 if(q.document!==undefined&&String(q.document).trim()!==document)throw new Error('El documento cambió. Sincroniza Personal y vuelve a consultar.');
 const current=analisisAccount_(document);
 if(current&&current.personId!==person.id)throw new Error('Este documento tiene otro acceso a Análisis. Revísalo antes de continuar.');
 if(cloud.personal.some(p=>p&&!p.deleted&&p.id!==person.id&&String(p.documento||'').trim()===document))
  throw new Error('El documento está repetido en Personal. Revisa los registros antes de continuar.');
 return {analisisRole:'reader',revision:Utilities.getUuid()};
}
function analisisActivate_(row,person,password){
 if(person.active===false)throw new Error('El funcionario está inactivo.');
 if(row.analisisRole!=='reader')throw new Error('Solicita una invitación nueva para Análisis de datos.');
 const account={document:row.document,personId:person.id,role:'reader',revision:Utilities.getUuid(),
  passwordHash:hashPin_('analisis:'+row.document,password)};
 analisisRevoke_(row.document,account);
}
function analisisUsers_(){
 const values=PropertiesService.getScriptProperties().getProperties(),users=new Map();
 for(const [key,raw] of Object.entries(values)){
  if(!key.startsWith('SK_ANALISIS_USER_')&&!key.startsWith('SK_INVITE_'))continue;
  const a=JSON.parse(raw),pending=key.startsWith('SK_INVITE_');
  if(pending&&(a.scope!=='analisis'||!(a.expires>Date.now())||users.has(a.document)))continue;
  const {document,personId,revision}=a;
  users.set(document,{document,personId,role:'reader',revision,...(pending?{pending:true}:{})});
 }
 return users;
}
function analisisRevoke_(document,replacement){
 // El bloqueo de inventario ya protege la activación o revocación. El de
 // sesiones impide que un pulso simultáneo vuelva a abrir una sesión cerrada.
 const props=PropertiesService.getScriptProperties(),lock=LockService.getUserLock();
 lock.waitLock(5000);
 try{
  const now=Date.now();
  for(const [key,value] of Object.entries(props.getProperties())){
   if(!key.startsWith(PRESENCE_PREFIX_))continue;
   const r=JSON.parse(value);
   if(r.scope==='analisis'&&r.source==='reader'&&r.identity===document&&!r.closed){
    r.closed=r.last=now;props.setProperty(key,JSON.stringify(r));
   }
  }
  if(replacement)props.setProperty(analisisKey_(document),JSON.stringify(replacement));
  else props.deleteProperty(analisisKey_(document));
 }finally{lock.releaseLock()}
}
function analisisAccessAdmin_(q,auth){
 requireAdmin_(auth);
 if(q.action==='analisisUsers')return json_({ok:true,scope:'analisis',users:[...analisisUsers_().values()]});
 if(q.action!=='analisisDisable')throw new Error('Acción de Análisis no válida.');
 const document=String(q.document||'').trim(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const u=analisisUsers_().get(document);
  if(!u||(q.personId!==undefined&&u.personId!==q.personId)||
    (q.pending!==undefined&&Boolean(u.pending)!==q.pending)||(q.revision!==undefined&&u.revision!==q.revision))
   throw new Error('El acceso cambió. Vuelve a consultar los accesos antes de retirarlo.');
  grantCommit_(grantActor_(auth),{documento:document},'analisis','disable',['reader'],()=>{
   revokeInvitations_('analisis',document);
   analisisRevoke_(document);
  },{pending:Boolean(u.pending)});
  return json_({ok:true,scope:'analisis'});
 }finally{lock.releaseLock()}
}
function analisisCloud_(){
 const id=findFile_();
 return id?readFile_(id):{};
}
function analisisReader_(a,cloud){
 const p=entryPerson_(cloud||analisisCloud_(),a.document,a.personId);
 if(!p)throw new Error('La cuenta ya no tiene acceso a Análisis de datos.');
 return {id:p.id,username:a.document,document:a.document,name:p.nombre||a.document,role:'reader'};
}
function analisisAdmin_(a,cloud){
 if(a.personId||a.document){
  const linked=((cloud||analisisCloud_()).personal||[]).some(p=>p&&!p.deleted&&p.active!==false&&
   (!a.personId||p.id===a.personId)&&(!a.document||String(p.documento||'').trim()===String(a.document).trim()));
  if(!linked)throw new Error('La cuenta ya no tiene acceso a Análisis de datos.');
 }
 const revision=sign_(JSON.stringify(['analisis',a.id,a.username,a.personId,a.document,a.role,a.passwordHash]));
 return {source:'web',identity:a.username,revision,
  user:{id:a.personId||a.id,username:a.username,document:a.document||'',name:a.name||a.username,role:'reader'}};
}
function analisisPrincipal_(a,cloud){
 const p=entryPrincipalAccount_(a,cloud||analisisCloud_());
 return {source:'principal',identity:'admin',revision:a.revision,
  user:{id:p.personId,username:'admin',document:p.document,name:p.name,role:'reader'}};
}
function analisisCredentials_(identity,password){
 const invalid=()=>{throw new Error('Usuario, documento o contraseña incorrectos para Análisis de datos.')};
 if(!identity||!password)invalid();
 const reader=analisisAccount_(identity);
 if(reader&&safeEqual_(reader.passwordHash,hashPin_('analisis:'+identity,password)))
  return {source:'reader',identity,revision:reader.revision,user:analisisReader_(reader)};
 const username=identity.toLowerCase(),alias=username==='admin'&&entryPrincipal_();
 if(alias){
  if(!safeEqual_(alias.passwordHash,hashPin_('principal:admin',password)))invalid();
  return analisisPrincipal_(alias);
 }
 const users=adminUsers_(),a=users.find(u=>u.username===username)||
  users.find(u=>u.role!=='owner'&&String(u.document||'').trim()===username);
 if(!a||a.enabled===false||!isAdmin_(a)||!safeEqual_(a.passwordHash,hashPin_(a.username,password)))invalid();
 return analisisAdmin_(a);
}
function analisisLogin_(q){
 const identity=String(q.document||q.username||'').trim();
 const session=analisisCredentials_(identity,String(q.password||''));
 const {user,source,revision}=session;
 const token='ska1.'+[Utilities.getUuid(),Utilities.getUuid(),Utilities.getUuid()].join('').replace(/-/g,'');
 const lock=LockService.getUserLock();lock.waitLock(5000);
 try{
  const now=Date.now(),expiresAt=now+12*3600000;
  if(source==='reader'&&analisisAccount_(identity)?.revision!==revision)throw new Error('El acceso cambió. Inicia sesión nuevamente.');
  const row={...presenceRow_('analisis',user,now,expiresAt,now),source,identity:session.identity,revision};
  activityRows_(now);
  PropertiesService.getScriptProperties().setProperty(presenceKey_('analisis',token),JSON.stringify(row));
  return json_({ok:true,scope:'analisis',token,user,expiresAt});
 }finally{lock.releaseLock()}
}
function analisisPresence_(token,logout){
 const invalid=()=>{throw new Error('La sesión de Análisis de datos venció o fue cerrada. Vuelve a ingresar.')};
 if(typeof token!=='string'||!/^ska1\.[0-9a-f]{96}$/.test(token))invalid();
 const key=presenceKey_('analisis',token),props=PropertiesService.getScriptProperties();
 const lock=LockService.getUserLock();lock.waitLock(5000);
 try{
  const now=Date.now(),raw=props.getProperty(key),row=raw&&JSON.parse(raw);
  if(!row||row.scope!=='analisis'||!row.revision||row.closed||!(row.expiry>now)){
   if(logout)return;
   invalid();
  }
  if(logout||now-row.last>=45000){
   if(logout)row.closed=now;
   row.last=now;props.setProperty(key,JSON.stringify(row));
  }
  return row;
 }finally{lock.releaseLock()}
}
function analisisSession_(token,cloud){
 const {source,identity,revision,expiry}=analisisPresence_(token,false);
 let user;
 if(source==='reader'){
  const a=analisisAccount_(identity);
  if(a&&a.revision===revision)user=analisisReader_(a,cloud);
 }else if(source==='web'){
  const a=adminUsers_().find(u=>u.username===identity&&u.enabled!==false&&isAdmin_(u));
  const admin=a&&analisisAdmin_(a,cloud);
  if(admin&&safeEqual_(admin.revision,revision))user=admin.user;
 }else if(source==='principal'){
  const a=entryPrincipal_();
  if(a&&a.revision===revision)user=analisisPrincipal_(a,cloud).user;
 }
 if(!user)throw new Error('La cuenta ya no tiene acceso a Análisis de datos.');
 return {user,expiresAt:expiry};
}
function verifyAnalisisToken_(token,cloud){
 return analisisSession_(token,cloud).user;
}
function analisisLogout_(token){
 analisisPresence_(token,true);
 return json_({ok:true});
}

function appRolesForPerson_(q){
 const cloud=readFile_(findFile_()),person=(cloud.personal||[]).find(p=>p.id===q.personId&&!p.deleted);
 if(!person||!String(person.documento||'').trim())throw new Error('Selecciona un colaborador sincronizado con documento.');
 const document=String(person.documento).trim(),labor=laborAccount_(document),production=productionAccess_(document),desmin=productionAccess_(document,'desmin'),obras=productionAccess_(document,'obras'),selectivos=productionAccess_(document,'selectivos');
 const web=adminUsers_().find(u=>u.enabled!==false&&(u.personId?u.personId===person.id:u.document===document||u.username===document));
 const plaza=(cloud.personal||[]).find(p=>!p.deleted&&String(p.documento||'').trim()===document&&p.plazaEnabled===true&&p.pinHash);
 return json_({ok:true,personId:person.id,roles:{
  analisis:analisisRoles_(document,person),
  admin:web?[publicAdminUser_(web).role]:[],plaza:plaza?[plazaAccessRole_(plaza.plazaRole)]:[],
  selectivos:selectivos&&selectivos.personId===person.id&&person.active!==false?[selectivos.role]:[],
  obras:obras&&obras.personId===person.id&&person.active!==false?[obras.role]:[],
  desmin:desmin&&desmin.personId===person.id&&person.active!==false?[desmin.role]:[],
  production:production&&production.personId===person.id?productionRoles_(production):[],
  labor:labor&&laborPerson_(labor,cloud)?[laborRole_(labor.role)]:[]
 }});
}
function laborPerson_(account,cloud){
 return (cloud.personal||[]).find(p=>p.id===account.personId&&!p.deleted&&p.active!==false&&String(p.documento||'').trim()===account.document);
}
function laborAccessAdmin_(q){
 const props=PropertiesService.getScriptProperties();
 if(q.action==='laborDisable'){
  const document=String(q.document||'').trim();
  if(!document)throw new Error('Selecciona un funcionario.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{revokeInvitations_('labor',document);props.deleteProperty(laborAccessKey_(document));return json_({ok:true})}
  finally{lock.releaseLock()}
 }
 const users=new Map(),pending=[];
 for(const [key,raw] of Object.entries(props.getProperties())){
  if(key.startsWith('SK_LABOR_USER_')){
   const {personId,document,role}=JSON.parse(raw);
   users.set(document,{personId,document,role:laborRole_(role)});
  }else if(key.startsWith('SK_INVITE_')){
   const invite=JSON.parse(raw);
   if(invite.scope==='labor'&&invite.expires>Date.now())pending.push(invite);
  }
 }
 for(const {personId,document,laborRole} of pending){
  if(!users.has(document))users.set(document,{personId,document,role:laborRole_(laborRole),pending:true});
 }
 return json_({ok:true,scope:'labor',users:[...users.values()]});
}
function laborLogin_(q){
 if(String(q.document||'').trim().toLowerCase()==='admin')return entryLogin_('labor',q.password);

 const document=String(q.document||'').trim(),account=laborAccount_(document);
 if(!account||!safeEqual_(account.passwordHash,hashPin_(document,String(q.password||''))))throw new Error('Documento o contraseña incorrectos para Labor.');
 const id=findFile_(),person=laborPerson_(account,id?readFile_(id):{});
 if(!person)throw new Error('Usuario no habilitado para Labor.');
 const expiresAt=Date.now()+12*60*60*1000;
 const payload=JSON.stringify(['labor',document,account.revision,expiresAt]);
 return presenceLogin_('labor',{ok:true,scope:'labor',expiresAt,token:Utilities.base64EncodeWebSafe(payload)+'.'+sign_(payload),
  user:{id:person.id,documento:document,nombre:person.nombre||document,role:laborRole_(account.role)}});
}
function verifyLaborToken_(token,cloud){
 if(String(token||'').startsWith('sk2.'))return entryVerifySession_(token,'labor',cloud);

 const bits=String(token||'').split('.');
 if(bits.length!==2)throw new Error('Inicia sesión en Labor.');
 const payload=Utilities.newBlob(Utilities.base64DecodeWebSafe(bits[0])).getDataAsString();
 if(!safeEqual_(bits[1],sign_(payload)))throw new Error('Sesión de Labor no válida.');
 let parts;try{parts=JSON.parse(payload)}catch(_){throw new Error('Inicia sesión en Labor.')}
 if(!Array.isArray(parts)||parts.length!==4||parts[0]!=='labor')throw new Error('Inicia sesión en Labor.');
 const [,document,revision,expiresAt]=parts,account=laborAccount_(document);
 if(!account||account.revision!==revision||!laborPerson_(account,cloud))throw new Error('La cuenta ya no tiene acceso a Labor.');
 if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw new Error('La sesión de Labor venció.');
 return account;
}
// Invitaciones de acceso
function invitationKey_(token){return 'SK_INVITE_'+hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(token),Utilities.Charset.UTF_8))}
function assignableAdminRole_(role){if(!['assistant','admin'].includes(role))throw new Error('Rol de Web Admin no válido');return role}
function isAdmin_(auth){return Boolean(auth&&['owner','admin'].includes(auth.role))}
// Historial de accesos
function grantActor_(auth){
 if(auth?.role!=='admin')return null;
 return {username:String(auth.username),name:String(auth.name||auth.username).slice(0,160)};
}
function grantRoles_(invite){
 return invite.productionRoles||[invite[invite.scope+'Role']||'assistant'];
}
function invitationActor_(invite){
 if(!invite.grantId)return null;
 const raw=PropertiesService.getScriptProperties().getProperty(GRANT_PREFIX_+invite.grantId);
 const event=raw&&JSON.parse(raw);
 if(!event||event.kind!=='invite'||event.scope!==invite.scope||event.document!==invite.document||!event.actor)
  throw new Error('No se pudo confirmar el origen del enlace. Solicita uno nuevo.');
 return event.actor;
}
function grantCommit_(actor,person,scope,kind,roles,write,extra={}){
 if(!actor)return write();
 const props=PropertiesService.getScriptProperties();
 activityRows_(Date.now());
 const row={id:kind==='invite'?extra.grantId:Utilities.getUuid(),at:Date.now(),actor,scope,kind,roles,
  name:String(person.nombre||person.name||person.documento).slice(0,160),
  document:String(person.documento||person.document||'').trim(),...extra};
 const key=GRANT_PREFIX_+row.id;
 // Reservar la bitácora antes de conceder el acceso.
 props.setProperty(key,JSON.stringify({...row,unconfirmed:true}));
 let result;
 try{result=write()}catch(error){props.deleteProperty(key);throw error}
 props.setProperty(key,JSON.stringify(row));
 return result;
}
function delegatedAccessReport_(auth){
 if(auth.role!=='owner')throw new Error('Solo el administrador maestro puede consultar estos accesos.');
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{
  const rows=activityRows_(Date.now(),GRANT_PREFIX_).sort((a,b)=>b.at-a.at);
  return json_({ok:true,rows});
 }finally{lock.releaseLock()}
}

function accessInvitationCreate_(q,auth){
 const scope=q.scope==='analisis'?'analisis':['plaza','admin','production','labor','desmin','obras','selectivos'].includes(q.scope)?q.scope:'';
 if(!scope)throw new Error('Aplicación no válida');
 const personId=String(q.personId||'').trim(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const fileId=findFile_(),cloud=fileId?readFile_(fileId,scope==='analisis'?null:lock):{},person=(cloud.personal||[]).find(x=>x&&x.id===personId&&!x.deleted);
  if(!person||!String(person.documento||'').trim())throw new Error('Selecciona un colaborador sincronizado con documento');
  if((scope==='labor'||satelliteWarehouse_(scope))&&person.active===false)throw new Error('El funcionario está inactivo.');
  if(scope==='admin'){
   const area=String(person.area||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
   if(area!=='seguridad fisica')throw new Error('Solo se permite acceso a Web Admin a personal de Seguridad física');
   if(adminUsers_().some(x=>x.role==='owner'&&(x.personId===person.id||x.document===String(person.documento).trim()||x.username===String(person.documento).trim())))throw new Error('No se puede reemplazar el acceso principal');
  }
  const currentAdmin=scope==='admin'?adminUsers_().find(x=>x.personId===person.id||x.document===String(person.documento).trim()):null;
  const adminAccess=scope==='admin'?{adminRole:assignableAdminRole_(q.adminRole??currentAdmin?.role??'assistant')}:{};
  const document=String(person.documento).trim(),props=PropertiesService.getScriptProperties(),old=props.getProperties();
  const warehouseAccess=satelliteWarehouse_(scope)?{[scope+'Role']:desminRole_(q[scope+'Role'],scope)}:{};
  const otherAccess=scope==='analisis'?analisisInvitation_(q,auth,person,document,cloud):scope==='labor'?{laborRole:assignableLaborRole_(q.laborRole??laborRole_(laborAccount_(document)?.role))}:{};
  Object.keys(old).filter(k=>k.indexOf('SK_INVITE_')===0).forEach(k=>{try{const v=JSON.parse(old[k]);if(v.expires<Date.now()||(v.scope===scope&&v.document===document))props.deleteProperty(k)}catch(_){props.deleteProperty(k)}});
  const secret=[Utilities.getUuid(),Utilities.getUuid(),Utilities.getUuid()].join('').replace(/-/g,'');
  const expires=Date.now()+24*60*60*1000;
  const plazaRole=q.plazaRole==='supervisor'&&person.plazaEnabled&&plazaAccessRole_(person.plazaRole)==='supervisor'?'supervisor':['assistant','admin'].includes(q.plazaRole)?q.plazaRole:'operator';
  const plazaAccess=scope==='plaza'?{plazaRole}:{};
  const productionRoles=scope==='production'?productionRoles_({roles:q.productionRoles,role:q.productionRole||productionAccess_(document)?.role}):[];
  const productionAccess=scope==='production'?{productionRole:productionPrimaryRole_(productionRoles),productionRoles}:{};
  const invite={scope,personId:person.id,document,expires,...plazaAccess,...productionAccess,...warehouseAccess,...adminAccess,...otherAccess};
  const actor=grantActor_(auth);
  if(actor)invite.grantId=Utilities.getUuid();
  grantCommit_(actor,person,scope,'invite',grantRoles_(invite),
   ()=>props.setProperty(invitationKey_(secret),JSON.stringify(invite)),{grantId:invite.grantId,expires});
  return json_({ok:true,scope,token:secret,document:document,name:person.nombre||'',...plazaAccess,...productionAccess,...warehouseAccess,...adminAccess,...otherAccess,expiresAt:new Date(expires).toISOString()});
 }finally{lock.releaseLock()}
}
function revokeInvitations_(scope,document){const props=PropertiesService.getScriptProperties();Object.keys(props.getProperties()).filter(k=>k.indexOf('SK_INVITE_')===0).forEach(k=>{try{const row=JSON.parse(props.getProperty(k));if(row.scope===scope&&row.document===document)props.deleteProperty(k)}catch(_){props.deleteProperty(k)}})}
function invitationRecord_(q){const token=String(q.invitation||'');if(!/^[a-f0-9]{96}$/.test(token))throw new Error('Enlace de invitación no válido');const key=invitationKey_(token),raw=PropertiesService.getScriptProperties().getProperty(key);if(!raw)throw new Error('El enlace ya se usó o dejó de ser válido');const row=JSON.parse(raw);if(row.expires<Date.now())throw new Error('El enlace venció. Solicita uno nuevo');return{key:key,row:row}}
function accessInvitationInfo_(q){const invite=invitationRecord_(q),row=invite.row;return json_({ok:true,scope:row.scope,document:row.document,expiresAt:new Date(row.expires).toISOString()})}
function accessInvitationAccept_(q){const password=String(q.password||'');if(password.length<8)throw new Error('La contraseña debe tener al menos 8 caracteres');const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const invite=invitationRecord_(q),row=invite.row,document=String(q.document||'').trim();if(q.expectedScope&&q.expectedScope!==row.scope)throw new Error('El enlace no corresponde a esta aplicación.');if(document!==row.document)throw new Error('El documento no corresponde a la invitación');
  const fileId=findFile_(),cloud=fileId?readFile_(fileId,row.scope==='analisis'?null:lock):{},person=(cloud.personal||[]).find(x=>x&&x.id===row.personId&&!x.deleted&&String(x.documento||'').trim()===document);
  if(!person)throw new Error('El colaborador ya no está disponible en Personal');const now=new Date().toISOString();
  grantCommit_(invitationActor_(row),person,row.scope,'activate',grantRoles_(row),()=>{
  if(row.scope==='plaza'){(cloud.personal||[]).filter(x=>x&&!x.deleted&&String(x.documento||'').trim()===document).forEach(x=>{x.pinHash=hashPin_(document,password);x.plazaEnabled=true;x.plazaRole=['assistant','supervisor','admin'].includes(row.plazaRole)?row.plazaRole:'operator';x.updatedAt=now});cloud.updatedAt=nextRevision_(cloud.updatedAt);writeFile_(fileId,cloud)}
  else if(row.scope==='analisis')analisisActivate_(row,person,password);
  else if(row.scope==='labor'){
   if(person.active===false)throw new Error('El funcionario está inactivo.');
   const account={document,personId:person.id,role:laborRole_(row.laborRole),passwordHash:hashPin_(document,password),revision:Utilities.getUuid()};
   PropertiesService.getScriptProperties().setProperty(laborAccessKey_(document),JSON.stringify(account));
  }
  else if(satelliteWarehouse_(row.scope)){
   if(person.active===false)throw new Error('El funcionario está inactivo.');
   saveProductionAccess_(person,hashPin_(document,password),desminRole_(row[row.scope+'Role'],row.scope),row.scope);
  }
  else if(row.scope==='production'){saveProductionAccess_(person,hashPin_(document,password),row.productionRoles||row.productionRole)}
  else if(row.scope==='admin'){const area=String(person.area||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');if(area!=='seguridad fisica')throw new Error('El colaborador ya no pertenece a Seguridad física');const users=adminUsers_();if(users.some(x=>x.role==='owner'&&(x.personId===person.id||x.document===document||x.username===document)))throw new Error('No se puede reemplazar el acceso principal');const adminRole=assignableAdminRole_(row.adminRole??'assistant');let user=users.find(x=>x.role!=='owner'&&(x.personId===person.id||x.document===document));if(!user){if(users.some(x=>x.username===document))throw new Error('El documento ya está registrado como otro usuario');user={id:'ADMIN-'+Utilities.getUuid(),createdAt:now};users.push(user)}user.personId=person.id;user.document=document;user.username=document;user.name=person.nombre||document;user.role=adminRole;user.enabled=true;user.passwordHash=hashPin_(document,password);user.updatedAt=now;saveAdminUsers_(users)}
  else throw new Error('Aplicación no válida');
  PropertiesService.getScriptProperties().deleteProperty(invite.key);
  },{grantId:row.grantId});
  return json_({ok:true,scope:row.scope});
 }finally{lock.releaseLock()}}
function adminUsers_(){const raw=PropertiesService.getScriptProperties().getProperty('SK_ADMIN_USERS');if(!raw)return[];try{const rows=JSON.parse(raw);return Array.isArray(rows)?rows:[]}catch(e){throw new Error('La configuración de usuarios Web Admin está dañada')}}
function saveAdminUsers_(rows){PropertiesService.getScriptProperties().setProperty('SK_ADMIN_USERS',JSON.stringify(rows))}
function publicAdminUser_(x){return{id:x.id,personId:x.personId||'',document:x.document||'',username:x.username,name:x.name||x.username,role:['owner','admin'].includes(x.role)?x.role:'assistant',enabled:x.enabled!==false,createdAt:x.createdAt||'',updatedAt:x.updatedAt||''}}
function adminStatus_(){return json_({ok:true,configured:adminUsers_().length>0})}
function validAdminUsername_(value){const username=String(value||'').trim().toLowerCase();if(!/^[a-z0-9._-]{4,40}$/.test(username))throw new Error('El usuario debe tener entre 4 y 40 caracteres y usar solo letras, números, punto, guion o guion bajo');return username}
function adminBootstrap_(q){const lock=LockService.getScriptLock();lock.waitLock(30000);try{if(adminUsers_().length)throw new Error('El administrador principal ya fue creado');const username=validAdminUsername_(q.username),password=String(q.password||''),name=String(q.name||'').trim();if(password.length<8)throw new Error('La contraseña debe tener al menos 8 caracteres');if(!name)throw new Error('Escribe el nombre del administrador');const now=new Date().toISOString(),user={id:'ADMIN-'+Utilities.getUuid(),username:username,name:name,role:'owner',enabled:true,passwordHash:hashPin_(username,password),createdAt:now,updatedAt:now};saveAdminUsers_([user]);return adminSession_(user)}finally{lock.releaseLock()}}
function adminLogin_(q){
 if(String(q.username||'').trim().toLowerCase()==='admin'){const session=entryLogin_('admin',q.password);if(session)return session;}
 const identity=String(q.username||'').trim().toLowerCase(),password=String(q.password||''),users=adminUsers_();
 const user=users.find(u=>u.username===identity)||users.find(u=>u.role!=='owner'&&identity&&String(u.document||'').trim()===identity);
 if(!user||user.enabled===false||!password||!safeEqual_(String(user.passwordHash||''),hashPin_(user.username,password)))throw new Error('Usuario o contraseña incorrectos.');
 requireAdminPerson_(user);
 return adminSession_(user);
}
function requireAdminPerson_(user){
 if(!user.personId&&!user.document)return;
 const id=findFile_(),cloud=id?readFile_(id):{};
 const person=(cloud.personal||[]).find(row=>row&&!row.deleted&&row.active!==false&&
  (!user.personId||row.id===user.personId)&&(!user.document||String(row.documento||'').trim()===String(user.document).trim()));
 if(!person)throw new Error('La cuenta ya no tiene acceso a Web Admin. Revisa el estado del funcionario.');
}
function adminSession_(user){const expires=Date.now()+12*60*60*1000,payload=[user.username,['owner','admin'].includes(user.role)?user.role:'assistant',expires].join('|'),token=Utilities.base64EncodeWebSafe(payload)+'.'+sign_(payload);return presenceLogin_('admin',{ok:true,token:token,user:publicAdminUser_(user),expiresAt:new Date(expires).toISOString()})}
function verifyAdminToken_(token){
 if(String(token||'').startsWith('sk2.'))return entryVerifySession_(token,'admin');
const bits=String(token||'').split('.');if(bits.length!==2)throw new Error('Inicia sesión en Web Admin');const payload=Utilities.newBlob(Utilities.base64DecodeWebSafe(bits[0])).getDataAsString(),parts=payload.split('|');if(parts.length!==3||!safeEqual_(bits[1],sign_(payload))||Number(parts[2])<Date.now())throw new Error('La sesión de Web Admin venció');const user=adminUsers_().find(x=>x.username===parts[0]&&x.enabled!==false);if(!user||!['owner','admin','assistant'].includes(parts[1])||parts[1]!==user.role)throw new Error('La cuenta ya no tiene acceso a Web Admin');requireAdminPerson_(user);return{username:user.username,name:user.name||user.username,role:user.role,document:user.document||''}}
const ASSET_OPERATION_RULES_=createAssetHistory();
const RETIRED_OPERATION_ERROR_='Activo dado de baja. Solo el administrador maestro puede realizar operaciones.';
function isAssetMaster_(auth){return auth?.role==='owner'||auth?.principal===true;}
function requireAssetOperation_(asset,auth){
 if(productionWarehouseRetired_(asset)&&!isAssetMaster_(auth))throw new Error(RETIRED_OPERATION_ERROR_);
}
function canManageAssets_(auth){return Boolean(auth&&['owner','admin','assistant'].includes(auth.role))}
function requireAssetManager_(auth){if(!canManageAssets_(auth))throw new Error('Inicia sesión en Web Admin para administrar activos fijos')}
function requireAdmin_(auth){if(!isAdmin_(auth))throw new Error('Esta operación requiere el rol Administrador')}
// Formatos compartidos de SK Web. Su edición está reservada al administrador maestro.
function adminFormatsView_(cloud){
 return (cloud.documentFormats||[]).filter(row=>row&&!row.deleted).map(row=>({id:row.id,name:row.name,url:row.url,createdAt:row.createdAt,updatedAt:row.updatedAt}))
  .sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true,sensitivity:'base'})||a.id.localeCompare(b.id));
}
function adminFormats_(q,auth){
 if(!auth||!['owner','admin','assistant'].includes(auth.role))throw new Error('Inicia sesión en SK Web para consultar los formatos.');
 const mode=q.action==='adminFormatsListV1'?'list':q.action==='adminFormatsSaveV1'?'save':q.action==='adminFormatsDeleteV1'?'delete':'';
 if(!mode)throw new Error('Solicitud de formatos no válida.');
 if(mode==='list'){
  const file=findFile_(),cloud=file?readFile_(file):{};
  return json_({ok:true,formats:adminFormatsView_(cloud),updatedAt:cloud.updatedAt||''});
 }
 if(auth.role!=='owner')throw new Error('Solo el administrador maestro puede administrar los formatos.');
 const id=String(q.id||''),operationId=String(q.operationId||'');
 if(!/^FMT-[-a-zA-Z0-9]{12,90}$/.test(id)||!/^FMTOP-[-a-zA-Z0-9]{12,90}$/.test(operationId)||typeof q.baseRevision!=='string')throw new Error('El registro de formato no es válido. Vuelve a abrirlo.');
 let name='',url='';
 if(mode==='save'){
  if(typeof q.name!=='string'||typeof q.url!=='string')throw new Error('Escribe el nombre y el enlace del formato.');
  name=q.name.trim().replace(/\s+/g,' ');url=q.url.trim();
  if(!name||name.length>150||/[\u0000-\u001f\u007f]/.test(name))throw new Error('Escribe un nombre de formato de hasta 150 caracteres.');
  if(!url||url.length>2048||/[\s\u0000-\u001f\u007f\\<>"`]/.test(url)||!/^https?:\/\/[^/?#@]+(?:[/?#].*)?$/i.test(url))throw new Error('Escribe un enlace completo que comience por https:// o http://.');
 }
 const signature=JSON.stringify([mode,id,name,url,q.baseRevision]);
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const file=findFile_(),cloud=file?readFile_(file,lock):{},rows=cloud.documentFormats||[],previous=rows.find(row=>row.id===id);
  const repeated=rows.find(row=>row.lastOperationId===operationId);
  if(repeated){
   if(repeated.id!==id||repeated.lastOperationSignature!==signature)throw new Error('El identificador ya corresponde a otro cambio de formato.');
   return json_({ok:true,status:'already-applied',formats:adminFormatsView_(cloud),updatedAt:cloud.updatedAt||''});
  }
  if(previous?.deleted)throw new Error('El formato fue retirado. Actualiza la lista.');
  if((previous?.updatedAt||'')!==q.baseRevision||mode==='delete'&&!previous)throw new Error('El formato cambió en otro dispositivo. Actualiza la lista antes de editarlo.');
  if(mode==='save'&&rows.some(row=>row.id!==id&&!row.deleted&&cargoNorm_(row.name)===cargoNorm_(name)))throw new Error('Ya existe un formato con ese nombre.');
  const at=nextRevision_(previous?.updatedAt||cloud.updatedAt),row={...previous,id,createdAt:previous?.createdAt||at,updatedAt:at,
   updatedBy:auth.username,lastOperationId:operationId,lastOperationSignature:signature};
  if(mode==='delete')Object.assign(row,{deleted:true,deletedAt:at});else Object.assign(row,{name,url});
  cloud.documentFormats=rows.filter(value=>value.id!==id).concat(row);cloud.updatedAt=nextRevision_(cloud.updatedAt);
  writeFile_(file,cloud);
  return json_({ok:true,status:'accepted',formats:adminFormatsView_(cloud),updatedAt:cloud.updatedAt});
 }finally{lock.releaseLock()}
}
function adminUsersList_(){return json_({ok:true,users:adminUsers_().map(publicAdminUser_),adminRoles:['assistant','admin']})}
function adminUserSave_(q,auth){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const rows=adminUsers_(),id=String(q.id||''),now=new Date().toISOString();
  let user=rows.find(x=>x.id===id);
  if(id&&!user)throw new Error('El usuario no existe');
  if(user&&user.role==='owner')throw new Error('No se puede modificar al Desarrollador-administrador desde este formulario');
  const personId=String(q.personId||'').trim();
  if(!personId)throw new Error('Selecciona un colaborador registrado en Personal');
  const fileId=findFile_(),cloud=fileId?readFile_(fileId,lock):{};
  const person=(cloud.personal||[]).find(x=>String(x.id)===personId&&!x.deleted);
  if(!person)throw new Error('El colaborador no existe en la base central. Sincroniza Personal antes de conceder acceso.');
  const area=String(person.area||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
  if(area!=='seguridad fisica')throw new Error('Solo se permite conceder acceso a colaboradores del área Seguridad física');
  const document=String(person.documento||'').trim(),name=String(person.nombre||'').trim();
  if(!document||!name)throw new Error('Completa el nombre y documento del colaborador en Personal');
  if(user&&user.personId&&user.personId!==personId)throw new Error('No se puede transferir una cuenta a otro colaborador');
  if(rows.some(x=>x.id!==id&&(x.personId===personId||(x.document&&String(x.document).trim()===document))))throw new Error('Este colaborador ya tiene una cuenta Web Admin');
  const adminRole=assignableAdminRole_(q.adminRole??user?.role??'assistant');
  const username=validAdminUsername_(q.username),password=String(q.password||''),previousUsername=user&&user.username;
  if(rows.some(x=>x.username===username&&x.id!==id))throw new Error('Ese nombre de usuario ya está registrado');
  if(!user){if(password.length<8)throw new Error('La contraseña debe tener al menos 8 caracteres');user={id:'ADMIN-'+Utilities.getUuid(),createdAt:now};rows.push(user)}
  else if(password&&password.length<8)throw new Error('La contraseña debe tener al menos 8 caracteres');
  if(previousUsername&&previousUsername!==username&&!password)throw new Error('Al cambiar el usuario también debes asignar una contraseña nueva');
  const previous=id&&user.enabled!==false?[user.role]:[];
  const changed=previous[0]!==adminRole||previousUsername!==username||password;
  user.username=username;user.name=name;user.personId=personId;user.document=document;user.role=adminRole;user.enabled=q.enabled!==false;
  if(password)user.passwordHash=hashPin_(username,password);
  user.updatedAt=now;
  grantCommit_(user.enabled&&changed&&grantActor_(auth),person,'admin',
   !previous.length?'enable':previous[0]!==adminRole?'role':'reset',[adminRole],()=>saveAdminUsers_(rows),{previous});
  return json_({ok:true,user:publicAdminUser_(user)});
 }finally{lock.releaseLock()}
}
function adminUserDisable_(q){const lock=LockService.getScriptLock();lock.waitLock(30000);try{const rows=adminUsers_(),user=rows.find(x=>x.id===String(q.id||''));if(!user)throw new Error('El usuario no existe');if(user.role==='owner')throw new Error('No se puede desactivar al Administrador principal');user.enabled=false;user.updatedAt=new Date().toISOString();revokeInvitations_('admin',user.document);saveAdminUsers_(rows);return json_({ok:true,user:publicAdminUser_(user)})}finally{lock.releaseLock()}}
function adminSyncAuthorized_(incoming,since,auth,productionVersions,historyClient){if(!isAdmin_(auth)){const allowed=['personal','actas','consumptions','novelties','assets'],blocked=Object.keys(incoming||{}).filter(name=>Array.isArray(incoming[name])&&incoming[name].some(x=>x&&x.syncState==='pending')&&!allowed.includes(name));if(blocked.length)throw new Error('Tu rol no permite modificar: '+blocked.join(', '))}return adminSync_(incoming,!isAdmin_(auth)&&['novelties','assets'].some(name=>(incoming[name]||[]).some(row=>row&&row.syncState==='pending'))?'':since,auth,productionVersions,historyClient)}

// Control de marcas
function repairIncomeClass_(value){return /^(yt(?:\b|\d)|columnas?\b)/i.test(String(value||'').trim())}
function sandraKMine_(value){return cargoNorm_(value).replace(/[.\s-]/g,'')==='sandrak'}
function externalMinePrefix_(mine){const prefixes={'providencia':'P','el silencio':'S','carla':'C','alianza':'L'};return prefixes[cargoNorm_(mine)]||''}
// Conserva la identidad de la bodega al leer movimientos y fichas anteriores al cambio de nombre.
function warehouseReference_(value){
 if(typeof value!=='string')return value;
 return value.replace(/^(bodega (?:de )?|inventario de )?obras civiles(?=$|\s*·)/i,(_,prefix)=>(prefix||'')+'Sostenimiento');
}
function custodyAreas_(){return ['Plaza Blending','Producción','DESMIN','Sostenimiento','Selectivos']}
function initialCustodyArea_(row){
  if(!row)return '';
  if(row.areaInicial)return warehouseReference_(String(row.areaInicial).trim());
  if(!row.createdAt||row.areaAsignadaRevision?.at!==row.createdAt)return '';
  const label=String(row.areaAsignadaRevision.value??row.areaAsignada??'').trim().replace(/^Bodega Plaza Blending$/i,'Plaza Blending');
  return custodyAreas_().find(x=>x.toLowerCase()===warehouseReference_(label).toLowerCase())||'';
}
function testAssetBookHasHistory_(book){
 return ['historyState','historyReceipts','historyWarehouseBase','historySpareBase','historyCutIndex','historyDocumentIndex'].some(key=>book&&Object.prototype.hasOwnProperty.call(book,key));
}
function testAssetLifecycleReady_(book){
 const historyParts=[typeof historyTestAssetArchiveReady_,typeof historySqlQuery_,typeof historyArchiveVersion_,typeof historySqlEngine_,
  typeof historyQuery_,typeof historyReceipt_,typeof historyKey_,typeof historyOperationalMovements_];
 if(historyParts.some(type=>type!=='undefined')){
  return historyParts.every(type=>type==='function')&&historyTestAssetArchiveReady_();
 }
 if(testAssetBookHasHistory_(book))return false;
 // En el proyecto de un solo archivo, los respaldos independientes tienen sus
 // propias propiedades. Un puntero histórico en este proyecto exige sus módulos.
 try{
  const properties=PropertiesService.getScriptProperties().getProperties();
  return !Object.keys(properties).some(key=>/^SK_HISTORY_(?:SQL_|ARCHIVE_)/.test(key)||/^SQLITE_COPIA_(?:central|produccion|production|desmin|obras|selectivos)$/.test(key));
 }catch{return false;}
}
function collaboratorSyncCapabilities_(book){return{testAssetLifecycleV1:testAssetLifecycleReady_(book),assetCustodyV1:true,operationalHistoryV1:typeof historyQuery_==='function',collaboratorRevisionsV1:true,actaYearDeletionV1:true,actaYearDateDeletionV2:true,archiveDateCorrectionV1:true,unnumberedActasV1:true}}
function nextRevision_(previous){return new Date(Math.max(Date.now(),(Date.parse(previous)||0)+1)).toISOString()}
function plazaIncomeCapabilities_(){return{assetCustodyV1:true,operationalHistoryV1:typeof historyQuery_==='function',assetAvailabilityV1:true,selectivosWarehouseV1:true,obrasWarehouseV1:true,desminWarehouseV1:true,collaboratorRevisionsV1:true,movementReceiptsV1:true,independentMovementGroupsV1:true,inventoryLoansV1:true,loanReturnsV1:true,externalIncomeV1:true,mineExitsV1:true,mineReturnOwnerV2:true,mineSegoviaV1:true,mineSegoviaRepairOnly:true,mineRepairDestinationV1:true,externalMarkSeparator:'-',minePrefixes:{'Providencia':'P','El Silencio':'S','Carla':'C','Alianza':'L'}}}
function validatePlazaIncomeContext_(row,asset){
 if(row.paraReparacion!==undefined&&typeof row.paraReparacion!=='boolean')throw new Error('Indica si el ingreso es para reparación.');
 if(row.paraReparacion===false&&(row.incomeType==='REPARACIÓN'||row.receivedState==='En reparación'))throw new Error('El estado de reparación no coincide con el motivo del ingreso.');
 if(!row.incomeType&&!row.originMine)return false; // Compatibilidad con registros anteriores.
 if(!repairIncomeClass_(asset.clase))throw new Error('El tipo de ingreso especial solo corresponde a YT y columnas');
 if(!['TRASLADO','REPARACIÓN'].includes(row.incomeType)||!String(row.originMine||'').trim())throw new Error('Selecciona tipo de ingreso y mina de origen');
 return true;
}
function applyPlazaIncomeContext_(row,asset){
 const special=validatePlazaIncomeContext_(row,asset),repair=row.paraReparacion===true||row.incomeType==='REPARACIÓN';
 if(special){
  asset.ultimoTipoIngreso=row.incomeType;asset.ultimaMinaOrigen=String(row.originMine).trim();
 }
 if(special||row.paraReparacion!==undefined){
  asset.activoExterno=ownerMine(asset)!=='sandra k';
  asset.ingresoTemporal=repair&&asset.activoExterno;
 }
 if(repair){asset.estado='En reparación';asset.disponibleEntrega='No'}
}
function preparePlazaIncomeAsset_(asset,target){
 if(asset.areaInicial)asset.areaInicial=warehouseReference_(asset.areaInicial);
 if(asset.areaInicial&&!custodyAreas_().includes(asset.areaInicial))throw new Error('Selecciona un área de asignación inicial válida.');
 Object.assign(asset,warehouseCustody_(target));
 if(!repairIncomeClass_(asset.clase)||!asset.tipoIngresoInicial)return;
 const row={incomeType:asset.tipoIngresoInicial,originMine:asset.minaOrigen};
 validatePlazaIncomeContext_(row,asset);
 // Solo el alta define la propiedad. Ningún traslado posterior la cambia.
 asset.mina=String(row.originMine).trim();
 applyPlazaIncomeContext_(row,asset);
 if(asset.incomeMarking===true&&asset.activoExterno&&!externalMinePrefix_(asset.mina))throw new Error('La mina de origen no tiene un prefijo de marcación configurado');
}
function usesAutomaticAssetMark_(asset){
 const type=String(asset&&asset.clase||'').trim().toLowerCase();
 if(asset?.legacyUnmarked===true||!type||/^autorrescatador(?:es)?\b/i.test(type))return false;
 if(repairIncomeClass_(type))return asset.incomeMarking===true&&!!String(asset.minaOrigen||asset.mina||'').trim();
 return true;
}
function automaticAssetMarkCode_(index){
 if(!Number.isInteger(index)||index<0||index>=26*26*26)throw new Error('Se agotaron las marcas de tres letras. Contacta al administrador.');
 return String.fromCharCode(65+Math.floor(index/676),65+Math.floor(index/26)%26,65+index%26);
}
function markFamily_(clase){
  const type=String(clase||'').trim();
  if(/^yt(?:\b|\d)/i.test(type))return 'yt';
  if(/^columnas?(?:\b|\d)/i.test(type))return 'columna';
  return '';
}
function marksCanCollide_(leftClass,rightClass){
  const left=markFamily_(leftClass),right=markFamily_(rightClass);
  return !left||!right||left===right;
}
function markReservationClass_(entry,assets){
 return entry.assetClass||assets.get(entry.reservedForAssetId||entry.id)?.clase;
}
function reservationMine_(entry,assets){
 const recorded=entry.ownerMine||entry.mine;
 if(recorded)return ownerMine({mina:recorded});
 const owner=assets.get(entry.reservedForAssetId||entry.id);
 if(owner)return ownerMine(owner);
 const prefixes={P:'Providencia',S:'El Silencio',C:'Carla',L:'Alianza'};
 return ownerMine({mina:entry.scheme==='mine-prefix-v1'?prefixes[entry.prefix]:''});
}
function validateNewAssetMarks_(cloud,rows,registry){
 const code=value=>String(value??'').trim().toUpperCase(),previous=new Map((cloud.assets||[]).filter(Boolean).map(row=>[row.id,row])),final=new Map(previous),owners=new Map();
 function reserve(value,id,clase,mine){
  const mark=code(value);
  if(!id||!/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(mark))return;
  if(!owners.has(mark))owners.set(mark,[]);
  owners.get(mark).push({id,clase,mine});
 }
 for(const row of rows){const old=previous.get(row.id);final.set(row.id,old?.deleted?old:choose_(row,old))}
 // Conservar marcas reservadas.
 for(const row of registry)reserve(row.code,row.id,markReservationClass_(row,previous)||markReservationClass_(row,final),reservationMine_(row,previous));
 for(const row of [...previous.values(),...final.values()])for(const key of ['nuevaMarca','marcaActual','marcaInterna','marcaPrevia','marcaAnterior','numeroMarcaActual'])reserve(row[key],row.id,row.clase,ownerMine(row));
 for(const input of rows){
  const row=final.get(input.id),old=previous.get(input.id);if(!row||row.deleted)continue;
  for(const field of ['nuevaMarca','marcaActual','marcaInterna']){
   const mark=code(row[field]);if(!/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(mark)||old&&ownerMine(old)===ownerMine(row)&&markFamily_(old.clase)===markFamily_(row.clase)&&code(old[field])===mark)continue;
   const owner=(owners.get(mark)||[]).find(other=>other.id!==row.id&&other.mine===ownerMine(row)&&marksCanCollide_(row.clase,other.clase));
   if(!owner)continue;
   const otherId=owner.id;
   const other=previous.get(otherId)||final.get(otherId),label=other?[other.clase,other.numeroClase||other.numeroYT,other.serial&&'Serial: '+other.serial].filter(Boolean).join(' · '):'otro activo del registro histórico';
   throw new Error('La marca '+(field==='nuevaMarca'?'nueva ':'')+mark+' ya pertenece a '+label+'. No se guardaron los cambios. Revisa la marca de la ficha; para obtener una nueva utiliza «Solicitar marca nueva».');
  }
 }
}
// Cierre recuperable de una prueba. Un recibo "closing" bloquea nuevas operaciones
// sin liberar la marca hasta que todas las bodegas hayan confirmado su limpieza.
function testAssetCentralRows_(cloud,assetId){
 const names=['blendingIncomes','blendingDeliveries','novelties'],ids={},ownIds=new Set();
 for(const name of names){
  const selected=(cloud[name]||[]).filter(row=>row.assetId===assetId);
  ids[name]=selected.map(row=>row.id).sort();
  for(const row of selected){
   if(!row.id||cloud.historyReceipts?.[name]?.['$'+row.id]?.v)throw new Error('Hay un movimiento histórico de esta prueba que requiere revisión.');
   if(name!=='novelties'&&(Number(row.quantity)!==1||Number(row.stockDelta||0)!==0))
    throw new Error('El movimiento de prueba incluye cantidades que requieren revisión.');
   ownIds.add(row.id);
  }
 }
 for(const [name,rows] of Object.entries(cloud)){
  if(!Array.isArray(rows)||['closedTestAssets','assetMarkRegistry'].includes(name))continue;
  for(const row of rows){
   if(!row||name==='assets'&&row.id===assetId)continue;
   if(names.includes(name)&&row.assetId===assetId){
    if(row.loanId&&!ids.blendingDeliveries.includes(row.loanId))throw new Error('La devolución de prueba está vinculada a otro préstamo.');
    continue;
   }
   if(row.assetId===assetId||row.newAsset?.id===assetId||(Array.isArray(row.assetIds)&&row.assetIds.includes(assetId))||
      (name==='consumptions'&&(row.ytId===assetId||row.equipoId===assetId))||
      ['loanId','reversalOf','reversalMovementId','currentNoveltyId','sourceDeliveryId','sourceLoanId','sourceMovementId'].some(key=>ownIds.has(row[key])))
    throw new Error('Hay un registro operativo vinculado a la prueba. Revisa el vínculo antes de cerrarla.');
  }
 }
 return ids;
}
function adminCloseTestAsset_(q,auth){
 if(auth?.role!=='owner')throw new Error('Solo el administrador maestro puede cerrar una prueba.');
 const id=q.assetId;
 if(typeof id!=='string'||!id.trim()||id.length>150||typeof q.expectedMark!=='string'||typeof q.expectedUpdatedAt!=='string'||!q.expectedUpdatedAt)
  throw new Error('Sincroniza y selecciona la ficha de prueba antes de cerrarla.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const fileId=findFile_();
  if(!fileId)throw new Error('No se encontró la base central de la prueba.');
  // La recuperación automática de traslados modificaría los libros durante la validación.
  const cloud=readFile_(fileId),receipts=cloud.closedTestAssets||[];
  if(!testAssetLifecycleReady_(cloud))throw new Error('Revisa los módulos de historial de la central antes de cerrar una prueba.');
  let receipt=receipts.find(row=>row.id===id);
  if(receipt?.status==='closed')return json_({ok:true,alreadyClosed:true,assetId:id,markReleased:receipt.markReleased||'',updatedAt:cloud.updatedAt});
  const asset=(cloud.assets||[]).find(row=>row.id===id);
  if(!asset||asset.isTestAsset!==true)throw new Error('Esta ficha no corresponde a un activo de prueba.');
  const expectedMark=receipt?receipt.expectedMark:q.expectedMark,revision=receipt?receipt.expectedUpdatedAt:q.expectedUpdatedAt;
  if(revision!==(asset.updatedAt||asset.createdAt)||String(asset.nuevaMarca||'')!==expectedMark)
   throw new Error('La ficha o la marca cambió. Sincroniza y revisa la prueba antes de cerrarla.');
  const markRelease=testAssetMarkRelease_(cloud,asset,expectedMark);
  const movementIds=testAssetCentralRows_(cloud,id);
  if(receipt&&JSON.stringify(receipt.movementIds)!==JSON.stringify(movementIds))throw new Error('Los movimientos cambiaron durante el cierre de la prueba.');
  if(typeof historyArchiveVersion_==='function'&&historyArchiveVersion_('central')&&historySqlQuery_('central',{assetId:id,limit:1}).total)
   throw new Error('La prueba tiene datos en el histórico central. Revisa el archivo antes de cerrar.');
  const plans=testWarehousePlans_(cloud,id);
  if(!receipt){
   receipt={id,status:'closing',expectedMark,expectedUpdatedAt:revision,movementIds,by:auth.username,startedAt:new Date().toISOString()};
   cloud.closedTestAssets=receipts.concat(receipt);
   if(plans.length){
    cloud.updatedAt=nextRevision_(cloud.updatedAt);writeFile_(fileId,cloud);
   }
  }
  for(const plan of plans)applyTestWarehousePlan_(plan,id);
  for(const name of Object.keys(movementIds)){
   if(cloud[name])cloud[name]=cloud[name].filter(row=>row.assetId!==id);
  }
  cloud.assets=cloud.assets.filter(row=>row.id!==id);
  if(cloud.assetMarkRegistry)cloud.assetMarkRegistry=cloud.assetMarkRegistry.filter(row=>row.id!==id);
  // Solo el ID cerrado y su marca son necesarios para conciliar reintentos futuros.
  cloud.closedTestAssets=cloud.closedTestAssets.map(row=>row.id!==id?row:{
   id,status:'closed',closedAt:new Date().toISOString(),markReleased:expectedMark,...(markRelease?{markRelease}:{})
  });
  if(cloud.historyState)cloud.historyState.epoch=(Number(cloud.historyState.epoch)||0)+1;
  cloud.updatedAt=nextRevision_(cloud.updatedAt);
  writeFile_(fileId,cloud);
  return json_({ok:true,assetId:id,markReleased:expectedMark,updatedAt:cloud.updatedAt});
 }finally{lock.releaseLock()}
}

// Liberación de marcas
function protectLegacyMark_(input,old){
 const asset=Object.assign({},input);
 delete asset.markRelease;
 if(old?.markRelease)asset.markRelease=old.markRelease;
 if(old && !old.legacyUnmarked)delete asset.legacyUnmarked;
 if(old?.legacyUnmarked)asset.legacyUnmarked=true;
 if(asset.legacyUnmarked!==true)return asset;
 for(const key of ['markingPolicy','markStatus','markSequence','markAssignedAt','markScheme','markPrefix','markMine','markRequest','markRequestedAt'])delete asset[key];
 asset.nuevaMarca='';
 // Compatibilidad de marcas liberadas.
 if(old?.markRelease){
  for(const key of ['marcaInterna','marcaActual','marcaPrevia','marcaAnterior','numeroMarcaActual']){
   if(String(asset[key]||'').trim().toUpperCase()===old.markRelease.code)asset[key]=old[key]||'';
  }
 }
 return asset;
}
function assignAssetMarks_(cloud,rows,requestAuth){
 const registry=(Array.isArray(cloud.assetMarkRegistry)?cloud.assetMarkRegistry:[]).map(row=>Object.assign({},row,{code:String(row.code||'').trim().toUpperCase()}));
 const byId=new Map(registry.map(row=>[row.id,row])),existing=new Map((cloud.assets||[]).filter(Boolean).map(row=>[row.id,row]));
 const closures=new Map((cloud.closedTestAssets||[]).map(receipt=>[receipt.id,receipt]));
 rows=rows.map(input=>{
  if(closures.has(input.id))throw new Error('La prueba de este activo ya está cerrada. Sincroniza el dispositivo.');
  const old=existing.get(input.id),row=protectLegacyMark_(input,old);
  if(old?.isTestAsset===true){
   if(row.deleted||row.isTestAsset===false)throw new Error('Para retirar un activo de prueba, usa la opción de finalizar su prueba.');
   row.isTestAsset=true;
  }else if(row.isTestAsset===true){
   if(old)throw new Error('Solo puedes marcar un activo de prueba al crearlo.');
   if(requestAuth?.role!=='owner')throw new Error('Solo el administrador maestro puede crear activos de prueba.');
   if(row.deleted)throw new Error('El activo de prueba debe crearse con una ficha activa.');
  }else delete row.isTestAsset;
  return row;
 });
 // Secuencias por mina.
 const sequences=new Map();
 function sequenceFor(mine){
  if(!sequences.has(mine))sequences.set(mine,{used:new Set(),released:new Set(),next:0});
  return sequences.get(mine);
 }
 function reserveEntry(entry,mine){
  const sequence=sequenceFor(mine);
  sequence.used.add(entry.code);
  if(entry.scheme==='mine-prefix-v1'){
   // Reservas de marcas externas anteriores.
   if(/^[A-Z]{3}$/.test(entry.code))sequenceFor('sandra k').used.add(entry.code);
   return;
  }
  const ordinal=/^[A-Z]{3}$/.test(entry.code)?[...entry.code].reduce((n,c)=>n*26+c.charCodeAt(0)-65,0):-1;
  sequence.next=Math.max(sequence.next,ordinal+1,Number.isInteger(entry.sequence)?entry.sequence+1:0);
 }
 for(const receipt of closures.values()){
  const release=receipt.markRelease;
  if(release?.ownerMine&&/^[A-Z]{3}$/.test(release.code))sequenceFor(release.ownerMine).released.add(release.code);
 }
 for(const entry of registry)reserveEntry(entry,reservationMine_(entry,existing));
 for(const asset of existing.values()){
  if(asset.markRelease)sequenceFor(asset.markRelease.ownerMine).released.add(asset.markRelease.code);
  if(!byId.has(asset.id)&&asset.markingPolicy==='letters-v1'&&asset.markStatus==='assigned'&&asset.nuevaMarca){
   reserveEntry({code:String(asset.nuevaMarca).trim().toUpperCase(),scheme:asset.markScheme,sequence:asset.markSequence},ownerMine(asset));
  }
 }
 for(const asset of (cloud.assets||[]).concat(rows)){
  if(!asset)continue;
  const used=sequenceFor(ownerMine(asset)).used;
  for(const key of ['marcaInterna','marcaActual','nuevaMarca','marcaPrevia','marcaAnterior','numeroMarcaActual']){
   const code=String(asset[key]||'').trim().toUpperCase();
   if(/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(code))used.add(code);
   if(!asset.mina&&!asset.minaOrigen&&/^[PSCL]-[A-Z]{2}$/.test(code)){
    const inferred=reservationMine_({scheme:'mine-prefix-v1',prefix:code[0]},existing);
    sequenceFor(inferred).used.add(code);
   }
  }
 }
 let changed=false;
 const assets=rows.map(input=>{
  const asset=Object.assign({},input),old=existing.get(asset.id);

  if(old&&Array.isArray(old.markCorrections))asset.markCorrections=old.markCorrections;else delete asset.markCorrections;
  let entry=byId.get(asset.id);
  if(entry&&!entry.ownerMine&&!entry.mine&&old&&ownerMine(old)!==ownerMine(asset)){entry.ownerMine=ownerMine(old);changed=true;}
  const requested=asset.markingPolicy==='letters-v1',eligible=usesAutomaticAssetMark_(asset);
  const existingRequest=!!(old&&asset.markRequest==='existing-v1'&&canManageAssets_(requestAuth)&&!old.deleted&&!String(old.nuevaMarca||'').trim()&&usesAutomaticAssetMark_(old)&&eligible);
  // Conservar marcas emitidas.
  if(!entry&&old&&old.markingPolicy==='letters-v1'&&old.markStatus==='assigned'&&/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(old.nuevaMarca||'')){
   entry={id:old.id,assetClass:old.clase,ownerMine:ownerMine(old),code:old.nuevaMarca,sequence:old.markSequence,issuedAt:old.markAssignedAt,...(old.markScheme==='mine-prefix-v1'?{scheme:old.markScheme,prefix:old.markPrefix,mine:old.markMine}:{})};registry.push(entry);byId.set(entry.id,entry);reserveEntry(entry,ownerMine(old));changed=true;
  }
  if(!entry&&requested&&eligible&&(!old||old.markingPolicy==='letters-v1'&&old.markStatus==='pending'||existingRequest)){
   const mine=ownerMine(asset),pool=sequenceFor(mine);
   const external=asset.incomeMarking===true&&asset.activoExterno===true&&repairIncomeClass_(asset.clase),prefix=external?externalMinePrefix_(asset.mina):'';
   if(external){
    if(!prefix)throw new Error('La mina de origen no tiene un prefijo de marcación configurado');
    const legacySuffixes=new Set(registry.filter(row=>row.scheme==='mine-prefix-v1'&&row.prefix===prefix&&reservationMine_(row,existing)===mine&&/^[A-Z]{3}$/.test(row.code||'')).map(row=>row.code.slice(1)));
    let sequence=0;const code=index=>prefix+'-'+String.fromCharCode(65+Math.floor(index/26),65+index%26);
    while(sequence<676&&(pool.used.has(code(sequence))||legacySuffixes.has(code(sequence).slice(2))))sequence++;
    if(sequence>=676)throw new Error('Se agotaron las marcas del prefijo '+prefix+' para '+asset.mina+'. Contacta al administrador.');
    entry={id:asset.id,assetClass:asset.clase,ownerMine:mine,code:code(sequence),sequence:sequence,issuedAt:new Date().toISOString(),scheme:'mine-prefix-v1',prefix:prefix,mine:asset.mina};
   }else{
    // Las marcas internas y externas usan series independientes.
    const released=[...pool.released].sort().find(code=>!pool.used.has(code));
    if(!released)while(pool.next<17576&&pool.used.has(automaticAssetMarkCode_(pool.next)))pool.next++;
    const code=released||automaticAssetMarkCode_(pool.next);
    const ordinal=released?[...code].reduce((n,c)=>n*26+c.charCodeAt(0)-65,0):pool.next;
    entry={id:asset.id,assetClass:asset.clase,ownerMine:mine,code,sequence:ordinal,issuedAt:new Date().toISOString()};
   }
   registry.push(entry);byId.set(entry.id,entry);reserveEntry(entry,mine);changed=true;
  }
  if(entry){
   if(old&&old.markPreviousValues&&!existingRequest){
    for(const key of ['markPreviousValues','markRequestedBy','markRequestedByName','markRequestedAt'])asset[key]=old[key];
    if(asset.markRequest==='existing-v1'&&asset.markStatus==='pending')asset.marcaPrevia=old.marcaPrevia||'';
   }
   if(existingRequest){
    const previous=String(old.marcaActual||old.marcaInterna||'').trim();
    if(previous&&!String(asset.marcaPrevia||'').trim())asset.marcaPrevia=previous;
    asset.markPreviousValues={marcaActual:old.marcaActual||'',marcaInterna:old.marcaInterna||'',marcaPrevia:old.marcaPrevia||''};
    asset.markRequestedBy=requestAuth.username||'';asset.markRequestedByName=requestAuth.name||'';
    asset.updatedAt=nextRevision_(Date.parse(asset.updatedAt||'')>Date.parse(old.updatedAt||'')?asset.updatedAt:old.updatedAt);
   }
   const prior=String(asset.marcaActual||asset.marcaInterna||'').trim();
   if(!old&&prior&&prior!==entry.code&&!asset.marcaAnterior)asset.marcaAnterior=prior;
   Object.assign(asset,{marcaInterna:entry.code,marcaActual:entry.code,nuevaMarca:entry.code,markingPolicy:'letters-v1',markStatus:'assigned',markSequence:entry.sequence,markAssignedAt:entry.issuedAt,...(entry.scheme==='mine-prefix-v1'?{markScheme:entry.scheme,markPrefix:entry.prefix,markMine:entry.mine}:{})});
  }else if(requested){
   if(asset.markRequest==='existing-v1'&&old&&String(old.nuevaMarca||'').trim()){
    for(const key of ['marcaInterna','marcaActual','nuevaMarca','marcaPrevia'])asset[key]=old[key]||'';
   }

   for(const key of ['markingPolicy','markStatus','markSequence','markAssignedAt']){if(old&&Object.prototype.hasOwnProperty.call(old,key))asset[key]=old[key];else delete asset[key]}
  }
  return asset;
 });
 validateNewAssetMarks_(cloud,assets,registry);
 // Validar contra el registro central de marcas.
 for(const asset of assets){
  const old=existing.get(asset.id),effective=old?.deleted?old:choose_(asset,old);
  if(!effective||effective.deleted||byId.has(asset.id))continue;
  if(String(effective.nuevaMarca||'').trim().toUpperCase()!==String(old?.nuevaMarca||'').trim().toUpperCase())throw new Error('La marca nueva solo puede asignarla la base central. Actualiza la app y usa «Solicitar marca nueva» o «Corregir marca duplicada».');
 }
 return{assets:assets,registry:registry,changed:changed};
}

function testAssetMarkRelease_(cloud,asset,expectedMark){
 if(!asset||asset.isTestAsset!==true)throw new Error('Selecciona una ficha creada como activo de prueba.');
 const code=value=>String(value||'').trim().toUpperCase();
 const current=code(asset.nuevaMarca);
 if(typeof expectedMark!=='string'||code(expectedMark)!==current)throw new Error('La marca de la prueba cambió. Sincroniza y revisa la ficha.');
 const registry=cloud.assetMarkRegistry||[],issued=registry.filter(row=>row.id===asset.id);
 if(asset.markCorrections?.length||asset.markRelease||registry.some(row=>row.reservedForAssetId===asset.id)){
  throw new Error('La ficha de prueba tiene correcciones o liberaciones de marca anteriores. Revisa su historial de marcación antes de cerrarla.');
 }
 if(!current&&!issued.length)return null;
 if(issued.length!==1||issued[0].reservedForAssetId||code(issued[0].code)!==current||asset.markStatus!=='assigned'||
    !/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(current)){
  throw new Error('La reserva central no coincide con la marca del activo de prueba.');
 }
 const assets=new Map((cloud.assets||[]).filter(Boolean).map(row=>[row.id,row]));
 const mine=reservationMine_(issued[0],assets);
 const aliases=['nuevaMarca','marcaInterna','marcaActual','marcaPrevia','marcaAnterior','numeroMarcaActual'];
 const sharedAsset=[...assets.values()].some(row=>row.id!==asset.id&&ownerMine(row)===mine&&aliases.some(key=>code(row[key])===current));
 const sharedReserve=registry.some(row=>row.id!==asset.id&&code(row.code)===current&&reservationMine_(row,assets)===mine);
 if(sharedAsset||sharedReserve)throw new Error('La marca de la prueba está vinculada a otra ficha o reserva en la misma mina.');
 return /^[A-Z]{3}$/.test(current)&&issued[0].scheme!=='mine-prefix-v1'?{code:current,ownerMine:mine}:null;
}

function adminReleaseLegacyMark_(q,auth){
 requireAdmin_(auth);
 const assetId=String(q.assetId||'').trim(),code=String(q.expectedMark||'').trim().toUpperCase();
 if(!assetId||!/^[A-Z]{3}$/.test(code))throw new Error('Selecciona el activo y su marca automática de tres letras.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const fileId=findFile_(),cloud=fileId?readFile_(fileId,lock):{},assets=cloud.assets||[],registry=cloud.assetMarkRegistry||[];
  const old=assets.find(asset=>asset.id===assetId);
  if(old?.isTestAsset||(cloud.closedTestAssets||[]).some(receipt=>receipt.id===assetId))throw new Error('Para liberar la marca de un activo de prueba, finaliza su prueba.');
  if(!old||old.deleted)throw new Error('La ficha del activo ya no está disponible.');
  if(old.markRelease?.code===code&&old.legacyUnmarked)return json_({ok:true,asset:old,updatedAt:cloud.updatedAt});
  requireAssetOperation_(old,auth);
  const key=value=>String(value||'').trim().toUpperCase();
  if(old.markingPolicy!=='letters-v1'||old.markStatus!=='assigned'||old.markScheme==='mine-prefix-v1'||!usesAutomaticAssetMark_(old)||key(old.nuevaMarca)!==code)throw new Error('La marca automática de esta ficha cambió. Sincroniza y revisa el activo.');
  const entries=registry.filter(entry=>entry.id===assetId);
  if(entries.length>1||entries.some(entry=>entry.reservedForAssetId||entry.scheme==='mine-prefix-v1'||key(entry.code)!==code))throw new Error('La reserva central no coincide con la ficha. Revisa el historial de marcación.');
  const byId=new Map(assets.map(row=>[row.id,row])),mine=entries.length?reservationMine_(entries[0],byId):ownerMine(old);
  const aliases=['nuevaMarca','marcaInterna','marcaActual','marcaPrevia','marcaAnterior','numeroMarcaActual'];
  const otherUse=assets.some(row=>row.id!==assetId&&ownerMine(row)===mine&&aliases.some(field=>key(row[field])===code));
  const otherReservation=registry.some(entry=>entry.id!==assetId&&key(entry.code)===code&&reservationMine_(entry,byId)===mine);
  const historicUse=['marcaPrevia','marcaAnterior','numeroMarcaActual'].some(field=>key(old[field])===code);
  if(otherUse||otherReservation||historicUse)throw new Error('La marca '+code+' tiene otra asignación o reserva en esta mina. Revisa las fichas antes de liberarla.');
  const at=nextRevision_(old.updatedAt||old.createdAt);
  const asset=protectLegacyMark_(Object.assign({},old,{legacyUnmarked:true}),null);
  for(const field of ['marcaInterna','marcaActual']){
   if(key(asset[field])===code)asset[field]=old.markPreviousValues?.[field]||'';
   if(key(asset[field])===code)throw new Error('La marca también figura como identificación previa del activo.');
  }
  asset.markRelease={code,ownerMine:mine,at,by:auth.username,byName:auth.name||auth.username,assignedAt:old.markAssignedAt||entries[0]?.issuedAt||''};
  asset.updatedAt=at;asset.syncState='synced';
  const remaining=registry.filter(entry=>entry.id!==assetId);
  validateNewAssetMarks_(cloud,[asset],remaining);
  cloud.assets=assets.map(row=>row.id===assetId?asset:row);
  cloud.assetMarkRegistry=remaining;
  cloud.updatedAt=nextRevision_(cloud.updatedAt);
  writeFile_(fileId,cloud);
  return json_({ok:true,asset,updatedAt:cloud.updatedAt});
 }finally{lock.releaseLock()}
}
function adminCorrectAssetMark_(q,auth){
 requireAssetManager_(auth);
 const assetId=String(q.assetId||'').trim(),expectedMark=String(q.expectedMark||'').trim().toUpperCase();
 if(!assetId||!/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(expectedMark))throw new Error('Selecciona el activo y la marca duplicada que deseas corregir.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const fileId=findFile_(),cloud=fileId?readFile_(fileId,lock):{},assets=cloud.assets||[],old=assets.find(row=>row&&row.id===assetId&&!row.deleted);
  if(old?.isTestAsset||(cloud.closedTestAssets||[]).some(receipt=>receipt.id===assetId))throw new Error('Para liberar la marca de un activo de prueba, finaliza su prueba.');
  if(!old)throw new Error('El activo no está disponible en la base central. Sincroniza y vuelve a abrir su ficha.');
  const history=Array.isArray(old.markCorrections)?old.markCorrections:[],previous=history.find(row=>row.from===expectedMark);
  // La marca anterior queda reservada.
  if(previous)return json_({ok:true,asset:old,correction:previous,alreadyCorrected:true,updatedAt:cloud.updatedAt});
  requireAssetOperation_(old,auth);
  const code=value=>String(value||'').trim().toUpperCase(),registry=cloud.assetMarkRegistry||[];
  if(code(old.nuevaMarca)!==expectedMark)throw new Error('La marca del activo cambió. Sincroniza y revisa la ficha antes de corregirla.');
  if(!usesAutomaticAssetMark_(old))throw new Error('Esta clase no usa la secuencia automática de marcas.');
  const assetById=new Map(assets.filter(Boolean).map(row=>[row.id,row]));
  const duplicate=assets.some(row=>row&&row.id!==assetId&&ownerMine(row)===ownerMine(old)&&marksCanCollide_(old.clase,row.clase)&&['nuevaMarca','marcaActual','marcaInterna'].some(key=>code(row[key])===expectedMark))||
   registry.some(row=>row&&(row.reservedForAssetId||row.id)!==assetId&&code(row.code)===expectedMark&&reservationMine_(row,assetById)===ownerMine(old)&&marksCanCollide_(old.clase,markReservationClass_(row,assetById)));
  if(!duplicate)throw new Error('La base central no encontró otra asignación de esta marca. Se conserva la marca actual.');
  const timestamp=nextRevision_(old.updatedAt||old.createdAt),archiveId='mark-correction:'+assetId+':'+expectedMark;
  const priorEntries=registry.filter(row=>row.id===assetId),keptRegistry=registry.filter(row=>row.id!==assetId).map(row=>Object.assign({},row));
  const reserved=new Map();for(const entry of priorEntries)reserved.set(code(entry.code),entry);
  for(const key of ['nuevaMarca','marcaActual','marcaInterna']){const value=code(old[key]);if(/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(value)&&!reserved.has(value))reserved.set(value,{code:value,sequence:old.markSequence,issuedAt:old.markAssignedAt,...(old.markScheme==='mine-prefix-v1'?{scheme:old.markScheme,prefix:old.markPrefix,mine:old.markMine}:{})});}
  for(const [value,entry] of reserved)keptRegistry.push(Object.assign({},entry,{id:archiveId+':'+value,code:value,assetClass:entry.assetClass||old.clase,ownerMine:entry.ownerMine||ownerMine(old),reservedForAssetId:assetId,retiredAt:timestamp,reason:'Corrección de marca duplicada'}));

  const candidate=Object.assign({},old,{marcaInterna:'',marcaActual:'',nuevaMarca:'',markingPolicy:'letters-v1',markStatus:'pending',updatedAt:timestamp,syncState:'synced'});
  for(const key of ['markSequence','markAssignedAt','markScheme','markPrefix','markMine','markRequest'])delete candidate[key];
  const working=Object.assign({},cloud,{assets:assets.filter(row=>row.id!==assetId),assetMarkRegistry:keptRegistry});
  const marking=assignAssetMarks_(working,[candidate],auth),corrected=marking.assets[0];
  const correction={id:archiveId,from:expectedMark,to:corrected.nuevaMarca,at:timestamp,by:auth.username||'',byName:auth.name||auth.username||'',reason:'Corrección de marca duplicada',previousValues:{marcaInterna:old.marcaInterna||'',marcaActual:old.marcaActual||'',nuevaMarca:old.nuevaMarca||''}};
  corrected.markCorrections=history.concat(correction);
  cloud.assets=assets.map(row=>row.id===assetId?corrected:row);cloud.assetMarkRegistry=marking.registry;cloud.updatedAt=nextRevision_(cloud.updatedAt);
  writeFile_(fileId,cloud);return json_({ok:true,asset:corrected,correction:correction,updatedAt:cloud.updatedAt});
 }finally{lock.releaseLock()}
}

// Recuperación de marcas pendientes
function completePendingAssetMarks_(cloud){
 const pending=(cloud.assets||[]).filter(asset=>asset&&!asset.deleted&&asset.markingPolicy==='letters-v1'&&asset.markStatus==='pending'&&usesAutomaticAssetMark_(asset));
 if(!pending.length)return false;
 const marking=assignAssetMarks_(cloud,pending),updatedAt=new Date().toISOString(),byId=new Map(marking.assets.map(asset=>[asset.id,Object.assign({},asset,{updatedAt:updatedAt,syncState:'synced'})]));
 cloud.assets=cloud.assets.map(asset=>byId.get(asset.id)||asset);cloud.assetMarkRegistry=marking.registry;cloud.updatedAt=updatedAt;
 return true;
}

// Registro de activos
function assetOptionalFlag_(value){
 if(value===true||value===1||/^(?:s[ií]|true|yes|1)$/i.test(String(value??'').trim()))return true;
 if(value===false||value===0||/^(?:no|false|0)$/i.test(String(value??'').trim()))return false;
 return null;
}
function assetEquipmentDetails_(asset){
 const descriptions=(Array.isArray(asset.accessories)?asset.accessories:Array.isArray(asset.accesorios)?asset.accesorios:[])
  .map(value=>typeof value==='string'?value:value?.description??value?.descripcion)
  .filter(value=>typeof value==='string'&&value.trim()).map(value=>({description:value.trim()}));
 const grinder=/^pulidoras?\b/.test(cargoNorm_(asset.clase));
 const cordlessField=['inalambrica','inalámbrica','esInalambrica','isCordless','cordless'].find(key=>Object.prototype.hasOwnProperty.call(asset,key));
 const cordless=grinder&&cordlessField?assetOptionalFlag_(asset[cordlessField]):null;
 const flagged=assetOptionalFlag_(asset.hasAccessories??asset.tieneAccesorios);
 const result={hasAccessories:descriptions.length?true:flagged,accessories:descriptions};
 if(grinder)result.inalambrica=cordless;
 return result;
}
function preserveAssetEquipmentDetails_(row,stored){
 if(!stored)return;
 for(const key of ['inalambrica','inalámbrica','esInalambrica','isCordless','cordless','tamano','tamaño','size','sizeInches','tamanoPulgadas','tamañoPulgadas','unidadTamano','unidadTamaño','tamanoUnidad','tamañoUnidad','sizeUnit','hasAccessories','accessories','accesorios','tieneAccesorios']){
  if(!(key in row)&&key in stored)row[key]=stored[key];
 }
}
function assistantAssetFingerprint_(row,includeAccessories=true,includeSerialStatus=true){
 const fields=['id','clase','numeroYT','numeroClase','modelo','fabricante','serial','estadoVisor','largo','marcada','mina','fechaIngreso','fechaNovedad','horaNovedad','descripcionNovedad','documentoResponsable','nombreResponsable','documentoBodeguero','nombreBodeguero','ubicacion','estado','disponibleEntrega','asignadaId','observaciones','marcaAnterior','numeroMarcaActual','createdAt','deleted'];
 if(row.classNumberPolicy==='auto-v1'){for(const field of ['numeroYT','numeroClase']){const index=fields.indexOf(field);if(index>=0)fields.splice(index,1)}}
 if(includeAccessories&&(Object.prototype.hasOwnProperty.call(row,'hasAccessories')||Object.prototype.hasOwnProperty.call(row,'accessories')))fields.push('hasAccessories','accessories');
 if(includeSerialStatus&&row.serialStatus)fields.push('serialStatus');
 if(row.legacyUnmarked===true)fields.push('legacyUnmarked');
 if(row.areaInicial)fields.push('areaInicial');
 if(row.marcaPrevia)fields.push('marcaPrevia');if(row.areaAsignada)fields.push('areaAsignada');
 if(row.incomeMarking||row.tipoIngresoInicial)fields.push('incomeMarking','tipoIngresoInicial','minaOrigen','activoExterno');
 if(!usesAutomaticAssetMark_(row))fields.push('marcaInterna','marcaActual','nuevaMarca');
 return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(fields.map(key=>[key,key==='accessories'?JSON.stringify(row[key]||[]):key==='hasAccessories'?JSON.stringify(row[key]??null):String(row[key]||'')])),Utilities.Charset.UTF_8));
}
function prepareAssistantAsset_(row,cloud,known,auth){
 if(row.classNumberPolicy==='auto-v1'&&automaticClassNumberEligible_(row.clase)){row.numeroClase=automaticClassNumber_(Array.from(known.values()),row);row.numeroYT=row.numeroClase;}
 const text=value=>String(value||'').trim(),number=text(row.numeroClase||row.numeroYT);
 if(row.deleted||!text(row.clase)||!number||!text(row.ubicacion)||!stamp_(row)||!Date.parse(row.createdAt||''))throw new Error('El activo nuevo requiere clase, número de clase, ubicación y fecha de registro válidos');
 const criterion=(cloud.inventoryCriteria||[]).find(item=>item&&!item.deleted&&item.active!==false&&item.isFixedAsset===true&&cargoNorm_(item.name||item.nombre||item.elemento)===cargoNorm_(row.clase));
 if(!criterion)throw new Error('Selecciona una CLASE activa de Criterios de inventario');
 if(!hasAssetIdentity_(row,criterion))throw new Error('Ingresa el SERIAL real o «No registra». La marca anterior no reemplaza el serial.');const automatic=usesAutomaticAssetMark_(row);
 for(const [flag,field] of [['usesSerial','serial'],['usesLength','largo'],['usesModel','modelo'],['usesManufacturer','fabricante'],['requiresInternalMark','marcaInterna']])if(!['serial','marcaInterna'].includes(field)&&criterion[flag]&&!(automatic&&field==='marcaInterna')&&!text(row[field]))throw new Error('Falta un campo obligatorio del activo: '+field);
 for(const existing of known.values()){
  if(existing.deleted||ownerMine(existing)!==ownerMine(row)||cargoNorm_(existing.clase)!==cargoNorm_(row.clase))continue;
  const same=(a,b)=>text(a)&&cargoNorm_(a)!=='no aplica'&&cargoNorm_(a)===cargoNorm_(b);
  if(same(number,existing.numeroClase||existing.numeroYT)||same(assetUniqueSerialKey_(row.serial),assetUniqueSerialKey_(existing.serial))||!automatic&&same(row.marcaActual||row.marcaInterna,existing.marcaActual||existing.marcaInterna))throw new Error('Este activo ya existe: revisa número de clase, serial y marca');
 }
 const asset=Object.assign({},row,{numeroClase:number,numeroYT:number,registeredBy:auth.username,registeredByName:auth.name||auth.username,registrationFingerprint:assistantAssetFingerprint_(row)});
 for(const key of ['markingPolicy','markStatus','markSequence','markAssignedAt'])delete asset[key];
 if(automatic)Object.assign(asset,{marcaInterna:'',marcaActual:'',nuevaMarca:'',markingPolicy:'letters-v1',markStatus:'pending'});
 return asset;
}

// Historial de activos
function validateCustody_(row,cloud){
 if(row.areaActual)row.areaActual=warehouseReference_(row.areaActual);
 if(row.ubicacion)row.ubicacion=warehouseReference_(row.ubicacion);
 if(row.areaActual&&!custodyAreas_().includes(row.areaActual))throw new Error('Selecciona un área actual válida.');
 if(row.minaActual){
  const catalog=(cloud.inventoryCriteria||[]).find(r=>r&&(r.id==='SYSTEM-FORM-OPTIONS-V1'||r.recordType==='formOptions'));
  const mines=catalog?.options?.['asset.owner']||['Sandra K','Providencia','El Silencio','Carla','Alianza'];
  if(!Array.isArray(mines)||!mines.includes(row.minaActual))throw new Error('Selecciona una mina actual válida.');
 }
}
function protectAssetCustody_(row,old,cloud){
 const initial=initialCustodyArea_(old);
 if(row.areaInicial)row.areaInicial=warehouseReference_(row.areaInicial);
 if(initial)row.areaInicial=initial;
 else if(row.areaInicial&&!custodyAreas_().includes(row.areaInicial))throw new Error('Selecciona un área de asignación inicial válida.');
 if(!old){validateCustody_(row,cloud);return;}
 // Las fichas viejas pueden omitir estos campos. Solo los movimientos y novedades cambian la ubicación.
 if(old.mina||old.minaOrigen)row.mina=old.mina||old.minaOrigen;
 for(const key of ['minaOrigen','minaActual','areaActual']){
  if(key in old)row[key]=key==='areaActual'?warehouseReference_(old[key]):old[key];else delete row[key];
 }
}
function prepareAdminNovelties_(incoming,cloud,auth){
 const pending=name=>(Array.isArray(incoming[name])?incoming[name]:[]).filter(row=>row&&row.id&&row.syncState==='pending');
 const novelties=pending('novelties'),assets=pending('assets'),limited=auth&&!isAdmin_(auth);

 const dated=novelties.filter(row=>row.datedNovelty||row.fechaNovedad&&row.horaNovedad||row.noveltyAction);
 const datedIds=new Set(dated.map(row=>row.assetId));
 const histories=new Map(),profiles=new Map(),rules=createAssetHistory();
 for(const name of ['novelties','blendingIncomes','blendingDeliveries']){
  for(const row of dated.length&&cloud[name]||[]){
   if(!row||!datedIds.has(row.assetId))continue;
   if(!histories.has(row.assetId))histories.set(row.assetId,{personal:cloud.personal||[]});
   const group=histories.get(row.assetId);(group[name]||(group[name]=[])).push(row);
  }
 }
 function remember(event){
  accepted.push(event);historical.set(event.id,event);
  if(!histories.has(event.assetId))histories.set(event.assetId,{personal:cloud.personal||[]});
  const group=histories.get(event.assetId),rows=group.novelties||(group.novelties=[]),index=rows.findIndex(row=>row.id===event.id);
  if(index<0)rows.push(event);else rows[index]=event;
 }
 const visorChange=value=>cargoNorm_(value)==='cambio de color del visor';
 const assetMap=new Map((cloud.assets||[]).filter(Boolean).map(row=>[row.id,row]));
 const historical=new Map((cloud.novelties||[]).filter(Boolean).map(row=>[row.id,row]));
 const documents=new Map((cloud.actas||[]).filter(row=>row&&!row.deleted).map(row=>[row.id,row]));pending('actas').forEach(row=>{if(!row.deleted)documents.set(row.id,row)});
 const patches=new Map(),accepted=[],assetIds=new Set();
 for(const row of assets){
  const old=assetMap.get(row.id);
  preserveAssetEquipmentDetails_(row,old);
  protectAssetCustody_(row,old,cloud);
  if(row.assetDetailsOnly){if(old)rules.preserveLastNovelty(row,old);delete row.assetDetailsOnly;}
  if(old&&dated.some(event=>!event.datedNovelty&&event.assetId===row.id&&event.updatedAt===row.updatedAt)){
   for(const key of ['estado','ubicacion','areaAsignada','estadoVisor']){
    if(key in old)row[key]=old[key];else delete row[key];
   }
  }
  if(old?.currentNoveltyId&&datedIds.has(row.id)&&row.currentNoveltyId!==old.currentNoveltyId){
   const incomingDate=(row.fechaNovedad||'')+' '+(row.horaNovedad||'00:00');
   const currentDate=(old.fechaNovedad||'')+' '+(old.horaNovedad||'00:00');
   if(incomingDate<=currentDate){
    for(const key of ['currentNoveltyId','fechaNovedad','horaNovedad','descripcionNovedad','estado','ubicacion','areaAsignada','areaAsignadaRevision','estadoVisor','nombreResponsable','documentoResponsable','nombreBodeguero','documentoBodeguero','asignadaId','disponibleEntrega']){
     if(key in old)row[key]=old[key];else delete row[key];
    }
   }
  }
  if(old&&dated.some(event=>event.assetId===row.id&&event.noveltyAction)){
   const current=rules.snapshot(old);
   for(const key of Object.keys(rules.snapshot(row)))if(!(key in current))delete row[key];
   Object.assign(row,current);
  }
  if(!limited)patches.set(row.id,row);
 }
 if(limited)assets.forEach(row=>{
  if(assetIds.has(row.id))throw new Error('El lote contiene un activo repetido');
  assetIds.add(row.id);
  const previous=assetMap.get(row.id);
  if(!previous){const created=prepareAssistantAsset_(row,cloud,assetMap,auth);assetMap.set(row.id,created);patches.set(row.id,created);return;}
  if(row.markRequest!=='existing-v1'&&stamp_(row)<=stamp_(previous)&&previous.registeredBy===auth.username&&previous.registrationFingerprint&&
     ['inalambrica','inalámbrica','esInalambrica','isCordless','cordless','tamano','tamaño','size','sizeInches','tamanoPulgadas','tamañoPulgadas','unidadTamano','unidadTamaño','tamanoUnidad','tamañoUnidad','sizeUnit'].every(key=>row[key]===previous[key])){
   const sameAccessories=JSON.stringify([previous.hasAccessories??null,previous.accessories||[]])===JSON.stringify([row.hasAccessories??null,row.accessories||[]]);
   const sameSerialStatus=String(previous.serialStatus||'')===String(row.serialStatus||'');
   if(previous.registrationFingerprint===assistantAssetFingerprint_(row)||(sameAccessories&&previous.registrationFingerprint===assistantAssetFingerprint_(row,false))||(sameSerialStatus&&(previous.registrationFingerprint===assistantAssetFingerprint_(row,true,false)||(sameAccessories&&previous.registrationFingerprint===assistantAssetFingerprint_(row,false,false)))))return;
  }
  patches.set(row.id,row);
 });
 novelties.slice().sort(rules.comparePendingNovelties).forEach(row=>{
  const asset=assetMap.get(row.assetId)||(!limited&&assets.find(item=>item.id===row.assetId));
  row.descripcion=String(row.descripcion||'').replace(/\s*\([^()]*\)\s*$/,'').trim();if(/^dad[oa](?:\/[oa])? de baja$/.test(cargoNorm_(row.estado)))row.ubicacion='Desechado/a';const visor=visorChange(row.descripcion),previous=historical.get(row.id);
  if(previous&&previous.assetId!==row.assetId)throw new Error('La novedad pertenece a otro activo.');
  if(previous?.kind==='chainsawConsumption'){
   if(row.noveltyAction||row.deleted||row.reversed)throw new Error('La novedad está vinculada al consumo confirmado en la bodega.');
   accepted.push(Object.assign({},previous,{syncState:'pending'}));return;
  }
  if(row.noveltyAction){
   requireAdmin_(auth);
   const action=row.noveltyAction;
   if(!action.id||!['revert','delete'].includes(action.kind))throw new Error('Selecciona una acción válida para la novedad.');
   if(previous?.noveltyAction?.id===action.id&&previous.noveltyAction.status==='applied'){remember(Object.assign({},previous,{syncState:'pending'}));return;}
   requireAssetOperation_(profiles.get(row.assetId)||asset,auth);
   const original=previous||row,base=patches.get(row.assetId)||asset;
   if(!base)throw new Error('El activo de la novedad no existe. Sincroniza la aplicación.');
   const group=histories.get(row.assetId)||{};
   const alreadyInactive=previous&&(previous.deleted||previous.reversed||previous.reversedAt);
   if(!alreadyInactive&&previous){
    const restored=rules.restoreNovelty(base,original,group);
    if(JSON.stringify(rules.snapshot(restored))!==JSON.stringify(rules.snapshot(base))&&!base.deleted){
     restored.updatedAt=nextRevision_(base.updatedAt||base.createdAt);restored.syncState='pending';
     patches.set(base.id,restored);
    }
   }
   profiles.delete(row.assetId);
   const changedAt=nextRevision_(previous?.updatedAt||row.updatedAt);
   const saved=Object.assign({},original,{syncState:'pending',updatedAt:changedAt,
    noveltyAction:{id:action.id,kind:action.kind,status:'applied',requestedAt:action.requestedAt,
     appliedAt:changedAt,by:auth.username,byName:auth.name||auth.username}});
   if(action.kind==='delete')Object.assign(saved,{deleted:true,deletedAt:changedAt,deletedBy:auth.username});
   else Object.assign(saved,{reversed:true,reversedAt:saved.reversedAt||changedAt,reversedBy:saved.reversedBy||auth.username});
   remember(saved);return;
  }
  // Conservar anulaciones confirmadas.
  if(previous&&(previous.deleted||previous.reversed||previous.reversedAt)){
   remember(Object.assign({},previous,{syncState:'pending'}));return;
  }
  if(previous&&productionWarehouseRetired_(asset)&&!isAssetMaster_(auth)){
   // El recibo de una novedad ya aplicada nunca vuelve a escribir los datos del dispositivo.
   accepted.push(Object.assign({},previous,{syncState:'pending'}));return;
  }
  if(!previous)requireAssetOperation_(profiles.get(row.assetId)||asset,auth);
  if(limited&&previous){
   for(const key of ['assetId','descripcion','ubicacion','minaActual','areaActual','estado','estadoVisor','actaId']){
    if(key==='estado'&&rules.isLossNotice(row.descripcion)&&rules.isLossNotice(previous.estado)&&rules.isLossNotice(row.estado))continue;
    const prior=key==='descripcion'?String(previous[key]||'').replace(/\s*\([^()]*\)\s*$/,'').trim():String(previous[key]||'');
    const actual=String(row[key]||'');
    if((key==='areaActual'||key==='ubicacion')&&warehouseReference_(prior)===warehouseReference_(actual))continue;
    if(prior!==actual)throw new Error('No puedes modificar una novedad ya registrada');
   }
   accepted.push(Object.assign({},previous,{syncState:'pending'}));return;
  }
  if((limited||visor)&&(!asset||asset.deleted))throw new Error('El activo de la novedad no existe en la base central. Sincroniza primero.');
  if(limited&&(row.deleted||!String(row.descripcion||'').trim()))throw new Error('La novedad no es válida');
  if(visor){
   if(cargoNorm_(asset.clase)!=='autorrescatador')throw new Error('El cambio de color del visor solo está disponible para autorrescatadores');
   if(!String(row.estadoVisor||'').trim())throw new Error('Selecciona el color del visor');
  }else if(row.estadoVisor)throw new Error('El color del visor requiere la novedad Cambio de color del visor');
  if(/^dad[oa](?:\/[oa])? de baja mediante acta$/.test(cargoNorm_(row.descripcion))&&!previous){const document=documents.get(row.actaId);if(!document||document.tipo==='OFICIO'||document.sinNumero!==true&&!String(document.consecutivo||'').trim())throw new Error('Selecciona un acta registrada para dar de baja el activo');if(document.sinNumero===true){row.actaSinNumero=true;delete row.actaNumero;}else{row.actaNumero=document.consecutivo;delete row.actaSinNumero;}row.actaEnlace=/^https?:\/\//i.test(String(document.enlace||''))?document.enlace:'';}else if(!/^dad[oa](?:\/[oa])? de baja mediante acta$/.test(cargoNorm_(row.descripcion))){delete row.actaId;delete row.actaNumero;delete row.actaSinNumero;delete row.actaEnlace;}
  if(rules.isLossNotice(row.descripcion))Object.assign(row,rules.lossFields());
  if(rules.isRetirementNotice(row.descripcion))row.estado=cargoNorm_(asset?.clase)==='autorrescatador'?'Dado de baja':'Dado/a de baja';
  if(rules.isRetiredState(row.estado))row.ubicacion='Desechado/a';
  if(row.datedNovelty||row.fechaNovedad&&row.horaNovedad){
   if(previous){accepted.push(Object.assign({},previous,{syncState:'pending'}));return;}
   const day=String(row.fechaNovedad||''),time=String(row.horaNovedad||'');
   const occurred=new Date(day+'T'+time+':00-05:00');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^\d{2}:\d{2}$/.test(time)||!Number.isFinite(occurred.getTime()))throw new Error('Fecha u hora de novedad inválida.');
   const local=rules.localTime(occurred.toISOString());
   if(local.date!==day||local.time!==time)throw new Error('Fecha u hora de novedad inválida.');
   if(!asset||asset.deleted||patches.get(asset.id)?.deleted)throw new Error('El activo de la novedad ya no está disponible.');
   validateCustody_(row,cloud);
   const warehouse=rules.warehouseArea(row.ubicacion);
   if(warehouse&&(row.areaActual&&row.areaActual!==warehouse||row.minaActual&&row.minaActual!=='Sandra K'))
    throw new Error('La ubicación seleccionada corresponde a Sandra K · '+warehouse+'. Revisa la mina y el área actuales.');
   for(const key of ['mina','minaOrigen','areaInicial'])delete row[key];
   const base=choose_(patches.get(asset.id),asset);
   const current=profiles.get(asset.id)||rules.project(base,histories.get(asset.id)||{}).asset;
   const event=Object.assign({},row,{datedNovelty:true,occurredAt:occurred.toISOString()});
   delete event.assetBefore;delete event.assetAfter;
   if(limited)Object.assign(event,{registeredBy:auth.username,registeredByName:auth.name||auth.username});
   const updated=rules.applyDatedNovelty(current,event);
   event.historyOnly=!updated;
   if(updated){event.assetBefore=rules.snapshot(current);event.assetAfter=rules.snapshot(updated);}
   if(visor){delete event.estadoVisorAnterior;if(updated&&current.estadoVisor)event.estadoVisorAnterior=current.estadoVisor;}
   if(updated){
    if(initialCustodyArea_(base))updated.areaInicial=initialCustodyArea_(base);
    updated.updatedAt=nextRevision_(base.updatedAt||base.createdAt);updated.syncState='pending';
    patches.set(asset.id,updated);profiles.set(asset.id,updated);
   }
   remember(event);return;
  }
  if(!limited){accepted.push(row);return;}
  const novelty=Object.assign({},row,{registeredBy:auth.username,registeredByName:auth.name||auth.username});
  accepted.push(novelty);
  const current=patches.get(asset.id)||asset;
  if(stamp_(row)>=stamp_(current)){
   const patch=Object.assign({},current,{ubicacion:row.ubicacion,estado:row.estado,updatedAt:row.updatedAt||row.createdAt,syncState:'pending'});
   if(visor)patch.estadoVisor=row.estadoVisor;
   patches.set(asset.id,patch);
  }
 });
 if(!limited&&!dated.length)return Object.assign({},incoming,{novelties:accepted});
 return Object.assign({},incoming,{novelties:accepted,assets:Array.from(patches.values())});
}

// Administración de cargos
function cargoNorm_(value){return String(value||'').trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ')}
function cargoCatalog_(cloud){
 const rows=Array.isArray(cloud.inventoryCriteria)?cloud.inventoryCriteria:[],record=rows.find(row=>row&&row.id==='SYSTEM-FORM-OPTIONS-V1')||rows.find(row=>row&&row.recordType==='formOptions'),supplied=record&&record.options&&record.options['personal.role'];
 return{record:record,values:Array.isArray(supplied)?supplied:['Operador minero','Operador de seguridad','Escolta','Machinero','Supervisor','No informado']};
}
function inventoryMaster_(auth){
 return auth?.role==='owner'&&auth.principal===true&&auth.username==='admin';
}
function requireOptionCatalogMaster_(auth){
 if(!inventoryMaster_(auth))throw new Error('Solo el administrador maestro puede administrar el catálogo de opciones.');
}
function adminCargoSearch_(q,auth){
 requireOptionCatalogMaster_(auth);
 const value=String(q.query||'').trim().replace(/\s+/g,' ');if(!value||value.length>120)throw new Error('Escribe un cargo de hasta 120 caracteres');
 const id=findFile_(),catalog=cargoCatalog_(id?readFile_(id):{}),matches=catalog.values.filter(item=>cargoNorm_(item).includes(cargoNorm_(value)));
 let searchToken='';
 if(!matches.length){searchToken=Utilities.getUuid();CacheService.getScriptCache().put('admin-cargo-search-'+searchToken,JSON.stringify({username:auth.username,value:value}),600)}
 return json_({ok:true,value:value,matches:matches,searchToken:searchToken});
}
function adminCargoAdd_(q,auth){
 requireOptionCatalogMaster_(auth);
 const token=String(q.searchToken||'');if(!/^[a-f0-9-]{36}$/i.test(token))throw new Error('Primero busca el cargo que quieres agregar');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const cache=CacheService.getScriptCache(),key='admin-cargo-search-'+token,raw=cache.get(key),search=raw?JSON.parse(raw):null;
  if(!search||search.username!==auth.username)throw new Error('La búsqueda venció. Busca nuevamente el cargo');
  const id=findFile_(),cloud=id?readFile_(id,lock):{},catalog=cargoCatalog_(cloud),value=search.value;
  if(catalog.values.some(item=>cargoNorm_(item).includes(cargoNorm_(value)))){cache.remove(key);throw new Error('Ya hay un cargo que coincide. Revisa la búsqueda')}
  const old=catalog.record||{},now=new Date().toISOString(),record=Object.assign({},old,{id:old.id||'SYSTEM-FORM-OPTIONS-V1',recordType:'formOptions',options:Object.assign({},old.options||{}, {'personal.role':catalog.values.concat([value])}),deleted:true,active:false,createdAt:old.createdAt||now,updatedAt:now,syncState:'synced'});
  const rows=Array.isArray(cloud.inventoryCriteria)?cloud.inventoryCriteria:[],index=rows.indexOf(catalog.record);
  if(index<0)rows.push(record);else rows[index]=record;
  cloud.inventoryCriteria=rows;cloud.updatedAt=now;writeFile_(id,cloud);cache.remove(key);
  return json_({ok:true,value:value,record:record});
 }finally{lock.releaseLock()}
}

// Validación de activos
function assetSerialKey_(value){const key=String(value??'').trim().toLowerCase();return key==='no aplica'?'':key;}
function assetUniqueSerialKey_(value){const key=assetSerialKey_(value);return /^(?:no registra|no trae(?: serial)?|no (?:es )?visible|sin serial|serial ilegible|ilegible|no tiene(?: serial)?)$/.test(key.replace(/\s+/g,' '))?'':key;}
function assetIdentityMark_(asset){return assetSerialKey_(asset.marcaPrevia||(!asset.markingPolicy?asset.marcaActual||asset.marcaInterna:''));}
function hasAssetIdentity_(asset,criterion){if(/^columnas?\b/i.test(String(asset.clase||'').trim())||criterion&&!truthy_(criterion.usesSerial??criterion.CI_USA_SERIAL))return true;const key=String(asset.serial??'').trim().toLowerCase().replace(/\s+/g,' ');return !!key&&!/^(?:no aplica|no trae serial|no es visible|sin serial|serial ilegible|ilegible|legible|no (?:es )?legible|no tiene(?: serial)?)$/.test(key);}
function assetCriterion_(criteria,asset){return (criteria||[]).find(item=>item&&!item.deleted&&item.active!==false&&truthy_(item.isFixedAsset??item.esActivoFijo??item.CI_ES_A_FIJO)&&cargoNorm_(item.name||item.nombre||item.elemento||item.CI_ELEMENTO)===cargoNorm_(asset.clase));}
function duplicateAssetIdentity_(rows,asset){
 const serial=assetUniqueSerialKey_(asset.serial),mark=assetIdentityMark_(asset),type=assetSerialKey_(asset.clase),mine=ownerMine(asset);
 return rows.find(row=>row&&!row.deleted&&row.id!==asset.id&&((serial&&assetUniqueSerialKey_(row.serial)===serial)||(mark&&assetSerialKey_(row.clase)===type&&ownerMine(row)===mine&&[row.marcaPrevia,row.marcaActual,row.marcaInterna,row.nuevaMarca].some(value=>assetSerialKey_(value)===mark))))||null;
}
function validateAssetSerials_(cloudAssets,changes,criteria=[]){
 const previous=new Map((cloudAssets||[]).filter(Boolean).map(row=>[row.id,row])),final=new Map(previous);
 for(const row of changes||[])if(row&&row.id){const old=previous.get(row.id);final.set(row.id,old?.deleted?old:choose_(row,old));}
 const finalRows=Array.from(final.values());
 for(const row of changes||[]){
  if(!row?.id)continue;
  const saved=final.get(row.id),old=previous.get(row.id),serial=assetUniqueSerialKey_(saved?.serial);
  if(saved?.deleted)continue;if(/^dad[oa](?:\/[oa])? de baja$/.test(cargoNorm_(saved.estado))){saved.ubicacion='Desechado/a';row.ubicacion='Desechado/a';saved.disponibleEntrega='No';row.disponibleEntrega='No';}
  if(!hasAssetIdentity_(saved,assetCriterion_(criteria,saved)))throw new Error('Ingresa el SERIAL real o «No registra». La marca anterior no reemplaza el serial.');
  if(!old||ownerMine(old)!==ownerMine(saved)||assetSerialKey_(old.clase)!==assetSerialKey_(saved.clase)||assetUniqueSerialKey_(old.serial)!==serial||assetIdentityMark_(old)!==assetIdentityMark_(saved)){
   const other=duplicateAssetIdentity_(finalRows,saved);
   if(other){
    if(serial&&assetUniqueSerialKey_(other.serial)===serial)throw new Error('El serial '+String(saved.serial).trim()+' ya existe en '+(other.mina||other.minaOrigen||'Sandra K')+'.');
    throw new Error('Este activo ya existe: la marca '+assetIdentityMark_(saved).toUpperCase()+' ya pertenece a otro activo en '+(saved.mina||saved.minaOrigen||'Sandra K')+'.');
   }
  }
  const conflict=mineIdentifierConflict(finalRows,saved,old);
  if(conflict)throw new Error(conflict.field+' '+conflict.value+' ya existe en '+(saved.mina||saved.minaOrigen||'Sandra K')+' para la clase '+saved.clase+'.');
  if(!serial||old&&!old.deleted&&assetUniqueSerialKey_(old.serial)===serial)continue;
  const duplicate=finalRows.find(other=>!other.deleted&&other.id!==row.id&&assetUniqueSerialKey_(other.serial)===serial);
  if(duplicate)throw new Error('El serial '+String(saved.serial).trim()+' ya existe en: '+[duplicate.clase,duplicate.numeroClase||duplicate.numeroYT,duplicate.marcaActual||duplicate.marcaInterna].filter(Boolean).join(' · ')+'.');
 }
}
function actaYear_(value){return String(value||'').match(/^(\d{4})-\d{2}-\d{2}(?:T|$)/)?.[1]||String(value||'').match(/^\d{2}\/\d{2}\/(\d{4})$/)?.[1]||'';}
function actaDay_(row){return String(row.fecha||'').split('T')[0].replace(/^(\d{2})\/(\d{2})\/(\d{4})$/,'$3-$2-$1')}
function compareAnnualActas_(a,b){
 return Number(b.consecutivo)-Number(a.consecutivo)||actaDay_(b).localeCompare(actaDay_(a))||
  String(a.id).localeCompare(String(b.id),'en');
}
function validateActaNumbers_(incoming,cloud){
 const pending=(incoming.actas||[]).filter(row=>row?.id&&row.syncState==='pending');
 const previous=new Map((typeof historyDocuments_==='function'?historyDocuments_(cloud):(cloud.actas||[])).filter(row=>row?.id).map(row=>[row.id,row]));
 const records=new Map(previous);
 for(const row of pending)if(!previous.get(row.id)?.deleted)records.set(row.id,row);
 const key=row=>actaYear_(row.fecha)+'/'+Number(row.consecutivo);
 const groups=new Map();
 for(const row of records.values()){
  if(row.deleted||row.tipo==='OFICIO'||row.sinNumero===true)continue;
  const id=key(row);
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(row);
 }
 for(const row of pending){
  if(row.deleted||row.tipo==='OFICIO'||previous.get(row.id)?.deleted)continue;
  if(row.sinNumero===true){
   const date=actaDay_(row),parsed=new Date(date+'T00:00:00Z');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||row.consecutivo!=null||row.documentStatus==='not_created')
    throw new Error('El acta sin número debe tener una fecha válida y el consecutivo vacío.');
   continue;
  }
  const number=Number(row.consecutivo),year=actaYear_(row.fecha);
  if(!year||!Number.isSafeInteger(number)||number<1)throw new Error('Indica una fecha y un número válidos para el acta.');
  const original=previous.get(row.id);
  if(original&&!original.deleted&&original.tipo!=='OFICIO'&&key(original)===key(row)&&actaDay_(original)===actaDay_(row))continue;
  const currentYear=new Intl.DateTimeFormat('en',{timeZone:'America/Bogota',year:'numeric'}).format(new Date());
  if(!original&&row.archiveDuplicate===true&&year>=currentYear)throw new Error('El número repetido solo se permite para actas de años anteriores.');
  const conflicts=(groups.get(key(row))||[]).filter(other=>other.id!==row.id);
  if(!conflicts.length)continue;
  if(conflicts.some(other=>actaDay_(other)===actaDay_(row)))throw new Error('El acta N.º '+number+' de '+year+' ya está registrada con esa fecha.');
  if(!original&&row.archiveDuplicate===true)continue;
  if(original&&!original.deleted&&original.tipo!=='OFICIO'&&key(original)===key(row)&&year<currentYear)continue;
  // Duplicados históricos del mismo lote.
  if(year<currentYear&&conflicts.every(other=>!previous.has(other.id)&&other.syncState==='pending'&&other.archiveDuplicate===true))continue;
  throw new Error('El acta N.º '+number+' de '+year+' ya está registrada.');
 }
}
function validateLastActaDeletion_(incoming,cloud,auth){
 const pending=(incoming.actas||[]).filter(row=>row&&row.syncState==='pending');
 const deletions=pending.filter(row=>row.deleted).sort(compareAnnualActas_);
 if(!deletions.length)return;
 if(!isAdmin_(auth))throw new Error('Solo el administrador puede eliminar la última acta.');
 const finalRows=new Map((typeof historyDocuments_==='function'?historyDocuments_(cloud):(cloud.actas||[])).filter(row=>row&&row.id).map(row=>[row.id,row]));
 pending.filter(row=>!row.deleted&&!finalRows.get(row.id)?.deleted).forEach(row=>finalRows.set(row.id,row));
 for(const row of deletions){
  const previous=finalRows.get(row.id);
  if(previous&&previous.deleted)continue;
  const active=Array.from(finalRows.values()).filter(x=>!x.deleted&&x.tipo!=='OFICIO'&&actaYear_(x.fecha)===actaYear_(previous?.fecha));
  const last=active.sort(compareAnnualActas_)[0];
  if(row.tipo==='OFICIO'||!previous||!actaYear_(previous.fecha)||!last||last.id!==row.id)throw new Error('Solo puedes eliminar la última acta. Sincroniza para conocer el consecutivo más reciente.');
  if(Object.prototype.hasOwnProperty.call(row,'deletionBaseRevision')&&row.deletionBaseRevision!==(previous.updatedAt||''))
   throw new Error('El acta cambió en la base central. Sincroniza y vuelve a seleccionarla.');
  delete row.deletionBaseRevision;
  finalRows.set(row.id,Object.assign({},previous,{deleted:true}));
 }
}

function validateActaStatus_(incoming,cloud,auth){
 const protectedKeys=['documentStatus','notCreatedReason','notCreatedAt'];
 for(const row of incoming.actas||[]){
  if(!row||row.syncState!=='pending'||row.deleted)continue;
  const old=(cloud.actas||[]).find(x=>x&&x.id===row.id);
  if(old?.deleted)continue;
  const specialMotive=String(row.motivo||'')==='NO SE REGISTRÓ';
  if(specialMotive&&(row.documentStatus!=='not_created'||row.tipo==='OFICIO'))throw new Error('El motivo «No se registró» solo corresponde a un acta no elaborada.');
  if(specialMotive&&String(old&&old.motivo||'')!=='NO SE REGISTRÓ'&&(!isAdmin_(auth)))throw new Error('Solo el administrador puede elegir el motivo «No se registró».');
  const changed=protectedKeys.some(key=>String(row[key]||'')!==String(old&&old[key]||''));
  if(changed&&(!isAdmin_(auth)))throw new Error('Solo el administrador puede cambiar el estado de elaboración del acta.');
  if(row.documentStatus==='not_created'){
   if(!old||row.tipo==='OFICIO'||!String(row.notCreatedReason||'').trim())throw new Error('Selecciona un acta registrada e indica por qué no fue elaborada.');
  }
  if(old&&old.documentStatus==='not_created'&&(row.documentStatus!=='not_created'||row.deleted||Number(row.consecutivo)!==Number(old.consecutivo)||actaYear_(row.fecha)!==actaYear_(old.fecha)))throw new Error('El consecutivo del acta no elaborada se conserva y no puede reutilizarse.');
 }
}

function protectRetiredAdminRows_(incoming,cloud,auth){
 if(isAssetMaster_(auth))return incoming;
 const names=['assets','consumptions','blendingIncomes','blendingDeliveries'];
 if(!names.some(name=>(incoming[name]||[]).some(row=>row?.syncState==='pending')))return incoming;
 const retiredIds=new Set((cloud.assets||[]).filter(productionWarehouseRetired_).map(asset=>asset.id));
 if(!retiredIds.size)return incoming;
 let result=incoming;
 for(const name of names){
  if(!incoming[name]?.some(row=>row?.syncState==='pending'))continue;
  const saved=new Map((cloud[name]||[]).filter(Boolean).map(row=>[row.id,row]));
  const rows=incoming[name].map(row=>{
   if(row?.syncState!=='pending')return row;
   const old=saved.get(row.id);
   if(!retiredIds.has(name==='assets'?row.id:row.assetId)&&!retiredIds.has(old?.assetId))return row;
   // Una retransmisión ya confirmada conserva la copia central.
   const confirmed=old&&Object.keys(row).every(key=>key==='syncState'||key==='assetDetailsOnly'||JSON.stringify(row[key])===JSON.stringify(old[key]));
   if(confirmed){
    if(result===incoming)result=Object.assign({},incoming);
    return old;
   }
   throw new Error(RETIRED_OPERATION_ERROR_);
  });
  if(result!==incoming)result[name]=rows;
 }
 return result;
}
// Los recibos se escriben únicamente al cerrar la prueba en la central.
function pendingAfterTestClosure_(incoming,receipts){
 const result={...incoming};
 delete result.closedTestAssets;delete result.closedTestAssetIds;
 if(!receipts?.length)return result;
 const byId=new Map(receipts.map(receipt=>[receipt.id,receipt]));
 for(const name of ['assets','novelties','blendingIncomes','blendingDeliveries']){
  if(!Array.isArray(result[name]))continue;
  result[name]=result[name].filter(row=>{
   const receipt=byId.get(name==='assets'?row?.id:row?.assetId);
   if(receipt?.status==='closing'&&row?.syncState==='pending')
    throw new Error('La prueba se está cerrando. Finaliza el cierre y vuelve a sincronizar.');
   return !receipt;
  });
 }
 return result;
}
function adminSync_(incoming,since,auth,productionVersions,historyClient){
 function respond(central,reply){
  if(reply.data&&Array.isArray(central.closedTestAssets)){
   reply.data={...reply.data};
   delete reply.data.closedTestAssets;
   reply.data.closedTestAssetIds=central.closedTestAssets.filter(row=>row.status==='closed').map(row=>row.id);
  }
  if(Array.isArray(productionVersions)&&isAdmin_(auth)){
   // La consulta adicional no revoca un guardado confirmado.
   try{reply.productionBalances=adminProductionBalances_(central,productionVersions);}
   catch(error){reply.productionBalances={error:String(error.message||error)};}
  }
  return json_(reply);
 }
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const id=findFile_(),cloud=id?readFile_(id,lock):{},baseUpdatedAt=cloud.updatedAt||'',changes={},recovered=completePendingAssetMarks_(cloud);
  if(typeof historyRequireClient_==='function')historyRequireClient_(cloud,{operationalHistoryV1:historyClient});
  const submitted=incoming||{};
  for(const row of Array.isArray(submitted.inventoryCriteria)?submitted.inventoryCriteria:[]){
   if(row?.syncState==='pending'&&(row.id==='SYSTEM-FORM-OPTIONS-V1'||row.recordType==='formOptions'||(cloud.inventoryCriteria||[]).some(old=>old?.id===row.id&&old.recordType==='formOptions')))requireOptionCatalogMaster_(auth);
  }
  if(submitted.assets?.some(row=>row?.isTestAsset===true&&row.syncState==='pending')&&!testAssetLifecycleReady_(cloud))
   throw new Error('Actualiza los módulos de historial de la central antes de sincronizar activos de prueba.');
  incoming=pendingAfterTestClosure_(submitted,cloud.closedTestAssets);
  if(['assets','novelties','blendingIncomes','blendingDeliveries'].some(name=>submitted[name]?.length!==incoming[name]?.length))since='';
  if(typeof historyRestoreIncoming_==='function')historyRestoreIncoming_('central',cloud,incoming);
  if(incoming && Object.prototype.hasOwnProperty.call(incoming,'workFrontReports'))throw new Error('Los reportes se sincronizan desde Frentes de trabajo.');
  const deletions=(incoming.personal||[]).filter(row=>row?.syncState==='pending'&&row.deleted);
  if(deletions.length)requireAdmin_(auth);
  checkPendingText_(incoming,cloud);
  validateLastActaDeletion_(incoming||{},cloud,auth);
  validateActaStatus_(incoming||{},cloud,auth);
  validateActaNumbers_(incoming||{},cloud);
  const checked=protectRetiredAdminRows_(incoming,cloud,auth);
  // Devolver la ficha confirmada aun si el dispositivo ya conoce la revisión general.
  if(checked!==incoming)since='';
  incoming=checked;
  const editedAssets=new Set((incoming.assets||[]).filter(row=>row?.syncState==='pending').map(row=>row.id));
  incoming=prepareAdminNovelties_(incoming,cloud,auth);
  const hasPending=Object.keys(incoming||{}).some(name=>Array.isArray(incoming[name])&&incoming[name].some(x=>x&&x.id&&x.syncState==='pending'));
  if(!hasPending){
   if(recovered)writeFile_(id,cloud);
   if(!recovered&&since&&baseUpdatedAt===since)return respond(cloud,{ok:true,capabilities:collaboratorSyncCapabilities_(cloud),notModified:true,updatedAt:baseUpdatedAt});
   return respond(cloud,{ok:true,capabilities:collaboratorSyncCapabilities_(cloud),data:cloud,updatedAt:cloud.updatedAt||''});
  }
  Object.keys(incoming||{}).forEach(name=>{if(name==='schema'||name==='updatedAt'||!Array.isArray(incoming[name]))return;changes[name]=incoming[name].filter(x=>x&&x.id&&x.syncState==='pending').map(x=>Object.assign({},x,{syncState:'synced'}))});
  if(deletions.length){
   const people=new Map((cloud.personal||[]).map(person=>[person.id,person]));
   changes.personal=changes.personal.map(row=>{
    if(!row.deleted)return row;
    const previous=people.get(row.id);
    if(previous?.deleted)return previous;
    if(!previous&&(cloud.personal||[]).some(person=>!person.deleted&&String(person.documento||'').trim()===String(row.documento||'').trim()))
     throw new Error('La ficha del funcionario cambió en la base central. Revisa el registro antes de eliminarlo.');
    const updatedAt=nextRevision_(previous?.updatedAt||row.updatedAt);
    return Object.assign({},previous||row,{deleted:true,syncState:'synced',updatedAt,deletedAt:updatedAt,deletedBy:auth.username});
   });
  }
  // La solicitud de marca conserva la ficha vigente.
  if(canManageAssets_(auth)&&changes.assets)changes.assets=changes.assets.map(row=>{
   if(row.markRequest!=='existing-v1'||row.markStatus!=='pending')return row;
   const old=(cloud.assets||[]).find(asset=>asset&&asset.id===row.id);
   if(!old)throw new Error('Sincroniza primero el activo registrado antes de solicitar su marca.');
   return Object.assign({},old,{markRequest:'existing-v1',markRequestedAt:old.markRequestedAt||row.markRequestedAt||new Date().toISOString(),markingPolicy:'letters-v1',markStatus:'pending',updatedAt:nextRevision_(old.updatedAt||old.createdAt),syncState:'synced'});
  });
  // Numeración del lote bajo bloqueo.
  const numberingRows=new Map((cloud.assets||[]).filter(Boolean).map(row=>[row.id,row]));
  const ytRegistrations=[];
  function assignNumber(row){
   row.numeroClase=automaticClassNumber_(Array.from(numberingRows.values()),row);
   row.numeroYT=row.numeroClase;
   numberingRows.set(row.id,row);
  }
  for(const row of changes.assets||[]){
   const automatic=row.classNumberPolicy==='auto-v1'&&automaticClassNumberEligible_(row.clase)&&!row.deleted;
   if(isYtClass(row.clase)){
    if(automatic)ytRegistrations.push(row);
    else numberingRows.set(row.id,choose_(row,numberingRows.get(row.id)));
   }else if(automatic)assignNumber(row);
  }
  ytRegistrations.sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))||
    String(a.numeroClase||'').localeCompare(String(b.numeroClase||''),'es',{numeric:true}));
  ytRegistrations.forEach(assignNumber);
  const criterionRows=new Map((cloud.inventoryCriteria||[]).map(row=>[row.id,row]));
  for(const row of changes.inventoryCriteria||[]){
   const old=criterionRows.get(row.id);
   preserveCriterionWarehouses_(row,old,auth);
   criterionRows.set(row.id,choose_(row,old));
  }
  checkAdminCriterionWarehouses_(changes,cloud,criterionRows);

  if(changes.assets){
   const known=new Map((cloud.assets||[]).map(row=>[row.id,row]));
   changes.assets=changes.assets.map(row=>protectLegacyMark_(warehouseAssetServerFields_(row,known.get(row.id)),known.get(row.id)));
  }
  validateAssetSerials_(cloud.assets||[],(changes.assets||[]).filter(row=>editedAssets.has(row.id)),Array.from(criterionRows.values()));
  const marking=assignAssetMarks_(cloud,changes.assets||[],auth);if(changes.assets)changes.assets=marking.assets;delete changes.assetMarkRegistry;delete changes.warehouseQuantityHistory;delete changes.warehouseInventories;
  const merged=merge_(cloud,changes);if(marking.registry.length)merged.assetMarkRegistry=marking.registry;writeFile_(id,merged);
  if(!recovered&&since&&baseUpdatedAt===since&&!marking.changed&&!marking.assets.some(asset=>asset.markingPolicy==='letters-v1'||asset.legacyUnmarked))return respond(merged,{ok:true,capabilities:collaboratorSyncCapabilities_(merged),acknowledged:true,updatedAt:merged.updatedAt});
  return respond(merged,{ok:true,capabilities:collaboratorSyncCapabilities_(merged),data:merged,updatedAt:merged.updatedAt});
 }finally{lock.releaseLock()}
}

function plazaBalanceStamp_(stock,event){
 const stamp=nextRevision_(stock.plazaBalanceAt);
 stock.plazaBalanceAt=stamp;event.balanceAppliedAt=stamp;
}
function adjustmentRegistration_(q,auth,now){
 if(q.recordedBy&&String(q.recordedBy)!==String(auth.username))throw new Error('Este ajuste debe sincronizarse desde el perfil que lo registró.');
 return plazaRegistrationTime_(q.recordedAt,now);
}
function plazaRegistrationTime_(value,now){
 if(!value)return now;
 const time=Date.parse(value);
 if(!Number.isFinite(time)||time>Date.now()+300000)throw new Error('Hora de registro no válida.');
 return new Date(time).toISOString();
}
// Ajustes de existencias
const QUANTITY_EPSILON_=1e-9;
function adminSetInventoryQuantity_(q,auth){
 const key=JSON.stringify([auth.username,q.itemId,q.quantity,q.stockRevision,q.recordedAt||'']);
 const operationId='legacy-'+hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,key,Utilities.Charset.UTF_8));
 return adminWarehouseQuantity_({...q,warehouse:'plaza',mode:'set',operationId},auth,true);
}
function warehouseQuantityContext_(warehouse,lock){
 const target=satelliteWarehouse_(warehouse)||(warehouse==='production'?PROD_:null);
 if(!target&&warehouse!=='plaza')throw new Error('Solicitud de cantidad no válida.');
 const centralId=findFile_(),central=centralId?readFile_(centralId,lock):{};
 if(target&&!productionWarehouseSettings_(target).enabled)throw new Error('La Bodega de '+target.label+' aún no está activada.');
 const file=target?productionDataFile_(target):null,book=target?productionReadData_(file,target):central;
 const changed=target?productionImportPlaza_(book,central,target):false;
 return {warehouse,target,centralId,central,file,book,changed};
}
function warehouseQuantityEligible_(item,target){
 return Boolean(item?.id&&!item.deleted&&item.active!==false&&item.recordType!=='formOptions'&&item.id!=='SYSTEM-FORM-OPTIONS-V1'&&
  !truthy_(item.isFixedAsset??item.esActivoFijo??item.fixedAsset??item.CI_ES_A_FIJO)&&(!target||warehouseAccepts_(item,target)));
}
function warehouseQuantityItem_(context,itemId){
 const item=context.quantityBatch?context.quantityBatch.items.get(itemId):(context.central.inventoryCriteria||[]).find(row=>row.id===itemId);
 if(!warehouseQuantityEligible_(item,context.target))throw new Error('Este criterio no permite editar la cantidad en esta bodega.');
 return item;
}
function warehouseQuantityBatch_(context){
 const {target,central,book}=context,ledger=target?(book.warehouseMovements||[]):(central.warehouseQuantityHistory||[]);
 const stocks=new Map(),movements=new Map();
 for(const row of central.inventoryStock||[])if(!stocks.has(row.itemId))stocks.set(row.itemId,row);
 if(target)for(const row of ledger){
  const previous=movements.get(row.itemId),effect=typeof historyWarehouseEffect_==='function'?historyWarehouseEffect_(book,row):row.status==='rejected'?0:Number(row.delta||0);
  movements.set(row.itemId,{quantity:(previous?.quantity??0)+effect,revision:row.status==='rejected'?previous?.revision:row.revision});
 }
 return {items:firstRowsById_(central.inventoryCriteria||[]),stocks,movements,receipts:firstRowsById_(ledger),
  parts:target===PROD_?productionPartBalancesByCriterion_(book,central):null,states:new Map(),spares:new Map(),spareBalances:new Map()};
}
function warehouseQuantitySpare_(context,item){
 if(context.target!==PROD_)return null;
 const batch=context.quantityBatch;
 if(!batch)return productionSpare_(item,context.central);
 if(!truthy_(item?.isYtSpare))return null;
 if(!batch.spares.has(item.id)){
  const own=batch.parts.get(item.id),legacy=batch.parts.get(item.productionPartId),part=own&&legacy?(own.order<legacy.order?own:legacy):(own||legacy);
  if(!part)throw new Error('El repuesto no tiene inventario de origen configurado.');
  batch.spares.set(item.id,{partId:part.part.partId,origen:part.origin});batch.spareBalances.set(item.id,part.quantity);
 }
 return batch.spares.get(item.id);
}
function warehouseQuantityState_(context,item){
 const {target,central,book,quantityBatch:batch}=context;
 if(batch?.states.has(item.id))return batch.states.get(item.id);
 const ledger=target?(book.warehouseMovements||[]):(central.warehouseQuantityHistory||[]);
 const current=!target&&(batch?batch.stocks.get(item.id):(central.inventoryStock||[]).find(row=>row.itemId===item.id));
 if(current&&(current.deleted||current.active===false))throw new Error('La existencia fue retirada.');
 let quantity;
 if(!target)quantity=Number(current?.quantity||0);
 else if(!batch)quantity=productionWarehouseBalance_(book,item,central,target);
 else quantity=warehouseQuantitySpare_(context,item)?batch.spareBalances.get(item.id):
  (typeof historyWarehouseValue_==='function'?historyWarehouseValue_(book,item.id):0)+(batch.movements.get(item.id)?.quantity??0);
 if(!Number.isFinite(quantity))throw new Error('El saldo de este elemento no es válido.');
 const last=target?(batch?batch.movements.get(item.id):ledger.filter(row=>row.itemId===item.id&&row.status!=='rejected').at(-1)):null;
 const revision=target?String(last?.revision||0)+'|'+quantity:(current?.updatedAt||current?.createdAt||'');
 const stock=target?{id:item.id,itemId:item.id,quantity,updatedAt:revision}:
  current||{id:'stock-'+item.id,itemId:item.id,quantity:0,updatedAt:''};
 const state={ledger,current,quantity,revision,stock};
 if(batch)batch.states.set(item.id,state);
 return state;
}
function validateWarehouseQuantity_(context,item,q,state,legacy=false){
 if(!Number.isFinite(q.quantity)||q.quantity<0||q.quantity>Number.MAX_SAFE_INTEGER||typeof q.stockRevision!=='string'||
   !legacy&&!Number.isFinite(q.observedQuantity))throw new Error('El ajuste de cantidad no es válido.');
 if((truthy_(item.isYtSpare)||context.target&&!truthy_(item.fractionable))&&!Number.isSafeInteger(q.quantity))
  throw new Error('El criterio requiere una cantidad entera.');
 if(state.revision!==q.stockRevision||!legacy&&Math.abs(state.quantity-q.observedQuantity)>QUANTITY_EPSILON_)
  throw new Error('La cantidad cambió en la base central. Revisa el saldo de esta bodega antes de volver a guardar.');
}
function applyWarehouseQuantity_(context,item,q,auth,legacy=false){
 const {warehouse,target,book,central}=context,state=warehouseQuantityState_(context,item);
 const signature=JSON.stringify([warehouse,item.id,q.quantity,q.stockRevision,legacy?null:q.observedQuantity]);
 const previous=context.quantityBatch?context.quantityBatch.receipts.get(q.operationId):state.ledger.find(row=>row.id===q.operationId);
 if(previous){
  if(previous.requestSignature!==signature)throw new Error('El identificador ya corresponde a otro ajuste.');
  return {stock:state.stock,adjustment:previous,status:'already-applied'};
 }
 validateWarehouseQuantity_(context,item,q,state,legacy);
 const now=new Date().toISOString(),recordedAt=adjustmentRegistration_(q,auth,now);
 const delta=q.quantity-state.quantity,date=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd');
 const event={id:q.operationId,kind:'quantity_adjustment',itemId:item.id,itemName:item.name||item.CI_ELEMENTO,unit:item.unit,
  quantity:Math.abs(delta),delta,balanceBefore:state.quantity,balanceAfter:q.quantity,recordedBy:auth.username,
  recordedByName:auth.name||auth.username,recordedByRole:auth.role,recordedAt,createdAt:recordedAt,fechaISO:date,
  status:'synced',requestSignature:signature,...(q.inventoryId?{inventoryId:q.inventoryId}:{})};
 let stock,adjustment;
 if(target){
  const spare=warehouseQuantitySpare_(context,item);
  adjustment=productionWarehouseAppend_(book,event);
  if(spare&&delta)(book.incomes||(book.incomes=[])).push({id:'warehouse-'+event.id,...spare,
   kind:delta>0?'warehouse-return':'warehouse-out',cantidad:Math.abs(delta),fechaISO:date,createdAt:now,recordedAt:now,
   sourceCreatedAt:now,sourceWarehouseMovementId:event.id,source:'admin-quantity',registradoPor:auth.username,registradoPorNombre:event.recordedByName});
  // El lote verifica los saldos del libro completo antes de guardar.
  const actual=context.quantityBatch?q.quantity:productionWarehouseBalance_(book,item,central,target);
  if(!context.quantityBatch&&Math.abs(actual-q.quantity)>QUANTITY_EPSILON_)throw new Error('El ajuste no coincide con el saldo vigente de '+target.label+'.');
  stock={...state.stock,quantity:actual,updatedAt:adjustment.revision+'|'+actual};
 }else{
  stock=Object.assign(state.current||{id:state.stock.id,itemId:item.id,createdAt:now,initialQuantity:q.quantity,initialRecordedAt:now,active:true},
   {quantity:q.quantity,updatedAt:nextRevision_(state.revision),syncState:'synced'});
  if(!state.current)(central.inventoryStock||(central.inventoryStock=[])).push(stock);
  Object.assign(event,{registrationClock:q.recordedAt?'device':'central',syncedAt:now});
  plazaBalanceStamp_(stock,event);adjustment=event;
  (central.warehouseQuantityHistory||(central.warehouseQuantityHistory=[])).push(event);
  central.updatedAt=nextRevision_(central.updatedAt);
 }
 if(context.quantityBatch){
  context.quantityBatch.receipts.set(q.operationId,adjustment);
  context.quantityBatch.states.set(item.id,{...state,current:target?state.current:stock,quantity:stock.quantity,revision:stock.updatedAt,stock});
 }
 context.changed=true;
 return {stock,adjustment,status:'accepted'};
}
function saveWarehouseQuantity_(context){
 if(!context.changed)return;
 if(context.target)productionSaveData_(context.file,context.book,context.target);
 else writeFile_(context.centralId,context.central);
}
function adminWarehouseQuantity_(q,auth,legacy=false){
 if(!isAdmin_(auth)&&!(q.mode==='list'&&auth?.role==='assistant'))throw new Error('Tu rol no permite editar cantidades. Esta operación requiere un administrador de SK Web.');
 if(!['get','set','list'].includes(q.mode))throw new Error('Solicitud de cantidad no válida.');
 if(q.mode==='set'&&!/^[-.a-zA-Z0-9]{12,110}$/.test(q.operationId||''))throw new Error('El ajuste de cantidad no es válido.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const context=warehouseQuantityContext_(q.warehouse,lock);
  if(q.mode==='set'&&typeof historyRestoreRows_==='function')historyRestoreRows_(context.target?.id||'central',context.book,context.target?'warehouseMovements':'warehouseQuantityHistory',[q.operationId]);
  if(q.mode==='list'){
   if(!context.target)throw new Error('Solicitud de cantidad no válida.');
   saveWarehouseQuantity_(context);
   return json_({ok:true,warehouse:q.warehouse,...adminProductionBalances_(context.central,[],context.target)});
  }
  const item=warehouseQuantityItem_(context,q.itemId);
  const result=q.mode==='set'?applyWarehouseQuantity_(context,item,q,auth,legacy):{stock:warehouseQuantityState_(context,item).stock};
  saveWarehouseQuantity_(context);
  return json_({ok:true,warehouse:q.warehouse,stock:{...result.stock,sampledAt:new Date().toISOString()},
   ...(q.mode==='set'?{operationId:q.operationId,status:result.status,...(!context.target?{adjustment:result.adjustment}:{})}:{})});
 }finally{lock.releaseLock()}
}

// Inventarios de bodega
function warehouseInventoryHistory_(book){
 return (book.warehouseInventories||[]).slice(-30).reverse().map(({id,recordedAt,recordedByName,countedAt,count,totalDifferences})=>
  ({id,recordedAt,recordedByName,countedAt,count,totalDifferences}));
}
function warehouseInventoryKey_(context,item){
 const spare=warehouseQuantitySpare_(context,item);
 return spare?spare.origen+'|'+spare.partId:item.id;
}
function warehouseInventoryRows_(context){
 const {target,central,book}=context,rows=[],seen=new Set();
 const stocks=new Map((central.inventoryStock||[]).map(row=>[row.itemId,row]));
 const movements=new Map(Object.entries(book.historyWarehouseBase||{}).map(([id,quantity])=>[id.slice(1),{quantity,revision:book.historyState?.warehouseBaseRevision||0}])),parts=target===PROD_?productionPartBalancesByCriterion_(book,central):null;
 for(const row of book.warehouseMovements||[]){
  if(row.status==='rejected')continue;
  const previous=movements.get(row.itemId);
  movements.set(row.itemId,{quantity:(previous?.quantity??0)+(typeof historyWarehouseEffect_==='function'?historyWarehouseEffect_(book,row):Number(row.delta??0)),revision:row.revision||previous?.revision||0});
 }
 for(const item of central.inventoryCriteria||[]){
  if(!warehouseQuantityEligible_(item,target))continue;
  const stock=!target&&stocks.get(item.id),movement=movements.get(item.id);
  if(stock&&(stock.deleted||stock.active===false))continue;
  let key=item.id,quantity=target?(movement?.quantity??0):Number(stock?.quantity||0);
  if(target===PROD_&&truthy_(item.isYtSpare)){
   const own=parts.get(item.id),legacy=parts.get(item.productionPartId);
   const part=own&&legacy?(own.order<legacy.order?own:legacy):(own||legacy);
   if(!part)throw new Error((item.name||item.id)+': el repuesto no tiene inventario de origen configurado.');
   key=part;quantity=part.quantity;
  }
  if(!Number.isFinite(quantity))throw new Error((item.name||item.id)+': el saldo no es válido.');
  if(seen.has(key))continue;seen.add(key);
  const revision=target?String(movement?.revision||0)+'|'+quantity:(stock?.updatedAt||stock?.createdAt||'');
  rows.push({itemId:item.id,name:item.name||item.CI_ELEMENTO||item.id,unit:item.unit||item.CI_UNIDAD_MEDIDA||'',
   quantity,stockRevision:revision,integerOnly:truthy_(item.isYtSpare)||Boolean(target&&!truthy_(item.fractionable)),
   spareEquipment:truthy_(item.isYtSpare)?item.spareEquipment||'':''});
 }
 return rows.sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true,sensitivity:'base'}));
}

function warehouseInventoryCuts_(context,validated,inventoryId,recordedAt){
 if(context.target!==PROD_)return [];
 const origins=new Map();
 for(const {item} of validated){
  if(!truthy_(item.isYtSpare))continue;
  const spare=warehouseQuantitySpare_(context,item),ids=origins.get(spare.origen)||new Set();
  ids.add(spare.partId);origins.set(spare.origen,ids);
 }
 const cuts=[];
 for(const [origin,ids] of origins){
  const catalog=productionCatalog_(context.central.parts||[],context.central.inventoryCriteria||[],origin);
  if(catalog.size&&[...catalog.values()].every(part=>ids.has(part.partId)))
   cuts.push({id:inventoryId+'.'+origin,origin,date:Utilities.formatDate(new Date(recordedAt),'America/Bogota','yyyy-MM-dd'),closedAt:recordedAt,source:'sk-web'});
 }
 return cuts;
}
function adminWarehouseInventory_(q,auth){
 requireAdmin_(auth);
 if(!['get','save','history'].includes(q.mode))throw new Error('Solicitud de inventario no válida.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const context=warehouseQuantityContext_(q.warehouse,lock),book=context.book;
  if(typeof historyRestoreRows_==='function')historyRestoreRows_(context.target?.id||'central',book,'warehouseInventories',[q.operationId||q.id]);
  const base={ok:true,protocol:'warehouse-inventory-v1',warehouse:q.warehouse};
  if(q.mode==='history'){
   saveWarehouseQuantity_(context);
   return json_({...base,history:warehouseInventoryHistory_(book),inventory:(book.warehouseInventories||[]).find(row=>row.id===q.id)||null});
  }
  if(q.mode==='get'){
   const rows=warehouseInventoryRows_(context);
   saveWarehouseQuantity_(context);
   return json_({...base,sampledAt:new Date().toISOString(),rows,history:warehouseInventoryHistory_(book)});
  }
  if(!/^[-.a-zA-Z0-9]{12,110}$/.test(q.operationId||'')||!Number.isFinite(Date.parse(q.sampledAt))||
    Date.parse(q.sampledAt)>Date.now()+300000||!Array.isArray(q.rows)||!q.rows.length||q.rows.length>3000)
   throw new Error('El inventario no es válido.');
  for(const row of q.rows){
   if(!row||typeof row.itemId!=='string'||!row.itemId)throw new Error('Selecciona los elementos del inventario.');
   RECORD_TEXT_RULES_.check(row);
  }
  const signature=JSON.stringify([q.warehouse,q.sampledAt,q.rows.map(row=>[row.itemId,row.quantity,row.observedQuantity,row.stockRevision])]);
  const previous=(book.warehouseInventories||[]).find(row=>row.id===q.operationId);
  if(previous){
   if(previous.requestSignature!==signature)throw new Error('El identificador ya corresponde a otro inventario.');
   saveWarehouseQuantity_(context);
   return json_({...base,operationId:q.operationId,status:'already-applied',inventory:previous});
  }
  context.quantityBatch=warehouseQuantityBatch_(context);
  const seen=new Set(),validated=q.rows.map(row=>{
   const item=warehouseQuantityItem_(context,row.itemId),key=warehouseInventoryKey_(context,item),state=warehouseQuantityState_(context,item);
   if(seen.has(key))throw new Error('El inventario contiene elementos repetidos.');
   seen.add(key);validateWarehouseQuantity_(context,item,row,state);
   return {item,row,expected:state.quantity};
  });
  const rows=validated.map(({item,row,expected},index)=>{
   applyWarehouseQuantity_(context,item,{...row,operationId:q.operationId+'.'+index,inventoryId:q.operationId},auth);
   return {itemId:item.id,name:item.name||item.CI_ELEMENTO||item.id,unit:item.unit||item.CI_UNIDAD_MEDIDA||'',
    expected,physical:row.quantity,difference:row.quantity-expected};
  });
  const verification={...context,quantityBatch:warehouseQuantityBatch_(context)};
  for(const {item,row} of validated){
   const actual=warehouseQuantityState_(verification,item).quantity;
   if(Math.abs(actual-row.quantity)>QUANTITY_EPSILON_)throw new Error('El ajuste no coincide con el saldo vigente de '+(context.target?.label||'Plaza Blending')+'.');
  }
  context.quantityBatch=verification.quantityBatch;
  const recordedAt=new Date().toISOString(),inventory={id:q.operationId,warehouse:q.warehouse,countedAt:q.sampledAt,recordedAt,
   recordedBy:auth.username,recordedByName:auth.name||auth.username,recordedByRole:auth.role,rows,count:rows.length,
   totalDifferences:rows.filter(row=>Math.abs(row.difference)>QUANTITY_EPSILON_).length,requestSignature:signature,
   referenceCuts:warehouseInventoryCuts_(context,validated,q.operationId,recordedAt)};
  (book.warehouseInventories||(book.warehouseInventories=[])).push(inventory);
  context.changed=true;
  saveWarehouseQuantity_(context);
  return json_({...base,operationId:q.operationId,status:'accepted',inventory});
 }finally{lock.releaseLock()}
}

function adminReverseMovement_(q){
 const type=q.type==='delivery'?'blendingDeliveries':q.type==='income'?'blendingIncomes':'';
 if(!type)throw new Error('Tipo de movimiento no válido');
 const movementId=String(q.movementId||'').trim(),requestedBy=String(q.reversalRequestedBy||'').trim();
 if(!movementId)throw new Error('Falta identificar el movimiento');
 if(!requestedBy||requestedBy.length>200)throw new Error('Indica quién solicitó la reversión (máximo 200 caracteres)');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const id=findFile_(),cloud=id?readFile_(id,lock):{};
  if(typeof historyRestoreRows_==='function')historyRestoreRows_('central',cloud,type,[movementId,'REV-'+q.type+'-'+movementId]);
  const rows=Array.isArray(cloud[type])?cloud[type]:[],row=rows.find(x=>x&&x.id===movementId&&!x.deleted);
  if(!row)throw new Error('El movimiento no existe en la base central');
  if(row.movementType==='REVERSIÓN'||row.reversalOf)throw new Error('No se puede revertir un movimiento de reversión');
  const existing=rows.find(x=>x&&x.movementType==='REVERSIÓN'&&x.reversalOf===movementId);
  // Bloqueo de registros duplicados.
  if(existing)return json_({ok:true,alreadyApplied:true,data:cloud,movement:existing});
  if(row.reversed===true||row.reversado===true)throw new Error('Este movimiento ya fue reversado');
  if(row.movementType==='DEVOLUCIÓN'||cargoNorm_(row.deliveryType)==='prestamo')throw new Error('Los préstamos se cierran desde Retorno de elementos; no se revierten como entregas.');
  const sourceWarehouse=satelliteWarehouse_(row.sourceWarehouseId),destinationWarehouse=satelliteWarehouse_(row.destinationWarehouseId);
  if(sourceWarehouse||type==='blendingDeliveries'&&destinationWarehouse&&productionTransferImported_(row.id,destinationWarehouse))
    throw new Error('Traslado confirmado en '+(sourceWarehouse||destinationWarehouse).label+'. Registra el traslado de regreso desde la bodega que lo recibió.');
  if(type==='blendingDeliveries'&&productionTransferImported_(row.id))throw new Error('Este traslado ya ingresó a Producción. Registra una devolución desde Bodega de Producción para conservar ambas existencias.');
  if(row.assetId)throw new Error('La reversión de activos fijos requiere restaurar también su ubicación y no está habilitada en esta operación');
  const qty=Number(row.quantity);
  if(!Number.isFinite(qty)||!(qty>0)||!row.itemId)throw new Error('El movimiento no tiene cantidad válida');
  const stockRows=Array.isArray(cloud.inventoryStock)?cloud.inventoryStock:(cloud.inventoryStock=[]),stock=stockRows.find(x=>x&&x.itemId===row.itemId),current=Number(stock?.quantity)||0,delta=type==='blendingDeliveries'?qty:-qty,next=current+delta;
  if(next<0)throw new Error('No se puede revertir el ingreso: las existencias actuales son menores que la cantidad a descontar');
  if(!Number.isFinite(next))throw new Error('Las existencias actuales no tienen un saldo válido');
  const now=new Date().toISOString(),registered=plazaRegistrationTime_(q.recordedAt,now),reversalId='REV-'+q.type+'-'+movementId;
  if(rows.some(x=>x&&x.id===reversalId))throw new Error('El identificador de reversión ya existe. Sincroniza antes de continuar.');
  // Conservar la atribución del movimiento original.
  const reversal=Object.assign({},row,{id:reversalId,syncEventId:reversalId,movementType:'REVERSIÓN',reversalOf:movementId,reversalSource:q.type,originalCreatedAt:row.createdAt||row.updatedAt,reversalRequestedBy:requestedBy,quantity:qty,stockDelta:delta,balanceBefore:current,balanceAfter:next,recordedAt:registered,createdAt:registered,syncedAt:now,updatedAt:now,syncState:'synced'});
  ['reversed','reversado','reversedAt','reversedBy','reversalMovementId','reversalBalanceBefore','reversalBalanceAfter','syncError'].forEach(key=>delete reversal[key]);
  const target=stock||{id:'stock-'+row.itemId,itemId:row.itemId,quantity:0};
  plazaBalanceStamp_(target,reversal);
  target.quantity=next;target.updatedAt=now;if(!stock)stockRows.push(target);

  Object.assign(row,{reversed:true,reversado:true,reversedAt:registered,reversalRequestedBy:requestedBy,reversalMovementId:reversalId,reversalBalanceBefore:current,reversalBalanceAfter:next,updatedAt:now});
  rows.push(reversal);cloud[type]=rows;cloud.updatedAt=nextRevision_(cloud.updatedAt);
  writeFile_(id,cloud);
  return json_({ok:true,data:cloud,movement:reversal});
 }finally{lock.releaseLock()}
}

// Corrección de novedades
function adminEditNovelty_(q,auth){
 requireAdmin_(auth);
 if(!q.id||!q.assetId||typeof q.operationId!=='string'||!q.operationId||q.operationId.length>128||typeof q.baseRevision!=='string'||!q.values)
  throw new Error('Solicitud de edición incompleta.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const file=findFile_(),cloud=file&&readFile_(file,lock);
  if(cloud?.closedTestAssets?.some(entry=>entry.id===q.assetId))throw new Error('La prueba ya está cerrada o en proceso de cierre.');
  if(cloud&&typeof historyRestoreAsset_==='function'){historyRestoreAsset_(cloud,q.assetId);historyRestoreRows_('central',cloud,'actas',[q.values?.actaId]);}
  const original=cloud&&(cloud.novelties||[]).find(row=>row.id===q.id);
  const asset=cloud&&(cloud.assets||[]).find(row=>row.id===q.assetId&&!row.deleted);
  if(!asset||!original||original.assetId!==asset.id||original.deleted||original.reversed||original.reversedAt||original.reversado)
   throw new Error('La novedad ya no está disponible para edición. Sincroniza el historial.');
  if(original.kind==='chainsawConsumption')throw new Error('La novedad está vinculada al consumo confirmado en la bodega.');
  if(original.lastEditId===q.operationId&&original.editedBy===auth.username)
   return json_({ok:true,novelty:original,asset:asset});
  requireAssetOperation_(asset,auth);
  if((original.updatedAt||original.createdAt||'')!==q.baseRevision)
   throw new Error('La novedad cambió desde que la abriste. Sincroniza y vuelve a abrirla.');
  const keys=['fechaNovedad','horaNovedad','descripcion','areaAsignada','minaActual','areaActual','estado','ubicacion','estadoVisor','observaciones','actaId',
   'responsableId','responsableNombre','documentoResponsable','bodegueroId','bodegueroNombre','documentoBodeguero'];
  RECORD_TEXT_RULES_.check(q.values,Object.assign({},original,{observaciones:original.observaciones||original.notes}));
  const candidate=Object.assign({},original,{datedNovelty:true,syncState:'pending'});
  for(const key of keys){
   if(!Object.prototype.hasOwnProperty.call(q.values,key))continue;
   if(typeof q.values[key]!=='string')throw new Error('Valor de edición inválido.');
   const value=q.values[key].trim();if(value)candidate[key]=value;else delete candidate[key];
  }
  // Compatibilidad de campos anteriores.
  for(const [field,alias] of [['responsableNombre','nombreResponsable'],['bodegueroNombre','nombreBodeguero'],['observaciones','notes']]){
   if(Object.prototype.hasOwnProperty.call(q.values,field))delete candidate[alias];
  }
  if(!String(candidate.descripcion||'').trim())throw new Error('Selecciona la novedad.');
  for(const key of ['historyOnly','assetBefore','assetAfter','estadoVisorAnterior','actaNumero','actaSinNumero','actaEnlace'])delete candidate[key];
  const history={personal:cloud.personal||[]};
  for(const store of ['novelties','blendingIncomes','blendingDeliveries'])history[store]=(cloud[store]||[]).filter(row=>row.assetId===asset.id);
  const rules=createAssetHistory(),current=rules.project(asset,history),target=current.events.find(entry=>entry.kind==='novelty'&&entry.raw.id===original.id);
  const wasCurrent=!original.historyOnly&&target&&
   (current.asset.currentNoveltyId===original.id||(!current.asset.currentNoveltyId&&current.latest?.key===target.key&&
    current.asset.fechaNovedad===target.date&&current.asset.horaNovedad===target.time));
  const base=wasCurrent?rules.restoreNovelty(asset,original,history):asset;
  const view=Object.assign({},history,{assets:[base],inventoryCriteria:cloud.inventoryCriteria,actas:cloud.actas,novelties:history.novelties.filter(row=>row.id!==original.id)});
  const prepared=prepareAdminNovelties_({novelties:[candidate]},view,auth);
  const edited=prepared.novelties[0],updated=prepared.assets[0]||base;
  const stamp=nextRevision_([cloud.updatedAt,asset.updatedAt,original.updatedAt,original.createdAt].filter(Boolean).sort().pop());
  // Actualizar los antecedentes sin reemplazar cambios posteriores.
  if(original.assetBefore&&original.assetAfter){
   const before=original.assetBefore;
   const corrected=rules.applyDatedNovelty(before,Object.assign({},edited,{historyOnly:false}));
   const children=history.novelties.filter(row=>row.id!==edited.id&&row.assetBefore?.currentNoveltyId===original.id);
   let precedesChild=false;
   for(const child of children){
    const childTime=rules.localTime(child.occurredAt||child.createdAt);
    const earlier=edited.fechaNovedad+' '+edited.horaNovedad<(child.fechaNovedad||childTime.date)+' '+(child.horaNovedad||childTime.time);
    const replacement=earlier&&corrected?rules.snapshot(corrected):before;
    const snapshot=Object.assign({},child.assetBefore);
    for(const key of new Set(Object.keys(original.assetAfter).concat(Object.keys(replacement)))){
     if(JSON.stringify(snapshot[key])!==JSON.stringify(original.assetAfter[key]))continue;
     if(key in replacement)snapshot[key]=replacement[key];else delete snapshot[key];
    }
    if(JSON.stringify(snapshot)!==JSON.stringify(child.assetBefore)){
     child.assetBefore=snapshot;child.updatedAt=stamp;
    }
    if(earlier&&corrected&&!child.deleted&&!child.reversed&&!child.reversedAt)precedesChild=true;
   }
   if(edited.historyOnly&&precedesChild){
    edited.historyOnly=false;edited.assetBefore=before;edited.assetAfter=rules.snapshot(corrected);
   }
  }
  const occurred=new Date(edited.occurredAt);
  Object.assign(edited,{fechaLocal:occurred.toLocaleDateString('es-CO',{timeZone:'America/Bogota'}),
   horaLocal:occurred.toLocaleTimeString('es-CO',{timeZone:'America/Bogota'}),updatedAt:stamp,editedAt:stamp,
   editedBy:auth.username,editedByName:auth.name||auth.username,lastEditId:q.operationId,syncState:'synced'});
  if(updated!==asset){updated.updatedAt=stamp;updated.syncState='synced';cloud.assets[cloud.assets.indexOf(asset)]=updated;}
  cloud.novelties[cloud.novelties.indexOf(original)]=edited;
  cloud.updatedAt=stamp;writeFile_(file,cloud);
  return json_({ok:true,novelty:edited,asset:updated});
 }finally{lock.releaseLock()}
}

function adminDeleteMovement_(){throw new Error('Los movimientos se conservan en el historial. Utiliza REVERTIR para corregir las existencias.');}

function plazaAccessRole_(role){
  switch(String(role||'').trim().toLowerCase().replace(/^plaza_/,'')){
    case 'assistant': case 'auxiliar': return 'assistant';
    case 'supervisor': case 'supervisor/a': return 'supervisor';
    case 'admin': case 'administrador': return 'admin';
    default: return 'operator';
  }
}
function plazaSessionRole_(person){return 'plaza_'+plazaAccessRole_(person.plazaRole)}
function plazaChangeActiveRole_(q,auth){
  if(!['operator','assistant','admin'].includes(q.role))throw new Error('Selecciona un rol de Plaza válido.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const file=findFile_(),cloud=readFile_(file,lock);
    const person=(cloud.personal||[]).find(p=>p.id===q.personId&&!p.deleted);
    if(!person||!person.plazaEnabled||!person.pinHash)throw new Error('La cuenta ya no está activa en Plaza.');
    const role=plazaAccessRole_(person.plazaRole);
    if(role!==q.role){
      if(role!==q.previousRole)throw new Error('El rol cambió. Sincroniza y vuelve a seleccionar al colaborador.');
      const now=nextRevision_(cloud.updatedAt);
      const document=String(person.documento||'').trim();
      if(!document)throw new Error('La cuenta necesita un documento.');
      revokeInvitations_('plaza',document);
      (cloud.personal||[]).filter(p=>!p.deleted&&p.plazaEnabled&&p.pinHash&&String(p.documento||'').trim()===document)
        .forEach(p=>{p.plazaRole=q.role;p.updatedAt=now});
      cloud.updatedAt=now;
      grantCommit_(grantActor_(auth),person,'plaza','role',[q.role],()=>writeFile_(file,cloud),{previous:[role]});
    }
    return json_({ok:true,personId:person.id,plazaRole:q.role,updatedAt:person.updatedAt});
  }finally{lock.releaseLock()}
}
function plazaAccount_(cloud,auth){
  const person=(cloud.personal||[]).find(row=>row&&!row.deleted&&String(row.documento||'').trim()===auth.document&&row.plazaEnabled===true&&row.pinHash);
  if(!person||person.active===false)throw new Error('La cuenta ya no tiene acceso a Plaza Blending');
  return {...auth,role:plazaSessionRole_(person)};
}
function plazaLogin_(q){
 if(String(q.document||'').trim().toLowerCase()==='admin')return entryLogin_('plaza',q.pin);
const document=String(q.document||'').trim(),pin=String(q.pin||'');if(!document||!pin)throw new Error('Documento y contraseña son obligatorios');const id=findFile_(),cloud=id?readFile_(id):{},person=(cloud.personal||[]).find(x=>String(x.documento||'').trim()===document&&!x.deleted);if(!person||person.active===false||person.plazaEnabled!==true||!person.pinHash)throw new Error('Usuario no habilitado para Plaza Blending');if(!safeEqual_(String(person.pinHash),hashPin_(document,pin)))throw new Error('Contraseña incorrecta');const role=plazaSessionRole_(person),expires=Date.now()+12*60*60*1000,payload=[document,role,expires].join('|'),token=Utilities.base64EncodeWebSafe(payload)+'.'+sign_(payload);return presenceLogin_('plaza',{ok:true,token,user:{id:person.id,documento:document,nombre:person.nombre||'',role:role},expiresAt:new Date(expires).toISOString()})}
function applyPlazaLoanReturn_(row,asset,movements,cloud,auth){
  const valid=entry=>entry&&!entry.deleted&&!entry.reversed&&!entry.reversado;
  const loan=movements.find(entry=>valid(entry)&&entry.id===row.loanId&&entry.movementType!=='DEVOLUCIÓN');
  if(!loan||cargoNorm_(loan.deliveryType)!=='prestamo')throw new Error('No existe un préstamo válido para esta devolución');
  if(productionTransferImported_(loan.id))throw new Error('El préstamo está en Producción. Registra allí ENVIAR A PLAZA para cerrar el traslado sin duplicar existencias.');
  if(String(loan.assetId||'')!==String(row.assetId||'')||loan.itemId!==row.itemId||Number(row.quantity)!==Number(loan.quantity)||!Number.isFinite(Number(loan.quantity))||!(Number(loan.quantity)>0))throw new Error('El retorno debe corresponder al elemento y a la cantidad total del préstamo');
  if(movements.some(entry=>valid(entry)&&entry.movementType==='DEVOLUCIÓN'&&entry.loanId===loan.id)||(cloud.blendingIncomes||[]).some(entry=>valid(entry)&&!entry.syncRejected&&!entry.syncError&&entry.loanId===loan.id&&entry.assetId===loan.assetId))throw new Error('Este préstamo ya fue devuelto. Sincroniza para consultar la devolución registrada.');
  if(loan.assetId){
    if(!asset||Number(row.quantity)!==1)throw new Error('El activo prestado no existe o tiene una cantidad inválida');
    const latest=movements.filter(entry=>valid(entry)&&entry.assetId===asset.id).slice(-1)[0];
    if(latest?.id!==loan.id||ASSET_OPERATION_RULES_.isPlazaLocation(asset.ubicacion)||cargoNorm_(asset.ubicacion)!==cargoNorm_(loan.destination||'Operación'))throw new Error('El activo tiene otro movimiento o ubicación. Revisa el préstamo antes de devolverlo.');
  }
  const person=(cloud.personal||[]).find(entry=>entry.id===row.returnedById&&!entry.deleted);
  if(!person)throw new Error('Selecciona quién devuelve los elementos');
  const date=new Date(row.returnedAt),now=new Date();
  if(!Number.isFinite(date.getTime())||date.getTime()>now.getTime()+300000||date.getTime()<Math.floor(Date.parse(loan.createdAt)/60000)*60000)throw new Error('Fecha de devolución no válida');
  const operator=(cloud.personal||[]).find(entry=>String(entry.documento||'')===String(auth.document)&&!entry.deleted);
  Object.assign(row,{recipientId:loan.recipientId,returnedAt:date.toISOString(),returnedByName:person.nombre||'',returnedByDocument:person.documento||'',operatorId:operator?.id||'',operatorName:operator?.nombre||'',operatorDocument:auth.document,destination:'Bodega de Superficie'});
  delete row.deliveryType;
  row.unit=loan.unit||'Unidad';
  if(asset)asset.ubicacion='Bodega de Superficie';
}
// La ubicación operativa sigue siendo la que usan los saldos y los préstamos.
function warehouseCustody_(target){
 return {minaActual:'Sandra K',areaActual:target?target.label:'Plaza Blending'};
}
function preserveInitialCustody_(asset){
 // Conservar el área registrada en el alta antigua antes de vaciar areaAsignada.
 const initial=initialCustodyArea_(asset);
 if(initial&&!asset.areaInicial)asset.areaInicial=initial;
}
function plazaDeliveryCustody_(row){
 if(row.exitKind==='mine')return {minaActual:row.destinationMine,areaActual:''};
 if(row.exitKind==='warehouse')return warehouseCustody_(satelliteWarehouse_(row.destinationWarehouseId)||PROD_);
 const areaActual=warehouseReference_(row.areaActual);
 if(areaActual&&!custodyAreas_().includes(areaActual))throw new Error('Selecciona un área de destino válida.');
 if(!row.areaActual&&row.destinationWarehouseId===PROD_.id)return warehouseCustody_(PROD_);
 // Un destino de texto como «Inventario de Producción» no confirma el área de un préstamo personal.
 return {minaActual:'Sandra K',areaActual:areaActual||''};
}
// Sincronización de movimientos
function firstRowsById_(rows){
  const indexed=new Map();
  for(const row of rows||[])if(row&&!indexed.has(row.id))indexed.set(row.id,row);
  return indexed;
}
function plazaPendingGroups_(incoming){
  const groups=new Map(),assets=(incoming.assets||[]).filter(row=>row&&row.syncState==='pending'),assetsById=firstRowsById_(assets),attached=new Set();
  PLAZA_WRITE.forEach(name=>{
    (Array.isArray(incoming[name])?incoming[name]:[]).filter(row=>row&&row.syncState==='pending').forEach(row=>{
      const key=name+':'+(row.syncEventId||row.id||'missing');
      if(!groups.has(key))groups.set(key,{assets:new Map(),blendingIncomes:[],blendingDeliveries:[]});
      const group=groups.get(key);group[name].push(row);
      const asset=assetsById.get(row.assetId);
      if(asset){group.assets.set(asset.id,asset);attached.add(asset.id);}
    });
  });
  assets.filter(asset=>!attached.has(asset.id)).forEach(asset=>groups.set('asset:'+asset.id,{assets:new Map([[asset.id,asset]]),blendingIncomes:[],blendingDeliveries:[]}));
  const ordered=Array.from(groups.values(),group=>({...group,assets:Array.from(group.assets.values())}));
  if(ordered.some(group=>group.blendingDeliveries.some(row=>row.exitKind==='mine'))){
    const time=group=>{
      const row=group.blendingDeliveries[0]||group.blendingIncomes[0]||group.assets[0];
      return Date.parse(row.recordedAt||row.createdAt)||0;
    };
    ordered.sort((left,right)=>time(left)-time(right));

    const mineAssets=new Set(ordered.flatMap(group=>group.blendingDeliveries.filter(row=>row.exitKind==='mine').map(row=>row.assetId)));
    for(const group of ordered)group.assets=group.assets.map(asset=>{
      const initial=asset.registeredFrom==='plaza-income'&&mineAssets.has(asset.id)&&group.blendingIncomes.find(row=>row.assetId===asset.id&&row.createdAt===asset.createdAt);
      if(!initial)return asset;
      const owner=initial.originMine||asset.minaOrigen||asset.mina||'Sandra K';
      return {...asset,mina:owner,activoExterno:!sandraKMine_(owner),estado:'Operativo/a',ubicacion:'Bodega de Superficie'};
    });
  }
  return ordered;
}
function validatePlazaExit_(row,name,cloud,asset,criteriaById,auth){
 const item=criteriaById?criteriaById.get(row.itemId):(cloud.inventoryCriteria||[]).find(entry=>entry.id===row.itemId&&!entry.deleted&&entry.active!==false);
 if(name==='blendingDeliveries'&&row.movementType!=='DEVOLUCIÓN'&&chainsawChain_(item)&&row.exitKind!=='warehouse')
  throw new Error('La cadena 3/8 para motosierra solo sale de Plaza Blending por Traslado a bodegas.');
 const satellite=satelliteWarehouse_(row.destinationWarehouseId);
 if(satellite&&row.exitKind!=='warehouse')throw new Error('Selecciona Traslado a bodegas para enviar a '+satellite.label+'.');
 if(!row.exitKind)return; // Los registros anteriores mantienen su interpretación original.
 if(name!=='blendingDeliveries'||row.movementType||!['delivery','mine','warehouse'].includes(row.exitKind))throw new Error('Tipo de salida no válido.');
 const fixed=truthy_(item?.isFixedAsset??item?.esActivoFijo??item?.fixedAsset??item?.CI_ES_A_FIJO);
 if(row.exitKind==='delivery'){
  if(!item||fixed||row.assetId||row.destinationWarehouseId||row.destination)throw new Error('Entregas solo admite elementos de consumo para un funcionario.');
  return;
 }
 if(row.exitKind==='warehouse'){
  const target=satellite||PROD_;
  if(row.destinationWarehouseId!==target.id||!item||row.deliveryType!=='TRASLADO A BODEGAS')throw new Error('Traslado a bodega no válido.');
  if(warehouseTransfersDisabled_(item)||!warehouseAccepts_(item,target))throw new Error('Este elemento no permite el traslado a '+target.label+'.');
  delete row.recipientCompany;
  const settings=productionWarehouseSettings_(target);
  if(!settings.enabled||String(row.createdAt)<settings.transferStartAt)throw new Error(target.label+' no está habilitada para la fecha del traslado.');
  if(fixed!==Boolean(row.assetId)||fixed&&(!asset||Number(row.quantity)!==1)||(!truthy_(item.fractionable)||item.isYtSpare)&&!Number.isSafeInteger(Number(row.quantity)))throw new Error('Cantidad o activo no válido para '+target.label+'.');
  if(fixed&&(cargoNorm_(asset.clase)!==cargoNorm_(item.name||item.nombre||item.elemento||item.CI_ELEMENTO)||productionWarehouseRetired_(asset)&&!isAssetMaster_(auth)))throw new Error('El activo no está habilitado para este traslado.');
  if(target===PROD_&&item.isYtSpare)productionSpare_(item,cloud);
  row.destination=target.location;return;
 }
 if(!asset||asset.deleted||Number(row.quantity)!==1||/auto[\s-]*r{1,2}escatador/.test(cargoNorm_(asset.clase))||
    productionWarehouseRetired_(asset)&&!isAssetMaster_(auth))throw new Error('Activo no habilitado para salir de mina.');
 const options=(cloud.inventoryCriteria||[]).find(entry=>entry.id==='SYSTEM-FORM-OPTIONS-V1'||entry.recordType==='formOptions');
 const mines=options?.options?.['asset.owner']||['Sandra K','Providencia','El Silencio','Carla','Alianza'];
 const mine=row.destinationMine,owner=String(asset.mina||asset.minaOrigen||'').trim(),key=value=>cargoNorm_(value).replace(/[.\s-]/g,'');
 if((mine!=='Segovia'&&!mines.includes(mine))||sandraKMine_(mine)||row.destinationWarehouseId||
    !['TRASLADO','PRÉSTAMO','RETORNO','SALIDA A REPARACIÓN'].includes(row.deliveryType))throw new Error('Selecciona un destino y un tipo de operación válido.');
 if(mine==='Segovia'&&row.deliveryType!=='SALIDA A REPARACIÓN')throw new Error('A Segovia solo se puede registrar una salida a reparación.');
 if(row.deliveryType==='SALIDA A REPARACIÓN'&&mine!=='Segovia')throw new Error('La salida a reparación es exclusiva de Segovia.');
 if(row.deliveryType==='RETORNO'&&key(owner)!==key(mine))throw new Error(owner?'Solo puedes retornar este activo a su mina propietaria: '+owner+'.':'Falta registrar la mina propietaria de este activo antes de retornarlo.');
 if(!ASSET_OPERATION_RULES_.isPlazaLocation(asset.ubicacion))throw new Error('No se le ha dado ingreso a Plaza Blending.');
 row.destination=mine==='Segovia'?mine:'Mina '+mine;row.ownerMineBefore=owner;
 if(row.deliveryType==='SALIDA A REPARACIÓN'){asset.estado='En reparación';asset.disponibleEntrega='No';}
 asset.ingresoTemporal=false;asset.asignadaId='';asset.areaAsignada='';
}
function plazaIncomeLoan_(row,asset,cloud,requiresIncome){
 const valid=entry=>entry&&!entry.deleted&&!entry.reversed&&!entry.reversado&&!entry.reversedAt&&!entry.reversalOf&&!entry.syncRejected&&!entry.syncError&&entry.status!=='rejected';
 const deliveries=(cloud.blendingDeliveries||[]).filter(valid),incomes=(cloud.blendingIncomes||[]).filter(valid);
 const loans=deliveries.filter(loan=>loan.assetId===asset.id&&cargoNorm_(loan.deliveryType)==='prestamo'&&loan.movementType!=='DEVOLUCIÓN'&&
  !deliveries.some(back=>back.movementType==='DEVOLUCIÓN'&&back.loanId===loan.id)&&!incomes.some(back=>back.loanId===loan.id&&back.assetId===asset.id));
 let loan=null;
 if(requiresIncome&&row.receivedState!==undefined&&loans.length){
  if(loans.length!==1)throw new Error('El activo tiene más de un préstamo pendiente. Revisa su historial antes del ingreso.');
  loan=loans[0];
  if(loan.itemId!==row.itemId||Number(row.quantity)!==1||Number(loan.quantity)!==1)throw new Error('La recepción debe corresponder al activo y al préstamo pendiente.');
  const imported=[PROD_,...SATELLITES_].find(warehouse=>productionTransferImported_(loan.id,warehouse));
  if(imported)throw new Error('El préstamo está en '+imported.label+'. Registra allí su ingreso y después ENVIAR A PLAZA.');
  if(Date.parse(row.createdAt)<Date.parse(loan.createdAt))throw new Error('El ingreso no puede ser anterior al préstamo.');
 }
 if(row.loanId&&row.loanId!==loan?.id)throw new Error('El préstamo indicado no corresponde a la recepción del activo.');
 if(loan)row.loanId=loan.id;
}
function receivePlazaAsset_(row,asset,cloud){
  const rules=createAssetHistory();
  const ingress=warehouseAssetIngressPolicy_(cloud)(asset);
  const repair=row.paraReparacion===true||row.incomeType==='REPARACIÓN';
  if(row.assetAvailabilityVersion===1&&!repair&&(ingress.requiresWarehouseIncome||rules.isLost(asset)||cargoNorm_(asset.estado)==='en reparacion')&&!['Operativo/a','Averiado/a'].includes(row.receivedState))throw new Error('Selecciona el estado en que llega: Operativo o Averiado.');
  if(row.receivedState===undefined&&repair)row.receivedState='En reparación';
  if(repair&&row.receivedState!=='En reparación')throw new Error('El ingreso para reparación debe conservar el estado En reparación.');
  if(row.receivedState!==undefined&&(!['Operativo/a','Averiado/a','En reparación'].includes(row.receivedState)||!Number.isFinite(Date.parse(row.createdAt))))throw new Error('Selecciona un estado válido al ingresar el activo.');
  if(ingress.requiresWarehouseIncome&&Date.parse(ingress.warehouseIncomeRequiredAt)&&Date.parse(row.createdAt)<=Date.parse(ingress.warehouseIncomeRequiredAt))throw new Error('La fecha y hora del ingreso deben ser posteriores a la reparación o al extravío.');
  plazaIncomeLoan_(row,asset,cloud,ingress.requiresWarehouseIncome||rules.isLost(asset)||cargoNorm_(asset.estado)==='en reparacion');
  if(rules.isLost(asset)){
    validatePlazaIncomeContext_(row,asset);
    const recovered=rules.recover(asset,row);

    delete row.incomeType;delete row.originMine;delete row.receivedFromProduction;
    row.recoveredLoss=true;
    delete asset.currentNoveltyId;
    Object.assign(asset,recovered);
    asset.warehouseReceipt={warehouseId:'plaza',movementId:row.id,at:row.createdAt,state:asset.estado};
    return;
  }
  if(row.recoveredLoss)throw new Error('El extravío ya no está vigente. Sincroniza y revisa la ficha del activo.');
  const location=String(asset.ubicacion||'').trim();
  delete row.receivedFromProduction;
  const satellite=satelliteAt_(location);
  if(satellite)throw new Error('El activo está en '+satellite.label+'. Usa ENVIAR A PLAZA desde esa bodega.');

  if(productionWarehouseLocation_(location)||/^(?:inventario de |bodega de )?produccion ·/.test(cargoNorm_(location))){
    row.receivedFromProduction=location;
  }else if(rules.isPlazaLocation(location)){
    // Evitar recepciones duplicadas de traslados.
    const last=createAssetHistory().timeline(cloud,asset.id).find(event=>!event.reversed&&
      (event.kind!=='novelty'||(!event.raw.historyOnly&&event.raw.ubicacion)));
    const fromSatellite=satelliteWarehouse_(last?.raw.sourceWarehouseId);
    if(fromSatellite)throw new Error('Ya existe un ingreso de este activo desde '+fromSatellite.label+'.');
    if(last&&(last.raw.receivedFromProduction||(last.raw.sourceWarehouseId==='production'&&last.raw.sourceMovementId))){
      throw new Error('Ya existe un ingreso de este activo desde Producción. Revisa su historial en Plaza antes de registrar otro.');
    }
  }
  const received=Object.assign({},asset);
  applyPlazaIncomeContext_(row,received);
  if(row.receivedState!==undefined){
    if(!['Operativo/a','Averiado/a','En reparación'].includes(row.receivedState))throw new Error('Selecciona un estado válido al ingresar el activo.');
    received.estado=row.receivedState;
    received.disponibleEntrega=row.receivedState==='Operativo/a'?'Sí':'No';
  }
  Object.assign(asset,received);
  asset.ubicacion='Bodega de Superficie';
  asset.warehouseReceipt={warehouseId:'plaza',movementId:row.id,at:row.createdAt,state:asset.estado};
}
function applyPlazaChanges_(cloud,incoming,auth){
    checkPendingText_(incoming,cloud);
    const criteriaById=firstRowsById_((cloud.inventoryCriteria||[]).filter(row=>row&&!row.deleted&&row.active!==false)),peopleById=firstRowsById_((cloud.personal||[]).filter(row=>row&&!row.deleted));
    const allowed={},stock=new Map((cloud.inventoryStock||[]).filter(x=>x&&x.itemId).map(x=>[x.itemId,Object.assign({},x)])),cloudAssets=Array.isArray(cloud.assets)?cloud.assets:[],pendingAssets=(Array.isArray(incoming.assets)?incoming.assets:[]).filter(x=>x&&x.id&&x.syncState==='pending'),cloudAssetsById=firstRowsById_(cloudAssets),assetIds=new Set([...cloudAssetsById.keys()].filter(Boolean)),acceptedAssets=[];
    const initialReceipts=new Map();
    for(const row of Array.isArray(incoming.blendingIncomes)?incoming.blendingIncomes:[]){
      if(row?.syncState==='pending'&&row.assetId&&!initialReceipts.has(row.assetId))initialReceipts.set(row.assetId,row);
    }
    pendingAssets.forEach(input=>{
      if(assetIds.has(input.id)){
        const existing=cloudAssetsById.get(input.id);
        if(existing&&existing.markingPolicy==='letters-v1'&&existing.markStatus==='pending'&&usesAutomaticAssetMark_(existing))acceptedAssets.push(Object.assign({},existing));
        return;
      }
      const asset=warehouseAssetServerFields_(stampActor_(input,auth)),initial=initialReceipts.get(input.id);
      // Sólo el alta autorizada en SK Web puede declarar un activo de prueba.
      delete asset.isTestAsset;
      const criterion=criteriaById.get(asset.criteriaId);requireCriterionWarehouse_(criterion,'plaza');
      if(!criterion||!truthy_(criterion.isFixedAsset??criterion.esActivoFijo??criterion.CI_ES_A_FIJO))throw new Error('La clase seleccionada no está configurada como activo fijo');
      // Los clientes anteriores podían enviar «Sandra K» en la ficha de un traslado.
      if(initial?.originMine&&initial.incomeType&&repairIncomeClass_(asset.clase)&&
          (!asset.minaOrigen||!asset.tipoIngresoInicial||initial.createdAt===asset.createdAt)){
        asset.minaOrigen=String(initial.originMine).trim();
        asset.tipoIngresoInicial=initial.incomeType;
      }
      preparePlazaIncomeAsset_(asset);
      if(asset.classNumberPolicy==='auto-v1'&&automaticClassNumberEligible_(asset.clase)){
        asset.numeroClase=automaticClassNumber_(cloudAssets.concat(acceptedAssets),asset);asset.numeroYT=asset.numeroClase;
      }
      if(!hasAssetIdentity_(asset,criterion))throw new Error('Ingresa el SERIAL real o «No registra». La marca anterior no reemplaza el serial.');
      const required=[['usesLength','largo','largo'],['usesModel','modelo','modelo'],['usesManufacturer','fabricante','fabricante']];
      if(!String(asset.numeroClase||asset.numeroYT||'').trim())throw new Error('Falta el número de clase del activo');
      for(const [flag,field,label] of required){
        if(truthy_(criterion[flag])&&!String(asset[field]||'').trim())throw new Error('Falta '+label+' del activo');
      }
      asset.ubicacion='Bodega de Superficie';asset.syncState='synced';acceptedAssets.push(asset);assetIds.add(asset.id);
    });
    validateAssetSerials_(cloud.assets||[],acceptedAssets,cloud.inventoryCriteria||[]);const marking=assignAssetMarks_(cloud,acceptedAssets);
    if(marking.assets.length)allowed.assets=marking.assets;

    const touched=new Set(PLAZA_WRITE.flatMap(name=>(Array.isArray(incoming[name])?incoming[name]:[]).filter(row=>row?.syncState==='pending'&&row.assetId).map(row=>row.assetId)));
    const targets=cloudAssets.filter(asset=>touched.has(asset.id));
    const rules=createAssetHistory(),profiles=new Map(rules.lossProfiles(cloud,targets).map(asset=>[asset.id,asset]));
    const markedIds=new Set(marking.assets.map(asset=>asset.id)),workingAssets=cloudAssets.filter(asset=>!markedIds.has(asset.id)).concat(marking.assets),workingDeliveries=(cloud.blendingDeliveries||[]).slice(),workingIncomes=(cloud.blendingIncomes||[]).slice();
    const workingCloud={...cloud,assets:workingAssets,blendingDeliveries:workingDeliveries,blendingIncomes:workingIncomes};
    const workingAssetsById=firstRowsById_(workingAssets),activeAssetsById=firstRowsById_(workingAssets.filter(asset=>asset&&!asset.deleted));
    PLAZA_WRITE.forEach(name=>{
      const existingRows=(cloud[name]||[]).filter(Boolean),existing=new Set(existingRows.map(x=>x.id).filter(Boolean));
      const seenIncomingIds=new Set();
      const pending=(Array.isArray(incoming[name])?incoming[name]:[]).filter(x=>x&&x.syncState==='pending');
      allowed[name]=pending.filter(x=>{
        if(!x.id)throw new Error('Movimiento sin identificador');
        if(existing.has(x.id)||seenIncomingIds.has(x.id))return false;
        seenIncomingIds.add(x.id);
        return true;
      }).map(x=>{
        const row=stampActor_(x,auth),qty=Number(row.quantity);
        validatePlazaMovementTime_(row,auth);
        stampPlazaShift_(row,cloud,auth);
        if(row.movementType==='REVERSIÓN'||row.reversalOf)throw new Error('Las reversiones se registran desde SK Web Admin');
        delete row.syncError;
        delete row.isTestAsset;
        if(!Number.isFinite(qty)||!(qty>0)||!row.itemId)throw new Error('Movimiento incompleto');
        if(row.assetId){
          const asset=workingAssetsById.get(row.assetId);
          if(asset)preserveInitialCustody_(asset);
          const current=profiles.get(row.assetId);
          if(current&&current!==asset&&asset){
            rules.preserveLastNovelty(asset,current);
            profiles.set(row.assetId,asset);
          }
          requireAssetOperation_(asset,auth);
          const outbound=name==='blendingDeliveries'&&row.movementType!=='DEVOLUCIÓN';
          if(asset&&name==='blendingDeliveries'&&rules.isLost(asset))throw new Error('Extravío · Entrega bloqueada. Registra el ingreso del activo en Plaza Blending.');
          const repair=row.exitKind==='mine'&&row.deliveryType==='SALIDA A REPARACIÓN';
          if(asset&&outbound&&!repair&&rules.operationStatus(asset,isAssetMaster_(auth))==='No')throw new Error('El estado del activo impide la salida.');
          if(asset&&name==='blendingDeliveries'&&!repair&&warehouseAssetIngressPolicy_(workingCloud)(asset).requiresWarehouseIncome)throw new Error('Registra el ingreso del activo reparado o recuperado en Plaza Blending antes de entregarlo, prestarlo o trasladarlo.');
        }
        validatePlazaExit_(row,name,cloud,row.assetId&&workingAssetsById.get(row.assetId),criteriaById,auth);
        const isReturn=row.movementType==='DEVOLUCIÓN';
        if(isReturn&&(name!=='blendingDeliveries'||!row.loanId))throw new Error('Retorno de elementos incompleto');
        if(row.bringsReplacement==='first-delivery'){
          const criterion=criteriaById.get(row.itemId);
          const fixed=truthy_(criterion?.isFixedAsset??criterion?.esActivoFijo??criterion?.fixedAsset??criterion?.CI_ES_A_FIJO);
          if(name!=='blendingDeliveries'||isReturn||row.assetId||fixed||criterion?.isEpp!==true||
             cargoNorm_(row.deliveryType)==='prestamo')delete row.bringsReplacement;
        }
        if(name==='blendingDeliveries'&&!isReturn&&row.exitKind!=='mine'&&cargoNorm_(row.deliveryType)==='prestamo'){
          const criterion=criteriaById.get(row.itemId);
          if(!criterion||!truthy_(criterion.allowLoan))throw new Error('El elemento no permite préstamos en Criterios de inventario');
          const fixed=truthy_(criterion.isFixedAsset??criterion.esActivoFijo??criterion.CI_ES_A_FIJO);
          if(fixed!==Boolean(row.assetId)||fixed&&qty!==1)throw new Error('Selecciona el activo específico que se va a prestar');
          if(!fixed&&!truthy_(criterion.fractionable)&&!Number.isInteger(qty))throw new Error('Este elemento se presta en cantidades enteras');
          if(fixed){const asset=workingAssetsById.get(row.assetId);if(asset&&cargoNorm_(asset.clase)!==cargoNorm_(criterion.name||criterion.nombre||criterion.elemento||criterion.CI_ELEMENTO))throw new Error('El activo no corresponde al criterio autorizado para préstamo');}
          row.unit=criterion.unit||criterion.CI_UNIDAD_MEDIDA||'Unidad';
        }
        if(isReturn)applyPlazaLoanReturn_(row,activeAssetsById.get(row.assetId),workingDeliveries,workingCloud,auth);
        if(name==='blendingDeliveries'&&!isReturn&&row.exitKind!=='mine'){
          if(!row.recipientId)throw new Error('La entrega no tiene receptor confirmado');
          const recipient=peopleById.get(row.recipientId);
          if(!recipient)throw new Error('El colaborador receptor aún no está confirmado en la base central. Sincroniza primero Personal y vuelve a intentar la entrega.');
        }
        if(row.assetId){
          const asset=activeAssetsById.get(row.assetId);
          if(!asset)throw new Error('El activo seleccionado no existe');
          if(asset.isTestAsset===true)row.isTestAsset=true;
          row.assetLabel=[asset.clase,(asset.numeroClase||asset.numeroYT)&&'N.º '+(asset.numeroClase||asset.numeroYT),asset.marcaActual||asset.marcaInterna,asset.serial&&'Serial '+asset.serial,asset.minaOrigen&&'Origen: '+asset.minaOrigen].filter(Boolean).join(' · ');
          const custody=isReturn||name==='blendingIncomes'?warehouseCustody_():plazaDeliveryCustody_(row);
          Object.assign(row,custody);
          if(!isReturn&&name==='blendingDeliveries'){
            if(!rules.isPlazaLocation(asset.ubicacion))throw new Error('El activo ya no está disponible en Bodega de Superficie');
            asset.ubicacion=row.destination||'Operación';
          }else if(!isReturn)receivePlazaAsset_(row,asset,workingCloud);
          Object.assign(asset,custody);
          asset.updatedAt=new Date().toISOString();
        }else{
          const current=stock.get(row.itemId)||{id:'stock-'+row.itemId,itemId:row.itemId,quantity:0},balanceBefore=Number(current.quantity)||0,next=balanceBefore+(name==='blendingIncomes'||isReturn?qty:-qty);row.balanceBefore=balanceBefore;row.balanceAfter=next;
          if(next<0)throw new Error('La cantidad ingresada supera la disponibilidad');
          plazaBalanceStamp_(current,row);current.quantity=next;current.updatedAt=new Date().toISOString();stock.set(row.itemId,current);
        }
        if(!isReturn&&!(name==='blendingIncomes'&&row.assetId&&row.loanId)){
          const asset=row.assetId&&activeAssetsById.get(row.assetId);
          const item=criteriaById.get(row.itemId)||(cloud.inventoryCriteria||[]).find(entry=>entry.id===row.itemId);
          const assetItems=asset?(asset.criteriaId?[(cloud.inventoryCriteria||[]).find(entry=>entry.id===asset.criteriaId)]:
            Array.from(criteriaById.values()).filter(entry=>truthy_(entry.isFixedAsset??entry.esActivoFijo??entry.CI_ES_A_FIJO)&&cargoNorm_(entry.name||entry.nombre||entry.CI_ELEMENTO)===cargoNorm_(asset.clase))):[];
          checkPlazaCriterionWarehouses_(row,name,item,...assetItems);
        }
        row.syncState='synced';if(name==='blendingDeliveries')workingDeliveries.push(row);else workingIncomes.push(row);return row;
      }).filter(Boolean);
    });
    allowed.inventoryStock=Array.from(stock.values());
    const merged=merge_(cloud,allowed);if(marking.registry.length)merged.assetMarkRegistry=marking.registry;return merged;
}
function plazaSync_(q){
  const submitted=q.data||{},lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const id=findFile_(),cloud=id?readFile_(id,lock):{},auth=verifyToken_(q.token,cloud),recovered=completePendingAssetMarks_(cloud);
    if(typeof historyRequireClient_==='function')historyRequireClient_(cloud,q);
    const names=['assets'].concat(PLAZA_WRITE);
    const closedIds=new Set((cloud.closedTestAssets||[]).map(asset=>asset.id).filter(Boolean));
    const closed=(name,row)=>closedIds.has(name==='assets'?row?.id:row?.assetId);
    const incoming={};
    // Un lote puede incluir elementos reales y una prueba ya cerrada en otro equipo.
    names.forEach(name=>incoming[name]=(Array.isArray(submitted[name])?submitted[name]:[]).filter(row=>!closed(name,row)));
    if(typeof historyRestoreIncoming_==='function')historyRestoreIncoming_('central',cloud,incoming);
    const hasPending=names.some(name=>incoming[name].some(row=>row&&row.syncState==='pending'));
    const closedPending=names.some(name=>(Array.isArray(submitted[name])?submitted[name]:[]).some(row=>row?.syncState==='pending'&&closed(name,row)));
    const protocol=q.syncProtocol==='plaza-receipts-v1',acknowledgements={assets:[],blendingIncomes:[],blendingDeliveries:[]};
    let merged=cloud,changed=recovered;
    if(hasPending){
      if(!protocol){merged=applyPlazaChanges_(JSON.parse(JSON.stringify(cloud)),incoming,auth);changed=true}
      else{
        const errors={assets:new Map(),blendingIncomes:new Map(),blendingDeliveries:new Map()};
        plazaPendingGroups_(incoming).forEach(group=>{
          try{merged=applyPlazaChanges_(JSON.parse(JSON.stringify(merged)),group,auth);changed=true}
          catch(error){names.forEach(name=>(group[name]||[]).forEach(row=>errors[name].set(row.id,String(error.message||error))))}
        });
        names.forEach(name=>{
          const before=new Set((cloud[name]||[]).map(row=>row.id)),after=new Set((merged[name]||[]).map(row=>row.id));
          (Array.isArray(incoming[name])?incoming[name]:[]).filter(row=>row&&row.syncState==='pending').forEach(row=>{
            acknowledgements[name].push(after.has(row.id)?{id:row.id,status:before.has(row.id)?'already-applied':'accepted'}:{id:row.id,status:'rejected',error:errors[name].get(row.id)||'No se confirmó este registro'});
          });
        });
      }
    }
    if(protocol&&closedPending)names.forEach(name=>{
      (Array.isArray(submitted[name])?submitted[name]:[]).filter(row=>row?.syncState==='pending'&&closed(name,row)).forEach(row=>{
        acknowledgements[name].push({id:row.id,status:'rejected',code:'test-asset-closed',error:'El activo de prueba ya fue cerrado.'});
      });
    });
    // Emitir recibos después de guardar.
    if(changed)writeFile_(id,merged);
    const receipt=protocol?{syncProtocol:'plaza-receipts-v1',acknowledgements:acknowledgements}:{};
    if(!hasPending&&!closedPending&&!changed&&!q.includeQuantityHistory&&q.assetAvailabilityVersion===1&&q.since&&merged.updatedAt===q.since)return json_(Object.assign({ok:true,notModified:true,updatedAt:merged.updatedAt,sessionRole:auth.role,sessionPrincipal:auth.principal===true,capabilities:plazaIncomeCapabilities_()},receipt));
    const view={schema:merged.schema,updatedAt:merged.updatedAt,closedTestAssets:Array.from(closedIds,id=>({id})),...(merged.historyState?{historyState:merged.historyState}:{})};
    PLAZA_READ.forEach(name=>view[name]=Array.isArray(merged[name])?merged[name]:[]);view.personal=view.personal.map(row=>publicPerson_(row));
    if(closedIds.size)names.forEach(name=>view[name]=view[name].filter(row=>!closed(name,row)));
    const ingressPolicy=warehouseAssetIngressPolicy_(merged);
    view.assets=createAssetHistory().lossProfiles(merged,view.assets).map(asset=>({...asset,...ingressPolicy(asset)}));
    return json_(Object.assign({ok:true,data:view,updatedAt:merged.updatedAt,sessionRole:auth.role,sessionPrincipal:auth.principal===true,capabilities:plazaIncomeCapabilities_()},receipt));
  }finally{lock.releaseLock()}
}

function validatePlazaMovementTime_(row,auth){
  // Compatibilidad de fechas anteriores.
  if(row.recordedAt===undefined)return;
  const recorded=Date.parse(row.recordedAt), occurred=Date.parse(row.createdAt);
  if(!Number.isFinite(recorded)||!Number.isFinite(occurred)||occurred>recorded||recorded>Date.now()+300000)
    throw new Error('Fecha y hora del movimiento no válidas.');
  if(occurred!==recorded&&!['plaza_assistant','plaza_supervisor','plaza_admin'].includes(auth.role))
    throw new Error('Solo los roles Auxiliar, Supervisor y Administrador de Plaza Blending pueden cambiar la fecha y la hora del movimiento.');
  if(row.movementType==='DEVOLUCIÓN'&&Date.parse(row.returnedAt)!==occurred)
    throw new Error('La fecha y la hora de devolución deben coincidir con las del movimiento.');
}
function stampPlazaShift_(row,cloud,auth){
  const keeperDocument=String(row.shiftKeeperDocument||'').trim();
  if(!keeperDocument&&auth.role!=='plaza_assistant'&&!row.shiftKeeperId&&!row.shiftKeeperName)return;
  if(!keeperDocument)throw new Error('Selecciona al bodeguero o bodeguera de turno');
  if(String(row.operatorDocument||'').trim()!==auth.document)throw new Error('Este movimiento debe sincronizarse con la cuenta que lo registró');
  const people=cloud.personal||[];
  const keeper=people.find(person=>person&&String(person.documento||'').trim()===keeperDocument&&!person.deleted)
    ||people.find(person=>person&&String(person.documento||'').trim()===keeperDocument);
  if(!keeper)throw new Error('El bodeguero de turno no figura en Personal');
  const operator=people.find(person=>person&&!person.deleted&&String(person.documento||'').trim()===auth.document);
  row.shiftKeeperId=keeper.id;
  row.shiftKeeperDocument=keeperDocument;
  row.shiftKeeperName=keeper.nombre||keeperDocument;
  row.operatorId=operator?.id||'';
  row.operatorDocument=auth.document;
  row.operatorName=operator?.nombre||auth.document;
}
function stampActor_(x,auth){if(!x||!x.id)throw new Error('Movimiento sin identificador');const out=Object.assign({},x);out.actorDocument=auth.document;out.actorRole=auth.role;delete out.pinHash;delete out.plazaEnabled;delete out.plazaRole;return out}
function truthy_(value){return value===true||['true','si','sí','1','yes'].indexOf(String(value||'').trim().toLowerCase())>=0}
function hashPin_(document,pin){const salt=PropertiesService.getScriptProperties().getProperty('SK_AUTH_SALT');if(!salt)throw new Error('Falta configurar SK_AUTH_SALT');return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,document+'|'+pin+'|'+salt,Utilities.Charset.UTF_8))}
function sign_(payload){const secret=PropertiesService.getScriptProperties().getProperty('SK_AUTH_SECRET');if(!secret)throw new Error('Falta configurar SK_AUTH_SECRET');return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload,secret))}
function verifyToken_(token,cloud){
 if(String(token||'').startsWith('sk2.'))return entryVerifySession_(token,'plaza',cloud);
const bits=String(token||'').split('.');if(bits.length!==2)throw new Error('Sesión no válida');const payload=Utilities.newBlob(Utilities.base64DecodeWebSafe(bits[0])).getDataAsString(),parts=payload.split('|');if(parts.length!==3||!safeEqual_(bits[1],sign_(payload))||Number(parts[2])<Date.now())throw new Error('La sesión venció');if(!['plaza_operator','plaza_supervisor','plaza_assistant','plaza_admin'].includes(parts[1]))throw new Error('Permiso no válido');return plazaAccount_(cloud,{document:parts[0],role:parts[1]})}
function safeEqual_(a,b){a=String(a);b=String(b);if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0}
function hex_(bytes){return bytes.map(x=>(x<0?x+256:x).toString(16).padStart(2,'0')).join('')}
function enablePlazaUser(document,pin,role){document=String(document||'').trim();pin=String(pin||'');if(!document||!pin)throw new Error('Documento y contraseña son obligatorios');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const id=findFile_(),cloud=id?readFile_(id,lock):{},matches=(cloud.personal||[]).filter(x=>String(x.documento||'').trim()===document&&!x.deleted),person=matches[0];if(!person)throw new Error('El documento no existe en Personal');const now=nextRevision_(cloud.updatedAt),pinHash=hashPin_(document,pin),plazaRole=plazaAccessRole_(role??person.plazaRole);matches.forEach(x=>{x.plazaEnabled=true;x.plazaRole=plazaRole;x.pinHash=pinHash;x.updatedAt=now});cloud.personal=dedupePersonal_(cloud.personal||[]);cloud.updatedAt=now;writeFile_(id,cloud);return 'Usuario de Plaza Blending habilitado: '+document}finally{lock.releaseLock()}}
function plazaUserAdmin_(q,auth){const document=String(q.document||'').trim(),enabled=q.enabled===true,pin=String(q.pin||'');if(!document)throw new Error('Selecciona un colaborador');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const id=findFile_(),cloud=id?readFile_(id,lock):{},matches=(cloud.personal||[]).filter(x=>String(x.documento||'').trim()===document&&!x.deleted),person=matches[0];if(!person)throw new Error('El colaborador no existe en la base central');const now=nextRevision_(cloud.updatedAt),role=plazaAccessRole_(q.role??person.plazaRole),existingHash=matches.map(x=>x.pinHash).find(Boolean),pinHash=pin?hashPin_(document,pin):existingHash;if(enabled&&!pinHash)throw new Error('Escribe una contraseña para habilitar el acceso');const previous=person.plazaEnabled&&existingHash?[plazaAccessRole_(person.plazaRole)]:[];
matches.forEach(x=>{if(enabled){x.pinHash=pinHash;x.plazaEnabled=true;x.plazaRole=role}else{x.plazaEnabled=false;delete x.pinHash;delete x.plazaRole}x.updatedAt=now});if(!enabled)revokeInvitations_('plaza',document);cloud.personal=dedupePersonal_(cloud.personal||[]);const saved=(cloud.personal||[]).find(x=>String(x.documento||'').trim()===document&&!x.deleted)||person;cloud.updatedAt=now;
grantCommit_(enabled&&(pin||previous[0]!==role)&&grantActor_(auth),saved,'plaza',
 !previous.length?'enable':previous[0]!==role?'role':'reset',[role],()=>writeFile_(id,cloud),{previous});
return json_({ok:true,user:{id:saved.id,documento:document,nombre:saved.nombre||'',plazaEnabled:saved.plazaEnabled===true,plazaRole:saved.plazaRole||''}})}finally{lock.releaseLock()}}
function plazaCollaborator_(q){
 const input=q.collaborator||{},document=String(input.documento||'').trim(),primerNombre=String(input.primerNombre||'').trim(),segundoNombre=String(input.segundoNombre||'').trim(),primerApellido=String(input.primerApellido||'').trim(),segundoApellido=String(input.segundoApellido||'').trim(),nombre=[primerNombre,segundoNombre,primerApellido,segundoApellido].filter(Boolean).join(' '),empresa=String(input.empresa||'').trim(),area=String(input.area||'').trim(),cargo=String(input.cargo||'No informado').trim()||'No informado',telefono=String(input.telefono||'').trim();
 if(!document||!primerNombre||!primerApellido||!empresa||!area)throw new Error('Documento, primer nombre, primer apellido, empresa y área son obligatorios');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const id=findFile_(),cloud=id?readFile_(id,lock):{},auth=verifyToken_(q.token,cloud),rows=Array.isArray(cloud.personal)?cloud.personal:(cloud.personal=[]),existing=rows.find(x=>String(x.documento||'').trim()===document&&!x.deleted);
  if(q.update&&rows.some(row=>row.deleted&&row.id===input.id))throw new Error('Este funcionario ya fue eliminado. Actualiza Personal.');
  if(existing&&!q.update)return json_({ok:true,exists:true,user:publicPerson_(existing)});
  const fields={documento:document,primerNombre,segundoNombre,primerApellido,segundoApellido,nombre,empresa,area,cargo,telefono};
  if(existing){
   if(Object.keys(fields).every(key=>String(existing[key]||'').trim()===fields[key]))return json_({ok:true,exists:true,user:publicPerson_(existing)});
   if(!['plaza_assistant','plaza_supervisor','plaza_admin'].includes(auth.role))throw new Error('Tu rol no permite modificar colaboradores registrados.');
  }
  const now=nextRevision_(cloud.updatedAt),person=existing||{id:'PERSONAL-PLAZA-'+Utilities.getUuid(),createdAt:now,registeredBy:auth.document};
  Object.assign(person,fields,{deleted:false,updatedAt:now,syncState:'synced'});
  if(!existing)rows.push(person);
  cloud.personal=dedupePersonal_(rows);cloud.updatedAt=now;writeFile_(id,cloud);
  return json_({ok:true,exists:false,user:publicPerson_(person)});
 }finally{lock.releaseLock()}
}
function publicPerson_(x){return{id:x.id,createdAt:x.createdAt||'',updatedAt:x.updatedAt||'',documento:x.documento||'',primerNombre:x.primerNombre||'',segundoNombre:x.segundoNombre||'',primerApellido:x.primerApellido||'',segundoApellido:x.segundoApellido||'',nombre:x.nombre||'',empresa:x.empresa||'',area:x.area||'',cargo:x.cargo||'No informado',telefono:x.telefono||'',deleted:!!x.deleted}}
function withFirstSync_(name,chosen,central){
 if(chosen===central||!['consumptions','incomes','assets','novelties','actas','blendingDeliveries','blendingIncomes'].includes(name))return chosen;
 const saved=Object.assign({},chosen);
 if(!central)saved.syncedAt=new Date().toISOString();
 else if(central.syncedAt)saved.syncedAt=central.syncedAt;
 else delete saved.syncedAt;
 if(central?.createdAt)saved.createdAt=central.createdAt;
 return saved;
}
function merge_(cloud,local){const out={schema:6,updatedAt:nextRevision_(cloud.updatedAt)},names=new Set(Object.keys(cloud||{}).concat(Object.keys(local||{})));names.delete('schema');names.delete('updatedAt');names.forEach(name=>{if(name==='closedTestAssetIds')return;if(name==='documentFormats'||name==='closedTestAssets'){if(Array.isArray(cloud[name]))out[name]=cloud[name];return;}if(/^history(?:State|Receipts|WarehouseBase|SpareBase|CutIndex|DocumentIndex)$/.test(name)){if(Object.prototype.hasOwnProperty.call(cloud,name))out[name]=cloud[name];return;}const map=new Map(),remote=Array.isArray(cloud[name])?cloud[name]:[],device=Array.isArray(local[name])?local[name]:[];remote.forEach(x=>{if(x&&x.id)map.set(x.id,x)});device.forEach(x=>{if(!x||!x.id)return;const central=map.get(x.id),chosen=(['assets','personal','actas'].includes(name)&&central?.deleted||name==='novelties'&&central&&(central.deleted||(central.reversed||central.reversedAt)&&x.noveltyAction?.status!=='applied')||['blendingIncomes','blendingDeliveries'].includes(name)&&central&&(central.reversed===true||central.reversado===true||central.movementType==='REVERSIÓN'))?central:choose_(x,central);if(name==='personal'&&central){const merged=Object.assign({},central,chosen);for(const field of ['pinHash','plazaEnabled','plazaRole']){if(Object.prototype.hasOwnProperty.call(central,field))merged[field]=central[field];else delete merged[field]}map.set(x.id,merged)}else map.set(x.id,withFirstSync_(name,chosen,central))});out[name]=Array.from(map.values())});if(Array.isArray(out.personal)){out.personal=dedupePersonal_(out.personal);const centralByDocument=new Map();(Array.isArray(cloud.personal)?cloud.personal:[]).filter(x=>x&&!x.deleted&&String(x.documento||'').trim()).forEach(x=>{const key=String(x.documento).trim(),old=centralByDocument.get(key);centralByDocument.set(key,choose_(x,old))});out.personal.forEach(x=>{const central=centralByDocument.get(String(x.documento||'').trim());if(!x.deleted&&central&&central.plazaEnabled===true&&central.pinHash){x.plazaEnabled=true;x.pinHash=central.pinHash;x.plazaRole=central.plazaRole||'operator'}else{delete x.pinHash;delete x.plazaEnabled;delete x.plazaRole}})}return out}
function dedupePersonal_(rows){const map=new Map();rows.forEach(x=>{if(!x||!x.id)return;const document=String(x.documento||'').trim(),key=document&&!x.deleted?'doc:'+document:'id:'+x.id,old=map.get(key);if(!old){map.set(key,x);return}const chosen=choose_(x,old);map.set(key,Object.assign({},old,chosen,{id:old.id||chosen.id}))});return Array.from(map.values())}
function choose_(local,remote){if(!remote)return local;if(!local)return remote;const ls=local.syncState==='seed',rs=remote.syncState==='seed';if(ls!==rs)return ls?remote:local;return stamp_(local)>=stamp_(remote)?local:remote}
function stamp_(x){const n=Date.parse(x.updatedAt||x.createdAt||'');return isNaN(n)?0:n}
function findFile_(){const cache=CacheService.getScriptCache(),cached=cache.get('sk-web-central-file-id');if(cached){try{DriveApp.getFileById(cached).getName();return cached}catch(_){cache.remove('sk-web-central-file-id')}}const files=DriveApp.getFilesByName(CLOUD_FILE),candidates=[];while(files.hasNext())candidates.push(files.next());candidates.sort((a,b)=>b.getLastUpdated().getTime()-a.getLastUpdated().getTime());for(const file of candidates){try{const data=JSON.parse(file.getBlob().getDataAsString('UTF-8'));if(data&&typeof data==='object'&&!Array.isArray(data)){cache.put('sk-web-central-file-id',file.getId(),60);return file.getId()}}catch(error){console.error('Base central descartada por contenido inválido',file.getId(),String(error&&error.message||error))}}if(candidates.length)throw new Error('La base central está dañada. Se bloqueó la operación para proteger los datos.');return''}
function readFile_(id,heldLock){
 const locked=Boolean(heldLock&&typeof heldLock.hasLock==='function'&&heldLock.hasLock()),context=adminReadContext_;
 // Solo dos consultas comparten la lectura dentro de esta petición; los bloqueos siempre leen de nuevo.
 if(locked&&context){context.id='';context.data=null;}
 if(!locked&&context?.id===id&&context.data)return context.data;
 const data=JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8'));
 if(data.historyState&&typeof historyPublic_!=='function')throw new Error('Instala todos los archivos del servicio central antes de sincronizar.');
 if(!locked){if(context){context.id=id;context.data=data;}return data;}
 const central=productionRecoverBridge_(id,data,heldLock);
 return SATELLITES_.reduce((book,target)=>productionRecoverBridge_(id,book,heldLock,target),central);
}
function writeFile_(id,data){const body=JSON.stringify(data);if(id){DriveApp.getFileById(id).setContent(body);return id}return DriveApp.createFile(CLOUD_FILE,body,MimeType.PLAIN_TEXT).getId()}
function json_(x){if(x?.data&&typeof historyPublic_==='function')x={...x,data:historyPublic_(x.data)};return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON)}


const PRODUCTION_FILE='sk-web-production.json';
function desminRole_(role,scope='desmin'){
 if(!['admin','assistant','warehouse'].includes(role))throw new Error('Selecciona un rol válido de '+satelliteWarehouse_(scope).label+'.');
 return role;
}
function warehouseUserPrefix_(scope){return satelliteWarehouse_(scope)?'SK_'+scope.toUpperCase()+'_USER_':'SK_PROD_USER_'}
function productionAccessKey_(document,scope){return warehouseUserPrefix_(scope)+invitationKey_(document).slice('SK_INVITE_'.length)}
function productionAccess_(document,scope){const raw=PropertiesService.getScriptProperties().getProperty(productionAccessKey_(document,scope));return raw?JSON.parse(raw):null}
function productionRole_(role){return ['admin','mechanic','assistant','warehouse'].includes(role)?role:'assistant'}
function saveProductionAccess_(person,passwordHash,role,scope='production'){
 if(satelliteWarehouse_(scope))desminRole_(role,scope);
 const document=String(person.documento).trim();
 PropertiesService.getScriptProperties().setProperty(productionAccessKey_(document,scope),JSON.stringify({document:document,personId:person.id,role:productionPrimaryRole_(productionRoles_({roles:Array.isArray(role)?role:undefined,role})),roles:productionRoles_({roles:Array.isArray(role)?role:undefined,role}),passwordHash:passwordHash,revision:Utilities.getUuid()}));
}
function productionAccessAdmin_(q,scope='production'){
 const props=PropertiesService.getScriptProperties();
 if(q.action===scope+'Disable'){
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{const document=String(q.document||'').trim();if(!document)throw new Error('Selecciona un colaborador');props.deleteProperty(productionAccessKey_(document,scope));revokeInvitations_(scope,document);return json_({ok:true})}
  finally{lock.releaseLock()}
 }
 const values=props.getProperties();
 return json_({ok:true,warehouseV1:true,warehouseSettings:satelliteWarehouse_(scope)?{enabled:true}:productionWarehouseSettings_(),users:Object.keys(values).filter(key=>key.startsWith(warehouseUserPrefix_(scope))).map(key=>{const row=JSON.parse(values[key]);return {document:row.document,personId:row.personId,role:productionRole_(row.role),roles:productionRoles_(row)}})});
}
function productionLogin_(q,scope='production'){
 if(String(q.document||'').trim().toLowerCase()==='admin')return entryLogin_(scope,q.password);

 const document=String(q.document||'').trim(),user=productionAccess_(document,scope);
 if(!user||!safeEqual_(user.passwordHash,hashPin_(document,String(q.password||''))))throw new Error('Documento o contraseña incorrectos');
 const id=findFile_(),cloud=id?readFile_(id):{},person=(cloud.personal||[]).find(row=>row.id===user.personId&&!row.deleted&&String(row.documento).trim()===document);
 if(!person||person.active===false)throw new Error('Colaborador no disponible');
 const expires=Date.now()+12*60*60*1000,payload=JSON.stringify([scope,document,user.revision,expires]);
 return presenceLogin_(scope,{ok:true,token:Utilities.base64EncodeWebSafe(payload)+'.'+sign_(payload),expiresAt:expires,user:{document:document,name:person.nombre||document,personId:person.id,role:productionRole_(user.role),roles:productionRoles_(user)},warehouseV1:true});
}
function verifyProductionToken_(token,cloud,expected='production'){
 const satellite=satelliteWarehouse_(expected),label=satellite?.label||'Producción';
 if(String(token||'').startsWith('sk2.'))return entryVerifySession_(token,expected,cloud);

 const bits=String(token||'').split('.');
 if(bits.length!==2)throw new Error('Inicia sesión en '+label);
 const payload=Utilities.newBlob(Utilities.base64DecodeWebSafe(bits[0])).getDataAsString();
 if(!safeEqual_(bits[1],sign_(payload)))throw new Error('Sesión no válida');
 const [scope,document,revision,expires]=JSON.parse(payload);
 const user=scope===expected&&productionAccess_(document,scope);
 if(!user||revision!==user.revision||!Number.isFinite(expires)||expires<=Date.now())throw new Error('La sesión de '+label+' venció o fue revocada');
 if(!entryPerson_(cloud,document,user.personId))throw new Error('La cuenta ya no tiene acceso a '+label+'.');
 if(satellite){
  return {...user,roles:[desminRole_(user.role,expected)]};
 }
 return user;
}
function productionSync_(q){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const id=findFile_(),central=id?readFile_(id,lock):{},user=verifyProductionToken_(q.token,central);
  if(!productionCan_(user,'mechanic'))throw new Error('Tu acceso permite Bodega de Producción.');
  const personal=(central.personal||[]).filter(row=>!row.deleted);
  const recorder=personal.find(row=>row.id===user.personId&&String(row.documento).trim()===user.document);
  if(!recorder)throw new Error('Colaborador no disponible');
  const files=DriveApp.getFilesByName(PRODUCTION_FILE);let file=files.hasNext()?files.next():null;
  if(files.hasNext())throw new Error('Hay más de una base de Producción. Revisa los archivos de Drive.');
  const data=file?JSON.parse(file.getBlob().getDataAsString('UTF-8')):{consumptions:[]};
  if(data.historyState&&typeof historyPartTotal_!=='function')throw new Error('Instala todos los archivos del servicio central antes de sincronizar.');
  if(!Array.isArray(data.consumptions))throw new Error('La base de Producción no es válida');
  if(typeof historyRequireClient_==='function')historyRequireClient_(data,q);
  if(typeof historyRestoreRows_==='function'){
   const rows=q.datedOpeningBatch||q.checkedPending||q.pending||[];
   const ids=Array.isArray(rows)?rows.map(row=>row?.id):[];
   historyRestoreRows_('production',data,'consumptions',ids);
   historyRestoreRows_('production',data,'incomes',ids.concat((q.incomeChanges||[]).map(row=>row.incomeId)));
   historyRestoreRows_('production',data,'incomeHistory',(q.incomeChanges||[]).flatMap(row=>[row.id,row.historyId]));
   if(q.inventoryRequest?.id)historyRestoreRows_('production',data,'inventoryCounts',[q.inventoryRequest.id]);
  }
  const imported=productionImportPlaza_(data,central);
  if(imported)file=productionSaveData_(file,data);
  if(productionWarehouseSettings_().allowSpareDelivery&&q.warehouseV1!==true)throw new Error('Actualiza la app de Producción para consultar las salidas de Bodega.');
  const known=new Map(data.consumptions.map(row=>[row.id,row]));
  const incomes=new Map((data.incomes||[]).map(row=>[row.id,row]));
  const mechanicUnavailable=new Set([...(central.closedTestAssets||[]),...(central.assets||[]).filter(row=>row.isTestAsset===true)].map(row=>row.id));
  const assets=(central.assets||[]).filter(row=>!row.deleted&&!mechanicUnavailable.has(row.id)&&/^(yt|columna)/i.test(String(row.clase||'')));
  const parts=central.parts||[],criteria=central.inventoryCriteria||[];
  const restrictedParts=new Set(criteria.filter(item=>!item.deleted&&item.active!==false&&!criterionWarehouseAllows_(item,'production')).map(item=>item.id));
  const partAliases=new Map();
  for(const origin of ['YT28','YT29','Columna28','Columna29'])
   for(const part of productionCatalog_(parts,criteria,origin).values())
    for(const alias of part.aliases)partAliases.set(origin+'|'+alias,part);
  const protocol=q.syncProtocol==='production-receipts-v1';
  const batch=protocol?(q.datedOpeningBatch||q.checkedPending||q.pending):q.pending;
  const pending=Array.isArray(batch)?batch:[];
  if(pending.length>1000)throw new Error('Envía un máximo de 1000 consumos por sincronización');
  const rejected=new Map(),priorIds=new Set([...known.keys(),...incomes.keys()]);
  if(protocol&&new Set(pending.map(row=>row?.id)).size!==pending.length)throw new Error('El lote contiene identificadores repetidos. Los pendientes se conservan.');
  let changed=false;
  for(const row of pending){
   try{
   if(!row||!/^[-a-zA-Z0-9]{16,100}$/.test(String(row.id||'')))throw new Error('Identificador de consumo no válido');
   if(mechanicUnavailable.has(row.assetId))throw new Error('El activo de prueba no admite consumos de repuestos.');
   const existingIncome=incomes.get(row.id);
   RECORD_TEXT_RULES_.check(row,existingIncome||known.get(row.id));
   const samePart=saved=>saved.partId===row.partId||partAliases.get(row.origen+'|'+row.partId)?.aliases.includes(saved.partId);
   if(row.editOpeningDate&&(row.kind!=='initial'||!productionDate_(row.fechaISO)||row.fechaISO>Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd')))throw new Error('Fecha de apertura no válida.');
   if(known.has(row.id)){
    const saved=known.get(row.id);
    if(row.kind||saved.cantidad!==row.cantidad||saved.origen!==row.origen||!samePart(saved))throw new Error('El identificador ya corresponde a otro consumo confirmado.');
    continue;
   }
   if(existingIncome&&(!row.correctionId||existingIncome.correctionId===row.correctionId||(existingIncome.appliedCorrections||[]).includes(row.correctionId))){
    const superseded=row.correctionId&&existingIncome.correctionId!==row.correctionId&&(existingIncome.appliedCorrections||[]).includes(row.correctionId);
    if(row.editOpeningDate&&!superseded&&(existingIncome.fechaISO!==row.fechaISO||!existingIncome.openingFromDate))throw new Error('La fecha no coincide con la apertura confirmada.');
    if(existingIncome.kind!==row.kind||existingIncome.origen!==row.origen||!samePart(existingIncome)||!superseded&&(row.kind==='adjustment'?existingIncome.target:existingIncome.cantidad)!==row.cantidad)throw new Error('El identificador ya corresponde a otra cantidad confirmada.');
    continue;
   }
   if(existingIncome||['initial','adjustment'].includes(row.kind))
    throw new Error('Los inventarios y ajustes de saldo se registran en SK Web con un administrador.');
   const blocked=partAliases.get(row.origen+'|'+row.partId)?.aliases.find(id=>restrictedParts.has(id));
   if(blocked)throw new Error('El criterio del repuesto no permite movimientos en Producción.');
   if(row.kind==='income'){
    if(!['admin','assistant'].includes(user.role))throw new Error('Tu rol no permite este ingreso.');
    const part=partAliases.get(row.origen+'|'+row.partId);
    if(!part)throw new Error('Repuesto de ingreso no disponible para este inventario.');
    if(!Number.isSafeInteger(row.cantidad)||row.cantidad<1||!productionDate_(row.fechaISO))throw new Error('Cantidad o fecha de ingreso no válida.');
    incomes.set(row.id,{id:row.id,kind:row.kind,partId:part.partId,origen:row.origen,cantidad:row.cantidad,fechaISO:row.fechaISO,
     recordedAt:productionRecordedAt_(row.createdAt),sourceCreatedAt:originalStamp_(row.createdAt),createdAt:new Date().toISOString(),
     registradoPor:user.document,registradoPorNombre:recorder.nombre||user.document});
    changed=true;
    continue;
   }
   if(row.kind||!Number.isSafeInteger(row.cantidad)||row.cantidad<1||!productionDate_(row.fechaISO))throw new Error('Cantidad o fecha no válida');
   if(!/^(?:YT|Columna)(?:28|29)$/.test(row.origen)||!['YT','Columna'].includes(row.tipoEquipo)||!row.origen.startsWith(row.tipoEquipo))throw new Error('Inventario de origen no válido');
   const equipment=assets.find(x=>x.id===row.assetId);
   requireAssetOperation_(equipment,user);
   if(!equipment||!personal.some(x=>x.id===row.responsableId)||!partAliases.has(row.origen+'|'+row.partId))throw new Error('Máquina, responsable o repuesto no disponible. Revisa los consumos pendientes.');
   if(productionRoles_(user).includes('mechanic')&&!productionRoles_(user).some(role=>['admin','assistant'].includes(role))&&row.responsableId!==user.personId)throw new Error('El mecánico solo puede registrar consumos a su nombre.');
   if(row.turno!=null&&!/^[DTS]$/.test(row.turno))throw new Error('Turno no válido');
   const responsible=personal.find(person=>person.id===row.responsableId);
   if(productionWarehouseSettings_().enabled&&row.cantidad>productionSpareBalance_({...data,incomes:Array.from(incomes.values()),consumptions:Array.from(known.values())},{partId:row.partId,origen:row.origen},central))throw new Error('La cantidad supera las existencias actuales de Producción. Revisa los pendientes.');
   const saved={id:row.id,assetId:row.assetId,responsableId:row.responsableId,responsableNombre:responsible.nombre||responsible.documento,partId:row.partId,itemId:String(row.itemId||''),noItem:String(row.noItem||''),nombreRepuesto:String(row.nombreRepuesto||'').slice(0,200),tipoEquipo:row.tipoEquipo,origen:row.origen,cantidad:row.cantidad,fechaISO:row.fechaISO,recordedAt:productionRecordedAt_(row.createdAt),sourceCreatedAt:originalStamp_(row.createdAt),createdAt:new Date().toISOString(),registradoPor:user.document,registradoPorNombre:recorder.nombre||user.document,registradoPorId:recorder.id};
   if(row.turno)saved.turno=row.turno;
   known.set(saved.id,saved);changed=true;
   }catch(error){
    if(!protocol)throw error;
    rejected.set(row?.id||'',String(error.message||error));
   }
  }
  const incomeChangeReceipts=[];
  const incomeChanges=protocol&&Array.isArray(q.incomeChanges)?q.incomeChanges:[];
  if(incomeChanges.length>1000)throw new Error('Envía un máximo de 1000 cambios de ingresos.');
  for(const operation of incomeChanges){
   try{
    RECORD_TEXT_RULES_.check(operation);
    const result=productionIncomeChange_(operation,incomes,data,user,recorder);
    changed=changed||result.changed;
    incomeChangeReceipts.push({id:operation.id,status:result.changed?'accepted':'already-applied'});
   }catch(error){incomeChangeReceipts.push({id:operation?.id||'',status:'rejected',error:String(error.message||error)});}
  }
  const consumptions=Array.from(known.values());
  let inventoryResult;
  if(q.inventoryRequest){
   try{inventoryResult=productionCount_(q.inventoryRequest,data,user,recorder,parts,criteria,Array.from(incomes.values()),consumptions);}
   catch(error){inventoryResult={error:error.message};}
  }
  if(q.inventoryRequest?.action==='history'&&!pending.length)return json_({ok:true,inventoryResult});
  const counts=data.inventoryCounts||[],latest=new Map();
  for(const count of counts)if(count.status==='closed'&&(!latest.has(count.origin)||count.date>latest.get(count.origin).date))latest.set(count.origin,count);
  if(changed||inventoryResult?.changed){
   data.updatedAt=nextRevision_(data.updatedAt);
   const body=JSON.stringify({...data,schema:3,consumptions,incomes:Array.from(incomes.values())});
   if(file)file.setContent(body);else DriveApp.createFile(PRODUCTION_FILE,body,MimeType.PLAIN_TEXT);
  }
  const warehouseById=new Map((data.warehouseMovements||[]).map(row=>[row.id,row]));
  const visibleIncomes=Array.from(incomes.values(),income=>{
   if(income.sourceCreatedAt!==undefined||(!income.sourceWarehouseMovementId&&!income.sourceDeliveryId))return income;
   const source=warehouseById.get(income.sourceWarehouseMovementId||income.id);
   return source?Object.assign({},income,{sourceCreatedAt:warehouseOriginalStamp_(source)}):income;
  });
  const spareIds=new Set(criteria.filter(x=>x.isYtSpare).map(x=>x.id));
  const deliveries=(central.blendingDeliveries||[]).filter(row=>!row.deleted&&cargoNorm_(row.destination)==='produccion'&&spareIds.has(row.itemId)).map(row=>({id:row.id,itemId:row.itemId,itemName:row.itemName,quantity:row.quantity,createdAt:row.createdAt,reversed:row.reversed===true||row.reversado===true}));
  const report=assetReportLookup_(central);
  // Emitir recibos después de guardar.
  const acknowledgements=protocol?pending.map(row=>({id:row?.id||'',status:rejected.has(row?.id||'')?'rejected':priorIds.has(row.id)?'already-applied':'accepted',...(rejected.has(row?.id||'')?{error:rejected.get(row?.id||'')}:{})})):undefined;
  return json_({ok:true,...(data.historyState?{historyState:data.historyState,stockSnapshot:historyStockSnapshot_({...data,incomes:Array.from(incomes.values()),consumptions},central)}:{}),capabilities:{operationalHistoryV1:typeof historyQuery_==='function'},incomeChangesV1:true,incomeChangeReceipts,incomeHistory:(data.incomeHistory||[]).filter(row=>Date.now()-Date.parse(row.at)<=30*86400000||incomeChanges.some(op=>op.id===row.id)),...(protocol?{syncProtocol:'production-receipts-v1',acknowledgements}:{}),sessionPrincipal:user.principal===true,productionRole:productionRole_(user.role),productionRoles:productionRoles_(user),warehouseV1:true,personal:personal.map(row=>({id:row.id,nombre:row.nombre,documento:row.documento})),assets:assets.map(row=>({id:row.id,clase:row.clase,modelo:row.modelo,numeroClase:row.numeroClase,numeroYT:row.numeroYT,orden:row.orden,minaOrigen:row.minaOrigen,...warehouseCustodyFields_(row,report),nuevaMarca:row.nuevaMarca,marcaActual:row.marcaActual,marcaInterna:row.marcaInterna,numeroMarcaActual:row.numeroMarcaActual,marcaAnterior:row.marcaAnterior,marcaNumero:row.marcaNumero,mina:row.mina,serial:row.serial,estado:row.estado})),parts:parts,inventoryCriteria:criteria.filter(row=>row.isYtSpare),deliveries:deliveries,inventoryResult,stockAdjustment:true,stockAdjustmentLocalV1:true,
   openingDateV1:true,inventoryCounts:counts.filter(row=>row.status!=='closed'&&(row.owner===user.document||user.role==='admin'&&row.status==='submitted')),
   inventoryClosures:typeof historyClosedCuts_==='function'?historyClosedCuts_(data):[...counts.filter(row=>row.status==='closed').map(({id,origin,date,closedAt})=>({id,origin,date,closedAt})),...(data.warehouseInventories||[]).flatMap(row=>row.referenceCuts||[])],
   inventoryLatest:Array.from(latest.values()),incomes:visibleIncomes,consumptions:consumptions,ack:pending.filter(row=>!rejected.has(row?.id||'')).map(row=>row.id),superseded:pending.filter(row=>row.correctionId&&incomes.get(row.id)?.correctionId!==row.correctionId&&(incomes.get(row.id)?.appliedCorrections||[]).includes(row.correctionId)).map(row=>({id:row.id,correctionId:row.correctionId}))});
 }finally{lock.releaseLock()}
}

// Historial de ingresos
function productionIncomeChange_(op,incomes,data,user,recorder){
 if(user.role!=='admin')throw new Error('Solo el administrador puede editar, eliminar o revertir ingresos.');
 if(!op||!/^[-a-zA-Z0-9]{16,100}$/.test(String(op.id||''))||!['edit','delete','revert'].includes(op.action))throw new Error('Cambio de ingreso no válido.');
 const history=data.incomeHistory||[];
 const prior=history.find(row=>row.id===op.id);
 if(prior){
  if(JSON.stringify(prior.operation)!==JSON.stringify(op))throw new Error('El identificador corresponde a otro cambio.');
  return {changed:false};
 }
 const before=incomes.get(op.incomeId);
 if(before?.sourceDeliveryId||before?.sourceWarehouseMovementId)throw new Error('El ingreso está vinculado a un traslado. Registra su devolución desde Bodega.');
 if(!before||before.kind!=='income')throw new Error('Selecciona un ingreso registrado; los saldos de apertura se corrigen en Existencias.');
 if(op.baseRevision!==(before.revision||'original'))throw new Error('Este ingreso cambió en otro dispositivo. Sincroniza y revisa el registro.');
 const archivedBase=typeof historyPartBase_==='function'?historyPartBase_(data,{origen:before.origen,partId:before.partId}):null;
 const latest=(data.inventoryCounts||[]).filter(row=>row.origin===before.origen&&row.status==='closed').sort((a,b)=>b.date.localeCompare(a.date))[0]||(archivedBase?.cutDate?{date:archivedBase.cutDate,closedAt:archivedBase.cutAt}:null);
 if(latest&&!productionAfterClose_(before,latest.date,latest.closedAt))throw new Error('Este ingreso pertenece a un inventario cerrado y no se puede modificar.');
 let values,original;
 if(op.action==='revert'){
  original=history.find(row=>row.id===op.historyId&&row.incomeId===before.id&&row.action!=='revert');
  if(!original||original.revertedBy||before.revision!==original.id)throw new Error('Solo se puede revertir el cambio vigente de este ingreso.');
  if(Date.now()-Date.parse(original.at)>30*86400000)throw new Error('El plazo de 30 días para revertir este cambio terminó.');
  values={cantidad:original.before.cantidad,fechaISO:original.before.fechaISO,deleted:Boolean(original.before.deleted)};
 }else{
  if(before.deleted)throw new Error('El ingreso está eliminado. Usa Revertir para recuperarlo.');
  values=op.action==='delete'?{cantidad:before.cantidad,fechaISO:before.fechaISO,deleted:true}:{cantidad:op.cantidad,fechaISO:op.fechaISO,deleted:false};
  if(!Number.isSafeInteger(values.cantidad)||values.cantidad<1||!productionDate_(values.fechaISO)||values.fechaISO>Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd'))throw new Error('Escribe una cantidad entera mayor que cero y una fecha válida hasta hoy.');
 }
 const after=Object.assign({},before,values,{revision:op.id,updatedAt:new Date().toISOString()});
 if(latest&&!productionAfterClose_(after,latest.date,latest.closedAt))throw new Error('La fecha corresponde a un inventario cerrado.');
 const entry={id:op.id,incomeId:before.id,action:op.action,at:after.updatedAt,before:Object.assign({},before),after:Object.assign({},after),operation:op};
 if(original)original.revertedBy=op.id;
 data.incomeHistory=[...history,entry];incomes.set(before.id,after);
 return {changed:true};
}

// Consulta de inventarios anteriores
function productionCount_(request,data,user){
 const counts=data.inventoryCounts||[],role=productionRole_(user.role);
 if(!['admin','assistant'].includes(role))throw new Error('Tu rol no permite consultar este inventario.');
 if(request.action==='history')return {
  history:counts.filter(row=>row.status==='closed').map(({id,origin,date})=>({id,origin,date})),
  report:counts.find(row=>row.status==='closed'&&row.id===request.id)||null};
 const current=counts.find(row=>row.id===request.id);
 if(current){
  if(request.action==='approve'&&current.status==='closed')return {count:current};
  if(request.action==='return'&&current.status==='returned'&&current.revision===request.revision&&current.note===String(request.note||'').trim())return {count:current};
  if(['save','submit'].includes(request.action)&&current.owner===user.document&&current.revision===request.revision)return {count:current};
 }
 throw new Error('Los inventarios y ajustes de saldo se registran en SK Web con un administrador.');
}

function productionAfterClose_(row,date,closedAt){
 return row.fechaISO>date||row.fechaISO===date&&(row.recordedAt||row.createdAt)>closedAt;
}

function productionDate_(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
function originalStamp_(value){
 const stamp=Date.parse(value);
 return Number.isFinite(stamp)?new Date(stamp).toISOString():'';
}
function warehouseOriginalStamp_(row){
 if(row.sourceCreatedAt||row.recordedAt)return originalStamp_(row.sourceCreatedAt||row.recordedAt);
 if(!row.requestSignature)return '';
 try{
  const request=JSON.parse(row.requestSignature);
  return request&&request.id===row.id?originalStamp_(request.createdAt):'';
 }catch(error){return '';}
}
function productionRecordedAt_(value){
 const stamp=Date.parse(value),now=Date.now();
 return Number.isFinite(stamp)&&stamp<=now?new Date(stamp).toISOString():new Date(now).toISOString();
}
function productionCatalog_(parts,criteria,origin){
 const normalize=value=>String(value??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,'');
 const key=normalize(origin),removed=criteria.filter(row=>row.deleted&&row.permanentSpareDeleted&&normalize(row.spareEquipment)===key);
 const catalog=new Map(parts.filter(row=>!row.deleted&&row.active!==false&&normalize(row.clase)+String(row.detalle??'').trim()===key&&!removed.some(item=>item.productionPartId===row.id))
  .map(row=>[row.id,{partId:row.id,name:row.nombre,aliases:[row.id]}]));
 for(const item of criteria.filter(row=>row.isYtSpare&&!row.deleted&&row.active!==false&&normalize(row.spareEquipment)===key)){
  const source=catalog.get(item.productionPartId),id=source?.partId||item.id;
  catalog.set(id,{partId:id,name:item.spareItemName||item.name,aliases:Array.from(new Set([...(source?.aliases||[id]),item.id]))});
 }
 for(const item of criteria){
  const source=catalog.get(item.productionPartId);
  if(source&&normalize(item.spareEquipment)===key&&!source.aliases.includes(item.id))source.aliases.push(item.id);
 }
 return catalog;
}

// Bodega de Producción
function productionRoles_(user){
 const valid=['admin','assistant','mechanic','warehouse'];
 const roles=Array.isArray(user?.roles)?user.roles:[user?.role||'assistant'];
 if(!roles.length||roles.some(role=>!valid.includes(role)))throw new Error('Selecciona un rol válido de Producción.');
 return [...new Set(roles)];
}
function productionPrimaryRole_(roles){return ['admin','assistant','mechanic','warehouse'].find(role=>roles.includes(role))}
function productionCan_(user,module){const roles=productionRoles_(user);return roles.includes('admin')||roles.includes('assistant')||roles.includes(module==='mechanic'?'mechanic':'warehouse')}
// Configuración de bodegas
const PROD_={id:'production',label:'Producción',get file(){return PRODUCTION_FILE},bridge:'SK_PRODUCTION_BRIDGE',revision:'productionMovementRevision',location:'Producción'};
const DESMIN_={id:'desmin',label:'DESMIN',file:'sk-web-desmin.json',bridge:'SK_DESMIN_BRIDGE',revision:'desminMovementRevision',location:'Bodega DESMIN'};
const OBRAS_={id:'obras',label:'Sostenimiento',file:'sk-web-obras.json',bridge:'SK_OBRAS_BRIDGE',revision:'obrasMovementRevision',location:'Bodega Sostenimiento'};
const SELECTIVOS_={id:'selectivos',label:'Selectivos',file:'sk-web-selectivos.json',bridge:'SK_SELECTIVOS_BRIDGE',revision:'selectivosMovementRevision',location:'Bodega Selectivos'};
const SATELLITES_=[DESMIN_,OBRAS_,SELECTIVOS_];
function satelliteWarehouse_(scope){return SATELLITES_.find(target=>target.id===scope)||null}
function satelliteAt_(location){return SATELLITES_.find(target=>warehouseLocation_(location,target))}
function warehouseLocation_(location,target){return target===PROD_?productionWarehouseLocation_(location):cargoNorm_(warehouseReference_(location))===cargoNorm_(target.location)}
function productionWarehouseSettings_(target=PROD_){

 if(target!==PROD_)return {enabled:true,allowSpareDelivery:false,transferStartAt:''};
 const raw=typeof PropertiesService!=='undefined'?PropertiesService.getScriptProperties().getProperty('SK_PRODUCTION_WAREHOUSE'):null;
 return raw?JSON.parse(raw):{enabled:false,allowSpareDelivery:false,transferStartAt:''};
}
function productionWarehouseConfigure_(q){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const settings=productionWarehouseSettings_();
  if(typeof q.enabled==='boolean'){
   if(settings.enabled&&!q.enabled)throw new Error('La bodega ya está activa. Su historial debe conservarse.');
   if(q.enabled&&!settings.enabled){settings.enabled=true;settings.transferStartAt=new Date().toISOString();}
  }
  if(typeof q.allowSpareDelivery==='boolean')settings.allowSpareDelivery=q.allowSpareDelivery;
  PropertiesService.getScriptProperties().setProperty('SK_PRODUCTION_WAREHOUSE',JSON.stringify(settings));
  return json_({ok:true,warehouseV1:true,warehouseSettings:settings});
 }finally{lock.releaseLock()}
}
function productionDataFile_(target=PROD_){
 const files=DriveApp.getFilesByName(target.file),file=files.hasNext()?files.next():null;
 if(files.hasNext())throw new Error('Hay más de una base de '+target.label+'. Revisa Drive.');
 return file;
}
function adminProductionMovements_(q){
 const from=String(q.from||''),to=String(q.to||''),assetId=String(q.assetId||'');
 if((!assetId&&(!from||!to))||(from&&!productionDate_(from))||(to&&!productionDate_(to))||(from&&to&&from>to))
  throw new Error('Selecciona un rango de fechas válido.');
 const data=productionReadData_(productionDataFile_());
 const labels={income:'Ingreso',opening:'Apertura',initial:'Apertura',delivery:'Entrega',assignment:'Asignación',loan:'Préstamo',return:'Devolución',transfer_in:'Traslado recibido',transfer_out:'Traslado enviado',quantity_adjustment:'Ajuste'};
 const rows=[];
 for(const [series,defaultType] of [['warehouseMovements','Movimiento de bodega'],['incomes','Ingreso'],['consumptions','Consumo']]){
  for(const row of data[series]||[]){
   if(typeof row?.id!=='string'||!row.id.trim()||row.deleted||row.pending||row.syncRejected||row.syncError||row.bridgePending||
      [row.status,row.syncState].some(status=>status&&status!=='synced'))continue;
   if(series==='warehouseMovements'&&row.status!=='synced'&&row.syncState!=='synced')continue;
   if(series==='incomes'&&(row.sourceWarehouseMovementId||row.sourceDeliveryId))continue;
   if(series!=='warehouseMovements'&&!row.syncState&&!row.status&&
      (!row.partId||!Number.isFinite(row.cantidad)||!Number.isFinite(Date.parse(row.createdAt))||!row.registradoPor))continue;
   if(assetId&&row.assetId!==assetId&&row.equipmentAssetId!==assetId)continue;
   const timestamp=String(row.sourceCreatedAt||row.recordedAt||row.createdAt||'');
   const date=row.fechaISO||(Number.isFinite(Date.parse(timestamp))?Utilities.formatDate(new Date(timestamp),'America/Bogota','yyyy-MM-dd'):'');
   if(!date||(from&&date<from)||(to&&date>to))continue;
   rows.push({id:row.id,date,timestamp,type:row.equipmentAssetId?'Consumo de motosierra':labels[row.kind]||defaultType,
    item:row.itemName||row.nombreRepuesto||row.partId||row.itemId||'',
    assetId:row.assetId||row.equipmentAssetId||'',assetLabel:row.assetLabel||row.equipmentAssetLabel||row.maquina||'',
    person:row.responsableNombre||row.personName||row.recipientName||row.returnedByName||'',
    destination:row.destination||'',unit:row.unit||'unidades',
    operator:row.recordedByName||row.registradoPorNombre||row.registradoPor||'',
    quantity:row.quantity??row.cantidad??row.delta??null});
  }
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date)||b.timestamp.localeCompare(a.timestamp)||a.id.localeCompare(b.id));
 const offset=Math.max(0,Math.floor(Number(q.offset)||0)),limit=100;
 const page=rows.slice(offset,offset+limit);
 if(page.some(row=>row.assetId&&!row.assetLabel)){
  const centralId=findFile_();
  const assets=centralId?JSON.parse(DriveApp.getFileById(centralId).getBlob().getDataAsString('UTF-8')).assets||[]:[];
  const byId=new Map(assets.map(asset=>[asset.id,asset]));
  for(const row of page){
   if(!row.assetId||row.assetLabel)continue;
   const asset=byId.get(row.assetId);
   row.assetLabel=asset?[asset.clase,asset.modelo,asset.marcaActual||asset.marcaInterna||asset.nuevaMarca||asset.serial].filter(Boolean).join(' · '):row.assetId;
  }
 }
 return json_({ok:true,rows:page,more:rows.length>offset+limit});
}
function productionReadData_(file,target=PROD_){
 const data=file?JSON.parse(file.getBlob().getDataAsString('UTF-8')):{consumptions:[],incomes:[]};
 if(data.historyState&&typeof historyPartTotal_!=='function')throw new Error('Instala todos los archivos del servicio central antes de sincronizar.');
 if(!Array.isArray(data.consumptions)||data.incomes&&!Array.isArray(data.incomes))throw new Error('La base de '+target.label+' no es válida.');
 return data;
}
function productionSaveData_(file,data,target=PROD_){
 const body=JSON.stringify(data);
 return file?(file.setContent(body),file):DriveApp.createFile(target.file,body,MimeType.PLAIN_TEXT);
}
// Se invoca bajo el bloqueo de escritura de la central durante el cierre de una prueba.
function warehouseTestClosed_(central,id){
 return !!id&&(central.closedTestAssets||[]).some(entry=>entry.id===id);
}
function testWarehousePlans_(central,assetId){
 const asset=(central.assets||[]).find(row=>row.id===assetId);
 if(asset?.isTestAsset!==true)throw new Error('Se requiere un activo marcado como prueba desde su alta.');
 const marker=(central.closedTestAssets||[]).find(row=>row.id===assetId);
 const deliveries=new Set([...(marker?.movementIds?.blendingDeliveries||[]),
  ...(central.blendingDeliveries||[]).filter(row=>row.assetId===assetId).map(row=>row.id)]);
 const criteria=new Map((central.inventoryCriteria||[]).map(item=>[item.id,item]));
 const plans=[];
 for(const target of [PROD_,...SATELLITES_]){
  const version=typeof historyArchiveVersion_==='function'?historyArchiveVersion_(target.id):null;
  const file=productionDataFile_(target);
  if(!file){
   if(version)throw new Error('Falta la base operativa de '+target.label+' asociada a su archivo.');
   continue;
  }
  const book=productionReadData_(file,target),all=book.warehouseMovements||[];
  if(typeof historyArchiveVersion_!=='function'&&testAssetBookHasHistory_(book))throw new Error('Revisa los módulos de historial de '+target.label+' antes de cerrar la prueba.');
  if(version&&historySqlQuery_(target.id,{assetId,limit:1}).total)
   throw new Error('Hay movimientos archivados del activo en '+target.label+'. Revisa el histórico antes de cerrar.');
  const rows=all.filter(row=>row.assetId===assetId),ids=new Set(rows.map(row=>row.id));
  if(ids.size!==rows.length)throw new Error('Hay movimientos repetidos de prueba en '+target.label+'.');
  for(const row of rows){
   const item=criteria.get(row.itemId),receipt=book.historyReceipts?.warehouseMovements?.['$'+row.id];
   if(row.isTestAsset!==true||!row.id||row.quantity!==1||item?.isFixedAsset!==true||truthy_(item.isYtSpare)||
      row.target!=='warehouse'||row.bridgePending||row.status!=='synced'||receipt?.v||Number(receipt?.e||0)!==0)
    throw new Error('Hay un movimiento sin confirmar, sin identificar como prueba o con efecto de saldo en '+target.label+'.');
  }
  for(const row of all){
   if(ids.has(row.id))continue;
   if(ids.has(row.loanId)||deliveries.has(row.sourceDeliveryId)||deliveries.has(row.sourceLoanId)||row.newAsset?.id===assetId)
    throw new Error('Otro movimiento en '+target.label+' está vinculado a la prueba.');
  }
  if((book.consumptions||[]).some(row=>row.ytId===assetId||row.equipoId===assetId)||
     [...(book.consumptions||[]),...(book.incomes||[])].some(row=>row.assetId===assetId||ids.has(row.sourceWarehouseMovementId)||deliveries.has(row.sourceDeliveryId)))
   throw new Error('Hay movimientos de repuestos vinculados al activo en '+target.label+'.');
  if(rows.length)plans.push({target,file,book,rows});
 }
 return plans;
}
function applyTestWarehousePlan_(plan,assetId){
 const remove=new Set(plan.rows.map(row=>row.id));
 if(!remove.size)return;
 // Volver a leer evita escribir una copia vieja si se reintenta después de una interrupción.
 const book=productionReadData_(plan.file,plan.target),rows=book.warehouseMovements||[];
 const remaining=rows.filter(row=>!remove.has(row.id));
 if(remaining.length===rows.length)return;
 const expected=new Map(plan.rows.map(row=>[row.id,JSON.stringify(row)]));
 for(const row of rows)if(remove.has(row.id)&&(row.assetId!==assetId||row.isTestAsset!==true||JSON.stringify(row)!==expected.get(row.id)))
  throw new Error('Un movimiento de prueba cambió. Revisa el cierre de '+plan.target.label+'.');
 book.warehouseMovements=remaining;
 for(const id of remove)if(book.historyReceipts?.warehouseMovements)delete book.historyReceipts.warehouseMovements['$'+id];
 // El cliente reemplaza las filas hasta este corte, incluidas las que tenía de la prueba.
 book.warehouseRevision=(Number(book.warehouseRevision)||0)+1;
 book.warehouseCleanupRevision=book.warehouseRevision;
 book.updatedAt=nextRevision_(book.updatedAt);
 productionSaveData_(plan.file,book,plan.target);
}

function productionWarehouseAppend_(data,row){
 data.warehouseRevision=(Number(data.warehouseRevision)||0)+1;
 const saved={...row,revision:data.warehouseRevision};
 (data.warehouseMovements||(data.warehouseMovements=[])).push(saved);return saved;
}
function productionWarehouseEpp_(item){return truthy_(item?.isEpp??item?.esEpp??item?.esEPP??item?.CI_ES_EPP)}
function warehouseTransfersDisabled_(item){return ['false','no','0'].includes(cargoNorm_(String(item?.allowTransfer??'')))}
function productionWarehouseLocation_(location){
 const value=cargoNorm_(location);
 return ['produccion','inventario de produccion','bodega de produccion'].includes(value)||/^bodega de produccion\s*[-–—]?\s*(?:n\.?|nivel)\s*4$/.test(value);
}
// El catálogo y los saldos incluyen los criterios históricos. Esta regla se aplica al registrar operaciones nuevas.
const CRITERION_WAREHOUSES_={plaza:'Plaza Blending',production:'Producción',desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'};
function criterionWarehouseTypeAllows_(item,id){
 return Object.prototype.hasOwnProperty.call(CRITERION_WAREHOUSES_,id)&&
  (id==='plaza'||!productionWarehouseEpp_(item))&&
  (id==='plaza'||id==='production'||!truthy_(item?.isYtSpare));
}
function criterionWarehouseAllows_(item,id){
 return criterionWarehouseTypeAllows_(item,id)&&(!Object.prototype.hasOwnProperty.call(item||{},'allowedWarehouses')||
  Array.isArray(item.allowedWarehouses)&&item.allowedWarehouses.includes(id));
}
function requireCriterionWarehouse_(item,id){
 if(!criterionWarehouseAllows_(item,id))throw new Error('El criterio no permite movimientos en '+(CRITERION_WAREHOUSES_[id]||'esta bodega')+'. Revisa Bodegas en Criterios de inventario.');
}
function preserveCriterionWarehouses_(row,old,auth){
 if(!Object.prototype.hasOwnProperty.call(row,'allowedWarehouses')){
  if(old&&Object.prototype.hasOwnProperty.call(old,'allowedWarehouses'))row.allowedWarehouses=old.allowedWarehouses;
  return;
 }
 if(!Array.isArray(row.allowedWarehouses)||row.allowedWarehouses.some(id=>typeof id!=='string'||!Object.prototype.hasOwnProperty.call(CRITERION_WAREHOUSES_,id)))
  throw new Error('Selecciona bodegas válidas en Criterios de inventario.');
 const selected=Object.keys(CRITERION_WAREHOUSES_).filter(id=>row.allowedWarehouses.includes(id)&&criterionWarehouseTypeAllows_(row,id));
 if(JSON.stringify(old?.allowedWarehouses)!==JSON.stringify(selected)&&!inventoryMaster_(auth))
  throw new Error('Solo el administrador maestro puede modificar Bodegas en Criterios de inventario.');
 row.allowedWarehouses=selected;
}
function checkPlazaCriterionWarehouses_(row,name,...items){
 for(const criterion of new Set(items.filter(Boolean))){
  requireCriterionWarehouse_(criterion,'plaza');
  if(name==='blendingIncomes'&&(row.sourceWarehouseId||row.receivedFromProduction))
   requireCriterionWarehouse_(criterion,row.sourceWarehouseId||'production');
  if(name!=='blendingDeliveries')continue;
  const target=row.destinationWarehouseId||(!row.exitKind&&productionWarehouseDestination_(row)?PROD_.id:'');
  if(target)requireCriterionWarehouse_(criterion,target);
 }
}
function checkAdminCriterionWarehouses_(changes,cloud,criteria){
 const series=['incomes','consumptions','blendingIncomes','blendingDeliveries'];
 if(!series.some(name=>changes[name]?.length))return;
 const partCriteria=new Map();
 for(const criterion of criteria.values()){
  if(criterion.productionPartId&&!criterion.deleted&&criterion.active!==false){
   if(!partCriteria.has(criterion.productionPartId))partCriteria.set(criterion.productionPartId,[]);
   partCriteria.get(criterion.productionPartId).push(criterion);
  }
 }
 for(const name of series){
  if(!changes[name]?.length)continue;
  const existing=new Set((cloud[name]||[]).map(row=>row.id));
  for(const row of changes[name]){
   if(existing.has(row.id)||row.deleted)continue;
   const asset=row.assetId&&(cloud.assets||[]).find(entry=>entry.id===row.assetId);
   const items=new Set([criteria.get(row.itemId),criteria.get(row.partId),criteria.get(asset?.criteriaId),...(partCriteria.get(row.partId)||[])].filter(Boolean));
   if(name==='blendingDeliveries'&&row.movementType==='DEVOLUCIÓN'&&[...items].some(item=>!criterionWarehouseAllows_(item,'plaza'))){
    applyPlazaLoanReturn_({...row},asset&&{...asset},cloud.blendingDeliveries||[],cloud,{});
    continue;
   }
   for(const item of items)checkPlazaCriterionWarehouses_(row,name,item);
  }
 }
}
function warehouseAccepts_(item,target){
 return !productionWarehouseEpp_(item)&&(target===PROD_||(!truthy_(item.isYtSpare)&&item.recordType!=='formOptions'&&item.id!=='SYSTEM-FORM-OPTIONS-V1'));
}
function productionWarehouseDestination_(row,target=PROD_){
 if(target!==PROD_)return row.destinationWarehouseId===target.id&&row.exitKind==='warehouse'&&row.deliveryType==='TRASLADO A BODEGAS';
 return row.destinationWarehouseId==='production'||(!row.destinationWarehouseId&&productionWarehouseLocation_(row.destination));
}
function productionSpare_(item,central){
 if(!truthy_(item?.isYtSpare))return null;
 for(const origin of ['YT28','YT29','Columna28','Columna29']){
  for(const part of productionCatalog_(central.parts||[],central.inventoryCriteria||[],origin).values())
   if(part.aliases.includes(item.id)||part.aliases.includes(item.productionPartId))return {partId:part.partId,origen:origin};
 }
 throw new Error('El repuesto no tiene inventario de origen configurado.');
}
function productionImportPlaza_(data,central,target=PROD_){
 const settings=productionWarehouseSettings_(target);if(!settings.enabled)return false;
 const existing=new Set((data.warehouseMovements||[]).map(row=>row.id));
 const criteria=new Map((central.inventoryCriteria||[]).map(row=>[row.id,row]));let changed=false;
 const testIds=new Set((central.assets||[]).filter(asset=>asset.isTestAsset===true).map(asset=>asset.id));
 const closedIds=new Set((central.closedTestAssets||[]).map(asset=>asset.id));
 for(const source of central.blendingDeliveries||[]){
  if(closedIds.has(source.assetId))continue;
  // Respetar la fecha de activación.
  if(source.deleted||source.reversed||source.reversado||source.reversalOf||source.movementType==='DEVOLUCIÓN'||source.movementType==='REVERSIÓN'||!productionWarehouseDestination_(source,target)||String(source.createdAt||'')<settings.transferStartAt)continue;
  const id='plaza-'+source.id;if(existing.has(id)||typeof historyReceipt_==='function'&&historyReceipt_(data,'warehouseMovements',id)?.v)continue;
  const item=criteria.get(source.itemId);if(!item||!warehouseAccepts_(item,target)||!Number.isFinite(Number(source.quantity))||Number(source.quantity)<=0)continue;
  const test=testIds.has(source.assetId);
  if(test&&(item.isFixedAsset!==true||truthy_(item.isYtSpare)||Number(source.quantity)!==1))throw new Error('El traslado de prueba debe identificar un solo activo fijo.');
  const spare=target!==PROD_?null:productionSpare_(item,central),now=new Date().toISOString();
  const origin=target!==PROD_?{assetLabel:source.assetLabel||'',unit:item.unit||'Unidad',destination:target.location,
   recordedBy:source.operatorDocument||'',recordedByName:source.operatorName||'Plaza Blending',
   shiftKeeperId:source.shiftKeeperId||'',shiftKeeperName:source.shiftKeeperName||'',notes:source.notes||''}:{};
  const event=productionWarehouseAppend_(data,{id,kind:'transfer_in',itemId:item.id,itemName:item.name,quantity:Number(source.quantity),delta:test?0:Number(source.quantity),assetId:source.assetId||'',sourceDeliveryId:source.id,sourceLoan:cargoNorm_(source.deliveryType)==='prestamo',source:'plaza',...(test?{isTestAsset:true}:{}),...origin,target:spare?'mechanics':'warehouse',createdAt:now,fechaISO:Utilities.formatDate(target!==PROD_&&Number.isFinite(Date.parse(source.createdAt))?new Date(source.createdAt):new Date(),'America/Bogota','yyyy-MM-dd'),sourceCreatedAt:source.createdAt,personName:source.recipientName||'',status:'synced'});
  if(event.assetId&&source.destinationWarehouseId===target.id)Object.assign(event,warehouseCustody_(target));
  if(spare)(data.incomes||(data.incomes=[])).push({id,kind:'income',...spare,cantidad:event.quantity,fechaISO:Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd'),createdAt:now,recordedAt:now,sourceCreatedAt:source.createdAt,sourceDeliveryId:source.id,registradoPorNombre:'Traslado desde Plaza Blending'});
  existing.add(id);changed=true;
 }
 return changed;
}
function productionTransferImported_(sourceId,target=PROD_){
 if(!productionWarehouseSettings_(target).enabled)return false;
 const file=productionDataFile_(target);if(!file)return false;
 const book=productionReadData_(file,target);return (book.warehouseMovements||[]).some(row=>row.sourceDeliveryId===sourceId&&row.status!=='rejected')||typeof historyReceipt_==='function'&&!!historyReceipt_(book,'warehouseMovements','plaza-'+sourceId)?.v;
}
function productionSpareBalance_(data,spare,central){
 const today=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd'),catalog=productionCatalog_(central.parts||[],central.inventoryCriteria||[],spare.origen);
 const part=[...catalog.values()].find(row=>row.aliases.includes(spare.partId));if(!part)return 0;
 const ids=new Set(part.aliases),closed=(data.inventoryCounts||[]).filter(row=>row.status==='closed'&&row.origin===spare.origen&&row.date<=today).sort((a,b)=>b.date.localeCompare(a.date)||String(b.closedAt||'').localeCompare(String(a.closedAt||'')))[0];
 const opening=closed?.rows.find(row=>(row.aliases||[row.partId]).some(id=>ids.has(id)));
 const historyRows=series=>(data[series]||[]).filter(row=>row.origen===spare.origen&&ids.has(row.partId));
 if(typeof historyPartTotal_==='function'){const total=historyPartTotal_(data,spare,historyRows('incomes'),historyRows('consumptions'));if(total!==null)return total;}
 const matches=row=>!row.deleted&&row.origen===spare.origen&&ids.has(row.partId)&&row.fechaISO<=today;
 return productionPartBalance_(opening,closed,(data.incomes||[]).filter(matches),(data.consumptions||[]).filter(matches));
}
function productionPartBalance_(opening,closed,incomes,consumptions){
 const initial=incomes.filter(row=>row.kind==='initial').at(-1);
 let total=opening?.physical??initial?.cantidad??0;
 const includes=row=>opening?productionAfterClose_(row,closed.date,closed.closedAt):!initial?.openingFromDate||row.fechaISO>=initial.fechaISO;
 for(const row of incomes)if(includes(row)){if(['income','warehouse-return'].includes(row.kind))total+=row.cantidad;else if(row.kind==='warehouse-out')total-=row.cantidad;}
 for(const row of consumptions)if(includes(row))total-=row.cantidad;
 return total;
}

// Saldos de repuestos
function productionPartBalancesByCriterion_(data,central){
 const today=Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd');
 const byOrigin=new Map(),byCriterion=new Map(),criteria=central.inventoryCriteria||[];
 let catalogOrder=0;
 for(const origin of ['YT28','YT29','Columna28','Columna29']){
  const catalog=productionCatalog_(central.parts||[],criteria,origin),byAlias=new Map();
  const closed=(data.inventoryCounts||[]).filter(row=>row.status==='closed'&&row.origin===origin&&row.date<=today)
   .sort((a,b)=>b.date.localeCompare(a.date)||String(b.closedAt||'').localeCompare(String(a.closedAt||'')))[0];
  for(const part of catalog.values()){
   const group={closed,origin,part,incomes:[],consumptions:[],order:catalogOrder++};
   for(const id of part.aliases){
    if(!byAlias.has(id))byAlias.set(id,group);
    if(!byCriterion.has(id))byCriterion.set(id,group);
   }
  }
  for(const row of closed?.rows||[]){
   for(const id of row.aliases||[row.partId]){
    const group=byAlias.get(id);if(group&&!group.opening)group.opening=row;
   }
  }
  byOrigin.set(origin,byAlias);
 }
 for(const table of ['incomes','consumptions']){
  for(const row of data[table]||[]){
   if(!data.historySpareBase&&(row.deleted||!(row.fechaISO<=today)))continue;
   byOrigin.get(row.origen)?.get(row.partId)?.[table].push(row);
  }
 }
 for(const group of new Set(byCriterion.values())){
  const quantity=typeof historyPartTotal_==='function'?historyPartTotal_(data,{origen:group.origin,partId:group.part.partId},group.incomes,group.consumptions):null;
  if(quantity!==null){group.quantity=quantity;continue;}
  const matches=row=>!row.deleted&&row.fechaISO<=today;
  group.quantity=productionPartBalance_(group.opening,group.closed,group.incomes.filter(matches),group.consumptions.filter(matches));
 }
 return byCriterion;
}
function adminProductionBalances_(central,versions,target=PROD_){
 const known=new Map(versions),enabled=productionWarehouseSettings_(target).enabled===true;
 const sampledAt=new Date().toISOString(),rows=[];let count=0;
 if(enabled){
  const file=productionDataFile_(target),book=productionReadData_(file,target);
  if(productionImportPlaza_(book,central,target))productionSaveData_(file,book,target);
  const warehouse=new Map(Object.entries(book.historyWarehouseBase||{}).map(([id,quantity])=>[id.slice(1),{quantity,revision:book.historyState?.warehouseBaseRevision||0}])),parts=target===PROD_?productionPartBalancesByCriterion_(book,central):null;
  for(const movement of book.warehouseMovements||[]){
   if(movement.status==='rejected')continue;
   const previous=warehouse.get(movement.itemId);
   warehouse.set(movement.itemId,{quantity:(previous?.quantity||0)+(typeof historyWarehouseEffect_==='function'?historyWarehouseEffect_(book,movement):Number(movement.delta||0)),revision:movement.revision||previous?.revision||0});
  }
  for(const item of central.inventoryCriteria||[]){
   if(!item.id||item.deleted||item.active===false||item.recordType==='formOptions'||item.id==='SYSTEM-FORM-OPTIONS-V1'||
      !warehouseAccepts_(item,target)||truthy_(item.isFixedAsset??item.esActivoFijo??item.fixedAsset??item.CI_ES_A_FIJO))continue;
   const movement=warehouse.get(item.id);
   let quantity;
   if(target===PROD_&&truthy_(item.isYtSpare)){
    // Compatibilidad de identificadores de repuestos.
    const own=parts.get(item.id),legacy=parts.get(item.productionPartId);
    const part=own&&legacy?(own.order<legacy.order?own:legacy):(own||legacy);
    if(!part)continue;
    quantity=part.quantity;
   }else{
    if(!movement)continue;
    quantity=movement.quantity;
   }
   count++;
   const revision=String(movement?.revision||0)+'|'+quantity;
   if(known.get(item.id)!==revision)rows.push({itemId:item.id,quantity,updatedAt:revision});
   known.delete(item.id);
  }
 }
 return {protocol:target.id+'-balances-v1',enabled,sampledAt,count,rows,removed:Array.from(known.keys())};
}

function productionWarehouseBalance_(data,item,central,target=PROD_){
 const spare=target!==PROD_?null:productionSpare_(item,central);if(spare)return productionSpareBalance_(data,spare,central);
 return (typeof historyWarehouseValue_==='function'?historyWarehouseValue_(data,item.id):0)+(data.warehouseMovements||[]).filter(row=>row.itemId===item.id).reduce((n,row)=>n+(typeof historyWarehouseEffect_==='function'?historyWarehouseEffect_(data,row):row.status==='rejected'?0:Number(row.delta||0)),0);
}
// La consulta global no constituye una existencia ni autoriza una salida.
function warehouseAssetServerFields_(asset,stored){
 const copy={...asset};
 for(const key of ['warehouseReceipt','warehouseLastMovement','requiresWarehouseIncome','warehouseIncomeRequiredAt','warehouseIncomeReason','warehouseRequiresPlazaReturn','repairStartedAt'])delete copy[key];
 for(const key of ['warehouseReceipt','warehouseLastMovement'])if(stored?.[key])copy[key]=JSON.parse(JSON.stringify(stored[key]));
 return copy;
}
function warehouseAssetIngressPolicy_(central,book={},target=null){
 const incidents=new Map(),arrivals=new Map(),localArrivals=new Map(),plazaArrivals=new Map(),mineExits=new Map(),repairs=new Map(),warehouseId=target?.id||'plaza';
 const valid=row=>row&&!row.deleted&&!row.reversed&&!row.reversado&&!row.reversedAt&&!row.reversalOf&&!row.historyOnly&&!row.syncRejected&&!row.syncError&&row.status!=='rejected'&&row.movementType!=='REVERSIÓN';
 const put=(map,id,stamp)=>{if(!id)return;const at=Date.parse(stamp)||0;if(!map.has(id)||at>map.get(id))map.set(id,at)};
 const report=(id,stamp,reason)=>{if(!id||!reason)return;const at=Date.parse(stamp)||0;if(!incidents.has(id)||at>=incidents.get(id).at)incidents.set(id,{at,reason})};
 const repairEvent=(id,stamp,state)=>{const at=Date.parse(stamp)||0;if(!id||!at||!state)return;if(!repairs.has(id))repairs.set(id,[]);repairs.get(id).push({at,repair:cargoNorm_(state)==='en reparacion'})};
 const noveltyTime=row=>row.fechaNovedad?row.fechaNovedad+'T'+(/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(String(row.horaNovedad||''))?row.horaNovedad:String(row.horaNovedad||'00:00').slice(0,5)+':00')+'-05:00':row.createdAt||'';
 const incident=(state,description,location='')=>{
  const status=cargoNorm_(state),notice=cargoNorm_(description),place=cargoNorm_(location);
  if([status,notice,place].some(value=>/^(?:extravio|extraviad[oa](?:\/[oa])?)$/.test(value))||!/^(?:ingreso|llegada|devolucion|reintegro)\b/.test(notice)&&/\brecuperad[oa](?:s)?\b.*\bextravio\b/.test(notice))return 'loss';
  return status==='en reparacion'||!/^(?:ingreso|llegada|devolucion|reintegro)\b/.test(notice)&&/\brepar(?:acion|ad[oa](?:s)?)\b/.test(notice)?'repair':'';
 };
 for(const row of central.novelties||[])if(valid(row)){
  const at=noveltyTime(row);report(row.assetId,at,incident(row.estado,row.descripcion,row.ubicacion)||incident(row.assetBefore?.estado,'',row.assetBefore?.ubicacion));
  if(cargoNorm_(row.estado)==='en reparacion')repairEvent(row.assetId,at,row.estado);
 }
 for(const row of central.blendingIncomes||[])if(valid(row)){
  put(plazaArrivals,row.assetId,row.createdAt);
  if(warehouseId==='plaza')put(arrivals,row.assetId,row.createdAt);
  const state=row.paraReparacion===true||cargoNorm_(row.incomeType)==='reparacion'?'En reparación':row.receivedState;
  if(state==='En reparación')report(row.assetId,row.createdAt,'repair');
  repairEvent(row.assetId,row.createdAt,state);
 }
 for(const row of central.blendingDeliveries||[])if(valid(row)){
  if(row.exitKind==='mine'){
   const reason=cargoNorm_(row.deliveryType)==='salida a reparacion'?'repair':'external';
   report(row.assetId,row.createdAt,reason);put(mineExits,row.assetId,row.createdAt);
   if(reason==='repair')repairEvent(row.assetId,row.createdAt,'En reparación');
  }
  if(row.movementType==='DEVOLUCIÓN'){
   put(plazaArrivals,row.assetId,row.returnedAt||row.createdAt);
   if(warehouseId==='plaza')put(arrivals,row.assetId,row.returnedAt||row.createdAt);
  }
  if(target&&productionWarehouseDestination_(row,target))put(arrivals,row.assetId,row.createdAt);
 }
 for(const row of book.warehouseMovements||[])if(valid(row)&&row.assetId){
  const at=warehouseOriginalStamp_(row)||row.createdAt;
  if(row.kind==='transfer_in')put(arrivals,row.assetId,at);
  if(['income','return'].includes(row.kind))put(localArrivals,row.assetId,at);
  if(row.kind==='income'&&row.assetStatus==='En reparación'){report(row.assetId,at,'repair');repairEvent(row.assetId,at,'En reparación');}
  else if(row.kind==='income'&&row.receivedState)repairEvent(row.assetId,at,row.receivedState);
 }
 return asset=>{
  let known=incidents.get(asset.id),received=arrivals.get(asset.id)||0;
  const reason=incident(asset.estado,asset.descripcionNovedad,asset.ubicacion),profileAt=Date.parse(noveltyTime({...asset,createdAt:''}))||0;
  if(reason&&(!known||profileAt>=known.at))known={at:profileAt,reason};
  if(target&&known?.reason==='loss')received=Math.max(received,localArrivals.get(asset.id)||0);
  if(asset.warehouseReceipt?.warehouseId===warehouseId&&(!target||known?.reason==='loss'||!known))received=Math.max(received,Date.parse(asset.warehouseReceipt.at)||0);
  const outside=mineExits.get(asset.id)||0,plazaReceipt=Math.max(plazaArrivals.get(asset.id)||0,asset.warehouseReceipt?.warehouseId==='plaza'?Date.parse(asset.warehouseReceipt.at)||0:0);
  const warehouseRequiresPlazaReturn=!!target&&outside>plazaReceipt&&outside>=received;
  if(warehouseRequiresPlazaReturn){
   known={at:Math.max(known?.at||0,outside),reason:known?.reason==='repair'?'repair':'external'};
  }
  const required=!!known&&received<=known.at;
  const events=(repairs.get(asset.id)||[]).slice();
  if(reason==='repair'&&profileAt&&cargoNorm_(asset.estado)==='en reparacion')events.push({at:profileAt,repair:true});
  if(asset.warehouseReceipt?.state&&asset.warehouseReceipt.state!=='En reparación')events.push({at:Date.parse(asset.warehouseReceipt.at)||0,repair:false});
  let started=0;
  for(const event of events.sort((a,b)=>a.at-b.at))started=event.repair?(started||event.at):0;
  return {requiresWarehouseIncome:required,warehouseIncomeRequiredAt:known?.at?new Date(known.at).toISOString():'',warehouseIncomeReason:required?known.reason:'',warehouseRequiresPlazaReturn,repairStartedAt:(cargoNorm_(asset.estado)==='en reparacion'||required&&known.reason==='repair')&&started?new Date(started).toISOString():''};
 };
}
// Solo se proyectan los datos de la ficha y el reporte vigente. No se envía el historial a la bodega.
function assetReportLookup_(central){
 const events=ASSET_OPERATION_RULES_.timeline({novelties:central.novelties,blendingIncomes:central.blendingIncomes,
  blendingDeliveries:central.blendingDeliveries,lookupPerson:()=>null});
 return ASSET_OPERATION_RULES_.reportIndex(events);
}
function warehouseCustodyFields_(asset,report){
 const detail=report(asset);
 const out={areaInicial:initialCustodyArea_(asset),minaActual:asset.minaActual||'',areaActual:warehouseReference_(asset.areaActual)||'',
  ubicacion:warehouseReference_(detail.ubicacion||asset.ubicacion)||''};
 if(asset.observaciones)out.observaciones=asset.observaciones;
 if(detail.observacionesNovedad)out.observacionesNovedad=detail.observacionesNovedad;
 if(cargoNorm_(out.ubicacion)==='socavon'){
  const level=detail.nivel??asset.nivel,place=detail.corteLugar||asset.corteLugar;
  if(level!=null)out.nivel=level;
  if(place)out.corteLugar=place;
 }
 return out;
}
function warehouseAssetSizeFields_(asset){
 return Object.fromEntries(['tamano','tamaño','size','sizeInches','tamanoPulgadas','tamañoPulgadas','unidadTamano','unidadTamaño','tamanoUnidad','tamañoUnidad','sizeUnit'].filter(key=>asset[key]!=null&&['string','number'].includes(typeof asset[key])).map(key=>[key,asset[key]]));
}
function warehouseNewAssetSize_(input,item){
 if(input.tamano===undefined&&input.unidadTamano===undefined)return {};
 const grinder=/^pulidoras?\b/.test(cargoNorm_(item.name||item.CI_ELEMENTO));
 const configured=truthy_(item.usesSize??item.CI_USA_TAMANO);
 const unit=grinder?'in':item.unidadTamano??item.CI_UNIDAD_TAMANO;
 if(!grinder&&!configured)throw new Error('El criterio ya no solicita tamaño. Actualiza el catálogo y revisa el ingreso.');
 if(!['in','ft'].includes(unit)||input.unidadTamano!==unit)throw new Error('La unidad de tamaño del activo no coincide con su criterio. Actualiza el catálogo y revisa el ingreso.');
 const text=String(input.tamano??'').trim().replace(',','.');
 const value=Number(text);
 if(!/^\d*\.?\d+$/.test(text)||!['number','string'].includes(typeof input.tamano)||!Number.isFinite(value)||value<=0)throw new Error('Escribe un tamaño mayor que cero.');
 return {tamano:value,unidadTamano:unit};
}
function warehouseAssetDirectory_(central,assets,book={},target=null,report=assetReportLookup_(central)){
 const people=new Map((central.personal||[]).filter(Boolean).map(person=>[person.id,person]));
 const lastByAsset=new Map();for(const row of book.warehouseMovements||[])if(row.assetId&&row.status!=='rejected')lastByAsset.set(row.assetId,row);
 return assets.filter(asset=>asset&&!asset.deleted).map(asset=>{
  const location=cargoNorm_(warehouseReference_(asset.ubicacion));
  const issued=[PROD_,...SATELLITES_].some(warehouse=>location.startsWith(cargoNorm_(warehouse.label)+' · '));
  const marker=asset.warehouseLastMovement,proven=marker&&marker.location===asset.ubicacion;
  if(issued&&!proven){
   const row=lastByAsset.get(asset.id),known=target&&row&&row.createdAt===asset.updatedAt&&Number(asset[target.revision])===Number(row.revision);
   const receiver=known&&people.get(row.personId);
   asset={...asset,areaInicial:initialCustodyArea_(asset),asignadaId:known?row.personId||'':'',nombreResponsable:known?row.personName||'':'',documentoResponsable:known?row.personDocument||receiver?.documento||'':'',areaAsignada:known?receiver?.area||'':''};
  }
  const person=asset.asignadaId&&people.get(asset.asignadaId);
  return {id:asset.id,...(asset.isTestAsset===true?{isTestAsset:true}:{}),clase:asset.clase,numeroClase:asset.numeroClase||asset.numeroYT||'',serial:asset.serial||'',modelo:asset.modelo||'',...assetEquipmentDetails_(asset),...warehouseAssetSizeFields_(asset),
   marcaActual:asset.marcaActual||asset.nuevaMarca||'',marcaInterna:asset.marcaInterna||'',marcaAnterior:asset.marcaAnterior||asset.marcaPrevia||'',fabricante:asset.fabricante||asset.marcaComercial||'',
   mina:asset.mina||asset.minaOrigen||'',minaOrigen:asset.minaOrigen||'',...warehouseCustodyFields_(asset,report),areaAsignada:asset.areaAsignada||person?.area||'',estado:asset.estado||'',
   nombreResponsable:asset.nombreResponsable||person?.nombre||'',documentoResponsable:asset.documentoResponsable||person?.documento||'',
   requiresWarehouseIncome:asset.requiresWarehouseIncome===true,warehouseIncomeRequiredAt:asset.warehouseIncomeRequiredAt||'',warehouseIncomeReason:asset.warehouseIncomeReason||'',warehouseRequiresPlazaReturn:asset.warehouseRequiresPlazaReturn===true,repairStartedAt:asset.repairStartedAt||'',updatedAt:asset.updatedAt||''};
 });
}
function productionWarehouseRetired_(asset){return ASSET_OPERATION_RULES_.isRetired(asset);}
function productionWarehouseLost_(asset){return !productionWarehouseRetired_(asset)&&[asset.estado,asset.ubicacion,asset.descripcionNovedad].some(value=>/^(?:extravio|extraviad[oa](?:\/[oa])?)$/.test(cargoNorm_(value)))}
function productionWarehouseHoldsAsset_(asset,last,target=PROD_,allowRetired=false){
 if(asset.deleted||!allowRetired&&productionWarehouseRetired_(asset)||productionWarehouseLost_(asset))return false;
 if(last?.bridgePending)return last.isTestAsset===true?['income','return','transfer_in'].includes(last.kind):last.delta>0;
 if(last?.kind==='loan')return false;
 return warehouseLocation_(asset.ubicacion,target);
}
function productionWarehouseCanIssue_(asset,state,allowRetired=false){
 const status=cargoNorm_(state);
 if(allowRetired&&productionWarehouseRetired_(asset)){
  return !asset.requiresWarehouseIncome&&ASSET_OPERATION_RULES_.operationStatus(asset,true)==='Sí';
 }
 return !asset.requiresWarehouseIncome&&!productionWarehouseLost_(asset)&&!['no','false','0'].includes(cargoNorm_(String(asset.disponibleEntrega??'')))&&
  (!status||/^operativ[oa](?:\/[oa])?$/.test(status)||status==='apto segun inspeccion');
}
function chainsawChain_(item){
 if(!item)return false;
 const names=[item.name||item.nombre||item.element||item.elemento||item.CI_ELEMENTO||item.ciElemento||item.itemName,
  item.secondaryName||item.nombreSecundario||item.CI_NOMBRE_SECUNDARIO||item.CI_ALIAS_SECUNDARIO||item.aliasSecundario,
  item.tertiaryName||item.nombreTerciario||item.CI_NOMBRE_TERCIARIO||item.CI_ALIAS_TERCIARIO||item.aliasTerciario,
  item.CI_ALIAS_SECUNDARIO,item.CI_ALIAS_TERCIARIO];
 return names.some(name=>{
  const value=cargoNorm_(String(name||'').normalize('NFKD').replace(/⁄/g,'/'));
  if(!/^(?:cadenas?|moto\s*sierras?)\b/.test(value))return false;
  return /\bcadenas?\b/.test(value)&&/\b3\s*\/\s*8\b/.test(value)&&/\bmoto\s*sierras?\b/.test(value);
 });
}
function chainsawConsumptionEquipment_(central,item,request){
 const chain=chainsawChain_(item);
 if(chain&&request.kind==='loan')throw new Error('La cadena se registra por Entregas como consumo de una motosierra.');
 if(!chain||request.kind!=='delivery'){
  if(request.equipmentAssetId)throw new Error('El equipo de consumo solo corresponde a una entrega de cadena para motosierra.');
  return null;
 }
 const asset=(central.assets||[]).find(row=>row.id===request.equipmentAssetId&&!row.deleted);
 if(!asset||!/^moto\s*sierras?$/.test(cargoNorm_(asset.clase))||asset.isTestAsset===true||warehouseTestClosed_(central,asset.id))
  throw new Error('Selecciona la motosierra registrada para la que va la cadena.');
 const profile=ASSET_OPERATION_RULES_.lossProfiles(central,[asset])[0];
 if(productionWarehouseRetired_(profile)||productionWarehouseLost_(profile))throw new Error('La motosierra seleccionada está dada de baja o extraviada.');
 return asset;
}
function productionWarehouseApply_(data,central,request,user,actor,withShift,target=PROD_){
 if(!/^[-a-zA-Z0-9]{16,100}$/.test(String(request.id||'')))throw new Error('Identificador no válido.');
 if(warehouseTestClosed_(central,request.assetId)||warehouseTestClosed_(central,request.newAsset?.id))throw new Error('Este activo de prueba ya fue cerrado.');
 const original=(data.warehouseMovements||[]).find(row=>row.id===request.id);
 if(original){
  if(original.requestSignature!==JSON.stringify(request))throw new Error('El identificador ya corresponde a otro movimiento.');
  return {row:original,duplicate:true};
 }
 RECORD_TEXT_RULES_.check(request);
 const settings=productionWarehouseSettings_(target);if(!settings.enabled)throw new Error('La bodega aún no está activada desde SK Web Admin.');
 if(request.kind==='opening')throw new Error('Los inventarios y ajustes de saldo se registran en SK Web con un administrador.');
 const allowed=['income','delivery','loan','return','transfer_out'];if(!allowed.includes(request.kind))throw new Error('Movimiento no válido.');
 const roles=productionRoles_(user),automatic=roles.includes('warehouse');
 if(withShift&&String(request.recordedBy||'')!==String(user.document))throw new Error('El movimiento pertenece a otra sesión.');
 const keeper=automatic?actor:(central.personal||[]).find(p=>p.id===request.shiftKeeperId&&!p.deleted&&p.active!==false);
 // Compatibilidad de movimientos sin turno.
 const legacyAdmin=!withShift&&roles.includes('admin');
 if(!legacyAdmin&&!keeper||withShift&&keeper?.id!==request.shiftKeeperId)throw new Error('Selecciona un bodeguero de turno válido.');
 const item=(central.inventoryCriteria||[]).find(row=>row.id===request.itemId&&!row.deleted&&row.active!==false);
 if(!item)throw new Error('Elemento no disponible en Criterios de inventario.');
 if(target!==PROD_&&!warehouseAccepts_(item,target))throw new Error(target.label+' no maneja EPP ni repuestos de Mecánica.');
 if(productionWarehouseEpp_(item))throw new Error('Los elementos EPP se administran en Plaza Blending y no están habilitados en Producción.');
 const equipment=chainsawConsumptionEquipment_(central,item,request);
 const spare=target!==PROD_?null:productionSpare_(item,central),fixed=item.isFixedAsset===true,quantity=Number(request.quantity),outgoing=['delivery','loan','transfer_out'].includes(request.kind);
 if(!Number.isFinite(quantity)||(!item.fractionable&&!fixed&&!spare&&!Number.isInteger(quantity))||quantity<0.000001||quantity>1000000000||fixed&&quantity!==1||spare&&!Number.isSafeInteger(quantity))throw new Error('Cantidad no válida.');
 if(spare&&outgoing&&!settings.allowSpareDelivery)throw new Error('El administrador no ha habilitado la entrega de repuestos desde Bodega.');
 if(request.kind==='loan'&&!item.allowLoan)throw new Error('El criterio no permite préstamos.');
 const person=(central.personal||[]).find(row=>row.id===request.personId&&!row.deleted&&row.active!==false);
 if(!person)throw new Error('Selecciona el funcionario que entrega o recibe.');
 const date=String(request.fechaISO||'');
 if(!productionDate_(date)||date>Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd'))throw new Error('Fecha no válida.');
 const horaRegistro=target.id==='obras'&&request.kind==='delivery'?request.horaRegistro:undefined;
 if(horaRegistro!==undefined&&(typeof horaRegistro!=='string'||horaRegistro.length!==8||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(horaRegistro)))throw new Error('Escribe una hora válida en formato HH:mm:ss.');
 if(spare){const base=typeof historyPartBase_==='function'?historyPartBase_(data,spare):null;const closed=(data.inventoryCounts||[]).filter(row=>row.status==='closed'&&row.origin===spare.origen).sort((a,b)=>b.date.localeCompare(a.date))[0]||(base?.cutDate?{date:base.cutDate}:null);if(closed&&date<closed.date)throw new Error('La fecha corresponde a un inventario de repuestos cerrado.');}
 let newAsset=null;
 if(request.newAsset){
  if(!fixed||request.kind!=='income')throw new Error('Solo se registran activos nuevos desde Ingresos.');
  const input=request.newAsset;
  if(!/^[-a-zA-Z0-9]{16,100}$/.test(String(input.id||'')))throw new Error('Identificador del activo no válido.');
  if((central.assets||[]).some(row=>row.id===input.id))throw new Error('El activo ya existe. Selecciónalo como registrado.');
  newAsset={id:input.id,clase:item.name,...warehouseNewAssetSize_(input,item),serial:String(input.serial||'').trim().slice(0,160),modelo:String(input.modelo||'').trim().slice(0,100),marcaComercial:String(input.marcaComercial||'').trim().slice(0,100),marcaAnterior:String(input.marcaAnterior||'').trim().slice(0,100),numeroClase:String(input.numeroClase||'').trim().slice(0,30),minaOrigen:String(input.minaOrigen||'Sandra K').trim().slice(0,100),longitud:String(input.longitud||'').trim().slice(0,40),estado:request.incomeType==='REPARACIÓN'?'En reparación':'Operativo/a',ubicacion:target.location,createdAt:originalStamp_(request.createdAt),syncedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),syncState:'synced'};
  newAsset.mina=newAsset.minaOrigen;newAsset.criteriaId=item.id;newAsset.largo=newAsset.longitud;newAsset.fabricante=newAsset.marcaComercial;
  for(const [flag,field,label] of [['usesLength','largo','largo'],['usesModel','modelo','modelo'],['usesManufacturer','fabricante','fabricante']])if(truthy_(item[flag])&&!newAsset[field])throw new Error('Falta '+label+' del activo.');
  if(input.areaInicial)newAsset.areaInicial=input.areaInicial;
  if(repairIncomeClass_(newAsset.clase)){newAsset.tipoIngresoInicial=request.incomeType==='REPARACIÓN'?'REPARACIÓN':'TRASLADO';newAsset.incomeMarking=true;}
  preparePlazaIncomeAsset_(newAsset,target);
  if(usesAutomaticAssetMark_(newAsset)){newAsset.markingPolicy='letters-v1';newAsset.markStatus='pending';}
  const peers=[...(central.assets||[]),...(data.warehouseMovements||[]).filter(row=>row.newAsset).map(row=>row.newAsset)];
  if(automaticClassNumberEligible_(newAsset.clase)){newAsset.classNumberPolicy='auto-v1';newAsset.numeroClase=automaticClassNumber_(peers,newAsset);}
  if(!newAsset.numeroClase)throw new Error('Falta el número de clase del activo.');
  if(peers.some(row=>!row.deleted&&cargoNorm_(row.clase)===cargoNorm_(newAsset.clase)&&ownerMine(row)===ownerMine(newAsset)&&String(row.numeroClase||row.numeroYT||'')===newAsset.numeroClase))throw new Error('El número de clase ya pertenece a otro activo.');
  newAsset.numeroYT=newAsset.numeroClase;validateAssetSerials_(peers,[newAsset],central.inventoryCriteria||[]);
 }
 const rules=createAssetHistory();
 let asset=fixed?(newAsset||(central.assets||[]).find(row=>row.id===request.assetId&&!row.deleted)||(data.warehouseMovements||[]).find(row=>row.bridgePending&&row.newAsset&&row.assetId===request.assetId)?.newAsset):null;
 if(fixed&&(!asset||cargoNorm_(asset.clase)!==cargoNorm_(item.name)))throw new Error('Selecciona un activo registrado de esta clase.');
 if(!fixed&&request.assetId&&(central.assets||[]).some(row=>row.id===request.assetId&&row.isTestAsset===true))throw new Error('El elemento común no admite un identificador de activo fijo.');
 const test=asset?.isTestAsset===true;
 if(test&&spare)throw new Error('El activo de prueba no admite consumos de repuestos.');
 if(asset)asset=rules.lossProfiles(central,[asset])[0];
 requireAssetOperation_(asset,user);
 const last=asset&&(data.warehouseMovements||[]).filter(row=>row.assetId===asset.id&&row.status!=='rejected').at(-1);
 if(asset&&last?.bridgePending){
  asset={...asset,...last.assetProfile,estado:last.assetStatus||asset.estado,ubicacion:last.assetLocation||asset.ubicacion};
  requireAssetOperation_(asset,user);
 }
 if(asset)asset={...asset,...warehouseAssetIngressPolicy_(central,data,target)(asset)};
 const allowRetired=isAssetMaster_(user);
 const available=asset&&productionWarehouseHoldsAsset_(asset,last,target,allowRetired);
 const assetState=asset?.estado;
 const nonOperational=asset&&(cargoNorm_(assetState)==='en reparacion'||rules.damaged(asset));
 if(outgoing&&fixed&&!available)throw new Error('El activo no está disponible en Bodega de '+target.label+'.');
 if(asset&&['delivery','loan'].includes(request.kind)&&!productionWarehouseCanIssue_(asset,assetState,allowRetired))throw new Error('El activo no está habilitado para entrega o préstamo.');
 if(asset&&request.kind==='transfer_out'&&asset.requiresWarehouseIncome&&!nonOperational)throw new Error('Registra el ingreso del activo reparado o recuperado antes de enviarlo a Plaza.');
 const receivingState=request.kind==='income'?(request.receivedState===undefined&&request.incomeType==='REPARACIÓN'?'En reparación':request.receivedState):undefined;
 if(receivingState!==undefined&&(!asset||!['Operativo/a','Averiado/a','En reparación'].includes(receivingState)))throw new Error('Selecciona un estado válido al ingresar el activo.');
 if(receivingState!==undefined&&request.incomeType==='REPARACIÓN'&&receivingState!=='En reparación')throw new Error('El ingreso para reparación debe conservar el estado En reparación.');
 const recovering=asset&&productionWarehouseLost_(asset),requiresIncome=asset&&(asset.requiresWarehouseIncome||cargoNorm_(assetState)==='en reparacion'||recovering);
 if(asset&&request.kind==='income'&&request.assetAvailabilityVersion===1){
  if(request.incomeType==='REPARACIÓN'||cargoNorm_(assetState)==='en reparacion'||['repair','external'].includes(asset.warehouseIncomeReason))throw new Error('Las recepciones de reparación o de fuera de mina se registran en Plaza Blending. Después registra allí el traslado a '+target.label+'.');
  if((recovering||asset.warehouseIncomeReason==='loss')&&!['Operativo/a','Averiado/a'].includes(receivingState))throw new Error('Selecciona el estado en que llega: Operativo o Averiado.');
 }
 if(asset&&request.kind==='return'&&asset.warehouseRequiresPlazaReturn)throw new Error('El activo salió de mina. Registra primero su recepción en Plaza Blending.');
 if(asset&&request.kind==='return'&&requiresIncome&&(recovering||asset.warehouseIncomeReason==='loss'||!nonOperational))throw new Error('Registra la recepción del activo desde Ingresos e indica su estado; allí se cerrará el préstamo pendiente.');
 let receivedProfile=null;
 if(asset&&request.kind==='income'&&receivingState!==undefined){
  const at=Date.parse(request.createdAt),requiredAt=Date.parse(asset.warehouseIncomeRequiredAt)||0;
  if(!Number.isFinite(at)||requiredAt&&at<=requiredAt)throw new Error('La fecha y hora del ingreso deben ser posteriores a la reparación o al extravío.');
  receivedProfile=recovering?rules.recover(asset,{createdAt:request.createdAt,receivedState:receivingState,areaActual:target.label,broughtByName:person.nombre||'',broughtByDocument:person.documento||''}):{...asset,estado:receivingState,disponibleEntrega:receivingState==='Operativo/a'?'Sí':'No'};
  const clock=rules.localTime(request.createdAt);
  Object.assign(receivedProfile,warehouseCustody_(target),{ubicacion:target.location,asignadaId:'',areaAsignada:'',fechaNovedad:clock.date,horaNovedad:clock.time,descripcionNovedad:recovering?'Ingreso a bodega · Recuperado tras extravío':'Ingreso a bodega'});
  delete receivedProfile.currentNoveltyId;
 }
 if(asset&&!newAsset&&['income','return'].includes(request.kind)){
  const other=[PROD_,...SATELLITES_].some(warehouse=>warehouse!==target&&warehouseLocation_(asset.ubicacion,warehouse));
  if(other)throw new Error('El activo está en otra bodega. Registra primero su traslado a Plaza Blending.');
 }
 if(request.kind==='income'&&asset&&ASSET_OPERATION_RULES_.isPlazaLocation(asset.ubicacion))throw new Error('El activo está en Plaza Blending. Registra allí su salida hacia '+target.label+'.');
 if(request.kind==='income'&&asset&&available&&(data.warehouseMovements||[]).some(row=>row.assetId===asset.id)&&!(requiresIncome&&receivedProfile))throw new Error('El activo ya se encuentra en '+target.label+'.');
 const isReturn=row=>['return','income'].includes(row.kind)&&row.loanId&&row.status!=='rejected';
 const pendingLoans=asset?(data.warehouseMovements||[]).filter(row=>row.kind==='loan'&&row.assetId===asset.id&&row.status!=='rejected'&&!(data.warehouseMovements||[]).some(back=>isReturn(back)&&back.loanId===row.id)):[];
 let incomeLoan=null;
 if(request.kind==='income'&&pendingLoans.length){
  if(!(recovering||asset.warehouseIncomeReason==='loss')||!receivedProfile)throw new Error('El activo tiene un préstamo pendiente. Registra su reintegro o, si fue recuperado de extravío, indica su estado en Ingresos.');
  if(pendingLoans.length!==1)throw new Error('El activo tiene más de un préstamo pendiente. Revisa su historial antes del ingreso.');
  incomeLoan=pendingLoans[0];
  if(Date.parse(request.createdAt)<Date.parse(warehouseOriginalStamp_(incomeLoan)||incomeLoan.createdAt))throw new Error('El ingreso no puede ser anterior al préstamo.');
 }
 if(request.kind==='income'&&request.loanId&&request.loanId!==incomeLoan?.id)throw new Error('El préstamo indicado no corresponde a la recepción del activo.');
 let loan=null;
 if(request.kind==='return'){
  loan=(data.warehouseMovements||[]).find(row=>row.id===request.loanId&&row.kind==='loan'&&row.status!=='rejected');
  if(!loan||loan.itemId!==item.id||fixed&&loan.assetId!==asset.id)throw new Error('Préstamo no válido.');
  const returned=(data.warehouseMovements||[]).filter(row=>row.loanId===loan.id&&isReturn(row)).reduce((n,row)=>n+row.quantity,0);
  if(quantity>loan.quantity-returned)throw new Error('La cantidad supera lo pendiente de devolver.');
 }
 if(outgoing&&!fixed&&quantity>productionWarehouseBalance_(data,item,central,target))throw new Error('La cantidad supera las existencias confirmadas de '+target.label+'.');
 let sourceLoan=null;
 if(request.kind==='transfer_out'){
  const imports=(data.warehouseMovements||[]).filter(row=>row.kind==='transfer_in'&&row.sourceLoan&&row.itemId===item.id&&(!fixed||row.assetId===asset.id));
  sourceLoan=imports.find(row=>row.sourceDeliveryId===request.sourceLoanId)||(!request.sourceLoanId&&fixed?imports.filter(row=>!(data.warehouseMovements||[]).some(out=>out.sourceLoanId===row.sourceDeliveryId)).at(-1):null);
  if(request.sourceLoanId&&!sourceLoan)throw new Error('No existe ese préstamo de Plaza para este elemento.');
  if(sourceLoan){
   if(quantity!==sourceLoan.quantity)throw new Error('El préstamo de Plaza debe devolverse completo.');
   if((data.warehouseMovements||[]).some(row=>row.sourceLoanId===sourceLoan.sourceDeliveryId)||(central.blendingDeliveries||[]).some(row=>!row.deleted&&row.movementType==='DEVOLUCIÓN'&&row.loanId===sourceLoan.sourceDeliveryId))throw new Error('El préstamo de Plaza ya fue devuelto.');
  }
 }
 if(request.kind!=='return'&&!sourceLoan&&!incomeLoan){
  const assetItem=asset?.criteriaId&&asset.criteriaId!==item.id?(central.inventoryCriteria||[]).find(entry=>entry.id===asset.criteriaId):null;
  for(const criterion of [item,assetItem].filter(Boolean)){
   requireCriterionWarehouse_(criterion,target.id);
   if(request.kind==='transfer_out')requireCriterionWarehouse_(criterion,'plaza');
  }
  if(request.kind==='transfer_out'){
   if(warehouseTransfersDisabled_(item))throw new Error('Este elemento no permite traslados dentro de mina según Criterios de inventario.');
  }
 }
 const destination=String(request.destination||'').trim().slice(0,160);
 if(['delivery','loan'].includes(request.kind)&&!destination)throw new Error('Indica dónde estará el elemento.');
 const now=new Date().toISOString(),row=productionWarehouseAppend_(data,{id:request.id,kind:request.kind,itemId:item.id,itemName:item.name,unit:item.unit||'Unidad',quantity,delta:test?0:outgoing?-quantity:quantity,assetId:asset?.id||'',...(test?{isTestAsset:true}:{}),assetLabel:asset?[asset.marcaActual||asset.marcaInterna||asset.marcaAnterior,asset.serial].filter(Boolean).join(' · '):'',personId:person?.id||'',personName:person?.nombre||'',personDocument:person?.documento||'',destination:request.kind==='transfer_out'?'Plaza Blending':destination,loanId:loan?.id||incomeLoan?.id||'',sourceLoanId:sourceLoan?.sourceDeliveryId||'',notes:String(request.notes||'').slice(0,1000),fechaISO:date,...(horaRegistro===undefined?{}:{horaRegistro}),...(receivingState===undefined?{}:{receivedState:receivingState}),...(receivedProfile&&recovering?{recoveredLoss:true}:{}),recordedAt:originalStamp_(request.createdAt),createdAt:now,recordedBy:user.document,recordedByName:actor.nombre||user.document,shiftKeeperId:keeper?.id||'',shiftKeeperName:keeper?.nombre||'',shiftKeeperDocument:keeper?.documento||'',target:spare?'mechanics':'warehouse',status:'synced',requestSignature:JSON.stringify(request)});
 if(equipment){
  row.equipmentAssetId=equipment.id;
  row.equipmentAssetLabel=[equipment.clase,equipment.marcaActual||equipment.nuevaMarca||equipment.marcaInterna,
   equipment.serial,equipment.numeroClase&&'N.º '+equipment.numeroClase].filter(Boolean).join(' · ');
  row.bridgePending=true;
 }
 if(spare){
  const kind=outgoing?'warehouse-out':request.kind==='return'?'warehouse-return':'income';
  (data.incomes||(data.incomes=[])).push({id:'warehouse-'+row.id,kind,...spare,cantidad:quantity,fechaISO:date,createdAt:now,recordedAt:now,sourceCreatedAt:row.recordedAt,sourceWarehouseMovementId:row.id,registradoPor:user.document,registradoPorNombre:row.recordedByName});
 }
 if(asset||request.kind==='transfer_out'){
  row.bridgePending=true;
  if(newAsset)row.newAsset=newAsset;
  row.assetLocation=request.kind==='transfer_out'?'Bodega de Superficie':outgoing?target.label+' · '+destination:target.location;
  row.assetBaseVersion=asset?.updatedAt||'';
  if(asset){
   Object.assign(row,warehouseCustody_(request.kind==='transfer_out'?null:target));
   row.assetStatus=request.kind==='income'&&request.incomeType==='REPARACIÓN'?'En reparación':receivedProfile?.estado||assetState;
   if(receivedProfile)row.assetProfile={...rules.snapshot(receivedProfile),currentNoveltyId:''};
   if(['income','return'].includes(request.kind))row.assetProfile={...row.assetProfile,warehouseReceipt:{warehouseId:target.id,movementId:row.id,at:row.recordedAt,state:row.assetStatus}};
  }
 }
 return {row,duplicate:false};
}
// La novedad y su identificador se guardan en una sola escritura de la base central.
function recordChainsawConsumption_(central,row,target){
 const id='chain-'+target.id+'-'+row.id,novelties=central.novelties||(central.novelties=[]);
 if(novelties.some(event=>event.id===id)||typeof historyReceipt_==='function'&&historyReceipt_(central,'novelties',id)?.v)return false;
 const asset=(central.assets||[]).find(entry=>entry.id===row.equipmentAssetId);
 if(!asset)throw new Error('No se encontró la motosierra del consumo pendiente.');
 const rules=ASSET_OPERATION_RULES_,at=row.recordedAt||row.createdAt,time=row.horaRegistro||rules.localTime(at).time;
 const occurredAt=new Date(row.fechaISO+'T'+time+'-05:00').toISOString();
 const event={id,assetId:asset.id,datedNovelty:true,sourceWarehouseId:target.id,sourceWarehouseLabel:target.label,
  sourceMovementId:row.id,kind:'chainsawConsumption',itemId:row.itemId,quantity:row.quantity,fechaNovedad:row.fechaISO,
  horaNovedad:time.slice(0,5),occurredAt,descripcion:'Consumo de cadena 3/8 para motosierra',
  observaciones:[row.quantity+' '+row.unit+' · '+target.label,'Recibe '+row.personName,row.notes].filter(Boolean).join(' · '),
  responsableId:row.personId,responsableNombre:row.personName,documentoResponsable:row.personDocument,
  bodegueroId:row.shiftKeeperId,bodegueroNombre:row.shiftKeeperName,documentoBodeguero:row.shiftKeeperDocument,
  registeredBy:row.recordedBy,registeredByName:row.recordedByName,recordedAt:at,
  createdAt:row.createdAt,updatedAt:row.createdAt,syncState:'synced'};
 // Actualizar solo la última novedad. Consumir una cadena no reasigna ni pone operativa la máquina.
 const current=rules.project(asset,central).asset,updated=rules.applyDatedNovelty(current,event);
 event.historyOnly=!updated;
 if(updated){
  event.assetBefore=rules.snapshot(current);
  Object.assign(asset,{currentNoveltyId:id,fechaNovedad:event.fechaNovedad,horaNovedad:event.horaNovedad,
   descripcionNovedad:event.descripcion,updatedAt:nextRevision_(asset.updatedAt),syncState:'synced'});
  event.assetAfter=rules.snapshot(asset);
 }
 novelties.push(event);
 return true;
}
// Recuperación de operaciones
function productionRecoverBridge_(centralId,central,heldLock,target=PROD_){
 if(typeof PropertiesService==='undefined'||PropertiesService.getScriptProperties().getProperty(target.bridge)!=='pending')return central;
 const owned=Boolean(heldLock&&typeof heldLock.hasLock==='function'&&heldLock.hasLock()),lock=owned?heldLock:LockService.getScriptLock();
 if(!owned)lock.waitLock(30000);
 try{
  if(!owned)central=JSON.parse(DriveApp.getFileById(centralId).getBlob().getDataAsString('UTF-8'));
  const file=productionDataFile_(target);if(!file){PropertiesService.getScriptProperties().deleteProperty(target.bridge);return central;}
  const data=productionReadData_(file,target),pending=(data.warehouseMovements||[]).filter(row=>row.bridgePending);
  if(!pending.length){PropertiesService.getScriptProperties().deleteProperty(target.bridge);return central;}
  let changed=false;
  for(const row of pending){
   if(warehouseTestClosed_(central,row.assetId)||warehouseTestClosed_(central,row.newAsset?.id)){row.bridgePending=false;continue;}
   if(row.equipmentAssetId)changed=recordChainsawConsumption_(central,row,target)||changed;
   if(row.assetId){
    let asset=(central.assets||[]).find(asset=>asset.id===row.assetId);
    if(!asset&&row.newAsset){
     const marking=assignAssetMarks_(central,[row.newAsset],{document:row.recordedBy,role:target.id+'_warehouse'});asset=marking.assets[0];
     (central.assets||(central.assets=[])).push(asset);if(marking.registry.length)central.assetMarkRegistry=marking.registry;changed=true;
     row.assetLabel=[asset.marcaActual||asset.marcaInterna||asset.marcaAnterior,asset.serial].filter(Boolean).join(' · ');
    }
    if(!asset)throw new Error('No se encontró el activo para completar el traslado.');
    if(Number(asset[target.revision]||0)<row.revision){
     preserveInitialCustody_(asset);
     if(row.assetProfile){
      const profile={...row.assetProfile};
      delete profile.mina;delete profile.minaOrigen;delete profile.areaInicial;
      Object.assign(asset,profile);
     }
     const custody=warehouseCustody_(row.kind==='transfer_out'?null:target);
     Object.assign(asset,custody);Object.assign(row,custody);
     asset.ubicacion=row.assetLocation;asset.estado=row.assetStatus||asset.estado;
     const receiver=(central.personal||[]).find(person=>person.id===row.personId);
     asset.nombreResponsable=row.personName||'';asset.documentoResponsable=row.personDocument||receiver?.documento||'';
     asset.asignadaId=['delivery','loan'].includes(row.kind)?row.personId||'':'';
     asset.areaAsignada=asset.asignadaId?receiver?.area||'':'';
     asset.nombreBodeguero=row.shiftKeeperName||'';asset.documentoBodeguero=row.shiftKeeperDocument||'';
     asset.warehouseLastMovement={id:row.id,warehouseId:target.id,kind:row.kind,at:row.createdAt,location:row.assetLocation,...custody};
     asset[target.revision]=row.revision;asset.updatedAt=row.createdAt;changed=true;
    }
   }
   if(row.kind==='transfer_out'){
    const id=target.id+'-'+row.id,incomes=row.sourceLoanId?(central.blendingDeliveries||(central.blendingDeliveries=[])):(central.blendingIncomes||(central.blendingIncomes=[]));
    if(!incomes.some(income=>income.id===id)){
     const recordedAt=warehouseOriginalStamp_(row);
     const income={id,syncEventId:id,itemId:row.itemId,itemName:row.itemName,quantity:row.quantity,
      assetId:row.assetId,assetLabel:row.assetLabel,broughtById:row.personId,broughtByName:row.personName,
      sourceWarehouseId:target.id,sourceMovementId:row.id,operatorName:row.recordedByName,operatorDocument:row.recordedBy,
      shiftKeeperId:row.shiftKeeperId,shiftKeeperName:row.shiftKeeperName,shiftKeeperDocument:row.shiftKeeperDocument,
      ...(row.sourceLoanId?{movementType:'DEVOLUCIÓN',loanId:row.sourceLoanId,returnedAt:recordedAt,returnedById:row.personId,returnedByName:row.personName,destination:'Bodega de Superficie'}:{}),
      notes:row.notes,recordedAt,createdAt:recordedAt,syncedAt:row.createdAt,updatedAt:row.createdAt,syncState:'synced'};
     if(row.assetId)Object.assign(income,warehouseCustody_());
     if(!row.assetId){
      const stocks=central.inventoryStock||(central.inventoryStock=[]);
      let stock=stocks.find(x=>x.itemId===row.itemId);
      if(!stock){stock={id:'stock-'+row.itemId,itemId:row.itemId,quantity:0};stocks.push(stock)}
      income.balanceBefore=Number(stock.quantity)||0;income.balanceAfter=income.balanceBefore+row.quantity;
      stock.quantity=income.balanceAfter;stock.updatedAt=row.createdAt;plazaBalanceStamp_(stock,income);
     }
     incomes.push(income);
     changed=true;
    }
   }
   row.bridgePending=false;
  }
  if(changed){central.updatedAt=nextRevision_(central.updatedAt);writeFile_(centralId,central);}
  productionSaveData_(file,data,target);
  PropertiesService.getScriptProperties().deleteProperty(target.bridge);
  return central;
 }finally{if(!owned)lock.releaseLock()}
}
// Fechas de traslados
function restorePlazaTransferTimes_(central,data){
 const transfers=[...(central.blendingIncomes||[]),...(central.blendingDeliveries||[])].filter(row=>
  row.sourceWarehouseId==='production'&&row.sourceMovementId&&!row.syncedAt&&row.movementType!=='REVERSIÓN');
 if(!transfers.length)return false;
 const sources=new Map((data.warehouseMovements||[]).map(row=>[row.id,row]));
 let changed=false;
 for(const transfer of transfers){
  const source=sources.get(transfer.sourceMovementId);
  const original=source&&warehouseOriginalStamp_(source);
  if(!original||!source.createdAt)continue;
  if(transfer.returnedAt===transfer.createdAt)transfer.returnedAt=original;
  transfer.syncedAt=source.createdAt;
  transfer.createdAt=original;
  changed=true;
 }
 return changed;
}
function productionWarehouseSync_(q,target=PROD_){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const id=findFile_(),central=id?readFile_(id,lock):{},user=verifyProductionToken_(q.token,central,target.id);
  if(!productionCan_(user,'warehouse'))throw new Error('No tienes acceso a Bodega de '+target.label+'.');
  if(target!==PROD_&&q.protocol&&q.protocol!==target.id+'-warehouse-v1')throw new Error('El protocolo no corresponde a la bodega.');
  const person=(central.personal||[]).find(row=>row.id===user.personId&&!row.deleted);
  if(!person)throw new Error('Colaborador no disponible.');
  let file=productionDataFile_(target),data=productionReadData_(file,target);
  if(data.warehouseCleanupRevision&&q.warehouseCleanupV1!==true)throw new Error('Actualiza la app para sincronizar la bodega después de un cierre de prueba. Los pendientes se conservan.');
  if(typeof historyRequireClient_==='function')historyRequireClient_(data,q);
  const changedImport=productionImportPlaza_(data,central,target);let changed=changedImport;
  if(target===PROD_&&id&&restorePlazaTransferTimes_(central,data)){
   central.updatedAt=nextRevision_(central.updatedAt);
   writeFile_(id,central);
  }
  const chainMovements=Array.isArray(q.chainMovements)?q.chainMovements:[];
  const sized=new Set(Array.isArray(q.sizeMovements)?q.sizeMovements:[]);
  const withShift=Array.isArray(q.shiftMovements)||chainMovements.length>0||sized.size>0;
  const pending=[...(Array.isArray(q.shiftMovements)?q.shiftMovements:Array.isArray(q.pending)?q.pending:[]),...chainMovements,...sized];
  if(pending.length>1000||new Set(pending.map(row=>row.id)).size!==pending.length)throw new Error('Envía un máximo de 1000 movimientos con identificadores únicos.');
  const closed=new Set((central.closedTestAssets||[]).filter(entry=>entry.status==='closed').map(entry=>entry.id));
  const discarded=new Map();
  for(const row of pending){
   const assetId=row.assetId||row.newAsset?.id;
   if(assetId&&closed.has(assetId)&&(!row.newAsset||row.newAsset.id===assetId))discarded.set(row.id,assetId);
  }
  const reviewed=Array.isArray(q.reviewTestAssetIds)?q.reviewTestAssetIds:[];
  const closedTestAssetIds=[...new Set(reviewed.filter(id=>closed.has(id)))];
  if(typeof historyRestoreRows_==='function')historyRestoreRows_(target.id,data,'warehouseMovements',pending.filter(row=>!discarded.has(row.id)).map(row=>row.id));
  const receipts=[];
  for(const request of pending){
   if(discarded.has(request.id)){
    receipts.push({id:request.id,status:'rejected',closedTestAssetId:discarded.get(request.id),error:'Este activo de prueba ya fue cerrado.'});
    continue;
   }
   try{
    if(sized.has(request)&&request.newAsset?.tamano==null)throw new Error('Falta el tamaño del activo.');
    const applied=productionWarehouseApply_(data,central,request,user,person,withShift||target!==PROD_||request.recordedBy!==undefined,target);changed=changed||!applied.duplicate;receipts.push({id:request.id,status:applied.duplicate?'already-applied':'accepted'});}
   catch(error){receipts.push({id:request.id,status:'rejected',error:String(error.message||error)});}
  }
  let confirmationRows=[];
  if(pending.length){
   const confirmedIds=new Set(receipts.filter(receipt=>receipt.status!=='rejected').map(receipt=>receipt.id)),savedById=firstRowsById_(data.warehouseMovements||[]);
   confirmationRows=pending.filter(row=>confirmedIds.has(row.id)).map(row=>savedById.get(row.id)).filter(Boolean);
  }
  if(changed){
   if((data.warehouseMovements||[]).some(row=>row.bridgePending))PropertiesService.getScriptProperties().setProperty(target.bridge,'pending');
   file=productionSaveData_(file,data,target);
  }
  productionRecoverBridge_(id,central,lock,target);
  if(file)data=productionReadData_(file,target);
  const revision=Number(data.warehouseRevision)||0,cursor=Number(q.cursor)||0;
  const warehouseCleanupRevision=Number(data.warehouseCleanupRevision)||0,historyBaseRevision=Math.max(Number(data.historyState?.warehouseBaseRevision)||0,warehouseCleanupRevision);
  const reset=cursor>revision||cursor<historyBaseRevision||!!data.historyState&&Number(q.historyEpoch)!==data.historyState.epoch;
  const rows=(data.warehouseMovements||[]).filter(row=>row.revision>(reset?historyBaseRevision:cursor));
  const pinnedRows=reset?(data.warehouseMovements||[]).filter(row=>row.revision<=historyBaseRevision):[];
  const activeCriteria=(central.inventoryCriteria||[]).filter(row=>row.id&&!row.deleted&&row.active!==false&&row.recordType!=='formOptions'&&row.id!=='SYSTEM-FORM-OPTIONS-V1');
 const criteria=activeCriteria.filter(row=>warehouseAccepts_(row,target));
  const classes=target!==PROD_?new Set(criteria.filter(item=>item.isFixedAsset).map(item=>cargoNorm_(item.name))):null;
  const lastByAsset=new Map();let assetRevision=0;
  for(const row of data.warehouseMovements||[])if(row.assetId){assetRevision=row.revision||0;if(row.status!=='rejected')lastByAsset.set(row.assetId,row);}
  const allowRetired=isAssetMaster_(user);
  const catalogRevision=(allowRetired?'asset-directory-master-v2|':'asset-directory-v2|')+(target!==PROD_?target.id+'-v1|':'warehouse-assets-v2|turno1|')+'custody-v2|chainsaw-consumption-v1|asset-size-v1|transfer-catalog-v2|'+(central.updatedAt||'')+'|'+assetRevision+'|ficha-equipos-v1';
  const catalogChanged=q.catalogRevision!==catalogRevision;
 const transferRestricted=catalogChanged?activeCriteria.filter(row=>!warehouseAccepts_(row,target)).map(row=>({
  id:row.id,name:row.name||row.nombre||row.elemento||row.CI_ELEMENTO,secondaryName:row.secondaryName,tertiaryName:row.tertiaryName,
  ...(Array.isArray(row.allowedWarehouses)?{allowedWarehouses:row.allowedWarehouses}:{}),
  isEpp:productionWarehouseEpp_(row),isYtSpare:truthy_(row.isYtSpare),isFixedAsset:truthy_(row.isFixedAsset),
  spareEquipment:row.spareEquipment,spareItemNumber:row.spareItemNumber,spareItemName:row.spareItemName,sparePartCode:row.sparePartCode
 })):[];
  const fixedCounts=new Map(),assets=catalogChanged?[]:null;
  const report=catalogChanged?assetReportLookup_(central):null;
  const ingressPolicy=warehouseAssetIngressPolicy_(central,data,target),allAssets=createAssetHistory().lossProfiles(central,central.assets||[]).map(asset=>({...asset,...ingressPolicy(asset)}));
  for(const row of allAssets){
   if(row.deleted||classes&&!classes.has(cargoNorm_(row.clase)))continue;
   const inWarehouse=productionWarehouseHoldsAsset_(row,lastByAsset.get(row.id),target,allowRetired),canIssue=productionWarehouseCanIssue_(row,row.estado,allowRetired);
   const key=cargoNorm_(row.clase);
   if(inWarehouse&&canIssue&&row.isTestAsset!==true&&!productionWarehouseRetired_(row))fixedCounts.set(key,(fixedCounts.get(key)||0)+1);
   if(catalogChanged)assets.push({id:row.id,...assetEquipmentDetails_(row),...(row.isTestAsset===true?{isTestAsset:true}:{}),clase:row.clase,mina:row.mina||row.minaOrigen||'',minaOrigen:row.minaOrigen||'',...warehouseCustodyFields_(row,report),marcaActual:row.marcaActual||row.nuevaMarca,marcaInterna:row.marcaInterna,marcaAnterior:row.marcaAnterior,numeroClase:row.numeroClase||row.numeroYT,serial:row.serial,...warehouseAssetSizeFields_(row),estado:row.estado,updatedAt:row.updatedAt,inWarehouse,canIssue,requiresWarehouseIncome:row.requiresWarehouseIncome,warehouseIncomeRequiredAt:row.warehouseIncomeRequiredAt,warehouseIncomeReason:row.warehouseIncomeReason,warehouseRequiresPlazaReturn:row.warehouseRequiresPlazaReturn,repairStartedAt:row.repairStartedAt});
  }
  const balances=criteria.map(item=>({itemId:item.id,quantity:item.isFixedAsset===true?(fixedCounts.get(cargoNorm_(item.name))||0):productionWarehouseBalance_(data,item,central,target)}));
  return json_({ok:true,protocol:target.id+'-warehouse-v1',sessionPrincipal:user.principal===true,shiftKeeperV1:true,capabilities:{warehouseAssetSizeV1:true,chainsawChainConsumptionV1:true,operationalHistoryV1:typeof historyQuery_==='function',assetDirectoryV1:true,assetAvailabilityV1:true,assetCustodyV1:true,...(target.id==='obras'?{warehouseDeliveryTimeV1:true}:{})},...(data.historyState?{historyState:data.historyState}:{}),...(data.historyState||warehouseCleanupRevision?{historyBaseRevision,pinnedRows,confirmationRows}:{}),...(warehouseCleanupRevision?{warehouseCleanupRevision}:{}),...(closedTestAssetIds.length?{closedTestAssetIds}:{}),reset,cursor:revision,rows,receipts,balances,settings:productionWarehouseSettings_(target),roles:productionRoles_(user),catalogRevision,...(catalogChanged?{catalog:{criteria,transferRestricted,personal:(central.personal||[]).filter(row=>!row.deleted&&row.active!==false).map(row=>({id:row.id,nombre:row.nombre,documento:row.documento,empresa:row.empresa})),assets,assetDirectory:warehouseAssetDirectory_(central,allAssets,data,target,report)}}:{}),syncedAt:new Date().toISOString()});
 }finally{lock.releaseLock()}
}

// Reglas del historial de activos
function createAssetHistory(){
 'use strict';
 const text=value=>String(value??'').trim();
 const norm=value=>text(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const isPlazaLocation=value=>/^(?:plaza blending|bodega de superficie)$/.test(norm(value).replace(/\s+/g,' '));
 const millis=value=>Date.parse(value)||0;
 let colombiaClock;
 const reversed=row=>!!(row.reversed||row.reversado||row.reversedAt);
 const isRetiredState=value=>/^dad[oa](?:\/[oa])? de baja$/.test(norm(value));
 const isRetirementNotice=value=>/^dad[oa](?:\/[oa])? de baja(?: mediante acta)?$/.test(norm(value));
 const retired=asset=>isRetiredState(asset?.estado)||isRetiredState(asset?.ubicacion)||/retirad[oa]|desechad[oa]/i.test(`${asset?.estado||''} ${asset?.ubicacion||''}`);
 const isLossNotice=value=>/^(?:extravio|extraviad[oa](?:\/[oa])?)$/.test(norm(value));
 const isLost=asset=>!!asset&&!retired(asset)&&[asset.descripcionNovedad,asset.estado,asset.ubicacion].some(isLossNotice);
 const lossFields=()=>({estado:'Extraviado',ubicacion:'Extraviado',disponibleEntrega:'No'});
 const recoveryTitle='Ingreso a bodega · Recuperado tras extravío';
 const custodyFields=['minaActual','areaActual'];
 const warehouseAreas=new Map([['production','Producción'],['desmin','DESMIN'],['obras','Sostenimiento'],['selectivos','Selectivos']]);
 const currentArea=value=>norm(value)==='obras civiles'?'Sostenimiento':text(value);
 function incomeState(row){
  if(row.paraReparacion===true)return 'En reparación';
  return row.receivedState||(norm(row.incomeType)==='reparacion'?'En reparación':'');
 }
 // El área del responsable y la asignación inicial son independientes de la custodia.
 function warehouseArea(location){
  const key=norm(location);
  if(isPlazaLocation(location))return 'Plaza Blending';
  const label=key.replace(/^bodega (?:de )?/,'').replace(/\s*-\s*n\.?\s*4$/,'');
  return [...warehouseAreas.values()].find(area=>norm(area)===norm(currentArea(label)))||'';
 }
 function custodyPatch(kind,row,before=row.assetBefore||{}){
  if(kind==='novelty'){
   const current=warehouseArea(row.ubicacion),previous=warehouseArea(before.ubicacion);
   const changes=current?{minaActual:'Sandra K',areaActual:current}:{};
   for(const key of custodyFields)if(text(row[key]))changes[key]=key==='areaActual'?currentArea(row[key]):text(row[key]);
   // Una revista puede ubicar un activo fuera de la bodega sin registrar una nueva entrada.
   const leavesMine=changes.minaActual&&norm(changes.minaActual)!=='sandra k';
   if(previous&&!current&&(leavesMine||changes.areaActual&&changes.areaActual!==previous)){
    if(!text(row.ubicacion))changes.ubicacion='';
    if(!changes.minaActual&&!before.minaActual)changes.minaActual='Sandra K';
    if(leavesMine&&!changes.areaActual)changes.areaActual='';
   }
   return changes;
  }
  if(kind==='income'||kind==='return')return {minaActual:'Sandra K',areaActual:'Plaza Blending'};
  if(kind==='mineExit')return {minaActual:text(row.destinationMine)||text(row.minaActual),areaActual:''};
  const destination=norm(row.destination).replace(/^(?:inventario de |bodega (?:de )?)/,'');
  const area=warehouseAreas.get(row.destinationWarehouseId)||[...warehouseAreas.values()].find(label=>norm(label)===norm(currentArea(destination)));
  if(kind==='transfer')return {minaActual:'Sandra K',areaActual:area||currentArea(row.areaActual)};
  return {minaActual:text(row.minaActual)||'Sandra K',areaActual:currentArea(row.areaActual)||warehouseAreas.get(row.destinationWarehouseId)||''};
 }
 // Las entregas de otras bodegas no siempre están en la porción del historial descargada.
 function warehouseTime(asset){
  const marker=asset.warehouseLastMovement;
  return marker&&marker.location===asset.ubicacion?millis(marker.at):0;
 }
 function validMovement(row){
  return !row.reversalOf&&norm(row.movementType)!=='reversion'&&!row.syncRejected&&!row.syncError&&
   !row.bridgePending&&row.status!=='rejected'&&row._historyConfirmed!==false;
 }
 // Recuperación mediante ingreso.
 function recover(asset,row){
  if(!isLost(asset))throw new Error('El extravío ya no está vigente. Sincroniza y revisa la ficha del activo.');
  const at=millis(row.createdAt);
  if(!at||asset.fechaNovedad&&at<=millis(eventTime(asset)))throw new Error('La fecha y hora del ingreso deben ser posteriores al extravío.');
  const state=incomeState(row);
  if(!['Operativo/a','Averiado/a','En reparación'].includes(state))throw new Error('Selecciona el estado al ingresar el activo recuperado.');
  const {date,time}=localTime(row.createdAt);
  const result={...asset,fechaNovedad:date,horaNovedad:time,descripcionNovedad:recoveryTitle,
   estado:state,ubicacion:'Bodega de Superficie',minaActual:'Sandra K',areaActual:currentArea(row.areaActual)||'Plaza Blending',asignadaId:'',areaAsignada:'',
   nombreResponsable:row.broughtByName||'',documentoResponsable:row.broughtByDocument||'',
   nombreBodeguero:row.shiftKeeperName||'',documentoBodeguero:row.shiftKeeperDocument||''};
  delete result.currentNoveltyId;
  result.disponibleEntrega=operationStatus(result);
  return result;
 }
 const inventoryLocation=area=>text(area)?'Inventario de '+text(area):'Inventario de área por confirmar';
 function assignmentArea(row,receiver){return text(row.destinationArea)||(/^Inventario de (.+)$/i.exec(text(row.destination))?.[1]||'')||receiver?.area||'';}
 function assignmentLocation(row,receiver){
  if(row.destinationArea)return inventoryLocation(row.destinationArea);
  const destination=text(row.destination);
  return !destination||norm(destination)==='operacion'||isPlazaLocation(destination)?inventoryLocation(assignmentArea(row,receiver)):destination;
 }
 function localTime(value){
  if(!millis(value))return {date:'',time:''};
  if(!colombiaClock)colombiaClock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const parts=Object.fromEntries(colombiaClock.formatToParts(new Date(value)).map(p=>[p.type,p.value]));
  return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
 }
 function eventTime(row){
  if(millis(row.occurredAt))return row.occurredAt;
  if(/^\d{4}-\d{2}-\d{2}$/.test(text(row.fechaNovedad))){const value=row.fechaNovedad+'T'+(row.horaNovedad||'00:00')+'-05:00';if(millis(value))return value;}
  return row.createdAt||''; // updatedAt is a synchronization/edit time, not the event time.
 }
 function person(lookup,id,document,name,area='',cargo=''){
  document=text(document);name=text(name);
  // Compatibilidad de responsables anteriores.
  const match=name.match(/^([\d. -]+?)\s+-\s+(.+)$/);
  if(match){document=document||match[1].trim();name=match[2].trim();}
  const found=lookup(id,document);
  return {id:text(id||found?.id),document:document||text(found?.documento),name:name||text(found?.nombre),area:text(area||found?.area),cargo:text(cargo||found?.cargo)};
 }
 function warehouse(row,lookupPerson,manual){
  if(!manual&&(row.shiftKeeperId||row.shiftKeeperDocument||row.shiftKeeperName))
   return person(lookupPerson,row.shiftKeeperId,row.shiftKeeperDocument,row.shiftKeeperName);
  return person(lookupPerson,row.bodegueroId,row.documentoBodeguero,row.bodegueroNombre||row.nombreBodeguero);
 }
 function registeredBy(row,lookupPerson){
  const doc=text(row.actorDocument||row.operatorDocument),mismatch=row.actorDocument&&row.operatorDocument&&text(row.actorDocument)!==text(row.operatorDocument);
  return person(lookupPerson,mismatch?'':row.operatorId,doc,mismatch?'':row.operatorName);
 }
 function timeline(data={},assetId){
  const rows=data.personal||[],entries=new Map();let order=0;
  const lookupPerson=data.lookupPerson||((id,doc)=>doc?rows.find(p=>text(p.documento)===doc):id&&rows.find(p=>text(p.id)===text(id)));
  for(const source of ['novelties','blendingIncomes','blendingDeliveries'])for(const row of data[source]||[]){
   if(!row||row.deleted||!row.assetId||(assetId&&text(row.assetId)!==text(assetId)))continue;
   const manual=source==='novelties',income=source==='blendingIncomes',back=norm(row.movementType)==='devolucion';
   const kind=manual?'novelty':income?'income':back?'return':row.exitKind==='mine'?'mineExit':row.exitKind==='warehouse'?'transfer':norm(row.deliveryType)==='prestamo'?'loan':'assignment';
   const at=back?(row.returnedAt||row.createdAt||''):manual?eventTime(row):row.createdAt||'';
   const responsible=manual?person(lookupPerson,row.responsableId,row.documentoResponsable,row.responsableNombre||row.nombreResponsable):income?person(lookupPerson,row.broughtById,row.broughtByDocument,row.broughtByName):back?person(lookupPerson,row.returnedById,row.returnedByDocument,row.returnedByName):person(lookupPerson,row.recipientId,row.recipientDocument,row.recipientName,row.recipientArea,row.recipientCargo);
   const title=manual?(row.descripcion||'Novedad'):income?(row.recoveredLoss?recoveryTitle:'Ingreso a bodega'):back?'Devolución de préstamo':kind==='mineExit'?row.deliveryType+' · '+row.destinationMine:kind==='transfer'?'Traslado a bodega':kind==='loan'?'Préstamo':'Asignación';
   const key=source+':'+(row.id||[row.assetId,at,row.recipientId,row.broughtById,row.descripcion].join('|'));
   const entry={key,order:++order,assetId:row.assetId,source,kind,title,at,epoch:millis(at),...localTime(at),responsible,warehouse:warehouse(row,lookupPerson,manual),registeredBy:manual?null:registeredBy(row,lookupPerson),location:manual?row.ubicacion||'':income||back?'Bodega de Superficie':row.destination||'Operación',state:manual?row.estado||'':'',reversed:reversed(row),pending:row.syncState==='pending',raw:row};
   if(manual&&isLossNotice(title)){entry.location='';entry.state=lossFields().estado;}
   if(income)entry.state=incomeState(row);
   const previous=entries.get(key);
   if(!previous||millis(row.updatedAt)>=millis(previous.raw.updatedAt))entries.set(key,entry);
  }
  return [...entries.values()].sort((a,b)=>b.epoch-a.epoch||b.order-a.order);
 }
 // La nota de la ficha es independiente de las observaciones de cada movimiento.
 function currentReport(asset,events=[]){
  const date=text(asset.fechaNovedad),time=text(asset.horaNovedad).slice(0,5);
  const valid=e=>!e.reversed&&!e.raw.deleted&&!e.raw.historyOnly&&validMovement(e.raw)&&
   !['rejected','conflict'].includes(e.raw.status)&&!['rejected','conflict'].includes(e.raw.syncState);
  const linked=asset.currentNoveltyId&&events.find(e=>e.raw.id===asset.currentNoveltyId&&valid(e));
  const recent=events.find(valid);
  const event=linked&&(!recent||linked.date+' '+linked.time>=recent.date+' '+recent.time)?linked:recent;
  if(!event||event.epoch<warehouseTime(asset))return;
  const sameMinute=date===event.date&&time===event.time;
  if(date&&date+' '+time>event.date+' '+event.time)return;
  if(sameMinute&&asset.currentNoveltyId&&asset.currentNoveltyId!==event.raw.id)return;
  if(sameMinute&&!asset.currentNoveltyId&&asset.descripcionNovedad&&norm(asset.descripcionNovedad)!==norm(event.title))return;
  return event.raw;
 }
 function currentObservation(asset,events){
  const report=currentReport(asset,events);
  return text(report?.observaciones)||text(report?.notes);
 }
 function reportFields(asset,events){
  const report=currentReport(asset,events);
  const result={observacionesNovedad:events?.length?text(report?.observaciones)||text(report?.notes):text(asset.observacionesNovedad)};
  // Solo la revista vigente puede precisar una ubicación abreviada.
  const place=norm(asset.ubicacion);
  if((!place||place==='socavon')&&/^(?:socavon\b|nivel\s+\d+\s+corte\b)/.test(norm(report?.ubicacion))){
   result.ubicacion=report.ubicacion;
   if(report.nivel!=null)result.nivel=report.nivel;
   if(text(report.corteLugar))result.corteLugar=report.corteLugar;
  }
  return result;
 }
 function reportIndex(events){
  const grouped=new Map();
  for(const event of events){
   if(event.reversed||event.raw.historyOnly||!validMovement(event.raw)||['conflict','rejected'].includes(event.raw.status)||['conflict','rejected'].includes(event.raw.syncState))continue;
   const group=grouped.get(event.assetId);
   // El listado solo requiere el evento vigente y los posibles empates del mismo minuto.
   if(!group)grouped.set(event.assetId,[event]);
   else if(event.date===group[0].date&&event.time===group[0].time)group.push(event);
  }
  return asset=>reportFields(asset,grouped.get(asset.id));
 }
 function damaged(asset){return /^(?:averiado|averiada|averiado\/a)$/.test(norm(asset?.estado));}
 function operationStatus(asset,allowRetired=false){return isLost(asset)||damaged(asset)||(!allowRetired&&retired(asset))||norm(asset?.estado)==='en reparacion'?'No':'Sí';}
 function preserveLastNovelty(edit,stored){
  for(const key of ['mina','minaOrigen','areaInicial'])if(text(stored[key]))edit[key]=stored[key];
  for(const key of ['fechaNovedad','horaNovedad','descripcionNovedad','currentNoveltyId','estado','estadoVisor','ubicacion',...custodyFields,'disponibleEntrega','nombreResponsable','documentoResponsable','nombreBodeguero','documentoBodeguero','pendingNoveltyActions']){
   if(Object.prototype.hasOwnProperty.call(stored,key))edit[key]=stored[key];else delete edit[key];
  }
 }
 function latestIncomeNote(asset,data){
  const event=timeline(data,asset.id).find(entry=>entry.kind==='income'&&!entry.reversed&&!entry.raw.reversalOf&&norm(entry.raw.movementType)!=='reversion');
  return text(event?.raw.notes);
 }
 const profileFields=['fechaNovedad','horaNovedad','descripcionNovedad','currentNoveltyId','estado','ubicacion',...custodyFields,
  'areaAsignada','areaAsignadaRevision','asignadaId','estadoVisor','nombreResponsable','documentoResponsable',
  'nombreBodeguero','documentoBodeguero','disponibleEntrega'];
 const noveltyFields={estado:'estado',ubicacion:'ubicacion',areaAsignada:'areaAsignada',estadoVisor:'estadoVisor',
  responsableNombre:'nombreResponsable',documentoResponsable:'documentoResponsable',
  bodegueroNombre:'nombreBodeguero',documentoBodeguero:'documentoBodeguero'};
 function snapshot(asset){
  return Object.fromEntries(profileFields.filter(key=>Object.prototype.hasOwnProperty.call(asset,key)).map(key=>[key,asset[key]]));
 }
 function eventPatch(entry){
  const row=entry.raw,patch={fechaNovedad:entry.date,horaNovedad:entry.time,descripcionNovedad:entry.title,currentNoveltyId:row.id,...custodyPatch(entry.kind,row)};
  if(entry.kind==='novelty'){
   for(const [source,target] of Object.entries(noveltyFields))if(text(row[source]))patch[target]=text(row[source]);
   if(entry.responsible.name)patch.nombreResponsable=entry.responsible.name;
   if(entry.responsible.document)patch.documentoResponsable=entry.responsible.document;
   if(entry.warehouse.name)patch.nombreBodeguero=entry.warehouse.name;
   if(entry.warehouse.document)patch.documentoBodeguero=entry.warehouse.document;
   if(text(row.areaAsignada))patch.areaAsignadaRevision={value:text(row.areaAsignada),at:entry.at};
  }else{
   Object.assign(patch,{ubicacion:entry.kind==='assignment'?assignmentLocation(row,entry.responsible):entry.location,
    nombreResponsable:entry.responsible.name,documentoResponsable:entry.responsible.document,
    nombreBodeguero:entry.warehouse.name,documentoBodeguero:entry.warehouse.document});
   if(entry.kind==='income'&&entry.state)patch.estado=entry.state;
   if(entry.kind==='assignment')Object.assign(patch,{asignadaId:entry.responsible.id,areaAsignada:assignmentArea(row,entry.responsible)});
   if(['income','return','mineExit','transfer'].includes(entry.kind))Object.assign(patch,{asignadaId:'',areaAsignada:''});
  }
  return patch;
 }
 function sameField(key,a,b){
  if(key==='areaActual'&&currentArea(a)===currentArea(b))return true;
  if(key==='estado'&&isLossNotice(a)&&isLossNotice(b))return true;
  return JSON.stringify(a)===JSON.stringify(b);
 }
 // Conservar cambios posteriores.
 // Compatibilidad del historial.
 function restoreNovelty(asset,row,data={}){
  if(row.historyOnly)return {...asset};
  const complete={...data,novelties:(data.novelties||[]).map(item=>({...item,deleted:false}))};
  const events=timeline(complete,asset.id).map(entry=>({...entry,patch:eventPatch(entry)}));
  const index=events.findIndex(entry=>entry.kind==='novelty'&&entry.raw.id===row.id);
  if(index<0)return {...asset};
  const target=events[index],older=events.slice(index+1),later=events.slice(0,index);
  const deletedIds=new Set((data.novelties||[]).filter(item=>item.deleted).map(item=>item.id));
  const inactive=entry=>entry.reversed||(entry.kind==='novelty'?deletedIds.has(entry.raw.id):!validMovement(entry.raw));
  const applied=entry=>!entry.raw.historyOnly;
  const values=target.patch,before=row.assetBefore;
  const result={...asset};
  const metadata=['fechaNovedad','horaNovedad','descripcionNovedad','currentNoveltyId'];
  const storedTarget=asset.currentNoveltyId===row.id||!asset.currentNoveltyId&&asset.fechaNovedad===target.date&&
   text(asset.horaNovedad).slice(0,5)===target.time&&norm(asset.descripcionNovedad)===norm(target.title);
  const laterWarehouse=warehouseTime(asset)>target.epoch;
  for(const key of Object.keys(values)){
   if(laterWarehouse&&(key==='ubicacion'||custodyFields.includes(key)))continue;
   const laterValue=later.some(entry=>applied(entry)&&!inactive(entry)&&Object.prototype.hasOwnProperty.call(entry.patch,key)&&
    sameField(key,result[key],entry.patch[key]));
   if(laterValue&&!(storedTarget&&metadata.includes(key)))continue;
   const expected=row.assetAfter&&Object.prototype.hasOwnProperty.call(row.assetAfter,key)?row.assetAfter[key]:values[key];
   // Compatibilidad de metadatos anteriores.
   if(!sameField(key,result[key],expected))continue;
   let value=before?before[key]:undefined;
   if(!before){
    const known=older.find(entry=>applied(entry)&&!inactive(entry)&&Object.prototype.hasOwnProperty.call(entry.patch,key));
    if(known)value=known.patch[key];
    else if(key==='estadoVisor'&&row.estadoVisorAnterior)value=row.estadoVisorAnterior;
   }else{
    for(const entry of older){
     if(!applied(entry)||!Object.prototype.hasOwnProperty.call(entry.patch,key))continue;
     if(!inactive(entry))break;
     const after=entry.raw.assetAfter||entry.patch;
     if(!sameField(key,value,after[key]))break;
     if(entry.raw.assetBefore)value=entry.raw.assetBefore[key];
     else{
      const known=older.slice(older.indexOf(entry)+1).find(previous=>applied(previous)&&!inactive(previous)&&Object.prototype.hasOwnProperty.call(previous.patch,key));
      value=known?known.patch[key]:undefined;
     }
    }
   }
   if(value===undefined)delete result[key];else result[key]=value;
  }
  if(isRetiredState(result.estado))result.ubicacion='Desechado/a';
  result.disponibleEntrega=operationStatus(result);
  return result;
 }
 // Las acciones conservan su prioridad; las novedades nuevas avanzan por su fecha y hora efectiva.
 function comparePendingNovelties(a,b){
  const actions=Number(!!b.noveltyAction)-Number(!!a.noveltyAction);
  if(actions)return actions;
  const stamp=row=>millis(row.updatedAt||row.createdAt);
  const occurred=row=>row.datedNovelty||row.fechaNovedad&&row.horaNovedad
   ?millis(text(row.fechaNovedad)+'T'+text(row.horaNovedad)+':00-05:00'):stamp(row);
  return (!a.noveltyAction?occurred(a)-occurred(b):0)||stamp(a)-stamp(b)||text(a.occurredAt).localeCompare(text(b.occurredAt));
 }
 // Orden por fecha de la novedad.
 function applyDatedNovelty(asset,row){
  const day=text(row.fechaNovedad),time=text(row.horaNovedad),priorDay=text(asset.fechaNovedad);
  if(row.historyOnly||!day||day<priorDay||(day===priorDay&&time<=text(asset.horaNovedad||'00:00').slice(0,5)))return null;
  const warehouseAt=warehouseTime(asset);
  if(warehouseAt&&millis(eventTime(row))<=warehouseAt)return null;
  if(isLossNotice(row.descripcion)&&retired(asset))return null;
  const result={...asset,fechaNovedad:day,horaNovedad:time,descripcionNovedad:row.descripcion,currentNoveltyId:row.id,...custodyPatch('novelty',row,asset)};
  for(const [source,target] of Object.entries(noveltyFields))if(text(row[source]))result[target]=text(row[source]);
  if(isLossNotice(row.descripcion))Object.assign(result,lossFields());
  if(text(row.areaAsignada))result.areaAsignadaRevision={value:result.areaAsignada,at:eventTime(row)};
  if(isRetiredState(result.estado))result.ubicacion='Desechado/a';
  result.disponibleEntrega=operationStatus(result);
  return result;
 }
 function project(asset,data={}){
  const actions=(data.novelties||[]).filter(row=>row.assetId===asset.id&&row.syncState==='pending'&&row.noveltyAction?.status==='pending')
   .sort((a,b)=>millis(a.noveltyAction.requestedAt)-millis(b.noveltyAction.requestedAt));
  const processed=new Set(asset.pendingNoveltyActions||[]);
  for(const row of actions){
   if(processed.has(row.noveltyAction.id))continue;
   if(!row.noveltyAction.localOnly||asset.currentNoveltyId===row.id)asset=restoreNovelty(asset,row,data);
   processed.add(row.noveltyAction.id);
  }
  if(processed.size)asset={...asset,pendingNoveltyActions:[...processed]};
  const events=timeline(data,asset.id);
  // Novedades confirmadas.
  const lost=isLost(asset),warehouseAt=warehouseTime(asset);
  const eligible=events.filter(e=>!e.raw.datedNovelty&&!e.raw.historyOnly&&e.epoch>=warehouseAt&&
   (e.kind==='novelty'?!(lost&&e.pending&&e.raw.syncError):validMovement(e.raw)));
  const active=eligible.filter(e=>!e.reversed);
  let latest=active[0],result={...asset};
  // Prioridad del movimiento original.

  const linkedSnapshot=!asset.currentNoveltyId&&eligible.some(e=>e.date===asset.fechaNovedad&&e.time===asset.horaNovedad&&norm(e.title)===norm(asset.descripcionNovedad));
  const snapshotTime=!linkedSnapshot&&asset.fechaNovedad?millis(eventTime(asset)):0;
  const coversSnapshot=epoch=>asset.currentNoveltyId?Math.floor(epoch/60000)>Math.floor(snapshotTime/60000):epoch>=snapshotTime;
  // Precisión de fechas y horas.
  const immediateIncome=latest?.kind==='income'&&lost&&latest.epoch>snapshotTime;
  if(latest&&latest.epoch&&(coversSnapshot(latest.epoch)||immediateIncome)){
   Object.assign(result,{fechaNovedad:latest.date,horaNovedad:latest.time,descripcionNovedad:latest.title,documentoResponsable:latest.responsible.document,nombreResponsable:latest.responsible.name,documentoBodeguero:latest.warehouse.document,nombreBodeguero:latest.warehouse.name});
   if(!retired(asset)&&latest.location)result.ubicacion=latest.kind==='assignment'?assignmentLocation(latest.raw,latest.responsible):latest.location;

   if(!retired(asset)){
    // Una novedad puede cambiar solo uno de los dos campos. Un traslado fija ambos.
    const custody={};
    for(const entry of active){
     if(!entry.epoch||!(coversSnapshot(entry.epoch)||(entry===latest&&immediateIncome)))break;
     const changes=custodyPatch(entry.kind,entry.raw);
     for(const key of custodyFields)if(key in changes&&!(key in custody))custody[key]=changes[key];
     if(custodyFields.every(key=>key in custody))break;
    }
    Object.assign(result,custody);
   }
   if(!retired(asset)&&latest.kind==='income'&&latest.state)result.estado=latest.state;
   if(asset.currentNoveltyId)delete result.currentNoveltyId;
   // Conservar el estado operativo.
  }
  if(!latest&&linkedSnapshot)Object.assign(result,{fechaNovedad:'',horaNovedad:'',descripcionNovedad:'',documentoResponsable:'',nombreResponsable:'',documentoBodeguero:'',nombreBodeguero:''});
  const movement=active.find(e=>e.kind!=='novelty');
  let assigned=null;
  if(movement&&(coversSnapshot(movement.epoch)||immediateIncome)){
   const backInWarehouse=isPlazaLocation(result.ubicacion);
   if(movement.kind==='assignment'&&!retired(asset)&&!backInWarehouse){assigned={...movement.responsible,area:assignmentArea(movement.raw,movement.responsible)};result.asignadaId=assigned.id;result.areaAsignada=assigned.area||asset.areaAsignada||'';}
   else if(['income','return','mineExit','transfer'].includes(movement.kind)||retired(asset)||backInWarehouse){assigned={id:'',document:'',name:'',area:'',cargo:''};result.asignadaId='';result.areaAsignada='';}
  }
  // Prioridad de la asignación vigente.

  const areaEvent=active.find(event=>['assignment','income','return','mineExit','transfer'].includes(event.kind)||(event.kind==='novelty'&&text(event.raw.areaAsignada)));
  if(areaEvent?.kind==='novelty'&&coversSnapshot(areaEvent.epoch)&&!retired(result)){
   result.areaAsignada=text(areaEvent.raw.areaAsignada);
  }
  // Conservar el área vigente.
  const areaRevision=asset.areaAsignadaRevision;
  if(areaRevision&&millis(areaRevision.at)>0&&millis(areaRevision.at)>=(areaEvent?.epoch||0)&&!retired(result))result.areaAsignada=text(areaRevision.value);
  if(asset.currentNoveltyId&&(!latest||!coversSnapshot(latest.epoch)))
   latest=events.find(event=>event.raw.id===asset.currentNoveltyId);
  const pending=events.filter(e=>e.raw.datedNovelty&&e.pending&&!e.raw.historyOnly&&!e.reversed)
   .sort((a,b)=>comparePendingNovelties(a.raw,b.raw)||a.order-b.order);
  for(const entry of pending){
   const updated=applyDatedNovelty(result,entry.raw);
   if(updated){result=updated;latest=entry;}
  }
  if(isRetiredState(result.estado))result.ubicacion='Desechado/a';
  // Disponibilidad por ubicación.
  result.disponibleEntrega=assigned?.id?'No':operationStatus(result);
  // Compatibilidad de fichas anteriores.
  const lastReport=events.find(e=>!e.reversed&&!e.raw.historyOnly);
  const profileTime=millis(eventTime(result));
  if(lastReport?.kind==='novelty'&&isLossNotice(lastReport.title)&&!retired(result)&&
    (!result.fechaNovedad||lastReport.epoch>profileTime||(lastReport.raw.id&&result.currentNoveltyId===lastReport.raw.id)||
     (lastReport.epoch===profileTime&&!result.currentNoveltyId&&!text(result.descripcionNovedad)))){
   Object.assign(result,{fechaNovedad:lastReport.date,horaNovedad:lastReport.time,descripcionNovedad:lastReport.title,currentNoveltyId:lastReport.raw.id});
   latest=lastReport;
  }
  if(isLost(result))Object.assign(result,lossFields());
  return {asset:result,events,latest,assigned};
 }
 function availableInWarehouse(asset,location,{allowNonOperational=false,allowRetired=false}={}){
  return !asset.deleted&&(allowRetired||!retired(asset))&&!isLost(asset)&&
   isPlazaLocation(location)&&(allowNonOperational||operationStatus(asset,allowRetired)==='Sí');
 }
 function available(asset,data,options){
  const current=project(asset,data).asset;
  return availableInWarehouse(current,current.ubicacion,options);
 }
 // Consulta de activos.
 function batchProjector(data={}){
  const byId=new Map(),byDocument=new Map();
  for(const person of data.personal||[]){
   const id=text(person.id),doc=text(person.documento);
   if(id&&!byId.has(id))byId.set(id,person);
   if(doc&&!byDocument.has(doc))byDocument.set(doc,person);
  }
  const lookupPerson=(id,doc)=>doc?byDocument.get(doc):id&&byId.get(text(id));
  const byAsset=new Map();
  for(const source of ['novelties','blendingIncomes','blendingDeliveries']){
   for(const row of data[source]||[]){
    if(!row?.assetId)continue;
    const id=text(row.assetId);
    if(!byAsset.has(id))byAsset.set(id,{lookupPerson,novelties:[],blendingIncomes:[],blendingDeliveries:[]});
    byAsset.get(id)[source].push(row);
   }
  }
  const empty={lookupPerson};
  return asset=>project(asset,asset.id?(byAsset.get(text(asset.id))||empty):data);
 }
 // Proyección del historial.
 function lossProfiles(data,assets){
  if(!assets.length)return assets;
  const ids=new Set();
  for(const row of data.novelties||[])if(row&&!row.deleted&&!row.historyOnly&&isLossNotice(row.descripcion))ids.add(row.assetId);
  let lookup;
  return assets.map(asset=>{
   if(!asset||asset.deleted||(!ids.has(asset.id)&&!isLost(asset)))return asset;
   if(!lookup)lookup=batchProjector(data);
   const current=lookup(asset).asset;
   if(!isLost(asset)&&!isLost(current))return asset;
   const copy={...asset};
   preserveLastNovelty(copy,current);
   return copy;
  });
 }
 return {currentObservation,reportFields,reportIndex,warehouseArea,isPlazaLocation,lossProfiles,isRetired:retired,isRetiredState,isRetirementNotice,isLossNotice,isLost,lossFields,recover,preserveLastNovelty,timeline,project,batchProjector,comparePendingNovelties,applyDatedNovelty,snapshot,restoreNovelty,localTime,available,availableInWarehouse,damaged,operationStatus,latestIncomeNote,inventoryLocation,assignmentArea,assignmentLocation};
}

// Documentos de SK Web. Las raíces se guardan solo en las propiedades del proyecto.
// El único punto de entrada externo es doPost con la sesión verificada de Web Admin.
const SK_DRIVE_CONFIG_='SK_ADMIN_DRIVE_V1';
const SK_DRIVE_LIMIT_=8*1024*1024;
const SK_DRIVE_MIME_={
 pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',
 txt:'text/plain',csv:'text/csv',zip:'application/zip'
};
function driveFail_(message){throw Object.assign(new Error(message),{driveMessage:true})}
function driveConfig_(){
 const raw=PropertiesService.getScriptProperties().getProperty(SK_DRIVE_CONFIG_);
 return raw?JSON.parse(raw):{revision:'',folders:[]};
}
function driveEmail_(){return DriveApp.getRootFolder().getOwner().getEmail().toLowerCase()}
function driveSettings_(cfg){
 return {revision:cfg.revision,configured:!!cfg.folders.length,folders:cfg.folders,accountEmail:driveEmail_()};
}
function driveId_(id){
 if(typeof id!=='string'||!/^[-_a-zA-Z0-9]{10,180}$/.test(id))driveFail_('El identificador de Drive no es válido.');
 return id;
}
function driveLink_(input){
 const text=typeof input==='string'?input.trim():'';
 const match=text.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?(?:[?#][^\s]*)?$/i);
 if(!match&&!/^[\w-]{10,180}$/.test(text))driveFail_('Copia el enlace de la carpeta en Drive. El enlace de Mi unidad no identifica una carpeta.');
 return driveId_(match?match[1]:text);
}
function driveRoot_(folder,email){
 if(!folder||folder.isTrashed()||folder.getId()===DriveApp.getRootFolder().getId())driveFail_('Selecciona una carpeta compartida de documentos.');
 const ownerEmail=folder.getOwner()?.getEmail()?.toLowerCase();
 if(!ownerEmail||ownerEmail===email)driveFail_('Selecciona una carpeta de la otra cuenta, compartida con SK Web.');
 if(folder.getSharingAccess()!==DriveApp.Access.PRIVATE)driveFail_('La carpeta debe tener acceso general restringido.');
 if(folder.getAccess(email)!==DriveApp.Permission.EDIT)driveFail_('Comparte la carpeta con la cuenta central como Editor.');
 return {id:folder.getId(),name:folder.getName(),ownerEmail};
}
function driveDiscover_(){
 const email=driveEmail_(),folders=[];
 for(const name of ['ACTAS','OFICIOS','Formatos','INFORMES DE GESTIÓN']){
  const it=DriveApp.getFoldersByName(name);
  while(it.hasNext()){
   const folder=it.next();
   try{folders.push(driveRoot_(folder,email))}catch(error){if(!error.driveMessage)throw error}
  }
 }
 return {folders};
}
function driveLocked_(fn){
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(8000))driveFail_('La central está ocupada. Vuelve a intentarlo.');
 try{return fn()}finally{lock.releaseLock()}
}
function driveSave_(q){
 if(!Array.isArray(q.folderUrls)||q.folderUrls.length>24)driveFail_('Elige hasta 24 carpetas para conectar.');
 const email=driveEmail_();
 const folders=[...new Set(q.folderUrls.map(driveLink_))].map(id=>driveRoot_(DriveApp.getFolderById(id),email));
 const cfg={revision:Utilities.getUuid(),folders};
 driveLocked_(()=>{
  if(driveConfig_().revision!==q.revision)driveFail_('Otra sesión cambió la configuración. Vuelve a abrir los ajustes.');
  PropertiesService.getScriptProperties().setProperty(SK_DRIVE_CONFIG_,JSON.stringify(cfg));
 });
 return driveSettings_(cfg);
}
function driveParent_(item){
 const parents=item.getParents();
 if(!parents.hasNext())driveFail_('El elemento no está en las carpetas conectadas.');
 const parent=parents.next();
 if(parents.hasNext())driveFail_('No se pudo verificar la carpeta del elemento.');
 return parent;
}
// Reconstruir la ruta en Drive en cada petición. No se confía en la ruta del cliente.
function drivePath_(cfg,folder){
 const path=[],seen=new Set();
 while(folder&&!folder.isTrashed()){
  const id=folder.getId();
  if(seen.has(id))break;
  seen.add(id);
  const root=cfg.folders.find(f=>f.id===id);
  if(root){
   const live=driveRoot_(folder,driveEmail_());
   if(root.ownerEmail!==live.ownerEmail)driveFail_('La carpeta cambió de propietario. Revisa la conexión.');
   path.unshift({id,name:live.name});
   return [{id:'',name:'Documentos'},...path];
  }
  path.unshift({id,name:folder.getName()});
  folder=driveParent_(folder);
 }
 driveFail_('La carpeta no está disponible.');
}
function driveSkip_(file){
 return file.isTrashed()||file.getMimeType()==='application/vnd.google-apps.shortcut';
}
function driveList_(q,cfg){
 if(q.folderId===''||q.folderId==null){
  const items=cfg.folders.map(f=>({id:f.id,name:f.name,folder:true,mime:'application/vnd.google-apps.folder',size:0,modified:''}));
  return {configured:!!items.length,canUpload:false,path:[{id:'',name:'Documentos'}],items,nextCursor:''};
 }
 const folder=DriveApp.getFolderById(driveId_(q.folderId)),path=drivePath_(cfg,folder);
 const cache=CacheService.getScriptCache(),items=[];
 let dirs=true,token='',nextCursor='';
 if(q.cursor){
  const state=JSON.parse(cache.get('sk-drive:'+driveId_(q.cursor))||'null');
  if(!state||state.id!==q.folderId||state.revision!==cfg.revision)driveFail_('La lista cambió o venció. Actualiza la carpeta.');
  dirs=state.dirs;token=state.token;
 }
 // Los tokens internos de Drive no se envían al navegador.
 let count=0;
 for(;;){
  const it=dirs?(token?DriveApp.continueFolderIterator(token):folder.getFolders()):
   (token?DriveApp.continueFileIterator(token):folder.getFiles());
  while(count<50&&it.hasNext()){
   const item=it.next();count++;
   if(dirs?item.isTrashed():driveSkip_(item))continue;
   items.push({id:item.getId(),name:item.getName(),folder:dirs,modified:item.getLastUpdated().toISOString(),
    mime:dirs?'application/vnd.google-apps.folder':item.getMimeType(),size:dirs?0:item.getSize()});
  }
  if(it.hasNext()){
   nextCursor=Utilities.getUuid();
   cache.put('sk-drive:'+nextCursor,JSON.stringify({revision:cfg.revision,id:q.folderId,dirs,token:it.getContinuationToken()}),900);
   break;
  }
  if(!dirs)break;
  dirs=false;token='';
 }
 return {configured:true,canUpload:true,path,items,nextCursor};
}
function driveSize_(size){
 if(size>SK_DRIVE_LIMIT_)driveFail_('El archivo supera el límite de 8 MB.');
}
function driveDownload_(q,cfg){
 const file=DriveApp.getFileById(driveId_(q.fileId));
 if(!file||driveSkip_(file))driveFail_('El archivo no está disponible.');
 drivePath_(cfg,driveParent_(file));
 const type=file.getMimeType(),native=type.startsWith('application/vnd.google-apps.');
 if(native&&!/^application\/vnd\.google-apps\.(document|spreadsheet|presentation|drawing)$/.test(type))
  driveFail_('Este tipo de archivo de Google no admite descarga desde SK Web.');
 if(!native)driveSize_(file.getSize());
 const bytes=(native?file.getAs('application/pdf'):file.getBlob()).getBytes();
 driveSize_(bytes.length);
 const name=file.getName().replace(/[\\/\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'_');
 return {name:native?name+'.pdf':name,mime:native?'application/pdf':type,base64:Utilities.base64Encode(bytes)};
}
function driveUpload_(q,cfg){
 const name=typeof q.name==='string'?q.name.trim().normalize('NFC'):'';
 const extension=name.match(/^.+\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
 if(!name||name.length>200||/^[.]|[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name))driveFail_('Revisa el nombre del archivo.');
 if(!Object.prototype.hasOwnProperty.call(SK_DRIVE_MIME_,extension))driveFail_('Formato de archivo no admitido.');
 const data=q.base64;
 if(typeof data!=='string'||!data||data.length%4||data.length>4*Math.ceil(SK_DRIVE_LIMIT_/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))
  driveFail_('Envía un archivo válido, de hasta 8 MB.');
 const bytes=Utilities.base64Decode(data);
 driveSize_(bytes.length);
 const blob=Utilities.newBlob(bytes,SK_DRIVE_MIME_[extension],name);
 const folder=DriveApp.getFolderById(driveId_(q.folderId));
 drivePath_(cfg,folder);
 return driveLocked_(()=>{
  if(driveConfig_().revision!==cfg.revision)driveFail_('Las carpetas cambiaron. Vuelve a abrir Documentos.');
  if(folder.getSharingAccess()!==DriveApp.Access.PRIVATE)driveFail_('Solo puedes subir a carpetas con acceso general restringido.');
  const matches=folder.getFilesByName(name);
  while(matches.hasNext())if(!matches.next().isTrashed())driveFail_('Ya existe un archivo con este nombre en la carpeta. Verifica la lista o cambia el nombre.');
  folder.createFile(blob);
  return {name};
 });
}
function adminDrive_(q,auth){
 if(!isAdmin_(auth))throw new Error('Solo los administradores de SK Web pueden usar Documentos de Drive.');
 try{
  const cfg=driveConfig_();
  let result;
  if(q.op==='settings'||q.op==='configure'||q.op==='discover'){
   if(auth.role!=='owner')driveFail_('Solo el administrador maestro puede configurar las carpetas.');
   result=q.op==='settings'?driveSettings_(cfg):q.op==='configure'?driveSave_(q):driveDiscover_();
  }else if(q.op==='list')result=driveList_(q,cfg);
  else if(q.op==='download')result=driveDownload_(q,cfg);
  else if(q.op==='upload')result=driveUpload_(q,cfg);
  else driveFail_('Operación de documentos no admitida.');
  return json_({ok:true,...result});
 }catch(error){
  return json_({ok:false,error:error.driveMessage?error.message:'No se pudo completar la operación en Drive. Verifica la carpeta y los permisos de la cuenta central.'});
 }
}
