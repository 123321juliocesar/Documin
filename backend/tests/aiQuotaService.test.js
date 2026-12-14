const test = require('node:test');
const assert = require('node:assert/strict');
const AIQuota = require('../service/AIQuotaService');
const Repository = require('../repository/AIQuotaRepository');
const { env } = require('../config/env');

function stub(target, key, value, t) {
  const original = target[key];
  target[key] = value;
  t.after(() => { target[key] = original; });
}

function setLimits(t, role = 'user', provider = 'openai') {
  const previous = env.aiQuotaLimits;
  const admin = role === 'admin';
  const hourly = admin ? 100 : 20;
  const daily = admin ? 500 : 100;
  env.aiQuotaLimits = {
    [role]: {
      [provider]: {
        hourly,
        daily,
        operations: {
          generation: { hourly: admin ? 80 : 8, daily: admin ? 250 : 25 },
          template_analysis: { hourly: 4, daily: 12 },
          conversation: { hourly: 10, daily: 30 },
        },
      },
    },
  };
  t.after(() => { env.aiQuotaLimits = previous; });
}

function usageCounts(overrides = {}) {
  return {
    allowed: true,
    now: new Date().toISOString(),
    providerHourUsed: 2,
    providerDayUsed: 9,
    providerHourOldest: new Date(Date.now() - 10 * 60000).toISOString(),
    providerDayOldest: new Date(Date.now() - 2 * 3600000).toISOString(),
    operationHourUsed: 1,
    operationDayUsed: 4,
    operationHourOldest: new Date(Date.now() - 10 * 60000).toISOString(),
    operationDayOldest: new Date(Date.now() - 2 * 3600000).toISOString(),
    ...overrides,
  };
}

test('reserva una sola cuota por usuario, proveedor y categoría de operación', async t => {
  setLimits(t);
  let reservation;
  stub(Repository, 'reserve', async input => {
    reservation = input;
    return usageCounts();
  }, t);

  const result = await AIQuota.reserve({
    userId: 7,
    userRole: 'Usuario',
    provider: 'openai',
    operation: 'field_generation',
    requestId: 'frontend-request-7',
  });

  assert.equal(reservation.requestId, 'frontend-request-7');
  assert.equal(reservation.operation, 'generation');
  assert.equal(reservation.providerLimits.hourly, 20);
  assert.equal(reservation.operationLimits.hourly, 8);
  assert.equal(result.quota.operation, 'generation');
  assert.equal(result.quota.hourly.remaining, 7);
  assert.ok(result.quota.nextAvailableAt);
});

test('usa límites de administrador y comunica cuántas solicitudes quedan y cuándo se libera', async t => {
  setLimits(t, 'admin');
  const now = new Date();
  stub(Repository, 'reserve', async () => usageCounts({
    allowed: false,
    now: now.toISOString(),
    providerHourUsed: 100,
    providerDayUsed: 9,
    providerHourOldest: now.toISOString(),
  }), t);

  await assert.rejects(
    AIQuota.reserve({
      userId: 1,
      userRole: 'Administrador',
      provider: 'openai',
      operation: 'document_generation',
      requestId: 'admin-request',
    }),
    error => {
      assert.equal(error.code, 'AI_INTERNAL_QUOTA_EXCEEDED');
      assert.equal(error.status, 429);
      assert.match(error.message, /Límite interno de Documin/);
      assert.match(error.message, /0 solicitudes disponibles/);
      assert.equal(error.details.retryAt, new Date(now.getTime() + 3600000).toISOString());
      return true;
    },
  );
});

test('rechaza una clave idempotente repetida sin volver a reservar', async t => {
  setLimits(t);
  stub(Repository, 'reserve', async () => ({ duplicate: true }), t);

  await assert.rejects(
    AIQuota.reserve({
      userId: 7,
      userRole: 'Usuario',
      provider: 'openai',
      operation: 'chat',
      requestId: 'same-request',
    }),
    error => error.code === 'AI_REQUEST_DUPLICATE',
  );
});
