const jwt=require('jsonwebtoken');
const {env}=require('../config/env');
const Usuarios=require('../repository/UsuarioRepository');
const HttpError=require('../utils/HttpError');
async function autenticar(req,res,next){
 try{
  const header=req.headers.authorization||'';
  if(!header.startsWith('Bearer '))throw new HttpError(401,'Se requiere token Bearer','UNAUTHORIZED');
  const token=jwt.verify(header.slice(7),env.jwtSecret,{algorithms:['HS256']});
  const usuario=await Usuarios.buscarPorId(token.sub);
  if(!usuario||usuario.estado!=='activo')throw new HttpError(401,'Cuenta no disponible','UNAUTHORIZED');
  if(Number(token.sv??0)!==Number(usuario.version_sesion||0))throw new HttpError(401,'Tu sesión terminó. Inicia sesión nuevamente.','UNAUTHORIZED');
  req.usuario=usuario;
  next();
 }catch(e){next(e instanceof HttpError?e:new HttpError(401,'Sesión inválida o expirada','UNAUTHORIZED'));}
}
async function authOpcional(req,res,next){
 if(!req.headers.authorization)return next();
 return autenticar(req,res,next);
}
const soloAdmin=(req,res,next)=>req.usuario.rol==='Administrador'?next():next(new HttpError(403,'Solo administradores','FORBIDDEN'));
module.exports={autenticar,authOpcional,soloAdmin};
