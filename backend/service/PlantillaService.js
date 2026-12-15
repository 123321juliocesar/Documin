const Plantillas=require('../repository/PlantillaRepository');
const Tipos=require('../repository/TipoDocumentoRepository');
const Archivos=require('../repository/ArchivoRepository');
const Storage=require('./AlmacenamientoService');
const {transaction}=require('../config/db');
const {nuevaClave,assertId}=require('../utils/helpers');
const {validarDocumento}=require('../middleware/subidas');
const HttpError=require('../utils/HttpError');
const Plantilla=require('../model/Plantilla');
const {PDFDocument}=require('pdf-lib');
const DocxLocator=require('./DocxLocatorService');

function plantillaPublica(plantilla){
 if(!plantilla)return plantilla;
 const {clave_blob,secure_url,public_id,resource_type,delivery_type,tamano_bytes,definicion_campos,metadatos_plantilla,...datos}=plantilla;
 return datos;
}
function validarContenido(estructura,{permitirVacia=false}={}){
 if(estructura?.modo==='campos'&&Array.isArray(estructura.campos)){
  const pendiente=estructura.campos.find(field=>field?.requiere_confirmacion_visual===true&&field.ubicacion_confirmada!==true);
  if(pendiente)throw new HttpError(422,'Confirma visualmente la ubicación de los campos señalados antes de publicar','TEMPLATE_LOCATION_CONFIRMATION_REQUIRED',{clave:pendiente.clave});
 }
 const resultado=Plantilla.estructura.safeParse(estructura);
 if(!resultado.success||(!permitirVacia&&resultado.data.modo!=='campos'&&!resultado.data.contenido_base.trim()&&!resultado.data.campos.length)){
  throw new HttpError(503,'La plantilla no contiene texto ni campos válidos para completar','INVALID_TEMPLATE_CONTENT');
 }
 return resultado.data;
}
function tipoFuente(extension){
 if(extension==='docx')return 'docx';
 if(extension==='pdf')return 'pdf';
 return 'imagen';
}
function validarPosicion(ubicacion,paginas){
 if(!ubicacion||!Number.isInteger(ubicacion.pagina)||ubicacion.pagina<1||ubicacion.pagina>paginas
  ||ubicacion.x+ubicacion.ancho>1000||ubicacion.y+ubicacion.alto>1000
  ||ubicacion.ancho<=0||ubicacion.alto<=0){
  throw new HttpError(422,'La ubicación de un campo excede los límites del documento','TEMPLATE_FIELD_POSITION_INVALID');
 }
}
async function validarUbicaciones(file,extension,campos){
 const sourceType=tipoFuente(extension);
 if(sourceType==='docx'){
  let zip;
  try{zip=new (require('pizzip'))(file.buffer);}
  catch{throw new HttpError(400,'DOCX dañado o no válido','INVALID_DOCX');}
  const parts=Object.keys(zip.files).filter(name=>/^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name)&&!zip.files[name].dir);
  if(!parts.includes('word/document.xml'))throw new HttpError(422,'La plantilla DOCX no contiene un documento válido','INVALID_DOCX_TEMPLATE');
  const resolved=DocxLocator.resolveFields(file.buffer,campos).fields;
  for(const field of resolved){
   const locator=field.ubicacion?.docx_locator;
   if(!locator||!locator.parte||locator.parrafo<0||locator.inicio<0||locator.fin<=locator.inicio){
    throw new HttpError(
     422,
     `No se pudo identificar con seguridad la ubicación de «${field.etiqueta}» en el Word. Selecciona el texto correspondiente en la vista previa.`,
     'TEMPLATE_FIELD_ANCHOR_AMBIGUOUS',
     {clave:field.clave},
    );
   }
  }
  return 0;
 }
 if(sourceType==='pdf'){
  let pdf;
  try{pdf=await PDFDocument.load(file.buffer);}
  catch{throw new HttpError(400,'PDF dañado o no válido','INVALID_PDF');}
  const pages=pdf.getPageCount();
  const fields=new Set();
  try{for(const field of pdf.getForm().getFields())fields.add(field.getName());}
  catch{throw new HttpError(422,'No se pudieron leer los campos del formulario PDF','INVALID_TEMPLATE_PDF_FORM');}
  for(const field of campos){
   const location=field.ubicacion;
   if(location?.tipo==='pdf_form'){
    if(!location.nombre_campo_pdf||!fields.has(location.nombre_campo_pdf)){
     throw new HttpError(422,`No existe el campo PDF asociado a "${field.etiqueta}"`,'TEMPLATE_FIELD_POSITION_INVALID',{clave:field.clave});
    }
   }else{
    if(location?.tipo!=='pdf_position')throw new HttpError(422,`El campo "${field.etiqueta}" necesita una ubicación PDF`,'TEMPLATE_FIELD_POSITION_REQUIRED',{clave:field.clave});
    validarPosicion(location,pages);
   }
  }
  return pages;
 }
 let metadata;
 try{metadata=await require('sharp')(file.buffer).metadata();}
 catch{throw new HttpError(400,'Imagen dañada o no válida','INVALID_TEMPLATE_IMAGE');}
 if(!metadata.width||!metadata.height)throw new HttpError(400,'Imagen dañada o no válida','INVALID_TEMPLATE_IMAGE');
 for(const field of campos){
  const location=field.ubicacion;
  if(location?.tipo!=='image_position')throw new HttpError(422,`El campo "${field.etiqueta}" necesita una ubicación de imagen`,'TEMPLATE_FIELD_POSITION_REQUIRED',{clave:field.clave});
  validarPosicion(location,1);
 }
 return 1;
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
 if(['jpg','jpeg','png','webp'].includes(extension))return '';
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
 const guardada=await Storage.leerJSONReferencia('plantillas',p.secure_url||p.clave_blob,p);
 const estructura=guardada?{
  ...guardada,
  ...(Array.isArray(p.definicion_campos)?{campos:p.definicion_campos}:{}),
  ...(p.metadatos_plantilla&&typeof p.metadatos_plantilla==='object'?{
   elementos_fijos:p.metadatos_plantilla.elementos_fijos??guardada.elementos_fijos,
   metadatos:p.metadatos_plantilla.metadatos??guardada.metadatos,
   modo:p.metadatos_plantilla.modo??guardada.modo,
   analisis_confirmado:p.metadatos_plantilla.analisis_confirmado??guardada.analisis_confirmado,
  }:{})
 }:null;
 if(!estructura)throw new HttpError(503,'Contenido de plantilla no disponible','BLOB_MISSING');
 return {...plantillaPublica(p),estructura:validarContenido(estructura)};
}
async function analizar(file,provider,userId,userRole,requestId,{signal}={}){
 if(validarDocumento(file).extension==='doc')file=await require('./ConversionWordService').convertir(file,{signal});
 const {tipoMime,extension}=validarDocumento(file);
 if(!['pdf','docx','jpg','jpeg','png','webp'].includes(extension))throw new HttpError(400,'La plantilla debe ser DOCX, PDF o una imagen JPEG, PNG o WEBP','INVALID_TEMPLATE_FILE');
 let textoDocumento='';
 if(extension==='docx'||extension==='pdf')textoDocumento=await extraerContenido(file,extension);
 const docxStructure=extension==='docx'?DocxLocator.structureForModel(file.buffer):[];
 let paginas=0;
 if(extension==='pdf'){
  try{paginas=(await PDFDocument.load(file.buffer)).getPageCount();}
  catch{throw new HttpError(400,'PDF dañado o no válido','INVALID_PDF');}
 }else if(['jpg','jpeg','png','webp'].includes(extension))paginas=1;
 const AI=require('./AIService');
 const resultado=await AI.analizarPlantilla({
  provider,
  userId,
  userRole,
  requestId,
  file:{buffer:file.buffer,nombre:file.originalname,tipo_mime:tipoMime},
  textoDocumento,
  docxStructure,
  signal,
 });
 const formato=tipoFuente(extension);
 let campos=resultado.campos.map(field=>({
  ...field,
  ubicacion:{
   ...field.ubicacion,
   tipo:formato==='docx'?'docx_anchor':formato==='pdf'?(field.ubicacion.tipo==='pdf_form'?'pdf_form':'pdf_position'):'image_position',
   pagina:formato==='docx'?0:field.ubicacion.pagina,
  },
 }));
 if(extension==='docx')campos=DocxLocator.resolveFields(file.buffer,campos).fields;
 const contenidoBase=extension==='docx'||extension==='pdf'?textoDocumento:'';
 const estructura=Plantilla.estructura.parse({
  campos,
  elementos_fijos:resultado.elementos_fijos,
  metadatos:{formato,mime_type:tipoMime,paginas,proveedor_analisis:resultado.provider},
  modo:'legacy',
  analisis_confirmado:false,
  contenido_base:contenidoBase,
  instrucciones_ia:'Completa únicamente los campos autorizados. No inventes datos que no estén proporcionados.',
 });
 return {
  estructura,
  provider:resultado.provider,
  model:resultado.model,
  usageLogged:resultado.usageLogged,
  quota:resultado.quota,
 };
}
async function crear(data,usuario,file){
 const archivoOriginal=file;
 const validacionOriginal=validarDocumento(file);
 if(validacionOriginal.extension==='doc')file=await require('./ConversionWordService').convertir(file);
 const {tipoMime,extension}=validarDocumento(file);
 if(!['pdf','docx','jpg','jpeg','png','webp'].includes(extension))throw new HttpError(400,'La plantilla debe ser DOCX, PDF o una imagen JPEG, PNG o WEBP','INVALID_TEMPLATE_FILE');
 if(file.buffer.length>8*1024*1024)throw new HttpError(413,'El archivo no debe superar los 8 MB','FILE_TOO_LARGE');
 const definicion=validarContenido(data.estructura,{permitirVacia:true});
 const originalSinCampos=definicion.modo==='campos'&&!definicion.campos.length;
 if(definicion.modo==='campos'&&extension==='docx'&&definicion.campos.length){
  definicion.campos=DocxLocator.resolveFields(file.buffer,definicion.campos).fields;
  validarContenido(definicion);
 }
 const pages=definicion.modo==='campos'?await validarUbicaciones(file,extension,definicion.campos):definicion.metadatos.paginas||0;
 const contenidoManual=definicion.contenido_base||'';
 const contenidoBaseManual=contenidoManual.trim().length>0;
 const contenidoExtraido=contenidoBaseManual||originalSinCampos?'':await extraerContenido(file,extension);
 if(contenidoExtraido.length>100000)throw new HttpError(400,'El texto extraído supera el límite de 100 000 caracteres; reduce el contenido base manualmente','CONTENT_TOO_LONG');
 const estructura={
  ...definicion,
  contenido_base:contenidoBaseManual?contenidoManual:contenidoExtraido,
  metadatos:{...definicion.metadatos,formato:tipoFuente(extension),mime_type:tipoMime,paginas:pages},
 };
 if(!estructura.contenido_base.trim()&&estructura.modo!=='campos')throw new HttpError(400,'La plantilla no contiene texto extraíble ni campos editables.','EMPTY_TEMPLATE_CONTENT');
 const tipo=await Tipos.buscar(data.id_tipo_documento);
 if(!tipo||tipo.estado!=='activo')throw new HttpError(400,'Tipo de documento no disponible');
 const clave=nuevaClave('plantillas');
 const claveArchivo=nuevaClave('referencias',validacionOriginal.extension);
 let referenciaPlantilla,referenciaArchivo,referenciaEditable;
 try{
  referenciaPlantilla=await Storage.guardarJSONReferencia('plantillas',clave,estructura);
  referenciaArchivo=await Storage.guardarArchivoReferencia('referencias',claveArchivo,archivoOriginal.buffer);
  if(validacionOriginal.extension==='doc')referenciaEditable=await Storage.guardarArchivoReferencia('referencias',nuevaClave('referencias','docx'),file.buffer);
  return await transaction(async db=>{
   const plantilla=await Plantillas.crear({
    ...data,estructura,id_creador:usuario.id_usuario,
    clave_blob:referenciaPlantilla.secure_url||referenciaPlantilla.clave_blob,
    secure_url:referenciaPlantilla.secure_url,
    public_id:referenciaPlantilla.public_id,
    resource_type:referenciaPlantilla.resource_type,
    delivery_type:referenciaPlantilla.delivery_type,
     tamano_bytes:referenciaPlantilla.tamano_bytes,
     definicion_campos:estructura.campos,
     metadatos_plantilla:{
      elementos_fijos:estructura.elementos_fijos,
      metadatos:estructura.metadatos,
      modo:estructura.modo,
      analisis_confirmado:estructura.analisis_confirmado,
     },
   },db);
   await Archivos.crear({
    id_plantilla:plantilla.id_plantilla,
    id_usuario_subio:usuario.id_usuario,
    nombre:archivoOriginal.originalname,
    descripcion:'Archivo original de la plantilla',
    clave_blob:referenciaArchivo.secure_url||referenciaArchivo.clave_blob,
    secure_url:referenciaArchivo.secure_url,
    public_id:referenciaArchivo.public_id,
    resource_type:referenciaArchivo.resource_type,
    delivery_type:referenciaArchivo.delivery_type,
    tipo_mime:validacionOriginal.tipoMime,
    tamano_bytes:referenciaArchivo.tamano_bytes
   },db);
   if(referenciaEditable)await Archivos.crear({
    id_plantilla:plantilla.id_plantilla,id_usuario_subio:usuario.id_usuario,nombre:file.originalname,descripcion:'Archivo editable de la plantilla',
    clave_blob:referenciaEditable.secure_url||referenciaEditable.clave_blob,secure_url:referenciaEditable.secure_url,public_id:referenciaEditable.public_id,resource_type:referenciaEditable.resource_type,delivery_type:referenciaEditable.delivery_type,tipo_mime:tipoMime,tamano_bytes:referenciaEditable.tamano_bytes
   },db);
   return {...plantillaPublica(plantilla),contenido_base_extraido:!contenidoBaseManual&&contenidoExtraido.length>0};
  });
 }catch(error){
  const eliminaciones=await Promise.allSettled([
    ...(referenciaEditable?[Storage.eliminarReferencia('referencias',referenciaEditable)]:[]),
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
 let estructura;
 if(data.estructura){
  estructura=validarContenido(data.estructura);
  if(estructura.modo==='campos'){
   const originales=await Archivos.listarPlantilla(id);
   const original=originales.find(item=>item.descripcion==='Archivo editable de la plantilla')||originales.find(item=>item.descripcion==='Archivo original de la plantilla');
   if(!original)throw new HttpError(503,'No está disponible el archivo original para validar los campos','TEMPLATE_FILE_MISSING');
   const buffer=await Storage.leerReferencia('referencias',original.secure_url||original.clave_blob,original);
   if(!buffer)throw new HttpError(503,'No está disponible el archivo original para validar los campos','TEMPLATE_FILE_MISSING');
   const validacion=validarDocumento({originalname:original.nombre,buffer,size:buffer.length});
   if(validacion.tipoMime!==original.tipo_mime)throw new HttpError(503,'El tipo de archivo original no coincide con su registro','STORAGE_CONTENT_TYPE_INVALID');
   if(validacion.extension==='docx'){
    estructura.campos=DocxLocator.resolveFields(buffer,estructura.campos).fields;
    validarContenido(estructura);
   }
   await validarUbicaciones({buffer,originalname:original.nombre},validacion.extension,estructura.campos);
  }
  const clave=nuevaClave('plantillas');
  referencia=await Storage.guardarJSONReferencia('plantillas',clave,estructura);
 }
 let plantilla;
 try{
  plantilla=await Plantillas.actualizar(id,{
   ...data,estructura:undefined,
   ...(estructura?{
    definicion_campos:estructura.campos,
    metadatos_plantilla:{
     elementos_fijos:estructura.elementos_fijos,
     metadatos:estructura.metadatos,
     modo:estructura.modo,
     analisis_confirmado:estructura.analisis_confirmado,
    },
   }:{}),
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
module.exports={listar,leer,crear,editar,desactivar,validarContenido,analizar,validarUbicaciones};
