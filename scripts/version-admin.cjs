// Fija la versión de SK Web Admin en el documento publicado y en su caché offline.
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const parts=new Intl.DateTimeFormat('en-GB',{
 timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
}).formatToParts(new Date());
const {year,month,day,hour,minute,second}=Object.fromEntries(parts.map(part=>[part.type,part.value]));
const visible=day+'/'+month+'/'+year+' · '+hour+':'+minute;
const iso=year+'-'+month+'-'+day+'T'+hour+':'+minute+':'+second+'-05:00';
const version=year+month+day+'-'+hour+minute+second;
function replacement(file,pattern,value){
 const target=path.join(root,file),source=fs.readFileSync(target,'utf8');
 if(!pattern.test(source))throw new Error('Falta el marcador de versión en '+file);
 return [target,source.replace(pattern,value)];
}
const files=[
 replacement('index.html',/(<div class="appVersionStamp">V\. <time )datetime="[^"]+">[^<]+/, '$1datetime="'+iso+'">'+visible),
 replacement('sw.js',/^const VERSION='[^']+';/,"const VERSION='"+version+"';")
];
for(const [file,value] of files)fs.writeFileSync(file,value);
console.log('V. '+visible+' (Bogotá)');
