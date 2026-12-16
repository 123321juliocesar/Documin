import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { formatAiQuotaError } from '../src/lib/aiQuota.js';

test('las respuestas y el historial del chat no incorporan mensajes técnicos de cuotas', async () => {
  const source = await readFile(new URL('../src/components/ChatPage.jsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText;
  const slots = [], calls = [], exports = {};
  let cursor = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], update => { slots[index] = typeof update === 'function' ? update(slots[index]) : update; }];
    },
    useRef: () => ({ current: null }), useEffect() {},
  };
  vm.runInNewContext(code, { exports, require(name) {
    if (name === 'react') return { __esModule: true, default: React, ...React };
    if (name.endsWith('/api.js')) return { api: { async chat(value) {
      calls.push(value);
      return { respuesta: 'Respuesta para Ana.', quota: { provider: 'openai', hourly: { remaining: 1 }, daily: { remaining: 1 } } };
    } } };
    if (name.endsWith('/aiQuota.js')) return { formatAiQuotaError };
    return new Proxy({}, { get: () => () => null });
  } });
  const render = () => { cursor = 0; return exports.default({ notify() {}, navigate() {}, refresh() {} }); };
  const find = (node, type) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) return node.map(item => find(item, type)).find(Boolean);
    return node.type === type ? node : find(node.props?.children, type);
  };
  for (const message of ['Soy Ana', 'Completa la solicitud']) {
    find(render(), 'textarea').props.onChange({ target: { value: message } });
    await find(render(), 'form').props.onSubmit({ preventDefault() {} });
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[1].historial.at(-1).content, 'Respuesta para Ana.');
  assert.ok(slots[0].filter(message => message.role === 'assistant').every(message => !/límite interno|solicitudes esta hora|liberación/i.test(message.content)));
});

test('los avisos de cuota muestran un mensaje simple sin contadores internos', () => {
  for (const code of ['AI_INTERNAL_QUOTA_EXCEEDED', 'AI_PROVIDER_QUOTA_EXHAUSTED', 'AI_PROVIDER_RATE_LIMITED']) {
    const text = formatAiQuotaError({ code, message: 'Límite interno de Gemini', extras: {
      provider: 'gemini', hourly: { remaining: 0 }, daily: { remaining: 0 }, retryAt: '2026-12-17T00:00:00Z',
    } });
    assert.equal(text, 'El asistente no está disponible por el momento. Inténtalo más tarde.');
  }
  assert.equal(formatAiQuotaError({ code: 'AI_PROVIDER_AUTH_FAILED', message: 'Error de autenticación' }), 'Error de autenticación');
});
