(()=>{
 const documentKey=value=>String(value||'').normalize('NFKC').replace(/[.\s-]/g,'').toUpperCase();
  'use strict';
  const $=selector=>document.querySelector(selector),dialog=$('#collaboratorDialog'),form=$('#plazaCollaboratorForm'),recipientId=$('#recipientId'),incomeCollaboratorId=$('#incomeCollaboratorId');
  const people=()=>window.SKPlaza?.getData()?.personal||[],personName=person=>String(person?.nombre||[person?.primerNombre,person?.segundoNombre,person?.primerApellido,person?.segundoApellido].filter(Boolean).join(' ')).trim(),label=person=>personName(person),norm=value=>String(value||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  function loadFormOptions(){if(window.SKFormOptions)return window.SKFormOptions.load();if(document.querySelector('script[data-form-options]'))return;const script=document.createElement('script');script.src='../form-option-catalog.js?v=20261126-activos-baja';script.dataset.formOptions='1';script.onload=()=>window.SKFormOptions?.load();document.body.appendChild(script)}
  loadFormOptions();setInterval(()=>window.SKFormOptions?.load(),30000);
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  function ensurePersonalStyles(){if($('#personalStyles'))return;const style=document.createElement('style');style.id='personalStyles';style.textContent='.homeActions [data-home-view="personal"]{order:3;grid-column:1/-1;position:relative;justify-content:center;text-align:center;background:linear-gradient(145deg,#e8f0f5,#c7d9e5);color:#173d59;border:1px solid #abc2d1}.homeActions [data-home-view="personal"] span{position:absolute;right:24px}.personalHead{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:14px}.personalHead h2,.personalHead p{margin:0}.personalHead p{margin-top:5px;color:#667085}.personalHead button{background:#173d59;color:#fff}.personalList{display:grid;gap:10px;margin-top:12px}.personalList article{display:flex;align-items:center;justify-content:space-between;gap:14px;border:1px solid #d7e0e7;border-radius:10px;padding:12px;background:#fff}.personalList article>div{display:grid;gap:4px}.personalList span{color:#52687a}.personalList small{color:#a06018;font-weight:750}.personalList article.incompletePerson{border-color:#dfbb85;background:#fffaf2}.personalList [data-person-edit]{min-width:88px;background:#eef3f7;color:#173d59;border:1px solid #b9c8d3}#editRecipientBtn:not([hidden]),#editIncomeCollaborator:not([hidden]){background:#fff4df!important;color:#7a4a0b!important;border-color:#dfb46f!important}@media(max-width:720px){.homeActions [data-home-view="personal"]{grid-column:1/-1}.personalHead,.personalList article{align-items:stretch;flex-direction:column}.personalHead button,.personalList [data-person-edit]{width:100%}}';document.head.append(style)}
  function splitName(person){if(person.primerNombre&&person.primerApellido)return person;const parts=String(person.nombre||'').trim().split(/\s+/).filter(Boolean);return{...person,primerNombre:parts[0]||'',segundoNombre:parts.length>3?parts.slice(1,-2).join(' '):parts.length===3?parts[1]:'',primerApellido:parts.length>3?parts.at(-2):parts.length===2?parts[1]:parts.at(-1)||'',segundoApellido:parts.length>3?parts.at(-1):''}}
  const personKey=person=>String(person?.id||person?.documento||person?.document||'');
  const activePeople=()=>people().filter(person=>!person.deleted&&person.active!==false);
  const canEditPerson=person=>['plaza_assistant','plaza_supervisor','plaza_admin'].includes(window.SKPlaza?.getUser?.()?.role)||Boolean(person?.syncState==='pending'&&person.pendingOperation==='create');
  const resolve=search=>{const value=norm(search?.value);if(!value)return null;const matches=activePeople().filter(person=>norm(label(person))===value||norm(person.documento)===value||norm(person.nombre)===value);return matches.length===1?matches[0]:null};
  const matchingPeople=search=>{const query=norm(search?.value);return (query?activePeople().filter(person=>norm([person.documento,person.document,personName(person)].join(' ')).includes(query)):activePeople()).sort((a,b)=>personName(a).localeCompare(personName(b),'es',{sensitivity:'base'}))};
  function bindMineCarrier(){
    const field=$('#mineCarrierField'),search=$('#mineCarrierSearch'),results=$('#mineCarrierResults');
    if(!field||!search||!results)return;
    const selected=search.form.elements.carrierId;
    let active=-1;
    function close(){
      results.hidden=true;active=-1;search.setAttribute('aria-expanded','false');search.removeAttribute('aria-activedescendant');
    }
    function draw(){
      const matches=matchingPeople(selected.value?null:search).filter(person=>person.id).slice(0,60);
      results.innerHTML=matches.map((person,index)=>'<button type="button" tabindex="-1" role="option" id="mineCarrierOption-'+index+'" data-carrier-id="'+esc(person.id)+'" aria-selected="'+(person.id===selected.value)+'"><strong>'+esc(personName(person))+'</strong><small>'+esc(person.documento||person.document||'')+'</small></button>').join('')||'<p role="status">No hay colaboradores que coincidan.</p>';
      active=-1;results.hidden=false;search.removeAttribute('aria-activedescendant');search.setAttribute('aria-expanded','true');
    }
    function change(id){
      selected.value=id;selected.dispatchEvent(new Event('change',{bubbles:true}));
    }
    function choose(button){
      const person=activePeople().find(row=>row.id===button.dataset.carrierId);
      if(!person){change('');draw();return}
      search.value=[personName(person),person.documento||person.document].filter(Boolean).join(' · ');
      change(person.id);close();
    }
    search.addEventListener('focus',()=>{if(selected.value)search.select();draw()});
    search.addEventListener('click',()=>{if(results.hidden){if(selected.value)search.select();draw()}});
    search.addEventListener('input',()=>{change('');draw()});
    search.addEventListener('keydown',event=>{
      if(event.key==='Escape'||event.key==='Tab'){close();return}
      if(!['Enter','ArrowUp','ArrowDown'].includes(event.key))return;
      if(event.key==='Enter'&&results.hidden)return;
      event.preventDefault();if(results.hidden)draw();
      const options=results.querySelectorAll('[data-carrier-id]');if(!options.length)return;
      if(event.key==='Enter'){
        const option=options[active]||(options.length===1&&options[0]);if(option)choose(option);return;
      }
      const step=event.key==='ArrowDown'?1:-1;
      options[active]?.classList.remove('isActive');
      active=active<0?(step>0?0:options.length-1):(active+step+options.length)%options.length;
      const option=options[active];option.classList.add('isActive');search.setAttribute('aria-activedescendant',option.id);option.scrollIntoView({block:'nearest'});
    });
    results.addEventListener('mousedown',event=>event.preventDefault());
    results.addEventListener('click',event=>{const button=event.target.closest('[data-carrier-id]');if(button)choose(button)});
    document.addEventListener('click',event=>{if(!results.hidden&&!field.contains(event.target))close()});
    search.form.addEventListener('reset',()=>{selected.value='';close()});
  }
  bindMineCarrier();
  function missingFields(person){if(!person)return[];const full=splitName(person),missing=[];if(!String(full.documento||'').trim())missing.push('documento');if(!String(full.primerNombre||'').trim())missing.push('primer nombre');if(!String(full.primerApellido||'').trim())missing.push('primer apellido');if(!String(full.empresa||'').trim())missing.push('empresa');if(!String(full.area||'').trim())missing.push('área');if(!String(full.cargo||'').trim()||full.cargo==='No informado')missing.push('cargo');return missing}
  function bindRecipientSearch(){
    const search=$('#recipientSearch'),panel=$('#recipientResults'),options=$('#recipientOptions'),field=search.closest('label');
    let active=-1,reopening=false;
    function expand(open){
      active=-1;panel.hidden=!open;
      search.setAttribute('aria-expanded',String(open));
      search.removeAttribute('aria-activedescendant');
    }
    function close(){expand(false)}
    function restoreSelection(){
      if(!reopening)return;
      reopening=false;close();
      const info=$('#recipientInfo');
      if(info&&recipientId.value){info.hidden=false;return info}
    }
    search.form.addEventListener('click',event=>{
      const summary=event.target.closest('button#recipientInfo');
      if(!summary)return;
      reopening=true;
      summary.hidden=true;
      search.focus();
      search.select();
    });
    search.addEventListener('blur',restoreSelection);
    function draw(){
      const rows=matchingPeople(reopening?null:search);
      options.innerHTML=rows.map((person,index)=>{
        const key=personKey(person);
        return '<button type="button" role="option" tabindex="-1" id="recipientOption-'+index+'" aria-selected="'+(key===recipientId.value)+'" data-recipient-id="'+esc(key)+'"><b>'+esc(personName(person))+'</b><span>'+esc(person.documento||person.document||'')+'</span></button>';
      }).join('');
      panel.scrollTop=0;
      expand(rows.length>0);
    }
    function choose(button){
      const person=activePeople().find(row=>personKey(row)===button.dataset.recipientId);
      if(!person){draw();return}
      reopening=false;
      search.value=personName(person);recipientId.value=personKey(person);
      close();showRecipientInfo(person);updateDeliveryRegisterButton();updateDeliveryEditButton();
      if(search.form.dataset.deliveryMode==='assignment')$('#recipientInfo').focus({preventScroll:true});
      window.SKPlaza?.validateDeliveryRecipient?.(recipientId.value);
    }
    search.addEventListener('focus',draw);
    search.addEventListener('click',()=>{if(panel.hidden)draw()});
    search.addEventListener('input',()=>{
      reopening=false;
      recipientId.value=personKey(resolve(search));
      if(!recipientId.value)showRecipientInfo(null);
      draw();updateDeliveryRegisterButton();updateDeliveryEditButton();
    });
    search.addEventListener('change',()=>{
      // Al salir del campo, conservar el ID elegido incluso si hay homónimos.
      const selected=activePeople().find(row=>personKey(row)===recipientId.value);
      if(selected&&personName(selected)===search.value){showRecipientInfo(selected);return}
      const person=resolve(search);
      recipientId.value=personKey(person);showRecipientInfo(person);
      updateDeliveryRegisterButton();updateDeliveryEditButton();
    });
    search.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='Escape'&&(!panel.hidden||reopening)){
        event.preventDefault();close();restoreSelection()?.focus({preventScroll:true});return;
      }
      if(event.key==='Tab'){close();return}
      if(!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
      if(event.key==='Enter'&&panel.hidden)return;
      event.preventDefault();
      if(panel.hidden)draw();
      const rows=options.children;
      if(!rows.length)return;
      if(event.key==='Enter'){
        const button=rows[active]||(rows.length===1&&rows[0]);
        if(button)choose(button);
        return;
      }
      rows[active]?.classList.remove('isActive');
      const step=event.key==='ArrowDown'?1:-1;
      active=active<0?(step>0?0:rows.length-1):(active+step+rows.length)%rows.length;
      const button=rows[active];button.classList.add('isActive');
      search.setAttribute('aria-activedescendant',button.id);
      button.scrollIntoView({block:'nearest'});
    });
    options.addEventListener('mousedown',event=>event.preventDefault());
    options.addEventListener('click',event=>{
      const button=event.target.closest('[data-recipient-id]');
      if(button){event.preventDefault();choose(button)}
    });
    function closeOutside(event){if(!panel.hidden&&!field.contains(event.target))close()}
    document.addEventListener('pointerdown',closeOutside);
    document.addEventListener('focusin',closeOutside);
    search.form.addEventListener('reset',()=>{
      reopening=false;close();
      const info=$('#recipientInfo');if(info)info.hidden=true;
    });
    return close;
  }
  function ensureRecipientInfo(){
    const search=$('#recipientSearch'),labelEl=search?.closest('label');
    if(!labelEl)return null;
    const summary=search.form.dataset.deliveryMode==='assignment',old=$('#recipientInfo');
    if(old&&(old.tagName==='BUTTON')===summary)return old;
    const info=document.createElement(summary?'button':'div');
    info.id='recipientInfo';info.hidden=true;
    if(summary){
      info.type='button';info.className='recipientSummary';info.title='Cambiar receptor';
      info.innerHTML='<span><span>RECEPTOR</span><strong data-recipient-name></strong></span>'+
        '<span><span>DOCUMENTO</span><strong data-recipient-document></strong></span>'+
        '<span><span>CARGO</span><strong data-recipient-role></strong></span>'+
        '<span><span>EMPRESA</span><strong data-recipient-company></strong></span>';
    }else{
      info.className='recipientInfo';
      info.innerHTML='<label>DOCUMENTO<input id="recipientDocument" type="text" readonly tabindex="-1"></label><label>EMPRESA DEL FUNCIONARIO<input id="recipientEmployerInfo" type="text" readonly tabindex="-1"></label>';
    }
    if(old)old.replaceWith(info);else labelEl.after(info);
    return info;
  }
  function showRecipientInfo(person){
    window.SKPlaza?.recipientDestinationChanged?.();
    const info=ensureRecipientInfo();if(!info)return;
    const number=person?.documento||person?.document||'',company=person?.empresa||person?.EMPRESA||'';
    if(info.tagName==='BUTTON'){
      const name=person?personName(person):'',role=person?.cargo||person?.CARGO||'';
      info.querySelector('[data-recipient-name]').textContent=name||'—';
      info.querySelector('[data-recipient-document]').textContent=number||'—';
      info.querySelector('[data-recipient-role]').textContent=role||'—';
      info.querySelector('[data-recipient-company]').textContent=company||'—';
      info.setAttribute('aria-label',`Cambiar receptor. ${name}. Documento ${number}. Cargo ${role}. Empresa del funcionario ${company}.`);
    }else{
      $('#recipientDocument').value=number;
      $('#recipientEmployerInfo').value=company;
    }
    info.hidden=!person;
  }
  function ensureRecipientNoMatch(){if($('#recipientNoMatch'))return $('#recipientNoMatch');const search=$('#recipientSearch'),labelEl=search?.closest('label');if(!labelEl)return null;const box=document.createElement('div');box.id='recipientNoMatch';box.className='recipientNoMatch';box.hidden=true;box.innerHTML='<span>SIN COINCIDENCIAS</span>';labelEl.after(box);box.append($('#newRecipientBtn'));return box}
  function updateDeliveryRegisterButton(){const search=$('#recipientSearch'),button=$('#newRecipientBtn'),box=ensureRecipientNoMatch(),query=norm(search?.value);if(!button||!box)return;const show=Boolean(query&&matchingPeople(search).length===0);box.hidden=!show;button.hidden=!show;button.textContent='REGISTRAR COLABORADOR'}
  function updateDeliveryEditButton(){const button=$('#editRecipientBtn');if(!button)return;button.hidden=true;button.disabled=true;button.onclick=null;button.textContent='EDITAR COLABORADOR'}
  const incomeSupplier=window.SKPlaza.incomeSupplier;
  const matchesSupplier=search=>norm(incomeSupplier.nombre).includes(norm(search?.value));
  const resolveIncome=search=>norm(search.value)===norm(incomeSupplier.nombre)?incomeSupplier:resolve(search);
  function ensureIncomeResults(){
    if($('#incomeCollaboratorResults'))return $('#incomeCollaboratorResults');
    const search=$('#incomeCollaboratorSearch'),field=search?.closest('label');
    if(!field)return null;
    const box=document.createElement('div');
    box.id='incomeCollaboratorResults';box.className='recipientResults';box.hidden=true;field.append(box);
    box.addEventListener('mousedown',event=>event.preventDefault());
    box.addEventListener('click',event=>{
      const button=event.target.closest('[data-income-collaborator-id]');
      if(!button)return;
      const id=button.dataset.incomeCollaboratorId;
      const source=id===incomeSupplier.id?incomeSupplier:activePeople().find(person=>personKey(person)===id);
      if(!source)return;
      search.value=personName(source);incomeCollaboratorId.value=id;box.hidden=true;
      showIncomeInfo(source);updateIncomeRegisterButton();updateIncomeEditButton();
      window.SKPlaza.validateIncomeCollaborator(id,{announce:false});
    });
    return box;
  }
  function renderIncomeResults(){
    const search=$('#incomeCollaboratorSearch'),box=ensureIncomeResults();
    if(!search||!box)return;
    const rows=matchingPeople(search).slice(0,60);
    const supplier=matchesSupplier(search)?`<button type="button" class="incomeSupplierOption" data-income-collaborator-id="${esc(incomeSupplier.id)}"><b>${esc(incomeSupplier.nombre)}</b></button>`:'';
    box.innerHTML=supplier+rows.map(person=>`<button type="button" data-income-collaborator-id="${esc(personKey(person))}"><b>${esc(personName(person))}</b><span>${esc(person.documento||person.document||'')}</span></button>`).join('');
    box.hidden=!box.firstElementChild;
  }
  function ensureIncomeInfo(){if($('#incomeCollaboratorInfo'))return $('#incomeCollaboratorInfo');const search=$('#incomeCollaboratorSearch'),labelEl=search?.closest('label');if(!labelEl)return null;const info=document.createElement('div');info.id='incomeCollaboratorInfo';info.className='recipientInfo';info.hidden=true;info.innerHTML='<label>DOCUMENTO<input id="incomeCollaboratorDocument" type="text" readonly tabindex="-1"></label><label>EMPRESA<input id="incomeCollaboratorCompany" type="text" readonly tabindex="-1"></label>';labelEl.after(info);return info}
  function showIncomeInfo(person){const supplier=person===incomeSupplier;$('#incomeCollaboratorSearch').classList.toggle('incomeSupplierSelected',supplier);const info=ensureIncomeInfo();if(!info)return;if(!person||supplier){info.hidden=true;$('#incomeCollaboratorDocument').value='';$('#incomeCollaboratorCompany').value='';return}$('#incomeCollaboratorDocument').value=person.documento||person.document||'';$('#incomeCollaboratorCompany').value=person.empresa||'';info.hidden=false}
  function ensureIncomeNoMatch(){if($('#incomeCollaboratorNoMatch'))return $('#incomeCollaboratorNoMatch');const search=$('#incomeCollaboratorSearch'),labelEl=search?.closest('label');if(!labelEl)return null;const box=document.createElement('div');box.id='incomeCollaboratorNoMatch';box.className='recipientNoMatch';box.hidden=true;box.innerHTML='<span>SIN COINCIDENCIAS</span>';labelEl.after(box);box.append($('#newIncomeCollaborator'));return box}
  function updateIncomeRegisterButton(){const search=$('#incomeCollaboratorSearch'),button=$('#newIncomeCollaborator'),box=ensureIncomeNoMatch(),query=norm(search?.value);if(!button||!box)return;const show=Boolean(query&&!matchesSupplier(search)&&matchingPeople(search).length===0);box.hidden=!show;button.hidden=!show;button.textContent='REGISTRAR COLABORADOR'}
  function updateIncomeEditButton(){const button=$('#editIncomeCollaborator');if(!button)return;button.hidden=true;button.disabled=true;button.onclick=null;button.textContent='EDITAR COLABORADOR'}
  function renderContacts(){const query=$('#plazaContactSearch')?.value.trim().toLowerCase()||'',rows=activePeople().filter(person=>!query||[person.nombre,person.documento,person.empresa,person.area,person.cargo,person.telefono].join(' ').toLowerCase().includes(query)).sort((a,b)=>(a.nombre||'').localeCompare(b.nombre||'','es'));$('#plazaContactCount').textContent=`${rows.length} colaborador${rows.length===1?'':'es'}`;$('#plazaContactList').innerHTML=rows.map(person=>`<article><b>${esc(person.nombre||'')}</b><button type="button" data-person-history="${esc(person.id)}">CONSULTAR ENTREGAS Y ASIGNACIONES</button><span>Documento: ${esc(person.documento||'')}</span><span>${esc(person.empresa||'')} · ${esc(person.area||'')}</span><span>${esc(person.cargo||'No informado')}</span><span>Teléfono: ${esc(person.telefono||'No informado')}</span></article>`).join('')||'<p>No hay colaboradores que coincidan.</p>'}
  function ensurePersonalView(){if($('#personal'))return;const section=document.createElement('section');section.id='personal';section.className='view';section.innerHTML='<div class="personalHead"><div><h2>PERSONAL</h2><p>Registro de colaboradores.</p></div><button type="button" id="newPersonalCollaborator">+ Registrar colaborador</button></div><input id="personalSearch" type="search" placeholder="Buscar por nombre, documento, empresa, área o cargo…" autocomplete="off"><p id="personalCount" class="permission"></p><div id="personalList" class="personalList"></div>';$('#contacts').before(section);$('#newPersonalCollaborator').addEventListener('click',()=>open());$('#personalSearch').addEventListener('input',renderPersonal);$('#personalList').addEventListener('click',event=>{const button=event.target.closest('[data-person-edit]'),person=button&&activePeople().find(row=>row.id===button.dataset.personEdit);if(person)open(person)})}
  function renderPersonal(){ensurePersonalView();const query=$('#personalSearch')?.value.trim().toLowerCase()||'',rows=activePeople().filter(person=>!query||[person.nombre,person.documento,person.empresa,person.area,person.cargo,person.telefono].join(' ').toLowerCase().includes(query)).sort((a,b)=>(a.nombre||'').localeCompare(b.nombre||'','es'));$('#personalCount').textContent=`${rows.length} colaborador${rows.length===1?'':'es'}`;$('#personalList').innerHTML=rows.map(person=>{const missing=missingFields(person);return `<article class="${missing.length?'incompletePerson':''}"><div><b>${esc(person.nombre||'Nombre incompleto')}</b><span>Documento: ${esc(person.documento||'Falta documento')}</span><span>${esc(person.empresa||'Falta empresa')} · ${esc(person.area||'Falta área')}</span><span>${esc(person.cargo&&person.cargo!=='No informado'?person.cargo:'Falta cargo')}</span>${missing.length?`<small>Información pendiente: ${esc(missing.join(', '))}</small>`:''}${person.syncError?`<small>${esc(person.syncError)}</small>`:''}</div>${canEditPerson(person)?`<button type="button" data-person-edit="${esc(person.id)}">Editar</button>`:''}</article>`}).join('')||'<p>No hay colaboradores que coincidan.</p>'}
  function renderRecipients(){const rows=activePeople();const selected=rows.find(person=>personKey(person)===recipientId.value);if(selected){$('#recipientSearch').value=personName(selected);showRecipientInfo(selected)}else showRecipientInfo(null);const incomeSelected=incomeCollaboratorId?.value===incomeSupplier.id?incomeSupplier:rows.find(person=>personKey(person)===incomeCollaboratorId?.value);if(incomeSelected){$('#incomeCollaboratorSearch').value=personName(incomeSelected);showIncomeInfo(incomeSelected)}else showIncomeInfo(null);closeRecipientResults();const incomeResults=$('#incomeCollaboratorResults');if(incomeResults)incomeResults.hidden=true;updateDeliveryRegisterButton();updateDeliveryEditButton();updateIncomeRegisterButton();updateIncomeEditButton();renderContacts();renderPersonal()}
  function close(){dialog.hidden=true;form.reset();form.elements.id.value='';$('#collaboratorDialogTitle').textContent='REGISTRAR COLABORADOR'}
  function ensureFormActions(){if($('#cancelCollaboratorBtn'))return;const save=form.querySelector('button[type="submit"],button:not([type])');if(!save)return;save.type='submit';const actions=document.createElement('div');actions.className='collaboratorFormActions';save.before(actions);actions.append(save);actions.insertAdjacentHTML('beforeend','<button type="button" id="cancelCollaboratorBtn">CANCELAR</button>')}
  function open(person,typed='',source='personal'){if(person&&!canEditPerson(person))return alert('La edición de colaboradores requiere un auxiliar o administrador.');form.reset();form.elements.id.value='';dialog.dataset.source=source;if(person){const values=splitName(person);for(const name of ['id','documento','primerNombre','segundoNombre','primerApellido','segundoApellido','empresa','cargo','telefono'])if(form.elements[name])form.elements[name].value=values[name]==='No informado'?'':values[name]||'';form.elements.empresa?.dispatchEvent(new Event('change',{bubbles:true}));if(!window.SKFormOptions||window.SKFormOptions.validPersonalArea(values.empresa,values.area))form.elements.area.value=values.area||'';$('#collaboratorDialogTitle').textContent='EDITAR COLABORADOR'}else{if(/^\d+$/.test(typed))form.elements.documento.value=typed;$('#collaboratorDialogTitle').textContent='REGISTRAR COLABORADOR'}dialog.hidden=false;window.SKCargoSearch?.refresh();form.elements.documento.focus()}
  function bindManager(newSelector,editSelector,searchSelector){const search=$(searchSelector),newButton=$(newSelector),editButton=$(editSelector),source=searchSelector==='#recipientSearch'?'delivery':searchSelector==='#incomeCollaboratorSearch'?'income':'personal';newButton?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();open(null,search?.value.trim()||'',source)});editButton?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const person=search?resolve(search):null;if(!person)return alert('Busca y selecciona primero un colaborador.');open(person,'',source)})}
  const closeRecipientResults=bindRecipientSearch();
  $('#incomeCollaboratorSearch')?.addEventListener('focus',renderIncomeResults);
  document.addEventListener('pointerdown',event=>{const search=$('#incomeCollaboratorSearch'),box=$('#incomeCollaboratorResults');if(!search||!box||box.hidden)return;const label=search.closest('label');if(label?.contains(event.target))return;box.hidden=true});
  $('#incomeCollaboratorSearch')?.addEventListener('input',event=>{
    const source=resolveIncome(event.currentTarget);
    incomeCollaboratorId.value=personKey(source);showIncomeInfo(source);
    renderIncomeResults();updateIncomeRegisterButton();updateIncomeEditButton();
  });
  $('#incomeCollaboratorSearch')?.addEventListener('change',event=>{
    const source=resolveIncome(event.currentTarget);
    incomeCollaboratorId.value=personKey(source);showIncomeInfo(source);
    updateIncomeRegisterButton();updateIncomeEditButton();
    if(source)window.SKPlaza.validateIncomeCollaborator(personKey(source),{announce:false});
  });
  bindManager('#newIncomeCollaborator','#editIncomeCollaborator','#incomeCollaboratorSearch');bindManager('#newRecipientBtn','#editRecipientBtn','#recipientSearch');
  $('#plazaContactList').addEventListener('click',event=>{const button=event.target.closest('[data-person-history]');if(button)window.SKPlaza?.openPersonHistory(button.dataset.personHistory)});
  ensureFormActions();$('#plazaContactSearch')?.addEventListener('input',renderContacts);$('#closeCollaboratorBtn').addEventListener('click',close);$('#cancelCollaboratorBtn').addEventListener('click',close);dialog.addEventListener('click',event=>{if(event.target===dialog)close()});
  form.addEventListener('submit',async event=>{event.preventDefault();event.stopPropagation();if(dialog.hidden||form.dataset.saving==='1'||!form.reportValidity())return;const collaborator=Object.fromEntries(new FormData(form)),button=form.querySelector('button[type="submit"]');if(collaborator.id&&!canEditPerson(people().find(person=>person.id===collaborator.id)))return alert('La edición de colaboradores requiere un auxiliar o administrador.');if(window.SKFormOptions&&!window.SKFormOptions.validPersonalArea(collaborator.empresa,collaborator.area)){alert(collaborator.empresa==='DESMIN'?'Producción - Selectivo (Corteros) no está disponible para DESMIN. Selecciona otra área.':'Selecciona un área válida.');return}form.dataset.saving='1';let updated=Boolean(collaborator.id);try{button.disabled=true;button.textContent='GUARDANDO…';const local=JSON.parse(JSON.stringify(window.SKPlaza.getData())),rows=local.personal||(local.personal=[]),documento=String(collaborator.documento||'').trim(),duplicate=rows.find(person=>!person.deleted&&documentKey(person.documento||person.document)===documentKey(documento)&&person.id!==collaborator.id);
    if(duplicate){
      if(window.SKDuplicatePersonDialog)return window.SKDuplicatePersonDialog(duplicate);
      const name=personName(duplicate)||'Sin nombre registrado';
      return alert('Este funcionario ya se encuentra registrado. Vuelve a buscarlo usando el número de documento.\n\n'+(duplicate.documento||duplicate.document)+' · '+name);
    }
    const index=rows.findIndex(person=>person.id===collaborator.id),previous=index>=0?rows[index]:{},localId=collaborator.id||`local-person-${Date.now()}-${Math.random().toString(16).slice(2)}`,nombre=[collaborator.primerNombre,collaborator.segundoNombre,collaborator.primerApellido,collaborator.segundoApellido].filter(Boolean).join(' ').replace(/\s+/g,' ').trim(),saved={...previous,...collaborator,id:localId,documento,nombre,updatedAt:new Date().toISOString(),syncState:'pending',pendingOperation:previous.pendingOperation==='create'?'create':updated?'update':'create'};delete saved.pendingConflict;delete saved.syncError;if(index>=0)rows[index]=saved;else rows.push(saved);dialog.inert=true;await window.SKPlaza.saveData(local);close();window.SKPlaza.updatePendingBadge();setTimeout(()=>window.SKPlaza.sync(true),0);renderRecipients();if(dialog.dataset.source==='delivery'){const search=$('#recipientSearch');if(search&&recipientId){search.value=personName(saved);recipientId.value=saved.id;showRecipientInfo(saved);updateDeliveryRegisterButton();updateDeliveryEditButton()}}else if(dialog.dataset.source==='income'){const search=$('#incomeCollaboratorSearch');if(search&&incomeCollaboratorId){search.value=personName(saved);incomeCollaboratorId.value=saved.id;showIncomeInfo(saved);updateIncomeRegisterButton();updateIncomeEditButton()}}const deliveryRegistered=dialog.dataset.source==='delivery'&&await window.SKPlaza.resumeDeliveryAfterCollaborator?.();if(!deliveryRegistered)alert(updated?'Cambios guardados. Se enviarán automáticamente al tener conexión.':'Colaborador guardado. Se enviará automáticamente al tener conexión.');else alert('Entrega registrada en este dispositivo. La sincronización se realizará respetando el orden: colaborador y luego entrega.')}catch(error){alert(error.message)}finally{dialog.inert=false;delete form.dataset.saving;button.disabled=false;button.textContent='GUARDAR COLABORADOR'}});
  window.SKPlaza.canEditPerson=canEditPerson;window.SKPlaza.renderRecipients=renderRecipients;window.SKPlaza.showRecipientEdit=(personId,fields=[])=>{const button=$('#editRecipientBtn'),person=activePeople().find(row=>row.id===personId);if(!button||!person||!canEditPerson(person))return;button.hidden=false;button.disabled=false;button.textContent=fields.length?`EDITAR COLABORADOR · CORREGIR ${fields.join(', ').toUpperCase()}`:'EDITAR COLABORADOR';button.onclick=event=>{event.preventDefault();event.stopPropagation();open(person,'','delivery')}};window.SKPlaza.showIncomeCollaboratorEdit=(personId,fields=[])=>{const button=$('#editIncomeCollaborator'),person=activePeople().find(row=>row.id===personId);if(!button||!person||!canEditPerson(person))return;button.hidden=false;button.disabled=false;button.textContent=fields.length?`EDITAR COLABORADOR · CORREGIR ${fields.join(', ').toUpperCase()}`:'EDITAR COLABORADOR';button.onclick=event=>{event.preventDefault();event.stopPropagation();open(person,'','income')}};window.SKPlaza.clearIncomeCollaborator=()=>{if($('#incomeCollaboratorSearch'))$('#incomeCollaboratorSearch').value='';if(incomeCollaboratorId)incomeCollaboratorId.value='';showIncomeInfo(null);const results=$('#incomeCollaboratorResults');if(results)results.hidden=true;const noMatch=$('#incomeCollaboratorNoMatch');if(noMatch)noMatch.hidden=true;updateIncomeRegisterButton();updateIncomeEditButton()};ensureRecipientInfo();ensureRecipientNoMatch();ensureIncomeInfo();ensureIncomeNoMatch();$('#newRecipientBtn').hidden=true;$('#editRecipientBtn').hidden=true;$('#newIncomeCollaborator').hidden=true;$('#editIncomeCollaborator').hidden=true;ensurePersonalStyles();ensurePersonalView();renderRecipients();
})();

