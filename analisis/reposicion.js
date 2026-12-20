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
  const decimas=base?Math.round(1000*si/base):0;
  function tasa(cantidad,redondeado){
   if(!base)return '—';
   if(cantidad&&cantidad*1000<base)return '<0,1 %';
   if(cantidad<base&&(base-cantidad)*1000<base)return '>99,9 %';
   return (redondeado/10).toLocaleString('es-CO',{maximumFractionDigits:1})+' %';
  }
  const porcentaje=tasa(si,decimas),porcentajeNo=tasa(no,1000-decimas);
  return {filas:[...entregas.values()],grupos,base,porcentaje,porcentajeNo};
 }
 // En la escala del SVG la vuelta completa mide 100. El borde comparte
 // exactamente el inicio y el final visibles del sector de EPP.
 function tramos({base,grupos},inicio,longitud){
  if(longitud<=0)return [];
  if(!base)return [{estado:3,inicio,longitud}];
  const si=longitud*(grupos[0]/base);
  return [{estado:0,inicio,longitud:si},{estado:1,inicio:inicio+si,longitud:longitud-si}]
   .filter(t=>t.longitud>0);
 }
 return Object.freeze({agrupar,clasificar,tramos});
})();
