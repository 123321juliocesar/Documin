const {transaction}=require('../config/db');
const Documentos=require('../repository/DocumentoRepository');
const Versiones=require('../repository/VersionRepository');
const Plantillas=require('../repository/PlantillaRepository');
const Archivos=require('../repository/ArchivoRepository');
const Storage=require('./AlmacenamientoService');
const PlantillaService=require('./PlantillaService');
const {assertId,nuevaClave}=require('../utils/helpers');
const HttpError=require('../utils/HttpError');
const {validarValores,camposPendientes}=require('./PlantillaCamposService');
const WordEdicion=require('./WordEdicionService');

function escaparTextoHtml(value){
 return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function aplicarEdicionTexto(contenido,edicion){
 const actual=String(contenido||'');
 const esHtml=/<[a-z][^>]*>/i.test(actual);
 const buscar=esHtml?escaparTextoHtml(edicion.buscar):edicion.buscar;
 const reemplazar=esHtml?escaparTextoHtml(edicion.reemplazar):edicion.reemplazar;
 let coincidencias=0;
 const actualizado=esHtml
  ?actual.replace(/>([^<>]*)</g,(fragmento,texto)=>{
   const cantidad=texto.split(buscar).length-1;
   if(!cantidad)return fragmento;
   coincidencias+=cantidad;
   return `>${texto.split(buscar).join(reemplazar)}<`;
  })
  :actual.split(buscar).reduce((result,part,index,array)=>{
   if(index>0)coincidencias++;
   return result+part+(index<array.length-1?reemplazar:'');
  },'');
 if(coincidencias!==1){
  throw new HttpError(422,coincidencias?'El texto elegido aparece varias veces; indica una frase más específica':'No se encontró el texto que el agente intentó modificar. Revisa el borrador e inténtalo de nuevo.',coincidencias?'DOCUMENT_EDIT_TARGET_AMBIGUOUS':'DOCUMENT_EDIT_TARGET_NOT_FOUND');
 }
 return actualizado;
}

async function verificarPropiedad(id,usuario,{bloquear=false,db}={}){
 const doc=await Documentos.buscar(assertId(id),db, {bloquear});
 if(!doc)throw new HttpError(404,'Documento no encontrado');
 if(Number(doc.id_usuario)!==Number(usuario.id_usuario))throw new HttpError(403,'No tienes acceso a este documento','FORBIDDEN');
 return doc;
}
async function listar(usuario,estado){
 if(estado&&!['borrador','guardado','archivado'].includes(estado))throw new HttpError(400,'Estado inválido');
 return Documentos.listar(usuario.id_usuario,estado);
}
async function crear(data,usuario){
 let plantillaSnapshot=null;
 if(data.id_plantilla){
  const p=await Plantillas.buscar(data.id_plantilla);
  if(!p||p.estado!=='activa')throw new HttpError(400,'Plantilla no disponible');
  let estructura=PlantillaService.validarContenido(await Storage.leerJSONReferencia('plantillas',p.secure_url||p.clave_blob,p));
  const archivosPlantilla=typeof Archivos.listarPlantilla==='function'?await Archivos.listarPlantilla(p.id_plantilla):[];
  const original=archivosPlantilla.find(item=>item.descripcion==='Archivo editable de la plantilla')||archivosPlantilla.find(item=>item.descripcion==='Archivo original de la plantilla');
  if(original&&estructura.modo!=='campos')estructura={...estructura,modo:'campos',campos:[],analisis_confirmado:false};
  if(estructura.modo==='campos'&&!original)throw new HttpError(503,'No está disponible el archivo original de la plantilla','TEMPLATE_FILE_MISSING');
  plantillaSnapshot={
   id_plantilla:p.id_plantilla,
   revision:p.revision,
   nombre:p.nombre,
   ...(original?{archivoOriginalId:original.id_archivo,nombreArchivoOriginal:original.nombre,mimeArchivoOriginal:original.tipo_mime}:{}),
   estructura,
  };
 }
 if(plantillaSnapshot?.estructura?.modo==='campos'&&!plantillaSnapshot.estructura.campos?.length){
  const {original,buffer}=await archivoOriginalPlantilla(plantillaSnapshot);
  const campos=await require('./PreparacionPlantillaService').preparar({buffer,mimeType:original.tipo_mime,nombre:original.nombre});
  if(campos.length)plantillaSnapshot={...plantillaSnapshot,estructura:{...plantillaSnapshot.estructura,campos,analisis_confirmado:true}};
 }
 const clave=nuevaClave(`borradores/${usuario.id_usuario}`);
 const doc=await Documentos.crear({...data,id_usuario:usuario.id_usuario,clave_blob_borrador:clave});
 const contenidoBase=typeof plantillaSnapshot?.estructura?.contenido_base==='string'?plantillaSnapshot.estructura.contenido_base:'';
 const contenido={revision:0,formData:{},contexto:'',contenido:contenidoBase,contenidoBaseAplicado:Boolean(contenidoBase),plantillaSnapshot};
 try{await Storage.guardarJSON('documentos',clave,contenido);}
 catch(e){await Documentos.borrarFisico(doc.id_documento).catch(()=>{});throw e;}
 return {...doc,contenido};
}
async function obtener(id,usuario){
 const doc=await verificarPropiedad(id,usuario);
 const clave=doc.tiene_cambios_pendientes||!doc.clave_blob_guardado?doc.clave_blob_borrador:doc.clave_blob_guardado;
 const contenido=clave?await Storage.leerJSON('documentos',clave):null;
 if(clave&&!contenido)throw new HttpError(503,'No se encuentra el contenido del documento','BLOB_MISSING');
 return {...doc,contenido};
}
async function autoguardar(id,usuario,data){
 return transaction(async db=>{
  const doc=await verificarPropiedad(id,usuario,{bloquear:true,db});
  if(doc.estado==='archivado')throw new HttpError(409,'Primero restaura el documento archivado','ARCHIVED');
  let borrador=doc.clave_blob_borrador?await Storage.leerJSON('documentos',doc.clave_blob_borrador):null;
  if(!borrador&&doc.clave_blob_guardado)borrador=await Storage.leerJSON('documentos',doc.clave_blob_guardado);
  if(!borrador)throw new HttpError(503,'No existe el borrador','BLOB_MISSING');
  if(data.revisionEsperada!==undefined&&data.revisionEsperada!==borrador.revision){
   throw new HttpError(409,'El borrador cambió; recarga para evitar sobrescribir contenido','REVISION_CONFLICT',{revisionActual:borrador.revision});
  }
  const manualEdits=data.manualEdits===undefined?(borrador.manualEdits||[]):WordEdicion.validate(data.manualEdits);
  const snapshot=data.plantillaSnapshot||borrador.plantillaSnapshot;
  const manualChanged=data.manualEdits!==undefined&&JSON.stringify(manualEdits)!==JSON.stringify(borrador.manualEdits||[]);
  if(!manualChanged)WordEdicion.assertFieldChanges(borrador,data.formData||{},snapshot?.estructura?.campos||[]);
  const fieldsChanged=(snapshot?.estructura?.campos||[]).some(field=>String(data.formData?.[field.clave]??'')!==String(borrador.formData?.[field.clave]??''));
  if((manualChanged||fieldsChanged)&&manualEdits.length){
   if(snapshot?.mimeArchivoOriginal!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document')throw new HttpError(400,'La edición directa de la hoja requiere un archivo Word DOCX.','WORD_EDITOR_NOT_AVAILABLE');
   const {original,buffer}=await archivoOriginalPlantilla(snapshot);
   try{
   await require('./ExportacionService').renderizarPlantillaOriginal({source:buffer,mimeType:original.tipo_mime,fields:snapshot.estructura.campos||[],values:data.formData||{},manualEdits,allowPending:true});
   }catch(error){
    if(fieldsChanged&&error.code==='MANUAL_EDIT_TARGET_CHANGED')throw new HttpError(409,'El cambio del campo coincide con una edición manual. Corrígelo directamente en la hoja para conservar tu texto.','MANUAL_FIELD_CONFLICT');
    throw error;
   }
  }
  const clave=doc.clave_blob_borrador||nuevaClave(`borradores/${usuario.id_usuario}`);
  const nuevo={...borrador,manualEdits,...(data.plantillaSnapshot?{plantillaSnapshot:data.plantillaSnapshot}:{}),formData:data.formData,contenido:data.contenido,contexto:data.contexto,...(Array.isArray(data.conversacion)?{conversacion:data.conversacion}:{}),historialEdicion:Array.isArray(data.historialEdicion)?data.historialEdicion:[],contenidoBaseAplicado:true,revision:(borrador.revision||0)+1};
  await Storage.guardarJSON('documentos',clave,nuevo);
  await Documentos.actualizarBorrador(doc.id_documento,clave,db);
  return {id_documento:doc.id_documento,revision:nuevo.revision,fecha_autoguardado:new Date().toISOString(),tiene_cambios_pendientes:true};
 });
}
async function guardar(id,usuario){
 let nuevaClaveVersion;
 try{
  return await transaction(async db=>{
   const doc=await verificarPropiedad(id,usuario,{bloquear:true,db});
   if(doc.estado==='archivado')throw new HttpError(409,'Documento archivado');
   const borrador=doc.clave_blob_borrador?await Storage.leerJSON('documentos',doc.clave_blob_borrador):null;
   if(!borrador)throw new HttpError(409,'No existe un borrador para guardar');
   if(!doc.tiene_cambios_pendientes && doc.clave_blob_guardado)throw new HttpError(409,'No hay cambios pendientes','NO_CHANGES');
   const numero_version=await Versiones.siguienteNumero(doc.id_documento,db);
   nuevaClaveVersion=nuevaClave(`documentos/${doc.id_documento}/versiones`);
   await Storage.guardarJSON('documentos',nuevaClaveVersion,{...borrador,versionGuardada:numero_version});
   await Versiones.crear({id_documento:doc.id_documento,id_usuario_editor:usuario.id_usuario,numero_version,clave_blob:nuevaClaveVersion},db);
   await Documentos.confirmarGuardado(doc.id_documento,nuevaClaveVersion,db);
   return {id_documento:doc.id_documento,numero_version,estado:'guardado'};
  });
 }catch(e){if(nuevaClaveVersion)await Storage.eliminar('documentos',nuevaClaveVersion).catch(()=>{});throw e;}
}
async function editarMetadatos(id,usuario,data){await verificarPropiedad(id,usuario);return Documentos.editar(assertId(id),data);}
async function archivar(id,usuario){await verificarPropiedad(id,usuario);return Documentos.editar(assertId(id),{estado:'archivado'});}
async function desarchivar(id,usuario){await verificarPropiedad(id,usuario);await Documentos.restaurar(assertId(id));return Documentos.buscar(assertId(id));}
async function eliminarArchivado(id,usuario){
 const eliminado=await transaction(async db=>{
  const doc=await verificarPropiedad(id,usuario,{bloquear:true,db});
  if(doc.estado!=='archivado')throw new HttpError(409,'Solo se pueden eliminar definitivamente documentos archivados','DOCUMENT_NOT_ARCHIVED');
  const versiones=await Versiones.listar(doc.id_documento,db);
  const archivos=await Archivos.listarDocumento(doc.id_documento,db);
  await Versiones.eliminarPorDocumento(doc.id_documento,db);
  await Archivos.eliminarPorDocumento(doc.id_documento,db);
  await Documentos.borrarFisico(doc.id_documento,db);
  return {doc,versiones,archivos};
 });
 const limpiezas=[
  ...(eliminado.doc.clave_blob_borrador?[Storage.eliminar('documentos',eliminado.doc.clave_blob_borrador)]:[]),
  ...(eliminado.doc.clave_blob_guardado?[Storage.eliminar('documentos',eliminado.doc.clave_blob_guardado)]:[]),
  ...eliminado.versiones.map(version=>Storage.eliminar('documentos',version.clave_blob)),
  ...eliminado.archivos.map(archivo=>Storage.eliminarReferencia('referencias',archivo))
 ];
 const resultados=await Promise.allSettled(limpiezas);
 const errores=resultados.filter(resultado=>resultado.status==='rejected').map(resultado=>resultado.reason);
 if(errores.length){
  const error=new AggregateError(errores,'El documento se eliminó, pero no se pudieron limpiar todos sus archivos');
  error.code='DOCUMENT_DELETED_STORAGE_CLEANUP_FAILED';
  throw error;
 }
 return {ok:true};
}
async function listarVersiones(id,usuario){await verificarPropiedad(id,usuario);return Versiones.listar(assertId(id));}
async function obtenerVersion(id,numero,usuario){
 await verificarPropiedad(id,usuario);
 const version=await Versiones.buscar(assertId(id),assertId(numero,'numero_version'));
 if(!version)throw new HttpError(404,'Versión no encontrada');
 const contenido=await Storage.leerJSON('documentos',version.clave_blob);
 if(!contenido)throw new HttpError(503,'Archivo de versión no disponible');
 return {...version,contenido};
}
async function restaurarVersion(id,numero,usuario){
 const v=await obtenerVersion(id,numero,usuario);
 const doc=await verificarPropiedad(id,usuario);
 if(doc.estado==='archivado')throw new HttpError(409,'Primero restaura el documento');
 const original=await obtener(id,usuario);
 const revisionEsperada=original.contenido?.revision;
 return autoguardar(id,usuario,{formData:v.contenido.formData||{},contenido:v.contenido.contenido||'',contexto:v.contenido.contexto||'',manualEdits:v.contenido.manualEdits||[],...(v.contenido.plantillaSnapshot?{plantillaSnapshot:v.contenido.plantillaSnapshot}:{}),revisionEsperada});
}
async function prepararBorradorParaRellenar(documento,draft,usuario,{provider,requestId}={}){
 let snapshot=draft.plantillaSnapshot;
 if(snapshot?.estructura&&snapshot.estructura.modo!=='campos'&&(snapshot.archivoOriginalId||snapshot.mimeArchivoOriginal))snapshot={...snapshot,estructura:{...snapshot.estructura,modo:'campos',campos:[],analisis_confirmado:false}};
 if(snapshot?.estructura?.modo!=='campos'||snapshot.estructura.campos?.length)return draft;
 const {original,buffer}=await archivoOriginalPlantilla(snapshot);
 const source=draft.manualEdits?.length?WordEdicion.apply(buffer,draft.manualEdits):buffer;
 const campos=await require('./PreparacionPlantillaService').preparar({buffer:source,mimeType:original.tipo_mime,nombre:original.nombre,provider,userId:usuario.id_usuario,userRole:usuario.rol,requestId,allowAI:true});
 if(!campos.length)throw new HttpError(422,'Indica los espacios de la plantilla que deseas rellenar; el documento original se conserva sin cambios.','TEMPLATE_FIELDS_REQUIRED');
 return {...draft,plantillaSnapshot:{...snapshot,estructura:{...snapshot.estructura,campos,analisis_confirmado:true}}};
}
async function wordSinCampos(draft){
 const snapshot=draft.plantillaSnapshot;
 if(!snapshot||snapshot.estructura?.campos?.length)return null;
 if(snapshot.mimeArchivoOriginal&&snapshot.mimeArchivoOriginal!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document')return null;
 const {original,buffer}=await archivoOriginalPlantilla(snapshot);
 if(original.tipo_mime!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document')return null;
 return {source:buffer,draft:{...draft,plantillaSnapshot:{...snapshot,mimeArchivoOriginal:original.tipo_mime,estructura:{...snapshot.estructura,modo:'campos',campos:[]}}}};
}
async function generarConIA(id,usuario,{provider,requestId,signal}={}){
 const original=await obtener(id,usuario);
 if(original.estado==='archivado')throw new HttpError(409,'Documento archivado');
 let draft=original.contenido;
 if(!draft)throw new HttpError(409,'Falta el contenido del documento');
 if(await wordSinCampos(draft)){
  const mensaje=[original.descripcion,draft.contexto].filter(Boolean).join('\n\n').trim();
  if(!mensaje)throw new HttpError(400,'Indica los datos con los que quieres rellenar los espacios de la plantilla.','EMPTY_GENERATION_CONTENT');
  return conversar(id,usuario,{mensaje,provider,requestId,signal,operation:'field_generation'});
 }
 draft=await prepararBorradorParaRellenar(original,draft,usuario,{provider,requestId});
 const AI=require('./AIService');
 const estructura=draft.plantillaSnapshot?.estructura;
 if(estructura?.modo==='campos'){
  const fields=estructura.campos||[];
  const values=validarValores(fields,draft.formData||{});
  const contexto=[original.descripcion,draft.contexto].filter(Boolean).join('\n\n').slice(0,20000);
  const referenceParts=await AI.cargarReferenciasDocumento(original.id_documento,{signal});
  const generated=await AI.generarValoresPlantilla({
   fields,
   currentValues:values,
   context:contexto,
   provider,
   userId:usuario.id_usuario,
   userRole:usuario.rol,
   requestId,
   documentId:original.id_documento,
   referenceParts,
  });
  WordEdicion.assertFieldChanges(draft,generated.values,fields);
  const formData={...values,...generated.values};
  const historialEdicion=[
   ...(Array.isArray(draft.historialEdicion)?draft.historialEdicion:[]),
   {formData:draft.formData||{},contenido:draft.contenido||'',contexto:draft.contexto||'',manualEdits:draft.manualEdits||[]},
  ].slice(-5);
  const guardado=await autoguardar(id,usuario,{
   formData,
   plantillaSnapshot:draft.plantillaSnapshot,
   contexto:draft.contexto||'',
   contenido:draft.contenido||'',
   historialEdicion,
   revisionEsperada:draft.revision,
  });
  return {
   ...guardado,
   formData,
   pendingFields:camposPendientes(fields.filter(field=>!WordEdicion.isManualField(draft.manualEdits,field)),formData),
   provider:generated.provider,
   model:generated.model,
   usageLogged:generated.usageLogged,
   quota:generated.quota,
   undoAvailable:historialEdicion.length>0,
  };
 }
 // El documento puede estar guardado; autosave creará el nuevo borrador.
 const generado=await AI.generarDocumento(original,draft,{
  provider,
  userId:usuario.id_usuario,
  userRole:usuario.rol,
  requestId,
 });
 const historialEdicion=[
  ...(Array.isArray(draft.historialEdicion)?draft.historialEdicion:[]),
  {formData:draft.formData||{},contenido:draft.contenido||'',contexto:draft.contexto||'',manualEdits:draft.manualEdits||[]},
 ].slice(-5);
 const guardado=await autoguardar(id,usuario,{formData:draft.formData||{},contexto:draft.contexto||'',contenido:generado.text,historialEdicion,revisionEsperada:draft.revision});
 return {
  ...guardado,
  provider:generado.provider,
  model:generado.model,
  usageLogged:generado.usageLogged,
  quota:generado.quota,
  undoAvailable:historialEdicion.length>0,
 };
}
async function conversar(id,usuario,{mensaje,provider,requestId,signal,operation='document_conversation'}={}){
 const documento=await obtener(id,usuario);
 if(documento.estado==='archivado')throw new HttpError(409,'Documento archivado');
 let draft=documento.contenido;
 if(!draft)throw new HttpError(409,'Falta el contenido del documento');
 const directWord=await wordSinCampos(draft);
 if(directWord)draft=directWord.draft;
 if(!directWord)draft=await prepararBorradorParaRellenar(documento,draft,usuario,{provider,requestId});
 const estructura=draft.plantillaSnapshot?.estructura;
 const fields=estructura?.modo==='campos'?(estructura.campos||[]):[];
 const AI=require('./AIService');
 const conversation=Array.isArray(draft.conversacion)?draft.conversacion.slice(-200):[];
 const emptyDocument=!directWord&&estructura?.modo!=='campos'&&!fields.length&&/^(?:\s|<p>|<\/p>|<br\s*\/?>|&nbsp;)*$/i.test(draft.contenido||'');
 const referenceParts=emptyDocument?[]:await AI.cargarReferenciasDocumento(documento.id_documento,{signal});
 const generated=emptyDocument?await AI.generarDocumento(documento,{...draft,contexto:mensaje},{provider,userId:usuario.id_usuario,userRole:usuario.rol,requestId,signal}):null;
 const result=generated?{...generated,respuesta:'Preparé el borrador en el documento. Revísalo y dime qué quieres ajustar.',actualizaciones_campos:{},ediciones_texto:[]}:directWord?await require('./WordConversacionService').conversar({source:directWord.source,draft,mensaje,historial:conversation.slice(-12),provider,userId:usuario.id_usuario,userRole:usuario.rol,requestId,documentId:documento.id_documento,signal,operation,referenceParts}):await AI.editarDocumentoConversacional({
  mensaje,
  historial:conversation.slice(-12),
  provider,
  userId:usuario.id_usuario,
  userRole:usuario.rol,
  requestId,
  documentId:documento.id_documento,
  fields,
  structuredTemplate:estructura?.modo==='campos',
  currentValues:draft.formData||{},
  currentContent:draft.contenido||'',
  signal,
  referenceParts,
 });
 if(signal?.aborted)throw new HttpError(499,'Se canceló la solicitud de IA','AI_REQUEST_CANCELLED');
 WordEdicion.assertFieldChanges(draft,result.actualizaciones_campos,fields);
 if(estructura?.modo==='campos'&&result.ediciones_texto.length)throw new HttpError(502,'El agente intentó modificar texto fuera de los espacios autorizados.','UNAUTHORIZED_DOCUMENT_EDIT');
 const formData={...(draft.formData||{}),...result.actualizaciones_campos};
 if(fields.length)validarValores(fields,formData);
 const contenido=generated?generated.text:result.ediciones_texto.reduce(aplicarEdicionTexto,draft.contenido||'');
 const conversacion=[
  ...conversation,
  {role:'user',content:mensaje.trim().slice(0,4000)},
  {role:'assistant',content:result.respuesta},
 ].slice(-200);
 const historialEdicion=[
  ...(Array.isArray(draft.historialEdicion)?draft.historialEdicion:[]),
  {formData:draft.formData||{},contenido:draft.contenido||'',contexto:draft.contexto||'',manualEdits:draft.manualEdits||[]},
 ].slice(-5);
 const guardado=await autoguardar(id,usuario,{
  formData,
  plantillaSnapshot:draft.plantillaSnapshot,
  contenido,
  contexto:draft.contexto||'',
  conversacion,
  manualEdits:result.manualEdits||draft.manualEdits||[],
  historialEdicion,
  revisionEsperada:draft.revision,
 });
 return {
  ...guardado,
  respuesta:result.respuesta,
  manualEdits:result.manualEdits||draft.manualEdits||[],
  formData,
  contenido,
  conversacion,
  undoAvailable:historialEdicion.length>0,
  pendingFields:camposPendientes(fields.filter(field=>!WordEdicion.isManualField(draft.manualEdits,field)),formData),
  provider:result.provider,
  model:result.model,
  usageLogged:result.usageLogged,
  quota:result.quota,
 };
}
async function deshacerConversacion(id,usuario){
 const documento=await obtener(id,usuario);
 if(documento.estado==='archivado')throw new HttpError(409,'Documento archivado');
 const draft=documento.contenido;
 const history=Array.isArray(draft?.historialEdicion)?draft.historialEdicion:[];
 if(!history.length)throw new HttpError(409,'No hay cambios conversacionales para deshacer','NO_CONVERSATION_CHANGE_TO_UNDO');
 const previous=history[history.length-1];
 const conversacion=[
  ...(Array.isArray(draft.conversacion)?draft.conversacion:[]),
  {role:'assistant',content:'Se deshizo el último cambio aplicado.'},
 ].slice(-200);
 const guardado=await autoguardar(id,usuario,{
  formData:previous.formData||{},
  contenido:previous.contenido||'',
  contexto:previous.contexto||'',
  manualEdits:previous.manualEdits||[],
  conversacion,
  historialEdicion:history.slice(0,-1),
  revisionEsperada:draft.revision,
 });
 return {...guardado,formData:previous.formData||{},contenido:previous.contenido||'',conversacion,manualEdits:previous.manualEdits||[],undoAvailable:history.length>1};
}
async function exportar(id,formato,numero,usuario){
 const doc=await verificarPropiedad(id,usuario);
 let contenido;
 if(numero)contenido=(await obtenerVersion(id,numero,usuario)).contenido;
 else{
  if(!doc.clave_blob_guardado)throw new HttpError(409,'Guarda el documento antes de descargarlo');
  contenido=await Storage.leerJSON('documentos',doc.clave_blob_guardado);
 }
 if(!contenido)throw new HttpError(503,'No se encuentra la versión guardada');
 const Exportacion=require('./ExportacionService');
 if(contenido.plantillaSnapshot?.estructura?.modo==='campos'){
  return renderizarPlantillaEstructurada(contenido,formato);
 }
 const opciones={
  formData:contenido.formData||{},
  contexto:contenido.contexto||'',
  campos:contenido.plantillaSnapshot?.estructura?.campos||[]
 };
 if(formato==='docx'&&contenido.plantillaSnapshot?.id_plantilla){
  let referencias=[];
  try{referencias=await Archivos.listarPlantilla(contenido.plantillaSnapshot.id_plantilla);}
  catch(error){
   console.warn('No se pudieron leer las referencias de la plantilla; se exportará el documento sin ella.',{
    id_documento:doc.id_documento,
    code:error.code||'TEMPLATE_LOOKUP_FAILED'
   });
  }
  const original=referencias.find(ref=>ref.descripcion==='Archivo editable de la plantilla')||referencias.find(ref=>ref.descripcion==='Archivo original de la plantilla');
  if(original?.nombre?.toLowerCase().endsWith('.docx')){
   try{
    const buffer=await Storage.leerReferencia('referencias',original.secure_url||original.clave_blob,original);
    const zipValido=Buffer.isBuffer(buffer)&&buffer.length>=4&&buffer[0]===0x50&&buffer[1]===0x4b;
    if(zipValido&&original.tipo_mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
     opciones.plantillaDocx=buffer;
    }else{
     console.warn('La plantilla DOCX no es válida; se exportará el documento sin la plantilla.',{id_documento:doc.id_documento});
    }
   }catch(error){
    console.warn('No se pudo leer la plantilla DOCX; se exportará el documento sin la plantilla.',{
     id_documento:doc.id_documento,
     code:error.code||'TEMPLATE_READ_FAILED'
    });
   }
  }
 }
 return Exportacion.convertir(doc.nombre,contenido.contenido||'',formato,opciones);
}
async function archivoOriginalPlantilla(snapshot){
 let original=snapshot.archivoOriginalId?await Archivos.buscar(snapshot.archivoOriginalId):null;
 if(original&&Number(original.id_plantilla)!==Number(snapshot.id_plantilla))throw new HttpError(404,'Archivo original no encontrado');
 if(!original){
  const referencias=await Archivos.listarPlantilla(snapshot.id_plantilla);
  original=referencias.find(ref=>ref.descripcion==='Archivo editable de la plantilla')||referencias.find(ref=>ref.descripcion==='Archivo original de la plantilla');
 }
 if(!original)throw new HttpError(503,'No está disponible el archivo original de la plantilla','TEMPLATE_FILE_MISSING');
 const buffer=await Storage.leerReferencia('referencias',original.secure_url||original.clave_blob,original);
 if(!buffer)throw new HttpError(503,'No está disponible el archivo original de la plantilla','TEMPLATE_FILE_MISSING');
 if(Number(original.tamano_bytes)!==buffer.length)throw new HttpError(503,'El tamaño del archivo original no coincide con su registro','STORAGE_SIZE_MISMATCH');
 const {validarDocumento}=require('../middleware/subidas');
 const validacion=validarDocumento({originalname:original.nombre,buffer,size:buffer.length});
 if(validacion.tipoMime!==original.tipo_mime)throw new HttpError(503,'El tipo del archivo original no coincide con su registro','STORAGE_CONTENT_TYPE_INVALID');
 return {original,buffer};
}
async function renderizarPlantillaEstructurada(contenido,formato){
 const snapshot=contenido.plantillaSnapshot;
 const {original,buffer}=await archivoOriginalPlantilla(snapshot);
 const formatoOriginal=original.tipo_mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'?'docx':'pdf';
 if(formato!==formatoOriginal)throw new HttpError(400,`Esta plantilla debe exportarse en formato ${formatoOriginal.toUpperCase()} para conservar su diseño`,'TEMPLATE_OUTPUT_FORMAT_MISMATCH');
 const Exportacion=require('./ExportacionService');
 return Exportacion.renderizarPlantillaOriginal({
  source:buffer,
  mimeType:original.tipo_mime,
  fields:snapshot.estructura.campos||[],
  values:contenido.formData||{},
  manualEdits:contenido.manualEdits||[],
 });
}
async function previsualizar(id,formato,usuario){
 const documento=await obtener(id,usuario);
 if(documento.estado==='archivado')throw new HttpError(409,'Documento archivado');
 const contenido=documento.contenido;
 if(!contenido)throw new HttpError(409,'Falta el contenido del documento');
 const estructura=contenido.plantillaSnapshot?.estructura;
 if(estructura?.modo==='campos'){
  const {original,buffer}=await archivoOriginalPlantilla(contenido.plantillaSnapshot);
  const Exportacion=require('./ExportacionService');
  return Exportacion.renderizarPlantillaOriginal({
   source:buffer,
   mimeType:original.tipo_mime,
   fields:estructura.campos||[],
   values:contenido.formData||{},
   manualEdits:contenido.manualEdits||[],
   allowPending:true,
  });
 }
 const Exportacion=require('./ExportacionService');
 return Exportacion.convertir(documento.nombre,contenido.contenido||'',formato,{
  formData:contenido.formData||{},
  campos:estructura?.campos||[],
 });
}
async function obtenerEditor(id,usuario){
 const documento=await obtener(id,usuario);
 if(documento.estado==='archivado')throw new HttpError(409,'Documento archivado');
 const contenido=documento.contenido,snapshot=contenido?.plantillaSnapshot;
 if(snapshot?.mimeArchivoOriginal!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document')throw new HttpError(400,'La edición directa de la hoja requiere un archivo Word DOCX.','WORD_EDITOR_NOT_AVAILABLE');
 const {original,buffer}=await archivoOriginalPlantilla(snapshot);
 const result=await require('./ExportacionService').renderizarPlantillaOriginal({source:buffer,mimeType:original.tipo_mime,fields:snapshot.estructura.campos||[],values:contenido.formData||{},manualEdits:contenido.manualEdits||[],allowPending:true});
 return {base64:result.bytes.toString('base64'),mimeType:result.tipoMime,revision:contenido.revision,paragraphs:WordEdicion.manifest(result.bytes)};
}
module.exports={verificarPropiedad,listar,crear,obtener,autoguardar,guardar,editarMetadatos,archivar,desarchivar,eliminarArchivado,listarVersiones,obtenerVersion,restaurarVersion,generarConIA,conversar,deshacerConversacion,exportar,previsualizar,obtenerEditor};
