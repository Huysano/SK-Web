const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');

test('Admin retira la captura y la importación, mantiene pendientes e ingresos y comparte los exportadores',() => {
  const html = read('index.html'), cache = read('sw.js'), app = read('app.js');
  for (const source of [html,cache]) {
    assert.doesNotMatch(source,/searchable-consumption\.js|consumption-(manual-date|admin-delete)\.js/);
    assert.match(source,/production-consumption-query\.js/);
  }
  assert.doesNotMatch(html,/id="consumption(Form)?"|value="consumptions"|id="cCount"/);
  assert.match(html,/data-exports-only src="consumption-query-v2\.js/);
  assert.doesNotMatch(read('produccion/index.html'),/data-exports-only/);
  assert.match(read('produccion/index.html'),/consumption-query-v2\.js/);
  assert.doesNotMatch(read('admin-home-navigation.js'),/data-open="consumption"/);
  assert.doesNotMatch(read('bulk-import.js'),/consumptions/);
  assert.match(app,/stores=\[[^\]]*'consumptions'/);
  assert.doesNotMatch(app,/(all|put)\('consumptions'/);
  assert.match(read('income-module.js'),/put\('incomes'/);
  assert.doesNotMatch(read('income-module.js'),/consumptions|data-income-mode="balance"/);
});

function service(data) {
  const code = read('backend/apps-script/Code.gs');
  const functions = ['productionDate_','adminProductionMovements_'].map(name => {
    const start = code.indexOf('function '+name+'(');
    assert.notEqual(start,-1);
    return code.slice(start,code.indexOf('\n}',start)+2);
  });
  const context = {productionDataFile_:()=>({}),productionReadData_:()=>data,json_:value=>value};
  vm.runInNewContext(functions.join('\n'),context);
  return context.adminProductionMovements_;
}

function view(request) {
  const element = () => ({
    dataset:{}, children:[], classList:{contains:()=>true},
    addEventListener(name,fn){this[name]=fn},
    replaceChildren(...nodes){this.children=nodes},
    append(node){this.children.push(node)}
  });
  const nodes = new Map();
  const querySelector = key => {
    if (!nodes.has(key)) nodes.set(key,element());
    return nodes.get(key);
  };
  const section = {querySelector,querySelectorAll:()=>[],...element()};
  const form = querySelector('#productionConsumptionFilters');
  form.querySelector = querySelector;
  form.elements = {from:{...element(),value:'2026-12-01'},to:{...element(),value:'2026-12-12'},search:{...element(),value:''}};
  const document = {getElementById:()=>section,createElement:element};
  const window = {...element(),SKAdminAuth:{request,ready:()=>true,token:()=> 'test',user:()=>({username:'test',role:'admin'})}};
  const context=vm.createContext({document,window,navigator:{onLine:true},MutationObserver:class {observe(){}},console,URL});
  vm.runInContext(read('history-client.js'),context);vm.runInContext(read('production-consumption-query.js'),context);
  return {window,form,rows:()=>querySelector('tbody').children,
    status:()=>querySelector('[role="status"]').textContent,
    excel:querySelector('#productionConsumptionExcel')};
}

test('consulta todo el historial de consumos de Producción sin guardar SQL localmente y excluye bajas y pendientes',async()=>{
  const row={id:'one',fechaISO:'2026-12-09',syncState:'synced',cantidad:2,assetId:'a',assetLabel:'YT 29',nombreRepuesto:'Guía',responsableNombre:'Óscar',registradoPorNombre:'Usuario prueba'};
  const entries=[...Array.from({length:200},(_,n)=>({...row,id:'old-'+n,fechaISO:'2026-11-30'})),row,{...row,id:'two',assetLabel:'Columna 29',assetId:'b',cantidad:4},{...row,id:'deleted',deleted:true},{...row,id:'local',syncState:'pending'},{...row,id:'rejected',syncRejected:true}].map(row=>({series:'consumptions',confirmed:true,row}));
  const offsets=[];
  const ui=view(async(action,filters)=>{
    assert.equal(action,'historyQueryV1');assert.equal(filters.warehouse,'produccion');assert.deepEqual([...filters.series],['consumptions']);offsets.push(filters.offset);
    const rows=entries.slice(filters.offset,filters.offset+filters.limit);
    return {ok:true,protocol:'history-v1',rows,offset:filters.offset,total:entries.length,hasMore:filters.offset+rows.length<entries.length,archivedAt:'2026-12-13T00:00:00Z'};
  });
  assert.equal(offsets.length,0);ui.window['skweb-open-queries']();await new Promise(setImmediate);
  assert.deepEqual(offsets,[0,200]);assert.equal(ui.rows().length,2);assert.match(ui.status(),/2 consumos.*6/);
  ui.form.elements.search.value='columna guia oscar';ui.form.elements.search.input();assert.equal(ui.rows().length,1);assert.equal(ui.rows()[0].children[4].textContent,4);assert.equal(ui.excel.disabled,false);
});

test('una consulta parcial o desactualizada no deja cifras para exportar',async()=>{
  let resolve;
  const ui = view(()=>new Promise(done=>{resolve=done}));
  const open = ui.window['skweb-open-queries'];
  open();
  const previous = resolve;
  open();
  resolve({ok:true,protocol:'history-v1',rows:[],total:1,offset:0,hasMore:true});
  await new Promise(setImmediate);
  previous({ok:true,protocol:'history-v1',rows:[{series:'consumptions',row:{id:'a',fechaISO:'2026-12-01',nombreRepuesto:'Sello',cantidad:1}}],total:1,offset:0,hasMore:false});
  await new Promise(setImmediate);
  assert.match(ui.status(),/incompleta/);
  assert.equal(ui.rows().length,0);
  assert.equal(ui.excel.disabled,true);
});
