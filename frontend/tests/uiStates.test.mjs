import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/UI.jsx', import.meta.url), 'utf8');
const React = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) };
const exports = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText, {
  exports, require: name => name === 'react' ? { __esModule: true, default: React, ...React } : new Proxy({}, { get: () => () => null }),
});
const find = (node, predicate) => !node || typeof node !== 'object' ? null : Array.isArray(node)
  ? node.map(child => find(child, predicate)).find(Boolean) : predicate(node) ? node : find(node.props.children, predicate);
test('los siete estados tienen señales accesibles sin depender solo del color', () => {
  for (const state of ['loading', 'partial', 'imperfect', 'error', 'success']) {
    const node = exports.StateNotice({ state, description: 'Detalle del estado' });
    assert.equal(node.props['data-ui-state'], state);
    assert.equal(node.props.role, state === 'error' ? 'alert' : 'status');
    assert.equal(node.props['aria-busy'], state === 'loading' ? true : undefined);
    assert.ok(find(node, item => item.type === 'strong'), 'hay un título textual');
    assert.ok(find(node, item => item.props['aria-hidden'] === 'true'), 'el icono no duplica el anuncio');
  }
  assert.equal(exports.Empty({}).props['data-ui-state'], 'empty');
  assert.equal(exports.Loading({}).props['aria-busy'], 'true');
});
test('un error ofrece reintento y los datos conservados se presentan como parciales', () => {
  let calls = 0;
  for (const retained of [false, true]) {
    const wrapper = exports.RequestError({ retained, message: 'Conexión interrumpida', onRetry: () => calls++ });
    assert.equal(wrapper.props.state, retained ? 'partial' : 'error');
    wrapper.props.action.props.onClick();
    assert.equal(wrapper.props.action.props.type, 'button');
    const state=wrapper.type(wrapper.props);
    assert.equal(state.props.role,retained?'status':'alert');
    const bear=find(state,node=>node.type==='img');
    assert.equal(bear.props.src,'/offline-bear.png');
    assert.equal(bear.props.loading,'eager');
    assert.ok(find(state,node=>node.type==='h2'));
    assert.ok(find(state,node=>node.props.className==='request-error-message'));
  }
  assert.equal(calls, 2);
});

test('el fallo de conexión de la captura muestra el osito dentro de la sección sin depender de eventos globales',()=>{
 const wrapper=exports.RequestError({message:'No se pudo contactar con el servidor. Verifica tu conexión e inténtalo de nuevo.',onRetry(){}});
 const tree=wrapper.type(wrapper.props);
 assert.equal(find(tree,node=>node.type==='h2').props.children[0],'No podemos conectar con el servidor');
 assert.ok(find(tree,node=>node.type==='img'));
 assert.ok(find(tree,node=>node.type==='button'));
 assert.ok(find(tree,node=>node.type==='svg'));
});
test('el estado vacío conserva la acción útil y el éxito no se anuncia como error', () => {
  let calls = 0;
  const action = React.createElement('button', { onClick: () => calls++ }, 'Crear documento');
  const empty = exports.Empty({ title: 'Sin documentos', action });
  find(empty, node => node.type === 'button').props.onClick();
  assert.equal(calls, 1);
  assert.equal(exports.StateNotice({ state: 'success' }).props.role, 'status');
});
test('foco, selección, campos inválidos y reducción de movimiento tienen estilos globales', async () => {
  const css = await readFile(new URL('../src/styles/global.css', import.meta.url), 'utf8');
  for (const selector of [':focus-visible', '[aria-selected=', '[aria-pressed=', ':user-invalid', ':disabled', 'prefers-reduced-motion', 'forced-colors']) assert.ok(css.includes(selector), selector);
});
