require('../config/env');
const bcrypt=require('bcryptjs');
const {pool}=require('../config/db');
const Usuarios=require('../repository/UsuarioRepository');
const {normalizarCorreo}=require('../utils/helpers');
async function main(){
 const correo=normalizarCorreo(process.env.ADMIN_EMAIL);
 const clave=process.env.ADMIN_PASSWORD;
 if(!correo.includes('@')||!clave||clave.length<12)throw new Error('Define ADMIN_EMAIL y ADMIN_PASSWORD (mínimo 12 caracteres) en las variables de entorno');
 const rol=await Usuarios.rolNombre('Administrador');
 if(!rol)throw new Error('Ejecuta primero database/schema.sql');
 if(await Usuarios.buscarPorCorreo(correo))throw new Error('El correo ya está registrado; este script NO modifica roles de cuentas existentes');
 const user=await Usuarios.crear({id_rol:rol.id_rol,nombres:process.env.ADMIN_NOMBRES||'Admin',apellidos:process.env.ADMIN_APELLIDOS||'Sistema',correo,password_hash:await bcrypt.hash(clave,12)});
 console.log('Administrador creado, ID:',user.id_usuario);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>pool.end());
