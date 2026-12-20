// Un serial identifica un activo, independientemente de su clase.
(() => {
  const displayValue = value => {
    const text = String(value ?? '').trim();
    return /^no aplica$/i.test(text) ? '' : text;
  };
  const isColumn = value => /^columnas?\b/i.test(displayValue(typeof value === 'string' ? value : value?.clase));
  const isGrinder = value => /^pulidoras?\b/i.test(displayValue(typeof value === 'string' ? value : value?.clase));
  function sizeUnit(value) {
    const unit = displayValue(value).toLowerCase();
    if (/^(?:"|″|”|''|pulg(?:adas?)?\.?|in(?:ch(?:es)?)?\.?)$/.test(unit)) return 'in';
    if (/^(?:ft\.?|pies?|foot|feet|'|′)$/.test(unit)) return 'ft';
    return '';
  }
  function sizeUnitFor(assetOrClass, criterion) {
    if (isGrinder(assetOrClass) || isGrinder(criterion?.name || criterion?.CI_ELEMENTO)) return 'in';
    const enabled = /^(true|1|sí|si|yes)$/i.test(displayValue(criterion?.usesSize ?? criterion?.CI_USA_TAMANO));
    return enabled ? sizeUnit(criterion.unidadTamano ?? criterion.CI_UNIDAD_TAMANO) : '';
  }
  function sizeRequiredFor(assetOrClass, criterion) {
    if (!sizeUnitFor(assetOrClass, criterion)) return false;
    const flag = criterion?.usesSize ?? criterion?.CI_USA_TAMANO;
    return flag == null || /^(true|1|sí|si|yes)$/i.test(displayValue(flag));
  }
  function positiveSize(value) {
    const text = displayValue(value).replace(',', '.');
    if (!/^\d*\.?\d+(?:e[+-]?\d+)?$/i.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) && number > 0 ? number : null;
  }
  // Las fichas anteriores pueden traer la unidad junto al valor y diámetros como 4 1/2″.
  function assetSize(asset) {
    if (!asset) return null;
    const savedUnit = [asset.unidadTamano, asset.unidadTamaño, asset.tamanoUnidad, asset.tamañoUnidad, asset.sizeUnit]
      .map(sizeUnit).find(Boolean);
    for (const key of ['tamano', 'tamaño', 'size', 'tamanoPulgadas', 'tamañoPulgadas', 'sizeInches']) {
      const raw = displayValue(asset[key]);
      if (!raw) continue;
      const impliedUnit = /Pulgadas|Inches/.test(key) ? 'in' : savedUnit;
      const numeric = positiveSize(raw);
      if (impliedUnit && numeric !== null) return {value:numeric, unit:impliedUnit};
      const match = raw.match(/^(\d*[.,]?\d+)(?:(?:\s*-\s*|\s+)(\d+)\s*\/\s*([1-9]\d*)|\s*([¼½¾]))?\s*(.*?)$/);
      if (!match) continue;
      const unit = match[5] ? sizeUnit(match[5]) : impliedUnit;
      const fraction = match[4] ? ({'¼':.25, '½':.5, '¾':.75})[match[4]] : match[2] ? Number(match[2]) / Number(match[3]) : 0;
      const value = Number(match[1].replace(',', '.')) + fraction;
      if (unit && value > 0 && Number.isFinite(value)) return {value, unit};
    }
    return null;
  }
  function formatSize(measurement) {
    return measurement ? String(measurement.value).replace('.', ',') + (measurement.unit === 'in' ? '″' : ' ft') : '';
  }
  const firstValue = (...values) => values.map(displayValue).find(Boolean) || '';
  function classNumberValue(asset) {
    return isYtClass(asset.clase) ? displayValue(ytClassNumber(asset)) : firstValue(asset.numeroClase, asset.numeroYT, asset.orden);
  }
  function classNumberLabel(asset) {
    const value = classNumberValue(asset);
    return value ? '# ' + value : '';
  }
  // La selección identifica el equipo por su marcación física; el consecutivo se muestra en la tabla.
  function selectedAssetLabel(asset, values) {
    const number = displayValue(asset.numeroMarcaActual) || displayValue(values.markNumber);
    const mark = displayValue(values.mark);
    const marking = (mark || number) && 'Marca: ' + (mark || number) + (mark && number && mark !== number ? ' (' + number + ')' : '');
    return [values.label, values.model, marking, values.serial && 'Serial: ' + values.serial,
      displayValue(values.manufacturer), displayValue(values.mine)].filter(Boolean).join(' · ');
  }
  function columnIdentity(asset) {
    const markNumber = firstValue(asset.numeroMarcaActual, asset.marcaAnterior);
    const number = markNumber || firstValue(asset.numeroClase, asset.numeroYT, asset.orden);
    const mark = firstValue(asset.marcaActual, asset.marcaInterna, asset.nuevaMarca);
    return {number, mark, markNumber, numberLabel:markNumber ? 'N.º de marca' : '#'};
  }
  function equipmentHeading(asset) {
    const clase = displayValue(asset.clase);
    const family = clase.match(/^(YT|Columnas?)(?=\b|\d)/i);
    if (!family) return '';
    const model = displayValue(asset.modelo);
    if (!model) return clase;
    const suffix = clase.slice(family[0].length).replace(/^[\s-]+/, '');
    const name = suffix.toLowerCase() === model.toLowerCase() ? family[0] : clase;
    return name + ' - ' + model;
  }
  function columnLabel(asset, heading = displayValue(asset.clase) || 'Columna') {
    const identity = columnIdentity(asset);
    return [heading,
      identity.markNumber && `N.º de marca: ${identity.markNumber}`,
      identity.mark && `Marca actual: ${identity.mark}`,
      displayValue(asset.largo) && `${displayValue(asset.largo)} ft`,
      displayValue(asset.minaOrigen) && `Origen: ${displayValue(asset.minaOrigen)}`,
      classNumberLabel(asset)
    ].filter(Boolean).join(' · ');
  }
  // Renderizar la identidad vigente sin reescribir los movimientos históricos.
  function movementLabel(row, assets = [], describeColumn = columnLabel) {
    const asset = assets.find(asset => asset.id === row.assetId) || row.assetCandidate;
    if (asset && isColumn(asset)) return describeColumn(asset);
    const saved = displayValue(row.assetLabel);
    if (isColumn(row.itemName) || isColumn(saved)) {
      return saved.split(' · ').filter(part => !/^\s*serial\b/i.test(part)).join(' · ') || row.itemName || 'Columna';
    }
    return saved;
  }
  const serialKey = value => {
    const key = String(value ?? '').trim().toLowerCase();
    return key === 'no aplica' ? '' : key;
  };
  // Estas descripciones se conservan en la ficha, pero no identifican un equipo.
  const uniqueSerialKey = value => {
    const key = serialKey(value);
    return /^(?:no registra|no trae(?: serial)?|no (?:es )?visible|sin serial|serial ilegible|ilegible|no tiene(?: serial)?)$/.test(key.replace(/\s+/g,' ')) ? '' : key;
  };
  function duplicateSerial(rows, asset) {
    const key = uniqueSerialKey(asset.serial);
    if (asset.deleted || !key) return null;
    return rows.find(row => !row.deleted && (!asset.id || row.id !== asset.id) && uniqueSerialKey(row.serial) === key) || null;
  }
  function markFamily(clase){
    const type=String(clase||'').trim();
    if(/^yt(?:\b|\d)/i.test(type))return 'yt';
    if(/^columnas?(?:\b|\d)/i.test(type))return 'columna';
    return '';
  }
  function marksCanCollide(leftClass,rightClass){
    const left=markFamily(leftClass),right=markFamily(rightClass);
    return !left||!right||left===right;
  }
  // Las YT y las columnas pueden llevar la misma marca física.
  // Una colisión que ya existía no impide guardar novedades ajenas a la marcación.
  function ownerMine(asset) {
    const value=String(asset?.mina||'').trim()||String(asset?.minaOrigen||'').trim();
    const key=value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
    return !key||/^(?:sandrak|sk|sk37)$/.test(key.replace(/[.\s-]/g,''))?'sandra k':key;
  }
  const isExternalAsset=asset=>ownerMine(asset)!=='sandra k';
  // Unificar la presentación de ubicaciones antiguas de Plaza sin cambiar el valor del movimiento.
  const custodyAreaName=value=>/^obras civiles$/i.test(displayValue(value))?'Sostenimiento':displayValue(value);
  function displayLocation(value) {
    const text=displayValue(value).replace(/^((?:bodega (?:de )?|inventario de )?)obras civiles(?=\s*(?:$|·| - ))/i,'$1Sostenimiento');
    // Algunas revistas antiguas dicen «Nivel 4 corte 380w», sin prefijo ni comas.
    const parts=/^(?:socav[oó]n(?:\s*[,·–-]\s*|\s+))?nivel\s+(\d+)(?:(?:\s*[,·–-]\s*|\s+)(.+))?$/i.exec(text);
    if(parts&&!/^socav[oó]n/i.test(text)&&!/^corte\b/i.test(parts[2]||''))return text;
    if(!parts)return /^socav[oó]n$/i.test(text)?'Socavón':text;
    const place=displayValue(parts[2]);
    const number=/^(?:corte\s*)?(\d+[a-z]*)$/i.exec(place);
    return ['Socavón','Nivel '+parts[1],number?'Corte '+number[1]:place].filter(Boolean).join(', ');
  }
  function inspectionLocation(asset={}) {
    const location=displayLocation(asset.ubicacion);
    if(location!=='Socavón')return location;
    const level=displayValue(asset.nivel),place=displayValue(asset.corteLugar);
    const detail=/^\d+[a-z]*$/i.test(place)?'Corte '+place:place;
    return [location,/^\d+$/.test(level)&&'Nivel '+level,detail].filter(Boolean).join(', ');
  }
  const assetCount=n=>n===1?'1 activo':n+' activos';
  const assetAvailabilityCount=(n,available)=>assetCount(n)+' · '+available+(available===1?' disponible':' disponibles');
  // La consulta agrupa las variantes de YT y Columna como SK Web. Los movimientos conservan su criterio exacto.
  function directoryClass(asset) {
    const raw=displayValue(asset.clase).replace(/\s+/g,' ')||'Sin clase';
    const family=raw.match(/^(YT|Columnas?)(?=\b|\d)[\s.-]*(.*)$/i);
    if(!family||family[2]&&!/^\d/.test(family[2])&&serialKey(family[2])!==serialKey(asset.modelo))return raw;
    return /^yt$/i.test(family[1])?'YT':'Columna';
  }
  const directoryClassKey=asset=>directoryClass(asset).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  function updateDirectoryClasses(select,assets){
    const previous=select.value,groups=new Map();
    for(const asset of assets){
      if(!asset||asset.deleted)continue;
      const key=directoryClassKey(asset);
      if(!groups.has(key))groups.set(key,{key,label:directoryClass(asset),count:0});
      groups.get(key).count++;
    }
    const sorted=[...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,'es',{numeric:true,sensitivity:'base'}));
    select.replaceChildren(new Option('Todas las clases',''),...sorted.map(({key,label,count})=>new Option(label+' ('+count+')',key)));
    select.value=groups.has(previous)?previous:'';
  }
  function observations(asset={},events){
    const note=String(asset.observaciones??'').trim();
    const recent=events?.length&&window.SKAssetHistory?.currentObservation
      ?window.SKAssetHistory.currentObservation(asset,events):String(asset.observacionesNovedad??'').trim();
    if(!note||!recent||note===recent)return recent||note;
    return note+' (ficha) · '+recent+' (novedad)';
  }
  const custodyAreas=()=>['Plaza Blending','Producción','DESMIN','Sostenimiento','Selectivos'];
  function custody(asset={},events) {
    if(events&&window.SKAssetHistory?.reportFields)asset={...asset,...window.SKAssetHistory.reportFields(asset,events)};
    const owner=firstValue(asset.mina,asset.minaOrigen);
    const knownArea=value=>custodyAreas().find(name=>serialKey(name)===serialKey(custodyAreaName(value)))||'';
    const recordedAtCreation=asset.createdAt&&asset.areaAsignadaRevision?.at===asset.createdAt;
    const original=displayValue(asset.areaAsignadaRevision?.value??asset.areaAsignada).replace(/^Bodega Plaza Blending$/i,'Plaza Blending');
    const initial=custodyAreaName(asset.areaInicial)||(recordedAtCreation?knownArea(original):'');
    const detail=inspectionLocation(asset);
    const label=detail.split(/\s*·\s*/)[0];
    const warehouse=knownArea(label.replace(/^(?:Inventario de |Bodega (?:de )?)/i,'').replace(/\s*-\s*N\.?\s*4$/i,''))
      ||(/^Bodega de Superficie$/i.test(label)?'Plaza Blending':'');
    const destination=/^(?:Mina (.+)|(?:A )?(Segovia))$/i.exec(label);
    // Sin una ubicación documentada, la propiedad no permite deducir dónde está.
    const mine=displayValue(asset.minaActual)||destination?.[1]||destination?.[2]||(warehouse?'Sandra K':'');
    const personal=/^Inventario de /i.test(label);
    const area=custodyAreaName(asset.areaActual)||(!personal?warehouse:'');
    const suffix=detail.slice(label.length).replace(/^\s*·\s*/,'');
    const extra=warehouse||destination||personal||area&&/^Operaci[oó]n$/i.test(detail)?(/^(?:nivel|corte|socav[oó]n)\b/i.test(suffix)?displayLocation(suffix):''):detail;
    const parts=[mine,area,extra].filter(Boolean);
    const location=/^(extraviad[oa]|desechad[oa]|dado de baja)/i.test(detail)?detail:parts.filter((part,i)=>parts.findIndex(x=>serialKey(x)===serialKey(part))===i).join(' · ');
    return {owner,initial,mine,area,location};
  }
  function isYtClass(value) {
    return /^yt(?:[.\s-]*(?:28|29))?$/i.test(String(value??'').trim());
  }
  function ytClassNumber(row) {
    const text=value=>String(value??'').trim();
    const value=text(row.numeroClase)||text(row.numeroYT);
    // Un consecutivo provisional como 5A tiene prioridad sobre el orden histórico.
    if(/^[a-z]*\d+[a-z]*$/i.test(value))return value;
    const order=text(row.orden);
    if(/^\d+$/.test(order))return order;
    return /^[ivxlcdm]+$/i.test(value)?'':value;
  }
  function nextYtNumber(rows,asset) {
    const mine=ownerMine(asset);
    let highest=0;
    for(const row of rows){
      if(!row||row.deleted||!isYtClass(row.clase)||ownerMine(row)!==mine)continue;
      const value=ytClassNumber(row);
      if(asset.id&&asset.id===row.id&&value)return value;
      if(/^\d+$/.test(value))highest=Math.max(highest,Number(value));
    }
    if(!Number.isSafeInteger(highest+1))throw new Error('Revisa el último número de clase de las YT de esta mina.');
    return String(highest+1);
  }
  function mineIdentifierConflict(rows,asset,old) {
    if(asset.deleted)return null;
    const key=value=>String(value??'').trim().toLowerCase(),type=key(asset.clase),mine=ownerMine(asset);
    const yt=isYtClass(asset.clase);
    const sameGroup=row=>(yt?isYtClass(row.clase):key(row.clase)===type)&&ownerMine(row)===mine;
    const number=row=>{
      if(!yt)return key(row.numeroClase||row.numeroYT)||key(row.orden);
      const value=key(ytClassNumber(row));
      return /^\d+$/.test(value)?value.replace(/^0+(?=\d)/,''):value;
    };
    const physical=row=>row.marcaActual||row.marcaInterna||(yt&&/^[ivxlcdm]+$/i.test(key(row.numeroYT))?row.numeroYT:'');
    const markNumber=row=>row.numeroMarcaActual||row.marcaAnterior;
    const fields=[['NÚMERO DE CLASE',number],['MARCA ACTUAL',physical]];
    if(/^(?:yt(?:\b|\d)|columnas?\b)/.test(type))fields.push(['NÚMERO DE MARCA',markNumber]);
    for(const [field,read] of fields){
      const value=read(asset),token=key(value);
      if(!token||token==='no aplica'||old&&sameGroup(old)&&key(read(old))===token)continue;
      const found=rows.find(row=>row&&!row.deleted&&(!asset.id||row.id!==asset.id)&&sameGroup(row)&&key(read(row))===token);
      if(found)return {field,value,found};
    }
    return null;
  }
  function duplicateNewMark(rows, asset) {
    const code=value=>String(value??'').trim().toUpperCase(),mark=code(asset.nuevaMarca);
    if(asset.deleted||!/^(?:[A-Z]{3}|[A-Z]-[A-Z]{2})$/.test(mark))return null;
    const old=rows.find(row=>row.id===asset.id);
    if(old&&ownerMine(old)===ownerMine(asset)&&markFamily(old.clase)===markFamily(asset.clase)&&code(old.nuevaMarca)===mark)return null;
    return rows.find(row=>row.id!==asset.id&&ownerMine(asset)===ownerMine(row)&&marksCanCollide(asset.clase,row.clase)&&['nuevaMarca','marcaActual','marcaInterna','marcaPrevia','marcaAnterior','numeroMarcaActual'].some(key=>code(row[key])===mark))||null;
  }
  const identityMark = asset => serialKey(asset.marcaPrevia || (!asset.markingPolicy ? asset.marcaActual || asset.marcaInterna : ''));
  const serialStatusLabel = asset => ({none:'Sin serial',unreadable:'Serial ilegible'})[asset.serialStatus] || '';
  const hasSerialException = asset => asset.serialStatus === 'none' || asset.serialStatus === 'unreadable';
  const requiresSerial = (asset, criterion) => !isColumn(asset) && (!criterion || /^(true|1|si|sí|yes)$/i.test(String(criterion.usesSerial??criterion.CI_USA_SERIAL??'').trim()));
  const noRecord = 'No registra';
  const unrecorded = value => /^(?:no\s+registra|desconocid[oa])$/i.test(String(value ?? '').trim());
  const withUnrecordedOption = values => [noRecord, ...values.filter(value => !unrecorded(value))];
  // Mantener la marca física vacía permite repetir la excepción sin reservar un identificador.
  function normalizeAssetIdentification(asset) {
    if (asset.serial) asset.serial = serialDescription(asset.serial) || asset.serial;
    if (unrecorded(asset.fabricante)) asset.fabricante = noRecord;
    if (asset.marcaInterna) {
      asset.marcaInternaNoRegistra = unrecorded(asset.marcaInterna);
      if (asset.marcaInternaNoRegistra) asset.marcaInterna = '';
    }
  }
  const serialDescription = value => {
    const key=String(value??'').trim().toLowerCase().replace(/\s+/g,' ');
    return unrecorded(key)||['no trae','no visible'].includes(key)?noRecord:'';
  };
  const searchSerial = value => uniqueSerialKey(value) ? displayValue(value) : '';
  const hasIdentity = (asset, criterion) => {
    if(!requiresSerial(asset,criterion))return true;
    const key=String(asset.serial??'').trim().toLowerCase().replace(/\s+/g,' ');
    return !!key&&!/^(?:no aplica|no trae serial|no es visible|sin serial|serial ilegible|ilegible|legible|no (?:es )?legible|no tiene(?: serial)?)$/.test(key);
  };
  function duplicateIdentity(rows, asset) {
    const serial = duplicateSerial(rows, asset);if(serial)return serial;
    const mark=identityMark(asset);if(!mark)return null;
    const type=serialKey(asset.clase),mine=ownerMine(asset);
    return rows.find(row=>!row.deleted&&row.id!==asset.id&&serialKey(row.clase)===type&&ownerMine(row)===mine&&[row.marcaPrevia,row.marcaActual,row.marcaInterna,row.nuevaMarca].some(value=>serialKey(value)===mark))||null;
  }
  
  const automaticNumberEligible=value=>{const type=String(value??'').trim().toLowerCase();return isYtClass(type)||!!type&&!/^(?:autorrescatador(?:es)?\b|yt(?:\b|\d)|columnas?\b)/i.test(type)};
  function classNumber(rows, asset) {
    if(isYtClass(asset.clase))return nextYtNumber(rows,asset);
    const key=value=>String(value??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
    const number=row=>String(row.numeroClase||row.numeroYT||row.orden||'').trim();
    const old=rows.find(row=>row.id&&row.id===asset.id&&key(row.clase)===key(asset.clase));
    if(old&&number(old))return number(old);
    const peers=rows.filter(row=>key(row.clase)===key(asset.clase)&&ownerMine(row)===ownerMine(asset));
    const used=new Set(peers.map(number).filter(value=>/^\d+$/.test(value)).map(Number));
    if(old){const missing=peers.filter(row=>!number(row)).sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))||String(a.id).localeCompare(String(b.id)));let next=1;for(const row of missing){while(used.has(next))next++;if(row.id===asset.id)return String(next);used.add(next++);}}
    return String(Math.max(peers.length,0,...used)+1);
  }

  // Áreas de asignación de activos; la bodega no es un área de personal.
  function assignmentAreas(configured) {
    const areas=Array.isArray(configured)?configured:['Seguridad física','Desmin - Obras civiles','Producción','Producción - Selectivo (Corteros)','Administrativa'];
    const warehouse='Bodega Plaza Blending',seen=new Set();
    return [...areas,warehouse].map(value=>String(value??'').trim()).filter(Boolean).map(value=>value.toLocaleLowerCase('es')===warehouse.toLocaleLowerCase('es')?warehouse:value).filter(value=>{const key=value.toLocaleLowerCase('es');if(seen.has(key))return false;seen.add(key);return true});
  }

  function label(asset) {
    if (isColumn(asset)) return columnLabel(asset);
    return [asset.clase, asset.marcaActual || asset.marcaInterna, searchSerial(asset.serial), classNumberLabel(asset)].filter(Boolean).join(' · ');
  }
  window.SKAssetRules = {isGrinder, sizeUnitFor, sizeRequiredFor, positiveSize, assetSize, formatSize, assetCount,assetAvailabilityCount,directoryClassKey,updateDirectoryClasses,observations,inspectionLocation,custody,custodyAreas,custodyAreaName,isYtClass,ytClassNumber,withUnrecordedOption, normalizeAssetIdentification, ownerMine, isExternalAsset, displayLocation, mineIdentifierConflict, assignmentAreas, marksCanCollide, serialKey, searchSerial, duplicateSerial, duplicateNewMark, identityMark, serialStatusLabel, hasSerialException, requiresSerial, serialDescription, hasIdentity, duplicateIdentity, classNumber, classNumberValue, classNumberLabel, automaticNumberEligible, label, selectedAssetLabel, equipmentHeading, isColumn, columnIdentity, columnLabel, movementLabel};
})();
