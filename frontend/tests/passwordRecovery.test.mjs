import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
const source = await readFile(new URL('../src/components/PasswordRecoveryForm.jsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  return predicate(node) ? node : find(node.props?.children, predicate);
}
function text(node) { return typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : text(node?.props?.children || ''); }
function mount(overrides = {}) {
  let cursor = 0, now = 1700000000000, cleared = 0, sequence = 0;
  const slots = [], effects = [], timers = new Map(), requests = [], exports = {};
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), useId: () => 'recovery-test',
    useState(initial) { const i = cursor++; slots[i] ||= { value: initial }; return [slots[i].value, value => { slots[i].value = typeof value === 'function' ? value(slots[i].value) : value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useEffect(fn, deps) { const i = cursor++, previous = slots[i]; if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) { slots[i] = { deps, cleanup: previous?.cleanup }; effects.push(() => { slots[i].cleanup?.(); slots[i].cleanup = fn(); }); } },
  };
  const api = {
    forgot: async (email, signal) => { requests.push(['send', email, signal]); return { solicitud: 'a'.repeat(64), expiraEn: 300, reenviarEn: 60, mensaje: 'Si el correo está verificado, recibirás un código.' }; },
    verifyRecoveryCode: async (...args) => { requests.push(['verify', ...args]); return { token: 'b'.repeat(64), expiraEn: 600 }; },
    reset: async (...args) => { requests.push(['reset', ...args]); return { mensaje: 'Contraseña actualizada.' }; }, ...overrides,
  };
  const window = { setInterval: fn => { timers.set(++sequence, fn); return sequence; }, clearInterval: id => timers.delete(id), setTimeout: fn => { timers.set(++sequence, fn); return sequence; }, clearTimeout: id => timers.delete(id) };
  const locations = [];
  vm.runInNewContext(code, { exports, AbortController, TextEncoder, Date: { now: () => now }, window, location: { replace: value => locations.push(value) }, require(name) {
    if (name === 'react') return { __esModule: true, default: React, ...React };
    if (name.endsWith('/api.js')) return { api, clearSession: () => { cleared++; } };
    return new Proxy({}, { get: () => () => null });
  } });
  const render = () => { cursor = 0; const tree = exports.default(); while (effects.length) effects.shift()(); return tree; };
  render();
  const view = {
    render, requests, locations, cleared: () => cleared,
    field(label) { const tree=render(), definition=find(tree,item=>item.type==='label'&&text(item)===label);return find(tree,node=>node.type==='input'&&(node.props['aria-label']===label||(definition&&definition.props.htmlFor===node.props.id))); },
    button(label) { return find(render(), node => node.type === 'button' && text(node) === label); },
    form() { return find(render(), node => node.type === 'form'); },
    async submit() { await view.form().props.onSubmit({ preventDefault() {} }); },
    tick(seconds) { now += seconds * 1000; for (const fn of [...timers.values()]) fn(); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
  return view;
}
async function requestCode(view) { view.field('Correo de respaldo').props.onChange({ target: { value: 'RESPALDO@example.test' } }); await view.submit(); }
function paste(view, value) { view.field('Dígito 1 del código').props.onPaste({ preventDefault() {}, clipboardData: { getData: () => value } }); }

test('correo, seis casillas, verificación, confirmación de contraseña y salida segura al login', async () => {
  const view = mount(); await requestCode(view);
  assert.equal(view.requests[0][1], 'respaldo@example.test');
  for (let i = 1; i <= 6; i++) assert.ok(view.field(`Dígito ${i} del código`));
  paste(view, '012345'); await view.submit();
  assert.equal(view.requests[1][0], 'verify'); assert.equal(view.requests[1][2], '012345');
  assert.equal(JSON.stringify(view.render()).includes('b'.repeat(64)), false, 'el token no se muestra en el formulario');
  view.field('Nueva contraseña').props.onChange({ target: { value: 'Nueva-segura-2026!' } });
  view.field('Confirma la nueva contraseña').props.onChange({ target: { value: 'Otra-distinta-2026!' } });
  await view.submit(); assert.match(text(view.render()), /no coinciden/);
  assert.equal(view.requests.filter(item => item[0] === 'reset').length, 0);
  find(view.render(), node => node.type === 'button' && node.props['aria-label'] === 'Mostrar nueva contraseña').props.onClick();
  assert.equal(view.field('Nueva contraseña').props.type, 'text');
  view.field('Confirma la nueva contraseña').props.onChange({ target: { value: 'Nueva-segura-2026!' } });
  await view.submit();
  assert.equal(view.requests[2][0], 'reset'); assert.equal(view.requests[2][2], view.requests[2][3]);
  assert.equal(view.cleared(), 1); assert.match(text(view.render()), /Contraseña actualizada/);
  view.tick(4); assert.deepEqual(view.locations, ['/ingresar?recuperada=1']);
});
test('contador de cinco minutos, reenvío de sesenta segundos e ingreso por pegado', async () => {
  const view = mount(); await requestCode(view);
  assert.equal(view.button('Reenviar código en 1:00').props.disabled, true);
  paste(view, '01-23 45');
  assert.equal(view.field('Dígito 1 del código').props.value, '0'); assert.equal(view.field('Dígito 6 del código').props.value, '5');
  view.tick(301); assert.equal(view.button('Verificar código').props.disabled, true);
  assert.match(text(view.render()), /código ha expirado/);
  await view.button('Reenviar código').props.onClick();
  assert.equal(view.requests.filter(item => item[0] === 'send').length, 2);
  assert.equal(view.field('Dígito 1 del código').props.value, '');
  assert.match(text(view.render()), /5:00/);
});
test('el error de código limpia las casillas y el límite del backend gobierna el reenvío', async () => {
  const view = mount({ verifyRecoveryCode: async () => { throw Object.assign(new Error('Código incorrecto o expirado.'), { code: 'INVALID_RECOVERY_CODE' }); } });
  await requestCode(view); paste(view, '123456'); await view.submit();
  assert.match(text(view.render()), /Código incorrecto/); assert.equal(view.field('Dígito 1 del código').props.value, '');
  const limited = mount({ forgot: async () => { throw Object.assign(new Error('Espera antes de reenviar.'), { extras: { retryAfter: 120 } }); } });
  await requestCode(limited);
  assert.equal(limited.button('Puedes solicitar otro código en 2:00').props.disabled, true);
});
test('evita solicitudes repetidas y cancela al salir sin avanzar con respuestas tardías', async () => {
  let finish, receivedSignal, requests = 0;
  const view = mount({ forgot: async (email, signal) => { requests++; receivedSignal = signal; return new Promise(resolve => { finish = resolve; }); } });
  view.field('Correo de respaldo').props.onChange({ target: { value: 'backup@example.test' } });
  const submit = view.form().props.onSubmit;
  const pending = submit({ preventDefault() {} }); await submit({ preventDefault() {} });
  assert.equal(requests, 1); view.unmount(); assert.equal(receivedSignal.aborted, true);
  finish({ solicitud: 'a'.repeat(64), expiraEn: 300, reenviarEn: 60 }); await pending;
  assert.ok(view.field('Correo de respaldo')); assert.equal(view.field('Dígito 1 del código'), undefined);
});
