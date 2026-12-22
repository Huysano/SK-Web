// Vista de solo lectura. Todos los filtros y los totales usan los saldos del dispositivo.
(()=>{
 'use strict';
 const host=document.getElementById('inventoryStockQuery');
 const $=selector=>host.querySelector(selector);
 const search=$('#stockQuerySearch'),body=$('tbody'),status=$('#stockQueryStatus'),table=$('.tableWrap'),path=$('.stockQueryFolderPath');
 const {warehouses}=window.SKWarehouseInventory,groups=window.SKSpareGroups,reference=window.SKInventoryReference;
 const ids=Object.keys(warehouses),columns=ids.length+2;
 const quantity=new Intl.NumberFormat('es-CO',{maximumFractionDigits:9});
 const stamp=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
 let folder='',rootSearch='',expandedId='',items=[],revision=0;
 const headings=new Map();
 $('[data-reference-heading]').append(reference.heading());
 for(const id of ids){
  const th=document.createElement('th'),label=document.createElement('span'),img=document.createElement('img');
  th.scope='col';th.dataset.warehouse=id;
  img.alt='';img.src=warehouses[id].logo;img.width=30;img.height=30;
  label.append(img,warehouses[id].name);th.append(label);
  $('#stockQueryTotal').before(th);headings.set(id,th);
 }
 function button(label){
  const element=document.createElement('button');
  element.type='button';element.textContent=label;
  return element;
 }
 function notApplicable(cell,id){
  const icon=document.createElement('span');
  icon.className='stockProhibited';icon.setAttribute('role','img');
  icon.title='No se maneja en '+warehouses[id].name;
  icon.setAttribute('aria-label',icon.title);cell.append(icon);
 }
 function amount(cell,value){
  if(Number.isFinite(value))cell.textContent=quantity.format(value);
  else{cell.textContent='—';cell.title='Saldo sin confirmar';cell.setAttribute('aria-label',cell.title)}
 }
 function folderRow(type,label){
  const row=document.createElement('tr'),open=button(label);
  row.className='stockFolderRow';open.dataset.folder=type;row.insertCell().append(open);
  for(const id of ids){
   const cell=row.insertCell();
   if(id!=='plaza'&&id!=='production')notApplicable(cell,id);
  }
  row.insertCell();
  return row;
 }
 function assetDetail(item){
  const tr=document.createElement('tr'),cell=tr.insertCell();
  cell.colSpan=columns;tr.className='stockDetail';
  for(const id of ids){
   const assets=item.assetsByWarehouse[id];
   if(!assets?.length)continue;
   const title=document.createElement('strong'),list=document.createElement('ul');
   title.textContent=warehouses[id].name;list.className='stockAssetList';
   for(const asset of assets){
    const values=window.SKAssetOwnership.pickerValues(asset),entry=document.createElement('li');
    const mark=[values.mark,values.markNumber&&'('+values.markNumber+')'].filter(Boolean).join(' ');
    const identity=[mark&&'Marca '+mark,values.serial&&'Serial '+values.serial,values.number&&'# '+values.number].filter(Boolean);
    if(!identity.length)identity.push('ID '+asset.id);
    entry.textContent=[...identity,values.model,values.state].filter(Boolean).join(' · ');
    list.append(entry);
   }
   cell.append(title,list);
  }
  return tr;
 }
 function itemRow(item,query){
  const row=document.createElement('tr'),cell=row.insertCell(),name=folder?groups.partName(item):item.name;
  const line=document.createElement('div');line.className='stockItemLine';cell.append(line);
  const hasAssets=Object.values(item.assetsByWarehouse).some(assets=>assets.length);
  const label=hasAssets?button(name):document.createElement('span');
  if(hasAssets){
   label.dataset.toggleAssets=item.id;label.setAttribute('aria-expanded',String(expandedId===item.id));
   row.dataset.assetGroup=item.id;
  }else label.textContent=name;
  label.insertAdjacentHTML('afterbegin',groups.itemBadges(item));
  line.append(label);
  if(item.referenceUrl)line.append(reference.link(item.referenceUrl,name));
  cell.insertAdjacentHTML('beforeend',groups.aliasLine(item,query));
  if(folder&&item.sparePartCode){
   const code=document.createElement('small');code.textContent='Código: '+item.sparePartCode;cell.append(code);
  }
  for(const id of ids){
   const cell=row.insertCell();
   if(Object.hasOwn(item.quantities,id)){
    amount(cell,item.quantities[id]);
    if(Array.isArray(item.allowedWarehouses)&&!item.allowedWarehouses.includes(id)){
     const note=document.createElement('span');
     note.className='stockProhibited';note.setAttribute('role','img');
     note.title='Saldo existente. Esta bodega ya no está habilitada en Criterios de inventario.';
     note.setAttribute('aria-label',note.title);cell.append(' ',note);
    }
   }
   else notApplicable(cell,id);
  }
  amount(row.insertCell(),item.total);
  return row;
 }
 function draw(){
  path.hidden=!folder;$('#stockQueryFolder').textContent=folder?groups.groupName(folder):'';
  $('label[for="stockQuerySearch"]').textContent=folder?'Buscar repuesto':'Buscar elemento';
  search.placeholder=folder?'Ítem, código o nombre':'Nombre, alias o código';
  const query=search.value.trim();
  const entries=folder?groups.parts(items,folder,query).map(item=>({item})):groups.entries(items,query);
  const rows=[];
  for(const {type,label,item} of entries){
   if(type)rows.push(folderRow(type,label));
   else{
    const row=itemRow(item,query);rows.push(row);
    if(item.id===expandedId&&row.dataset.assetGroup)rows.push(assetDetail(item));
   }
  }
  if(!rows.length){
   const row=document.createElement('tr'),cell=row.insertCell();
   cell.colSpan=columns;cell.textContent=query?'No hay elementos que coincidan.':'No hay elementos en el catálogo.';rows.push(row);
  }
  body.replaceChildren(...rows);
 }
 function display(result,updating){
  items=result.items.sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true,sensitivity:'base'}));
  if(folder&&!groups.parts(items,folder).length){folder='';search.value=rootSearch}
  if(expandedId&&!items.some(item=>item.id===expandedId))expandedId='';
  for(const [id,th] of headings){
   const time=Date.parse(result.sampledByWarehouse?.[id]);
   th.title=Number.isFinite(time)?warehouses[id].name+' · '+stamp.format(time):warehouses[id].name;
  }
  const notices=updating?['Actualizando saldos…']:[...result.warnings];
  if(!navigator.onLine)notices.unshift('Sin conexión. Se muestran los últimos saldos guardados.');
  if(items.some(item=>item.total==null))notices.push('El guion indica que falta confirmar un saldo o su total.');
  status.textContent=notices.join(' ');
  search.disabled=false;table.hidden=false;draw();
 }
 async function load(refresh=true){
  const version=++revision;
  if(table.hidden)status.textContent='Consultando existencias…';
  try{
   const result=await window.SKInventoryAdmin.stockMatrixForQuery({refresh,onCached:cached=>{
    if(version===revision)display(cached,true);
   }});
   if(version===revision)display(result,false);
  }catch(error){
   if(version===revision)status.textContent='No se pudieron actualizar las existencias. '+error.message;
  }
 }
 body.addEventListener('click',event=>{
  if(event.target.closest('a'))return;
  const open=event.target.closest('[data-folder]');
  if(open){
   folder=open.dataset.folder;rootSearch=search.value;expandedId='';
   const matches=groups.parts(items,folder,rootSearch).length;
   search.value=matches&&matches<groups.parts(items,folder).length?rootSearch:'';
   table.scrollLeft=table.scrollTop=0;draw();search.focus();return;
  }
  const row=event.target.closest('[data-asset-group]');
  if(row){
   const id=row.dataset.assetGroup;
   expandedId=expandedId===id?'':id;
   if(expandedId)table.scrollLeft=0;
   draw();
   body.querySelector('[data-toggle-assets="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
  }
 });
 $('#stockQueryBack').onclick=()=>{
  const type=folder;folder=expandedId='';search.value=rootSearch;draw();
  table.scrollLeft=table.scrollTop=0;
  body.querySelector('[data-folder="'+CSS.escape(type)+'"]')?.focus();
 };
 search.addEventListener('input',()=>{expandedId='';table.scrollTop=0;draw()});
 function refresh(){if(host.classList.contains('active'))void load()}
 window.addEventListener('skweb-synced',refresh);
 window.addEventListener('skweb-inventory-refresh',refresh);
 window.SKInventoryStockQuery={render(){
  folder=rootSearch=expandedId=search.value='';items=[];body.replaceChildren();
  table.scrollLeft=table.scrollTop=0;
  path.hidden=table.hidden=search.disabled=true;
  void load();
 }};
})();
