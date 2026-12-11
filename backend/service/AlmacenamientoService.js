const fs=require('node:fs/promises');
const path=require('node:path');
const {env}=require('../config/env');
const cloudinary=require('../config/cloudinary');
const HttpError=require('../utils/HttpError');
const ROOT=path.resolve(__dirname,'../data');
let blobSDK;
function verificarClave(clave){
 if(typeof clave!=='string'||!/^([\w-]+\/)*[\w.-]+$/.test(clave)||clave.includes('..'))throw new HttpError(400,'Clave de archivo no válida','INVALID_STORAGE_KEY');
}
async function store(nombre){
 if(!blobSDK)blobSDK=await import('@netlify/blobs');
 return blobSDK.getStore({name:nombre,siteID:env.netlifySiteId,token:env.netlifyToken,region:env.netlifyRegion});
}
function publicId(nombre,clave){return `${nombre}/${clave}`;}
function publicIdDesdeUrlCloudinary(url){
 try{
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'||parsed.hostname!=='res.cloudinary.com')return null;
  const partes=parsed.pathname.split('/').filter(Boolean);
  if(partes[0]!==env.cloudinaryCloudName||partes[1]!=='raw'||!['upload','private','authenticated'].includes(partes[2]))return null;
  let inicio=3;
  if(/^s--[^/]+--$/.test(partes[inicio]||''))inicio++;
  if(/^v\d+$/.test(partes[inicio]||''))inicio++;
  const publicId=partes.slice(inicio).join('/');
  return publicId||null;
 }catch{return null;}
}
function confirmarCargaCloudinary(resultado,id,contenido){
 if(!resultado?.secure_url||resultado.public_id!==id||resultado.resource_type!=='raw'||Number(resultado.bytes)!==contenido.length){
  throw new HttpError(502,'Cloudinary no confirmó el archivo completo','STORAGE_UPLOAD_INVALID');
 }
 return {
  clave_blob:resultado.secure_url,
  secure_url:resultado.secure_url,
  public_id:resultado.public_id,
  resource_type:resultado.resource_type,
  delivery_type:'private',
  tamano_bytes:contenido.length
 };
}
function comoBuffer(valor){return Buffer.isBuffer(valor)?valor:Buffer.from(valor);}
function urlDescargaFirmada(publicId,resourceType,deliveryType){
 return cloudinary.utils.private_download_url(publicId,undefined,{
  resource_type:resourceType,
  type:deliveryType,
  expires_at:Math.floor(Date.now()/1000)+60
 });
}
async function guardarCloudinary(nombre,clave,valor){
 const id=publicId(nombre,clave);
 const contenido=comoBuffer(valor);
 await new Promise((resolve,reject)=>{
  const stream=cloudinary.uploader.upload_stream({
   public_id:id,
   asset_folder:nombre,
   use_asset_folder_as_public_id_prefix:false,
   resource_type:'raw',
   type:'private',
   overwrite:true,
   invalidate:true
  },(error,result)=>{
   if(error)return reject(error);
   if(!result?.public_id)return reject(new Error('Cloudinary no confirmó la carga del archivo'));
   resolve();
  });
  stream.on('error',reject);
  stream.end(contenido);
 });
 return clave;
}
async function guardarJSONReferencia(nombre,clave,valor){
 verificarClave(clave);
 const contenido=Buffer.from(JSON.stringify(valor,null,2));
 if(env.storageDriver!=='cloudinary'){
  await guardar(nombre,clave,contenido);
  return {clave_blob:clave,secure_url:null,public_id:null,resource_type:null,delivery_type:null,tamano_bytes:contenido.length};
 }
 const id=publicId(nombre,clave);
 return new Promise((resolve,reject)=>{
  const stream=cloudinary.uploader.upload_stream({
   public_id:id,
   asset_folder:nombre,
   use_asset_folder_as_public_id_prefix:false,
   resource_type:'raw',
   type:'private',
   overwrite:true,
   invalidate:true
  },(error,result)=>{
   if(error)return reject(error);
   try{resolve(confirmarCargaCloudinary(result,id,contenido));}
   catch(error){reject(error);}
  });
  stream.on('error',reject);
  stream.end(contenido);
 });
}
async function guardarArchivoReferencia(nombre,clave,contenido){
 verificarClave(clave);
 contenido=comoBuffer(contenido);
 if(env.storageDriver!=='cloudinary'){
  await guardar(nombre,clave,contenido);
  return {clave_blob:clave,secure_url:null,public_id:null,resource_type:null,delivery_type:null,tamano_bytes:contenido.length};
 }
 const id=publicId(nombre,clave);
 return new Promise((resolve,reject)=>{
  const stream=cloudinary.uploader.upload_stream({
   public_id:id,
   asset_folder:nombre,
   use_asset_folder_as_public_id_prefix:false,
   resource_type:'raw',
   type:'private',
   overwrite:true,
   invalidate:true
  },(error,result)=>{
   if(error)return reject(error);
   try{resolve(confirmarCargaCloudinary(result,id,contenido));}
   catch(error){reject(error);}
  });
  stream.on('error',reject);
  stream.end(contenido);
 });
}
async function leerCloudinary(nombre,clave){
 const id=publicId(nombre,clave);
 const opciones={resource_type:'raw',expires_at:Math.floor(Date.now()/1000)+60};
 let respuesta;
 for(const type of ['private','authenticated','upload']){
  respuesta=await fetch(cloudinary.utils.private_download_url(id,undefined,{...opciones,type}));
  if(respuesta.status!==404)break;
 }
 if(respuesta.status===404)return null;
 if(!respuesta.ok)throw new HttpError(503,`No se pudo recuperar el archivo del almacenamiento (HTTP ${respuesta.status})`,'STORAGE_DOWNLOAD_FAILED');
 return Buffer.from(await respuesta.arrayBuffer());
}
async function leerUrlCloudinary(publicId,referencia,recurso,{resourceType='raw',deliveryType='upload',expectedBytes,expectedMime}={}){
 let respuesta;
 if(deliveryType==='upload'){
  if(publicIdDesdeUrlCloudinary(referencia)!==publicId)throw new HttpError(400,'URL de almacenamiento no válida','INVALID_STORAGE_URL');
  respuesta=await fetch(referencia);
  if(respuesta.status===401||respuesta.status===403)respuesta=await fetch(urlDescargaFirmada(publicId,resourceType,'upload'));
 }else{
  respuesta=await fetch(urlDescargaFirmada(publicId,resourceType,deliveryType));
 }
 if(respuesta.status===404)return null;
 if(!respuesta.ok)throw new HttpError(503,`No se pudo recuperar ${recurso} del almacenamiento`,'STORAGE_DOWNLOAD_FAILED');
 const tipoRecibido=respuesta.headers?.get?.('content-type')?.split(';')[0].trim().toLowerCase();
 const tiposPermitidos=new Set([expectedMime,'application/octet-stream','application/zip','application/x-zip-compressed'].filter(Boolean));
 if(!tipoRecibido||!tiposPermitidos.has(tipoRecibido))throw new HttpError(502,`El tipo de contenido de ${recurso} no es válido`,'STORAGE_CONTENT_TYPE_INVALID');
 const contenido=Buffer.from(await respuesta.arrayBuffer());
 if(!contenido.length)throw new HttpError(503,`${recurso} está vacío en el almacenamiento`,'STORAGE_OBJECT_EMPTY');
 if(expectedBytes!==undefined&&Number(expectedBytes)!==contenido.length)throw new HttpError(503,`El tamaño de ${recurso} no coincide con el registro`,'STORAGE_SIZE_MISMATCH');
 return contenido;
}
function metadatosReferencia(referencia,metadatos={}){
 if(referencia&&typeof referencia==='object'){
  metadatos=referencia;
  referencia=metadatos.secure_url||metadatos.clave_blob;
 }
 const secureUrl=metadatos.secure_url||referencia;
 return {
  secureUrl,
  publicId:metadatos.public_id||publicIdDesdeUrlCloudinary(secureUrl),
  resourceType:metadatos.resource_type||'raw',
  deliveryType:metadatos.delivery_type||(secureUrl?.includes('/raw/private/')?'private':secureUrl?.includes('/raw/authenticated/')?'authenticated':'upload'),
  expectedBytes:metadatos.tamano_bytes,
  expectedMime:metadatos.tipo_mime
 };
}
async function leerJSONReferencia(nombre,referencia,metadatos={}){
 const datos=metadatosReferencia(referencia,metadatos);
 const publicId=datos.publicId;
 if(!publicId){
  if(/^https?:\/\//i.test(String(datos.secureUrl)))throw new HttpError(400,'URL de plantilla no válida','INVALID_STORAGE_URL');
  return leerJSON(nombre,datos.secureUrl);
 }
 const contenido=await leerUrlCloudinary(publicId,datos.secureUrl,'la plantilla',{resourceType:datos.resourceType,deliveryType:datos.deliveryType,expectedBytes:datos.expectedBytes,expectedMime:'application/json'});
 if(contenido===null)return null;
 try{return JSON.parse(contenido.toString('utf8'));}
 catch{throw new HttpError(503,'El contenido guardado de la plantilla no es válido','INVALID_TEMPLATE_CONTENT');}
}
async function leerReferencia(nombre,referencia,metadatos={}){
 const datos=metadatosReferencia(referencia,metadatos);
 const publicId=datos.publicId;
 if(!publicId){
  if(/^https?:\/\//i.test(String(datos.secureUrl)))throw new HttpError(400,'URL de archivo no válida','INVALID_STORAGE_URL');
  const contenido=await leer(nombre,datos.secureUrl);
  if(contenido&&datos.expectedBytes!==undefined&&Number(datos.expectedBytes)!==contenido.length)throw new HttpError(503,'El tamaño del archivo no coincide con el registro','STORAGE_SIZE_MISMATCH');
  return contenido;
 }
 return leerUrlCloudinary(publicId,datos.secureUrl,'el archivo',{resourceType:datos.resourceType,deliveryType:datos.deliveryType,expectedBytes:datos.expectedBytes,expectedMime:datos.expectedMime});
}
async function guardar(nombre,clave,valor){
 verificarClave(clave);
 if(env.storageDriver==='cloudinary')return guardarCloudinary(nombre,clave,valor);
 if(env.storageDriver==='netlify'){
  const s=await store(nombre);
  const data=Buffer.isBuffer(valor)?valor.buffer.slice(valor.byteOffset,valor.byteOffset+valor.byteLength):valor;
  await s.set(clave,data);
  return clave;
 }
 const carpeta=path.join(ROOT,nombre,path.dirname(clave));
 await fs.mkdir(carpeta,{recursive:true});
 await fs.writeFile(path.join(ROOT,nombre,clave),valor);
 return clave;
}
async function leer(nombre,clave){
 verificarClave(clave);
 if(env.storageDriver==='cloudinary')return leerCloudinary(nombre,clave);
 if(env.storageDriver==='netlify'){
  const contenido=await (await store(nombre)).get(clave,{type:'arrayBuffer',consistency:'strong'});
  if(contenido===null)return null;
  return Buffer.from(contenido);
 }
 try{return await fs.readFile(path.join(ROOT,nombre,clave));}
 catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function guardarJSON(nombre,clave,valor){return guardar(nombre,clave,JSON.stringify(valor,null,2));}
async function leerJSON(nombre,clave){const b=await leer(nombre,clave);return b===null?null:JSON.parse(b.toString('utf8'));}
async function eliminar(nombre,clave){
 if(!clave)return;
 verificarClave(clave);
 if(env.storageDriver==='cloudinary'){
  const id=publicId(nombre,clave);
  const resultado=await cloudinary.uploader.destroy(id,{resource_type:'raw',type:'private',invalidate:true});
  if(resultado?.result==='not found')await cloudinary.uploader.destroy(id,{resource_type:'raw',type:'authenticated',invalidate:true});
  return;
 }
 if(env.storageDriver==='netlify')return (await store(nombre)).delete(clave);
 await fs.rm(path.join(ROOT,nombre,clave),{force:true});
}
async function eliminarReferencia(nombre,referencia){
 const datos=metadatosReferencia(referencia);
 const publicId=datos.publicId;
 if(!publicId){
  if(/^https?:\/\//i.test(String(datos.secureUrl)))throw new HttpError(400,'URL de plantilla no válida','INVALID_STORAGE_URL');
  return eliminar(nombre,datos.secureUrl);
 }
 await cloudinary.uploader.destroy(publicId,{resource_type:datos.resourceType,type:datos.deliveryType,invalidate:true});
}
module.exports={guardar,leer,guardarJSON,leerJSON,guardarJSONReferencia,guardarArchivoReferencia,leerJSONReferencia,leerReferencia,eliminar,eliminarReferencia};
