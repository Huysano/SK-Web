// Consulta y administración de movimientos de Plaza Blending.
(()=>{
'use strict';
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let tab='delivery',reversing=false;
const store=()=>tab==='delivery'?'blendingDeliveries':'blendingIncomes';
const days=()=>tab==='delivery'?7:30;
const owner=()=>window.SKAdminAuth?.isAdmin?.()===true;
const sessionRenewalMessage='Debes renovar tu sesión para continuar. Inicia sesión nuevamente.';
let successTimer=0;
function requireCurrentSession(){
 const auth=window.SKAdminAuth;
 if(typeof auth?.requireOnlineSession!=='function'){alert(sessionRenewalMessage);return false}
 try{auth.requireOnlineSession();return true}catch{alert(sessionRenewalMessage);return false}
}
function showSuccess(message){
 let overlay=$('#adminRecordConfirmation');
 if(!overlay){
  overlay=document.createElement('section');overlay.id='adminRecordConfirmation';overlay.className='adminRecordConfirmation';overlay.hidden=true;
  overlay.setAttribute('role','status');overlay.setAttribute('aria-live','assertive');
  overlay.innerHTML='<div class="adminRecordConfirmationCard"><div class="adminRecordConfirmationCheck" aria-hidden="true">✓</div><h2>OPERACIÓN EXITOSA</h2><p></p></div>';
  document.body.append(overlay);
 }
 clearTimeout(successTimer);
 overlay.querySelector('p').textContent=message;
 overlay.hidden=false;
 requestAnimationFrame(()=>overlay.classList.add('visible'));
 successTimer=setTimeout(()=>{overlay.classList.remove('visible');setTimeout(()=>{overlay.hidden=true},180)},3500);
}
function movementOperator(row,people,peopleByDocument){
  const document=String(row.actorDocument||row.operatorDocument||'').trim();
  const person=(document?peopleByDocument.get(document):null)||people.get(row.operatorId);
  return person?.nombre||row.operatorName||document||'No informado';
}
async function rows(){const cutoff=Date.now()-days()*86400000;return(await all(store())).filter(x=>!x.deleted&&Date.parse(x.createdAt||x.updatedAt||0)>=cutoff).sort((a,b)=>Date.parse(b.createdAt||b.updatedAt||0)-Date.parse(a.createdAt||a.updatedAt||0))}
function balanceLine(row){if(row.movementType==='REVERSIÓN')return '<small><b>Saldo anterior:</b> '+esc(row.balanceBefore)+' · <b>'+(row.stockDelta>0?'+ Cantidad reintegrada:':'− Cantidad retirada:')+'</b> '+esc(row.quantity)+' · <b>Nuevo saldo:</b> '+esc(row.balanceAfter)+'</small>';if(tab!=='delivery'||row.assetId)return'';if(row.movementType==='DEVOLUCIÓN')return '<small><b>Cantidad retornada:</b> '+esc(row.quantity)+' · <b>Nuevo saldo:</b> '+esc(row.balanceAfter??'No disponible')+'</small>';const before=Number(row.balanceBefore),quantity=Number(row.quantity),after=Number(row.balanceAfter);if(!Number.isFinite(before)||!Number.isFinite(quantity)||!Number.isFinite(after))return'<small><b>Saldo anterior:</b> No disponible · <b>Cantidad entregada:</b> '+esc(row.quantity||1)+' · <b>Nuevo saldo:</b> No disponible</small>';return'<small><b>Saldo anterior:</b> '+esc(before)+' · <b>Cantidad entregada:</b> '+esc(quantity)+' · <b>Nuevo saldo:</b> '+esc(after)+'</small>'}
function replacementLine(row){
 if(tab!=='delivery'||row.assetId||row.movementType==='DEVOLUCIÓN'||row.movementType==='REVERSIÓN')return '';
 const value=row.bringsReplacement;
 const label=value==='first-delivery'?'PRIMERA ENTREGA':value===true?'SÍ':value===false?'NO':'';
 return label?'<small><b>Trae reposición:</b> '+label+'</small>':'';
}
async function render(){const list=$('#plazaMovementList'),status=$('#plazaMovementStatus');if(!list)return;document.querySelectorAll('[data-movement-tab]').forEach(button=>{const active=button.dataset.movementTab===tab;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))});const result=await rows(),people=await all('personal'),assets=await all('assets'),names=new Map(people.map(x=>[x.id,x])),peopleByDocument=new Map(people.filter(x=>x.documento).map(x=>[String(x.documento).trim(),x]));status.textContent=result.length+' registros recientes'+(owner()?'':' · Modo consulta');list.innerHTML=result.map(row=>{const isReturn=row.movementType==='DEVOLUCIÓN',isReversal=row.movementType==='REVERSIÓN',person=names.get(isReturn?row.returnedById:row.recipientId),operatorName=movementOperator(row,names,peopleByDocument),reversed=row.reversed===true||row.reversado===true,date=new Date(row.createdAt||row.updatedAt),actions=owner()&&!row.assetId&&!isReturn&&!isReversal&&!reversed&&row.deliveryType!=='PRÉSTAMO'?'<div class="rowActions"><button type="button" class="reverseBtn" data-reverse="'+esc(row.id)+'">REVERTIR</button></div>':'';return '<div class="row"'+(reversed?' style="background:#fff3cd;border-left:4px solid #b7791f"':isReversal?' style="background:#e9f6ed;border-left:4px solid #2f855a"':'')+'><div><b>'+(isReversal?'REVERSIÓN · ':isReturn?'DEVOLUCIÓN · ':'')+esc(row.itemName||row.itemId||'Elemento')+'</b><small>'+esc(date.toLocaleString('es-CO'))+(tab==='income'?' · Cantidad: '+esc(row.quantity||1):'')+'</small>'+balanceLine(row)+replacementLine(row)+(tab==='delivery'&&(row.assetId||row.deliveryType||isReturn)?'<small>'+esc(window.SKAssetRules.movementLabel(row,assets)||row.assetId||'Cantidad: '+row.quantity+' '+(row.unit||'Unidad'))+'</small><small>'+esc(isReturn?'Regresa a Bodega de Superficie':'Tipo de entrega: '+(row.deliveryType||'No especificado'))+'</small>':'')+(tab==='delivery'?'<small>'+(row.exitKind==='mine'?'Mina de destino: ':isReturn?'Devuelve: ':'Recibe: ')+esc(row.destinationMine||person?.nombre||(isReturn?row.returnedByName:row.recipientName)||'No informado')+'</small>'+(row.exitKind==='mine'?'<small>Quién transporta: '+esc([row.recipientName||person?.nombre,row.recipientDocument||person?.documento].filter(Boolean).join(' · ')||'No registrado')+'</small>':'')+(isReturn?'<small>Fecha de devolución: '+esc(new Date(row.returnedAt||row.createdAt).toLocaleString('es-CO'))+'</small>':''):'')+(isReversal?'<small>Movimiento original: '+esc(new Date(row.originalCreatedAt).toLocaleString('es-CO'))+'</small>':'')+(row.reversalRequestedBy?'<small><b>Reversión solicitada por:</b> '+esc(row.reversalRequestedBy)+'</small>':'')+'<small><b>'+(isReversal?'Bodeguero/a de turno del movimiento original:':'Bodeguero/a de turno:')+'</b> '+esc(row.shiftKeeperName||row.shiftKeeperDocument||'Sin dato histórico')+'</small><small><b>'+(isReversal?'Movimiento original registrado por:':'Registrado por:')+'</b> '+esc(operatorName)+'</small>'+(reversed?'<small><b>REVERSADO</b> · '+esc(row.reversedAt?new Date(row.reversedAt).toLocaleString('es-CO'):'')+'</small>':'')+'</div>'+actions+'</div>'}).join('')||'<p class="hint">No hay movimientos en este período.</p>'}
async function reverse(id,source=tab,selected){
 if(!requireCurrentSession())return;
 if(!owner())return alert('Tu rol permite consultar, pero no revertir movimientos.');
 if(reversing)return;
 const type=source,local=(await all(type==='income'?'blendingIncomes':'blendingDeliveries')).find(x=>x.id===id&&!x.deleted);
 if(selected&&local?.syncState==='pending')throw new Error('Este movimiento tiene cambios pendientes. Sincroniza primero.');
 const row=selected||local;
 if(!row||row.reversed===true||row.reversado===true||row.movementType==='REVERSIÓN')return;
 const entered=prompt('Reversión solicitada por:\n\nEscribe el nombre de la persona que solicitó la reversión.');
 if(entered===null)return;
 const reversalRequestedBy=entered.trim();
 if(!reversalRequestedBy||reversalRequestedBy.length>200)return alert('Indica quién solicitó la reversión (máximo 200 caracteres).');
 if(!confirm('¿REVERTIR este '+(type==='delivery'?'registro de entrega':'registro de ingreso')+' de '+(row.quantity||1)+'?\n\n'+(type==='delivery'?'La cantidad se SUMARÁ a las existencias actuales.':'La cantidad se RESTARÁ de las existencias actuales.')+'\n\nSe creará un movimiento con la fecha y hora de la reversión. El original quedará REVERSADO y los saldos históricos se conservarán.\n\nReversión solicitada por: '+reversalRequestedBy))return;
 reversing=true;
 try{
  $('#plazaMovementStatus').textContent='Revirtiendo movimiento en la base central…';
  if(!requireCurrentSession())return;
  const result=await window.SKAdminAuth.request('adminReverseMovementV2',{type,movementId:id,reversalRequestedBy,recordedAt:new Date().toISOString()});
  if(typeof window.writeSyncedSnapshot==='function')await window.writeSyncedSnapshot(result.data);
  else for(const name of ['inventoryStock','blendingDeliveries','blendingIncomes'])if(Array.isArray(result.data?.[name])){await clearStore(name);for(const item of result.data[name])await put(name,item)}
  await refresh();await refreshMovements();
  showSuccess((result.alreadyApplied?'Esta reversión ya estaba registrada.':'Reversión registrada.')+' Nuevo saldo: '+result.movement.balanceAfter);
 }catch(error){
  const message=String(error?.message||error);
  alert(/sesi[oó]n|acceso local activo|vuelve a ingresar|inicia sesi[oó]n/i.test(message)?sessionRenewalMessage:'No se pudo revertir: '+(/Solicitud no válida/.test(message)?'Actualiza Code.gs y publica una nueva versión de la implementación existente antes de usar esta reversión.':message));await render();
 }finally{reversing=false}
}
let paintLedger,loadRevision=0;
async function refreshMovements(){
 const host=$('#adminPlazaLedger');if(!host||!window.SKPlazaLedger)return render();
 window.SKHistoryClient?.attach?.($('#plazaMovements .sectionHead')||host.parentElement,()=>({warehouse:'plaza',series:['blendingDeliveries','blendingIncomes','warehouseQuantityHistory'],from:host.querySelector('[data-from]')?.value||'',to:host.querySelector('[data-to]')?.value||'',search:host.querySelector('[data-search]')?.value||'',title:'Historial de Plaza Blending'}));
 const revision=++loadRevision;
 const stores=['blendingDeliveries','blendingIncomes','warehouseQuantityHistory','inventoryCriteria'];
 const values=await Promise.all(stores.map(name=>all(name)));
 if(revision!==loadRevision)return;
 if(!paintLedger)paintLedger=window.SKPlazaLedger.mount(host,{canReverse:owner,reverse});
 paintLedger(Object.fromEntries(stores.map((name,i)=>[name,values[i]])));
 if($('#movementDetails')?.open)await render();
}
window.SKPlazaMovements={refresh:refreshMovements,reverseRecord:(row,series)=>reverse(row.id,series==='blendingIncomes'?'income':'delivery',row)};
window.addEventListener('load',()=>{$('#movementDetails')?.addEventListener('toggle',()=>{if($('#movementDetails').open)render()});$('.plazaMovementsBtn')?.addEventListener('click',async()=>{if(window.SKAdminNav?.go)await window.SKAdminNav.go('plazaMovements');else{showView('plazaMovements');refreshMovements()}});document.querySelectorAll('[data-movement-tab]').forEach(button=>button.addEventListener('click',()=>{tab=button.dataset.movementTab;render()}));$('#plazaMovementList')?.addEventListener('click',event=>{const reverseButton=event.target.closest('[data-reverse]');if(reverseButton)reverse(reverseButton.dataset.reverse)});window.addEventListener('skweb-synced',()=>{if($('#plazaMovements')?.classList.contains('active'))refreshMovements()});window.addEventListener('skadmin-permissions',()=>{if($('#plazaMovements')?.classList.contains('active'))refreshMovements()})});
})();
