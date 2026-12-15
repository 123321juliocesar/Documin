const { pool } = require('../config/db');
const crear = async ({id_usuario,tipo,correo_destino,token_hash,minutos=15,solicitud_hash=null,codigo_verificado=false}, db=pool) => {
  const [result] = await db.execute('INSERT INTO recuperaciones_password (id_usuario,tipo,correo_destino,token_hash,solicitud_hash,codigo_verificado_en,fecha_expiracion) VALUES (?,?,?,?,?,IF(?,UTC_TIMESTAMP(),NULL),DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))', [id_usuario,tipo,correo_destino,token_hash,solicitud_hash,codigo_verificado,minutos]);
  return result.insertId;
};
const buscarTokenActivo = async (hash,tipo,db=pool) => (await db.execute('SELECT * FROM recuperaciones_password WHERE token_hash=? AND tipo=? AND fecha_uso IS NULL AND fecha_expiracion>UTC_TIMESTAMP() FOR UPDATE',[hash,tipo]))[0][0]||null;
const marcarUsado = async (id,db=pool) => db.execute('UPDATE recuperaciones_password SET fecha_uso=UTC_TIMESTAMP() WHERE id_recuperacion=? AND fecha_uso IS NULL',[id]);
const invalidarAnteriores = async (id,tipo,db=pool) => db.execute('UPDATE recuperaciones_password SET fecha_uso=UTC_TIMESTAMP() WHERE id_usuario=? AND tipo=? AND fecha_uso IS NULL',[id,tipo]);
const buscarSolicitud = async(hash,db=pool,lock=false)=>(await db.execute(`SELECT *,fecha_expiracion>UTC_TIMESTAMP() AS vigente FROM recuperaciones_password WHERE solicitud_hash=? AND tipo='codigo_password' ${lock?'FOR UPDATE':''}`,[hash]))[0][0]||null;
const buscarToken = async(hash,tipo,db=pool)=>(await db.execute('SELECT * FROM recuperaciones_password WHERE token_hash=? AND tipo=? AND fecha_uso IS NULL AND fecha_expiracion>UTC_TIMESTAMP()',[hash,tipo]))[0][0]||null;
const registrarIntento = async(id,db=pool)=>db.execute('UPDATE recuperaciones_password SET fecha_uso=IF(intentos>=2,UTC_TIMESTAMP(),fecha_uso),intentos=intentos+1 WHERE id_recuperacion=?',[id]);
const trabajoSolicitudInexistente=async db=>{
  // Match the four extra database round trips of an existing account without
  // modifying any account or storing a code for an unknown address.
  for(let i=0;i<4;i++)await db.execute('SELECT id_recuperacion FROM recuperaciones_password WHERE 1=0');
};
module.exports = { crear,buscarTokenActivo,buscarToken,buscarSolicitud,registrarIntento,marcarUsado,invalidarAnteriores,trabajoSolicitudInexistente };
