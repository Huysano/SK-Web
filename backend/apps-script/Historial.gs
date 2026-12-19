// Histórico de inventario
const HISTORY_SQL_PREFIX_ = 'SK_HISTORY_SQL_';
const HISTORY_SQL_FOLDER_ = 'SK_HISTORY_SQL_FOLDER';
const HISTORY_ARCHIVE_LEASE_ = 'SK_HISTORY_ARCHIVE_LEASE';
const HISTORY_ARCHIVE_CURSOR_ = 'SK_HISTORY_ARCHIVE_CURSOR';
const HISTORY_ARCHIVE_PENDING_ = 'SK_HISTORY_ARCHIVE_PENDING';
const HISTORY_SOURCE_KEYS_ = ['central','production','desmin','obras','selectivos'];

function historyTestAssetArchiveReady_() {
  return typeof historyOperationalMovements_ === 'function';
}
function historyHash_(bytes) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
}
function historyRowVersion_(row) {
  return historyHash_(Utilities.newBlob(JSON.stringify(row), 'application/json').getBytes());
}
function historySource_(key) {
  if (!HISTORY_SOURCE_KEYS_.includes(key)) throw new Error('Fuente de histórico no válida.');
  const source = historySources_().find(item => item.key === key) ||
    (typeof HISTORY_SERIES_ !== 'undefined' && HISTORY_SERIES_[key] ? {key,fileId:'',series:HISTORY_SERIES_[key]} : null);
  if (!source || !Array.isArray(source.series) || !source.series.length) throw new Error('No se encontró la fuente del histórico.');
  return source;
}
function historyArchiveVersion_(key) {
  const text = PropertiesService.getScriptProperties().getProperty(HISTORY_SQL_PREFIX_ + key);
  if (!text) return null;
  const version = JSON.parse(text);
  if (!version || !version.id || !version.sha256 || version.sourceKey !== key) throw new Error('La referencia del histórico no es válida.');
  return version;
}
function historyVerifiedBytes_(version) {
  const file = DriveApp.getFileById(version.id);
  if (file.isTrashed()) throw new Error('Restaura el archivo histórico antes de continuar.');
  const bytes = file.getBlob().getBytes();
  if (historyHash_(bytes) !== version.sha256) throw new Error('El archivo histórico cambió fuera del servicio.');
  return new Uint8Array(bytes);
}
function historyOrigin_(db, source) {
  const result = db.exec('SELECT id,bodega FROM fuente');
  const rows = result[0] && result[0].values;
  if (!rows || rows.length !== 1 || rows[0][0] !== source.fileId ||
      (rows[0][1] !== source.key && !(source.key === 'production' && rows[0][1] === 'produccion'))) {
    throw new Error('El archivo histórico pertenece a otra fuente.');
  }
}
function historyCreateDatabase_(SQL, source, bytes) {
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database();
  try {
    db.run('PRAGMA trusted_schema=OFF');
    if (bytes) historyOrigin_(db, source);
    else {
      db.run('CREATE TABLE fuente (id TEXT PRIMARY KEY, bodega TEXT NOT NULL)');
      db.run('INSERT INTO fuente VALUES (?,?)', [source.fileId || '', source.key]);
      db.run('CREATE TABLE registros (serie TEXT NOT NULL,id TEXT NOT NULL,tipo TEXT,elemento_id TEXT,activo_id TEXT,hora_registro TEXT,fecha_movimiento TEXT,sincronizado_en TEXT,cantidad REAL,saldo_anterior REAL,saldo_nuevo REAL,registrado_por TEXT,perfil TEXT,solicitado_por TEXT,bodeguero TEXT,referencia_id TEXT,datos TEXT NOT NULL,fecha_orden TEXT NOT NULL,busqueda TEXT NOT NULL,version TEXT NOT NULL,PRIMARY KEY(serie,id))');
      db.run('CREATE INDEX registros_fecha ON registros(fecha_orden DESC,serie,id)');
      db.run('CREATE INDEX registros_elemento ON registros(elemento_id,fecha_orden)');
      db.run('CREATE INDEX registros_activo ON registros(activo_id,fecha_orden)');
      db.run('CREATE TABLE importaciones (id TEXT PRIMARY KEY,huella TEXT NOT NULL)');
    }
    return db;
  } catch (error) {db.close(); throw error;}
}
function historyIntegrity_(db) {
  if (db.exec('PRAGMA integrity_check')[0]?.values[0]?.[0] !== 'ok') throw new Error('Falló la verificación del histórico.');
}
function historyText_(value) {
  return String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function historyTime_(value) {
  if (typeof value !== 'string' || !value.trim()) return NaN;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const local = dateOnly ? value+'T00:00:00-05:00' :
    /^\d{4}-\d{2}-\d{2}T/.test(value) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value+'-05:00' : value;
  const time = Date.parse(local);
  if (dateOnly && Number.isFinite(time) && new Date(time).toISOString().slice(0,10) !== value) return NaN;
  return time;
}
function historyRowDate_(series, row) {
  let requestTime;
  if (series === 'warehouseMovements' && typeof row.requestSignature === 'string') {
    try {const request=JSON.parse(row.requestSignature);if(request?.id === row.id)requestTime=request.createdAt;} catch (error) {}
  }
  const original = [row.sourceCreatedAt,row.recordedAt,requestTime,row.at,row.createdAt];
  const first = (row.kind === 'transfer_in' || row.sourceDeliveryId) && row.sourceCreatedAt ? [row.sourceCreatedAt] :
    series === 'warehouseInventories' ? [row.recordedAt,row.createdAt] :
    series === 'actas' ? [row.fecha] : series === 'novelties' && row.fechaNovedad && /^\d{2}:\d{2}(?::\d{2})?$/.test(row.horaNovedad || '') ?
      [row.fechaNovedad+'T'+row.horaNovedad+'-05:00'] : [];
  for (const value of first) {
    const time = historyTime_(value);if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  if (series === 'novelties') original.unshift(row.occurredAt);
  if (series === 'inventoryCounts') original.unshift(row.closedAt);
  const days = (series === 'novelties' ? [row.fechaNovedad] : []).concat([row.fechaISO,row.date,row.fecha]);
  const day = days.find(value => Number.isFinite(historyTime_(value)));
  const timestamp = original.find(value => typeof value === 'string' && /[T ]\d{2}:\d{2}/.test(value) && Number.isFinite(historyTime_(value)));
  if (day) {
    if (timestamp && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const time = historyTime_(timestamp), local = new Date(time-5*3600000).toISOString();
      return local.slice(0,10) === day ? new Date(time).toISOString() :
        new Date(historyTime_(day+'T'+local.slice(11,23)+'-05:00')).toISOString();
    }
    return new Date(historyTime_(day)).toISOString();
  }
  for (const value of original.concat([row.updatedAt,row.syncedAt])) {
    const time = historyTime_(value);if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  return '';
}
function historyColumns_(series, row) {
  if (!row || Array.isArray(row) || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim()) {
    throw new Error('Hay un registro histórico sin identificador válido.');
  }
  const json = JSON.stringify(row);
  const reversal = !!row.reversalOf || row.movementType === 'REVERSIÓN';
  const author = row.operatorName || row.recordedByName || row.registradoPorNombre || row.registeredBy || row.registradoPor;
  return [series,row.id,row.movementType || row.kind || row.action || series,
    row.itemId || row.partId || row.after?.partId || null,row.assetId || row.equipmentAssetId || null,
    row.sourceCreatedAt || row.recordedAt || row.at || null,row.fechaISO || row.date || row.createdAt || null,
    row.syncedAt || null,row.quantity ?? row.cantidad ?? null,row.balanceBefore ?? null,row.balanceAfter ?? null,
    reversal || typeof author !== 'string' ? null : author,reversal ? null : row.actorRole || row.recordedByRole || null,
    row.reversalRequestedBy || null,row.shiftKeeperName || null,row.reversalOf || row.loanId || row.incomeId || null,
    json,historyRowDate_(series,row),historyText_(json),historyRowVersion_(row)];
}
function historyInsertRows_(db, source, data, summary, versions, onlyMissing, testAssetIds) {
  const select = db.prepare('SELECT datos FROM registros WHERE serie=? AND id=?');
  const insert = db.prepare('INSERT OR REPLACE INTO registros VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  try {
    for (const series of source.series) {
      if (data[series] !== undefined && !Array.isArray(data[series])) throw new Error('Colección histórica no válida: ' + series);
      const seen = new Set();
      if (versions) versions[series] = Object.create(null);
      for (const row of data[series] || []) {
        // El overlay de consulta incluye la prueba activa; la copia permanente la omite.
        if (testAssetIds && row?.assetId && (testAssetIds.has(row.assetId) ||
            (series === 'warehouseMovements' && row.isTestAsset === true))) continue;
        const values = historyColumns_(series,row);
        if (seen.has(row.id)) throw new Error('Identificador repetido en el histórico de ' + series + '.');
        seen.add(row.id);
        select.bind([series,row.id]);
        const exists = select.step(), before = exists ? select.get()[0] : null;
        select.reset();
        if (onlyMissing && exists) continue;
        if (before !== values[16]) {
          insert.run(values);
          select.bind([series,row.id]);
          if (!select.step() || select.get()[0] !== values[16]) throw new Error('La copia histórica no coincide con el registro.');
          select.reset();
          if (summary) summary[exists ? 'updated' : 'inserted']++;
        }
        if (versions) versions[series][row.id] = values[19];
        if (summary) summary.rows++;
      }
    }
  } finally {select.free(); insert.free();}
}
function historyLegacyFiles_(source) {
  const legacyKey = source.key === 'production' ? 'produccion' : source.key;
  const result = new Map(), props = PropertiesService.getScriptProperties();
  const old = props.getProperty('SQLITE_COPIA_' + legacyKey);
  if (old) {
    const entry = JSON.parse(old);
    if (entry?.id) result.set(entry.id, {file:DriveApp.getFileById(entry.id),hash:entry.huella || ''});
  }
  const folders = DriveApp.getFoldersByName('SK - Histórico de inventario SQLite');
  while (folders.hasNext()) {
    const files = folders.next().getFiles();
    while (files.hasNext()) {
      const file = files.next();
      if (!file.isTrashed() && file.getName().startsWith('inventario-' + legacyKey + '-') && file.getName().endsWith('.sqlite') && !result.has(file.getId())) {
        result.set(file.getId(), {file,hash:''});
      }
    }
  }
  return Array.from(result.values()).filter(entry => !entry.file.isTrashed()).sort((a,b) =>
    a.file.getLastUpdated().getTime() - b.file.getLastUpdated().getTime() || a.file.getName().localeCompare(b.file.getName()));
}
function historyImportLegacy_(SQL, db, source, existing, testAssetIds) {
  let imported = 0;
  for (const entry of historyLegacyFiles_(source)) {
    const id = entry.file.getId();
    const known = db.exec('SELECT huella FROM importaciones WHERE id=?', [id]);
    if (known[0]?.values.length) continue;
    const bytes = entry.file.getBlob().getBytes(), hash = historyHash_(bytes);
    if (entry.hash && hash !== entry.hash) throw new Error('Una copia histórica anterior no coincide con su verificación.');
    const legacy = new SQL.Database(new Uint8Array(bytes));
    try {
      historyOrigin_(legacy,source);
      historyIntegrity_(legacy);
      const statement = legacy.prepare('SELECT serie,datos FROM registros ORDER BY serie,id');
      const data = Object.create(null);
      try {
        while (statement.step()) {
          const values = statement.get();
          if (!source.series.includes(values[0])) continue;
          (data[values[0]] || (data[values[0]] = [])).push(JSON.parse(values[1]));
        }
      } finally {statement.free();}
      historyInsertRows_(db,source,data,null,null,existing,testAssetIds);
      db.run('INSERT INTO importaciones VALUES (?,?)', [id,hash]);
      imported++;
    } finally {legacy.close();}
  }
  return imported;
}
function historyArchiveFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(HISTORY_SQL_FOLDER_);
  const folder = id ? DriveApp.getFolderById(id) : DriveApp.createFolder('SK - Histórico operativo');
  if (folder.isTrashed() || folder.getSharingAccess() !== DriveApp.Access.PRIVATE || folder.getEditors().length || folder.getViewers().length) {
    throw new Error('El histórico requiere una carpeta privada.');
  }
  if (!id) props.setProperty(HISTORY_SQL_FOLDER_,folder.getId());
  return folder;
}
function historyStoreVersion_(source, bytes, before, folder) {
  const signed = Array.from(new Int8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength));
  const sha256 = historyHash_(signed);
  const name = 'sk-history-' + source.key + '-' + Utilities.formatDate(new Date(),'America/Bogota','yyyy-MM-dd_HHmmss') + '.sqlite';
  const file = folder.createFile(Utilities.newBlob(signed,'application/vnd.sqlite3',name));
  if (historyHash_(file.getBlob().getBytes()) !== sha256) throw new Error('Drive no devolvió una copia histórica idéntica.');
  const version = {id:file.getId(),sha256,sourceKey:source.key,sourceFileId:source.fileId,previous:before?.id || null,at:new Date().toISOString()};
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const current = historyArchiveVersion_(source.key);
    if ((current?.id || '') !== (before?.id || '') || (current?.sha256 || '') !== (before?.sha256 || '')) {
      throw new Error('El histórico cambió durante la copia. Vuelve a ejecutar el archivo.');
    }
    PropertiesService.getScriptProperties().setProperty(HISTORY_SQL_PREFIX_ + source.key,JSON.stringify(version));
  } finally {lock.releaseLock();}
  return version;
}
function historyArchiveReceiptValid_(key, receipt) {
  if (!receipt || receipt.verified !== true || receipt.sourceKey !== key) return false;
  const current = historyArchiveVersion_(key);
  return !!current && current.id === receipt.archiveId && current.sha256 === receipt.sha256 && current.sourceFileId === receipt.fileId;
}
function historyArchiveSource_(source, folder) {
  const snapshot = JSON.parse(JSON.stringify(historyReadSource_(source)));
  const centralSource = source.key === 'central' ? source : historySources_().find(entry => entry.key === 'central');
  const central = source.key === 'central' ? snapshot : centralSource ? historyReadSource_(centralSource) : {};
  const testAssetIds = new Set((central.assets || []).filter(row => row.isTestAsset === true).map(row => row.id)
    .concat((central.closedTestAssets || []).map(row => row.id)));
  const before = historyArchiveVersion_(source.key);
  const SQL = historySqlEngine_(), db = historyCreateDatabase_(SQL,source,before && historyVerifiedBytes_(before));
  const summary = {sourceKey:source.key,rows:0,inserted:0,updated:0,imported:0};
  const rowVersions = Object.create(null);
  let version;
  try {
    db.run('BEGIN');
    summary.imported = historyImportLegacy_(SQL,db,source,!!before,testAssetIds);
    historyInsertRows_(db,source,snapshot,summary,rowVersions,false,testAssetIds);
    db.run('COMMIT');
    historyIntegrity_(db);
    version = before && !summary.inserted && !summary.updated && !summary.imported ? before : historyStoreVersion_(source,db.export(),before,folder);
  } finally {db.close();}
  const receipt = {verified:true,sourceKey:source.key,fileId:source.fileId,archiveId:version.id,sha256:version.sha256,archivedAt:version.at,rowVersions};
  summary.compaction = historyCompactVerified_(source.key,snapshot,receipt);
  summary.archiveId = version.id;
  if (before?.previous && version.id !== before.id) {
    try {
      const previous = DriveApp.getFileById(before.previous);
      if (previous.getName().startsWith('sk-history-' + source.key + '-')) previous.setTrashed(true);
    } catch (error) {console.warn('Se conservó una copia anterior del histórico.');}
  }
  return summary;
}
function historyArchiveLease_(token) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const current = JSON.parse(props.getProperty(HISTORY_ARCHIVE_LEASE_) || 'null');
    if (token) {
      if (current?.token === token) props.deleteProperty(HISTORY_ARCHIVE_LEASE_);
      return;
    }
    if (current && current.until > Date.now()) return '';
    const created = Utilities.getUuid();
    props.setProperty(HISTORY_ARCHIVE_LEASE_,JSON.stringify({token:created,until:Date.now()+10*60*1000}));
    return created;
  } finally {lock.releaseLock();}
}
function historyContinuation_(needed) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const triggers = ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === 'continuarHistorialInventario');
    if (needed) {
      if (!triggers.length) ScriptApp.newTrigger('continuarHistorialInventario').timeBased().after(60000).create();
    } else for (const trigger of triggers) ScriptApp.deleteTrigger(trigger);
  } finally {lock.releaseLock();}
}
function archivarHistorialInventario() {
  const token = historyArchiveLease_();
  if (!token) return {busy:true,sources:[]};
  try {
    const started = Date.now(), props = PropertiesService.getScriptProperties();
    const sources = historySources_().filter(source => source.fileId).sort((a,b) => HISTORY_SOURCE_KEYS_.indexOf(a.key)-HISTORY_SOURCE_KEYS_.indexOf(b.key));
    const cursor = props.getProperty(HISTORY_ARCHIVE_CURSOR_);
    const start = Math.max(0,sources.findIndex(source => source.key === cursor));
    const remaining = JSON.parse(props.getProperty(HISTORY_ARCHIVE_PENDING_) || '[]');
    const ordered = remaining.length ? remaining.map(key => sources.find(source => source.key === key)).filter(Boolean) :
      sources.slice(start).concat(sources.slice(0,start));
    const folder = historyArchiveFolder_(), summaries = [], errors = [];
    let processed = 0;
    for (const source of ordered) {
      if (processed && Date.now()-started >= 240000) break;
      const next = sources[(sources.findIndex(entry => entry.key === source.key)+1)%sources.length];
      props.setProperty(HISTORY_ARCHIVE_CURSOR_,next.key);
      props.setProperty(HISTORY_ARCHIVE_PENDING_,JSON.stringify(ordered.slice(processed+1).map(entry => entry.key)));
      try {summaries.push(historyArchiveSource_(source,folder));}
      catch (error) {errors.push(source.key + ': ' + error.message);}
      processed++;
    }
    const continuation = processed < ordered.length;
    if (!continuation) props.deleteProperty(HISTORY_ARCHIVE_PENDING_);
    historyContinuation_(continuation);
    console.log(JSON.stringify({sources:summaries,errors,continuation}));
    if (errors.length) throw new Error(errors.join(' / '));
    return {sources:summaries,continuation,nextSource:continuation ? ordered[processed].key : ''};
  } finally {historyArchiveLease_(token);}
}
function continuarHistorialInventario() {
  historyContinuation_(false);
  const result = archivarHistorialInventario();
  if (result.busy) historyContinuation_(true);
  return result;
}
function activarHistorialInventario() {
  const result = archivarHistorialInventario();
  if (result.busy) throw new Error('Hay un archivo histórico en curso.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'archivarHistorialInventario')) {
      ScriptApp.newTrigger('archivarHistorialInventario').timeBased().everyHours(1).create();
    }
  } finally {lock.releaseLock();}
  return result;
}
function historyFilterString_(value, name, maximum) {
  if (typeof value !== 'string' || value.length > maximum || value.includes('\u0000')) throw new Error('Filtro no válido: ' + name + '.');
  return value;
}
function historyDateBound_(value, end) {
  historyFilterString_(value,'fecha',40);
  const time = historyTime_(value);
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) || !Number.isFinite(time)) throw new Error('Fecha de consulta no válida.');
  const parsed = new Date(time);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (parsed.toISOString().slice(0,10) !== value) throw new Error('Fecha de consulta no válida.');
    if (end) parsed.setUTCDate(parsed.getUTCDate()+1);
  }
  return {value:parsed.toISOString(),exclusive:end && value.length === 10};
}
function historyQueryPlan_(source, filters) {
  const where = [], values = [];
  const series = filters.series === undefined ? source.series : typeof filters.series === 'string' ? [filters.series] : filters.series;
  if (!Array.isArray(series) || !series.length || series.some(name => typeof name !== 'string' || !source.series.includes(name))) throw new Error('Colección de consulta no válida.');
  where.push('serie IN (' + series.map(() => '?').join(',') + ')');
  values.push(...series);
  let from, to;
  if (filters.from !== undefined && filters.from !== '') {from=historyDateBound_(filters.from,false);where.push('fecha_orden>=?');values.push(from.value);}
  if (filters.to !== undefined && filters.to !== '') {to=historyDateBound_(filters.to,true);where.push('fecha_orden' + (to.exclusive ? '<?' : '<=?'));values.push(to.value);}
  if (from && to && (from.value > to.value || to.exclusive && from.value === to.value)) throw new Error('El rango de fechas no es válido.');
  for (const [filter,column] of [['assetId','activo_id'],['itemId','elemento_id'],['id','id']]) {
    if (filters[filter] !== undefined && filters[filter] !== '') {where.push(column+'=?');values.push(historyFilterString_(filters[filter],filter,250));}
  }
  if (filters.search !== undefined && filters.search !== '') {
    const search = historyText_(historyFilterString_(filters.search,'búsqueda',200)).replace(/[\\%_]/g, char => '\\' + char);
    where.push("busqueda LIKE ? ESCAPE '\\'");values.push('%' + search + '%');
  }
  const offset = filters.offset === undefined ? 0 : Number(filters.offset);
  const limit = filters.limit === undefined ? 50 : Number(filters.limit);
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new Error('La página de consulta no es válida.');
  return {where:where.join(' AND '),values,offset,limit};
}
function historySqlQuery_(sourceKey, filters) {
  const source = historySource_(sourceKey);
  filters = filters || {};
  const plan = historyQueryPlan_(source,filters), version = historyArchiveVersion_(sourceKey);
  const SQL = historySqlEngine_(), db = historyCreateDatabase_(SQL,source,version && historyVerifiedBytes_(version));
  try {
    if (filters.overlay !== undefined) {
      if (!filters.overlay || typeof filters.overlay !== 'object' || Array.isArray(filters.overlay) ||
          Object.keys(filters.overlay).some(series => !source.series.includes(series))) throw new Error('Las filas de consulta no son válidas.');
      historyInsertRows_(db,source,filters.overlay,null,null,false);
    }
    const count = db.exec('SELECT COUNT(*) FROM registros WHERE ' + plan.where,plan.values);
    const total = Number(count[0]?.values[0]?.[0]) || 0;
    const statement = db.prepare('SELECT serie,datos FROM registros WHERE ' + plan.where + ' ORDER BY fecha_orden DESC,serie,id LIMIT ? OFFSET ?');
    const rows = [];
    try {
      statement.bind(plan.values.concat([plan.limit,plan.offset]));
      while (statement.step()) {const values=statement.get();rows.push({series:values[0],row:JSON.parse(values[1])});}
    } finally {statement.free();}
    return {rows,total,offset:plan.offset,hasMore:plan.offset+rows.length<total,archiveVersion:version?.sha256 || '',archivedAt:version?.at || ''};
  } finally {db.close();}
}
function historySqlRows_(sourceKey, series, ids) {
  const source = historySource_(sourceKey);
  if (!source.series.includes(series) || !Array.isArray(ids) || ids.length > 5000) throw new Error('La consulta de registros no es válida.');
  ids.forEach(id => historyFilterString_(id,'identificador',250));
  const version = historyArchiveVersion_(sourceKey);
  if (!version || !ids.length) return [];
  const SQL = historySqlEngine_(), db = historyCreateDatabase_(SQL,source,historyVerifiedBytes_(version));
  const statement = db.prepare('SELECT datos FROM registros WHERE serie=? AND id=?'), rows = [];
  try {
    for (const id of ids) {statement.bind([series,id]);if(statement.step())rows.push(JSON.parse(statement.get()[0]));statement.reset();}
    return rows;
  } finally {statement.free();db.close();}
}
