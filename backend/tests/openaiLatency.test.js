const test = require('node:test');
const assert = require('node:assert/strict');
const { env } = require('../config/env');
const OpenAI = require('../service/OpenAIService');

test('Terra usa razonamiento none para consultas rápidas; los modelos sin razonamiento conservan sus parámetros', async t => {
  const oldKey = env.openaiKey; env.openaiKey = 'test-key';
  t.after(() => { env.openaiKey = oldKey; });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: 'resp_test', object: 'response', model: sent.at(-1).model, output: [], usage: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  for (const model of ['gpt-6.1-terra', 'gpt-4.1-mini']) await OpenAI.request({ model, systemInstruction: 'Responde brevemente.', messages: [{ role: 'user', content: 'Hola' }] });
  assert.deepEqual(sent[0].reasoning, { effort: 'none' });
  assert.equal(sent[1].reasoning, undefined);
  assert.equal(sent.length, 2);
});
