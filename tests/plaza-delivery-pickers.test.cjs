const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'../plaza',file),'utf8');

test('Receptor y Quién trae solo usan el desplegable de Plaza, sin sugerencias de datalist',()=>{
  const html=read('index.html');
  for(const prefix of ['recipient','incomeCollaborator']){
    const input=html.match(new RegExp('<input id="'+prefix+'Search"[^>]*>'))[0];
    assert.doesNotMatch(input,/\slist=/);
    assert.ok(input.includes('aria-controls="'+prefix+'Options"'));
    assert.equal(html.match(new RegExp('id="'+prefix+'Options"','g')).length,1);
  }
  assert.doesNotMatch(html+read('plaza-collaborator.js'),/plazaPeopleOptions/);
});

// Ejecutar los manejadores reales con un DOM mínimo y personas ficticias.
function recipientPicker({income=false,mode='assignment'}={}){
  const prefix=income?'incomeCollaborator':'recipient',formId=income?'incomeForm':'deliveryForm';
  const people=Array.from({length:65},(_,i)=>({id:'p'+i,nombre:'Persona '+i,documento:String(12000+i)}));
  people.push({id:'a',nombre:'Raúl Ruiz',documento:'7311'},{id:'b',nombre:'Raúl Ruiz',documento:'7312',cargo:'Mecánico',empresa:'DESMIN'},
    {id:'c',nombre:'Persona inactiva',active:false},{id:'d',nombre:'Persona borrada',deleted:true});
  function element(tag='div'){
    const listeners={};
    return {value:'',tagName:tag.toUpperCase(),dataset:{},hidden:false,
      addEventListener(name,fn){(listeners[name]??=[]).push(fn)},
      fire(type,event={}){
        const e={target:this,preventDefault(){},stopPropagation(){},...event};
        for(const listener of listeners[type]||[])listener(e);
        this['on'+type]?.(e);
      },
      setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}};
  }
  const search=element('input'),document=element(),panel={hidden:true},options=element(),id=element('input');
  const form=element('form'),field=element('label');
  const nodes={['#'+prefix+'Search']:search,['#'+prefix+'Results']:panel,['#'+prefix+'Options']:options,
    ['#'+formId]:form,['#'+prefix+'Id']:id,'#deliveryRecipientField':field,'#incomeCollaboratorField':field};
  if(income){
    nodes['#newIncomeCollaborator']=element('button');
    nodes['#editIncomeCollaborator']=element('button');
    nodes['#incomeCollaboratorNoMatch']=element();
  }
  if(!income)form.dataset.deliveryMode=mode;
  field.contains=node=>node===search||node===options;
  field.after=node=>{nodes['#'+node.id]=node};
  search.form=form;search.closest=()=>field;
  search.focus=()=>{document.activeElement=search;search.fire('focus')};
  search.select=()=>{search.selectedText=search.value};
  document.createElement=tag=>{
    const el=element(tag),parts={};
    el.classList={contains:name=>(el.className||'').split(' ').includes(name)};
    el.replaceWith=node=>{nodes['#'+el.id]=node};
    el.focus=()=>{if(document.activeElement===search)search.fire('blur');document.activeElement=el};
    el.closest=selector=>selector===tag+'#'+el.id?el:null;
    el.querySelector=selector=>parts[selector];
    Object.defineProperty(el,'innerHTML',{set(markup){
      el.markup=markup;
      for(const [,inputId] of markup.matchAll(/<input id="([^"]+)"/g))nodes['#'+inputId]=element('input');
      for(const [attr] of markup.matchAll(/data-recipient-[a-z-]+/g)){
        parts['['+attr+']']={textContent:'',closest:el.closest};
      }
    }});
    return el;
  };
  Object.defineProperty(options,'innerHTML',{set(markup){
    this.markup=markup;
    this.children=Array.from(markup.matchAll(/id="(\w+Option-\d+)"[^>]*(data-(?:recipient|income-collaborator)-id)="([^"]+)"/g),
      ([,id,attr,key])=>({id,getAttribute:k=>k===attr?key:null,closest(s){return s==='['+attr+']'?this:null},
        classList:{add(){},remove(){}},scrollIntoView(){}}));
  }});
  const src=read('plaza-collaborator.js'),part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
  const ctx={document,recipientId:income?null:id,incomeCollaboratorId:income?id:null,$:key=>nodes[key],
    window:{SKPlaza:{getData:()=>({personal:people}),incomeSupplier:{id:'external:supplier',nombre:'Proveedor - Vendedor'},
      validateDeliveryRecipient(key){assert.equal(income,false);ctx.validated=key},
      validateIncomeCollaborator(key,{announce}){assert.equal(income,true);assert.equal(announce,false);ctx.validated=key},
      recipientDestinationChanged(){assert.equal(income,false)}}},
    updateDeliveryEditButton(){},updateDeliveryRegisterButton(){}};
  vm.runInNewContext(part('  const people=','  function loadFormOptions')+part('  const esc=','  function ensurePersonalStyles')+
    part('  const personKey=','  function bindMineCarrier')+part('  const incomeSupplier=','  function ensureRecipientNoMatch')+
    part('  function ensureIncomeNoMatch','  function renderContacts')+
    `this.picker=bindPersonSearch('${prefix}');ensurePersonInfo('${prefix}');`,ctx);
  return {search,document,panel,options,id,ctx,form,get summary(){return nodes['#'+prefix+'Info']}};
}

test('Receptor lista más de 60 activos y conserva el documento elegido entre homónimos',()=>{
  const {search,panel,options,id,ctx,summary}=recipientPicker();
  search.fire('focus');
  assert.equal(options.children.length,67);
  search.value='raul';search.fire('input');
  assert.equal(options.children.length,2);
  options.fire('click',{target:options.children.find(x=>x.getAttribute('data-recipient-id')==='b')});
  search.fire('change');
  assert.equal(id.value,'b');assert.equal(ctx.validated,'b');
  assert.equal(summary.querySelector('[data-recipient-document]').textContent,'7312');
  assert.equal(panel.hidden,true);assert.equal(search['aria-expanded'],'false');
});

test('El botón del receptor muestra sus cuatro datos y Escape conserva la selección al volver a buscar',()=>{
  const {search,document,panel,options,summary,form,id}=recipientPicker();
  search.value='7312';search.fire('input');search.fire('keydown',{key:'Enter'});
  assert.equal(summary.tagName,'BUTTON');assert.equal(summary.type,'button');
  assert.equal(summary.hidden,false);
  const part=key=>summary.querySelector('[data-recipient-'+key+']');
  assert.deepEqual(['name','document','role','company'].map(key=>part(key).textContent),
    ['Raúl Ruiz','7312','Mecánico','DESMIN']);
  form.fire('click',{target:part('role')});
  assert.equal(document.activeElement,search);
  assert.equal(search.selectedText,'Raúl Ruiz');assert.equal(options.children.length,67);
  assert.equal(summary.hidden,true);assert.equal(panel.hidden,false);
  search.fire('keydown',{key:'Escape'});
  assert.equal(document.activeElement,summary);
  assert.equal(id.value,'b');assert.equal(search.value,'Raúl Ruiz');
  assert.equal(summary.hidden,false);assert.equal(part('document').textContent,'7312');
  assert.equal(panel.hidden,true);assert.equal(search['aria-expanded'],'false');
});

test('Al reabrir el receptor se puede elegir otro homónimo y el reinicio deja el buscador disponible',()=>{
  const {search,options,panel,summary,form,id,ctx}=recipientPicker();
  search.value='7312';search.fire('input');search.fire('keydown',{key:'Enter'});
  form.fire('click',{target:summary});
  search.value='7311';search.fire('input');
  options.fire('click',{target:options.children[0]});
  assert.equal(ctx.validated,'a');assert.equal(id.value,'a');
  assert.equal(summary.querySelector('[data-recipient-document]').textContent,'7311');
  const plaza=read('plaza.js');
  form.reset=()=>form.fire('reset');
  form.elements={destination:{dataset:{}}};
  vm.runInNewContext(plaza.slice(plaza.indexOf('  function discardDeliveryForm()'),plaza.indexOf('  function discardIncomeForm()'))+
    'discardDeliveryForm();',{$:ctx.$,resetMovementTime(){},clearItemSearch(){},renderDeliveryDraft(){},updateDeliveryFields(){}});
  assert.equal(id.value,'');assert.equal(search.value,'');
  assert.equal(summary.hidden,true);assert.equal(panel.hidden,true);
  assert.equal(search['aria-expanded'],'false');
  search.focus();assert.equal(panel.hidden,false);
});

test('Al pasar a Elemento el cambio de foco no reabre Receptor. Escape y Enter funcionan por teclado',()=>{
  const {search,document,panel,id,ctx}=recipientPicker();
  search.value='Persona';search.fire('input');
  document.fire('pointerdown',{target:{}});search.fire('change');
  assert.equal(panel.hidden,true);
  search.fire('click');assert.equal(panel.hidden,false);
  let prevented=false;
  search.fire('keydown',{key:'Escape',preventDefault(){prevented=true}});
  assert.ok(prevented&&panel.hidden);
  search.value='7311';search.fire('input');search.fire('keydown',{key:'ArrowDown'});
  assert.equal(search['aria-activedescendant'],'recipientOption-0');
  search.fire('keydown',{key:'Enter'});
  assert.equal(id.value,'a');assert.equal(ctx.validated,'a');assert.equal(panel.hidden,true);
  search.value='no existe';search.fire('input');
  assert.equal(id.value,'');assert.equal(panel.hidden,true);
});

test('Quién trae lista todos los activos, conserva el homónimo elegido y admite cambiarlo y reiniciar',()=>{
  const ui=recipientPicker({income:true}),{search,options,id,panel,form,ctx}=ui;
  search.focus();
  assert.equal(options.children.length,68);
  assert.match(options.markup,/class="incomeSupplierOption"/);
  search.value='raul';search.fire('input');
  assert.equal(options.children.length,2);assert.equal(id.value,'');
  options.fire('click',{target:options.children.find(x=>x.getAttribute('data-income-collaborator-id')==='b')});
  search.fire('change');
  assert.equal(id.value,'b');assert.equal(ctx.validated,'b');
  assert.match(ui.summary.markup,/QUIÉN TRAE/);
  assert.deepEqual(['name','document','role','company'].map(key=>ui.summary.querySelector('[data-recipient-'+key+']').textContent),
    ['Raúl Ruiz','7312','Mecánico','DESMIN']);
  form.fire('click',{target:ui.summary});
  assert.equal(options.children.length,68);assert.equal(ui.summary.hidden,true);
  search.fire('keydown',{key:'Escape'});
  assert.equal(ui.summary.hidden,false);assert.equal(id.value,'b');
  form.fire('click',{target:ui.summary});
  search.value='7311';search.fire('input');search.fire('keydown',{key:'Enter'});
  assert.equal(id.value,'a');assert.equal(ctx.validated,'a');
  form.fire('reset');
  assert.equal(id.value,'');assert.equal(search.value,'');
  assert.equal(ui.summary.hidden,true);assert.equal(panel.hidden,true);
});

test('Proveedor - Vendedor se selecciona con el teclado y se puede sustituir por un funcionario',()=>{
  const ui=recipientPicker({income:true}),{search,options,id,panel,form,ctx}=ui;
  search.value='vendedor';search.fire('input');
  assert.equal(options.children.length,1);
  assert.equal(ctx.$('#newIncomeCollaborator').hidden,true);
  search.fire('keydown',{key:'ArrowDown'});
  assert.equal(search['aria-activedescendant'],'incomeCollaboratorOption-0');
  search.fire('keydown',{key:'Enter'});
  assert.equal(id.value,'external:supplier');assert.equal(ctx.validated,id.value);
  assert.equal(ui.summary.classList.contains('incomeSupplierSelected'),true);
  assert.equal(ui.summary.querySelector('[data-recipient-name]').textContent,'Proveedor - Vendedor');
  assert.doesNotMatch(ui.summary.markup,/data-recipient-(document|role|company)/);
  form.fire('click',{target:ui.summary});
  search.value='7312';search.fire('input');search.fire('keydown',{key:'Tab'});search.fire('change');
  assert.equal(id.value,'b');assert.equal(ctx.validated,'b');
  assert.equal(ui.summary.classList.contains('incomeSupplierSelected'),false);
  assert.equal(ui.summary.querySelector('[data-recipient-document]').textContent,'7312');
  ctx.picker.clear();
  assert.equal(id.value,'');assert.equal(search.value,'');
  assert.equal(ui.summary.hidden,true);assert.equal(panel.hidden,true);
});

test('Quién trae ofrece el alta sin coincidencias y corrige por ID cuando hay homónimos',()=>{
  const {ctx,search,form}=recipientPicker({income:true});
  const register=ctx.$('#newIncomeCollaborator'),edit=ctx.$('#editIncomeCollaborator'),opened=[];
  ctx.open=(person,typed,source)=>opened.push([person?.id,typed,source]);
  ctx.window.SKPlaza.getUser=()=>({role:'plaza_assistant'});
  const src=read('plaza-collaborator.js'),part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
  vm.runInNewContext(part('  function bindRegistration','  const recipientPicker=')+
    part("  bindRegistration('#newIncomeCollaborator'","  $('#plazaContactList').addEventListener")+
    part('window.SKPlaza.showIncomeCollaboratorEdit=','window.SKPlaza.clearIncomeCollaborator='),ctx);
  search.value='99999';search.fire('input');
  assert.equal(register.hidden,false);
  register.fire('click');
  assert.deepEqual(opened,[[undefined,'99999','income']]);
  search.value='7312';search.fire('input');search.fire('keydown',{key:'Enter'});
  assert.equal(register.hidden,true);
  ctx.window.SKPlaza.showIncomeCollaboratorEdit('b',['cargo']);
  assert.equal(edit.hidden,false);assert.match(edit.textContent,/CORREGIR CARGO/);
  edit.fire('click');
  assert.deepEqual(opened,[[undefined,'99999','income'],['b','','income']]);
  form.fire('reset');assert.equal(edit.hidden,true);assert.equal(edit.onclick,null);
});

test('Préstamos y traslados conservan los campos de consulta del receptor',()=>{
  for(const mode of ['loan','warehouse']){
    const {search,summary,ctx}=recipientPicker({mode});
    search.value='7312';search.fire('input');search.fire('keydown',{key:'Enter'});
    assert.equal(summary.tagName,'DIV');assert.equal(summary.hidden,false);
    assert.equal(ctx.$('#recipientDocument').value,'7312');
    assert.equal(ctx.$('#recipientEmployerInfo').value,'DESMIN');
  }
});

for(const formId of ['deliveryForm','incomeForm'])test('Ambos buscadores ocupan el ancho de '+formId+' y se ajustan al espacio hasta Volver',()=>{
  const src=read('plaza.js'),panels=[],events={},viewport={matches:true};
  const window={innerHeight:880,matchMedia:()=>viewport,addEventListener:(event,fn)=>events[event]=fn};
  const form={id:formId,dataset:formId==='deliveryForm'?{deliveryMode:'assignment'}:{},querySelectorAll:()=>panels,getBoundingClientRect:()=>({left:31,width:1458})};
  const back={getBoundingClientRect:()=>({top:window.innerHeight-68,height:52})};
  for(const bottom of [292,346]){
    const panel={bottom,values:{},getClientRects:()=>panel.visible?[{}]:[],
      parentElement:{getBoundingClientRect:()=>({top:panel.bottom-46,bottom:panel.bottom})},
      style:{setProperty(k,v){panel.values[k]=v}},classList:{toggle(k,v){panel[k]=v}}};
    panels.push(panel);
  }
  class Observer{constructor(fn){events.fit=fn}observe(){}}
  vm.runInNewContext(src.slice(src.indexOf('  function setupDeliveryDropdowns'),src.indexOf('  function setupItemSearch'))+'setupDeliveryDropdowns(form);',
    {window,form,$:key=>key==='#'+formId?form:back,ResizeObserver:Observer,MutationObserver:Observer});
  for(const panel of panels){
    panel.visible=true;events.fit();
    assert.equal(panel.values['--picker-left'],'31px');assert.equal(panel.values['--picker-width'],'1458px');
    assert.equal(panel.values['--picker-top'],(panel.bottom+4)+'px');
    assert.equal(panel.values['--picker-room'],(880-68-8-panel.bottom-4)+'px');
    panel.visible=false;
  }
  const panel=panels[1];panel.visible=true;window.innerHeight=560;events.resize();
  assert.equal(panel.aboveField,true);assert.equal(panel.values['--picker-room'],'288px');
  panel.bottom=-10;events.scroll();assert.equal(panel.fieldOffscreen,true);
  panel.bottom=230;events.scroll();assert.equal(panel.fieldOffscreen,false);
});
