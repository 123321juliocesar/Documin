const test = require('node:test');
const assert = require('node:assert/strict');
const { env, validateEnv } = require('../config/env');
const AI = require('../service/AIService');
const Gemini = require('../service/GeminiService');
const OpenAI = require('../service/OpenAIService');
const Quotas = require('../repository/AIQuotaRepository');
const Usage = require('../repository/AIUsageRepository');

const response = { text: 'Respuesta', usage: { inputTokens: 5, outputTokens: 3, totalTokens: 8 } };
const quotaError = (status = 429, code = 'RESOURCE_EXHAUSTED') => Object.assign(
  new Error(JSON.stringify({ error: { code: status, status: code } })), { status },
);
const input = (patch = {}) => ({
  userId: 7, userRole: 'Usuario', operation: 'chat', requestId: 'consulta-1',
  messages: [{ role: 'user', content: 'Soy Ana' }, { role: 'assistant', content: 'Hola Ana' },
    { role: 'user', content: [{ type: 'text', text: 'Completa mi documento' },
      { type: 'file', mimeType: 'application/pdf', filename: 'datos.pdf', data: 'JVBERi0=' }] }],
  systemInstruction: 'Conserva el contexto y los campos autorizados.',
  responseSchema: { type: 'object', properties: { nombre: { type: 'string' } } },
  temperature: 0.2, documentId: 60, ...patch,
});

function setup(t) {
  for (const [key, value] of Object.entries({ aiDefaultProvider: 'gemini', aiFallbackProvider: 'openai',
    geminiKey: 'test-gemini-key', openaiKey: 'test-openai-key',
    geminiModel: 'test-gemini-model', openaiModel: 'test-openai-model' })) {
    const previous = env[key]; env[key] = value; t.after(() => { env[key] = previous; });
  }
  const state = { blocked: {}, calls: [], rows: new Map(), usage: [], reservations: [] };
  t.mock.method(console, 'error', () => {});
  // Usa AIQuotaService real: normalización, roles, categorías y cómputo de ventanas.
  t.mock.method(Quotas, 'reserve', async record => {
    state.reservations.push(record);
    if (state.rows.has(record.requestId)) return { duplicate: true };
    const counts = {
      now: '2026-12-16T12:00:00.000Z',
      providerHourUsed: 0, providerDayUsed: 0, operationHourUsed: 0, operationDayUsed: 0,
    };
    const window = state.blocked[record.provider];
    if (window) {
      counts[window === 'hourly' ? 'providerHourUsed' : 'providerDayUsed'] = record.providerLimits[window];
      return { ...counts, allowed: false };
    }
    state.rows.set(record.requestId, record);
    return { ...counts, allowed: true, providerHourUsed: 1, providerDayUsed: 1, operationHourUsed: 1, operationDayUsed: 1 };
  });
  t.mock.method(Usage, 'registrar', async row => { state.usage.push(row); });
  t.mock.method(Gemini, 'request', async request => { state.calls.push({ provider: 'gemini', request }); return response; });
  t.mock.method(OpenAI, 'request', async request => { state.calls.push({ provider: 'openai', request }); return response; });
  return state;
}

test('Gemini tiene prioridad incluso si el cliente envía OpenAI; usa el modelo configurado', async t => {
  const state = setup(t);
  const result = await AI.execute(input({ provider: 'openai' }));
  assert.equal(result.provider, 'gemini');
  assert.deepEqual(state.calls.map(call => call.provider), ['gemini']);
  assert.equal(state.calls[0].request.model, 'test-gemini-model');
  assert.equal(state.usage.length, 1);
  assert.equal(AI.providerList().defaultProvider, 'gemini');
});

for (const window of ['hourly', 'daily']) {
  test(`respaldo ante límite interno ${window}, vuelve a Gemini al liberarse`, async t => {
    const state = setup(t); state.blocked.gemini = window;
    const first = await AI.execute(input());
    assert.equal(first.provider, 'openai');
    assert.equal(first.quota.provider, 'openai');
    assert.equal(state.rows.size, 1, 'un bloqueo interno no consume una reserva de Gemini');
    assert.deepEqual(state.calls.map(call => call.provider), ['openai']);
    assert.equal(state.calls[0].request.model, 'test-openai-model');
    delete state.blocked.gemini;
    const next = await AI.execute(input({ requestId: 'consulta-2' }));
    assert.equal(next.provider, 'gemini');
    assert.deepEqual(state.calls.map(call => call.provider), ['openai', 'gemini']);
  });
}

for (const [status, code] of [[429, 'RESOURCE_EXHAUSTED'], [429, 'quota_exceeded'],
  [429, 'rate_limit_exceeded'], [402, 'payment_required']]) {
  test(`cuota externa confirmada ${status}/${code} conserva contexto y registra una respuesta`, async t => {
    const state = setup(t);
    let previous;
    t.mock.method(Gemini, 'request', async request => { previous = request; throw quotaError(status, code); });
    const logicalInput = input();
    const result = await AI.execute(logicalInput);
    assert.equal(result.provider, 'openai');
    const next = state.calls[0].request;
    for (const field of ['messages', 'systemInstruction', 'responseSchema', 'temperature']) {
      assert.equal(next[field], previous[field], field);
      assert.equal(next[field], logicalInput[field], field);
    }
    assert.equal(state.rows.size, 2, 'cada proveedor cuenta su intento por separado');
    assert.equal(state.usage.length, 1);
    assert.equal(state.usage[0].provider, 'openai');
    assert.equal(state.usage[0].requestId, logicalInput.requestId);
    assert.equal(state.usage[0].documentId, 60);
    assert.deepEqual(state.usage[0].usage, response.usage);
    assert.match(state.reservations[1].requestId, /^fallback:[a-f0-9]{64}$/);
  });
}

test('QuotaFailure estructurado del SDK confirma cuota sin depender del texto del error', async t => {
  const state = setup(t);
  t.mock.method(Gemini, 'request', async () => { throw Object.assign(new Error(JSON.stringify({
    error: { code: 429, details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'daily' }] }] },
  })), { status: 429 }); });
  assert.equal((await AI.execute(input())).provider, 'openai');
  assert.equal(state.usage.length, 1);
});

test('cada consulta nueva prueba Gemini una vez tras una cuota externa; no hay sondeos ni reintentos', async t => {
  const state = setup(t); let attempts = 0;
  t.mock.method(Gemini, 'request', async () => { if (++attempts === 1) throw quotaError(); return response; });
  assert.equal((await AI.execute(input())).provider, 'openai');
  assert.equal((await AI.execute(input({ requestId: 'consulta-2' }))).provider, 'gemini');
  assert.equal(attempts, 2);
  assert.equal(state.calls.length, 1, 'OpenAI se llama una sola vez');
});

for (const [name, error] of [
  ['429 sin evidencia', Object.assign(new Error('rate limit'), { status: 429 })],
  ['autenticación', quotaError(401)], ['permisos', quotaError(403)],
  ['configuración', quotaError(400)], ['modelo inexistente', quotaError(404)],
  ['servidor', quotaError(503)], ['timeout', quotaError(504)],
  ['programación', new TypeError('Cannot read properties')],
  ['red', Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })],
]) {
  test(`no consume OpenAI ante error de ${name}`, async t => {
    const state = setup(t);
    t.mock.method(Gemini, 'request', async () => { throw error; });
    await assert.rejects(AI.execute(input()));
    assert.equal(state.calls.length, 0);
    assert.equal(state.rows.size, 1);
    assert.equal(state.usage.length, 0);
  });
}

for (const external of [false, true]) {
  test(`rechaza la repetición de una consulta con fallback ${external ? 'externo' : 'interno'}`, async t => {
    const state = setup(t); let geminiAttempts = 0;
    if (external) t.mock.method(Gemini, 'request', async () => { geminiAttempts++; throw quotaError(); });
    else state.blocked.gemini = 'daily';
    await AI.execute(input());
    // Incluso después de recuperarse Gemini, la clave raíz sigue bloqueada.
    delete state.blocked.gemini;
    await assert.rejects(AI.execute(input()), error => error.code === 'AI_REQUEST_DUPLICATE');
    assert.equal(state.calls.length, 1);
    assert.equal(geminiAttempts, external ? 1 : 0);
    assert.equal(state.usage.length, 1);
  });
}

test('consultas simultáneas con la misma clave solo consumen una respuesta', async t => {
  const state = setup(t); state.blocked.gemini = 'hourly';
  const results = await Promise.allSettled([AI.execute(input()), AI.execute(input())]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'AI_REQUEST_DUPLICATE');
  assert.equal(state.calls.length, 1);
});

test('si ambos proveedores agotan sus límites no ejecuta ninguna API y devuelve un aviso simple', async t => {
  const state = setup(t); state.blocked = { gemini: 'hourly', openai: 'daily' };
  await assert.rejects(AI.execute(input()), error => error.status === 429
    && error.code === 'AI_INTERNAL_QUOTA_EXCEEDED' && !/interno|solicitudes disponibles/i.test(error.message));
  assert.equal(state.calls.length, 0);
  assert.equal(state.rows.size, 0);
});

test('un fallo de OpenAI no provoca ciclos ni otro intento de Gemini', async t => {
  const state = setup(t); state.blocked.gemini = 'daily'; let attempts = 0;
  t.mock.method(OpenAI, 'request', async () => { attempts++; throw quotaError(); });
  await assert.rejects(AI.execute(input()), error => error.code === 'AI_PROVIDER_RATE_LIMITED');
  assert.equal(attempts, 1); assert.equal(state.calls.length, 0); assert.equal(state.usage.length, 0);
});

test('no usa el respaldo para ocultar una clave Gemini ausente', async t => {
  const state = setup(t); env.geminiKey = '';
  await assert.rejects(AI.execute(input()), error => error.code === 'AI_PROVIDER_NOT_CONFIGURED');
  assert.equal(state.reservations.length, 0); assert.equal(state.calls.length, 0);
});

test('OpenAI sin configurar no afecta a Gemini y no se ejecuta al agotar la cuota', async t => {
  const state = setup(t); env.openaiKey = '';
  assert.equal((await AI.execute(input())).provider, 'gemini');
  state.blocked.gemini = 'daily';
  await assert.rejects(AI.execute(input({ requestId: 'consulta-2' })), error => error.code === 'AI_FALLBACK_NOT_CONFIGURED');
  assert.equal(state.calls.length, 1);
});

test('no hace fallback cuando MySQL falla al comprobar cuotas', async t => {
  const state = setup(t);
  t.mock.method(Quotas, 'reserve', async () => { throw new Error('DB unavailable'); });
  await assert.rejects(AI.execute(input()), /DB unavailable/);
  assert.equal(state.calls.length, 0);
});

test('no hace fallback cuando MySQL falla al registrar consumo', async t => {
  const state = setup(t);
  t.mock.method(Usage, 'registrar', async () => { throw new Error('DB unavailable'); });
  assert.equal((await AI.execute(input())).usageLogged, false);
  assert.deepEqual(state.calls.map(call => call.provider), ['gemini']);
});

test('una cancelación impide el respaldo aunque Gemini entregue un error de cuota', async t => {
  const state = setup(t); const controller = new AbortController();
  t.mock.method(Gemini, 'request', async () => { controller.abort(); throw quotaError(); });
  await assert.rejects(AI.execute(input({ signal: controller.signal })), error => error.code === 'AI_REQUEST_CANCELLED');
  assert.equal(state.calls.length, 0);
});

test('el fallback comparte el plazo total y conserva una clave lógica de hasta 128 caracteres', async t => {
  const state = setup(t); let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(Gemini, 'request', async () => { now += 100; throw quotaError(); });
  const requestId = 'r'.repeat(128);
  await AI.execute(input({ requestId }));
  assert.equal(state.calls[0].request.timeoutMs, env.aiRequestTimeoutMs - 100);
  assert.equal(state.usage[0].requestId, requestId);
  assert.ok(state.reservations[1].requestId.length <= 128);
});

test('un plazo agotado durante Gemini impide gastar una reserva o petición en OpenAI', async t => {
  const state = setup(t); let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(Gemini, 'request', async () => { now += env.aiRequestTimeoutMs; throw quotaError(); });
  await assert.rejects(AI.execute(input()), error => error.code === 'AI_PROVIDER_TIMEOUT');
  assert.equal(state.reservations.length, 1); assert.equal(state.calls.length, 0);
});

test('la configuración rechaza una prioridad diferente o un respaldo desconocido', t => {
  setup(t);
  const previous = { jwtSecret: env.jwtSecret, storageDriver: env.storageDriver, nodeEnv: env.nodeEnv };
  Object.assign(env, { jwtSecret: 'test'.repeat(16), storageDriver: 'local', nodeEnv: 'test' });
  t.after(() => Object.assign(env, previous));
  assert.doesNotThrow(validateEnv);
  env.aiDefaultProvider = 'openai';
  assert.throws(validateEnv, /AI_DEFAULT_PROVIDER debe ser gemini/);
  env.aiDefaultProvider = 'gemini'; env.aiFallbackProvider = 'otro';
  assert.throws(validateEnv, /AI_FALLBACK_PROVIDER debe ser openai/);
});
