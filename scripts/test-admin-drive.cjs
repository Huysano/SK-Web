// node --test scripts/test-admin-drive.cjs. Solo datos sintéticos en memoria.
'use strict';
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const server = new vm.Script(readFileSync(join(__dirname, '../backend/apps-script/Code.gs'), 'utf8'), {filename:'Code.gs'});
const pdf = Buffer.from('%PDF-1.4\nPrueba SK\n%%EOF');
const upload = {name:'Acta de prueba.pdf', base64:pdf.toString('base64')};
const folderUrl = folder => 'https://drive.google.com/drive/u/1/folders/' + folder.id + '?usp=sharing';
const folderMime = 'application/vnd.google-apps.folder';
const blob = (bytes, mime, name) => ({
  getBytes:()=>Buffer.from(bytes), getName:()=>name, getContentType:()=>mime
});

function fixture() {
  const email = 'central@example.test';
  const roles = new Map([['maestro','owner'],['administrador','admin'],['auxiliar','assistant']]);
  const store = new Map();
  const properties = {
    getProperty:key=>store.get(key)??null, setProperty:(key,value)=>store.set(key,value),
    deleteProperty:key=>store.delete(key), getProperties:()=>Object.fromEntries(store)
  };
  const files = new Map(), folders = new Map(), cache = new Map();
  const cursors = new Map();
  function iterator(rows) {
    let index = 0;
    return {hasNext:()=>index < rows.length, next:()=>rows[index++], getContinuationToken(){
      const key = randomUUID();
      cursors.set(key,rows.slice(index));
      return key;
    }};
  }
  const resume = key=>iterator(cursors.get(key));
  const children = (map, parent, name) => iterator([...map.values()].filter(item=>
    item.parent === parent && (name===undefined || item.name===name)));
  function entry(name,parent,mime=folderMime,bytes=pdf) {
    const id = randomUUID(), folder = mime===folderMime;
    const item = {
      id, name, parent, getId:()=>id, getName:()=>name, getMimeType:()=>mime,
      getLastUpdated:()=>new Date('2026-10-11T14:30:00Z'), getSize:()=>bytes.length,
      isTrashed:()=>!!item.trashed, getParents:()=>iterator(item.parent?[item.parent]:[]),
      getAccess:()=> 'EDIT', getSharingAccess:()=> 'PRIVATE',
      getOwner:()=>({getEmail:()=> 'documentos@example.test'}),
      getFolders:()=>children(folders,item), getFiles:()=>children(files,item),
      getFilesByName:key=>children(files,item,key),
      createFile:data=>entry(data.getName(),item,data.getContentType(),data.getBytes()),
      getBlob:()=>blob(bytes,mime,name), getAs:type=>blob(pdf,type,name+'.pdf')
    };
    (folder?folders:files).set(id,item);
    return item;
  }
  const drive = entry('Mi unidad'), root = entry('Documentos',drive), other = entry('Otra carpeta',drive);
  drive.getOwner = ()=>({getEmail:()=>email});
  const sub = entry('Actas',root), act = entry('Acta 001.pdf',sub,'application/pdf');
  const outside = entry('Privado.pdf',other,'application/pdf');
  const shortcut = entry('Atajo',sub,'application/vnd.google-apps.shortcut');
  shortcut.getTargetId = ()=>outside.id;
  const gone = entry('Retirado.pdf',sub,'application/pdf');
  gone.trashed = true;
  const context = vm.createContext({
    PropertiesService:{getScriptProperties:()=>properties},
    LockService:{getScriptLock:()=>({waitLock(){},tryLock:()=>true,releaseLock(){}})},
    CacheService:{getScriptCache:()=>({put:(k,v)=>cache.set(k,v),get:k=>cache.get(k)??null})},
    ContentService:{createTextOutput:value=>({setMimeType:()=>value}),MimeType:{JSON:'json'}},
    Utilities:{getUuid:randomUUID,base64Decode:data=>Buffer.from(data,'base64'),
      base64Encode:bytes=>Buffer.from(bytes).toString('base64'),newBlob:blob},
    MimeType:{PDF:'application/pdf',FOLDER:folderMime,SHORTCUT:'application/vnd.google-apps.shortcut'},
    DriveApp:{getFolderById:id=>folders.get(id), getRootFolder:()=>drive, getFileById:id=>files.get(id),
      getFoldersByName:name=>iterator([...folders.values()].filter(row=>row.name===name)),
      continueFileIterator:resume, continueFolderIterator:resume,
      Access:{PRIVATE:'PRIVATE',ANYONE:'ANYONE',ANYONE_WITH_LINK:'ANYONE_WITH_LINK'},
      Permission:{EDIT:'EDIT',OWNER:'OWNER',VIEW:'VIEW'}}
  });
  server.runInContext(context);
  context.verifyAdminToken_ = token => {
    if(!roles.has(token)) throw new Error('Sesión vencida');
    return {username:token,role:roles.get(token),name:token};
  };
  function post(token,op,body={},ok=true) {
    const contents = JSON.stringify({action:'adminDriveV1',op,token,...body});
    const result = JSON.parse(context.doPost({postData:{contents}}));
    assert.equal(result.ok,ok,`${token} / ${op}: ${result.error||'operación aceptada'}`);
    if(!ok) assert.ok(result.error && !result.base64 && !result.items && !result.accountEmail && !result.folders);
    return result;
  }
  const deny = (token,op,body)=>post(token,op,body,false);
  const settings = ()=>post('maestro','settings');
  const configure = changes=>post('maestro','configure',{revision:settings().revision,...changes});
  const connect = ()=>configure({folderUrls:[folderUrl(root)]});
  return {post,deny,settings,configure,connect,drive,root,other,sub,act,outside,shortcut,gone,files,entry,roles};
}

test('Se exige la sesión de SK Web y solo el maestro puede configurar las carpetas',()=>{
  const {post,deny,settings,configure,root,drive} = fixture();
  deny('vencida','list',{role:'owner'});
  deny('administrador','settings');
  const initial = settings();
  assert.equal(initial.configured,false);
  assert.equal(initial.accountEmail,'central@example.test');
  const request = {folderUrls:[folderUrl(root)],revision:initial.revision};
  deny('administrador','configure',request);
  deny('maestro','configure',{...request,folderUrls:['https://drive.google.com/drive/u/2/my-drive']});
  deny('maestro','configure',{...request,folderUrls:[folderUrl(drive)]});
  deny('maestro','configure',{...request,folderUrls:[folderUrl(root).replace('drive.google.com','example.test')]});
  root.getSharingAccess = ()=>'ANYONE_WITH_LINK';
  deny('maestro','configure',request);
  root.getSharingAccess = ()=>'PRIVATE';
  const originalOwner = root.getOwner;
  root.getOwner = drive.getOwner;
  deny('maestro','configure',request);
  root.getOwner = originalOwner;
  const saved = configure(request);
  assert.deepEqual(saved.folders.map(item=>item.name),[root.name]);
  assert.equal(saved.configured,true);
  deny('maestro','configure',{...request,folderUrls:[]}); // revisión anterior
  deny('auxiliar','list',{folderId:''});
});

test('El maestro elige las carpetas externas. Buscarlas no habilita su contenido',()=>{
  const {post,deny,entry,drive,settings,configure} = fixture();
  const names = ['ACTAS','OFICIOS','Formatos','INFORMES DE GESTIÓN'];
  const ids = names.map(name=>entry(name,drive).id);
  entry('ACTAS',drive).getOwner = drive.getOwner;
  deny('administrador','discover');
  deny('auxiliar','discover');
  const found = post('maestro','discover');
  assert.deepEqual(found.folders.map(row=>row.id).sort(),ids.slice().sort());
  assert.ok(found.folders.every(row=>row.ownerEmail==='documentos@example.test'));
  assert.equal(settings().configured,false);
  configure({folderUrls:ids});
  const home = post('administrador','list',{folderId:''});
  assert.deepEqual(home.items.map(row=>row.name).sort(),names.sort());
  assert.ok(!home.accountEmail && home.items.every(row=>!row.ownerEmail));
});

test('La paginación continúa en la misma carpeta sin repetir ni saltar documentos',()=>{
  const {connect,post,deny,entry,root,sub,act} = fixture();
  connect();
  const expected = [act.id];
  for(let i=0;i<62;i++) expected.push(entry('Listado '+i+'.pdf',sub,'application/pdf').id);
  const first = post('administrador','list',{folderId:sub.id});
  assert.ok(first.nextCursor);
  deny('administrador','list',{folderId:root.id,cursor:first.nextCursor});
  const last = post('administrador','list',{folderId:sub.id,cursor:first.nextCursor});
  assert.ok(!last.nextCursor);
  assert.deepEqual([...first.items,...last.items].map(item=>item.id).sort(),expected.sort());
  connect();
  deny('administrador','list',{folderId:sub.id,cursor:first.nextCursor});
});

test('La exportación usa PDF y el servicio comprueba los permisos actuales de Drive',()=>{
  const {connect,post,deny,entry,root,sub} = fixture();
  connect();
  const doc = entry('Formato',sub,'application/vnd.google-apps.document',Buffer.from('contenido nativo'));
  const body = {fileId:doc.id};
  const result = post('administrador','download',body);
  assert.equal(result.name,'Formato.pdf');
  assert.equal(result.mime,'application/pdf');
  assert.equal(result.base64,upload.base64);
  root.getAccess = ()=>'VIEW';
  deny('administrador','download',body);
  deny('maestro','upload',{folderId:sub.id,...upload});
  root.getAccess = ()=>'EDIT';
  root.getSharingAccess = ()=>'ANYONE_WITH_LINK';
  deny('administrador','list',{folderId:sub.id});
  root.getSharingAccess = ()=>'PRIVATE';
  root.getOwner = ()=>({getEmail:()=> 'nuevo@example.test'});
  deny('administrador','download',body);
});

test('La lectura respeta la ruta, el acceso y la papelera de Drive',()=>{
  const {connect,post,deny,root,sub,act,other,outside,shortcut,gone} = fixture();
  connect();
  const home = post('administrador','list',{folderId:''});
  assert.equal(home.canUpload,false);
  assert.deepEqual(home.path,[{id:'',name:'Documentos'}]);
  assert.deepEqual(home.items.map(item=>item.id),[root.id]);
  deny('administrador','upload',{...upload,folderId:''});
  const listing = post('administrador','list',{folderId:sub.id});
  assert.equal(listing.canUpload,true);
  assert.deepEqual(listing.path.map(item=>item.id),['',root.id,sub.id]);
  assert.deepEqual(listing.items.map(item=>item.id),[act.id]);
  assert.equal(post('administrador','download',{fileId:act.id}).base64,upload.base64);
  deny('auxiliar','upload',{folderId:sub.id,...upload});
  deny('auxiliar','download',{fileId:act.id});
  deny('maestro','list',{folderId:other.id});
  for(const file of [gone,shortcut,outside]) deny('maestro','download',{fileId:file.id});
  sub.trashed = true;
  deny('administrador','download',{fileId:act.id});
  sub.trashed = false;
  sub.parent = other;
  deny('administrador','download',{fileId:act.id});
});

test('La carga guarda una sola copia en la carpeta elegida y respeta el límite de tamaño',()=>{
  const {connect,post,deny,files,sub,other,entry} = fixture();
  connect();
  const before = files.size, body = {...upload,folderId:sub.id};
  assert.equal(post('administrador','upload',body).name,upload.name);
  deny('administrador','upload',body);
  deny('administrador','upload',{...body,folderId:other.id});
  deny('administrador','upload',{...body,name:'archivo.exe'});
  const large = Buffer.alloc(8*1024*1024+1);
  deny('administrador','upload',{...body,name:'grande.pdf',base64:large.toString('base64')});
  assert.equal(files.size,before+1);
  const saved = [...files.values()].find(item=>item.name===upload.name);
  assert.equal(saved.parent,sub);
  assert.equal(post('administrador','download',{fileId:saved.id}).base64,upload.base64);
  const huge = entry('Archivo grande.pdf',sub,'application/pdf',large);
  deny('administrador','download',{fileId:huge.id});
});

test('Revocar, reemplazar o desconectar carpetas invalida accesos en sesiones existentes',()=>{
  const {connect,post,deny,configure,root,act,other,outside,roles} = fixture();
  connect();
  configure({folderUrls:[root.id,folderUrl(other)]});
  const home = post('administrador','list',{folderId:''});
  assert.deepEqual(home.items.map(item=>item.id).sort(),[root.id,other.id].sort());
  assert.equal(post('administrador','download',{fileId:act.id}).base64,upload.base64);
  roles.delete('administrador');
  deny('administrador','download',{fileId:act.id});
  configure({folderUrls:[other.id]});
  deny('maestro','download',{fileId:act.id});
  assert.equal(post('maestro','download',{fileId:outside.id}).base64,upload.base64);
  assert.equal(configure({folderUrls:[]}).configured,false);
  deny('maestro','download',{fileId:outside.id});
  deny('maestro','upload',{...upload,folderId:other.id});
});
