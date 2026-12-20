async function seedAssets(){
 // En equipos conectados a la central, la primera descarga trae las fichas.
 // Cargar antes la copia de AppSheet las enviaría como altas pendientes.
 if(window.SK_SYNC_CONFIG?.apiUrl||window.skSyncApi?.configured?.())return false;
 const current=await all('assets');
 if(current.length||!window.ASSET_SEED?.length)return false;
 const accepted=[];
 for(const x of window.ASSET_SEED){
  if(window.SKAssetRules?.duplicateSerial(accepted,x))continue;
  await put('assets',{...x,createdAt:now(),updatedAt:now(),syncState:'pending'});
  accepted.push(x);
 }
 return true;
}
