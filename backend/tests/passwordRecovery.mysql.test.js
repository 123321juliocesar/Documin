const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

test('recuperación integrada con MySQL: códigos, límites, transacciones y sesiones', { skip: process.env.RUN_MYSQL_TESTS !== 'true' }, async t => {
  const { pool } = require('../config/db');
  const bcrypt = require('bcryptjs');
  const Usuarios = require('../repository/UsuarioRepository');
  const Recuperacion = require('../repository/RecuperacionRepository');
  const Recovery = require('../service/PasswordRecoveryService');
  const Auth = require('../service/AuthService');
  const Correo = require('../service/CorreoService');
  const { autenticar } = require('../middleware/autorizacion');
  const { hashToken } = require('../utils/helpers');
  const { hashCodigo, claveLimite } = require('../utils/recoverySecurity');
  const suffix = randomUUID(), email = `recovery-${suffix}@example.test`, backup = `backup-${suffix}@example.test`, ip = `test-${suffix}`;
  const password = 'Prueba-inicial-2026!';
  const originals = { check: Correo.comprobarConfiguracion, code: Correo.codigoRecuperacion, verify: Correo.enlaceVerificacion };
  const messages = [], limits = new Set(); let verification, user, backupVerified=false;
  const trackLimits = (identity, source = ip, purpose = 'recovery') => {
    const account=purpose==='recovery'?(identity===backup&&backupVerified?`user:${user.id_usuario}`:`email:${identity}`):identity;
    const keys = [claveLimite(`${purpose}-account`, account), claveLimite(`${purpose}-ip`, source)];
    keys.forEach(key => limits.add(key)); return keys;
  };
  const loosen = async (identity = backup, { reset = true, source = ip, purpose = 'recovery' } = {}) => {
    for (const key of trackLimits(identity, source, purpose)) await pool.execute(`UPDATE auth_rate_limits SET ultimo_envio=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 61 SECOND)${reset ? ',solicitudes=0,ventana_inicio=UTC_TIMESTAMP()' : ''} WHERE clave=?`, [key]);
  };
  Correo.comprobarConfiguracion = () => {};
  Correo.codigoRecuperacion = async (to, name, code) => { messages.push({ to, name, code }); };
  Correo.enlaceVerificacion = async (to, token) => { verification = { to, token }; };
  t.after(async () => {
    await Correo.esperarPendientes();
    Correo.comprobarConfiguracion = originals.check; Correo.codigoRecuperacion = originals.code; Correo.enlaceVerificacion = originals.verify;
    if (user) {
      await pool.execute('DELETE FROM recuperaciones_password WHERE id_usuario=?', [user.id_usuario]);
      await pool.execute('DELETE FROM usuarios WHERE id_usuario=? AND correo=?', [user.id_usuario, email]);
    }
    for (const key of limits) await pool.execute('DELETE FROM auth_rate_limits WHERE clave=?', [key]);
    await pool.end();
  });
  const role = await Usuarios.rolNombre('Usuario');
  assert.ok(role, 'Debe existir el rol Usuario en la instalación');
  user = await Usuarios.crear({ id_rol: role.id_rol, nombres: 'Prueba', apellidos: 'Recuperación', correo: email, password_hash: await bcrypt.hash(password, 12) });
  const originalSession = await Auth.iniciarSesion({ correo: email, password });
  const authenticate = token => new Promise((resolve, reject) => autenticar({ headers: { authorization: `Bearer ${token}` } }, {}, error => error ? reject(error) : resolve()));
  await authenticate(originalSession.token);
  const fresh = async () => {
    await loosen();
    const response = await Recovery.solicitarRecuperacion(backup, ip);
    await Correo.esperarPendientes();
    return { response, code: messages.at(-1).code };
  };

  await t.test('no revela cuentas desconocidas ni envía a un correo sin verificar', async () => {
    const unknown = `unknown-${suffix}@example.test`; trackLimits(unknown);
    const one = await Recovery.solicitarRecuperacion(unknown, ip);
    await Usuarios.configurarCorreoRecuperacion(user.id_usuario, backup);
    trackLimits(backup); const two = await Recovery.solicitarRecuperacion(backup, ip);
    await Correo.esperarPendientes();
    assert.deepEqual(Object.keys(one), Object.keys(two));
    assert.equal(one.mensaje, two.mensaje); assert.equal(messages.length, 0);
    assert.equal(one.expiraEn, 300); assert.equal(one.reenviarEn, 60);
    assert.match(one.solicitud, /^[a-f0-9]{64}$/);
  });
  await t.test('configura y verifica la propiedad del correo de respaldo y rechaza reutilizar el enlace', async () => {
    trackLimits(String(user.id_usuario), ip, 'backup');
    await assert.rejects(Auth.solicitarAlternativo(user.id_usuario, backup, 'Incorrecta', ip), error => error.code === 'WRONG_PASSWORD');
    await Auth.solicitarAlternativo(user.id_usuario, backup, password, ip);
    assert.equal(verification.to, backup);
    assert.equal((await Usuarios.buscarPorId(user.id_usuario)).correo_recuperacion_verificado_en, null);
    await Auth.verificarAlternativo(verification.token);
    backupVerified=true;
    assert.ok((await Usuarios.buscarPorId(user.id_usuario)).correo_recuperacion_verificado_en);
    await assert.rejects(Auth.verificarAlternativo(verification.token), error => error.code === 'INVALID_TOKEN');
  });
  await t.test('guarda HMAC, exige 60 segundos para reenviar e invalida el código anterior', async () => {
    const first = await fresh();
    const row = await Recuperacion.buscarSolicitud(hashToken(first.response.solicitud));
    assert.match(first.code, /^\d{6}$/);
    assert.equal(row.token_hash, hashCodigo(first.response.solicitud, backup, first.code));
    assert.notEqual(row.token_hash, first.code);
    assert.equal(messages.at(-1).to, backup);
    await assert.rejects(Recovery.solicitarRecuperacion(backup, ip), error => error.code === 'RECOVERY_RATE_LIMIT' && error.details.retryAfter > 0);
    const second = await fresh();
    await assert.rejects(Recovery.verificarCodigo(first.response.solicitud, first.code), error => error.code === 'INVALID_RECOVERY_CODE');
    assert.notEqual(first.response.solicitud, second.response.solicitud);
  });
  await t.test('los tres intentos fallidos se confirman en la base y bloquean incluso el código correcto', async () => {
    const { response, code } = await fresh(); const wrong = code === '000000' ? '111111' : '000000';
    for (let attempt = 1; attempt <= 3; attempt++) {
      await assert.rejects(Recovery.verificarCodigo(response.solicitud, wrong), error => error.code === 'INVALID_RECOVERY_CODE');
      assert.equal(Number((await Recuperacion.buscarSolicitud(hashToken(response.solicitud))).intentos), attempt);
    }
    assert.ok((await Recuperacion.buscarSolicitud(hashToken(response.solicitud))).fecha_uso);
    await assert.rejects(Recovery.verificarCodigo(response.solicitud, code), error => error.code === 'INVALID_RECOVERY_CODE');
  });
  await t.test('rechaza un código expirado', async () => {
    const { response, code } = await fresh();
    await pool.execute('UPDATE recuperaciones_password SET fecha_expiracion=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE solicitud_hash=?', [hashToken(response.solicitud)]);
    await assert.rejects(Recovery.verificarCodigo(response.solicitud, code), error => error.code === 'INVALID_RECOVERY_CODE');
  });
  let grant;
  await t.test('dos verificaciones simultáneas producen una sola autorización de un uso', async () => {
    const { response, code } = await fresh();
    const results = await Promise.allSettled([Recovery.verificarCodigo(response.solicitud, code), Recovery.verificarCodigo(response.solicitud, code)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    grant = results.find(result => result.status === 'fulfilled').value;
    const row = await Recuperacion.buscarToken(hashToken(grant.token), 'restablecer_password');
    assert.ok(row.codigo_verificado_en); assert.equal(grant.expiraEn, 600);
    await assert.rejects(Recovery.verificarCodigo(response.solicitud, code), error => error.code === 'INVALID_RECOVERY_CODE');
  });
  await t.test('un fallo de MySQL revierte el cambio y deja el token disponible para reintentar', async () => {
    const original = Usuarios.cambiarPassword;
    Usuarios.cambiarPassword = async () => { throw Object.assign(new Error('Fallo de base de datos simulado'), { code: 'TEST_DATABASE_FAILURE' }); };
    try { await assert.rejects(Recovery.restablecer(grant.token, 'Nueva-no-aplicada-2026!'), error => error.code === 'TEST_DATABASE_FAILURE'); }
    finally { Usuarios.cambiarPassword = original; }
    assert.ok(await Recuperacion.buscarToken(hashToken(grant.token), 'restablecer_password'));
    await authenticate(originalSession.token);
  });
  await t.test('cambio atómico, login nuevo, rechazo de contraseña anterior y revocación de sesiones', async () => {
    const passwords = ['Nueva-prueba-2026-A!', 'Nueva-prueba-2026-B!'];
    const results = await Promise.allSettled(passwords.map(value => Recovery.restablecer(grant.token, value)));
    const winner = results.findIndex(result => result.status === 'fulfilled');
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    await assert.rejects(Recovery.restablecer(grant.token, passwords[0]), error => error.code === 'INVALID_RESET_TOKEN');
    await assert.rejects(Auth.iniciarSesion({ correo: email, password }), error => error.code === 'INVALID_CREDENTIALS');
    await assert.rejects(authenticate(originalSession.token), error => error.status === 401);
    const next = await Auth.iniciarSesion({ correo: email, password: passwords[winner] }); await authenticate(next.token);
    assert.equal(Number((await Usuarios.buscarPorId(user.id_usuario)).version_sesion), 1);
  });
  await t.test('un fallo SMTP mantiene la respuesta genérica e inutiliza el código sin registrar secretos', async () => {
    const original = Correo.codigoRecuperacion, originalLog = console.error; const logs = [];
    Correo.codigoRecuperacion = async () => { throw new Error('Credencial SMTP sensible simulada'); };
    console.error = (...parts) => logs.push(parts.join(' '));
    try {
      await loosen(); const response = await Recovery.solicitarRecuperacion(backup, ip); await Correo.esperarPendientes();
      assert.ok((await Recuperacion.buscarSolicitud(hashToken(response.solicitud))).fecha_uso);
      assert.match(response.mensaje, /^Si el correo/);
      assert.equal(logs.length, 1); assert.equal(logs[0].includes('sensible'), false); assert.equal(logs[0].includes(backup), false);
    } finally { Correo.codigoRecuperacion = original; console.error = originalLog; }
  });
  await t.test('persiste el límite por cuenta y por IP para cuentas existentes y desconocidas', async () => {
    await loosen();
    for(let i=0;i<5;i++){
      await loosen(backup,{reset:false});
      await Recovery.solicitarRecuperacion(backup,ip);await Correo.esperarPendientes();
    }
    await loosen(backup,{reset:false});
    const changed=`changed-${suffix}@example.test`;
    await pool.execute('UPDATE usuarios SET correo_recuperacion=? WHERE id_usuario=?',[changed,user.id_usuario]);
    await assert.rejects(Recovery.solicitarRecuperacion(changed,ip),error=>error.code==='RECOVERY_RATE_LIMIT');
    await pool.execute('UPDATE usuarios SET correo_recuperacion=? WHERE id_usuario=?',[backup,user.id_usuario]);
    const missing = `limit-${suffix}@example.test`, otherIp = `rate-${suffix}`;
    for (let i = 0; i < 5; i++) { await loosen(missing, { reset: false, source: otherIp }); await Recovery.solicitarRecuperacion(missing, otherIp); }
    await loosen(missing, { reset: false, source: otherIp });
    await assert.rejects(Recovery.solicitarRecuperacion(missing, otherIp), error => error.code === 'RECOVERY_RATE_LIMIT');
    for (let i = 0; i < 10; i++) {
      const identity = `ip-${i}-${suffix}@example.test`; trackLimits(identity, `ip-limit-${suffix}`);
      await Recovery.solicitarRecuperacion(identity, `ip-limit-${suffix}`);
    }
    const identity = `ip-last-${suffix}@example.test`; trackLimits(identity, `ip-limit-${suffix}`);
    await assert.rejects(Recovery.solicitarRecuperacion(identity, `ip-limit-${suffix}`), error => error.code === 'RECOVERY_RATE_LIMIT');
  });
});
