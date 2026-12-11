const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');

const docsPath=require.resolve('../repository/DocumentoRepository');
const versionsPath=require.resolve('../repository/VersionRepository');
const templatesPath=require.resolve('../repository/PlantillaRepository');
const filesPath=require.resolve('../repository/ArchivoRepository');
const storagePath=require.resolve('../service/AlmacenamientoService');
const dbPath=require.resolve('../config/db');

let doc={id_documento:9,id_usuario:3,estado:'archivado',clave_blob_borrador:'draft.json',clave_blob_guardado:'saved.json'};
const calls=[];
let failStorage=false;
const docs={
 async buscar(){return doc;},
 async borrarFisico(id,db){calls.push(['delete-document',id,db]);}
};
const versions={
 async listar(){return [{clave_blob:'version.json'}];},
 async eliminarPorDocumento(id,db){calls.push(['delete-versions',id,db]);}
};
const templates={};
const files={
 async listarDocumento(){return [{clave_blob:'reference.pdf'}];},
 async eliminarPorDocumento(id,db){calls.push(['delete-files',id,db]);}
};
const storage={
 async eliminar(store,key){calls.push(['delete-storage',store,key]);if(failStorage)throw new Error('storage unavailable');},
 async eliminarReferencia(store,key){calls.push(['delete-reference',store,key]);}
};
function mockModule(filename,exports){
 const mocked=new Module(filename);
 mocked.filename=filename;
 mocked.loaded=true;
 mocked.exports=exports;
 require.cache[filename]=mocked;
}

mockModule(docsPath,docs);
mockModule(versionsPath,versions);
mockModule(templatesPath,templates);
mockModule(filesPath,files);
mockModule(storagePath,storage);
mockModule(dbPath,{transaction:fn=>fn({transaction:true})});
const Service=require('../service/DocumentoService');

test('elimina el documento archivado del propietario y limpia sus relaciones y archivos',async t=>{
 calls.length=0;
 doc={id_documento:9,id_usuario:3,estado:'archivado',clave_blob_borrador:'draft.json',clave_blob_guardado:'saved.json'};
 t.after(()=>{
  for(const filename of [docsPath,versionsPath,templatesPath,filesPath,storagePath,dbPath,require.resolve('../service/DocumentoService')])delete require.cache[filename];
 });

 assert.deepEqual(await Service.eliminarArchivado('9',{id_usuario:3}),{ok:true});
 assert.deepEqual(calls.filter(call=>call[0].startsWith('delete-')).map(call=>call.slice(0,3)),[
  ['delete-versions',9,{transaction:true}],
  ['delete-files',9,{transaction:true}],
  ['delete-document',9,{transaction:true}],
  ['delete-storage','documentos','draft.json'],
  ['delete-storage','documentos','saved.json'],
  ['delete-storage','documentos','version.json'],
  ['delete-reference','referencias',{clave_blob:'reference.pdf'}]
 ]);
});

test('rechaza eliminar documentos activos y documentos ajenos',async()=>{
 calls.length=0;
 failStorage=false;
 doc={id_documento:9,id_usuario:3,estado:'guardado'};
 await assert.rejects(Service.eliminarArchivado(9,{id_usuario:3}),error=>error.code==='DOCUMENT_NOT_ARCHIVED');
 doc={id_documento:9,id_usuario:4,estado:'archivado'};
 await assert.rejects(Service.eliminarArchivado(9,{id_usuario:3}),error=>error.code==='FORBIDDEN');
 assert.deepEqual(calls,[]);
});

test('indica cuando se eliminó el documento pero falló la limpieza de archivos',async()=>{
 failStorage=true;
 doc={id_documento:9,id_usuario:3,estado:'archivado',clave_blob_borrador:'draft.json'};
 try{
  await assert.rejects(Service.eliminarArchivado(9,{id_usuario:3}),error=>error.code==='DOCUMENT_DELETED_STORAGE_CLEANUP_FAILED');
 }finally{
  failStorage=false;
 }
});
