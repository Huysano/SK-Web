// Clasificación de presentación. Los identificadores y saldos siguen siendo de cada repuesto.
(()=>{
  const clean=value=>String(value??'').trim();
  const normalize=value=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
  const rawName=item=>clean(item?.name||item?.nombre||item?.element||item?.elemento||item?.CI_ELEMENTO||item?.ciElemento||item?.itemName);
  const itemCategories=[
    {symbol:'$',label:'Activo fijo',style:'fixed',value:item=>item.isFixedAsset??item.esActivoFijo??item.fixedAsset??item.CI_ES_A_FIJO},
    {symbol:'+',label:'Elemento de protección personal',style:'epp',value:item=>item.isEpp??item.esEpp??item.esEPP??item.CI_ES_EPP}
  ];
  function showRestriction(name,reason){
    let dialog=document.getElementById('transferRestrictionDialog');
    if(!dialog){
      dialog=document.createElement('dialog');
      dialog.id='transferRestrictionDialog';
      dialog.setAttribute('aria-labelledby','transferRestrictionTitle');
      dialog.setAttribute('aria-describedby','transferRestrictionText');
      dialog.innerHTML='<h3 id="transferRestrictionTitle"></h3><p id="transferRestrictionText"></p><form method="dialog"><button type="submit" autofocus>Entendido</button></form>';
      document.body.append(dialog);
    }
    dialog.querySelector('h3').textContent=name;
    dialog.querySelector('p').textContent=reason;
    if(!dialog.open)dialog.showModal();
  }
  const warehouses={plaza:'Plaza Blending',production:'Producción',desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'};
  function warehouseIds(item){
    const epp=['true','si','1','yes'].includes(normalize(item?.isEpp??item?.esEpp??item?.esEPP??item?.CI_ES_EPP));
    const spare=['true','si','1','yes'].includes(normalize(item?.isYtSpare));
    return Object.keys(warehouses).filter(id=>(!epp||id==='plaza')&&(!spare||id==='plaza'||id==='production')&&
      (item?.allowedWarehouses===undefined||Array.isArray(item.allowedWarehouses)&&item.allowedWarehouses.includes(id)));
  }
  function warehouseRestriction(item,id){
    if(!item||!id||warehouseIds(item).includes(id))return '';
    return 'Este elemento no está habilitado para recibir, entregar o asignar en '+warehouses[id]+' según Criterios de inventario.';
  }
  function transferRestriction(item,{satellite=false,sparesDisabled=false,source,destination}={}){
    const flag=value=>['true','si','1','yes'].includes(normalize(value));
    if(flag(item?.isEpp??item?.esEpp??item?.esEPP??item?.CI_ES_EPP))
      return 'Este elemento no permite traslados dentro de mina. Solo se permite su entrega desde Plaza Blending.';
    if(['false','no','0'].includes(normalize(item?.allowTransfer)))
      return 'Este elemento no permite traslados dentro de mina según Criterios de inventario.';
    if(flag(item?.isYtSpare)){
      if(satellite)return 'Este repuesto solo permite traslados entre Plaza Blending y Producción.';
      if(sparesDisabled)return 'La salida de repuestos desde la bodega de Producción está deshabilitada.';
    }
    return warehouseRestriction(item,source)||warehouseRestriction(item,destination);
  }
  function categoriesOf(item){
    return item?itemCategories.filter(category=>['true','si','1','yes'].includes(normalize(category.value(item)))):[];
  }
  function itemBadges(item){
    const icons=categoriesOf(item).map(({label,style,symbol})=>
      `<span class="inventoryItemBadge inventoryItemBadge-${style}" role="img" aria-label="${label}" title="${label}" data-symbol="${symbol}"></span>`
    );
    return icons.length?`<span class="inventoryItemBadges">${icons.join('')}</span>`:'';
  }
  function itemBadgeText(item){
    return categoriesOf(item).map(({symbol})=>symbol+' ').join('');
  }
  const types=['YT 29','YT 28','Columna 29','Columna 28'];
  function key(item){
    if(item?.isYtSpare!==true)return '';
    return types.find(type=>normalize(type).replace(/ /g,'')===normalize(item.spareEquipment).replace(/ /g,''))||'';
  }
  const typeName=type=>type.startsWith('YT ')?type.replace('YT ','YT'):type.toLowerCase();
  const typeLabel=type=>'Repuesto de '+typeName(type);
  const groupName=type=>'Repuestos de '+typeName(type);
  const partName=item=>[clean(item?.spareItemNumber),clean(item?.spareItemName)||rawName(item)].filter(Boolean).join(' · ');
  function recordName(item){
    const type=key(item);
    if(!type||!clean(item.spareItemName))return rawName(item);
    return[typeLabel(type),clean(item.spareItemNumber)?'Ítem '+clean(item.spareItemNumber):'',clean(item.spareItemName)].filter(Boolean).join(' · ');
  }
  function aliases(item){
    if(!item)return [];
    const names=[item.secondaryName||item.nombreSecundario||item.CI_NOMBRE_SECUNDARIO||item.CI_ALIAS_SECUNDARIO||item.aliasSecundario,
      item.tertiaryName||item.nombreTerciario||item.CI_NOMBRE_TERCIARIO||item.CI_ALIAS_TERCIARIO||item.aliasTerciario,
      item.CI_ALIAS_SECUNDARIO,item.CI_ALIAS_TERCIARIO];
    return [...new Set(names.map(clean).filter(Boolean))];
  }
  function isChainsawChain(item){
    return [rawName(item),...aliases(item)].some(name=>{
      const normalized=normalize(name.normalize('NFKD')).replace(/⁄/g,'/');
      if(!/^(?:cadenas?|moto\s*sierras?)\b/.test(normalized))return false;
      return /\bcadenas?\b/.test(normalized)&&/\b3\s*\/\s*8\b/.test(normalized)&&/\bmoto\s*sierras?\b/.test(normalized);
    });
  }
  function aliasLine(item,search){
    if(!clean(search)||!item)return '';
    const names=aliases(item);
    if(!names.length)return '';
    const query=window.SKAssetSearch.query(search);
    const counts=names.map(name=>query.matchCount(name));
    const best=Math.max(...counts);
    if(!best)return '';
    const hits=names.filter((name,index)=>counts[index]===best);
    const label=hits.length===1?'Otro nombre':'Otros nombres';
    return '<small class="inventoryAliasMatch">'+label+': '+hits.map(query.html).join(' · ')+'</small>';
  }
  function matches(item,query){
    let q=normalize(query);if(!q)return true;
    const code=key(item)?clean(item.sparePartCode):'';
    if(q===normalize(code))return true;
    const text=normalize([rawName(item),recordName(item),...aliases(item),code,item.spareApplication,item.application,item.ubicacionAplicacion].filter(Boolean).join(' '));
    const requested=q.match(/\bitem\s*(\d+)\b/)||q.match(/^(\d+)$/);
    if(requested&&key(item)){
      if(clean(item.spareItemNumber)!==requested[1])return false;
      q=q.replace(requested[0],' ').trim();
    }
    return q.split(/\s+/).filter(Boolean).every(word=>text.includes(word));
  }
  const sleeve=item=>normalize(item.spareItemName||rawName(item))==='funda de revestimiento';
  function parts(items,type,query=''){
    return items.filter(item=>!item.deleted&&item.active!==false&&key(item)===type&&matches(item,query)).sort((a,b)=>{
      const an=clean(a.spareItemNumber),bn=clean(b.spareItemNumber);
      return Number(sleeve(a))-Number(sleeve(b))||Number(!an)-Number(!bn)||an.localeCompare(bn,'es',{numeric:true})||partName(a).localeCompare(partName(b),'es',{numeric:true});
    });
  }
  function entries(items,query=''){
    const active=items.filter(item=>!item.deleted&&item.active!==false),q=normalize(query).replace(/\brepuestos\b/g,'repuesto').replace(/\byt\s+(?=\d)/g,'yt');
    const groups=types.map(type=>({type,label:groupName(type),items:parts(active,type)})).filter(group=>group.items.length&&(!q||normalize(typeLabel(group.type)).includes(q)||group.items.some(item=>matches(item,q))));
    return [...groups,...active.filter(item=>!key(item)&&matches(item,query)).map(item=>({item}))];
  }
  window.SKSpareGroups={showRestriction,warehouseIds,warehouseRestriction,transferRestriction,types,key,typeLabel,groupName,partName,recordName,aliases,isChainsawChain,itemBadges,itemBadgeText,aliasLine,matches,parts,entries};
})();
