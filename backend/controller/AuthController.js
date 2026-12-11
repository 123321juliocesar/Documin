const Service=require('../service/AuthService');
const registrar=async(req,res)=>res.status(201).json(await Service.registrar(req.body));
const login=async(req,res)=>res.json(await Service.iniciarSesion(req.body));
const solicitarAlternativo=async(req,res)=>res.json(await Service.solicitarAlternativo(req.usuario.id_usuario,req.body.correo));
const verificarAlternativo=async(req,res)=>res.json(await Service.verificarAlternativo(req.body.token));
const olvidePassword=async(req,res)=>res.json(await Service.solicitarRecuperacion(req.body.correo));
const restablecerPassword=async(req,res)=>res.json(await Service.restablecer(req.body.token,req.body.passwordNueva));
module.exports={registrar,login,solicitarAlternativo,verificarAlternativo,olvidePassword,restablecerPassword};
