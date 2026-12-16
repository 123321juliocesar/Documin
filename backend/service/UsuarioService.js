const bcrypt=require('bcryptjs');
const {randomUUID}=require('node:crypto');
const Usuarios=require('../repository/UsuarioRepository');
const Archivos=require('./AlmacenamientoService');
const cloudinary=require('../config/cloudinary');
const {env}=require('../config/env');
const {usuarioPublico,assertId,nuevaClave}=require('../utils/helpers');
const {validarImagen}=require('../middleware/subidas');
const HttpError=require('../utils/HttpError');
async function perfil(id){const u=await Usuarios.buscarPorId(id);if(!u)throw new HttpError(404,'Usuario no encontrado');return usuarioPublico(u);}
async function actualizarPerfil(id,data){return usuarioPublico(await Usuarios.actualizarPerfil(id,data));}
async function cambiarPassword(id,actual,nueva){
 await require('../config/db').transaction(async db=>{
  const u=await Usuarios.bloquear(id,db);
  if(!u||!u.password_hash||!await bcrypt.compare(actual,u.password_hash))throw new HttpError(400,u&&!u.password_hash?'Esta cuenta utiliza Google y no tiene una contraseña configurada.':'Contraseña actual incorrecta','WRONG_PASSWORD');
  await Usuarios.cambiarPassword(id,await bcrypt.hash(nueva,12),db);
  await require('./PasswordRecoveryService').invalidar(id,db);
 });
 return {mensaje:'Contraseña actualizada. Inicia sesión nuevamente.'};
}
function esUrlCloudinary(valor){
 try{
  const url=new URL(valor);
  return url.protocol==='https:'&&url.hostname==='res.cloudinary.com'&&
   url.pathname.startsWith(`/${env.cloudinaryCloudName}/image/upload/`);
 }catch{return false;}
}
function publicIdDeUrl(url){
 if(!esUrlCloudinary(url))return null;
 const partes=new URL(url).pathname.split('/').filter(Boolean);
 if(!/^v\d+$/.test(partes[3]||''))return null;
 const id=partes.slice(4).join('/');
 return id?id.replace(/\.[^/.]+$/,''):null;
}
function subirACloudinary(id,buffer){
 return new Promise((resolve,reject)=>{
  const stream=cloudinary.uploader.upload_stream({
   asset_folder:'imagenes/perfiles',
   use_asset_folder_as_public_id_prefix:false,
   public_id:`usuario-${id}-${randomUUID()}`,
   resource_type:'image',
   overwrite:false
  },(error,result)=>{
   if(error)return reject(error);
   if(!result?.secure_url||!result?.public_id)return reject(new Error('Cloudinary no confirmó la carga de la foto'));
   resolve({url:result.secure_url,publicId:result.public_id});
  });
  stream.on('error',reject);
  stream.end(buffer);
 });
}
async function eliminarFotoAnterior(valor){
 if(esUrlCloudinary(valor)){
  const publicId=publicIdDeUrl(valor);
  if(publicId)await cloudinary.uploader.destroy(publicId,{resource_type:'image',invalidate:true});
  return;
 }
 await Archivos.eliminar('perfiles',valor);
}
async function subirFoto(id,file){
 const {tipoMime,extension}=validarImagen(file);
 const usuario=await Usuarios.buscarPorId(id);
 if(!usuario)throw new HttpError(404,'Usuario no encontrado');
 const subida=env.storageDriver==='cloudinary'
  ?await subirACloudinary(id,file.buffer)
  :{clave:nuevaClave(`usuario-${id}`,extension)};
 if(subida.clave)await Archivos.guardar('perfiles',subida.clave,file.buffer);
 try{await Usuarios.cambiarFoto(id,subida.url||subida.clave);}
 catch(error){
  try{
   if(subida.publicId)await cloudinary.uploader.destroy(subida.publicId,{resource_type:'image',invalidate:true});
   else await Archivos.eliminar('perfiles',subida.clave);
  }
  catch(errorLimpieza){throw new AggregateError([error,errorLimpieza],'No se pudo guardar la foto ni limpiar la carga');}
  throw error;
 }
 if(usuario.foto_perfil_clave_blob){
  try{await eliminarFotoAnterior(usuario.foto_perfil_clave_blob);}
  catch{console.error(`No se pudo eliminar la foto anterior del usuario ${id}`);}
 }
 return {foto_perfil_url:subida.url||null,...(subida.clave?{foto_perfil_clave_blob:subida.clave}:{}),tipo_mime:tipoMime};
}
async function obtenerFoto(id){
 const u=await Usuarios.buscarPorId(id);
 if(!u?.foto_perfil_clave_blob)throw new HttpError(404,'Sin foto de perfil');
 if(esUrlCloudinary(u.foto_perfil_clave_blob))return {url:u.foto_perfil_clave_blob};
 const bytes=await Archivos.leer('perfiles',u.foto_perfil_clave_blob);
 if(!bytes)throw new HttpError(404,'Foto no encontrada');
 const {tipoMime}=validarImagen({buffer:bytes});
 return {bytes,tipoMime};
}
async function listarUsuarios(){return (await Usuarios.lista()).map(usuarioPublico);}
async function cambiarRol(idUsuario,idRol,usuarioActual){
 idUsuario=assertId(idUsuario);
 if(idUsuario===Number(usuarioActual.id_usuario))throw new HttpError(400,'No puedes cambiar tu propio rol');
 const roles=await Usuarios.listarRoles();
 if(!roles.some(r=>r.id_rol===idRol))throw new HttpError(400,'Rol no existe');
 const u=await Usuarios.buscarPorId(idUsuario);
 if(!u)throw new HttpError(404,'Usuario no encontrado');
 await Usuarios.cambiarRol(idUsuario,idRol);
 return perfil(idUsuario);
}
async function cambiarEstado(idUsuario,estado,usuarioActual){
 idUsuario=assertId(idUsuario);
 if(idUsuario===Number(usuarioActual.id_usuario))throw new HttpError(400,'No puedes desactivar tu propia cuenta desde esta ruta');
 if(!await Usuarios.buscarPorId(idUsuario))throw new HttpError(404,'Usuario no encontrado');
 await Usuarios.cambiarEstado(idUsuario,estado);
 return perfil(idUsuario);
}
module.exports={perfil,actualizarPerfil,cambiarPassword,subirFoto,obtenerFoto,listarUsuarios,cambiarRol,cambiarEstado};
