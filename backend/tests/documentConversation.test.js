const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');

const paths={
 documents:require.resolve('../repository/DocumentoRepository'),
 versions:require.resolve('../repository/VersionRepository'),
 templates:require.resolve('../repository/PlantillaRepository'),
 files:require.resolve('../repository/ArchivoRepository'),
 storage:require.resolve('../service/AlmacenamientoService'),
 database:require.resolve('../config/db'),
 ai:require.resolve('../service/AIService'),
 service:require.resolve('../service/DocumentoService'),
};

function installMock(filename,exports){
 const mocked=new Module(filename);
 mocked.filename=filename;
 mocked.loaded=true;
 mocked.exports=exports;
 require.cache[filename]=mocked;
}

function setup(t,{draft,agentResult}){
 const originals=new Map(Object.values(paths).map(filename=>[filename,require.cache[filename]]));
 let savedDraft=draft;
 const documents={
  async buscar(){return {id_documento:5,id_usuario:8,estado:'borrador',clave_blob_borrador:'draft.json',clave_blob_guardado:null,tiene_cambios_pendientes:true};},
  async actualizarBorrador(_id,key){this.key=key;},
 };
 const storage={
  async leerJSON(){return savedDraft;},
  async guardarJSON(_name,_key,value){savedDraft=value;},
 };
 installMock(paths.documents,documents);
 installMock(paths.versions,{});
 installMock(paths.templates,{});
 installMock(paths.files,{});
 installMock(paths.storage,storage);
 installMock(paths.database,{transaction:callback=>callback({})});
 installMock(paths.ai,{editarDocumentoConversacional:async()=>agentResult});
 delete require.cache[paths.service];
 const service=require(paths.service);
 t.after(()=>{
  for(const [filename,original] of originals){
   if(original)require.cache[filename]=original;
   else delete require.cache[filename];
  }
 });
 return {service,getDraft:()=>savedDraft};
}

test('el chat cambia solo valores autorizados y conserva snapshots para deshacer',async t=>{
 const draft={
  revision:2,
  formData:{nombre:'Ana'},
  contenido:'Documento protegido',
  contexto:'',
  conversacion:[],
  historialEdicion:[],
  plantillaSnapshot:{estructura:{
   modo:'campos',
   campos:[{clave:'nombre',etiqueta:'Nombre',tipo:'texto',obligatorio:true,longitud_maxima:80}],
  }},
 };
 const {service,getDraft}=setup(t,{draft,agentResult:{
  respuesta:'Actualicé el nombre.',
  actualizaciones_campos:{nombre:'Ana Pérez'},
  ediciones_texto:[],
  provider:'gemini',
  model:'test-model',
  usageLogged:true,
 }});

 const result=await service.conversar(5,{id_usuario:8},{mensaje:'Cambia el nombre a Ana Pérez',provider:'gemini'});
 assert.deepEqual(result.formData,{nombre:'Ana Pérez'});
 assert.equal(result.contenido,'Documento protegido');
 assert.equal(getDraft().historialEdicion.length,1);
 assert.equal(result.undoAvailable,true);

 const undone=await service.deshacerConversacion(5,{id_usuario:8});
 assert.deepEqual(undone.formData,{nombre:'Ana'});
 assert.equal(undone.contenido,'Documento protegido');
 assert.equal(undone.undoAvailable,false);
 assert.equal(getDraft().revision,4);
});

test('el chat aplica reemplazos exactos en texto editable sin sustituir el resto',async t=>{
 const draft={
  revision:0,
  formData:{},
  contenido:'Primer párrafo. Segundo párrafo.',
  contexto:'',
  conversacion:[],
  plantillaSnapshot:null,
 };
 const {service}=setup(t,{draft,agentResult:{
  respuesta:'Reemplacé la frase solicitada.',
  actualizaciones_campos:{},
  ediciones_texto:[{buscar:'Segundo párrafo.',reemplazar:'Segundo apartado revisado.'}],
  provider:'openai',
  model:'test-model',
  usageLogged:true,
 }});

 const result=await service.conversar(5,{id_usuario:8},{mensaje:'Reescribe el segundo párrafo',provider:'openai'});
 assert.equal(result.contenido,'Primer párrafo. Segundo apartado revisado.');
 assert.equal(result.provider,'openai');
});
