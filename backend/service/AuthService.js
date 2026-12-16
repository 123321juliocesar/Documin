const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const Usuarios=require('../repository/UsuarioRepository');
const Recuperacion=require('../repository/RecuperacionRepository');
const Correo=require('./CorreoService');
const Recovery=require('./PasswordRecoveryService');
const Limites=require('../repository/AuthRateRepository');
const {transaction}=require('../config/db');
const {env}=require('../config/env');
const {tokenSeguro,hashToken,usuarioPublico}=require('../utils/helpers');
const HttpError=require('../utils/HttpError');

async function registrar(data){
 if(await Usuarios.buscarCorreoVinculado(data.correo))throw new HttpError(409,'Correo ya registrado','EMAIL_EXISTS');
 const rol=await Usuarios.rolNombre('Usuario');
 if(!rol)throw new HttpError(500,'Primero crea el rol Usuario en MySQL','MISSING_ROLE');
 const password_hash=await bcrypt.hash(data.password,12);
 const usuario=await Usuarios.crear({...data,id_rol:rol.id_rol,password_hash});
 return usuarioPublico(usuario);
}
async function iniciarSesion({correo,password}){
 const usuario=await Usuarios.buscarPorCorreo(correo);
 // Comprobación constante incluso si la cuenta no existe.
 const hash=usuario?.password_hash||'$2a$12$LQv3c1yqBWVHxkd0LHAkCOu0Lsw.aQ9G5R4M9W.j9BKk5nCYvS7V.';
 const correcto=await bcrypt.compare(password,hash);
 if(!usuario||!correcto||usuario.estado!=='activo')throw new HttpError(401,'Credenciales incorrectas','INVALID_CREDENTIALS');
 return crearSesion(usuario);
}
function crearSesion(usuario){
 if(!usuario||usuario.estado!=='activo')throw new HttpError(401,'Cuenta no disponible. Contacta con la administración.','ACCOUNT_UNAVAILABLE');
 const token=jwt.sign({sv:Number(usuario.version_sesion||0)},env.jwtSecret,{algorithm:'HS256',subject:String(usuario.id_usuario),expiresIn:env.jwtExpiresIn});
 return {token,tipo:'Bearer',usuario:usuarioPublico(usuario)};
}
async function solicitarAlternativo(idUsuario,correo,passwordActual,ip){
 const u=await Usuarios.buscarPorId(idUsuario);
 if(!u)throw new HttpError(404,'Usuario no encontrado');
 if(!u.password_hash||!await bcrypt.compare(passwordActual,u.password_hash))throw new HttpError(400,u.password_hash?'Contraseña actual incorrecta':'Esta cuenta utiliza Google y no tiene una contraseña configurada.','WRONG_PASSWORD');
 if(u.correo===correo)throw new HttpError(400,'El correo alternativo debe ser diferente al principal');
 const vinculado=await Usuarios.buscarCorreoVinculado(correo);
 if(vinculado && Number(vinculado.id_usuario)!==Number(idUsuario))throw new HttpError(409,'El correo ya está asociado a otra cuenta','EMAIL_IN_USE');
 Correo.comprobarConfiguracion();
 const {token,hash}=tokenSeguro();
 let previous;
 const recoveryId=await transaction(async db=>{
  previous=await Usuarios.bloquear(idUsuario,db);
  if(previous.password_hash!==u.password_hash)throw new HttpError(401,'Inicia sesión nuevamente','UNAUTHORIZED');
  const rate=await Limites.reservarEnvio(String(idUsuario),ip,db,'backup');
  if(!rate.allowed)throw new HttpError(429,'Espera antes de reenviar la verificación.','RECOVERY_RATE_LIMIT',{retryAfter:rate.retryAfter});
  await Usuarios.configurarCorreoRecuperacion(idUsuario,correo,db);
  await Recuperacion.invalidarAnteriores(idUsuario,'verificar_correo_recuperacion',db);
  await Recovery.invalidar(idUsuario,db);
  return Recuperacion.crear({id_usuario:idUsuario,tipo:'verificar_correo_recuperacion',correo_destino:correo,token_hash:hash,minutos:30},db);
 });
 try{await Correo.enlaceVerificacion(correo,token,u.nombres);}
 catch(error){
  await transaction(async db=>{
   const current=await Usuarios.bloquear(idUsuario,db);
   const active=await Recuperacion.buscarTokenActivo(hash,'verificar_correo_recuperacion',db);
   if(active&&current.correo_recuperacion===correo&&!current.correo_recuperacion_verificado_en)await Usuarios.restaurarCorreoRecuperacion(idUsuario,previous.correo_recuperacion||null,previous.correo_recuperacion_verificado_en||null,db);
   await Recuperacion.marcarUsado(recoveryId,db);
  });
  throw error;
 }
 return {mensaje:'Se envió un enlace al correo alternativo para verificarlo.'};
}
async function verificarAlternativo(token){
 const candidate=await Recuperacion.buscarToken(hashToken(token),'verificar_correo_recuperacion');
 if(!candidate)throw new HttpError(400,'Enlace inválido o expirado','INVALID_TOKEN');
 await transaction(async db=>{
  const user=await Usuarios.bloquear(candidate.id_usuario,db);
  if(!user||user.estado!=='activo')throw new HttpError(400,'Enlace inválido o expirado','INVALID_TOKEN');
  const fila=await Recuperacion.buscarTokenActivo(hashToken(token),'verificar_correo_recuperacion',db);
  if(!fila)throw new HttpError(400,'Enlace inválido o expirado','INVALID_TOKEN');
  const [r]=await Usuarios.verificarCorreoRecuperacion(fila.id_usuario,fila.correo_destino,db);
  if(r.affectedRows!==1)throw new HttpError(400,'El correo alternativo ha cambiado','EMAIL_CHANGED');
  await Recuperacion.marcarUsado(fila.id_recuperacion,db);
  await Recovery.invalidar(fila.id_usuario,db);
 });
 return {mensaje:'Correo de recuperación verificado correctamente.'};
}
module.exports={registrar,iniciarSesion,crearSesion,solicitarAlternativo,verificarAlternativo,solicitarRecuperacion:Recovery.solicitarRecuperacion,verificarCodigo:Recovery.verificarCodigo,restablecer:Recovery.restablecer};
