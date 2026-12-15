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

function setup(t,{draft,agentResult,generationResult}){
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
 const calls=[];
 installMock(paths.ai,{editarDocumentoConversacional:async input=>{calls.push(['edit',input]);return agentResult;},generarDocumento:async(doc,draft,options)=>{calls.push(['generate',draft,options]);return generationResult;},cargarReferenciasDocumento:async()=>[]});
 delete require.cache[paths.service];
 const service=require(paths.service);
 t.after(()=>{
  for(const [filename,original] of originals){
   if(original)require.cache[filename]=original;
   else delete require.cache[filename];
  }
 });
 return {service,calls,getDraft:()=>savedDraft};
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

test('el chat conserva más de seis consultas y limita solo el contexto que recibe el modelo',async t=>{
 const conversation=Array.from({length:16},(_,i)=>({role:i%2?'assistant':'user',content:`Mensaje ${i}`}));
 const {service,getDraft,calls}=setup(t,{draft:{revision:0,formData:{},contenido:'Texto original.',contexto:'',conversacion:conversation},agentResult:{respuesta:'Sin cambios.',actualizaciones_campos:{},ediciones_texto:[]}});
 const result=await service.conversar(5,{id_usuario:8},{mensaje:'Consulta siguiente',provider:'gemini'});
 assert.equal(result.conversacion.length,18);
 assert.deepEqual(result.conversacion.slice(0,16),conversation);
 assert.equal(getDraft().conversacion.length,18);
 assert.equal(calls[0][0],'edit');
 assert.equal(calls[0][1].historial.length,12);
 const validation=require('../model/Documento').autoguardar.safeParse({revisionEsperada:0,conversacion:result.conversacion});
 assert.equal(validation.success,true);
 const undone=await service.deshacerConversacion(5,{id_usuario:8});
 assert.equal(undone.conversacion.length,19);
});

test('la primera consulta redacta en un documento vacío y las siguientes editan el mismo borrador',async t=>{
 const controller=new AbortController();
 const {service,getDraft,calls}=setup(t,{draft:{revision:0,formData:{},contenido:'<p></p>',contexto:'',conversacion:[]},generationResult:{text:'Solicitud de mesas.',provider:'openai',usageLogged:true},agentResult:{respuesta:'Actualicé la cantidad.',actualizaciones_campos:{},ediciones_texto:[{buscar:'mesas',reemplazar:'10 mesas'}]}});
 const result=await service.conversar(5,{id_usuario:8},{mensaje:'Redacta una solicitud de mesas',provider:'openai',signal:controller.signal});
 assert.equal(result.contenido,'Solicitud de mesas.');
 assert.equal(result.conversacion.length,2);
 assert.equal(calls[0][0],'generate');
 assert.equal(calls[0][1].contexto,'Redacta una solicitud de mesas');
 assert.equal(calls[0][2].signal,controller.signal);
 const next=await service.conversar(5,{id_usuario:8},{mensaje:'Que sean 10 mesas',provider:'openai'});
 assert.equal(next.contenido,'Solicitud de 10 mesas.');
 assert.equal(calls[1][0],'edit');
 assert.equal(getDraft().conversacion.length,4);
});
