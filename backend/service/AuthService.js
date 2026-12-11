const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const Usuarios=require('../repository/UsuarioRepository');
const Recuperacion=require('../repository/RecuperacionRepository');
const Correo=require('./CorreoService');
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
 const token=jwt.sign({},env.jwtSecret,{algorithm:'HS256',subject:String(usuario.id_usuario),expiresIn:env.jwtExpiresIn});
 return {token,tipo:'Bearer',usuario:usuarioPublico(usuario)};
}
async function solicitarAlternativo(idUsuario,correo){
 const u=await Usuarios.buscarPorId(idUsuario);
 if(!u)throw new HttpError(404,'Usuario no encontrado');
 if(u.correo===correo)throw new HttpError(400,'El correo alternativo debe ser diferente al principal');
 const vinculado=await Usuarios.buscarCorreoVinculado(correo);
 if(vinculado && Number(vinculado.id_usuario)!==Number(idUsuario))throw new HttpError(409,'El correo ya está asociado a otra cuenta','EMAIL_IN_USE');
 await Usuarios.configurarCorreoRecuperacion(idUsuario,correo);
 await Recuperacion.invalidarAnteriores(idUsuario,'verificar_correo_recuperacion');
 const {token,hash}=tokenSeguro();
 await Recuperacion.crear({id_usuario:idUsuario,tipo:'verificar_correo_recuperacion',correo_destino:correo,token_hash:hash,minutos:30});
 await Correo.enlaceVerificacion(correo,token);
 return {mensaje:'Se envió un enlace al correo alternativo para verificarlo.'};
}
async function verificarAlternativo(token){
 await transaction(async db=>{
  const fila=await Recuperacion.buscarTokenActivo(hashToken(token),'verificar_correo_recuperacion',db);
  if(!fila)throw new HttpError(400,'Enlace inválido o expirado','INVALID_TOKEN');
  const [r]=await Usuarios.verificarCorreoRecuperacion(fila.id_usuario,fila.correo_destino,db);
  if(r.affectedRows!==1)throw new HttpError(400,'El correo alternativo ha cambiado','EMAIL_CHANGED');
  await Recuperacion.marcarUsado(fila.id_recuperacion,db);
 });
 return {mensaje:'Correo de recuperación verificado correctamente.'};
}
async function solicitarRecuperacion(correo){
 const respuesta={mensaje:'Si ese correo pertenece a una cuenta válida, recibirás instrucciones.'};
 const u=await Usuarios.buscarParaRecuperar(correo);
 if(!u)return respuesta;
 // Enviar únicamente al correo que ya está vinculado a la cuenta.
 const {token,hash}=tokenSeguro();
 await Recuperacion.invalidarAnteriores(u.id_usuario,'restablecer_password');
 await Recuperacion.crear({id_usuario:u.id_usuario,tipo:'restablecer_password',correo_destino:correo,token_hash:hash});
 try{await Correo.enlaceRecuperacion(correo,token);}
 catch(e){console.error('Error al enviar correo de recuperación:',e.message);/* Respuesta genérica para evitar enumeración de cuentas. */}
 return respuesta;
}
async function restablecer(token,nueva){
 // Hash costoso fuera de la transacción para mantener el bloqueo breve.
 const password_hash=await bcrypt.hash(nueva,12);
 await transaction(async db=>{
  const fila=await Recuperacion.buscarTokenActivo(hashToken(token),'restablecer_password',db);
  if(!fila)throw new HttpError(400,'Enlace inválido o expirado','INVALID_TOKEN');
  const u=await Usuarios.buscarPorId(fila.id_usuario,db);
  if(!u||u.estado!=='activo')throw new HttpError(400,'Cuenta no disponible','ACCOUNT_DISABLED');
  const permitido=u.correo===fila.correo_destino||(u.correo_recuperacion===fila.correo_destino&&u.correo_recuperacion_verificado_en!==null);
  if(!permitido)throw new HttpError(400,'El correo de recuperación cambió','EMAIL_CHANGED');
  await Usuarios.cambiarPassword(u.id_usuario,password_hash,db);
  await Recuperacion.invalidarAnteriores(u.id_usuario,'restablecer_password',db);
 });
 return {mensaje:'Contraseña actualizada. Inicia sesión con tu nueva contraseña.'};
}
module.exports={registrar,iniciarSesion,solicitarAlternativo,verificarAlternativo,solicitarRecuperacion,restablecer};
