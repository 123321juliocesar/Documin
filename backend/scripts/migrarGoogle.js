const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('../config/db');

async function migrar(db = pool) {
  const [columns] = await db.query("SHOW COLUMNS FROM usuarios WHERE Field='id_usuario'");
  const userIdType = columns[0]?.Type;
  if (!/^(?:tinyint|smallint|mediumint|int|bigint)(?:\(\d+\))?(?: unsigned)?$/i.test(userIdType || '')) throw Object.assign(new Error('Tipo de ID de usuario incompatible'),{code:'UNSUPPORTED_USER_ID_TYPE'});
  // Instalaciones anteriores usan INT con signo; las nuevas usan INT UNSIGNED.
  // Las claves foráneas deben respetar el tipo existente sin cambiar sus IDs.
  const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/20261215_google_oidc.sql'), 'utf8')
    .replaceAll('id_usuario INT UNSIGNED NOT NULL', `id_usuario ${userIdType} NOT NULL`);
  for (const statement of sql.replace(/^--.*$/gm, '').split(';').map(value => value.trim()).filter(Boolean)) {
    await db.query(statement);
  }
  console.log('Migración de Google completada. Se conservaron usuarios, contraseñas y roles existentes.');
}
if (require.main === module) migrar().catch(error => {
  console.error('No se pudo aplicar la migración de Google:', /^[A-Z_]+$/.test(error.code || '') ? error.code : 'DATABASE_UNAVAILABLE');
  process.exitCode = 1;
}).finally(() => pool.end());
module.exports = { migrar };
