const { pool } = require('../config/db');
const SELECT = `SELECT u.*, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id_rol=u.id_rol`;
const buscarPorId = async (id, db=pool) => (await db.query(`${SELECT} WHERE u.id_usuario=?`, [id]))[0][0] || null;
const buscarCorreoVinculado = async (correo,db=pool) => (await db.execute('SELECT id_usuario FROM usuarios WHERE correo=? OR correo_recuperacion=? LIMIT 1',[correo,correo]))[0][0] || null;
const buscarPorCorreo = async (correo, db=pool) => (await db.query(`${SELECT} WHERE u.correo=?`, [correo]))[0][0] || null;
const buscarParaRecuperar = async (correo, db=pool) => (await db.query(`${SELECT} WHERE u.estado='activo' AND u.correo_recuperacion=? AND u.correo_recuperacion_verificado_en IS NOT NULL LIMIT 1`, [correo]))[0][0] || null;
const bloquear = async(id,db)=>(await db.query(`${SELECT} WHERE u.id_usuario=? FOR UPDATE`,[id]))[0][0]||null;
const crear = async (u, db=pool) => {
  const [r] = await db.execute(`INSERT INTO usuarios (id_rol,nombres,apellidos,correo,password_hash) VALUES (?,?,?,?,?)`, [u.id_rol,u.nombres,u.apellidos,u.correo,u.password_hash]);
  return buscarPorId(r.insertId, db);
};
const actualizarPerfil = async (id, {nombres,apellidos}) => {
  const campos = [], vals=[];
  if (nombres !== undefined) { campos.push('nombres=?'); vals.push(nombres); }
  if (apellidos !== undefined) { campos.push('apellidos=?'); vals.push(apellidos); }
  if (!campos.length) return buscarPorId(id);
  await pool.execute(`UPDATE usuarios SET ${campos.join(',')} WHERE id_usuario=?`, [...vals,id]);
  return buscarPorId(id);
};
const lista = async () => (await pool.query(`${SELECT} ORDER BY u.fecha_registro DESC LIMIT 500`))[0];
const rolNombre = async (nombre,db=pool) => (await db.execute('SELECT * FROM roles WHERE nombre=?', [nombre]))[0][0] || null;
const listarRoles = async () => (await pool.query('SELECT * FROM roles ORDER BY id_rol'))[0];
const cambiarRol = async(id,rol) => pool.execute('UPDATE usuarios SET id_rol=? WHERE id_usuario=?',[rol,id]);
const cambiarEstado = async(id,estado) => pool.execute('UPDATE usuarios SET estado=? WHERE id_usuario=?',[estado,id]);
const cambiarFoto = async(id,url) => pool.execute('UPDATE usuarios SET foto_perfil_clave_blob=? WHERE id_usuario=?',[url,id]);
const cambiarPassword = async(id,hash,db=pool) => db.execute('UPDATE usuarios SET password_hash=?,version_sesion=version_sesion+1 WHERE id_usuario=?',[hash,id]);
const configurarCorreoRecuperacion = async(id,correo,db=pool) => db.execute('UPDATE usuarios SET correo_recuperacion=?, correo_recuperacion_verificado_en=NULL WHERE id_usuario=?',[correo,id]);
const restaurarCorreoRecuperacion = async(id,correo,verificado,db) => db.execute('UPDATE usuarios SET correo_recuperacion=?,correo_recuperacion_verificado_en=? WHERE id_usuario=?',[correo,verificado,id]);
const verificarCorreoRecuperacion = async(id,correo,db=pool) => db.execute('UPDATE usuarios SET correo_recuperacion_verificado_en=UTC_TIMESTAMP() WHERE id_usuario=? AND correo_recuperacion=?',[id,correo]);
module.exports = { buscarPorId,buscarPorCorreo,buscarCorreoVinculado,buscarParaRecuperar,bloquear,crear,actualizarPerfil,lista,rolNombre,listarRoles,cambiarRol,cambiarEstado,cambiarFoto,cambiarPassword,configurarCorreoRecuperacion,restaurarCorreoRecuperacion,verificarCorreoRecuperacion };
