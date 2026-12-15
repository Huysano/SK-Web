const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const history=require('../asset-history.js');

test('la tabla enlaza el acta vigente de cada baja y admite novedades históricas',async()=>{
 const assets=[],novelties=[],docs=new Map(),reads=[];
 const old='https://example.com/anterior',current='https://example.com/vigente';
 function asset(id,estado='Dado/a de baja'){
  const row={id,clase:'YT',modelo:'28',estado};
  assets.push(row);return row;
 }
 function notice(assetId,actaId,extra={}){
  const row={id:'n'+novelties.length,assetId,actaId,actaEnlace:old,descripcion:'Dada de baja mediante acta',fechaNovedad:'2025-08-01',datedNovelty:true,...extra};
  novelties.push(row);return row;
 }
 docs.set('acta',{id:'acta',tipo:'ACTA',enlace:current});
 docs.set('eliminada',{id:'eliminada',deleted:true,enlace:old});
 docs.set('vacia',{id:'vacia',enlace:''});
 docs.set('invalida',{id:'invalida',enlace:'javascript:void(0)'});
 docs.set('oficio',{id:'oficio',tipo:'OFICIO',enlace:old});
 const first=asset('actual');
 first.currentNoveltyId=notice(first.id,'acta').id;
 notice(first.id,'otra',{fechaNovedad:'2025-09-01',historyOnly:true});
 asset('historico','Dada de baja');notice('historico','acta',{historyOnly:true});
 asset('activo','Operativo/a');notice('activo','acta');
 asset('luego');notice('luego','anterior');notice('luego','vacia',{fechaNovedad:'2025-12-01'});
 asset('sin-documento');notice('sin-documento','no-descargada');
 asset('revertida');notice('revertida','acta',{reversed:true});
 asset('sin-novedad');
 for(const id of ['eliminada','invalida','oficio']){asset(id);notice(id,id)}
 const window={addEventListener(){},SKAssetHistory:history,
  SKAssetSearch:{indexText:()=>''}};
 const ctx=vm.createContext({window,URL,document:{getElementById:()=>null,querySelector:()=>null,readyState:'loading',addEventListener(){}},
  all:async()=>assets,idbResult:async row=>row,
  db:{transaction:()=>({objectStore:()=>({get:id=>{reads.push(id);return docs.get(id)}})})}});
 const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
 vm.runInContext(source('asset-history-ui.js'),ctx);
 window.SKAssetHistoryUI.read=async()=>({personal:[],novelties});
 for(const file of ['asset-record-rules.js','asset-field-compat.js','asset-list-order.js','actas-admin.js'])vm.runInContext(source(file),ctx);
 vm.runInContext(source('asset-query.js').replace('window.SKAssetQuery={','window.SKAssetQuery={readList,'),ctx);
 const {list}=await window.SKAssetQuery.readList();
 const links=Object.fromEntries(list.map(row=>[row.asset.id,row.values.acta]));
 assert.deepEqual(links,{actual:current,historico:current,activo:'',luego:'','sin-documento':old,revertida:'',
  'sin-novedad':'',eliminada:'',invalida:'',oficio:''});
 assert.equal(reads.filter(id=>id==='acta').length,1);
});
