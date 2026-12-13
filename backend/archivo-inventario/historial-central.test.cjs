const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const vm = require('node:vm');
const {DatabaseSync} = require('node:sqlite');
const {parse} = require('acorn');
const {programaMotor,fuenteSincrona} = require('./motor-sincrono.cjs');

const motor = programaMotor();
const motorScript = new vm.Script(motor,{filename:'MotorHistorial.gs'});
const historial = fs.readFileSync(path.resolve(__dirname,'../apps-script/Historial.gs'),'utf8');
const historialScript = new vm.Script(historial,{filename:'Historial.gs'});
const CENTRAL = ['blendingDeliveries','blendingIncomes','warehouseQuantityHistory','novelties','consumptions','actas','inventoryCounts','warehouseInventories'];
const WAREHOUSE = ['warehouseMovements','incomes','consumptions','incomeHistory','inventoryCounts','warehouseInventories'];

function plain(value) {return JSON.parse(JSON.stringify(value));}
function iterator(values) {
  let index=0;
  return {hasNext:()=>index<values.length,next:()=>values[index++]};
}
function blob(value, name) {
  const bytes=Buffer.from(value);
  return {name,bytes,getBytes:()=>Array.from(new Int8Array(bytes)),getDataAsString:()=>bytes.toString('utf8')};
}
function fixture(initial={central:{}}) {
  const sources=Object.keys(initial).map(key=>({key,fileId:'json-'+key,series:key==='central'?CENTRAL:WAREHOUSE}));
  const data=new Map(Object.entries(initial));
  const props=new Map(), files=new Map(), folders=new Map(), events=[],compactions=[],triggers=[];
  let next=0,held=false;
  const h={sources,data,props,files,folders,events,compactions,triggers,corrupt:false,beforeCreate:null,onCompact:null,now:Date.parse('2026-12-13T17:00:00Z')};
  function file(name,content,order=Date.now()) {
    const id='file-'+(++next);
    const entry={id,name,bytes:Buffer.from(content),trashed:false,order,
      getId:()=>id,getName:()=>name,isTrashed:()=>entry.trashed,getLastUpdated:()=>new Date(entry.order),
      getBlob:()=>{events.push('read:'+id);return blob(entry.bytes,name);},
      setTrashed:value=>{entry.trashed=value;events.push('trash:'+id);}};
    files.set(id,entry);return entry;
  }
  function folder(name) {
    const id='folder-'+(++next), contents=[];
    const entry={id,name,contents,getId:()=>id,isTrashed:()=>false,getSharingAccess:()=>'private',getEditors:()=>[],getViewers:()=>[],
      getFiles:()=>iterator(contents),createFile:body=>{
        assert.equal(held,false,'El trabajo SQL y Drive no retiene el bloqueo central');
        if(h.beforeCreate)h.beforeCreate(body.name);
        const saved=file(body.name,h.corrupt?'copia incompleta':body.bytes);contents.push(saved);events.push('create:'+saved.id);return saved;
      }};
    folders.set(id,entry);return entry;
  }
  const properties={getProperty:key=>props.get(key)||null,setProperty:(key,value)=>{props.set(key,value);events.push('property:'+key);},deleteProperty:key=>props.delete(key)};
  const lock={waitLock(){assert.equal(held,false,'No debe haber un bloqueo anidado');held=true;},tryLock(){if(held)return false;held=true;return true;},hasLock:()=>held,releaseLock(){assert.equal(held,true);held=false;}};
  const forbidden=()=>{throw new Error('API asíncrona o dinámica no disponible');};
  const context=vm.createContext({console:{log(){},warn(){},error(){}},Promise:class{constructor(){forbidden();}},fetch:forbidden,setTimeout:forbidden,eval:forbidden,WebAssembly:undefined,
    Date:class extends Date{constructor(...args){super(...(args.length?args:[h.now]));}static now(){return h.now;}},
    Utilities:{newBlob:(bytes,type,name)=>blob(bytes,name),getUuid:crypto.randomUUID,
      formatDate:(value,timezone,format)=>format==='yyyy-MM-dd'?new Date(h.now).toISOString().slice(0,10):String(next),DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(algorithm,bytes)=>crypto.createHash(algorithm).update(Buffer.from(bytes)).digest(),
      base64EncodeWebSafe:bytes=>Buffer.from(bytes).toString('base64url')},
    PropertiesService:{getScriptProperties:()=>properties},LockService:{getScriptLock:()=>lock},
    DriveApp:{Access:{PRIVATE:'private'},getFileById:id=>{const result=files.get(id);if(!result)throw Error('Archivo inexistente');return result;},
      getFilesByName:name=>iterator([...files.values()].filter(item=>item.getName()===name&&!item.isTrashed())),
      getFolderById:id=>folders.get(id),createFolder:folder,getFoldersByName:name=>iterator([...folders.values()].filter(item=>item.name===name))},
    ScriptApp:{getProjectTriggers:()=>triggers,deleteTrigger:trigger=>triggers.splice(triggers.indexOf(trigger),1),newTrigger:name=>({timeBased:()=>({
      everyHours:hours=>({create(){assert.equal(hours,1);triggers.push({getHandlerFunction:()=>name});}}),
      after:delay=>({create(){assert.equal(delay,60000);triggers.push({getHandlerFunction:()=>name});}})
    })})},
    historySources_:()=>sources,historyReadSource_:source=>data.get(source.key),historyCompactVerified_:(key,snapshot,receipt)=>{
      assert.equal(held,false);
      assert.equal(context.historyArchiveReceiptValid_(key,receipt),true);
      events.push('compact:'+key);compactions.push({key,snapshot,receipt});
      return h.onCompact?h.onCompact(key,snapshot,receipt):{removed:0};
    }
  });
  motorScript.runInContext(context);historialScript.runInContext(context);
  h.ctx=context;
  h.archive=()=>context.archivarHistorialInventario();
  h.query=(key,filters)=>plain(context.historySqlQuery_(key,filters));
  h.version=key=>JSON.parse(props.get('SK_HISTORY_SQL_'+key));
  h.file=file;h.folder=folder;h.lock=lock;
  h.installOperational=()=>{
    const names={central:'sk-web-central.json',production:'sk-web-production.json',desmin:'sk-web-desmin.json',obras:'sk-web-obras.json',selectivos:'sk-web-selectivos.json'};
    for(const source of sources)files.set(source.fileId,{getId:()=>source.fileId,getName:()=>names[source.key],isTrashed:()=>false,
      getBlob:()=>blob(JSON.stringify(data.get(source.key))),getLastUpdated:()=>new Date(h.now),setContent:text=>{
        assert.equal(held,true,'La escritura operativa exige bloqueo');data.set(source.key,JSON.parse(text));events.push('save:'+source.key);
      }});
    vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../apps-script/Code.gs'),'utf8'),context,{filename:'Code.gs'});
    vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../apps-script/OperacionHistorial.gs'),'utf8'),context,{filename:'OperacionHistorial.gs'});
    context.findFile_=()=>data.has('central')?'json-central':'';
    context.json_=value=>value;
    context.verifyAdminToken_=token=>{if(token!=='admin')throw Error('Sesión no válida');return{role:'owner',username:'admin'};};
    context.verifyProductionToken_=(token,central,scope)=>{
      if(token!=='production')throw Error('Sesión no válida');
      return{document:'123',personId:'person',role:'admin'};
    };
    props.set('SK_PRODUCTION_WAREHOUSE',JSON.stringify({enabled:true,allowSpareDelivery:true,transferStartAt:'2020-01-01T00:00:00Z'}));
  };
  h.nativeRows=(key,sql)=>{
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'sk-history-query-')),destination=path.join(directory,'history.sqlite');
    let db;
    try{fs.writeFileSync(destination,files.get(h.version(key).id).bytes);db=new DatabaseSync(destination,{readOnly:true});return db.prepare(sql).all().map(row=>({...row}));}
    finally{db?.close();fs.rmSync(directory,{recursive:true,force:true});}
  };
  h.legacy=(key,rows,name,order)=>{
    const database=new DatabaseSync(':memory:');
    database.exec('CREATE TABLE fuente(id TEXT PRIMARY KEY,bodega TEXT);CREATE TABLE registros(serie TEXT,id TEXT,datos TEXT,PRIMARY KEY(serie,id))');
    database.prepare('INSERT INTO fuente VALUES (?,?)').run('json-'+key,key==='production'?'produccion':key);
    const insert=database.prepare('INSERT INTO registros VALUES (?,?,?)');
    for(const {series,row}of rows)insert.run(series,row.id,JSON.stringify(row));
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'sk-history-legacy-')),destination=path.join(directory,'legacy.sqlite');
    try {
      database.exec("VACUUM INTO '"+destination.replace(/'/g,"''")+"'");
      let oldFolder=[...folders.values()].find(item=>item.name==='SK - Histórico de inventario SQLite');
      if(!oldFolder)oldFolder=folder('SK - Histórico de inventario SQLite');
      const item=file(name,fs.readFileSync(destination),order);oldFolder.contents.push(item);return item;
    } finally{database.close();fs.rmSync(directory,{recursive:true,force:true});}
  };
  return h;
}

test('el motor se carga bajo demanda y funciona síncronamente sin WebAssembly ni promesas',()=>{
  parse(motor,{ecmaVersion:2019,sourceType:'script'});
  const h=fixture();
  assert.equal(h.ctx.HISTORY_SQL_ENGINE_,undefined);
  const result=h.query('central',{overlay:{actas:[{id:'a',fecha:'2026-01-01',nombre:'María 漢字'}]}});
  assert.equal(result.rows[0].row.nombre,'María 漢字');
  assert.equal(typeof h.ctx.HISTORY_SQL_ENGINE_.Database,'function');
  assert.equal(h.ctx.HISTORY_SQL_ENGINE_.then,undefined);
  assert.throws(()=>fuenteSincrona('otra versión'),/motor SQLite cambió/);
});

test('verifica el archivo portable antes de compactar y conserva las filas ambiguas y firmas',()=>{
  const h=fixture({central:{blendingDeliveries:[
    {id:'confirmed',syncState:'synced',quantity:2,recordedAt:'2026-01-02T09:00:00Z'},
    {id:'ambiguous',quantity:3},
    {id:'pending',syncState:'pending',requestSignature:'cuerpo-original'},
    {id:'__proto__',status:'synced',quantity:4}
  ]}});
  const before=JSON.stringify(h.data.get('central'));
  const result=h.archive();
  assert.equal(result.sources[0].inserted,4);
  assert.equal(JSON.stringify(h.data.get('central')),before);
  const version=h.version('central');
  assert.ok(h.events.indexOf('read:'+version.id)<h.events.indexOf('compact:central'));
  assert.ok(h.events.indexOf('property:SK_HISTORY_SQL_central')<h.events.indexOf('compact:central'));
  assert.equal(h.compactions[0].receipt.rowVersions.blendingDeliveries.__proto__,h.ctx.historyRowVersion_(h.data.get('central').blendingDeliveries[3]));
  assert.equal(Object.getPrototypeOf(h.compactions[0].receipt.rowVersions.blendingDeliveries),null);
  assert.equal(h.nativeRows('central','PRAGMA integrity_check')[0].integrity_check,'ok');
  assert.equal(JSON.parse(h.nativeRows('central',"SELECT datos FROM registros WHERE id='pending'")[0].datos).requestSignature,'cuerpo-original');
});

test('la instantánea y sus versiones no cambian al editar el operativo durante el archivo',()=>{
  const h=fixture({central:{blendingIncomes:[{id:'i',syncState:'synced',quantity:1}]}});
  h.beforeCreate=()=>{h.data.get('central').blendingIncomes[0].quantity=2;};
  h.onCompact=(key,snapshot,receipt)=>{
    assert.equal(snapshot.blendingIncomes[0].quantity,1);
    assert.notEqual(receipt.rowVersions.blendingIncomes.i,h.ctx.historyRowVersion_(h.data.get(key).blendingIncomes[0]));
    return {removed:0};
  };
  h.archive();
  assert.equal(h.data.get('central').blendingIncomes[0].quantity,2);
  assert.equal(h.query('central',{}).rows[0].row.quantity,1);
  h.beforeCreate=null;h.onCompact=null;h.archive();
  assert.equal(h.query('central',{}).rows[0].row.quantity,2);
});

test('una lectura corrupta no publica el archivo ni invoca el recorte',()=>{
  const h=fixture({central:{actas:[{id:'a',fecha:'2026-01-01'}]}});
  h.archive();
  const before=h.props.get('SK_HISTORY_SQL_central'),calls=h.compactions.length;
  h.data.get('central').actas.push({id:'b',fecha:'2026-01-02'});h.corrupt=true;
  assert.throws(()=>h.archive(),/idéntica/);
  assert.equal(h.props.get('SK_HISTORY_SQL_central'),before);
  assert.equal(h.compactions.length,calls);
  assert.equal(h.data.get('central').actas.length,2);
  assert.equal(h.props.has('SK_HISTORY_ARCHIVE_LEASE'),false);
});

test('reintentar no duplica filas ni archivos y el histórico sobrevive al recorte del JSON',()=>{
  const h=fixture({central:{novelties:[{id:'n',fechaNovedad:'2026-01-01',assetId:'asset'}]}});
  h.archive();const original=h.version('central').id;
  h.archive();assert.equal(h.version('central').id,original);
  h.data.get('central').novelties=[];h.archive();
  assert.equal(h.query('central',{assetId:'asset'}).total,1);
  assert.equal(h.version('central').id,original);
  const rows=h.ctx.historySqlRows_('central','novelties',['missing','n']);
  assert.deepEqual(plain(rows),[{id:'n',fechaNovedad:'2026-01-01',assetId:'asset'}]);
});

test('la importación reúne copias anteriores y conserva sus originales',()=>{
  const h=fixture({central:{actas:[{id:'current',fecha:'2026-01-03'}]}});
  const first=h.legacy('central',[{series:'novelties',row:{id:'old',quantity:1}},{series:'novelties',row:{id:'gone',quantity:2}}],'inventario-central-2026-01-01.sqlite',1);
  const second=h.legacy('central',[{series:'novelties',row:{id:'old',quantity:3}}],'inventario-central-2026-01-02.sqlite',2);
  h.archive();
  assert.equal(h.query('central',{}).total,3);
  assert.equal(h.query('central',{id:'old'}).rows[0].row.quantity,3);
  h.legacy('central',[{series:'novelties',row:{id:'old',quantity:0}},{series:'novelties',row:{id:'extra',quantity:4}}],'inventario-central-2026-01-03.sqlite',3);
  h.archive();
  assert.equal(h.query('central',{id:'old'}).rows[0].row.quantity,3);
  assert.equal(h.query('central',{id:'extra'}).total,1);
  assert.equal(first.trashed,false);assert.equal(second.trashed,false);
  assert.equal(h.compactions.at(-1).receipt.rowVersions.actas.current,h.ctx.historyRowVersion_(h.data.get('central').actas[0]));
});

test('rechaza copias de otra fuente y no recorta el operativo',()=>{
  const h=fixture({production:{incomes:[]}});
  const old=h.legacy('central',[{series:'incomes',row:{id:'x'}}],'inventario-produccion-2026-01-01.sqlite',1);
  assert.throws(()=>h.archive(),/otra fuente/);
  assert.equal(h.compactions.length,0);assert.equal(old.trashed,false);
});

test('overlay y archivo comparten una sola paginación sin duplicados ni escritura',()=>{
  const h=fixture({central:{novelties:[
    {id:'a',fechaNovedad:'2026-01-01',assetId:'x',text:'antiguo'},
    {id:'b',fechaNovedad:'2026-01-02',assetId:'x'},
    {id:'c',fechaNovedad:'2026-01-03',assetId:'y'}
  ]}});
  h.archive();const original=h.props.get('SK_HISTORY_SQL_central');
  const filters={series:['novelties'],overlay:{novelties:[
    {id:'a',fechaNovedad:'2026-01-04',assetId:'x',text:'nuevo'},
    {id:'d',fechaNovedad:'2026-01-05',assetId:'x'}
  ]},limit:2};
  const first=h.query('central',filters),second=h.query('central',{...filters,offset:2});
  assert.deepEqual(first.rows.map(item=>item.row.id),['d','a']);
  assert.deepEqual(second.rows.map(item=>item.row.id),['c','b']);
  assert.equal(first.total,4);assert.equal(first.hasMore,true);assert.equal(second.hasMore,false);
  assert.equal(h.query('central',{id:'a'}).rows[0].row.text,'antiguo');
  assert.equal(h.props.get('SK_HISTORY_SQL_central'),original);
});

test('filtros de fechas, texto e identificadores usan parámetros y búsqueda literal',()=>{
  const h=fixture({central:{novelties:[
    {id:'a',fechaNovedad:'2026-01-01',assetId:'asset',itemId:'item',notes:'MÁRÍA 50%_'},
    {id:'b',fechaNovedad:'2026-01-02',assetId:'asset',itemId:'other',notes:"' OR 1=1 --"},
    {id:'c',fechaNovedad:'2026-01-03',assetId:'other',notes:'normal'}
  ],actas:[{id:'a',fecha:'2026-01-01'}]}});
  h.archive();
  assert.deepEqual(h.query('central',{series:'novelties',from:'2026-01-01',to:'2026-01-02'}).rows.map(item=>item.row.id),['b','a']);
  assert.equal(h.query('central',{series:'novelties',assetId:'asset',itemId:'item',search:'maria 50%_'}).total,1);
  assert.equal(h.query('central',{search:"' OR 1=1 --"}).total,1);
  assert.equal(h.query('central',{id:"' OR 1=1 --"}).total,0);
  assert.throws(()=>h.query('central',{series:["novelties'); DROP TABLE registros;--"]}),/Colección/);
  assert.throws(()=>h.query('central',{from:'2026-02-30'}),/Fecha/);
  assert.throws(()=>h.query('central',{from:'2026-02-02',to:'2026-02-01'}),/rango/);
  assert.throws(()=>h.query('central',{limit:201}),/página/);
  assert.throws(()=>h.query('central',{offset:-1}),/página/);
  assert.throws(()=>h.query('missing',{}),/Fuente/);
  assert.equal(h.query('central',{}).total,4);
});

test('las fechas y horas del histórico se consultan por día de Bogotá',()=>{
  const h=fixture({central:{blendingIncomes:[
    {id:'local-13',sourceCreatedAt:'2026-12-14T01:00:00.000Z'},
    {id:'local-12',sourceCreatedAt:'2026-12-13T04:00:00.000Z'}
  ],novelties:[{id:'n',fechaNovedad:'2026-12-13',horaNovedad:'23:30'}]}});
  h.archive();
  const query=h.query('central',{from:'2026-12-13',to:'2026-12-13'});
  assert.deepEqual(query.rows.map(entry=>entry.row.id),['n','local-13']);
  assert.equal(h.query('central',{series:'novelties',from:'2026-12-14T04:00:00Z',to:'2026-12-14T05:00:00Z'}).total,1);
  assert.equal(query.archiveVersion,h.version('central').sha256);
  assert.equal(query.archivedAt,h.version('central').at);
});

test('el orden intradía conserva segundos y la hora original de traslados y registros atrasados',()=>{
  const h=fixture({production:{warehouseMovements:[
    {id:'a-earlier',fechaISO:'2026-12-13',createdAt:'2026-12-13T15:00:01.000Z'},
    {id:'z-later',fechaISO:'2026-12-13',createdAt:'2026-12-13T15:00:02.000Z'},
    {id:'signature-time',fechaISO:'2026-12-13',createdAt:'2026-12-15T23:00:00.000Z',requestSignature:JSON.stringify({id:'signature-time',createdAt:'2026-12-13T16:00:01.000Z'})},
    {id:'transfer',kind:'transfer_in',sourceDeliveryId:'plaza-source',fechaISO:'2026-12-15',sourceCreatedAt:'2026-12-14T01:15:03.456Z',createdAt:'2026-12-15T21:00:00.000Z'},
    {id:'backdated',fechaISO:'2026-12-12',recordedAt:'2026-12-13T23:10:04.123Z',createdAt:'2026-12-15T01:00:00.000Z'}
  ]}});
  h.archive();
  assert.deepEqual(h.query('production',{from:'2026-12-13',to:'2026-12-13'}).rows.map(entry=>entry.row.id),['transfer','signature-time','z-later','a-earlier']);
  assert.equal(h.query('production',{from:'2026-12-12',to:'2026-12-12'}).rows[0].row.id,'backdated');
  assert.deepEqual(h.nativeRows('production',"SELECT id,fecha_orden FROM registros WHERE id IN ('transfer','backdated') ORDER BY id"),[
    {id:'backdated',fecha_orden:'2026-12-12T23:10:04.123Z'},
    {id:'transfer',fecha_orden:'2026-12-14T01:15:03.456Z'}
  ]);
});

test('la página identifica la versión leída aunque otra ejecución cambie la referencia',()=>{
  const h=fixture({central:{actas:[{id:'a',fecha:'2026-01-01'}]}});
  h.archive();
  const opened=h.version('central'),file=h.files.get(opened.id),read=file.getBlob;
  file.getBlob=()=>{const result=read();h.props.set('SK_HISTORY_SQL_central',JSON.stringify({...opened,sha256:'version-posterior'}));return result;};
  const result=h.query('central',{});
  assert.equal(result.archiveVersion,opened.sha256);
  assert.equal(result.archivedAt,opened.at);
  assert.equal(result.total,1);
  assert.equal(h.version('central').sha256,'version-posterior');
});

test('cada bodega archiva sus series y conserva IDs iguales entre colecciones',()=>{
  const initial={};
  for(const key of ['central','production','desmin','obras','selectivos']) {
    initial[key]=key==='central'?{actas:[{id:'same',fecha:'2026-01-01'}],warehouseInventories:[{id:'same',recordedAt:'2026-01-02T10:00:00Z'}]}:
      {warehouseMovements:[{id:'same',status:'synced'}],inventoryCounts:[{id:'same',status:'closed'}],warehouseInventories:[{id:'same',recordedAt:'2026-01-02T10:00:00Z'}]};
  }
  const h=fixture(initial);const result=h.archive();
  assert.equal(result.sources.length,5);
  for(const key of Object.keys(initial))assert.equal(h.query(key,{}).total,key==='central'?2:3);
});

test('una colección inválida o ID duplicado no produce recibos de recorte',()=>{
  for(const central of [{actas:[{id:'a'},{id:'a'}]},{actas:[{}]},{actas:{id:'a'}}]) {
    const h=fixture({central});assert.throws(()=>h.archive(),/repetido|identificador|Colección/);
    assert.equal(h.compactions.length,0);assert.equal(h.props.has('SK_HISTORY_SQL_central'),false);
  }
});

test('el activador es único y una segunda ejecución concurrente no compite por el archivo',()=>{
  const h=fixture({central:{actas:[{id:'a'}]}});
  let concurrent;
  h.beforeCreate=()=>{concurrent=h.archive();};
  h.ctx.activarHistorialInventario();h.beforeCreate=null;h.ctx.activarHistorialInventario();
  assert.equal(concurrent.busy,true);
  assert.equal(h.triggers.length,1);
  assert.equal(h.triggers[0].getHandlerFunction(),'archivarHistorialInventario');
});

test('un cambio concurrente de referencia SQL impide publicar y compactar el snapshot anterior',()=>{
  const h=fixture({central:{actas:[{id:'a'}]}});
  h.beforeCreate=()=>h.props.set('SK_HISTORY_SQL_central',JSON.stringify({id:'newer',sha256:'other',sourceKey:'central',sourceFileId:'json-central'}));
  assert.throws(()=>h.archive(),/cambió durante/);
  assert.equal(h.compactions.length,0);
  assert.equal(h.version('central').id,'newer');
});

test('el presupuesto de ejecución continúa las fuentes pendientes y termina la ronda',()=>{
  const initial=Object.fromEntries(['central','production','desmin','obras','selectivos'].map(key=>[key,{warehouseInventories:[{id:key,recordedAt:'2026-01-01T12:00:00Z'}]}]));
  const h=fixture(initial);
  h.beforeCreate=()=>{h.now+=150000;};
  const first=h.archive();
  assert.deepEqual(plain(first.sources.map(source=>source.sourceKey)),['central','production']);
  assert.equal(first.continuation,true);assert.equal(first.nextSource,'desmin');
  assert.equal(h.triggers.filter(trigger=>trigger.getHandlerFunction()==='continuarHistorialInventario').length,1);
  const second=h.ctx.continuarHistorialInventario();
  assert.deepEqual(plain(second.sources.map(source=>source.sourceKey)),['desmin','obras']);
  const third=h.ctx.continuarHistorialInventario();
  assert.deepEqual(plain(third.sources.map(source=>source.sourceKey)),['selectivos']);
  assert.equal(third.continuation,false);
  assert.equal(h.triggers.length,0);assert.equal(h.props.has('SK_HISTORY_ARCHIVE_PENDING'),false);
  for(const key of Object.keys(initial))assert.ok(h.version(key).id);
});

function operationalCentral() {
  return {updatedAt:'2026-12-13T17:00:00Z',personal:[{id:'person',documento:'123',nombre:'Operador',active:true}],
    assets:[{id:'machine',clase:'YT',modelo:'29',estado:'Operativo/a',ubicacion:'Producción'}],
    inventoryCriteria:[{id:'common',name:'Pernos',unit:'Unidad',allowLoan:true,active:true},
      {id:'spare',name:'Pieza YT29',isYtSpare:true,spareEquipment:'YT 29',spareItemNumber:'10',spareItemName:'Pieza',productionPartId:'part'}],
    parts:[{id:'part',clase:'YT',detalle:'29',numero:'10',nombre:'Pieza'}],inventoryStock:[{id:'stock-common',itemId:'common',quantity:50}],
    blendingIncomes:[],blendingDeliveries:[],actas:[],novelties:[]};
}
test('una bodega sin JSON ni archivo devuelve el histórico vacío',()=>{
  const h=fixture({central:operationalCentral()});h.installOperational();
  const result=h.ctx.historyQuery_({token:'admin',sessionScope:'admin',warehouse:'desmin',series:['warehouseMovements']});
  assert.equal(result.total,0);assert.equal(result.hasMore,false);
});
test('integración real: archivo, recorte y reintento antiguo conservan el saldo y aceptan un movimiento nuevo',()=>{
  const original={id:'old-opening-123456789',kind:'opening',quantity:10,itemId:'common'};
  const h=fixture({central:operationalCentral(),desmin:{consumptions:[],incomes:[],warehouseRevision:2,warehouseMovements:[
    {id:original.id,kind:'opening',itemId:'common',quantity:10,delta:10,revision:1,status:'synced',createdAt:'2026-01-01T12:00:00Z',fechaISO:'2026-01-01',requestSignature:JSON.stringify(original)},
    {id:'old-outgoing-123456789',kind:'delivery',itemId:'common',quantity:2,delta:-2,revision:2,status:'synced',createdAt:'2026-01-02T12:00:00Z',fechaISO:'2026-01-02'}
  ]}});
  h.installOperational();
  const target=vm.runInContext('DESMIN_',h.ctx),item=h.data.get('central').inventoryCriteria[0];
  assert.equal(h.ctx.productionWarehouseBalance_(h.data.get('desmin'),item,h.data.get('central'),target),8);
  const saved=h.archive();
  assert.equal(saved.sources.find(source=>source.sourceKey==='desmin').compaction.removed,1);
  assert.equal(h.data.get('desmin').warehouseMovements.length,1);
  assert.equal(h.ctx.productionWarehouseBalance_(h.data.get('desmin'),item,h.data.get('central'),target),8);
  const repeated=h.ctx.productionWarehouseSync_({token:'production',operationalHistoryV1:true,pending:[original]},target);
  assert.equal(repeated.receipts[0].status,'already-applied');assert.equal(repeated.balances[0].quantity,8);
  const incoming={id:'new-outgoing-123456789',kind:'delivery',itemId:'common',quantity:1,personId:'person',destination:'Taller',
    recordedBy:'123',shiftKeeperId:'person',fechaISO:'2026-12-13',createdAt:'2026-12-13T16:00:00Z'};
  const next=h.ctx.productionWarehouseSync_({token:'production',operationalHistoryV1:true,shiftMovements:[incoming]},target);
  assert.equal(next.receipts[0].status,'accepted');assert.equal(next.balances[0].quantity,7);
  const history=h.ctx.historyQuery_({token:'admin',sessionScope:'admin',warehouse:'desmin',series:['warehouseMovements']});
  assert.equal(history.total,3);
  assert.deepEqual(new Set(history.rows.map(entry=>entry.row.id)),new Set([original.id,'old-outgoing-123456789',incoming.id]));
  assert.ok(history.rows.every(entry=>entry.row.requestSignature===undefined));
});

test('integración real: un consumo concurrente conserva su versión y las operaciones posteriores usan el saldo consolidado',()=>{
  const entry=(id,quantity,extra={})=>({id,kind:'income',partId:'part',origen:'YT29',cantidad:quantity,fechaISO:'2026-01-01',createdAt:'2026-01-01T12:00:00Z',registradoPor:'123',...extra});
  const initial=entry('opening-123456789',10,{kind:'initial'}),oldIncome=entry('income-123456789',5),oldConsumption=entry('consumption-123456789',3,{kind:undefined});
  const h=fixture({central:operationalCentral(),production:{warehouseMovements:[],warehouseRevision:0,incomes:[initial,oldIncome],consumptions:[oldConsumption]}});
  h.installOperational();
  h.beforeCreate=name=>{
    if(!name.startsWith('sk-history-production-'))return;
    const current=h.data.get('production').consumptions[0];current.cantidad=5;current.updatedAt='2026-12-13T17:00:00Z';
  };
  h.archive();h.beforeCreate=null;
  const after=h.data.get('production'),spare={partId:'part',origen:'YT29'};
  assert.equal(after.incomes.length,0);assert.equal(after.consumptions[0].cantidad,5);
  assert.equal(h.ctx.productionSpareBalance_(after,spare,h.data.get('central')),10);
  assert.equal(h.query('production',{id:oldConsumption.id}).rows[0].row.cantidad,3);
  const merged=h.ctx.historyQuery_({token:'admin',sessionScope:'admin',warehouse:'production',series:['consumptions']});
  assert.equal(merged.rows[0].row.cantidad,5);
  const pending={id:'new-consumption-123456789',partId:'part',origen:'YT29',tipoEquipo:'YT',assetId:'machine',responsableId:'person',cantidad:2,fechaISO:'2026-12-13',createdAt:'2026-12-13T16:00:00Z'};
  const response=h.ctx.productionSync_({token:'production',warehouseV1:true,operationalHistoryV1:true,syncProtocol:'production-receipts-v1',pending:[oldIncome,pending]});
  assert.deepEqual(plain(response.acknowledgements.map(entry=>entry.status)),['already-applied','accepted']);
  assert.equal(h.ctx.productionSpareBalance_(h.data.get('production'),spare,h.data.get('central')),8);
  assert.equal(h.ctx.historyQuery_({token:'admin',sessionScope:'admin',warehouse:'production',series:['incomes','consumptions']}).total,4);
});
