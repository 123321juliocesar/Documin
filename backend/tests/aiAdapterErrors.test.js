const test = require('node:test');
const assert = require('node:assert/strict');
const { env } = require('../config/env');
const Gemini = require('../service/GeminiService');

test('Gemini conserva el estado HTTP de los errores y no reintenta', async t => {
  const originalKey = env.geminiKey;
  env.geminiKey = 'test-key';
  t.after(() => { env.geminiKey = originalKey; });
  for (const status of [400, 401, 403, 429, 503]) {
    await t.test(`HTTP ${status}`, { timeout: 5000 }, async t => {
      let calls = 0;
      t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        return new Response(JSON.stringify({ error: { code: status, message: 'Provider error' } }), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      });
      await assert.rejects(Gemini.request({
        model: 'test-model',
        messages: [{ role: 'user', content: 'Hola' }],
        systemInstruction: 'Responde brevemente.',
      }), error => error.status === status);
      assert.equal(calls, 1);
    });
  }
});

test('el JSON de cuota del SDK Gemini activa un solo respaldo sin reintentar HTTP', async t => {
  const AI = require('../service/AIService');
  const AIQuota = require('../service/AIQuotaService');
  const Usage = require('../repository/AIUsageRepository');
  const OpenAI = require('../service/OpenAIService');
  const previous = { geminiKey: env.geminiKey, openaiKey: env.openaiKey,
    aiDefaultProvider: env.aiDefaultProvider, aiFallbackProvider: env.aiFallbackProvider };
  Object.assign(env, { geminiKey: 'test-key', openaiKey: 'test-key', aiDefaultProvider: 'gemini', aiFallbackProvider: 'openai' });
  t.after(() => Object.assign(env, previous));
  let httpCalls = 0, fallbackCalls = 0, usageCalls = 0;
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => {
    httpCalls++;
    return new Response(JSON.stringify({ error: {
      code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded',
      details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDay' }] }],
    } }), { status: 429, headers: { 'content-type': 'application/json' } });
  });
  t.mock.method(AIQuota, 'reserve', async record => ({ requestId: record.requestId, quota: { provider: record.provider } }));
  t.mock.method(OpenAI, 'request', async () => { fallbackCalls++; return { text: 'Respuesta de respaldo' }; });
  t.mock.method(Usage, 'registrar', async () => { usageCalls++; });
  const result = await AI.execute({ operation: 'chat', userId: 7, requestId: 'sdk-quota',
    messages: [{ role: 'user', content: 'Hola' }], systemInstruction: 'Responde brevemente.' });
  assert.equal(result.provider, 'openai');
  assert.equal(httpCalls, 1); assert.equal(fallbackCalls, 1); assert.equal(usageCalls, 1);
});
