(()=>{
const norm=v=>(v||'').toString().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();let machines=[],parts=[],people=[],partsVersion=0;
const assetNo=a=>window.SKAssetFields?.numero(a)||a.numeroClase||a.numeroYT||a.orden||'';
const assetMark=a=>window.SKAssetFields?.marca(a)||a.marcaActual||a.marcaInterna||'';
const machineLabel=(a,t)=>{const roman=assetMark(a),serial=window.SKAssetRules.searchSerial(a.serial);if(t==='Columna')return[roman,serial].filter(Boolean).join(' - ');const no=assetNo(a);return[no&&`YT ${no}`,roman,serial].filter(Boolean).join(' - ')};
function matchesItemSearch(text,number,query){
 const q=norm(query),haystack=norm(text);
 const requested=q.match(/\bitem\s*(\d+)\b/);
 if(requested){
  const actual=String(number??'').trim()||haystack.match(/\bitem\s*(\d+)\b/)?.[1]||'';
  const rest=q.replace(requested[0],' ').replace(/\s+/g,' ').trim();
  return actual===requested[1]&&(!rest||haystack.includes(rest));
 }
 if(/^\d+$/.test(q)&&String(number??'').trim())return String(number).trim()===q;
 return !q||haystack.includes(q);
}
function box(input,id){let b=document.querySelector('#'+id);if(!b){b=document.createElement('div');b.id=id;b.className='liveSuggestions';input.parentElement.append(b)}return b}
function closeBoxes(){document.querySelectorAll('.liveSuggestions').forEach(b=>b.classList.remove('open'))}
function render(input,id,rows,onPick){
 const b=box(input,id),q=norm(input.value),query=window.SKAssetSearch.query(input.value);
 const hits=[];
 for(const row of rows){
  let content;
  if(row.a){
   const detail=query.extra(row.a,row.label);if(detail===null)continue;
   content=query.html([row.label,detail].filter(Boolean).join(' · '));
  }else{
   const searchText=row.p?[row.label,...window.SKSpareGroups.aliases(row.p)].join(' '):row.label;
   if(!(row.p?matchesItemSearch(searchText,row.p.numero,q):!q||norm(row.label).includes(q)))continue;
   const badges=id==='partLive'?window.SKSpareGroups.itemBadges(row.p):'';
   const blocked=row.p&&window.SKSpareGroups.warehouseRestriction(row.p,'plaza');
   content=(blocked?'<span aria-label="Operación no permitida">⊘ </span>':'')+badges+window.SKAssetSearch.escape(row.label)+window.SKSpareGroups.aliasLine(row.p,q);
  }
  hits.push({row,content});if(hits.length===50)break;
 }
 b.innerHTML=hits.map(({content},i)=>`<button type="button" data-i="${i}">${content}</button>`).join('')||(q?'<div class="noSuggestion">Sin coincidencias</div>':'');
 b.classList.toggle('open',!!hits.length||!!q);
 b.onclick=e=>{const bt=e.target.closest('[data-i]');if(!bt)return;onPick(hits[Number(bt.dataset.i)].row);b.classList.remove('open')};
}
async function rebuildMachines(clear=false){if(typeof all!=='function')return;const t=$('#equipmentType').value,input=$('#conAssetSearch');if(clear){input.value='';$('#conAsset').value='';$('#conModel').value='';$('#conSerial').value=''}$('#serialField').hidden=t==='Columna';input.disabled=!t;input.placeholder=t==='Columna'?'Marca interna romana de la Columna…':'Número de YT o marca interna romana…';machines=(await all('assets')).filter(a=>!a.deleted&&norm(a.clase)===norm(t)).map(a=>({a,label:machineLabel(a,t)})).filter(x=>x.label).sort((x,y)=>(Number(assetNo(x.a))||999999)-(Number(assetNo(y.a))||999999)||x.label.localeCompare(y.label,'es',{numeric:true}))}
function syncOrigin(model){const type=$('#equipmentType').value||'YT',sel=$('#origin'),number=model||sel.value.match(/(28|29)$/)?.[1]||'29';sel.innerHTML=['29','28'].map(n=>`<option value="${type}${n}">${type} ${n}</option>`).join('');sel.value=type+number}
async function loadMachines(){await rebuildMachines(true);syncOrigin();await loadParts();box($('#conAssetSearch'),'machineLive').innerHTML=''}
function pickMachine(x){$('#conAssetSearch').value=x.label;const sel=$('#conAsset');sel.innerHTML='';option(sel,x.a.id,assetLabel(x.a));sel.value=x.a.id;$('#conModel').value=x.a.modelo||'';$('#conSerial').value=x.a.serial&&norm(x.a.serial)!=='no aplica'?x.a.serial:'';syncOrigin(['28','29'].includes(String(x.a.modelo))?String(x.a.modelo):undefined);loadParts()}
async function searchMachines(event){if(event.type==='input'){$('#conAsset').value='';$('#conModel').value='';$('#conSerial').value=''}await rebuildMachines(false);render($('#conAssetSearch'),'machineLive',machines,pickMachine)}
async function loadParts(){if(typeof db==='undefined'||!db)return;const input=$('#partSearch'),sel=$('#part'),version=++partsVersion,rows=await window.SKSpareCatalog.read();if(version!==partsVersion)return;parts=window.SKSpareCatalog.filter(rows,$('#equipmentType').value,$('#origin').value).map(p=>({p,label:p.numero?`${p.numero} - ${p.nombre}`:p.nombre})).sort((x,y)=>(Number(x.p.numero)||999)-(Number(y.p.numero)||999)||x.p.nombre.localeCompare(y.p.nombre));if(sel.value&&!parts.some(row=>row.p.id===sel.value)){sel.value='';$('#partNo').value='';$('#partName').value=''}const suggestions=box(input,'partLive');if(suggestions.classList.contains('open'))render(input,'partLive',parts,pickPart)}
function pickPart(x){const reason=window.SKSpareGroups.warehouseRestriction(x.p,'plaza');if(reason){window.SKSpareGroups.showRestriction(x.label,reason);return}$('#partSearch').value=x.label;const sel=$('#part');sel.innerHTML='';option(sel,x.p.id,x.label);sel.value=x.p.id;$('#partNo').value=x.p.numero||'';$('#partName').value=x.p.nombre||''}
function searchParts(event){if(event.type==='input'){$('#part').value='';$('#partNo').value='';$('#partName').value=''}render($('#partSearch'),'partLive',parts,pickPart)}
async function loadPeople(){if(typeof db==='undefined'||!db)return;people=(await all('personal')).filter(p=>!p.deleted).map(p=>({p,label:`${p.documento||''} - ${p.nombre||''}`})).sort((a,b)=>a.label.localeCompare(b.label,'es',{numeric:true}));renderPersonal();const sel=$('#responsible'),input=$('#responsibleSearch');let chosen=people.find(x=>x.p.id===sel?.value)||(!input.value&&people.find(x=>x.p.documento==='1046903159'||/juan fernando echavarr[ií]a/i.test(x.p.nombre||'')));if(chosen)pickResponsible(chosen)}
function pickResponsible(x){const sel=$('#responsible');sel.replaceChildren(new Option(x.label,x.p.id));sel.value=x.p.id;$('#responsibleSearch').value=x.label}
function searchResponsible(event){const sel=$('#responsible');if(event.type==='input')sel.value='';render($('#responsibleSearch'),'responsibleLive',people,pickResponsible)}
function clearResponsible(){const input=$('#responsibleSearch'),sel=$('#responsible');if(input)input.value='';if(sel)sel.value='';if(input){input.focus();render(input,'responsibleLive',people,pickResponsible)}}
function addResponsibleClear(){const input=$('#responsibleSearch');if(!input||$('#responsibleClear'))return;input.style.paddingRight='44px';const b=document.createElement('button');b.type='button';b.id='responsibleClear';b.textContent='×';b.title='Cambiar responsable';Object.assign(b.style,{position:'absolute',right:'7px',bottom:'6px',width:'33px',height:'33px',minHeight:'0',padding:'0',borderRadius:'50%',background:'#e8edf2',color:'#33475b',fontSize:'22px',lineHeight:'28px',zIndex:'4'});input.parentElement.append(b);b.addEventListener('click',clearResponsible)}
function renderPersonal(){const q=norm($('#personalSearch')?.value),rows=people.filter(x=>!q||norm(x.label+' '+(x.p.empresa||'')+' '+(x.p.area||'')+' '+(x.p.cargo||'')).includes(q));$('#personalList').innerHTML=rows.map(x=>`<button type="button" class="assetRow" data-person-edit="${x.p.id}"><b>${x.p.nombre||''}</b><small>${x.p.documento||''} · ${x.p.empresa||''} · ${x.p.area||''} · ${x.p.cargo||''}</small></button>`).join('')||'<p class="hint">No hay personas que coincidan.</p>';const n=$('#personalShown');if(n)n.textContent=`${rows.length} de ${people.length} personas`}
function ensurePersonalAdmin(){const f=$('#personalForm');if(!f)return;f.addEventListener('submit',savePerson,true);$('#newPersonBtn')?.addEventListener('click',newPerson)}
function newPerson(){const f=$('#personalForm');f.reset();f.elements.id.value='';f.querySelector('#personSaveBtn').textContent='Guardar persona'}
async function savePerson(e){e.preventDefault();e.stopImmediatePropagation();const f=e.currentTarget,x=fd(f),rows=await all('personal'),doc=(x.documento||'').trim();const dup=rows.find(p=>(p.documento||'').trim()===doc&&p.id!==x.id);if(dup)return alert('Funcionario ya existe');if(x.id){const old=rows.find(p=>p.id===x.id);await put('personal',{...old,...x,documento:doc,updatedAt:now(),syncState:'pending'});alert('Datos del funcionario actualizados.')}else{delete x.id;await put('personal',{...x,...mark(),documento:doc});alert('Persona registrada.')}newPerson();await refresh();await loadPeople()}
async function prepareSearches(){if(typeof db==='undefined'||!db)return;await rebuildMachines(false);await loadParts();await loadPeople()}
window.addEventListener('skweb-db-ready',prepareSearches);
window.addEventListener('skweb-person-deleted',loadPeople);
window.SKConsumptionParts={syncOrigin,loadParts};
window.addEventListener('skweb-inventory-refresh',loadParts);window.addEventListener('skweb-synced',()=>{loadParts();loadPeople()});
window.refreshConsumptionMachines=()=>rebuildMachines(false);
window.addEventListener('load',()=>{const t=$('#equipmentType'),m=$('#conAssetSearch'),p=$('#partSearch'),o=$('#origin'),r=$('#responsibleSearch'),ps=$('#personalSearch');addResponsibleClear();if(t&&!t.value)t.value='YT';t?.addEventListener('change',loadMachines);m?.addEventListener('input',searchMachines);m?.addEventListener('focus',searchMachines);p?.addEventListener('input',searchParts);p?.addEventListener('focus',searchParts);o?.addEventListener('change',loadParts);r?.addEventListener('input',searchResponsible);r?.addEventListener('focus',searchResponsible);ps?.addEventListener('input',renderPersonal);document.addEventListener('click',e=>{if(!e.target.closest('#conAssetSearch,#machineLive,#partSearch,#partLive,#responsibleSearch,#responsibleClear,#responsibleLive'))closeBoxes()});ensurePersonalAdmin();void prepareSearches()});
})();