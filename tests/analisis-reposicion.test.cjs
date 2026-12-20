'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const window={};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../analisis/reposicion.js'),'utf8'),{window});
const {agrupar}=window.reposicionSK;
const fila=(line,itemId,bringsReplacement,quantity=1)=>({
 warehouse:'central',id:'entrega',eventId:'comprobante',line,itemId,bringsReplacement,quantity
});
test('Dos EPP en una misma entrega admiten respuestas distintas. Cada renglón cuenta una vez',()=>{
 const guantes=fila(1,'guantes',true,15),botas=fila(2,'botas',false);
 const r=agrupar([guantes,botas,guantes,fila(3,'casco','first-delivery'),fila(4,'arnes',null)]);
 assert.deepEqual([...r.grupos],[1,1,1,1]);
 assert.equal(r.base,2);
 assert.equal(r.porcentaje,'50 %');
 assert.equal(r.filas.length,4);
});
test('Las respuestas antiguas se vinculan por bodega, entrega y artículo sin sustituir un No',()=>{
 const d=fila(1,'guantes',null),e=fila(2,'botas',false),f=fila(3,'casco',null);
 const r=agrupar([d,e,f],[{...d,bringsReplacement:' SÍ '},{...d,warehouse:'production',bringsReplacement:false},
  {...e,bringsReplacement:true},{...f,id:'otro-id',bringsReplacement:'true'}]);
 assert.deepEqual([...r.grupos],[2,1,0,0]);
 assert.equal(r.porcentaje,'66,7 %');
});
test('No se atribuyen respuestas de otras referencias, ni las que son ambiguas',()=>{
 const d=fila(1,'guantes',null);
 const r=agrupar([d,fila(2,'botas',null)],[{...d,bringsReplacement:true},{...d,bringsReplacement:false},fila(2,'casco',true)]);
 assert.deepEqual([...r.grupos],[0,0,0,2]);
 assert.equal(r.porcentaje,'—');
 assert.equal(agrupar([d,fila(2,'guantes',null)],[{...d,bringsReplacement:true}]).base,1);
});
test('Sin información se muestra una raya. Un No explícito sí produce 0 %',()=>{
 assert.equal(agrupar([]).porcentaje,'—');
 const primeras=[fila(1,'guantes','Primera entrega'),fila(2,'botas','sin dato')];
 assert.equal(agrupar(primeras).porcentaje,'—');
 assert.equal(agrupar([...primeras,fila(3,'casco','No')]).porcentaje,'0 %');
 assert.equal(agrupar([...primeras,fila(3,'casco',true)]).porcentaje,'100 %');
});
const {tramos}=window.reposicionSK;
test('La comparativa sigue los límites del sector de EPP y usa solo respuestas válidas',()=>{
 const r=agrupar([fila(1,'guantes',true),fila(2,'botas',true),fila(3,'casco',false),
  fila(4,'lentes','first-delivery'),fila(5,'arnes',null)]);
 const [si,no]=tramos(r,22,30);
 assert.equal(si.inicio,22);
 assert.equal(si.longitud,20);
 assert.equal(no.inicio,42);
 assert.equal(no.longitud,10);
 assert.equal(no.inicio+no.longitud,52);
 assert.equal(r.porcentaje,'66,7 %');
 assert.equal(r.porcentajeNo,'33,3 %');
});
test('Un único tramo representa los extremos y el gris distingue la falta de respuestas',()=>{
 for(const [respuesta,estado] of [[true,0],[false,1],[null,3],['first-delivery',3]]){
  const r=agrupar([fila(1,'guantes',respuesta)]);
  const arcos=tramos(r,0,100);
  assert.equal(arcos.length,1);
  assert.equal(arcos[0].estado,estado);
  assert.equal(arcos[0].longitud,100);
 }
 assert.equal(tramos(agrupar([]),0,0).length,0);
});
test('La suma de las tasas redondeadas es 100 y los arcos conservan la fracción exacta',()=>{
 const r=agrupar(Array.from({length:16},(_,i)=>fila(i+1,'guantes',i===0)));
 assert.equal(r.porcentaje,'6,3 %');
 assert.equal(r.porcentajeNo,'93,7 %');
 assert.equal(tramos(r,0,100)[0].longitud,6.25);
});
