const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');

const archivosPath=require.resolve('../repository/ArchivoRepository');
const storagePath=require.resolve('../service/AlmacenamientoService');
function mockModule(filename,exports){
 const mocked=new Module(filename);
 mocked.filename=filename;
 mocked.loaded=true;
 mocked.exports=exports;
 require.cache[filename]=mocked;
}

test('rechaza la generación cuando la plantilla guardada no tiene contenido',async()=>{
 const Gemini=require('../service/GeminiService');

 await assert.rejects(
  Gemini.generarDocumento({nombre:'Plantilla vacía'},{plantillaSnapshot:{id_plantilla:1,estructura:{campos:[],contenido_base:'',instrucciones_ia:''}}}),
  error=>error.code==='INVALID_TEMPLATE_CONTENT'
 );
});

test('no omite en silencio el archivo original cuando no se recupera',async t=>{
 mockModule(archivosPath,{
  async listarPlantilla(){return [{descripcion:'Archivo original de la plantilla',nombre:'origen.docx',tipo_mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',tamano_bytes:10,clave_blob:'referencia.docx'}];},
  async listarDocumento(){return [];}
 });
 mockModule(storagePath,{async leerReferencia(){return null;}});
 delete require.cache[require.resolve('../service/GeminiService')];
 const Gemini=require('../service/GeminiService');
 t.after(()=>{
  delete require.cache[archivosPath];
  delete require.cache[storagePath];
  delete require.cache[require.resolve('../service/GeminiService')];
 });

 await assert.rejects(
  Gemini.generarDocumento(
   {id_documento:1,nombre:'Contrato'},
   {plantillaSnapshot:{id_plantilla:2,estructura:{campos:[],contenido_base:'Texto de plantilla válido',instrucciones_ia:'No inventes datos.'}},formData:{}}
  ),
  error=>error.code==='REFERENCE_FILE_MISSING'
 );
});
