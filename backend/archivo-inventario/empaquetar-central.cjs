const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {programaMotor} = require('./motor-sincrono.cjs');

function archivosCentrales() {
  const root = path.resolve(__dirname, '../apps-script');
  const files = new Map();
  for (const name of ['Code.gs','OperacionHistorial.gs','Historial.gs','appsscript.json']) {
    files.set(name,fs.readFileSync(path.join(root,name),'utf8'));
  }
  files.set('MotorHistorial.gs',programaMotor());
  files.set('Instrucciones.txt',fs.readFileSync(path.join(__dirname,'README.md'),'utf8'));
  return files;
}

function empaquetarCentral() {
  const files = archivosCentrales();
  fs.writeFileSync(path.resolve(__dirname,'../apps-script/MotorHistorial.gs'),files.get('MotorHistorial.gs'));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'sk-historial-central-'));
  try {
    for (const [name,body] of files) fs.writeFileSync(path.join(directory,name),body);
    execFileSync('python3',['-c',`import pathlib,sys,zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as archive:
 for entry in sorted(pathlib.Path(sys.argv[2]).iterdir()):
  item=zipfile.ZipInfo(entry.name)
  item.compress_type=zipfile.ZIP_DEFLATED
  archive.writestr(item,entry.read_bytes())
`,path.join(__dirname,'SK-Web-Apps-Script.zip'),directory]);
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
  return files;
}

module.exports = {archivosCentrales,empaquetarCentral};
if (require.main === module) empaquetarCentral();
