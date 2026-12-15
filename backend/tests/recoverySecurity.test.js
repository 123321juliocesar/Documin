const test = require('node:test');
const assert = require('node:assert/strict');
const { env } = require('../config/env');
const security = require('../utils/recoverySecurity');
const model = require('../model/Usuario');
test('códigos criptográficos y HMAC quedan ligados a la solicitud, correo y propósito', () => {
  const original = env.recoveryHmacSecret; env.recoveryHmacSecret = 'x'.repeat(64);
  try {
    for (let i = 0; i < 100; i++) assert.match(security.generarCodigo(), /^\d{6}$/);
    const hash = security.hashCodigo('request-a', 'backup@example.test', '012345');
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.equal(security.coincideCodigo(hash, hash), true);
    for (const other of [security.hashCodigo('request-b', 'backup@example.test', '012345'), security.hashCodigo('request-a', 'other@example.test', '012345'), security.hashCodigo('request-a', 'backup@example.test', '012346'), security.claveLimite('code', '012345')]) assert.equal(security.coincideCodigo(hash, other), false);
    assert.equal(security.coincideCodigo(hash, '012345'), false);
  } finally { env.recoveryHmacSecret = original; }
});
test('backend exige seis dígitos, token válido, contraseñas iguales y evita el truncamiento de bcrypt', () => {
  const request = 'a'.repeat(64), password = 'Prueba-segura-2026!';
  assert.equal(model.verificarCodigoRecuperacion.safeParse({ solicitud: request, codigo: '000012' }).success, true);
  for (const code of ['12345', '1234567', 'ABC123', 123456]) assert.equal(model.verificarCodigoRecuperacion.safeParse({ solicitud: request, codigo: code }).success, false);
  assert.equal(model.nuevaPassword.safeParse({ token: request, passwordNueva: password, passwordConfirmacion: password }).success, true);
  assert.equal(model.nuevaPassword.safeParse({ token: request, passwordNueva: password, passwordConfirmacion: 'Distinta-segura-2026' }).success, false);
  assert.equal(model.nuevaPassword.safeParse({ token: request, passwordNueva: password }).success, false);
  assert.equal(model.nuevaPassword.safeParse({ token: request, passwordNueva: '😀'.repeat(25), passwordConfirmacion: '😀'.repeat(25) }).success, false);
  assert.equal(model.solicitudCorreoAlternativo.safeParse({ correo: 'backup@example.test' }).success, false);
});
test('un token anterior sin verificación de código nunca autoriza cambiar la contraseña', async t => {
  const repository=require('../repository/RecuperacionRepository'),original=repository.buscarToken;
  repository.buscarToken=async()=>({id_usuario:1,codigo_verificado_en:null});
  t.after(()=>{repository.buscarToken=original;});
  await assert.rejects(require('../service/PasswordRecoveryService').restablecer('a'.repeat(64),'Nueva-segura-2026!'),error=>error.code==='INVALID_RESET_TOKEN');
});
