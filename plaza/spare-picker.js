// Dos pasos para repuestos; el select original contiene únicamente el ID del ítem real.
(()=>{
  function mount(form,api){
    const groups=window.SKSpareGroups,select=form.elements.itemId,label=select.closest('label');
    const movement=form.id==='deliveryForm'||form.id==='incomeForm';
    const child=document.createElement('label'),caption=document.createElement('span'),balance=document.createElement('small');
    child.className='itemSearchField spareItemField';child.hidden=true;child.style.display='none';
    child.append(caption);label.after(child);
    balance.className='itemSearchBalance';balance.setAttribute('aria-live','polite');balance.hidden=true;
    label.classList.add('itemSearchField');select.hidden=true;select.required=false;
    let selectedGroup='',changing=false;
    const available=()=>api.items();
    const selectedItem=()=>available().find(item=>item.id===select.value&&!api.itemInfo?.(item)&&!api.transferRestriction?.(item));
    const disabled=item=>api.isDelivery&&!api.fixed(item)&&api.availability(item)<=0;
    function picker(host,suffix,placeholder,draw,choose){
      const input=document.createElement('input'),menu=document.createElement('div');
      input.type='search';input.autocomplete='off';input.className='itemSearchInput';input.placeholder=placeholder;
      input.id=form.id+suffix;input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');
      menu.id=input.id+'Menu';menu.className='itemSearchMenu';menu.hidden=true;menu.setAttribute('role','listbox');input.setAttribute('aria-controls',menu.id);
      // El desplazamiento queda fuera de las columnas para que crezcan en vertical.
      if(movement){
        const viewport=document.createElement('div');
        viewport.className='plazaItemViewport';viewport.append(menu);host.append(input,viewport);
      }else host.append(input,menu);
      let active=-1;
      const close=()=>{menu.hidden=true;host.classList.remove('isOpen');input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');active=-1};
      const open=()=>{if(input.disabled)return;draw(menu,input);active=-1;input.removeAttribute('aria-activedescendant');menu.hidden=false;host.classList.add('isOpen');input.setAttribute('aria-expanded','true')};
      function activate(button){
        if(!button||button.disabled)return;
        if(button.dataset.transferRestriction){
          groups.showRestriction(button.dataset.itemName,button.dataset.transferRestriction);return;
        }
        if(!button.dataset.itemInfo){choose(button);return}
        const message=button.querySelector('.itemInfoMessage');
        message.hidden=!message.hidden;
        button.setAttribute('aria-expanded',String(!message.hidden));
        if(message.hidden)button.removeAttribute('aria-describedby');
        else button.setAttribute('aria-describedby',message.id);
      }
      input.addEventListener('focus',open);input.addEventListener('click',open);
      input.addEventListener('keydown',event=>{
        if(event.key==='Escape'||(event.key==='Tab'&&(event.shiftKey||!menu.querySelector('a,button[data-item-info],button[data-transfer-restriction]')))){close();return}
        if(event.key==='Enter'&&!menu.hidden){event.preventDefault();const options=[...menu.querySelectorAll('button:not(:disabled)')];if(active>=0)activate(options[active]);else if(options.length===1)activate(options[0]);return}
        if(!['ArrowDown','ArrowUp'].includes(event.key))return;
        event.preventDefault();const opening=menu.hidden;if(opening)open();const options=[...menu.querySelectorAll('button:not(:disabled)')];if(!options.length)return;
        active=active<0?(event.key==='ArrowDown'?0:options.length-1):(active+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
        menu.querySelectorAll('button').forEach(button=>button.setAttribute('aria-selected',String(button===options[active])));
        input.setAttribute('aria-activedescendant',options[active].id);options[active].scrollIntoView({block:'nearest'});
      });
      menu.addEventListener('keydown',event=>{
        if(event.key==='Escape'){event.preventDefault();input.focus();close()}
      });
      menu.addEventListener('click',event=>{const button=event.target.closest('button');if(button&&!button.disabled){event.stopPropagation();activate(button)}});
      host.addEventListener('focusout',event=>{if(event.relatedTarget&&!host.contains(event.relatedTarget))close()});
      // Al enfocar en móvil, la pantalla puede desplazarse antes de soltar el dedo.
      document.addEventListener(movement?'pointerdown':'click',event=>{if(!host.contains(event.target))close()});
      return {input,menu,open,close};
    }
    function itemButton(item,index,prefix,query,short=false){
      const button=document.createElement('button'),names=document.createElement('span'),strong=document.createElement('strong');
      button.type='button';button.id=form.id+prefix+index;button.setAttribute('role','option');button.setAttribute('aria-selected',String(select.value===item.id));
      const name=short?groups.partName(item):groups.recordName(item);
      names.className='itemSearchNames';strong.textContent=name;
      const badges=groups.itemBadges(item);
      if(badges)strong.insertAdjacentHTML('afterbegin',badges);
      names.append(strong);
      const match=groups.aliasLine(item,query);
      if(match)names.insertAdjacentHTML('beforeend',match);
      if(short&&api.showPartCode!==false&&item.sparePartCode){
        const code=document.createElement('span');code.textContent='Código: '+item.sparePartCode;names.append(code);
      }
      const aliases=groups.aliases(item);
      for(const detail of api.aliases(item).slice(0,2)){
        if(query&&aliases.includes(detail))continue;
        const span=document.createElement('span');span.textContent=detail;names.append(span);
      }
      const info=api.itemInfo?.(item);
      const restriction=api.transferRestriction?.(item);
      if(restriction){
        button.dataset.transferRestriction=restriction;button.dataset.itemName=name;
        button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-label',name+' · '+(api.restrictionLabel?.()||'Traslado no permitido'));
        const icon=document.createElement('span');icon.className='transferProhibited';icon.setAttribute('aria-hidden','true');icon.textContent='⊘';
        button.append(names,icon);
      }else if(info){
        const icon=document.createElement('span'),message=document.createElement('span');
        icon.className='itemInfoIcon';icon.setAttribute('aria-hidden','true');
        message.className='itemInfoMessage';message.id=button.id+'Info';message.textContent=info;message.hidden=true;
        button.className='itemInfoToggle';button.dataset.itemInfo=item.id;
        button.setAttribute('aria-label',name+' · Información sobre las salidas de este activo fijo');
        button.setAttribute('aria-controls',message.id);button.setAttribute('aria-expanded','false');
        button.append(names,icon,message);
      }else{
        const stock=document.createElement('span'),quantity=api.availability(item);
        const badge=api.fixed(item)&&quantity<=0?{className:'empty',text:'SIN ACTIVOS DISPONIBLES'}:api.badge(quantity);
        button.dataset.itemId=item.id;button.tabIndex=-1;button.disabled=disabled(item);
        stock.className='itemStock '+badge.className;stock.textContent=badge.text;button.append(names,stock);
      }
      return window.SKInventoryReference.searchResult(button,item.referenceUrl,name);
    }
    function empty(menu){if(!menu.children.length){const message=document.createElement('p');message.textContent='No hay elementos que coincidan.';menu.append(message)}}
    const main=picker(label,'ItemSearch',form.id==='incomeForm'?'Buscar y agregar…':'Ej.: Repuestos de YT29, guantes…',(menu,input)=>{
      const query=selectedGroup||select.value?'':input.value;
      const matches=groups.entries(available(),query);
      const all=typeof api.showAllItems==='function'?api.showAllItems():api.showAllItems;
      const entries=all?matches:matches.slice(0,80);
      menu.replaceChildren(...entries.map((entry,index)=>{
        if(entry.item)return itemButton(entry.item,index,'ItemOption',query);
        const button=document.createElement('button'),names=document.createElement('span'),strong=document.createElement('strong'),detail=document.createElement('span');
        button.type='button';button.tabIndex=-1;button.id=form.id+'GroupOption'+index;button.dataset.spareGroup=entry.type;button.setAttribute('role','option');button.setAttribute('aria-selected',String(selectedGroup===entry.type));
        names.className='itemSearchNames';strong.textContent=entry.label;
        if(entry.type==='YT 29'||entry.type==='Columna 29'){
          const folder=document.createElement('span');folder.className='spareGroupIcon';folder.textContent='📂';folder.setAttribute('aria-hidden','true');
          button.className='spareGroupOption';button.append(folder);detail.textContent='Selecciona para elegir el repuesto';
        }else detail.textContent=entry.items.length+(entry.items.length===1?' repuesto':' repuestos')+' · Buscar ítem';
        names.append(strong,detail);button.append(names);return button;
      }));empty(menu);
    },button=>{
      if(button.dataset.spareGroup){
        const type=button.dataset.spareGroup,items=available(),parts=groups.parts(items,type);
        if(!parts.length)return main.open();
        const query=selectedGroup||select.value?'':main.input.value.trim();
        const matchCount=query?groups.parts(items,type,query).length:0;
        select.value='';selectedGroup=type;main.input.value=groups.groupName(type);
        detail.input.value=matchCount>0&&matchCount<parts.length?query:'';
        main.close();notify();refresh();detail.input.focus();
      }else chooseItem(button.dataset.itemId);
    });
    const detail=picker(child,'SpareSearch',api.showPartCode===false?'Busca por ítem o nombre…':'Busca por ítem, código o nombre…',(menu,input)=>{
      const query=select.value?'':input.value;
      const rows=groups.parts(available(),selectedGroup,query);
      menu.replaceChildren(...rows.map((item,index)=>itemButton(item,index,'SpareOption',query,true)));empty(menu);
    },button=>chooseItem(button.dataset.itemId));
    main.input.setAttribute('aria-label',api.title);
    function notify(){changing=true;try{select.dispatchEvent(new Event('change',{bubbles:true}))}finally{changing=false}}
    function chooseItem(id){
      const item=available().find(row=>row.id===id);
      if(!item||api.transferRestriction?.(item)||api.itemInfo?.(item)||disabled(item)||groups.key(item)&&groups.key(item)!==selectedGroup){refresh();return}
      // Un refresco del catálogo puede haber reemplazado las opciones del select.
      if(![...select.options].some(option=>option.value===id))select.add(new Option(groups.recordName(item),id));
      select.value=id;selectedGroup=groups.key(item);main.close();detail.close();notify();refresh();
    }
    function refresh(){
      const item=selectedItem();
      if(select.value&&!item)select.value='';
      if(item)selectedGroup=groups.key(item);
      if(selectedGroup&&!groups.parts(available(),selectedGroup).length){selectedGroup='';main.input.value='';detail.input.value=''}
      child.hidden=!selectedGroup;child.style.display=selectedGroup?'flex':'none';detail.input.disabled=!selectedGroup;
      caption.textContent=api.isDelivery?(api.loan()?'BUSCA EL ÍTEM A PRESTAR':'BUSCA EL ÍTEM A ENTREGAR'):'BUSCA EL ÍTEM A INGRESAR';detail.input.setAttribute('aria-label',caption.textContent);
      detail.input.required=Boolean(selectedGroup&&!item);
      detail.input.setCustomValidity(selectedGroup&&!item?'Selecciona un ítem de este grupo.':'');
      if(selectedGroup)main.input.value=groups.groupName(selectedGroup);
      else if(item)main.input.value=groups.recordName(item);
      if(item&&selectedGroup)detail.input.value=[groups.partName(item),api.showPartCode!==false&&item.sparePartCode].filter(Boolean).join(' · ');
      balance.textContent=item?`Existencia disponible: ${api.availability(item)} ${api.fixed(item)?'activos':item.unit||item.CI_UNIDAD_MEDIDA||'unidades'}`:'';balance.hidden=!item;
      (selectedGroup?child:label).append(balance);
      if(!main.menu.hidden)main.open();if(!detail.menu.hidden){if(selectedGroup)detail.open();else detail.close()}
    }
    function clear(){select.value='';selectedGroup='';main.input.value='';detail.input.value='';main.close();detail.close();refresh()}
    main.input.addEventListener('input',()=>{select.value='';selectedGroup='';detail.input.value='';detail.close();notify();refresh();main.open()});
    detail.input.addEventListener('input',()=>{select.value='';notify();refresh();detail.open()});
    select.addEventListener('change',()=>{if(!changing)refresh()});
    label._refreshItemSearch=refresh;label._refreshItemAvailability=refresh;label._clearItemSearch=clear;
    label._validateItemSearch=()=>{
      refresh();
      if(selectedGroup&&!selectedItem()){detail.input.reportValidity();detail.input.focus();return false}
      return true;
    };
    label._hasItemSearchDraft=()=>Boolean(selectedGroup||main.input.value.trim()||detail.input.value.trim());
    refresh();return {main,detail,refresh,clear};
  }
  window.SKSparePicker={mount,showTransferRestriction:window.SKSpareGroups.showRestriction};
})();
