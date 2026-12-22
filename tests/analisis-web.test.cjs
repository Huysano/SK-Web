'use strict';
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const test=require('node:test'),assert=require('node:assert/strict');
const scripts=['datos','sesion'].map(f=>fs.readFileSync(path.resolve(__dirname,'../analisis/'+f+'.js'),'utf8'));
const token='ska1.'+'a'.repeat(96);
const user={id:'p',name:'Persona ejemplo',username:'001',document:'001',role:'reader'};
const cred={username:'001',password:'Contraseña temporal'};
const q={warehouse:'all',from:'2026-12-01',to:'2026-12-31'};
const corte={ok:true,scope:'analisis',expiresAt:Date.now()+3600000,user};
const movimiento=(id,serie='blendingIncomes',row={})=>({warehouse:'central',series:serie,confirmed:true,row:{id:'r'+id,createdAt:'2026-12-01T16:00:00Z',itemId:'item',quantity:5,itemName:'Casco',...row}});
const filas=Array.from({length:3401},(_,i)=>movimiento(i));
const resumen={
 ok:true,protocol:'sk-analisis-v1',warehouse:'all',asOf:new Date().toISOString(),stockError:'',historyError:'',consumptionError:'',
 items:[{itemId:'item',itemName:'Casco',epp:true,fixed:false,unit:'UND',group:'',partCode:'',partNumber:'',balances:{central:15},stock:15}],
 deliveries:[],consumptions:[],equipment:[],assets:[],personal:[{id:'p',nombre:'Persona',documento:'001',pin:'private'}],
 movimientosAnalisis:[...filas,movimiento(9999,'blendingDeliveries',{bringsReplacement:true}),movimiento(10000,'blendingIncomes',{createdAt:'2027-01-01T05:00:00Z'})],
 parcialAnalisis:false
};
function historial(req,rows){
 const {limit,offset}=req;
 return {ok:true,protocol:'history-v1',offset,hasMore:limit+offset<rows.length,revision:'r',total:rows.length,rows:rows.slice(offset,limit+offset)};
}
function iniciar(custom=()=>null,session=new Map()){
 const llamadas=[],eventos={},files=[],clicks=[],errores=[];
 const config={apiUrl:'https://script.google.com/macros/s/ficticio/exec'};
 class URLmock extends URL{
  static createObjectURL(blob){files.push(blob);return 'blob:demo';}
  static revokeObjectURL(){}
 }
 const app={window:{SK_SYNC_CONFIG:config,addEventListener:(k,f)=>eventos[k]=f,confirm:()=>true},URL:URLmock,AbortController,
  sessionStorage:{getItem:key=>session.get(key)||null,setItem:(key,value)=>session.set(key,String(value)),removeItem:key=>session.delete(key)},
  Blob,clearTimeout,setTimeout:(f,ms)=>setTimeout(f,ms).unref(),
  document:{addEventListener:(k,f)=>eventos[k]=f,createElement(){return {remove(){},click(){clicks.push(this.download);}};},body:{append(){}}},
  async fetch(url,o){
   try{
    assert.equal(url,config.apiUrl);assert.equal(o.credentials,'omit');assert.equal(o.cache,'no-store');
    assert.equal(o.method,'POST');assert.equal(o.referrerPolicy,'no-referrer');
    const b=JSON.parse(o.body);llamadas.push(b);
    assert.ok(!('key' in b));
    let r=await custom(b,o);
    if(!r){
     if(b.action!=='analisisLogin')assert.equal(b.token,token);
     switch(b.action){
      case 'analisisLogin':assert.deepEqual(b,{action:b.action,document:'001',password:cred.password});r={...corte,token};break;
      case 'analisisWhoAmI':r=corte;break;
      case 'analisisLogout':r={ok:true};break;
      case 'skAnalisisV1':assert.equal(b.sessionScope,'analisis');assert.equal(b.personal,true);assert.equal(b.fichas,true);assert.equal(b.detalle,true);r=resumen;break;
      case 'historyQueryV1':assert.equal(b.sessionScope,'analisis');r=historial(b,[movimiento('x')]);break;
      default:throw Error('Solicitud no permitida '+b.action);
     }
    }
    return new Response(JSON.stringify(r),{status:200});
   }catch(e){errores.push(e);return new Response('',{status:400});}
  }};
 const ctx=vm.createContext(app);
 for(const script of scripts)vm.runInContext(script,ctx);
 return {api:ctx.window.analisis,llamadas,eventos,files,clicks,errores,config};
}
test('Acceso y consulta de 3401 ingresos, EPP y directorio en una sola lectura',async()=>{
 const {api,llamadas,eventos,errores}=iniciar();
 assert.ok(Object.isFrozen(api));
 await assert.rejects(api.resumen('all'));
 const acceso={...cred},login=api.acceder(acceso);acceso.password='';
 const r=await login;assert.equal(r.rol,'Solo consulta');assert.equal(r.bodegas.all,'Mina Sandra K.');
 assert.ok(!JSON.stringify(r).includes(token));
 const s=await api.resumen('all');
 assert.equal(s.personal[0].personId,'p');assert.ok(!/pin|private|movimientosAnalisis/.test(JSON.stringify(s)));
 const d=await api.periodo(q);assert.equal(d.incomes.length,3401);assert.equal(d.incomeNotice,'');
 assert.equal(d.replacements[0].bringsReplacement,true);
 const detalle=await api.detalle({...q,itemId:'item',epp:true});
 assert.equal(detalle.incomes.length,3401);assert.equal(detalle.replacements[0].bringsReplacement,true);
 assert.equal((await api.periodo({...q,from:'2026-12-02'})).incomes.length,0);
 assert.equal(llamadas.length,3);
 let fin=0;api.alTerminar(()=>fin++);eventos.pagehide();
 assert.equal(llamadas.at(-1).action,'analisisLogout');assert.equal(fin,1);
 await assert.rejects(api.periodo(q));assert.deepEqual(errores,[]);
});
test('Actualizar la app conserva la sesión en la pestaña y la valida al reanudar',async()=>{
 const almacenamiento=new Map(),primera=iniciar(()=>null,almacenamiento);
 await primera.api.acceder(cred);
 primera.api.prepararActualizacion();
 primera.eventos.pagehide();
 assert.equal(primera.llamadas.at(-1).action,'analisisWhoAmI');
 assert.equal(primera.api.hayActualizacionPendiente(),true);
 const segunda=iniciar(()=>null,almacenamiento);
 assert.equal(segunda.api.hayActualizacionPendiente(),true);
 const perfil=await segunda.api.reanudarActualizacion();
 assert.equal(perfil.nombre,user.name);
 assert.equal(perfil.rol,'Solo consulta');
 assert.equal(segunda.api.hayActualizacionPendiente(),false);
 assert.equal(segunda.llamadas.filter(r=>r.action==='analisisWhoAmI').length,2);
 await segunda.api.salir();
 assert.deepEqual([...primera.errores,...segunda.errores],[]);
});
test('El historial compacto conserva los avisos de cobertura y los límites de bodega',async()=>{
 const {api,errores}=iniciar(b=>b.action==='skAnalisisV1'?{...resumen,warehouse:'central',parcialAnalisis:true,movimientosAnalisis:[movimiento('uno'),{...movimiento('dos'),warehouse:'obras'}]}:null);
 await api.acceder(cred);await api.resumen('central');const parcial=await api.periodo({...q,warehouse:'central'});
 assert.match(parcial.incomeNotice,/parciales/);assert.equal(parcial.incomes.length,1);
 await api.salir();assert.deepEqual(errores,[]);
});
test('Un rechazo de acceso no intenta otra cuenta ni persiste una sesión',async()=>{
 for(const r of [{ok:false,error:'Documento o contraseña incorrecta'},{...corte,token:'sk2.fake'},{...corte,token,user:{...user,role:'owner'}},{...corte,token,expiresAt:0}]){
  const {api,llamadas,errores}=iniciar(b=>b.action==='analisisLogin'?r:null);
  await assert.rejects(api.acceder(cred));assert.ok(!llamadas.some(f=>f.action==='adminLogin'));
  await assert.rejects(api.nueva(q));assert.deepEqual(errores,[]);
 }
 const {api,config,llamadas}=iniciar();config.apiUrl='http://localhost/fake';
 await assert.rejects(api.acceder(cred));assert.equal(llamadas.length,0);
});
test('Compatibilidad limitada de lecturas con la central anterior',async()=>{
 const usuario={username:'admin',role:'owner',name:'Prueba'};
 const {api,llamadas,errores}=iniciar(b=>{
  switch(b.action){
   case 'analisisLogin':return {ok:false,error:'Acción desconocida'};
   case 'adminLogin':return {ok:true,user:usuario,token:'mock-signature.admin',expiresAt:new Date(Date.now()+1e6).toISOString()};
   case 'adminWhoAmI':return {ok:true,user:usuario};
   case 'skAnalisisV1':
    assert.deepEqual(Object.keys(b).sort(),['action','detalle','fichas','token','warehouse'].sort());
    return {...resumen,movimientosAnalisis:undefined,personal:undefined};
   case 'historyQueryV1':assert.equal(b.sessionScope,'admin');return historial(b,[movimiento(0)]);
   case 'sessionLogout':return {ok:true};
  }
 });
 await api.acceder(cred);
 const s=await api.resumen('all');assert.equal(s.personal,null);assert.match(s.personalNotice,/central/);
 const detalle=await api.detalle({...q,itemId:'item',epp:true});
 assert.equal(detalle.incomes.length,1);
 await api.salir();assert.equal(llamadas.at(-1).action,'sessionLogout');assert.deepEqual(errores,[]);
});
test('Historial y CSV verifican páginas, celdas de fórmula y permisos',async()=>{
 const rows=Array.from({length:204},(_,i)=>movimiento(i,'blendingIncomes',{itemName:'=1+1',password:'privado'}));
 const {api,files,clicks,errores,llamadas}=iniciar(b=>b.action==='historyQueryV1'?historial(b,rows):null);
 await api.acceder(cred);
 const r=await api.nueva({...q,limit:50});assert.equal(r.total,204);assert.equal(r.rows.length,50);
 assert.equal((await api.mover(1)).offset,50);
 let n=0;api.alExportar(x=>n=x);
 const info=await api.exportar();assert.equal(info.cantidad,204);assert.equal(n,204);
 assert.equal(clicks[0],info.nombre);assert.equal(files.length,1);
 const csv=await files[0].text();assert.equal(csv.trim().split('\n').length,205);
 assert.ok(csv.includes("'=1+1"));assert.ok(!csv.includes('privado'));
 assert.equal(llamadas.filter(r=>r.action==='analisisWhoAmI').length,2);
 await api.salir();assert.deepEqual(errores,[]);
});
test('La revocación bloquea consultas posteriores y la descarga de datos',async()=>{
 const {api,files,errores}=iniciar(b=>b.action==='skAnalisisV1'?{ok:false,error:'La sesión venció.'}:null);
 let fin=0;api.alTerminar(()=>fin++);await api.acceder(cred);
 await api.nueva(q);await assert.rejects(api.resumen('all'));assert.equal(fin,1);
 await assert.rejects(api.exportar());assert.equal(files.length,0);assert.deepEqual(errores,[]);
});
test('Al salir se descartan respuestas anteriores incluso si el transporte ignora la cancelación',async()=>{
 let listos;
 const {api,errores}=iniciar(b=>b.action==='skAnalisisV1'?new Promise(resolve=>listos=()=>resolve(resumen)):null);
 await api.acceder(cred);const r=api.resumen('all');await api.salir();
 await api.acceder(cred);listos();await assert.rejects(r);
 await assert.rejects(api.periodo(q));await api.salir();assert.deepEqual(errores,[]);
});
test('Regresar a la pestaña tras revocar el acceso oculta el informe ya descargado',async()=>{
 let desactivado=false;
 const {api,eventos,errores}=iniciar(b=>desactivado&&b.action==='analisisWhoAmI'?{ok:false,error:'Acceso revocado'}:null);
 await api.acceder(cred);await api.resumen('all');
 const alerta=new Promise(ok=>api.alTerminar(ok));
 desactivado=true;eventos.visibilitychange();await alerta;await assert.rejects(api.periodo(q));
 assert.deepEqual(errores,[]);
});
