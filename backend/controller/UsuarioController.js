const Service=require('../service/UsuarioService');
const me=async(req,res)=>res.json(await Service.perfil(req.usuario.id_usuario));
const editar=async(req,res)=>res.json(await Service.actualizarPerfil(req.usuario.id_usuario,req.body));
const cambiarPassword=async(req,res)=>res.json(await Service.cambiarPassword(req.usuario.id_usuario,req.body.passwordActual,req.body.passwordNueva));
const subirFoto=async(req,res)=>res.json(await Service.subirFoto(req.usuario.id_usuario,req.file));
const foto=async(req,res)=>{
 const foto=await Service.obtenerFoto(req.usuario.id_usuario);
 res.set('Cache-Control','private, no-store');
 if(foto.url)return res.redirect(foto.url);
 res.type(foto.tipoMime).send(foto.bytes);
};
const listar=async(req,res)=>res.json(await Service.listarUsuarios());
const cambiarRol=async(req,res)=>res.json(await Service.cambiarRol(req.params.id,req.body.id_rol,req.usuario));
const cambiarEstado=async(req,res)=>res.json(await Service.cambiarEstado(req.params.id,req.body.estado,req.usuario));
const roles=async(req,res)=>res.json(await require('../repository/UsuarioRepository').listarRoles());
module.exports={me,editar,cambiarPassword,subirFoto,foto,listar,cambiarRol,cambiarEstado,roles};
