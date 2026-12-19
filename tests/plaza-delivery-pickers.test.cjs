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
  people.push({id:'a',nombre:'Raúl Ruiz',documento:'7311'},{id:'b',nombre:'Raúl Ruiz',documento:'7312'},
    {id:'c',nombre:'Persona inactiva',active:false},{id:'d',nombre:'Persona borrada',deleted:true});
  function element(){
    const listeners={};
    return {value:'',addEventListener(name,fn){listeners[name]=fn},
      fire(type,event={}){listeners[type]({target:this,preventDefault(){},...event})},
      setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}};
  }
  const search=element(),document=element(),panel={hidden:true},options=element(),id=element();
  search.form=element();search.closest=()=>({contains:node=>node===search||node===options});
  Object.defineProperty(options,'innerHTML',{set(markup){
    this.children=Array.from(markup.matchAll(/id="(recipientOption-\d+)"[^>]*data-recipient-id="([^"]+)"/g),
      ([,id,recipientId])=>({id,dataset:{recipientId},closest(){return this},classList:{add(){},remove(){}},scrollIntoView(){}}));
  }});
  const nodes={'#recipientSearch':search,'#recipientResults':panel,'#recipientOptions':options};
  const src=read('plaza-collaborator.js'),part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
  const ctx={document,recipientId:id,$:key=>nodes[key],window:{SKPlaza:{getData:()=>({personal:people}),validateDeliveryRecipient(key){ctx.validated=key}}},
    showRecipientInfo(person){ctx.info=person},updateDeliveryEditButton(){},updateDeliveryRegisterButton(){}};
  vm.runInNewContext(part('  const people=','  function loadFormOptions')+part('  const esc=','  function ensurePersonalStyles')+
    part('  const personKey=','  function bindMineCarrier')+part('  function bindRecipientSearch','  function ensureRecipientInfo')+'bindRecipientSearch();',ctx);
  return {search,document,panel,options,id,ctx};
}

test('Receptor lista más de 60 activos y conserva el documento elegido entre homónimos',()=>{
  const {search,panel,options,id,ctx}=recipientPicker();
  search.fire('focus');
  assert.equal(options.children.length,67);
  search.value='raul';search.fire('input');
  assert.equal(options.children.length,2);
  options.fire('click',{target:options.children.find(x=>x.dataset.recipientId==='b')});
  search.fire('change');
  assert.equal(id.value,'b');assert.equal(ctx.validated,'b');assert.equal(ctx.info.documento,'7312');
  assert.equal(panel.hidden,true);assert.equal(search['aria-expanded'],'false');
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
