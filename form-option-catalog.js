// SK: permisos de criterios v1
// Catálogos de opciones editables desde SK Web Admin.
(()=>{
'use strict';
const RECORD_ID='SYSTEM-FORM-OPTIONS-V1';
const defaults={
  'personal.company':['SK 3.7','DESMIN'],
  'personal.area':['Seguridad física','Desmin - Obras civiles','Producción','Producción - Selectivo (Corteros)','Administrativa'],
  'personal.role':['Operador minero','Operador de seguridad','Escolta','Machinero','Supervisor','No informado'],
  'acta.motive':['DE COMPROMISO','DAR DE BAJA HERRAMIENTAS','INVENTARIO GENERAL','ENTREGA DE ELEMENTOS'],
  'inventory.unit':['Unidad','Par','Rollo'],
  'asset.model.yt':['28','29'],
  'asset.model.autorrescatador':['Oxypro 50'],
  'asset.manufacturer.yt':['Gisi','Irreconocible'],
  'asset.manufacturer.autorrescatador':['Steel pro'],
  'asset.manufacturer.motosierra':['Makita','Stihl'],
  'asset.viewerColor':['Marrón','Azul celeste','Blanco','Negro','Amarillo','Averiado'],
  'asset.owner':['Sandra K','Providencia','El Silencio','Carla','Alianza'],
  'asset.location':['Bodega de Superficie','Bodega de Producción-N. 4','Socavón','Extraviado','Desechado/a'],
  'asset.state.standard':['Operativo/a','Averiado/a','En reparación','No apareció','Por dar de baja','Dado/a de baja','Extraviado'],
  'asset.state.autorrescatador':['Apto según inspección','Pendiente de inspección','No apto – Abierto o activado','No apto – Daño físico visible','No apto – Sello o precinto alterado','No apto – Indicador negro','No apto – Vida útil vencida','En oficina para garantía','Dado de baja'],
  'asset.physicallyMarked':['Sí','No','Desconocido'],
  'asset.deliveryAvailable':['Sí','No'],
  'novelty.description':['Se asigna (si es nueva)','Se entrega (cuando es usada)','Sale fuera de mina a reparación','Sale trasladada a otra mina','Revista física','Encontrada abandonada','Dada de baja mediante acta','Ingresa a bodega superficie de reparación','Se devuelve reparada a mina de procedencia'],
  'delivery.destination':['Operación','Traslado','Reparación','A cargo de ARIS MINING']
};
const labels={
  'asset.class':'Activos · CLASE',
  'acta.motive':'Registro de documentos · Motivo del acta',
  'personal.company':'Personal · Empresa','personal.area':'Personal · Área','personal.role':'Personal · Cargo','inventory.unit':'Inventario · Unidad de medida',
  'asset.model.yt':'Activos · Modelos de YT','asset.model.autorrescatador':'Activos · Modelos de autorrescatador','asset.manufacturer.yt':'Activos · Marca comercial de YT','asset.manufacturer.autorrescatador':'Activos · Marca comercial de autorrescatador','asset.manufacturer.motosierra':'Activos · Marca comercial de motosierra','asset.viewerColor':'Activos · Color del visor','asset.owner':'Activos · Mina propietaria','asset.location':'Activos · Ubicación','asset.state.standard':'Activos · Estados generales','asset.state.autorrescatador':'Activos · Estados de autorrescatador','asset.physicallyMarked':'Activos · Marcación física','asset.deliveryAvailable':'Activos · Disponible para entrega','novelty.description':'Novedades de activos · Tipo de novedad','delivery.destination':'Entregas · Destino'
};
const personalFields=['personal.company','personal.area','personal.role'];
const catalogIndex={
  'SK Web Admin':{
    'Registro de documentos':['acta.motive'],
    'Personal':personalFields,
    'Activos fijos':['asset.class',...Object.keys(defaults).filter(key=>key.startsWith('asset.')),'personal.area'],
    'Novedades de activos':['novelty.description','asset.location','asset.state.standard','asset.state.autorrescatador','asset.viewerColor','personal.area'],
    'Criterios de inventario':['inventory.unit']
  },
  'Plaza Blending':{
    'Entregas':['delivery.destination','personal.area'],
    'Ingresos':['asset.owner','asset.manufacturer.motosierra','personal.area'],
    'Registro de personal':personalFields
  },
  'Producción':{'Bodega':'common','Mecánica':'spare'},
  'Labor':{'Nuevo reporte':personalFields}
};
const clean=value=>String(value||'').trim(),norm=value=>clean(value).toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' '),esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
// Las etiquetas del catálogo pueden cambiar sin cambiar las claves que recibe el servicio.
const aliases={
  'asset.location':{stored:'Bodega de Superficie',label:'Plaza Blending'},
  'novelty.description':{stored:'Ingresa a bodega superficie de reparación',label:'Ingresa a Plaza Blending después de reparación'}
};
function catalogValue(key,value){
  const alias=aliases[key];
  return alias&&[alias.stored,alias.label].some(name=>norm(name)===norm(value))?alias.stored:value;
}
function optionLabel(key,value){
  const alias=aliases[key];
  return alias&&catalogValue(key,value)===alias.stored?alias.label:value;
}
let config=null;
function plazaRecord(){return(window.SKPlaza?.getData?.().inventoryCriteria||[]).find(row=>row.id===RECORD_ID||row.recordType==='formOptions')}
async function adminRecord(){if(typeof all!=='function'||typeof db==='undefined'||!db)return null;return(await all('inventoryCriteria')).find(row=>row.id===RECORD_ID||row.recordType==='formOptions')}
function normalized(raw){const out={};for(const [key,list] of Object.entries(defaults)){const supplied=raw?.options?.[key];out[key]=Array.isArray(supplied)?supplied.map(clean).filter(Boolean):[...list];if(aliases[key])out[key]=[...new Set(out[key].map(value=>catalogValue(key,value)))];if(key==='asset.state.standard')out[key]=[...new Set(out[key].map(value=>norm(value)==='extraviado/a'?'Extraviado':value))];if(key==='inventory.unit'&&!out[key].some(value=>norm(value)==='rollo'))out[key].push('Rollo');if(key==='delivery.destination'&&!out[key].some(value=>norm(value)===norm('A cargo de ARIS MINING')))out[key].push('A cargo de ARIS MINING')}return out}
function values(key,fallback=[]){const list=[...(config?.[key]||defaults[key]||fallback)];return key==='personal.role'?list.sort((a,b)=>a.localeCompare(b,'es',{sensitivity:'base'})):list}
function allowedPersonalAreas(company){return values('personal.area').filter(area=>!(norm(company)==='desmin'&&norm(area)==='produccion - selectivo (corteros)'))}
function validPersonalArea(company,area){return allowedPersonalAreas(company).some(option=>norm(option)===norm(area))}
function options(select,list,{placeholder,attributes,preserveUnknown=false,key}={}){if(!select||select.tagName!=='SELECT')return;const current=select.value,first=placeholder??select.querySelector('option[value=""]')?.textContent??'';select.replaceChildren();if(first){const option=document.createElement('option');option.value='';option.textContent=first;select.append(option)}for(const value of list){const option=document.createElement('option');option.value=value;option.textContent=optionLabel(key,value);if(attributes)for(const [name,v] of Object.entries(attributes(value)||{}))option.dataset[name]=v;select.append(option)}if(preserveUnknown&&current&&![...select.options].some(option=>option.value===current)){const option=document.createElement('option');option.value=current;option.textContent=optionLabel(key,current);select.append(option)}if([...select.options].some(option=>option.value===current))select.value=current}
function combined(keyA,keyB){return values(keyA).map(value=>({value,exclude:'autorrescatador'})).concat(values(keyB).map(value=>({value,only:'autorrescatador'})))}
function apply(){
  for(const form of [document.querySelector('#personalForm'),document.querySelector('#plazaCollaboratorForm')])if(form){options(form.elements.empresa,values('personal.company'));options(form.elements.area,allowedPersonalAreas(form.elements.empresa?.value));options(form.elements.cargo,values('personal.role'));if(form.elements.empresa&&!form.elements.empresa.dataset.areaRule){form.elements.empresa.dataset.areaRule='1';form.elements.empresa.addEventListener('change',()=>options(form.elements.area,allowedPersonalAreas(form.elements.empresa.value)))}}
  options(document.querySelector('#inventoryItemForm [name="unit"]'),values('inventory.unit'));
  const asset=document.querySelector('#assetForm');if(asset){
    const models=values('asset.model.yt').map(value=>({value,only:'yt'})).concat(values('asset.model.autorrescatador').map(value=>({value,only:'autorrescatador'})));
    const brands=values('asset.manufacturer.yt').map(value=>({value,only:'yt'})).concat(values('asset.manufacturer.autorrescatador').map(value=>({value,only:'autorrescatador'})),values('asset.manufacturer.motosierra').map(value=>({value,only:'motosierra'})));
    options(asset.elements.modelo,models.map(row=>row.value),{preserveUnknown:!!asset.elements.id.value,attributes:value=>({classOnly:models.find(row=>row.value===value)?.only||''})});
    options(asset.elements.fabricante,window.SKAssetRules.withUnrecordedOption(brands.map(row=>row.value)),{preserveUnknown:!!asset.elements.id.value,attributes:value=>({classOnly:brands.find(row=>row.value===value)?.only||''})});
    options(asset.elements.estadoVisor,values('asset.viewerColor'));
    options(asset.elements.mina,values('asset.owner'));
    options(asset.elements.ubicacion,values('asset.location'),{key:'asset.location',preserveUnknown:!!asset.elements.id.value});
    const states=combined('asset.state.standard','asset.state.autorrescatador');options(asset.elements.estado,states.map(row=>row.value),{attributes:value=>{const row=states.find(item=>item.value===value);return{classOnly:row?.only||'',classExclude:row?.exclude||''}}});
    options(asset.elements.marcada,values('asset.physicallyMarked'));
    options(asset.elements.disponibleEntrega,values('asset.deliveryAvailable'));
    for(const name of ['modelo','fabricante','estado'])if(asset.elements[name])delete asset.elements[name]._classCatalog;
    if(asset.elements.fabricante)delete asset.elements.fabricante.dataset.brandClass;
    asset.elements.clase?.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const destination=document.querySelector('#deliveryForm [name="destination"]');
  if(destination?.dataset.assignmentArea!=='1')options(destination,values('delivery.destination'),{preserveUnknown:true});
  window.dispatchEvent(new CustomEvent('skweb-options-applied'));
}
async function load(){const raw=window.SKPlaza?plazaRecord():await adminRecord();config=normalized(raw);apply();return config}
const manageCriteria=()=>window.SKAdminAuth?.canManageCriteria?.()===true;
const availableKey=key=>manageCriteria()||!['asset.class','inventory.unit'].includes(key);
function allowedModules(name){
 return Object.fromEntries(Object.entries(catalogIndex[name]||{}).flatMap(([title,fields])=>{
  if(typeof fields==='string')return manageCriteria()?[[title,fields]]:[];
  const allowed=fields.filter(availableKey);
  return allowed.length?[[title,allowed]]:[];
 }));
}
async function changeOption(key,previous,value){
  if(!window.SKAdminAuth?.isAdmin()||!availableKey(key)||!Object.hasOwn(defaults,key))throw new Error('Solo el administrador puede modificar los catálogos.');
  if(key==='acta.motive'&&norm(value)==='no se registro')throw new Error('Este motivo está reservado para actas no elaboradas.');
  value=catalogValue(key,value);
  const record=await new Promise((resolve,reject)=>{
    const tx=db.transaction('inventoryCriteria','readwrite'),table=tx.objectStore('inventoryCriteria');
    let saved,failure;
    const read=table.getAll();
    read.onsuccess=()=>{
      const old=read.result.find(row=>row.id===RECORD_ID||row.recordType==='formOptions');
      if(!window.SKAdminAuth?.isAdmin()||!availableKey(key)||(old?.syncState==='pending'&&old._skPendingUnits&&!manageCriteria())){
        failure=new Error('Se requiere el administrador maestro para este cambio de inventario.');tx.abort();return;
      }
      const options={...old?.options,...normalized(old)},current=options[key],index=current.indexOf(previous);
      if(previous!==null&&index<0)failure=new Error('La opción cambió. Vuelve a abrir el catálogo.');
      else if(value!==null&&current.some((item,i)=>i!==index&&norm(item)===norm(value)))failure=new Error('Esa opción ya existe en este campo.');
      if(failure){tx.abort();return}
      if(previous===null)current.push(value);
      else if(value===null)current.splice(index,1);
      else current[index]=value;
      const time=new Date().toISOString();
      saved={...old,id:RECORD_ID,recordType:'formOptions',options,deleted:true,active:false,createdAt:old?.createdAt||time,updatedAt:time,syncState:'pending'};
      if(key==='inventory.unit'||(old?.syncState==='pending'&&old._skPendingUnits))saved._skPendingUnits=true;
      else delete saved._skPendingUnits;
      try{window.SKRecordLimits?.check(saved,old)}catch(error){failure=error;tx.abort();return}
      table.put(saved);
    };
    tx.oncomplete=()=>resolve(saved);
    tx.onabort=()=>reject(failure||tx.error||new Error('No se pudo guardar el catálogo.'));
  });
  config=normalized(record);apply();window.dispatchEvent(new Event('skweb-local-change'));window.skSyncApi?.schedule?.(300);
}
function mountAdmin(){
  if(window.SKPlaza||document.querySelector('#optionCatalog'))return;
  const main=document.querySelector('main');if(!main)return;
  const section=document.createElement('section');section.id='optionCatalog';section.className='view';
  section.innerHTML=`<div class="sectionHead"><h2>Catálogos de opciones</h2></div><p id="catalogHint" class="hint"></p><div class="catalogLayout">
    <div id="catalogNavigation" hidden>
      <fieldset><legend>Aplicación</legend><div id="catalogApps" class="catalogChoices"></div></fieldset>
      <fieldset id="catalogModuleBox" hidden><legend>Módulo</legend><div id="catalogModules" class="catalogChoices"></div></fieldset>
    </div><label id="catalogField" hidden>CAMPO<select id="catalogGroup"></select></label><form id="catalogAdd" hidden><label><span id="catalogValueLabel">NUEVA OPCIÓN</span><input name="value" autocomplete="off" required></label><button type="submit">AGREGAR OPCIÓN</button></form><form id="catalogCargoSearch" hidden><label>BUSCAR CARGO<input name="query" type="search" autocomplete="off" maxlength="120" placeholder="Escribe el cargo que necesitas" required></label><button type="submit">BUSCAR</button></form><p id="catalogStatus" class="hint" role="status" aria-live="polite"></p><button id="catalogCargoAdd" type="button" hidden></button><div id="catalogList" class="catalogList"></div></div>`;
  main.append(section);
  const style=document.createElement('style');style.textContent='.catalogLayout{display:grid;gap:14px}.catalogLayout [hidden]{display:none!important}.catalogLayout>label{max-width:620px}.catalogLayout form{grid-template-columns:minmax(0,1fr) auto;align-items:end}.catalogLayout form button{grid-column:auto}.catalogList{display:grid;gap:8px}.catalogOption{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 13px;background:#fff;border:1px solid #dbe2e8;border-radius:9px;overflow-wrap:anywhere}.catalogOption button{background:#fff;color:#922;border:1px solid #c99}#catalogCargoAdd{justify-self:start;max-width:100%;min-height:48px;padding:12px 18px;background:#173d59;color:#fff;border:0;border-radius:9px;font:inherit;font-weight:800;white-space:normal;overflow-wrap:anywhere}@media(max-width:720px){.catalogLayout form{grid-template-columns:1fr}.catalogLayout form button{grid-column:1}}';
  style.textContent+=`
    #catalogNavigation{display:grid;gap:12px}
    #catalogNavigation fieldset{margin:0;padding:0;min-width:0;border:0}
    #catalogNavigation legend{margin-bottom:6px;font-weight:750}
    .catalogChoices{display:flex;flex-wrap:wrap;gap:8px}
    .catalogChoices button{min-height:44px;padding:8px 16px;border:1px solid #a8bcc9;background:white;color:#173d59}
    .catalogChoices button[aria-pressed="true"]{background:#173d59;color:white;border-color:#173d59}
    .catalogOption>span{flex:1;min-width:0}.catalogOptionActions{display:flex;gap:6px;flex-wrap:wrap}
    .catalogOption button[data-edit-option]{color:#173d59;border-color:#a8bcc9}
    @media(max-width:480px){.catalogChoices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.catalogChoices button{padding:8px}.catalogOption{flex-wrap:wrap}}
  `;document.head.append(style);
  const group=section.querySelector('#catalogGroup'),list=section.querySelector('#catalogList'),addForm=section.querySelector('#catalogAdd'),searchForm=section.querySelector('#catalogCargoSearch'),query=searchForm.elements.query,addCargo=section.querySelector('#catalogCargoAdd'),status=section.querySelector('#catalogStatus');
  const navigation=section.querySelector('#catalogNavigation'),apps=section.querySelector('#catalogApps'),modules=section.querySelector('#catalogModules');
  const choiceButtons=names=>names.map(name=>`<button type="button" data-choice="${esc(name)}" aria-pressed="false">${esc(name)}</button>`).join('');
  const drawApps=()=>{apps.innerHTML=choiceButtons(Object.keys(catalogIndex).filter(name=>Object.keys(allowedModules(name)).length))};
  let appName='';
  function setFields(keys){
    group.replaceChildren(...keys.map(key=>new Option(labels[key].split(' · ').at(-1),key)));
    group.value=keys[0]||'';
    addForm.reset();
  }
  function selectApp(name){
    appName=name;
    for(const button of apps.children)button.setAttribute('aria-pressed',String(button.dataset.choice===name));
    modules.innerHTML=choiceButtons(Object.keys(allowedModules(name)));
    section.querySelector('#catalogModuleBox').hidden=!name;
    setFields([]);
  }
  apps.addEventListener('click',event=>{
    const button=event.target.closest('[data-choice]');
    if(!button||!window.SKAdminAuth?.isAdmin())return;
    selectApp(button.dataset.choice);draw();
  });
  modules.addEventListener('click',event=>{
    const button=event.target.closest('[data-choice]');
    if(!button||!window.SKAdminAuth?.isAdmin())return;
    const fields=allowedModules(appName)[button.dataset.choice];if(!fields)return;
    for(const item of modules.children)item.setAttribute('aria-pressed',String(item===button));
    if(typeof fields==='string'){if(!manageCriteria())return;
      window.SKInventoryAdmin.openKind(fields);window.SKAdminNav.go('inventoryItems');return;
    }
    setFields(fields);draw();
  });
  let searchToken='',searchedValue='',matches=[],busy=false,role='';
  const assistant=()=>window.SKAdminAuth?.ready()&&!window.SKAdminAuth.isAdmin();
  const invalidateSearch=()=>{searchToken='';searchedValue='';matches=[];addCargo.hidden=true;list.replaceChildren();status.textContent='Busca el cargo antes de agregarlo.'};
  const setBusy=value=>{busy=value;query.disabled=value;searchForm.querySelector('button').disabled=value;addCargo.disabled=value};
  let classListVersion=0;
  async function drawClasses(){if(!manageCriteria())return;
    const version=++classListVersion;
    list.textContent='Cargando clases…';
    if(typeof db==='undefined'||!db)return;
    try{
      const rows=await window.SKAssetAdminUI.activeClassCriteria();
      if(version!==classListVersion||!manageCriteria())return;
      list.innerHTML=rows.map(row=>`<div class="catalogOption"><span>${esc(row.name)}</span></div>`).join('')||'<p class="hint">Aún no hay clases de activo.</p>';
    }catch(error){if(version===classListVersion)list.textContent='No se pudieron cargar las clases. '+error.message}
  }
  const draw=()=>{
    ++classListVersion;
    const owner=window.SKAdminAuth?.isAdmin(),nextRole=manageCriteria()?'owner':owner?'admin':assistant()?'assistant':'';
    if(role!==nextRole){role=nextRole;drawApps();invalidateSearch();query.value='';selectApp('');if(assistant())setFields(['personal.role'])}
    const fieldSelected=Boolean(group.value);
    navigation.hidden=!owner;section.querySelector('#catalogField').hidden=!fieldSelected;
    group.disabled=!owner;addForm.hidden=!owner||!fieldSelected;searchForm.hidden=!assistant();
    section.querySelector('h2').textContent=owner?'Catálogos de opciones':'Catálogo de cargos';
    const hint=section.querySelector('#catalogHint');
    hint.hidden=owner&&!fieldSelected;
    hint.textContent=owner?'Los cambios se aplican a los registros nuevos. Los anteriores conservan el valor guardado.':'Puedes agregar cargos después de buscarlos, si no hay coincidencias. La búsqueda requiere conexión. Los cargos existentes solo los puede modificar el administrador.';
    if(owner){
      addCargo.hidden=true;status.textContent='';
      const isClass=group.value==='asset.class';
      section.querySelector('#catalogValueLabel').textContent=isClass?'NUEVA CLASE':'NUEVA OPCIÓN';
      addForm.querySelector('button').textContent=isClass?'AGREGAR CLASE':'AGREGAR OPCIÓN';
      if(isClass){
        hint.textContent='Escribe el nombre de la clase y continúa a Criterios de inventario para configurarla y guardarla.';
        drawClasses();return;
      }
      list.innerHTML=!fieldSelected?'':values(group.value).map(value=>`<div class="catalogOption"><span>${esc(optionLabel(group.value,value))}</span><div class="catalogOptionActions">${group.value==='acta.motive'?`<button type="button" data-edit-option="${esc(value)}">EDITAR</button>`:''}<button type="button" data-remove-option="${esc(value)}">RETIRAR</button></div></div>`).join('')||'<p class="hint">Este campo no tiene opciones activas.</p>';
    }
    else{list.innerHTML=matches.map(value=>`<div class="catalogOption"><span>${esc(value)}</span></div>`).join('');addCargo.hidden=!assistant()||!searchToken||busy}
  };
  group.addEventListener('change',()=>{addForm.reset();draw()});
  query.addEventListener('input',invalidateSearch);
  searchForm.addEventListener('submit',async event=>{
    event.preventDefault();if(!assistant()||busy)return;
    const value=clean(query.value);invalidateSearch();if(!value)return;
    setBusy(true);status.textContent='Buscando en el catálogo…';
    try{
      const result=await window.SKAdminAuth.request('adminCargoSearch',{query:value});
      if(!assistant()||clean(query.value)!==value)return;
      matches=result.matches||[];searchedValue=result.value;searchToken=matches.length?'':result.searchToken||'';
      status.textContent=matches.length?'Estos cargos ya están disponibles. Si necesitas otro, escribe su nombre completo y vuelve a buscar.':searchToken?'No se encontraron coincidencias. Puedes agregar el cargo buscado.':'No fue posible confirmar la búsqueda. Intenta de nuevo.';
      addCargo.textContent=`AGREGAR CARGO: ${searchedValue||value}`;
    }catch(error){status.textContent='No se pudo consultar el catálogo. '+error.message}
    finally{setBusy(false);draw()}
  });
  addCargo.addEventListener('click',async()=>{
    if(!assistant()||busy||!searchToken||norm(query.value)!==norm(searchedValue))return;
    const ticket=searchToken;setBusy(true);addCargo.hidden=true;status.textContent='Guardando cargo…';
    let saved=false;
    try{
      const result=await window.SKAdminAuth.request('adminCargoAdd',{searchToken:ticket});saved=true;searchToken='';
      await put('inventoryCriteria',result.record);config=normalized(result.record);apply();matches=[result.value];
      status.textContent=`Cargo agregado: ${result.value}. Ya está disponible en los formularios.`;
      window.skSyncApi?.schedule?.(300);
    }catch(error){searchToken='';status.textContent=saved?'El cargo se guardó en el catálogo central. Sincroniza para actualizar los formularios.':'No se pudo agregar el cargo. '+error.message+' Vuelve a buscar antes de agregar.';if(saved)window.skSyncApi?.schedule?.(300)}
    finally{setBusy(false);draw()}
  });
  addForm.addEventListener('submit',async event=>{
    event.preventDefault();if(!window.SKAdminAuth?.isAdmin())return;
    const form=event.currentTarget,value=clean(form.elements.value.value),key=group.value;
    if(!value||!key||!availableKey(key)||form.inert)return;
    form.inert=true;
    try{
      if(key==='asset.class')await window.SKInventoryAdmin.openNewClass(value);
      else await changeOption(key,null,value);
      if(group.value===key&&clean(form.elements.value.value)===value)form.reset();
      draw();
    }catch(error){alert(error.message)}finally{form.inert=false}
  });
  list.addEventListener('click',async event=>{
    const button=event.target.closest('[data-remove-option],[data-edit-option]');if(!button||!window.SKAdminAuth?.isAdmin())return;
    const key=group.value,previous=button.dataset.editOption??button.dataset.removeOption;
    let value=null;
    if(button.hasAttribute('data-edit-option')){
      value=clean(prompt('Nuevo nombre del motivo del acta',previous));
      if(!value||value===previous)return;
    }else if(!confirm(`¿Retirar “${optionLabel(key,previous)}” de las opciones disponibles?\n\nLos registros históricos conservarán este valor.`))return;
    try{await changeOption(key,previous,value);draw()}catch(error){alert(error.message)}
  });
  const refreshClasses=()=>{if(group.value==='asset.class'&&manageCriteria())drawClasses()};
  window.addEventListener('skweb-db-ready',refreshClasses);
  window.addEventListener('skweb-inventory-refresh',refreshClasses);
  window.SKFormOptions.render=draw;window.addEventListener('skadmin-permissions',draw);draw();
}
window.SKFormOptions={values,optionLabel,catalogValue,allowedPersonalAreas,validPersonalArea,load,apply,mountAdmin,labels,defaults};
if(document.currentScript?.hasAttribute?.('data-options-only'))return;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{mountAdmin();load().then(()=>window.SKFormOptions.render?.())},{once:true});else{mountAdmin();load().then(()=>window.SKFormOptions.render?.())}
window.addEventListener('load',()=>setTimeout(()=>load().then(()=>window.SKFormOptions.render?.()),500),{once:true});
window.addEventListener('skweb-db-ready',load);
window.addEventListener('skweb-synced',()=>load().then(()=>window.SKFormOptions.render?.()));
window.addEventListener('skplaza-synced',load);
})();

