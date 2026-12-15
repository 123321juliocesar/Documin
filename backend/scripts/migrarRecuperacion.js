const { pool } = require('../config/db');
async function migrar() {
  const [users] = await pool.query('SHOW COLUMNS FROM usuarios');
  if (!users.some(column => column.Field === 'version_sesion')) await pool.query('ALTER TABLE usuarios ADD COLUMN version_sesion INT UNSIGNED NOT NULL DEFAULT 0');
  const [columns] = await pool.query('SHOW COLUMNS FROM recuperaciones_password');
  if (!columns.find(column => column.Field === 'tipo').Type.includes('codigo_password')) await pool.query("ALTER TABLE recuperaciones_password MODIFY COLUMN tipo ENUM('restablecer_password','verificar_correo_recuperacion','codigo_password') NOT NULL");
  const additions = {
    solicitud_hash: 'CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL',
    intentos: 'TINYINT UNSIGNED NOT NULL DEFAULT 0',
    codigo_verificado_en: 'DATETIME NULL',
  };
  for (const [name, definition] of Object.entries(additions)) if (!columns.some(column => column.Field === name)) await pool.query(`ALTER TABLE recuperaciones_password ADD COLUMN ${name} ${definition}`);
  const [indexes] = await pool.query('SHOW INDEX FROM recuperaciones_password');
  if (!indexes.some(index => index.Key_name === 'uq_recuperaciones_solicitud')) await pool.query('ALTER TABLE recuperaciones_password ADD UNIQUE KEY uq_recuperaciones_solicitud (solicitud_hash)');
  await pool.query(`CREATE TABLE IF NOT EXISTS auth_rate_limits (
    clave CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    ventana_inicio DATETIME NOT NULL,solicitudes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    ultimo_envio DATETIME NULL,PRIMARY KEY(clave),KEY idx_auth_rate_retention(ventana_inicio)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  await pool.query("UPDATE recuperaciones_password SET fecha_uso=UTC_TIMESTAMP() WHERE tipo='restablecer_password' AND codigo_verificado_en IS NULL AND fecha_uso IS NULL");
  console.log('Migración de recuperación por código completada. No se modificaron contraseñas ni correos de usuarios.');
}
if (require.main === module) migrar().catch(error => { console.error('No se pudo aplicar la migración:', error.code || 'DATABASE_UNAVAILABLE'); process.exitCode = 1; }).finally(() => pool.end());
module.exports = { migrar };
