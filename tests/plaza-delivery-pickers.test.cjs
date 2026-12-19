const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'../plaza',file),'utf8');

test('Receptor solo usa el desplegable de Plaza, sin sugerencias de datalist',()=>{
  const html=read('index.html'),input=html.match(/<input id="recipientSearch"[^>]*>/)[0];
  assert.doesNotMatch(input,/\slist=/);
  assert.match(input,/aria-controls="recipientOptions"/);
  assert.equal(html.match(/id="recipientOptions"/g).length,1);
  assert.doesNotMatch(html+read('plaza-collaborator.js'),/plazaPeopleOptions/);
});

// Ejecutar los manejadores reales con un DOM mínimo y personas ficticias.
function recipientPicker(){
  const people=Array.from({length:65},(_,i)=>({id:'p'+i,nombre:'Persona '+i,documento:String(12000+i)}));
  people.push({id:'a',nombre:'Raúl Ruiz',documento:'7311'},{id:'b',nombre:'Raúl Ruiz',documento:'7312',cargo:'Mecánico',empresa:'DESMIN'},
    {id:'c',nombre:'Persona inactiva',active:false},{id:'d',nombre:'Persona borrada',deleted:true});
  function element(tag='div'){
    const listeners={};
    return {value:'',tagName:tag.toUpperCase(),dataset:{},hidden:false,
      addEventListener(name,fn){(listeners[name]??=[]).push(fn)},
      fire(type,event={}){for(const listener of listeners[type]||[])listener({target:this,preventDefault(){},...event})},
      setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}};
  }
  const search=element('input'),document=element(),panel={hidden:true},options=element(),id=element('input');
  const form=element('form'),field=element('label');
  const nodes={'#recipientSearch':search,'#recipientResults':panel,'#recipientOptions':options,
    '#deliveryForm':form,'#deliveryRecipientField':field,'#recipientId':id};
  form.dataset.deliveryMode='assignment';
  field.contains=node=>node===search||node===options;
  field.after=node=>{nodes['#'+node.id]=node};
  search.form=form;search.closest=()=>field;
  search.focus=()=>{document.activeElement=search;search.fire('focus')};
  search.select=()=>{search.selectedText=search.value};
  document.createElement=tag=>{
    const el=element(tag),parts={};
    el.focus=()=>{if(document.activeElement===search)search.fire('blur');document.activeElement=el};
    el.closest=selector=>selector===tag+'#'+el.id?el:null;
    el.querySelector=selector=>parts[selector];
    Object.defineProperty(el,'innerHTML',{set(markup){
      for(const [attr] of markup.matchAll(/data-recipient-[a-z-]+/g)){
        parts['['+attr+']']={textContent:'',closest:el.closest};
      }
    }});
    return el;
  };
  Object.defineProperty(options,'innerHTML',{set(markup){
    this.children=Array.from(markup.matchAll(/id="(recipientOption-\d+)"[^>]*data-recipient-id="([^"]+)"/g),
      ([,id,recipientId])=>({id,dataset:{recipientId},closest(){return this},classList:{add(){},remove(){}},scrollIntoView(){}}));
  }});
  const src=read('plaza-collaborator.js'),part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
  const ctx={document,recipientId:id,$:key=>nodes[key],window:{SKPlaza:{getData:()=>({personal:people}),validateDeliveryRecipient(key){ctx.validated=key}}},
    updateDeliveryEditButton(){},updateDeliveryRegisterButton(){}};
  vm.runInNewContext(part('  const people=','  function loadFormOptions')+part('  const esc=','  function ensurePersonalStyles')+
    part('  const personKey=','  function bindMineCarrier')+part('  function bindRecipientSearch','  function ensureRecipientNoMatch')+'bindRecipientSearch();ensureRecipientInfo();',ctx);
  return {search,document,panel,options,id,ctx,form,summary:nodes['#recipientInfo']};
}

test('Receptor lista más de 60 activos y conserva el documento elegido entre homónimos',()=>{
  const {search,panel,options,id,ctx,summary}=recipientPicker();
  search.fire('focus');
  assert.equal(options.children.length,67);
  search.value='raul';search.fire('input');
  assert.equal(options.children.length,2);
  options.fire('click',{target:options.children.find(x=>x.dataset.recipientId==='b')});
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

test('Ambos buscadores ocupan el ancho de Entregas y se ajustan al espacio hasta Volver',()=>{
  const src=read('plaza.js'),panels=[],events={},viewport={matches:true};
  const window={innerHeight:880,matchMedia:()=>viewport,addEventListener:(event,fn)=>events[event]=fn};
  const form={dataset:{deliveryMode:'assignment'},querySelectorAll:()=>panels,getBoundingClientRect:()=>({left:31,width:1458})};
  const back={getBoundingClientRect:()=>({top:window.innerHeight-68,height:52})};
  for(const bottom of [292,346]){
    const panel={bottom,values:{},getClientRects:()=>panel.visible?[{}]:[],
      parentElement:{getBoundingClientRect:()=>({top:panel.bottom-46,bottom:panel.bottom})},
      style:{setProperty(k,v){panel.values[k]=v}},classList:{toggle(k,v){panel[k]=v}}};
    panels.push(panel);
  }
  class Observer{constructor(fn){events.fit=fn}observe(){}}
  vm.runInNewContext(src.slice(src.indexOf('  function setupDeliveryDropdowns'),src.indexOf('  function setupItemSearch'))+'setupDeliveryDropdowns();',
    {window,$:key=>key==='#deliveryForm'?form:back,ResizeObserver:Observer,MutationObserver:Observer});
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
