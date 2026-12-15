const { claveLimite } = require('../utils/recoverySecurity');

// These rows cover existing and unknown accounts identically and survive restarts.
async function reservarEnvio(identity, ip, db, purpose = 'recovery') {
  const policies = [
    { key: claveLimite(`${purpose}-account`, identity), limit: 5, window: 3600, cooldown: 60 },
    { key: claveLimite(`${purpose}-ip`, ip || 'unknown'), limit: 10, window: 900, cooldown: 0 },
  ].sort((a, b) => a.key.localeCompare(b.key));
  const rows = [];
  let retryAfter = 0;
  for (const policy of policies) {
    await db.execute('INSERT INTO auth_rate_limits (clave,ventana_inicio,solicitudes,ultimo_envio) VALUES (?,UTC_TIMESTAMP(),0,NULL) ON DUPLICATE KEY UPDATE clave=clave', [policy.key]);
    const [result] = await db.execute('SELECT solicitudes,TIMESTAMPDIFF(SECOND,ventana_inicio,UTC_TIMESTAMP()) AS edad,TIMESTAMPDIFF(SECOND,ultimo_envio,UTC_TIMESTAMP()) AS desde_envio FROM auth_rate_limits WHERE clave=? FOR UPDATE', [policy.key]);
    const row = result[0], expired = Number(row.edad) >= policy.window;
    const count = expired ? 0 : Number(row.solicitudes);
    if (count >= policy.limit) retryAfter = Math.max(retryAfter, policy.window - Number(row.edad));
    if (row.desde_envio !== null && Number(row.desde_envio) < policy.cooldown) retryAfter = Math.max(retryAfter, policy.cooldown - Number(row.desde_envio));
    rows.push({ policy, expired });
  }
  if (retryAfter > 0) return { allowed: false, retryAfter };
  for (const { policy, expired } of rows) {
    await db.execute(`UPDATE auth_rate_limits SET solicitudes=${expired ? '1' : 'solicitudes+1'},ventana_inicio=${expired ? 'UTC_TIMESTAMP()' : 'ventana_inicio'},ultimo_envio=UTC_TIMESTAMP() WHERE clave=?`, [policy.key]);
  }
  // Retention is bounded without storing raw IP addresses or email addresses.
  await db.execute('DELETE FROM auth_rate_limits WHERE ventana_inicio < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 DAY) AND (ultimo_envio IS NULL OR ultimo_envio < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 DAY)) LIMIT 100');
  return { allowed: true, retryAfter: 60 };
}
module.exports = { reservarEnvio };
