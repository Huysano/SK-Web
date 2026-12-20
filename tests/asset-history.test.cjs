const {test}=require('node:test'),assert=require('node:assert/strict');
const history=require('../asset-history.js');
const asset={id:'saw27',clase:'Motosierra',numeroClase:'27',marcaInterna:'AAE',serial:'DEMO-27',ubicacion:'Operación',estado:'Operativo/a'};
const people=[{id:'receiver',documento:'10001',nombre:'Operador de prueba',area:'Desmin - Obras civiles',cargo:'Operador minero'},{id:'warehouse',documento:'warehouse-doc',nombre:'Bodeguera de prueba'}];
const delivery={id:'delivery',assetId:asset.id,recipientId:'receiver',shiftKeeperId:'warehouse',shiftKeeperDocument:'warehouse-doc',operatorId:'warehouse',operatorDocument:'warehouse-doc',operatorName:'Bodeguera de prueba',actorDocument:'warehouse-doc',deliveryType:'ASIGNACIÓN',destination:'Operación',createdAt:'2026-10-18T21:06:00Z',syncState:'synced'};
const seed=()=>({personal:structuredClone(people),blendingDeliveries:[structuredClone(delivery)],blendingIncomes:[],novelties:[]});
test('el alta antigua de Admin usa su fecha de creación y conserva aparte las recepciones en Plaza',()=>{
 const createdAt='2026-10-01T14:00:00Z';
 const old={id:'old',clase:'Pulidora',registrationFingerprint:'anterior',createdAt,registeredByName:'Administración'};
 const income={id:'i',assetId:old.id,createdAt,recordedAt:'2026-11-01T12:00:00Z',operatorName:'Bodega'};
 const events=history.timeline({blendingIncomes:[income]});
 const projected=history.conRegistro([old],events);
 assert.equal(projected.length,2);
 assert.equal(projected[0],events[0]);
 assert.equal(projected[1].at,createdAt);
 assert.equal(projected[1].by,'Administración');
 assert.equal(projected[1].origin,'SK Web');
 assert.equal(projected[1].linkedKey,undefined);
});
test('un alta sin fecha válida no toma la hora de edición ni la de sincronización',()=>{
 const original={id:'x',clase:'Taladro',initialRegistration:{source:'admin',by:'Auxiliar',at:'pendiente'},
  recordedAt:null,createdAt:'',updatedAt:'2026-12-20T14:30:00Z',syncedAt:'2026-12-20T15:30:00Z'};
 const row=history.registroDeActivo(original);
 assert.equal(row.at,'');assert.equal(row.date,'');assert.equal(row.by,'Auxiliar');
 assert.equal(history.registroDeActivo({...original,recordedAt:'2026-01-20T20:30:00Z'}).at,'2026-01-20T20:30:00Z');
 assert.equal(history.registroDeActivo({...original,deleted:true}),null);
});
test('Plaza enlaza el ingreso original una sola vez y no inventa un sello cuando falta',()=>{
 const item={id:'p',clase:'Pulidora',registeredFrom:'plaza-income',createdAt:'2026-09-10T11:00:00Z'};
 const income={id:'i',assetId:item.id,createdAt:item.createdAt,recordedAt:'2026-09-10T14:25:00Z',operatorName:'Operadora',syncState:'pending'};
 const before=structuredClone({item,income});
 const events=history.timeline({blendingIncomes:[null,income]});
 const rows=history.conRegistro([null,item],events);
 assert.equal(rows.length,1);assert.equal(rows[0].at,income.recordedAt);
 assert.equal(rows[0].by,'Operadora');assert.equal(rows[0].pending,true);
 assert.equal(rows[0].linkedKey,events[0].key);
 assert.equal(history.registroDeActivo(item,[{kind:'income',assetId:item.id}]).at,'');
 assert.deepEqual({item,income},before);
});
test('la consulta por lote conserva la misma ficha e historial que la consulta individual',()=>{
 const data=seed(),other={id:'another',clase:'YT'},empty={id:'empty'};
 data.personal.push({id:'duplicate',documento:people[0].documento,nombre:'Otro registro'});
 data.blendingDeliveries.push({...delivery,id:'other-delivery',assetId:' another ',recipientDocument:'10001'},
  {...delivery,id:'original-reversed',reversed:true}, {id:'stock-only'});
 data.blendingIncomes.push({id:'return',assetId:other.id,createdAt:'2026-10-19T12:00:00Z'});
 data.novelties.push({id:'n1',assetId:asset.id,datedNovelty:true,fechaNovedad:'2026-11-20',estado:'Averiado/a',syncState:'pending'},
  {id:'n2',assetId:other.id,deleted:true,syncState:'pending',noveltyAction:{id:'undo',status:'pending'}});
 const project=history.batchProjector(data);
 for(const row of [asset,other,empty])assert.deepEqual(project(row),history.project(row,data));
});
test('la entrega ya registrada en Plaza completa última novedad, bodeguera y receptor sin escribir ni duplicar',()=>{
 const data=seed(),before=JSON.stringify({asset,data}),result=history.project(asset,data);
 assert.equal(result.asset.fechaNovedad,'2026-10-18');assert.equal(result.asset.horaNovedad,'16:06');assert.equal(result.asset.descripcionNovedad,'Asignación');
 assert.equal(result.asset.nombreResponsable,people[0].nombre);assert.equal(result.asset.documentoResponsable,'10001');assert.equal(result.asset.nombreBodeguero,people[1].nombre);
 assert.equal(result.asset.asignadaId,'receiver');assert.equal(result.asset.areaAsignada,people[0].area);assert.equal(result.asset.serial,'DEMO-27');
 assert.equal(result.asset.ubicacion,'Inventario de '+people[0].area);assert.equal(result.asset.disponibleEntrega,'No');
 assert.equal(result.events.length,1);assert.deepEqual(history.project(asset,data),result);assert.equal(JSON.stringify({asset,data}),before);
});
test('una ubicación antigua de bodega no permite entregar otra vez un activo asignado',()=>{
 const stored={...asset,ubicacion:'Bodega de Superficie'},data=seed();
 assert.equal(history.available(stored,data),false);assert.equal(history.project(stored,data).asset.ubicacion,'Inventario de '+people[0].area);
 data.blendingIncomes=[{id:'back-to-warehouse',assetId:asset.id,createdAt:'2026-10-19T12:00:00Z'}];
 assert.equal(history.available(stored,data),true);assert.equal(history.project(stored,data).asset.asignadaId,'');
 data.blendingIncomes[0].incomeType='REPARACIÓN';assert.equal(history.available(stored,data),false);
 data.blendingIncomes[0].receivedState='Averiado/a';assert.equal(history.project(stored,data).asset.estado,'Averiado/a');
 data.blendingIncomes[0].receivedState='Operativo/a';assert.equal(history.available(stored,data),true);
});
test('el inventario del área elegida es independiente del área registrada del funcionario',()=>{
 const data=seed();Object.assign(data.blendingDeliveries[0],{destination:'Inventario de Producción',destinationArea:'Producción',recipientArea:'Desmin - Obras civiles'});
 const result=history.project(asset,data);assert.equal(result.asset.ubicacion,'Inventario de Producción');assert.equal(result.asset.areaAsignada,'Producción');assert.equal(result.assigned.area,'Producción');assert.equal(data.personal[0].area,'Desmin - Obras civiles');
});
test('préstamo, devolución y nuevo préstamo con igual hora conservan el orden registrado',()=>{
 const data=seed();data.blendingDeliveries=[{...delivery,deliveryType:'PRÉSTAMO'},{...delivery,id:'return',movementType:'DEVOLUCIÓN',loanId:'delivery',returnedAt:delivery.createdAt},{...delivery,id:'loan2',deliveryType:'PRÉSTAMO'}];
 assert.equal(history.timeline(data,asset.id)[0].raw.id,'loan2');assert.equal(history.available({...asset,ubicacion:'Bodega de Superficie'},data),false);
});
test('la hora del movimiento manda sobre la de sincronización y una novedad posterior conserva sus responsables',()=>{
 const data=seed();data.blendingDeliveries[0].updatedAt='2026-10-23T21:00:00Z';
 data.novelties=[{id:'inspection',assetId:asset.id,descripcion:'Revista física',fechaNovedad:'2026-10-19',horaNovedad:'09:10',createdAt:'2026-10-19T14:15:00Z',responsableNombre:'123 - Inspectora',bodegueroNombre:'456 - Bodeguero',ubicacion:'Socavón'}];
 const result=history.project({...asset,ubicacion:'Socavón'},data);assert.equal(result.events[0].kind,'novelty');assert.equal(result.asset.horaNovedad,'09:10');assert.equal(result.asset.documentoResponsable,'123');assert.equal(result.asset.nombreBodeguero,'Bodeguero');
});
test('una ficha con novedad explícita más reciente no retrocede a una entrega antigua',()=>{
 const result=history.project({...asset,fechaNovedad:'2026-10-20',horaNovedad:'12:00',descripcionNovedad:'En reparación',nombreResponsable:'Técnico'},seed());assert.equal(result.asset.descripcionNovedad,'En reparación');assert.equal(result.asset.nombreResponsable,'Técnico');
});
test('las devoluciones muestran a quien devuelve y a quien recibe, y liberan la asignación',()=>{
 const data=seed();data.blendingDeliveries.push({...delivery,id:'back',movementType:'DEVOLUCIÓN',loanId:'delivery',returnedById:'carrier',returnedByName:'Quien devuelve',returnedByDocument:'999',returnedAt:'2026-10-19T14:00:00Z',createdAt:'2026-10-19T14:10:00Z'});
 const result=history.project({...asset,asignadaId:'receiver',ubicacion:'Bodega de Superficie'},data);assert.equal(result.asset.nombreResponsable,'Quien devuelve');assert.equal(result.asset.documentoResponsable,'999');assert.equal(result.asset.horaNovedad,'09:00');assert.equal(result.asset.asignadaId,'');assert.equal(result.events[0].title,'Devolución de préstamo');
});
test('el préstamo no crea una asignación permanente y una entrega no rehabilita un activo dado de baja',()=>{
 const data=seed();data.blendingDeliveries[0].deliveryType='PRÉSTAMO';assert.equal(history.project(asset,data).asset.asignadaId,undefined);
 const result=history.project({...asset,asignadaId:'receiver',estado:'Dado/a de baja',ubicacion:'Desechado/a'},seed());assert.equal(result.asset.asignadaId,'');assert.equal(result.asset.estado,'Dado/a de baja');assert.equal(result.asset.ubicacion,'Desechado/a');
});
test('revertidos permanecen en el historial y no se usan como última novedad ni asignación',()=>{
 const data=seed();data.blendingDeliveries[0].reversed=true;data.blendingIncomes=[{id:'income',assetId:asset.id,createdAt:'2026-10-17T12:00:00Z',broughtByName:'Transportador',operatorName:'Bodeguera'}];
 const result=history.project({...asset,ubicacion:'Bodega de Superficie'},data);assert.equal(result.events.length,2);assert.equal(result.events[0].reversed,true);assert.equal(result.asset.descripcionNovedad,'Ingreso a bodega');assert.equal(result.asset.asignadaId,'');
});
test('revertir una entrega también actualiza una ficha cuyo último movimiento había sido guardado',()=>{
 const data=seed(),saved=history.project(asset,data).asset;data.blendingDeliveries[0].reversed=true;
 data.blendingIncomes=[{id:'income',assetId:asset.id,createdAt:'2026-10-17T12:00:00Z',broughtByName:'Transportador'}];
 const result=history.project({...saved,ubicacion:'Bodega de Superficie'},data);assert.equal(result.asset.descripcionNovedad,'Ingreso a bodega');assert.equal(result.asset.asignadaId,'');
});
test('snapshots mantienen nombres históricos y el actor autenticado tiene precedencia sobre operador contradictorio',()=>{
 const data=seed();Object.assign(data.blendingDeliveries[0],{recipientName:'Nombre al entregar',recipientDocument:'10001',operatorName:'Nombre equivocado',operatorDocument:'otro'});
 const result=history.project(asset,data);assert.equal(result.asset.nombreResponsable,'Nombre al entregar');assert.equal(result.events[0].registeredBy.name,people[1].nombre);
 data.personal=[];const missing=history.project(asset,data);assert.equal(missing.asset.nombreResponsable,'Nombre al entregar');assert.equal(missing.asset.nombreBodeguero,'');assert.equal(missing.asset.documentoBodeguero,'warehouse-doc');
});
test('últimas diez por activo, eventos del mismo lote preservados y reintentos deduplicados por id',()=>{
 const data=seed();data.blendingDeliveries=[];
 data.novelties=Array.from({length:14},(_,i)=>({id:'n'+i,assetId:asset.id,descripcion:'Novedad '+i,createdAt:new Date(Date.UTC(2026,9,1+i,12)).toISOString(),syncEventId:'same-batch'}));
 data.novelties.push({...data.novelties[13]},{id:'other',assetId:'another',createdAt:'2026-12-01T12:00:00Z'},{id:'deleted',assetId:asset.id,deleted:true,createdAt:'2026-12-01T12:00:00Z'});
 const events=history.timeline(data,asset.id);assert.equal(events.length,14);assert.equal(events.slice(0,10).length,10);assert.equal(events[0].raw.id,'n13');assert.equal(events[9].raw.id,'n4');
});

test('bodeguero, responsable y autor se leen del movimiento incluso al reabrir una ficha histórica',()=>{
 const data=seed(),row=data.blendingDeliveries[0];
 Object.assign(row,{exitKind:'mine',deliveryType:'SALIDA A REPARACIÓN',destination:'Segovia',destinationMine:'Segovia',
  shiftKeeperDocument:'',operatorId:'assistant',operatorName:'Auxiliar',operatorDocument:'333',actorDocument:'333',actorRole:'plaza_assistant'});
 const stored={...asset,fechaNovedad:'2026-10-18',horaNovedad:'16:06',descripcionNovedad:'SALIDA A REPARACIÓN · Segovia',nombreBodeguero:'Auxiliar',documentoBodeguero:'333'};
 for(const keeper of [{shiftKeeperId:'warehouse'}, {shiftKeeperDocument:'warehouse-doc'}, {shiftKeeperName:'Bodeguera al entregar'}]){
  Object.assign(row,{shiftKeeperId:'',shiftKeeperName:'',shiftKeeperDocument:''},keeper);
  const result=history.project(stored,data),entry=result.events[0];
  assert.equal(result.asset.nombreBodeguero,keeper.shiftKeeperName||people[1].nombre);
  assert.equal(entry.warehouse.name,result.asset.nombreBodeguero);
  assert.equal(result.asset.nombreResponsable,people[0].nombre);
  assert.equal(entry.registeredBy.name,'Auxiliar');
 }
 delete row.shiftKeeperName;delete row.recipientId;
 const missing=history.project(stored,data);
 assert.equal(missing.asset.nombreBodeguero,'');assert.equal(missing.asset.documentoBodeguero,'');
 assert.equal(missing.events[0].responsible.name,'');assert.equal(missing.events[0].registeredBy.document,'333');
});
