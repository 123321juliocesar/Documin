const Archivos=require('../repository/ArchivoRepository');
const Plantillas=require('../repository/PlantillaRepository');
const Documentos=require('./DocumentoService');
const Storage=require('./AlmacenamientoService');
const {validarDocumento}=require('../middleware/subidas');
const {nuevaClave,assertId}=require('../utils/helpers');
const HttpError=require('../utils/HttpError');

async function subirPlantilla(id,usuario,file,descripcion){
 id=assertId(id);
 if(!await Plantillas.buscar(id))throw new HttpError(404,'Plantilla no encontrada');
 return subir({id_plantilla:id,id_usuario_subio:usuario.id_usuario},file,descripcion);
}
async function subirDocumento(id,usuario,file,descripcion){
 const doc=await Documentos.verificarPropiedad(id,usuario);
 return subir({id_documento:doc.id_documento,id_usuario_subio:usuario.id_usuario},file,descripcion);
}
async function subir(datos,file,descripcion){
 const {tipoMime,extension}=validarDocumento(file);
 if(extension==='docx'){
  try{const mammoth=require('mammoth');await mammoth.extractRawText({buffer:file.buffer});}
  catch{throw new HttpError(400,'DOCX dañado o no válido','INVALID_DOCX');}
 }
 const clave=nuevaClave('referencias',extension);
 const referencia=await Storage.guardarArchivoReferencia('referencias',clave,file.buffer);
 try{
  const archivo=await Archivos.crear({
   ...datos,clave_blob:referencia.secure_url||referencia.clave_blob,
   secure_url:referencia.secure_url,public_id:referencia.public_id,
   resource_type:referencia.resource_type,delivery_type:referencia.delivery_type,
   nombre:file.originalname,descripcion:descripcion||null,tipo_mime:tipoMime,tamano_bytes:referencia.tamano_bytes
  });
  return archivoPublico(archivo);
 }catch(error){
  try{await Storage.eliminarReferencia('referencias',referencia);}
  catch(errorLimpieza){throw new AggregateError([error,errorLimpieza],'No se pudo guardar la referencia ni limpiar el archivo subido');}
  throw error;
 }
}
function archivoPublico(archivo){
 const {clave_blob,secure_url,public_id,resource_type,delivery_type,...datos}=archivo;
 return datos;
}
async function listar(query,usuario){
 if(query.plantillaId){
  if(usuario.rol!=='Administrador')throw new HttpError(403,'Solo el administrador puede listar archivos de plantillas');
  return (await Archivos.listarPlantilla(assertId(query.plantillaId))).map(archivoPublico);
 }
 if(query.documentoId){await Documentos.verificarPropiedad(query.documentoId,usuario);return (await Archivos.listarDocumento(assertId(query.documentoId))).map(archivoPublico);}
 throw new HttpError(400,'Indica plantillaId o documentoId');
}
async function autorizado(id,usuario){
 const archivo=await Archivos.buscar(assertId(id));
 if(!archivo)throw new HttpError(404,'Archivo no encontrado');
 if(archivo.id_documento)await Documentos.verificarPropiedad(archivo.id_documento,usuario);
 else if(usuario.rol!=='Administrador')throw new HttpError(403,'Archivo privado de plantilla');
 return archivo;
}
async function descargar(id,usuario){
 const archivo=await autorizado(id,usuario);
 const bytes=await Storage.leerReferencia('referencias',archivo.secure_url||archivo.clave_blob,archivo);
 if(!bytes)throw new HttpError(503,'Archivo no disponible');
 if(bytes.length!==Number(archivo.tamano_bytes))throw new HttpError(503,'El tamaño del archivo no coincide con el registro','STORAGE_SIZE_MISMATCH');
 const validacion=validarDocumento({originalname:archivo.nombre,buffer:bytes,size:bytes.length});
 if(validacion.tipoMime!==archivo.tipo_mime)throw new HttpError(503,'El tipo del archivo no coincide con el registro','STORAGE_CONTENT_TYPE_INVALID');
 return {...archivoPublico(archivo),bytes};
}
async function eliminar(id,usuario){
 const archivo=await autorizado(id,usuario);
 if(archivo.descripcion==='Archivo original de la plantilla')throw new HttpError(409,'El archivo original forma parte de la plantilla y no se puede eliminar','TEMPLATE_ORIGINAL_PROTECTED');
 await Archivos.eliminar(archivo.id_archivo);
 try{await Storage.eliminarReferencia('referencias',archivo);}
 catch{throw new HttpError(500,'La referencia se eliminó de la base de datos, pero no se pudo retirar del almacenamiento','STORAGE_CLEANUP_FAILED');}
 return {mensaje:'Archivo eliminado'};
}
module.exports={subirPlantilla,subirDocumento,listar,descargar,eliminar};
