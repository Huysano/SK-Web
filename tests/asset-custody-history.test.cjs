const {test}=require('node:test');
const assert=require('node:assert/strict');
const history=require('../asset-history.js');

const asset={id:'sierra',clase:'Motosierra',mina:'Providencia',areaInicial:'Selectivos',
 minaActual:'Providencia',areaActual:'Selectivos',ubicacion:'Socavón, Nivel 4, Corte 370',estado:'Operativo/a'};
const movement=(id,hour,fields={})=>({id,assetId:asset.id,createdAt:'2026-12-16T'+hour+':15:00Z',...fields});
const novelty=(id,time,fields={})=>({id,assetId:asset.id,fechaNovedad:'2026-12-16',horaNovedad:time,
 descripcion:'Revista física',datedNovelty:true,syncState:'pending',...fields});
function check(row,mine,area){
 assert.deepEqual([row.mina,row.areaInicial],['Providencia','Selectivos']);
 assert.deepEqual([row.minaActual,row.areaActual],[mine,area]);
}
function record(before,event){
 const after=history.applyDatedNovelty(before,event);
 Object.assign(event,{syncState:'synced',assetBefore:history.snapshot(before),assetAfter:history.snapshot(after)});
 return after;
}

test('Plaza, reparación en Segovia, retorno y traslado a otra área conservan la propiedad original',()=>{
 const data={blendingIncomes:[],blendingDeliveries:[]};
 const view=()=>history.project(asset,data).asset;
 data.blendingIncomes.push(movement('ingreso',11,{paraReparacion:true,mina:'Sandra K',areaInicial:'Plaza Blending'}));
 check(view(),'Sandra K','Plaza Blending');
 assert.equal(view().estado,'En reparación');
 assert.equal(view().disponibleEntrega,'No');
 data.blendingDeliveries.push(movement('salida',12,{exitKind:'mine',deliveryType:'SALIDA A REPARACIÓN',
  destinationMine:'Segovia',destination:'Segovia',areaActual:'Plaza Blending',syncState:'pending'}));
 check(view(),'Segovia','');
 data.blendingIncomes.push(movement('vuelve',13,{paraReparacion:false,receivedState:'Operativo/a'}));
 check(view(),'Sandra K','Plaza Blending');
 assert.equal(view().estado,'Operativo/a');
 data.blendingDeliveries.push(movement('traslado',14,{exitKind:'warehouse',destinationWarehouseId:'obras',destination:'Bodega Obras Civiles'}));
 check(view(),'Sandra K','Sostenimiento');
 assert.equal(history.timeline(data).length,4);
 check(asset,'Providencia','Selectivos');
});

test('traslados a cada bodega, entregas y devoluciones separan custodia del área del funcionario',()=>{
 const delivery=fields=>history.project(asset,{blendingDeliveries:[movement('salida',11,fields)]}).asset;
 for(const [id,area] of Object.entries({production:'Producción',desmin:'DESMIN',obras:'Sostenimiento',selectivos:'Selectivos'})){
  check(delivery({exitKind:'warehouse',destinationWarehouseId:id}),'Sandra K',area);
  check(delivery({exitKind:'warehouse',destination:'Bodega '+area}),'Sandra K',area);
 }
 const assigned=delivery({recipientArea:'Archivo',areaActual:'Producción',minaActual:'Sandra K',recipientId:'persona'});
 check(assigned,'Sandra K','Producción');
 assert.equal(assigned.areaAsignada,'Archivo');
 check(delivery({recipientArea:'Selectivos',deliveryType:'PRÉSTAMO'}),'Sandra K','');
 check(delivery({destination:'Inventario de Producción',deliveryType:'PRÉSTAMO',areaActual:''}),'Sandra K','');
 check(delivery({destination:'Inventario de Selectivos',deliveryType:'ENTREGA'}),'Sandra K','');
 check(delivery({movementType:'DEVOLUCIÓN',areaActual:'DESMIN'}),'Sandra K','Plaza Blending');
 const legacy=history.project({id:asset.id,areaAsignada:'Producción'},{personal:[{id:'persona',area:'Selectivos'}]}).asset;
 assert.equal(legacy.areaInicial,undefined);
 assert.equal(legacy.areaActual,undefined);
});

test('las novedades fechadas modifican solo campos informados y revierten sin revivir una corrección anulada',()=>{
 const first=novelty('uno','08:00',{minaActual:'Sandra K',areaActual:'DESMIN',mina:'El Silencio',areaInicial:'Producción'});
 const second=novelty('dos','09:00',{areaActual:'Producción',minaActual:' ',areaAsignada:'Personal'});
 const data={novelties:[second,first]};
 check(history.project(asset,data).asset,'Sandra K','Producción');
 const afterFirst=record(asset,first),afterSecond=record(afterFirst,second);
 check(afterFirst,'Sandra K','DESMIN');
 check(afterSecond,'Sandra K','Producción');
 assert.equal(first.assetBefore.areaActual,'Selectivos');
 assert.equal(first.assetAfter.minaActual,'Sandra K');
 assert.equal('areaInicial' in first.assetAfter,false);
 assert.equal('mina' in first.assetAfter,false);
 const undone=history.restoreNovelty(afterSecond,first,data);
 check(undone,'Providencia','Producción');
 first.reversed=true;
 check(history.restoreNovelty(undone,second,data),'Providencia','Selectivos');
});

test('editar datos generales, corregir la última novedad y anularla conservan la custodia correspondiente',()=>{
 const original=novelty('uno','10:30',{minaActual:'Sandra K',areaActual:'DESMIN'});
 const stored=record(asset,original);
 const edit={mina:'Sandra K',areaInicial:'Otra',areaActual:'Selectivos',serial:'xyz'};
 history.preserveLastNovelty(edit,stored);
 check(edit,'Sandra K','DESMIN');
 assert.equal(edit.serial,'xyz');
 const before=history.restoreNovelty(stored,original,{novelties:[original]});
 const corrected={...original,areaActual:'Obras Civiles'};
 const newest=record(before,corrected);
 check(newest,'Sandra K','Sostenimiento');
 corrected.syncState='pending';
 corrected.reversed=true;
 corrected.noveltyAction={id:'deshacer',status:'pending'};
 const local=history.project(newest,{novelties:[corrected]}).asset;
 check(local,'Providencia','Selectivos');
 check(history.project(local,{novelties:[corrected]}).asset,'Providencia','Selectivos');
});

test('el historial parcial, los empates y movimientos rechazados o revertidos respetan la última ubicación',()=>{
 const stored=record(asset,novelty('reciente','10:30',{minaActual:'Sandra K',areaActual:'Producción'}));
 const old=movement('viejo',14,{exitKind:'mine',destinationMine:'Segovia',destination:'Segovia'});
 for(const flag of [{reversed:true},{syncError:'error'},{syncRejected:true},{status:'rejected'},{bridgePending:true},
  {_historyConfirmed:false},{reversalOf:'otro'},{movementType:'REVERSIÓN'}]){
  const view=history.project(stored,{blendingDeliveries:[old],blendingIncomes:[movement('inválido',16,flag)],
   novelties:[novelty('empate','10:30',{areaActual:'DESMIN'}),novelty('histórica','11:00',{areaActual:'DESMIN',historyOnly:true})]}).asset;
  check(view,'Sandra K','Producción');
  assert.equal(view.ubicacion,stored.ubicacion);
 }
 check(history.project(stored,{blendingIncomes:[movement('posterior',16,{syncState:'pending'})]}).asset,'Sandra K','Plaza Blending');
});

test('un ingreso posterior o el último movimiento de bodega protege su ubicación al anular una novedad coincidente',()=>{
 const notice=novelty('uno','06:30',{minaActual:'Sandra K',areaActual:'Plaza Blending',ubicacion:'Bodega de Superficie'});
 const stored=record(asset,notice);
 const income=movement('ingreso',12);
 check(history.restoreNovelty(stored,notice,{novelties:[notice],blendingIncomes:[income]}),'Sandra K','Plaza Blending');
 const placed={...stored,areaActual:'DESMIN',ubicacion:'DESMIN · Nivel 5',
  warehouseLastMovement:{at:'2026-12-16T16:00:00Z',warehouseId:'desmin',location:'DESMIN · Nivel 5'}};
 const data={blendingIncomes:[income],novelties:[notice,novelty('anterior','09:30',{areaActual:'Producción'})]};
 const result=history.project(placed,data).asset;
 check(result,'Sandra K','DESMIN');
 assert.equal(result.ubicacion,placed.ubicacion);
 check(history.restoreNovelty(placed,notice,data),'Sandra K','DESMIN');
});

test('una recuperación para reparación registra la custodia de Plaza y mantiene la asignación original',()=>{
 const recovered=history.recover({...asset,...history.lossFields()},movement('recuperado',13,{paraReparacion:true}));
 check(recovered,'Sandra K','Plaza Blending');
 assert.equal(recovered.estado,'En reparación');
});

test('una revista en otra mina deja de ofrecer el activo en Plaza y el reverso recupera la bodega',()=>{
 const previous={...asset,minaActual:'Sandra K',areaActual:'Plaza Blending',ubicacion:'Bodega de Superficie'};
 const outside=novelty('mov','09:00',{minaActual:'El Silencio'});
 const moved=record(previous,outside);
 check(moved,'El Silencio','');
 assert.equal(history.available(moved,{}),false);
 const restored=history.restoreNovelty(moved,outside,{novelties:[outside]});
 check(restored,'Sandra K','Plaza Blending');
 assert.equal(history.available(restored,{}),true);
 const transfer=record(previous,novelty('otrabodega','10:00',{ubicacion:'Bodega Selectivos'}));
 check(transfer,'Sandra K','Selectivos');
 assert.equal(history.available(transfer,{}),false);
});
