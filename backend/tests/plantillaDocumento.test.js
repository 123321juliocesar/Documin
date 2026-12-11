const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');

const docsPath=require.resolve('../repository/DocumentoRepository');
const versionsPath=require.resolve('../repository/VersionRepository');
const templatesPath=require.resolve('../repository/PlantillaRepository');
const filesPath=require.resolve('../repository/ArchivoRepository');
const storagePath=require.resolve('../service/AlmacenamientoService');
const dbPath=require.resolve('../config/db');

const estructura={campos:[{clave:'nombre',etiqueta:'Nombre',tipo:'texto',obligatorio:true}],contenido_base:'CONTRATO DE ARRENDAMIENTO\\nEntre las partes...'};
let contenidoGuardado;
const docs={
 async crear(data){return {id_documento:5,...data};},
 async borrarFisico(){}
};
const templates={async buscar(){return {id_plantilla:2,estado:'activa',revision:1,nombre:'Contrato',clave_blob:'plantilla.json'};}};
const files={};
const storage={
 async leerJSONReferencia(){return estructura;},
 async guardarJSON(nombre,clave,contenido){contenidoGuardado=contenido;}
};
function mockModule(filename,exports){
 const mocked=new Module(filename);
 mocked.filename=filename;
 mocked.loaded=true;
 mocked.exports=exports;
 require.cache[filename]=mocked;
}

mockModule(docsPath,docs);
mockModule(versionsPath,{});
mockModule(templatesPath,templates);
mockModule(filesPath,files);
mockModule(storagePath,storage);
mockModule(dbPath,{});
const Service=require('../service/DocumentoService');

test('inicia un borrador con el contenido base de su plantilla',async t=>{
 contenidoGuardado=null;
 t.after(()=>{
  for(const filename of [docsPath,versionsPath,templatesPath,filesPath,storagePath,dbPath,require.resolve('../service/DocumentoService')])delete require.cache[filename];
 });

 const documento=await Service.crear({id_plantilla:2,nombre:'Contrato nuevo'},{id_usuario:8});
 assert.equal(documento.contenido.contenido,estructura.contenido_base);
 assert.equal(documento.contenido.contenidoBaseAplicado,true);
 assert.equal(contenidoGuardado.contenido,estructura.contenido_base);
 assert.deepEqual(documento.contenido.formData,{});
});

test('exporta el texto generado a Word aunque no se pueda leer la plantilla',async t=>{
 const dependencies=[
  [docsPath,docs],
  [versionsPath,{}],
  [templatesPath,templates],
  [filesPath,files],
  [storagePath,storage],
  [dbPath,{}]
 ];
 for(const [filename,exports] of dependencies)mockModule(filename,exports);
 docs.buscar=async()=>({id_documento:5,id_usuario:8,nombre:'Contrato',clave_blob_guardado:'documento.json'});
 files.listarPlantilla=async()=>[{
  descripcion:'Archivo original de la plantilla',
  nombre:'plantilla.docx',
  tipo_mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  clave_blob:'plantilla.docx'
 }];
 storage.leerJSON=async()=>({
  contenido:'Texto generado que debe descargarse.',
  formData:{},
  plantillaSnapshot:{id_plantilla:2,estructura:{campos:[]}}
 });
 storage.leerReferencia=async()=>{throw Object.assign(new Error('falló lectura'),{code:'STORAGE_READ_FAILED'});};
 delete require.cache[require.resolve('../service/DocumentoService')];
 const DocumentoService=require('../service/DocumentoService');
 t.after(()=>{
  for(const [filename] of dependencies)delete require.cache[filename];
  delete require.cache[require.resolve('../service/DocumentoService')];
 });
 const resultado=await DocumentoService.exportar(5,'docx',null,{id_usuario:8});
 const mammoth=require('mammoth');
 const extraido=await mammoth.extractRawText({buffer:resultado.bytes});

 assert.equal(resultado.extension,'docx');
 assert.match(extraido.value,/Texto generado que debe descargarse\./);
});
