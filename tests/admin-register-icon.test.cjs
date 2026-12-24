const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync('admin-home-navigation.js','utf8');

function openMenu(admin){
 let dialog;
 const arrow={cloneNode:()=>({removeAttribute(){}})};
 const document={
  readyState:'loading',
  getElementById:id=>id==='adminBack'?arrow:null,
  createElement:()=>({
   setAttribute(){},append(){},addEventListener(type,handler){this[type]=handler},
   querySelector(){return null}
  }),
  addEventListener(){},
  head:{appendChild(){}},
  body:{appendChild(node){dialog=node}}
 };
 const window={
  SKAdminAuth:{ready:()=>true,isAdmin:()=>admin,canView:()=>false,isOwner:()=>false},
  addEventListener(){}
 };
 vm.runInNewContext(source,{document,window});
 window.SKAdminNav.openRegisterMenu();
 return dialog;
}

test('el icono de documentos aparece en el menú de administrador y auxiliar',()=>{
 for(const admin of [true,false]){
  const dialog=openMenu(admin);
  assert.match(dialog.innerHTML,/<button type="button" data-open="actas"><img class="registerDocumentIcon" src="icons\/registro-documentos\.svg" alt="" width="40" height="40">REGISTRO DE DOCUMENTOS<\/button>/);
  let removed=false;
  dialog.remove=()=>{removed=true};
  dialog.click({target:{closest:selector=>selector==='[data-open]'?{dataset:{open:'actas'}}:null}});
  assert.equal(removed,false,'el acceso sin permiso debe permanecer bloqueado');
 }
});
