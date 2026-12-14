'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../admin-formats.js'),'utf8');
let sequence=0;
const c=vm.createContext({URL,Uint8Array,window:{crypto:{randomUUID:()=>String(++sequence).padStart(32,'0')}}});
vm.runInContext(source.slice(source.indexOf(' const CACHE_PREFIX='),source.indexOf(" const button=document.getElementById")),c);
const plain=value=>JSON.parse(JSON.stringify(value));
test('format fields require a bounded name and an absolute HTTP or HTTPS URL',()=>{
 assert.match(c.fieldsError('','https://example.com'),/nombre/);
 assert.match(c.fieldsError(' '.repeat(4),'https://example.com'),/nombre/);
 assert.match(c.fieldsError('x'.repeat(151),'https://example.com'),/150/);
 assert.match(c.fieldsError('Formato',''),/enlace/);
 assert.equal(c.fieldsError('x'.repeat(150),'https://example.com/formato?name=O\'Brien'), '');
 assert.equal(c.validUrl('http://example.com:8080/a?b=2#c'),true);
 assert.equal(c.validUrl('https://example.com/'+ 'a'.repeat(2028)),true);
 assert.equal(c.validUrl('https://example.com/'+ 'a'.repeat(2029)),false);
});
test('unsafe schemes, credentials and malformed links cannot be rendered',()=>{
 for(const value of ['javascript:alert(1)','data:text/html,test','//example.com','ftp://example.com','https://user:password@example.com/a','https://example.com/a b','https://example.com/a\\b','https://example.com/<a>','https://example.com/"a"','https://example.com/`a`','https://example.com/\n'])assert.equal(c.validUrl(value),false,value);
 assert.throws(()=>c.catalogFrom({formats:[{id:'FMT-id',name:'Formato',url:'javascript:alert(1)',updatedAt:'v1'}]}),/incompleta/);
});
test('confirmed catalog is a public-field projection and never caches credentials',()=>{
 const result=c.catalogFrom({token:'secret',apiKey:'secret',formats:[{id:'FMT-id',name:'Formato',url:'https://example.com/a',createdAt:'first',updatedAt:'v2',token:'secret',privateField:'hidden'}],updatedAt:'catalog-date'});
 assert.deepEqual(plain(result),{formats:[{id:'FMT-id',name:'Formato',url:'https://example.com/a',createdAt:'first',updatedAt:'v2'}],updatedAt:'catalog-date'});
 assert.throws(()=>c.catalogFrom({ok:true}),/confirmó/);
 assert.throws(()=>c.catalogFrom({formats:[...result.formats,...result.formats]}),/incompleta/);
});
test('a retry keeps its operation ID while a changed payload or revision gets a new one',()=>{
 const body={id:'FMT-123',name:'Formato',url:'https://example.com/a',baseRevision:''};
 const first=c.operationFor(null,'save',body);
 assert.equal(c.operationFor(first,'save',{...body}).operationId,first.operationId);
 assert.notEqual(c.operationFor(first,'save',{...body,name:'Otro'}).operationId,first.operationId);
 assert.notEqual(c.operationFor(first,'save',{...body,baseRevision:'newer'}).operationId,first.operationId);
 const deletion=c.operationFor(null,'delete',{id:body.id,baseRevision:'v2'});
 assert.equal(c.operationFor(deletion,'delete',{id:body.id,baseRevision:'v2'}).operationId,deletion.operationId);
 assert.notEqual(c.operationFor(deletion,'delete',{id:body.id,baseRevision:'v3'}).operationId,deletion.operationId);
 assert.match(c.newId('FMT-'),/^FMT-[-a-zA-Z0-9]{12,90}$/);
 assert.match(first.operationId,/^FMTOP-[-a-zA-Z0-9]{12,90}$/);
});
