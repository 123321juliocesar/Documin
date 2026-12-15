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
