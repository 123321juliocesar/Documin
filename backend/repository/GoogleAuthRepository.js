const { pool } = require('../config/db');

const crearFlujo = (f, db = pool) => db.execute(`INSERT INTO auth_google_flujos
  (state_hash,navegador_hash,nonce_hash,pkce_verifier,recordar,fecha_expiracion)
  VALUES (?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE))`,
  [f.state_hash,f.navegador_hash,f.nonce_hash,f.pkce_verifier,f.recordar ? 1 : 0]);

// El llamador aporta una transacción: el bloqueo y borrado impiden la reutilización.
async function consumirFlujo(state, navegador, db) {
  const [rows] = await db.execute(`SELECT *,fecha_expiracion>UTC_TIMESTAMP() AS vigente
    FROM auth_google_flujos WHERE state_hash=? AND navegador_hash=? FOR UPDATE`, [state,navegador]);
  if (!rows[0]) return null;
  await db.execute('DELETE FROM auth_google_flujos WHERE state_hash=?', [state]);
  return Number(rows[0].vigente) ? rows[0] : null;
}
const buscarIdentidad = async (sub, db = pool) => (await db.execute(`SELECT u.*,r.nombre AS rol
  FROM usuarios_google g JOIN usuarios u ON u.id_usuario=g.id_usuario
  JOIN roles r ON r.id_rol=u.id_rol WHERE g.google_sub=?`, [sub]))[0][0] || null;
const crearIdentidad = (sub,correo,id,db) => db.execute(
  'INSERT INTO usuarios_google (google_sub,id_usuario,correo_google) VALUES (?,?,?)', [sub,id,correo]);
const crearEntrega = (e,db) => db.execute(`INSERT INTO auth_google_entregas
  (ticket_hash,navegador_hash,id_usuario,version_sesion,recordar,fecha_expiracion)
  VALUES (?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 MINUTE))`,
  [e.ticket_hash,e.navegador_hash,e.id_usuario,e.version_sesion,e.recordar ? 1 : 0]);
async function consumirEntrega(ticket,navegador,db) {
  const [rows] = await db.execute(`SELECT *,fecha_expiracion>UTC_TIMESTAMP() AS vigente
    FROM auth_google_entregas WHERE ticket_hash=? AND navegador_hash=? FOR UPDATE`, [ticket,navegador]);
  if (!rows[0]) return null;
  await db.execute('DELETE FROM auth_google_entregas WHERE ticket_hash=?', [ticket]);
  return Number(rows[0].vigente) ? rows[0] : null;
}
async function limpiarExpirados(db = pool) {
  await db.query('DELETE FROM auth_google_flujos WHERE fecha_expiracion<=UTC_TIMESTAMP() LIMIT 100');
  await db.query('DELETE FROM auth_google_entregas WHERE fecha_expiracion<=UTC_TIMESTAMP() LIMIT 100');
}
module.exports = { crearFlujo,consumirFlujo,buscarIdentidad,crearIdentidad,crearEntrega,consumirEntrega,limpiarExpirados };
