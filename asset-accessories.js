// Lista descriptiva opcional vinculada a cada activo, sin crear existencias adicionales.
(()=>{
 'use strict';
 const states=new WeakMap(),text=value=>String(value??'').trim();
 const id=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;
 function flag(value){
  const v=text(value).toLowerCase();
  if(['sí','si','true','yes','1'].includes(v))return true;
  if(['no','false','0'].includes(v))return false;
  return null;
 }
 function cordless(asset){
  const key=['inalambrica','inalámbrica','esInalambrica','isCordless','cordless'].find(k=>Object.hasOwn(asset||{},k));
  return key?flag(asset[key]):null;
 }
 const accessoryRows=a=>Array.isArray(a.accessories)?a.accessories:a.accesorios;
 const accessoryFlag=a=>flag(a.hasAccessories??a.tieneAccesorios);
 const isGrinder=asset=>window.SKAssetRules?.isGrinder?.(asset)??/^pulidoras?\b/i.test(text(typeof asset==='string'?asset:asset?.clase));
 const escape=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function grinderInfo(asset){
  if(!isGrinder(asset))return null;
  const rows=descriptions(accessoryRows(asset)),wire=cordless(asset);
  const size=window.SKAssetRules?.assetSize?.(asset);
  return {wire:wire===null?'Sin informar':wire?'Sí':'No',size:size?.unit==='in'?window.SKAssetRules.formatSize(size):'Sin informar',
   count:rows.length?String(rows.length):accessoryFlag(asset)===false?'0':accessoryFlag(asset)===true?'Sin detallar':'Sin informar',rows};
 }
 function descriptions(rows){
  return (Array.isArray(rows)?rows:[]).map(r=>text(typeof r==='string'?r:r?.description??r?.descripcion)).filter(Boolean);
 }
 function summary(asset){
  const info=grinderInfo(asset);if(!info)return '';
  const list=info.rows.map(s=>'<li>'+escape(s)+'</li>').join('');
  return '<div class="skGrinderInfo"><span>Inalámbrica · '+info.wire+'</span><br><span>Tamaño · '+escape(info.size)+'</span><br><span>Accesorios · '+info.count+'</span>'+
   (list?'<details class="skAccessoryDetail"><summary aria-label="Ver detalle de accesorios">Ver</summary><ul>'+list+'</ul></details>':'')+'</div>';
 }
 function normalize(rows){return (Array.isArray(rows)?rows:[]).map(row=>({id:text(row?.id)||id(),description:text(typeof row==='string'?row:(row?.description??row?.descripcion))})).filter(row=>row.description)}
 function mount(form){
  if(!form)return null;if(states.has(form))return states.get(form);
  const section=document.createElement('section');section.className='assetAccessories';section.hidden=true;
  section.innerHTML='<h3>ACCESORIOS <small>Opcional</small></h3><label>¿TRAE ACCESORIOS?<select data-accessory-choice aria-label="¿Trae accesorios?"><option value="">Sin especificar</option><option value="yes">Sí</option><option value="no">No</option></select></label><div data-accessory-details hidden><div data-accessory-list></div><button type="button" data-accessory-add>+ Agregar accesorio</button></div>';
  const extra=document.createElement('div');extra.className='grinderFields';extra.hidden=true;
  extra.innerHTML='<label>¿Es inalámbrica?<select data-cordless><option value="">Sin informar</option><option value="yes">Sí</option><option value="no">No</option></select></label>';
  // La edición web ya tiene su campo de tamaño. Las ediciones anteriores de Windows lo incorporan aquí.
  const hasSize=form.dataset.nativeGrinderSize==='1'||!!form.querySelector('[name="tamano"],[data-income-asset-input="tamano"]');
  if(!hasSize)extra.insertAdjacentHTML('beforeend','<label>Tamaño (pulgadas)<input type="number" min="0.000001" step="any" data-grinder-size placeholder="Sin informar"></label>');
  section.prepend(extra);
  const preview=document.createElement('details');preview.className='grinderAccessoryList';
  const show=document.createElement('summary');show.textContent='Ver';show.setAttribute('aria-label','Ver detalle de accesorios');
  const detail=section.querySelector('[data-accessory-details]');
  detail.before(preview);preview.append(show,detail);
  const anchor=form.querySelector('.assetFormActions');
  if(anchor)anchor.before(section);else form.append(section);
  const state={section,choice:section.querySelector('[data-accessory-choice]'),details:section.querySelector('[data-accessory-details]'),list:section.querySelector('[data-accessory-list]'),key:text(form.elements?.id?.value),readOnly:false};
  states.set(form,state);
  const update=()=>{
   const gr=!extra.hidden,yes=state.choice.value==='yes';
   const quantity=Array.from(state.list.querySelectorAll('textarea')).filter(t=>t.value.trim()).length;
   section.querySelector('h3').textContent=gr?'Accesorios · '+(yes?(quantity||'Sin detallar'):state.choice.value==='no'?'0':'Sin informar'):'Accesorios';
   preview.hidden=!yes;show.hidden=!gr;if(!gr)preview.open=yes;
  };
  state.update=update;section.addEventListener('input',update);section.addEventListener('change',update);
  state.choice.addEventListener('change',()=>{if(state.choice.value==='yes')preview.open=true;});
  state.choice.addEventListener('change',()=>{state.details.hidden=state.choice.value!=='yes';if(state.choice.value==='yes'&&!state.list.children.length)addRow(state);});
  section.querySelector('[data-accessory-add]').addEventListener('click',()=>{if(state.readOnly)return;addRow(state).focus();changed(form)});
  form.addEventListener('reset',()=>reset(form));
  if(!document.querySelector('#assetAccessoriesStyle')){
   const style=document.createElement('style');style.id='assetAccessoriesStyle';style.textContent='.assetAccessories{grid-column:1/-1;padding:16px;border:1px solid #d4dfe7;border-radius:12px;background:#f7fafc;margin:12px 0}.assetAccessories[hidden],.assetAccessories [hidden]{display:none!important}.assetAccessories h3{margin:0 0 12px;font-size:1rem}.assetAccessories h3 small{font-size:.8rem;font-weight:400;margin-left:8px}.assetAccessoryRow{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:end;margin:12px 0}.assetAccessoryRow label{margin:0!important;min-width:0}.assetAccessoryRow textarea{width:100%;box-sizing:border-box;resize:vertical;min-height:66px}.assetAccessoryRow button{min-width:40px;padding:8px!important}.assetAccessories [data-accessory-add]{margin-top:8px}';document.head.append(style);
  }
  return state;
 }
 function changed(form){form.dispatchEvent(new Event('input',{bubbles:true}))}
 function addRow(state,value={}){
  const row=document.createElement('div');row.className='assetAccessoryRow';row.dataset.accessoryId=text(value.id)||id();
  const label=document.createElement('label');label.append('DESCRIPCIÓN DEL ACCESORIO');
  const input=document.createElement('textarea');input.rows=2;input.placeholder='Ej.: batería marcada con las letras del equipo';input.value=text(value.description);input.disabled=state.readOnly;label.append(input);
  const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Quitar accesorio');remove.disabled=state.readOnly;
  remove.addEventListener('click',()=>{if(state.readOnly)return;row.remove();state.update();changed(state.section.closest('form'))});
  row.append(label,remove);state.list.append(row);return input;
 }
 function reset(form){const state=states.get(form);if(!state)return;state.choice.value='';state.section.querySelector('[data-cordless]').value='';const size=state.section.querySelector('[data-grinder-size]');if(size)size.value='';state.list.replaceChildren();state.details.hidden=true;state.section.querySelector('.grinderAccessoryList').open=false;state.key=text(form.elements?.id?.value);state.update()}
 function configure(form,criterion,readOnly=false){
  const state=mount(form);if(!state)return;
  const key=text(form.elements?.id?.value);if(state.key!==key){reset(form);state.key=key;}
  const grinder=isGrinder(form.elements?.clase?.value)||isGrinder(criterion?.name||criterion?.CI_ELEMENTO);
  state.section.querySelector('.grinderFields').hidden=!grinder;
  state.section.hidden=!grinder&&!(criterion?.isFixedAsset&&criterion?.allowAccessories);state.readOnly=readOnly;state.update();
  state.section.querySelectorAll('input,textarea,select,button').forEach(control=>{control.disabled=state.section.hidden||readOnly||!!control.closest('.grinderFields[hidden]');});
 }
 function load(form,asset){
  const state=mount(form);reset(form);state.key=text(asset.id);
  const wire=cordless(asset);
  state.section.querySelector('[data-cordless]').value=wire===null?'':wire?'yes':'no';
  const size=state.section.querySelector('[data-grinder-size]'),measurement=window.SKAssetRules?.assetSize?.(asset);
  if(size)size.value=measurement?.unit==='in'?measurement.value:'';
  const rows=normalize(accessoryRows(asset));state.choice.value=rows.length||accessoryFlag(asset)===true?'yes':accessoryFlag(asset)===false?'no':'';
  rows.forEach(row=>addRow(state,row));state.details.hidden=state.choice.value!=='yes';
  if(state.choice.value==='yes'&&!rows.length)addRow(state);state.update();
  if(isGrinder(asset))state.section.querySelector('.grinderAccessoryList').open=false;
 }
 function read(form){
  const state=states.get(form);if(!state||state.section.hidden)return {};
  const hasAccessories=state.choice.value==='yes'?true:state.choice.value==='no'?false:null;
  const details={};
  if(!state.section.querySelector('.grinderFields').hidden){
   const w=state.section.querySelector('[data-cordless]').value;
   details.inalambrica=w==='yes'?true:w==='no'?false:null;
   const size=state.section.querySelector('[data-grinder-size]');
   if(size?.value&&size.validity.valid){details.tamano=Number(size.value);details.unidadTamano='in';}
  }
  return {...details,hasAccessories,accessories:hasAccessories?normalize([...state.list.children].map(row=>({id:row.dataset.accessoryId,description:row.querySelector('textarea').value}))):[]};
 }
 window.SKAssetAccessories={mount,configure,load,read,reset,normalize,summary,grinderInfo};
})();
