const bcrypt = require('bcryptjs');
const { randomInt } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const Usuarios = require('../repository/UsuarioRepository');
const Recuperacion = require('../repository/RecuperacionRepository');
const Limites = require('../repository/AuthRateRepository');
const Correo = require('./CorreoService');
const { transaction } = require('../config/db');
const { tokenSeguro, hashToken, normalizarCorreo } = require('../utils/helpers');
const { generarCodigo, hashCodigo, coincideCodigo } = require('../utils/recoverySecurity');
const HttpError = require('../utils/HttpError');

const invalidCode = () => new HttpError(400, 'Código incorrecto o expirado. Tienes un máximo de 3 intentos; después debes solicitar uno nuevo.', 'INVALID_RECOVERY_CODE');
const invalidToken = () => new HttpError(400, 'La autorización para cambiar la contraseña es inválida o ha expirado. Solicita un nuevo código.', 'INVALID_RESET_TOKEN');
const backupMatches = (user, email) => user?.estado === 'activo' && user.correo_recuperacion === email && Boolean(user.correo_recuperacion_verificado_en);
async function invalidar(id, db) {
  await Recuperacion.invalidarAnteriores(id, 'codigo_password', db);
  await Recuperacion.invalidarAnteriores(id, 'restablecer_password', db);
}
async function invalidarEntrega(id, recoveryId) {
  await transaction(async db => {
    await Usuarios.bloquear(id, db);
    await Recuperacion.marcarUsado(recoveryId, db);
  });
}
async function solicitarRecuperacion(rawEmail, ip) {
  const started = Date.now(), correo = normalizarCorreo(rawEmail), solicitud = tokenSeguro().token;
  const respuesta = { mensaje: 'Si el correo de respaldo está registrado y verificado, recibirás un código de recuperación.', solicitud, expiraEn: 300, reenviarEn: 60 };
  try {
    Correo.comprobarConfiguracion();
    const delivery = await transaction(async db => {
      const candidate = await Usuarios.buscarParaRecuperar(correo, db);
      const identity = candidate ? `user:${candidate.id_usuario}` : `email:${correo}`;
      const rate = await Limites.reservarEnvio(identity, ip, db);
      if (!rate.allowed) return { limited: rate.retryAfter };
      if (!candidate) { await Recuperacion.trabajoSolicitudInexistente(db); return null; }
      const user = await Usuarios.bloquear(candidate.id_usuario, db);
      if (!backupMatches(user, correo)) return null;
      await invalidar(user.id_usuario, db);
      const codigo = generarCodigo();
      const id = await Recuperacion.crear({ id_usuario: user.id_usuario, tipo: 'codigo_password', correo_destino: correo, solicitud_hash: hashToken(solicitud), token_hash: hashCodigo(solicitud, correo, codigo), minutos: 5 }, db);
      return { id, userId: user.id_usuario, nombre: user.nombres, codigo };
    });
    if (delivery?.limited) throw new HttpError(429, 'Espera antes de solicitar otro código.', 'RECOVERY_RATE_LIMIT', { retryAfter: delivery.limited });
    if (delivery) {
      // SMTP runs outside the public response and outside database locks so it
      // cannot disclose whether an account exists through its response time.
      const queued = Correo.encolar(async () => {
        try {
          const row = await Recuperacion.buscarSolicitud(hashToken(solicitud));
          if (!row || row.fecha_uso || !Number(row.vigente)) return;
          await Correo.codigoRecuperacion(correo, delivery.nombre, delivery.codigo);
        } catch {
          try { await invalidarEntrega(delivery.userId, delivery.id); } catch { /* Never log SQL parameters or mail contents. */ }
          console.error('No se pudo entregar un correo de recuperación. Revisa SMTP y la disponibilidad de MySQL.');
        }
      });
      if (!queued) await invalidarEntrega(delivery.userId, delivery.id);
    }
    return respuesta;
  } finally {
    await wait(Math.max(0, 600 + randomInt(0, 100) - (Date.now() - started)));
  }
}
async function verificarCodigo(solicitud, codigo) {
  const hash = hashToken(solicitud);
  const candidate = await Recuperacion.buscarSolicitud(hash);
  if (!candidate) throw invalidCode();
  const result = await transaction(async db => {
    const user = await Usuarios.bloquear(candidate.id_usuario, db);
    const row = await Recuperacion.buscarSolicitud(hash, db, true);
    if (!row || row.fecha_uso || !Number(row.vigente) || Number(row.intentos) >= 3 || !backupMatches(user, row.correo_destino)) return { error: invalidCode() };
    if (!coincideCodigo(row.token_hash, hashCodigo(solicitud, row.correo_destino, codigo))) {
      // Return the error after commit; throwing here would undo the attempt.
      await Recuperacion.registrarIntento(row.id_recuperacion, db);
      return { error: invalidCode() };
    }
    await Recuperacion.marcarUsado(row.id_recuperacion, db);
    await Recuperacion.invalidarAnteriores(user.id_usuario, 'restablecer_password', db);
    const token = tokenSeguro();
    await Recuperacion.crear({ id_usuario: user.id_usuario, tipo: 'restablecer_password', correo_destino: row.correo_destino, token_hash: token.hash, codigo_verificado: true, minutos: 10 }, db);
    return { token: token.token, expiraEn: 600 };
  });
  if (result.error) throw result.error;
  return result;
}
async function restablecer(token, nueva) {
  const hash = hashToken(token), candidate = await Recuperacion.buscarToken(hash, 'restablecer_password');
  if (!candidate?.codigo_verificado_en) throw invalidToken();
  const passwordHash = await bcrypt.hash(nueva, 12);
  await transaction(async db => {
    const user = await Usuarios.bloquear(candidate.id_usuario, db);
    const row = await Recuperacion.buscarTokenActivo(hash, 'restablecer_password', db);
    if (!row?.codigo_verificado_en || !backupMatches(user, row.correo_destino)) throw invalidToken();
    await Usuarios.cambiarPassword(user.id_usuario, passwordHash, db);
    await invalidar(user.id_usuario, db);
  });
  return { mensaje: 'Contraseña actualizada. Se cerraron las sesiones anteriores. Inicia sesión con tu nueva contraseña.' };
}
module.exports = { solicitarRecuperacion, verificarCodigo, restablecer, invalidar };
