import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

test('cada nueva consulta se coloca arriba del historial sin mover el documento ni saltar al recibir la respuesta', async () => {
  const source = await readFile(new URL('../src/components/DocumentConversation.jsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  const refs = [{ current: { scrollTop: 0 } }, { current: { offsetTop: 320 } }], exports = {};
  let cursor = 0, previousDependencies;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useRef: () => refs[cursor++],
    useEffect(fn, deps) {
      if (!previousDependencies || deps.some((value, index) => value !== previousDependencies[index])) fn();
      previousDependencies = deps;
    },
  };
  vm.runInNewContext(code, { exports, require: name => name === 'react' ? { __esModule: true, default: React, ...React } : new Proxy({}, { get: () => () => null }) });
  const render = messages => { cursor = 0; return exports.default({ messages }); };
  render([{ role: 'user', content: 'Completa el nombre' }]);
  assert.equal(refs[0].current.scrollTop, 320);
  refs[0].current.scrollTop = 60;
  const first = [{ role: 'user', content: 'Completa el nombre' }, { role: 'assistant', content: '¿Qué nombre debo usar?' }];
  render(first);
  assert.equal(refs[0].current.scrollTop, 60, 'la respuesta respeta la posición que eligió el usuario');
  refs[1].current.offsetTop = 640;
  render([...first, { role: 'user', content: 'Ana Pérez' }]);
  assert.equal(refs[0].current.scrollTop, 640);
});
