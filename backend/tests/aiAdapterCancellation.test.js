const test = require('node:test');
const assert = require('node:assert/strict');
const { env } = require('../config/env');
const Gemini = require('../service/GeminiService');
const OpenAI = require('../service/OpenAIService');

test('los adaptadores cancelan su fetch real al recibir la señal', async t => {
  const oldGeminiKey = env.geminiKey, oldOpenAIKey = env.openaiKey;
  env.geminiKey = 'test-key'; env.openaiKey = 'test-key';
  t.after(() => { env.geminiKey = oldGeminiKey; env.openaiKey = oldOpenAIKey; });
  for (const [name, adapter] of [['gemini', Gemini], ['openai', OpenAI]]) {
    await t.test(name, { timeout: 5000 }, async t => {
      const originalFetch = globalThis.fetch;
      t.after(() => { globalThis.fetch = originalFetch; });
      let ready, fetchCalls = 0, connectionSignal;
      const started = new Promise(resolve => { ready = resolve; });
      globalThis.fetch = (url, init) => {
        fetchCalls++; connectionSignal = init?.signal || url.signal;
        assert.ok(connectionSignal instanceof AbortSignal); ready();
        return new Promise((resolve, reject) => {
          if (connectionSignal.aborted) return reject(new DOMException('Cancelado', 'AbortError'));
          connectionSignal.addEventListener('abort', () => reject(new DOMException('Cancelado', 'AbortError')), { once: true });
        });
      };
      const controller = new AbortController();
      const pending = adapter.request({ model: 'test-model', messages: [{ role: 'user', content: 'analiza' }], systemInstruction: 'analiza', signal: controller.signal, timeoutMs: 2000 });
      const rejected = assert.rejects(pending, error => /abort|cancel/i.test(error.name + ' ' + error.constructor.name + ' ' + error.message));
      await started; controller.abort(); await rejected;
      assert.equal(connectionSignal.aborted, true);
      assert.equal(fetchCalls, 1);
    });
  }
});
