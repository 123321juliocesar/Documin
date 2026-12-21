import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/Documents.jsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  return predicate(node) ? node : find(node.props?.children, predicate);
}
function text(node) { return typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : text(node?.props?.children || ''); }
async function openList(kind, documents, override = {}) {
  const slots = [], effects = [], calls = [], notices = [], exports = {};
  let cursor = 0, refreshes = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) { const i = cursor++; slots[i] ||= { value: initial }; return [slots[i].value, value => { slots[i].value = typeof value === 'function' ? value(slots[i].value) : value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useMemo(fn) { cursor++; return fn(); },
    useEffect(fn, deps) { const i = cursor++; const old = slots[i]; if (!old || deps.some((value, index) => !Object.is(value, old[index]))) { slots[i] = deps; effects.push(fn); } },
  };
  const Modal = () => null, SearchInput = () => null, Stub = () => null;
  const api = {
    docs: async () => { if(override.loadError)throw override.loadError;return structuredClone(documents); },
    archive: async id => { calls.push(['archive', id]); await override.archive?.(id); },
    deleteArchivedDoc: async id => { calls.push(['delete', id]); await override.delete?.(id); },
  };
  vm.runInNewContext(code, { exports, AbortController, require(name) {
    if (name === 'react') return { __esModule: true, default: React, ...React };
    if (name.endsWith('/api.js')) return { api };
    if (name.endsWith('/UI.jsx')) return new Proxy({ Modal, SearchInput }, { get: (target, key) => target[key] || Stub });
    return new Proxy({ __esModule: true, default: Stub }, { get: (target, key) => target[key] || Stub });
  } });
  const render = () => { cursor = 0; return exports.default({ kind, navigate() {}, notify: (...args) => notices.push(args), refresh() { refreshes++; } }); };
  render(); while (effects.length) effects.shift()(); await new Promise(setImmediate);
  return { render, calls, notices, refreshes: () => refreshes, button(label) { return find(render(), node => node.type === 'button' && text(node) === label); }, modal() { return find(render(), node => node.type === Modal); }, search(value) { find(render(), node => node.type === SearchInput).props.onChange(value); } };
}
const docs = (length, estado) => Array.from({ length }, (_, i) => ({ id_documento: i + 1, nombre: `Documento ${i + 1}`, estado }));

test('archivar todo requiere Sí, incluye todas las páginas aunque haya búsqueda y bloquea confirmaciones duplicadas', async () => {
  let release;
  const page = await openList('borradores', [...docs(9, 'borrador'), { id_documento: 10, nombre: 'Guardado', estado: 'guardado' }, { id_documento: 11, nombre: 'Archivado', estado: 'archivado', tiene_cambios_pendientes: true }], { archive: id => id === 1 ? new Promise(resolve => { release = resolve; }) : undefined });
  page.search('Documento 1');
  page.button(' Archivar todo').props.onClick();
  assert.equal(page.calls.length, 0);
  assert.match(text(page.modal()), /Se archivarán 9 borradores/);
  page.button('No').props.onClick();
  assert.equal(page.modal(), undefined);
  assert.equal(page.calls.length, 0);
  page.button(' Archivar todo').props.onClick();
  const modal = page.modal(), confirm = page.button('Sí').props.onClick;
  const pending = confirm();
  await confirm();
  assert.equal(page.calls.length, 1);
  assert.equal(page.button('No').props.disabled, true);
  modal.props.onClose();
  assert.ok(page.modal(), 'Escape tampoco cierra la confirmación mientras se procesa');
  release(); await pending;
  assert.deepEqual(page.calls, Array.from({ length: 9 }, (_, i) => ['archive', i + 1]));
  assert.equal(page.refreshes(), 1);
  assert.equal(page.button(' Archivar todo').props.disabled, true);
  assert.match(page.notices[0][0], /Se archivaron 9 de 9/);
});

test('eliminar todo solo borra archivados, respeta No y comunica un resultado parcial', async () => {
  const page = await openList('archivados', [...docs(8, 'archivado'), { id_documento: 9, nombre: 'En edición', estado: 'borrador' }], { delete: id => { if (id === 3) throw new Error('No se pudo eliminar el documento 3.'); } });
  page.button(' Eliminar todo').props.onClick();
  assert.match(text(page.modal()), /¿Estás seguro de que quieres eliminar todo\?/);
  assert.match(text(page.modal()), /Esta acción no se puede deshacer/);
  page.button('No').props.onClick();
  assert.equal(page.calls.length, 0);
  page.button(' Eliminar todo').props.onClick();
  await page.button('Sí').props.onClick();
  assert.deepEqual(page.calls, Array.from({ length: 8 }, (_, i) => ['delete', i + 1]));
  assert.equal(page.notices[0][1], 'partial');
  assert.match(page.notices[0][0], /Se eliminaron 7 de 8/);
  page.button(' Eliminar todo').props.onClick();
  assert.match(text(page.modal()), /Se eliminará definitivamente 1 documento/);
});

test('un fallo de conexión detiene el lote y deja los documentos pendientes disponibles', async () => {
  const page = await openList('archivados', docs(4, 'archivado'), { delete: id => { if (id === 2) throw Object.assign(new Error('Sin conexión.'), { code: 'NETWORK' }); } });
  page.button(' Eliminar todo').props.onClick();
  await page.button('Sí').props.onClick();
  assert.deepEqual(page.calls, [['delete', 1], ['delete', 2]]);
  assert.match(page.notices[0][0], /Se eliminó 1 de 4/);
  page.button(' Eliminar todo').props.onClick();
  assert.match(text(page.modal()), /Se eliminarán definitivamente 3 documentos/);
});

test('los botones están desactivados si no hay registros y no se ofrecen en Mis documentos', async () => {
  const empty = await openList('borradores', []);
  assert.equal(empty.button(' Archivar todo').props.disabled, true);
  const saved = await openList('documentos', docs(2, 'guardado'));
  assert.equal(saved.button(' Archivar todo'), undefined);
  assert.equal(saved.button(' Eliminar todo'), undefined);
});

test('una búsqueda sin coincidencias permite limpiar sin confundirla con una lista vacía', async () => {
  const page = await openList('documentos', docs(2, 'guardado'));
  page.search('Sin coincidencias');
  const empty = find(page.render(), node => node.props.title === 'No hay resultados para esta búsqueda');
  assert.ok(empty);
  assert.equal(text(empty.props.action), 'Limpiar búsqueda');
  empty.props.action.props.onClick();
  assert.equal(find(page.render(), node => node.props.title === 'No hay resultados para esta búsqueda'), undefined);
  assert.equal(page.calls.length, 0, 'limpiar el filtro no modifica documentos');
});

test('Mis documentos muestra el estado de error recuperable cuando falla la carga inicial',async()=>{
 const message='No se pudo contactar con el servidor. Verifica tu conexión e inténtalo de nuevo.';
 const page=await openList('documentos',[],{loadError:new Error(message)});
 const failure=find(page.render(),node=>node.props.message===message);
 assert.ok(failure);assert.equal(failure.props.retained,false);
 assert.equal(typeof failure.props.onRetry,'function');
 assert.equal(find(page.render(),node=>node.props.title==='Aún no tienes documentos guardados'),undefined);
});
