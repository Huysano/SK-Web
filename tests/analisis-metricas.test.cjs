'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');

class Element{
 constructor(tag){
  this.tagName=tag;this.children=[];this.attributes={};this.className='';this.textContent='';
  this.classList={toggle(){}};
 }
 append(...nodes){
  for(const node of nodes){node.parentElement=this;this.children.push(node);}
 }
 insertBefore(node,referencia){
  const index=referencia?this.children.indexOf(referencia):-1;
  node.parentElement=this;
  this.children.splice(index<0?this.children.length:index,0,node);
 }
 before(node){this.parentElement.insertBefore(node,this);}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 setAttribute(name,value){this.attributes[name]=value;}
 querySelector(selector){
  const clases=selector.split('.').filter(Boolean);
  return this.children.find(node=>clases.every(clase=>node.className.split(/\s+/).includes(clase)))||null;
 }
}

function pintarConTarjetas(tarjetas){
 const document={createElement:tag=>new Element(tag)};
 const window={reposicionSK:{clasificar:()=>0,agrupar:()=>({})}};
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../analisis/metricas.js'),'utf8'),{window,document,clearTimeout,setTimeout});
 const host=new Element('div');
 for(const clase of tarjetas){const tarjeta=new Element('div');tarjeta.className=clase;host.append(tarjeta);}
 window.crearMetricasSK().pintar({
  host,datos:{warehouse:'central',incomes:[],deliveries:[]},
  chosen:{itemId:'casco',itemName:'Casco',unit:'un',epp:false,fixed:false}
 });
 return host.children.map(({className})=>className);
}

test('La tarjeta Ingresos queda antes de Entregados y después de Saldo',()=>{
 assert.deepEqual(pintarConTarjetas([
  'indicador stock articulo','indicador entrega articulo','indicador mensual','indicador destacados'
 ]),[
  'indicador stock articulo','metricaSK ingresosSK','indicador entrega articulo','indicador mensual','indicador destacados'
 ]);
});

test('La tarjeta Ingresos se agrega al final si no existe Entregados',()=>{
 assert.deepEqual(pintarConTarjetas([
  'indicador stock articulo','indicador mensual','indicador destacados'
 ]),[
  'indicador stock articulo','indicador mensual','indicador destacados','metricaSK ingresosSK'
 ]);
});
