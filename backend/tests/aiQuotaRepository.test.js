const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../config/db');
const Repository = require('../repository/AIQuotaRepository');

function stub(target, key, value, t) {
  const original = target[key];
  target[key] = value;
  t.after(() => { target[key] = original; });
}

function connectionFor(t, { duplicate = false } = {}) {
  const calls = [];
  let inserted = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      return [[{ acquired: 1, released: 1 }]];
    },
    async execute(sql) {
      calls.push(sql);
      if (sql.includes('SELECT request_id FROM ai_quota_requests')) {
        return [duplicate ? [{ request_id: 'same-request' }] : []];
      }
      if (sql.includes('SELECT')) {
        return [[{
          now_utc: '2026-12-11 12:00:00.000',
          provider_hour_used: 0,
          provider_day_used: 1,
          provider_hour_oldest: null,
          provider_day_oldest: '2026-12-11 11:00:00.000',
          operation_hour_used: 0,
          operation_day_used: 1,
          operation_hour_oldest: null,
          operation_day_oldest: '2026-12-11 11:00:00.000',
        }]];
      }
      if (sql.includes('INSERT INTO ai_quota_requests')) inserted = true;
      return [{ affectedRows: 1 }];
    },
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    destroy() {},
  };
  stub(pool, 'getConnection', async () => connection, t);
  return { calls, wasInserted: () => inserted };
}

test('reserva una sola fila en MySQL para una solicitud permitida', async t => {
  const mock = connectionFor(t);
  const result = await Repository.reserve({
    userId: 7,
    requestId: 'request-1',
    provider: 'gemini',
    operation: 'generation',
    providerLimits: { hourly: 20, daily: 100 },
    operationLimits: { hourly: 10, daily: 50 },
  });

  assert.equal(result.allowed, true);
  assert.equal(result.providerHourUsed, 1);
  assert.equal(result.operationDayUsed, 2);
  assert.equal(mock.wasInserted(), true);
  assert.ok(mock.calls.some(sql => sql.includes('GET_LOCK')));
  assert.ok(mock.calls.some(sql => sql.includes('RELEASE_LOCK')));
});

test('no inserta ni vuelve a contar una clave de solicitud repetida', async t => {
  const mock = connectionFor(t, { duplicate: true });
  const result = await Repository.reserve({
    userId: 7,
    requestId: 'same-request',
    provider: 'gemini',
    operation: 'conversation',
    providerLimits: { hourly: 20, daily: 100 },
    operationLimits: { hourly: 20, daily: 100 },
  });

  assert.equal(result.duplicate, true);
  assert.equal(mock.wasInserted(), false);
});
