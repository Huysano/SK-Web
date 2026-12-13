const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {transformSync} = require('esbuild');

const VERSION = '1.17.0';
const SHA256 = '00a006b7db47d97a17e13f0abc171d4a10d72aab946e5f04a3f470e349ad8dcf';

function fuenteSincrona(raw) {
  if (crypto.createHash('sha256').update(raw).digest('hex') !== SHA256) {
    throw new Error('El motor SQLite cambió. Revisa su arranque antes de volver a empaquetarlo.');
  }
  let source = raw;
  function replace(before, after) {
    if (source.split(before).length !== 2) throw new Error('No se reconoció el arranque SQLite.');
    source = source.replace(before, after);
  }
  // El módulo asm ya contiene el binario; su cargador asíncrono no es necesario.
  replace('initSqlJsPromise = new Promise(function (resolveModule, reject) {',
    'initSqlJsPromise = (function (resolveModule, reject) {');
  replace('}); // The end of the promise being returned',
    '})(function(){},function(error){throw error;}); // Arranque asm síncrono.');
  replace('async function kd(){Na();var a=k.setStatus;a&&(a("Running..."),await new Promise(b=>setTimeout(b,1)),setTimeout(a,1,""));',
    'function kd(){Na();if(k.setStatus)throw Error("El motor local no admite callbacks de carga.");');
  replace('(async function(){function a(c){c=ld=c.exports;',
    '(function(){function a(c){c=ld=c.exports;');
  replace('if(d)return new Promise(c=>{d(b,f=>c(a(f)))});Ua??=void 0;return function(c){return a(c.instance)}(await Wa(b))})().then(()=>kd());',
    'if(d)throw Error("El motor local no admite cargadores externos.");return a(new Aa(b));})();kd();');
  const start = source.indexOf('var Ua;async function Va(');
  const end = source.indexOf('var J,K;class Xa', start);
  if (start < 0 || end < start) throw new Error('No se reconoció el cargador SQLite.');
  source = source.slice(0, start) + source.slice(end);
  return source;
}

function programaMotor() {
  const root = path.resolve(path.dirname(require.resolve('sql.js')), '..');
  if (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version !== VERSION) {
    throw new Error('La versión del motor SQLite no coincide con el empaquetado.');
  }
  const code = transformSync(fuenteSincrona(fs.readFileSync(path.join(root, 'dist/sql-asm-memory-growth.js'), 'utf8')), {
    target: 'es2019', charset: 'utf8', minifyWhitespace: true, lineLimit: 1024
  }).code;
  const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
  return `/* sql.js ${VERSION}; bootstrap síncrono para Apps Script.\n${license} */
var HISTORY_SQL_ENGINE_;
function historySqlEngine_() {
  if (HISTORY_SQL_ENGINE_) return HISTORY_SQL_ENGINE_;
  var module;
  const performance = {now: () => Date.now()};
  const TextDecoder = globalThis.TextDecoder || class {
    decode(bytes) {
      return Utilities.newBlob(Array.from(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))).getDataAsString('UTF-8');
    }
  };
  const crypto = globalThis.crypto || {getRandomValues(bytes) {
    for (let i = 0; i < bytes.length;) {
      const digits = Utilities.getUuid().replace(/-/g, '');
      for (let j = 0; j < digits.length && i < bytes.length; j += 2) bytes[i++] = parseInt(digits.slice(j, j + 2), 16);
    }
    return bytes;
  }};
${code}
  const SQL = initSqlJs({useOldExtensionFunctions: false});
  if (!SQL || typeof SQL.Database !== 'function' || typeof SQL.then === 'function') throw new Error('No se pudo iniciar el histórico local.');
  HISTORY_SQL_ENGINE_ = SQL;
  return SQL;
}
`;
}

module.exports = {programaMotor, fuenteSincrona, VERSION, SHA256};
