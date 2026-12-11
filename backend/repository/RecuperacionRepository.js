const { pool } = require('../config/db');
const crear = async ({id_usuario,tipo,correo_destino,token_hash,minutos=15}, db=pool) => {
  await db.execute('INSERT INTO recuperaciones_password (id_usuario,tipo,correo_destino,token_hash,fecha_expiracion) VALUES (?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))', [id_usuario,tipo,correo_destino,token_hash,minutos]);
};
const buscarTokenActivo = async (hash,tipo,db=pool) => (await db.execute('SELECT * FROM recuperaciones_password WHERE token_hash=? AND tipo=? AND fecha_uso IS NULL AND fecha_expiracion>UTC_TIMESTAMP() FOR UPDATE',[hash,tipo]))[0][0]||null;
const marcarUsado = async (id,db=pool) => db.execute('UPDATE recuperaciones_password SET fecha_uso=UTC_TIMESTAMP() WHERE id_recuperacion=? AND fecha_uso IS NULL',[id]);
const invalidarAnteriores = async (id,tipo,db=pool) => db.execute('UPDATE recuperaciones_password SET fecha_uso=UTC_TIMESTAMP() WHERE id_usuario=? AND tipo=? AND fecha_uso IS NULL',[id,tipo]);
module.exports = { crear,buscarTokenActivo,marcarUsado,invalidarAnteriores };
