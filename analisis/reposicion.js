'use strict';
// Una respuesta de Plaza corresponde a una referencia entregada. Varias
// referencias pueden compartir comprobante, pero tener respuestas distintas.
window.reposicionSK=(()=>{
 const etiqueta=v=>String(v??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
 function clasificar(v){
  if(v===true)return 0;
  if(v===false)return 1;
  const s=etiqueta(v);
  return s==='si'||s==='true'?0:s==='no'||s==='false'?1:s==='first-delivery'||s==='primera entrega'?2:3;
 }
 const mismaReferencia=(a,b)=>a.itemId&&b.itemId?a.itemId===b.itemId:!a.itemName||!b.itemName||etiqueta(a.itemName)===etiqueta(b.itemName);
 const identificador=(r,id)=>JSON.stringify([r.warehouse,id]);
 function agrupar(filas,complemento=[]){
  const ids=new Map(),comprobantes=new Map();
  function incluir(m,k,r){
   if(!k)return;
   const clave=identificador(r,k);
   if(!m.has(clave))m.set(clave,[]);
   m.get(clave).push(r);
  }
  for(const r of complemento||[]){
   incluir(ids,r.id,r);
   incluir(comprobantes,r.eventId,r);
  }
  function completar(r){
   const referencias=lista=>(lista||[]).filter(v=>mismaReferencia(r,v));
   let opciones=referencias(ids.get(identificador(r,r.id)));
   // En comprobantes importados algunas referencias tienen su propio id.
   if(!opciones.length)opciones=referencias(comprobantes.get(identificador(r,r.eventId)));
   const exactas=opciones.filter(v=>v.line===r.line);
   if(exactas.length===1)return exactas[0];
   if(opciones.length===1&&(!r.line||!opciones[0].line))return opciones[0];
  }
  const entregas=new Map();
  for(const r of filas){
   const k=JSON.stringify([r.warehouse,r.id||r.eventId||entregas.size,r.line||1,r.itemId||etiqueta(r.itemName)]);
   const estado=clasificar(r.bringsReplacement??completar(r)?.bringsReplacement);
   const anterior=entregas.get(k);
   if(!anterior)entregas.set(k,{date:r.date,warehouse:r.warehouse,person:r.person,itemName:r.itemName||r.nombreArticulo||r.itemId,estado});
   else if(anterior.estado!==estado)anterior.estado=3;
  }
  const grupos=[0,0,0,0];
  for(const r of entregas.values())grupos[r.estado]++;
  const [si,no]=grupos,base=si+no;
  const valor=base?100*si/base:null;
  const porcentaje=valor===null?'—':valor>0&&valor<0.1?'<0,1 %':valor<100&&valor>99.9?'>99,9 %':valor.toLocaleString('es-CO',{maximumFractionDigits:1})+' %';
  return {filas:[...entregas.values()],grupos,base,porcentaje};
 }
 return Object.freeze({agrupar,clasificar});
})();
