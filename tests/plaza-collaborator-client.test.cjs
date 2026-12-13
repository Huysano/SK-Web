const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('plaza/plaza.js','utf8');
const formSource=fs.readFileSync('plaza/plaza-collaborator.js','utf8');
const person={id:'local-person-1',documento:'123',nombre:'Ana Perez',empresa:'SK',area:'Producción',cargo:'Ayudante',telefono:'3001234567',syncState:'pending',pendingOperation:'create'};
function client(local=person){
 const snapshots=[],requests=[];
 const ctx=vm.createContext({data:{personal:[structuredClone(local)],blendingDeliveries:[{id:'delivery',recipientId:local.id}],blendingIncomes:[{id:'income',broughtById:local.id}]},token:'session',localSaveTask:null,
  norm:value=>String(value||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),
  window:{SKPlazaLocal:{write:async value=>snapshots.push(structuredClone(value))}},deviceAccess:{revokeToken(){}},logout(){throw Error('Unexpected logout')},
  post:async request=>{requests.push(request);return {ok:true,exists:true,user:{...person,id:'central-person',syncState:undefined,pendingOperation:undefined}}}});
 vm.runInContext(source.slice(source.indexOf('  function samePendingRow('),source.indexOf('  function reconcilePlazaSnapshot(')),ctx);
 vm.runInContext(source.slice(source.indexOf('  async function syncPendingCollaborators('),source.indexOf('  async function sync(silent=')),ctx);
 return {ctx,requests,snapshots};
}
test('duplicate create with identical public data is acknowledged without an implicit update',async()=>{
 const {ctx,requests}=client();await ctx.syncPendingCollaborators();
 assert.equal(requests.length,1);assert.equal(requests[0].update,false);
 assert.equal(ctx.data.personal[0].id,'central-person');assert.equal(ctx.data.personal[0].syncState,undefined);
 assert.equal(ctx.data.blendingDeliveries[0].recipientId,'central-person');assert.equal(ctx.data.blendingIncomes[0].broughtById,'central-person');
});
test('duplicate create with different data preserves the local request and remaps movements for review',async()=>{
 const {ctx,requests}=client({...person,telefono:'3009999999'});await ctx.syncPendingCollaborators();
 const saved=ctx.data.personal[0];assert.equal(saved.id,'central-person');assert.equal(saved.telefono,'3009999999');assert.equal(saved.syncState,'pending');assert.equal(saved.pendingConflict,true);
 assert.match(saved.syncError,/revisión administrativa/);assert.equal(ctx.data.blendingDeliveries[0].recipientId,'central-person');
 await ctx.syncPendingCollaborators();assert.equal(requests.length,1);assert.equal(ctx.data.personal.length,1);
});
test('a concurrent local edit is preserved when the earlier create receives its acknowledgement',async()=>{
 const {ctx}=client();const post=ctx.post;
 ctx.post=async request=>{const result=await post(request);ctx.data.personal[0].telefono='3005555555';return result};
 await ctx.syncPendingCollaborators();assert.equal(ctx.data.personal[0].telefono,'3005555555');assert.equal(ctx.data.personal[0].syncState,'pending');
});
test('operators can correct their unsent creation but cannot edit a central collaborator',()=>{
 let role='plaza_operator';const ctx=vm.createContext({window:{SKPlaza:{getUser:()=>({role})}}});
 const declaration=formSource.match(/  const canEditPerson=[^\n]+/)[0];vm.runInContext(declaration+'\nglobalThis.canEdit=canEditPerson;',ctx);
 assert.equal(ctx.canEdit({id:'central-person'}),false);assert.equal(ctx.canEdit(person),true);
 assert.equal(ctx.canEdit({...person,pendingOperation:'update',pendingConflict:true}),false);
 for(role of ['plaza_assistant','plaza_supervisor','plaza_admin'])assert.equal(ctx.canEdit({id:'central-person'}),true);
 role=undefined;assert.equal(ctx.canEdit({id:'central-person'}),false);
});
