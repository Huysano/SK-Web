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
