// Orden de activos compartido por consultas y selectores. Cada lista conserva sus propios criterios.
(()=>{
 'use strict';
 const collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const upTip='M2.5 5.5 6 2l3.5 3.5',downTip='M2.5 10.5 6 14l3.5-3.5';
 function sortArrow(direction){
  const tips=direction===1?upTip:direction===-1?downTip:upTip+downTip;
  return '<svg viewBox="0 0 12 16" width=".75em" height="1em" style="vertical-align:-.13em" focusable="false" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v12'+tips+'"/></svg>';
 }
 const valueOf=value=>{
  const text=String(value??'').trim();
  return /^(?:—|no aplica|sin registro)$/i.test(text)?'':text;
 };
 function create(entries=[]){
  const criteria=[];
  let fields;
  function columns(list){
   fields=new Map(list.map(([id,title,fullTitle],index)=>{
    const key=String(id);
    return [key,{key,index,title,name:fullTitle||(title==='#'?'Número de clase':title)}];
   }));
  }
  columns(entries);
  function active(){return criteria.filter(entry=>fields.has(entry.key));}
  function change(id,action='toggle'){
   const key=String(id),index=criteria.findIndex(entry=>entry.key===key);
   if(!fields.has(key))return false;
   if(action==='toggle'){
    if(index<0)criteria.push({key,dir:1});
    else criteria[index].dir*=-1;
   }else if(index<0)return false;
   else if(action==='remove')criteria.splice(index,1);
   else if(action==='earlier'||action==='later'){
    const visible=active(),position=visible.indexOf(criteria[index]);
    const neighbor=visible[position+(action==='earlier'?-1:1)];
    if(!neighbor)return false;
    const target=criteria.indexOf(neighbor);
    [criteria[index],criteria[target]]=[criteria[target],criteria[index]];
   }else return false;
   return true;
  }
  // La base ya viene ordenada por propiedad y clase. Un empate conserva ese orden.
  function order(rows,values,external){
   const keys=active().map(({key,dir})=>({key,dir,index:fields.get(key).index}));
   if(!keys.length)return rows.slice();
   return rows.map(row=>{
    const data=values(row);
    return {row,external:!!external(row),cells:keys.map(({key,index})=>valueOf(data[Array.isArray(data)?index:key]))};
   }).sort((a,b)=>{
    if(a.external!==b.external)return a.external?1:-1;
    for(let i=0;i<keys.length;i++){
     const left=a.cells[i],right=b.cells[i];
     if(Boolean(left)!==Boolean(right))return left?-1:1;
     const diff=collator.compare(left,right);
     if(diff)return keys[i].dir*diff;
    }
    return 0;
   }).map(item=>item.row);
  }
  const button=(key,action,hint,html,cls)=>'<button type="button" class="'+cls+'" data-sort-key="'+esc(key)+'" data-sort-action="'+action+'" title="'+esc(hint)+'" aria-label="'+esc(hint)+'">'+html+'</button>';
  const toggleHint=entry=>fields.get(entry.key).name+'. Cambiar a '+(entry.dir===1?'descendente':'ascendente');
  function heading(id){
   const {key,title,name}=fields.get(String(id));
   const items=active(),index=items.findIndex(item=>item.key===key),entry=items[index];
   const arrow=sortArrow(entry?.dir)+(entry?'<sup>'+(index+1)+'</sup>':'');
   const hint=entry?'Prioridad '+(index+1)+'. '+toggleHint(entry):'Ordenar por '+name+' en orden ascendente';
   return button(key,'toggle',hint,esc(title)+' <span aria-hidden="true">'+arrow+'</span>','assetSortHeading');
  }
  function priorities(){
   return active().map((entry,index,list)=>{
    const {key,dir}=entry,name=fields.get(key).name;
    const control=(action,hint,html)=>button(key,action,hint,html,'assetSortControl');
    return '<span class="assetSortEntry">'+
     control('toggle',toggleHint(entry),(index+1)+'. '+esc(name)+(dir===1?' ↑':' ↓'))+
     (index>0?control('earlier','Subir prioridad de '+name,'←'):'')+
     (index+1<list.length?control('later','Bajar prioridad de '+name,'→'):'')+
     control('remove','Quitar '+name+' del orden','×')+'</span>';
   }).join('');
  }
  function bar(){
   return '<div class="assetSortBar" role="group" aria-label="Prioridad de los criterios">'+priorities()+'</div>';
  }
  function bind(scope,redraw){
   const first=active()[0];
   const buttons=()=>Array.from(scope.querySelectorAll('button[data-sort-key]'));
   for(const control of buttons()){
    const {sortKey:key,sortAction:action}=control.dataset;
    const heading=control.classList.contains('assetSortHeading');
    const th=heading&&control.closest('th');
    if(th){
     if(first?.key===key)th.setAttribute('aria-sort',first.dir===1?'ascending':'descending');
     else th.removeAttribute('aria-sort');
    }
    control.onclick=event=>{
     event.preventDefault();event.stopPropagation();
     if(!change(key,action))return;
     const strip=control.closest('.assetSortBar'),offset=strip?.scrollLeft||0;
     redraw();
     const same=buttons().filter(el=>el.dataset.sortKey===key);
     const group=same.filter(el=>el.classList.contains('assetSortHeading')===heading);
     const focus=group.find(el=>el.dataset.sortAction===action)||group[0]||same[0];
     focus?.focus({preventScroll:true});
     const next=scope.querySelector('.assetSortBar');
     if(next){
      next.scrollLeft=offset;
      const item=group[0]?.closest('.assetSortEntry');
      if(item){
       const bounds=item.getBoundingClientRect(),frame=next.getBoundingClientRect();
       if(bounds.left<frame.left)next.scrollLeft+=bounds.left-frame.left;
       else if(bounds.right>frame.right)next.scrollLeft+=bounds.right-frame.right;
      }
     }
    };
   }
  }
  return {columns,active,change,order,heading,priorities,bar,bind,criteria};
 }
 window.SKAssetSort={create};
})();
