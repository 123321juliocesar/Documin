import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/PaginatedList.jsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
function setup() {
  const slots = [], effects = [], exports = {};
  let cursor = 0, tree, shown;
  const React = {
    Fragment: Symbol('Fragment'), createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) { const index = cursor++; if (!slots[index]) slots[index] = { value: initial }; return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }]; },
    useEffect(effect, deps) { const index = cursor++; if (!slots[index] || deps.some((value, i) => !Object.is(slots[index].deps[i], value))) { slots[index] = { deps }; effects.push(effect); } },
  };
  vm.runInNewContext(compiled, { exports, require: () => ({ __esModule: true, default: React, ...React }) });
  function nodes(node, predicate) {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(item => nodes(item, predicate));
    return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
  }
  function render(items, resetKey = '', busy = false) { cursor = 0; tree = exports.default({ items, resetKey, busy, label: 'registros', children: values => { shown = Array.from(values); return null; } }); while (effects.length) effects.shift()(); return shown; }
  const button = label => nodes(tree, node => node.type === 'button' && (node.props['aria-label'] === label || node.props.children.includes(label)))[0];
  return { render, button, pages: () => nodes(tree, node => node.props?.['aria-current'] === 'page') };
}

test('muestra seis registros y permite recorrer la última página incompleta y volver', () => {
  const view = setup(), items = Array.from({ length: 14 }, (_, index) => index + 1);
  assert.deepEqual(view.render(items), [1, 2, 3, 4, 5, 6]);
  assert.equal(view.button('Anterior').props.disabled, true);
  view.button('Siguiente').props.onClick();
  assert.deepEqual(view.render(items), [7, 8, 9, 10, 11, 12]);
  view.button('Siguiente').props.onClick();
  assert.deepEqual(view.render(items), [13, 14]);
  assert.equal(view.button('Siguiente').props.disabled, true);
  view.button('Anterior').props.onClick();
  assert.deepEqual(view.render(items), [7, 8, 9, 10, 11, 12]);
});

test('la búsqueda vuelve a la primera página y eliminar el último registro ajusta la página sin ocultar resultados', () => {
  const view = setup(), items = Array.from({ length: 14 }, (_, index) => index + 1);
  view.render(items, 'todos'); view.button('Ir a la página 3').props.onClick(); view.render(items, 'todos');
  assert.deepEqual(view.render(items.slice(0, 8), 'búsqueda'), [1, 2, 3, 4, 5, 6]);
  view.button('Ir a la página 2').props.onClick();
  assert.deepEqual(view.render(items.slice(0, 7), 'búsqueda'), [7]);
  assert.deepEqual(view.render(items.slice(0, 6), 'búsqueda'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(view.render(items, 'búsqueda'), [1, 2, 3, 4, 5, 6]);
});

test('una lista vacía no ofrece navegación y las actualizaciones bloquean los botones', () => {
  const view = setup();
  assert.deepEqual(view.render([]), []);
  assert.equal(view.button('Siguiente'), undefined);
  view.render(Array.from({ length: 100 }, (_, index) => index), '', true);
  assert.equal(view.button('Siguiente').props.disabled, true);
  assert.equal(view.pages().length, 1);
});
