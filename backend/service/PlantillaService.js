const Plantillas=require('../repository/PlantillaRepository');
const Tipos=require('../repository/TipoDocumentoRepository');
const Archivos=require('../repository/ArchivoRepository');
const Storage=require('./AlmacenamientoService');
const {transaction}=require('../config/db');
const {nuevaClave,assertId}=require('../utils/helpers');
const {validarDocumento}=require('../middleware/subidas');
const HttpError=require('../utils/HttpError');
const Plantilla=require('../model/Plantilla');

function plantillaPublica(plantilla){
 if(!plantilla)return plantilla;
 const {clave_blob,secure_url,public_id,resource_type,delivery_type,tamano_bytes,...datos}=plantilla;
 return datos;
}
function validarContenido(estructura){
 const resultado=Plantilla.estructura.safeParse(estructura);
 if(!resultado.success||!resultado.data.contenido_base.trim()){
  throw new HttpError(503,'La plantilla no contiene texto válido para generar documentos','INVALID_TEMPLATE_CONTENT');
 }
 return resultado.data;
}

async function extraerContenido(file,extension){
 if(extension==='docx'){
  const mammoth=require('mammoth');
  try{
   return (await mammoth.extractRawText({buffer:file.buffer})).value.trim();
  }catch{
   throw new HttpError(400,'DOCX dañado o no válido','INVALID_DOCX');
  }
 }
 const {PDFParse}=require('pdf-parse');
 let parser;
 try{
  parser=new PDFParse({data:file.buffer});
  return (await parser.getText()).text.trim();
 }catch{
  throw new HttpError(400,'PDF dañado o no válido','INVALID_PDF');
 }finally{
  if(parser)await parser.destroy();
 }
}

async function listar(query,admin){return (await Plantillas.listar({inactivas:admin&&query.inactivas==='true',tipoId:query.tipo?assertId(query.tipo):undefined})).map(plantillaPublica);}
async function leer(id,admin){
 const p=await Plantillas.buscar(assertId(id));
 if(!p||(p.estado!=='activa'&&!admin))throw new HttpError(404,'Plantilla no encontrada');
 const estructura=await Storage.leerJSONReferencia('plantillas',p.secure_url||p.clave_blob,p);
 if(!estructura)throw new HttpError(503,'Contenido de plantilla no disponible','BLOB_MISSING');
 return {...plantillaPublica(p),estructura:validarContenido(estructura)};
}
async function crear(data,usuario,file){
 const {tipoMime,extension}=validarDocumento(file);
 if(!['pdf','docx'].includes(extension))throw new HttpError(400,'La plantilla debe ser un archivo PDF o DOCX','INVALID_TEMPLATE_FILE');
 const contenidoManual=data.estructura.contenido_base||'';
 const contenidoBaseManual=contenidoManual.trim().length>0;
 const contenidoExtraido=contenidoBaseManual?'':await extraerContenido(file,extension);
 if(contenidoExtraido.length>100000)throw new HttpError(400,'El texto extraído supera el límite de 100 000 caracteres; reduce el contenido base manualmente','CONTENT_TOO_LONG');
 const estructura={
  ...data.estructura,
  contenido_base:contenidoBaseManual?contenidoManual:contenidoExtraido
 };
 if(!estructura.contenido_base.trim())throw new HttpError(400,'La plantilla no contiene texto extraíble. Completa el contenido base manualmente.','EMPTY_TEMPLATE_CONTENT');
 const tipo=await Tipos.buscar(data.id_tipo_documento);
 if(!tipo||tipo.estado!=='activo')throw new HttpError(400,'Tipo de documento no disponible');
 const clave=nuevaClave('plantillas');
 const claveArchivo=nuevaClave('referencias',extension);
 let referenciaPlantilla,referenciaArchivo;
 try{
  referenciaPlantilla=await Storage.guardarJSONReferencia('plantillas',clave,estructura);
  referenciaArchivo=await Storage.guardarArchivoReferencia('referencias',claveArchivo,file.buffer);
  return await transaction(async db=>{
   const plantilla=await Plantillas.crear({
    ...data,estructura,id_creador:usuario.id_usuario,
    clave_blob:referenciaPlantilla.secure_url||referenciaPlantilla.clave_blob,
    secure_url:referenciaPlantilla.secure_url,
    public_id:referenciaPlantilla.public_id,
    resource_type:referenciaPlantilla.resource_type,
    delivery_type:referenciaPlantilla.delivery_type,
    tamano_bytes:referenciaPlantilla.tamano_bytes
   },db);
   await Archivos.crear({
    id_plantilla:plantilla.id_plantilla,
    id_usuario_subio:usuario.id_usuario,
    nombre:file.originalname,
    descripcion:'Archivo original de la plantilla',
    clave_blob:referenciaArchivo.secure_url||referenciaArchivo.clave_blob,
    secure_url:referenciaArchivo.secure_url,
    public_id:referenciaArchivo.public_id,
    resource_type:referenciaArchivo.resource_type,
    delivery_type:referenciaArchivo.delivery_type,
    tipo_mime:tipoMime,
    tamano_bytes:referenciaArchivo.tamano_bytes
   },db);
   return {...plantillaPublica(plantilla),contenido_base_extraido:!contenidoBaseManual&&contenidoExtraido.length>0};
  });
 }catch(error){
  const eliminaciones=await Promise.allSettled([
   ...(referenciaArchivo?[Storage.eliminarReferencia('referencias',referenciaArchivo)]:[]),
   ...(referenciaPlantilla?[Storage.eliminarReferencia('plantillas',referenciaPlantilla)]:[])
  ]);
  const fallos=eliminaciones.filter(resultado=>resultado.status==='rejected').map(resultado=>resultado.reason);
  if(fallos.length)throw new AggregateError([error,...fallos],'No se pudo crear la plantilla ni limpiar los archivos subidos');
  throw error;
 }
}
async function editar(id,data){
 id=assertId(id);
 const actual=await Plantillas.buscar(id);
 if(!actual)throw new HttpError(404,'Plantilla no encontrada');
 if(data.id_tipo_documento){const tipo=await Tipos.buscar(data.id_tipo_documento);if(!tipo)throw new HttpError(400,'Tipo no existe');}
 let referencia;
 if(data.estructura){
  const estructura=validarContenido(data.estructura);
  const clave=nuevaClave('plantillas');
  referencia=await Storage.guardarJSONReferencia('plantillas',clave,estructura);
 }
 let plantilla;
 try{
  plantilla=await Plantillas.actualizar(id,{
   ...data,estructura:undefined,
   ...(referencia?{
    clave_blob:referencia.secure_url||referencia.clave_blob,
    secure_url:referencia.secure_url,
    public_id:referencia.public_id,
    resource_type:referencia.resource_type,
    delivery_type:referencia.delivery_type,
    tamano_bytes:referencia.tamano_bytes
   }:{})
  });
 }
 catch(error){
  if(referencia){
   try{await Storage.eliminarReferencia('plantillas',referencia);}
   catch(errorLimpieza){throw new AggregateError([error,errorLimpieza],'No se pudo actualizar la plantilla ni limpiar el nuevo archivo');}
  }
  throw error;
 }
 if(referencia&&(actual.secure_url||actual.clave_blob)){
  try{await Storage.eliminarReferencia('plantillas',actual);}
  catch{throw new HttpError(500,'La plantilla se actualizó, pero no se pudo retirar el asset anterior','STORAGE_CLEANUP_FAILED');}
 }
 return plantillaPublica(plantilla);
}
async function desactivar(id){return editar(id,{estado:'inactiva'});}
module.exports={listar,leer,crear,editar,desactivar,validarContenido};
