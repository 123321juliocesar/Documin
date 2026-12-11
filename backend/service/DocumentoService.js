const {transaction}=require('../config/db');
const Documentos=require('../repository/DocumentoRepository');
const Versiones=require('../repository/VersionRepository');
const Plantillas=require('../repository/PlantillaRepository');
const Archivos=require('../repository/ArchivoRepository');
const Storage=require('./AlmacenamientoService');
const PlantillaService=require('./PlantillaService');
const {assertId,nuevaClave}=require('../utils/helpers');
const HttpError=require('../utils/HttpError');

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
  const estructura=PlantillaService.validarContenido(await Storage.leerJSONReferencia('plantillas',p.secure_url||p.clave_blob,p));
  plantillaSnapshot={id_plantilla:p.id_plantilla,revision:p.revision,nombre:p.nombre,estructura};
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
  const clave=doc.clave_blob_borrador||nuevaClave(`borradores/${usuario.id_usuario}`);
  const nuevo={...borrador,formData:data.formData,contenido:data.contenido,contexto:data.contexto,contenidoBaseAplicado:true,revision:(borrador.revision||0)+1};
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
 return autoguardar(id,usuario,{formData:v.contenido.formData||{},contenido:v.contenido.contenido||'',contexto:v.contenido.contexto||'',revisionEsperada});
}
async function generarConIA(id,usuario){
 const original=await obtener(id,usuario);
 if(original.estado==='archivado')throw new HttpError(409,'Documento archivado');
 const draft=original.contenido;
 if(!draft)throw new HttpError(409,'Falta el contenido del documento');
 // El documento puede estar guardado; autosave creará el nuevo borrador.
 const Gemini=require('./GeminiService');
 const nuevoContenido=await Gemini.generarDocumento(original,draft);
 return autoguardar(id,usuario,{formData:draft.formData||{},contexto:draft.contexto||'',contenido:nuevoContenido,revisionEsperada:draft.revision});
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
  const original=referencias.find(ref=>ref.descripcion==='Archivo original de la plantilla');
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
module.exports={verificarPropiedad,listar,crear,obtener,autoguardar,guardar,editarMetadatos,archivar,desarchivar,eliminarArchivado,listarVersiones,obtenerVersion,restaurarVersion,generarConIA,exportar};
