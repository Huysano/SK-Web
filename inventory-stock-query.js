// Consulta de solo lectura de las existencias por bodega.
(()=>{
 'use strict';
 const host=document.getElementById('inventoryStockQuery');
 const $=selector=>host.querySelector(selector);
 const picker=$('#stockQueryWarehouses'),content=$('#stockQueryContent'),search=$('#stockQuerySearch');
 const body=$('tbody'),status=$('#stockQueryStatus'),table=$('.tableWrap'),path=$('.stockQueryFolderPath');
 const {warehouses}=window.SKWarehouseInventory,groups=window.SKSpareGroups,reference=window.SKInventoryReference;
 const quantity=new Intl.NumberFormat('es-CO',{maximumFractionDigits:9});
 const stamp=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
 let warehouse='',folder='',rootSearch='',expandedId='',items=[],revision=0;
 $('[data-reference-heading]').append(reference.heading());
 function button(label){
  const element=document.createElement('button');
  element.type='button';element.textContent=label;
  return element;
 }
 for(const [id,{name,logo}] of Object.entries(warehouses)){
  const choice=button(name),img=document.createElement('img');
  img.src=logo;img.alt='';choice.prepend(img);
  choice.dataset.warehouse=id;choice.setAttribute('aria-pressed','false');
  picker.append(choice);
 }
 function assetDetail(item){
  const tr=document.createElement('tr'),cell=tr.insertCell(),list=document.createElement('ul');
  cell.colSpan=4;list.className='stockAssetList';list.setAttribute('aria-label','Activos de '+item.name);
  for(const asset of item.assets){
   const values=window.SKAssetOwnership.pickerValues(asset);
   const entry=document.createElement('li');
   const mark=[values.mark,values.markNumber&&'('+values.markNumber+')'].filter(Boolean).join(' ');
   const identity=[mark&&'Marca '+mark,values.serial&&'Serial '+values.serial,values.number&&'# '+values.number].filter(Boolean);
   if(!identity.length)identity.push('ID '+asset.id);
   entry.textContent=[...identity,values.model,values.state].filter(Boolean).join(' · ');
   list.append(entry);
  }
  cell.append(list);return tr;
 }
 function itemRow(item,query){
  const row=document.createElement('tr'),cell=row.insertCell(),name=folder?groups.partName(item):item.name;
  if(item.assets?.length){
   const toggle=button(name);
   toggle.dataset.toggleAssets=item.id;toggle.setAttribute('aria-expanded',String(expandedId===item.id));
   cell.append(toggle);row.dataset.assetGroup=item.id;
  }else cell.textContent=name;
  cell.insertAdjacentHTML('beforeend',groups.aliasLine(item,query));
  if(folder&&item.sparePartCode){
   const code=document.createElement('small');code.textContent=item.sparePartCode;cell.append(code);
  }
  row.insertCell().textContent=item.unit;
  row.insertCell().textContent=item.quantity==null?'—':quantity.format(item.quantity);
  row.insertCell().append(reference.link(item.referenceUrl,name));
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
   if(type){
    const row=document.createElement('tr'),cell=row.insertCell(),open=button(label);
    open.dataset.folder=type;cell.colSpan=4;cell.append(open);rows.push(row);
   }else{
    rows.push(itemRow(item,query));
    if(item.id===expandedId&&item.assets?.length)rows.push(assetDetail(item));
   }
  }
  if(!rows.length){
   const row=document.createElement('tr'),cell=row.insertCell();
   cell.colSpan=4;cell.textContent=query?'No hay elementos que coincidan.':'No hay elementos en esta bodega.';rows.push(row);
  }
  body.replaceChildren(...rows);
 }
 function changeWarehouse(id){
  warehouse=id;folder=rootSearch=expandedId=search.value='';items=[];revision++;
  content.hidden=!id;table.hidden=true;path.hidden=true;body.replaceChildren();
  for(const choice of picker.children)choice.setAttribute('aria-pressed',String(choice.dataset.warehouse===id));
  if(!id)return;
  $('#stockQueryTitle').textContent=warehouses[id].name;
  $('label[for="stockQuerySearch"]').textContent='Buscar elemento';search.placeholder='Nombre, alias o código';
  return load();
 }
 async function load(){
  const version=++revision;
  search.disabled=table.hidden;
  if(table.hidden)status.textContent='Consultando existencias…';
  try{
   const result=await window.SKInventoryAdmin.stockForQuery(warehouse);
   if(version!==revision)return;
   const spares=warehouse==='plaza'||warehouse==='production';
   items=result.items.filter(item=>spares||!groups.key(item)).sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true}));
   if(folder&&!groups.parts(items,folder).length){folder='';search.value=rootSearch}
   const time=Date.parse(result.sampledAt);
   status.textContent=[result.warning,Number.isFinite(time)?'Saldos al '+stamp.format(time):''].filter(Boolean).join(' · ');
   search.disabled=false;table.hidden=false;draw();
  }catch(error){
   if(version!==revision)return;
   status.textContent='No se pudieron consultar las existencias. '+error.message;
  }
 }
 picker.addEventListener('click',event=>{
  const choice=event.target.closest('[data-warehouse]');
  if(choice)void changeWarehouse(choice.dataset.warehouse);
 });
 body.addEventListener('click',event=>{
  if(event.target.closest('a'))return;
  const open=event.target.closest('[data-folder]');
  if(open){
   folder=open.dataset.folder;rootSearch=search.value;expandedId='';
   const matches=groups.parts(items,folder,rootSearch).length;
   search.value=matches&&matches<groups.parts(items,folder).length?rootSearch:'';
   draw();search.focus();return;
  }
  const row=event.target.closest('[data-asset-group]');
  if(row){
   const id=row.dataset.assetGroup;
   expandedId=expandedId===id?'':id;draw();
   body.querySelector('[data-toggle-assets="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
  }
 });
 $('#stockQueryBack').onclick=()=>{
  const type=folder;folder='';search.value=rootSearch;draw();
  body.querySelector('[data-folder="'+CSS.escape(type)+'"]')?.focus();
 };
 search.addEventListener('input',()=>{expandedId='';draw()});
 function refresh(){if(warehouse&&host.classList.contains('active'))void load()}
 window.addEventListener('skweb-synced',refresh);
 window.addEventListener('skweb-inventory-refresh',refresh);
 window.SKInventoryStockQuery={render:()=>changeWarehouse('')};
})();
