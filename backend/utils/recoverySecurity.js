const { createHmac, randomInt, timingSafeEqual } = require('node:crypto');
const { env } = require('../config/env');

function digest(purpose, ...parts) {
  const secret = env.recoveryHmacSecret || env.jwtSecret;
  if (secret.length < 32) throw new Error('Configura una clave de servidor segura para recuperación');
  return createHmac('sha256', secret).update(JSON.stringify(['documenta-recovery-v1', purpose, ...parts])).digest('hex');
}
const generarCodigo = () => String(randomInt(0, 1000000)).padStart(6, '0');
const hashCodigo = (solicitud, correo, codigo) => digest('code', solicitud, correo, codigo);
const claveLimite = (purpose, identity) => digest('rate', purpose, identity);
function coincideCodigo(actual, expected) {
  return /^[a-f0-9]{64}$/.test(actual || '') && /^[a-f0-9]{64}$/.test(expected || '') && timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}
module.exports = { generarCodigo, hashCodigo, coincideCodigo, claveLimite };
