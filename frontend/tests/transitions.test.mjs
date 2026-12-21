import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as settings from '../src/lib/motion.js';
import * as authErrors from '../src/lib/authErrors.js';

async function compile(file) {
  return ts.transpileModule(await readFile(new URL('../src/components/' + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
}
const find = (node, predicate) => !node || typeof node !== 'object' ? null : Array.isArray(node)
  ? node.map(item => find(item, predicate)).find(Boolean) : predicate(node) ? node : find(node.props?.children, predicate);

function hooks() {
  const slots = [], effects = []; let cursor = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    forwardRef: fn => fn, useId: () => 'auth-test', Fragment: Symbol('Fragment'),
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ||= { current: initial }; },
    useEffect(fn, deps) {
      const index = cursor++, previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        slots[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = fn(); });
      }
    },
  };
  React.useLayoutEffect = React.useEffect;
  return { React, render(fn) { cursor = 0; const tree = fn(); while (effects.length) effects.shift()(); return tree; } };
}

async function auth(mode = 'login', failure) {
  const h = hooks(), listeners = new Map(), requests = [], pushed = [], assigned = [], saved = [];
  const location = { pathname: mode === 'register' ? '/registro' : '/ingresar', search: '',
    assign: path => assigned.push(path), replace: path => assigned.push(path) };
  const window = { location, history: { state: null, pushState(state, title, path) { pushed.push(path); location.pathname = path; } },
    addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key), setTimeout: fn => fn() };
  const focused = [];
  const document = { title: '', getElementById: id => ({ focus: () => focused.push(id) }) }, exports = {}, Stub = () => null;
  const api = {
    register: async value => { requests.push(['register', value]); return {}; },
    login: async value => { requests.push(['login', value]); if(failure)throw failure; return { token: 'test-session' }; },
    googleStartUrl: (mode, remember) => { requests.push(['google', mode, remember]); return '/api/auth/google'; },
  };
  vm.runInNewContext(await compile('AuthPage.jsx'), { exports, window, document, location, URLSearchParams, TextEncoder,
    require(name) {
      if (name === 'react') return { __esModule: true, default: h.React, ...h.React };
      if (name.endsWith('/motion.js')) return settings;
      if (name.endsWith('/authErrors.js')) return authErrors;
      if (name.endsWith('/api.js')) return { api, getSession: () => null, saveSession: (...args) => saved.push(args) };
      if (name.endsWith('/feedback.js')) return { emitFeedback: () => 0 };
      if (name.endsWith('/googleAuth.js')) return { googleErrors: {} };
      return new Proxy({ __esModule: true, default: Stub }, { get: (target, key) => target[key] || Stub });
    } });
  const render = () => h.render(() => exports.default({ mode }));
  const go = next => find(render(), node => node.type === 'a' && node.props.href === (next === 'register' ? '/registro' : '/ingresar')
    && Object.hasOwn(node.props, 'aria-current')).props.onClick({ button: 0, preventDefault() {} });
  return { render, go, requests, pushed, assigned, saved, document, focused,
    pop(path) { location.pathname = path; listeners.get('popstate')(); } };
}

test('login/registro cambian sin recargar; Atrás restaura modo y el osito mantiene posición y clave en el árbol', async () => {
  const view = await auth();
  const before = view.render();
  const mascot = tree => find(tree, node => node.props?.className === 'auth-character').props.children[0];
  view.go('register'); const register = view.render();
  assert.deepEqual(view.pushed, ['/registro']); assert.deepEqual(view.assigned, []);
  assert.ok(find(register, node => node.props?.autoComplete === 'given-name'));
  assert.equal(view.document.title, 'Crear cuenta · Documenta IA');
  assert.equal(mascot(register).type, mascot(before).type); assert.equal(mascot(register).props.key, mascot(before).props.key);
  assert.notEqual(find(before, node => node.props?.type === 'email').props.id, find(register, node => node.props?.type === 'email').props.id);
  assert.deepEqual(view.requests, []);
  view.pop('/ingresar'); const login = view.render();
  assert.ok(!find(login, node => node.props?.autoComplete === 'given-name'));
  assert.equal(view.document.title, 'Iniciar sesión · Documenta IA'); assert.equal(view.pushed.length, 1);
});

test('credenciales incorrectas marcan ambos campos y al corregirlas se limpia el error sin perder datos', async () => {
  const view=await auth('login',{code:'INVALID_CREDENTIALS',status:401});
  const input=kind=>find(view.render(),node=>node.props?.autoComplete===kind);
  input('email').props.onChange({target:{value:'ana@example.com'}});
  input('current-password').props.onChange({target:{value:'clave-incorrecta'}});
  await find(view.render(),node=>node.type==='form').props.onSubmit({preventDefault(){}});
  for(const kind of ['email','current-password']){
    const field=input(kind);assert.equal(field.props['aria-invalid'],true);
    assert.ok(field.props['aria-describedby'].endsWith('-error'));
  }
  assert.ok(view.focused.at(-1).endsWith('correo'));
  input('current-password').props.onChange({target:{value:'corregida'}});
  assert.equal(input('email').props['aria-invalid'],undefined);
  assert.equal(input('email').props.value,'ana@example.com');
  assert.equal(find(view.render(),node=>node.props?.role==='alert'),undefined);
});

test('los errores de conexión conservan los datos sin culpar a las credenciales ni reenviar automáticamente', async () => {
  const view=await auth('login',{code:'NETWORK',status:0});
  const input=kind=>find(view.render(),node=>node.props?.autoComplete===kind);
  input('email').props.onChange({target:{value:'ana@example.com'}});
  input('current-password').props.onChange({target:{value:'clave'}});
  await find(view.render(),node=>node.type==='form').props.onSubmit({preventDefault(){}});
  const error=find(view.render(),node=>node.props?.role==='alert');
  assert.ok(error);assert.ok(find(error,node=>node.type==='button'));
  assert.equal(input('email').props['aria-invalid'],undefined);
  assert.equal(input('email').props.value,'ana@example.com');
  assert.equal(view.requests.length,1);
});

test('las validaciones de campo muestran ayuda y el servidor caído no marca campos como incorrectos', () => {
  assert.equal(authErrors.authFieldMessage({valid:false,valueMissing:true}),'Completa este campo.');
  assert.match(authErrors.authFieldMessage({valid:false,typeMismatch:true}),/correo válido/);
  assert.deepEqual(authErrors.describeAuthError({status:503},'login').fields,{});
  assert.equal(authErrors.describeAuthError({status:429},'login').kind,'rate');
  assert.deepEqual(authErrors.describeAuthError({code:'VALIDATION',extras:{fieldErrors:{nombres:['Too small']}}},'register').fields,{nombres:'Revisa los datos de este campo.'});
});

test('un campo obligatorio inválido se asocia con su mensaje de ayuda',async()=>{
 const view=await auth();
 const input=find(view.render(),node=>node.props?.autoComplete==='email');
 find(view.render(),node=>node.type==='form').props.onInvalid({target:{id:input.props.id,validity:{valid:false,valueMissing:true}}});
 const invalid=find(view.render(),node=>node.props?.autoComplete==='email');
 assert.equal(invalid.props['aria-invalid'],true);
 assert.ok(find(view.render(),node=>node.props?.id===invalid.props['aria-describedby']));
 assert.equal(view.requests.length,0);
});

test('Google usa el modo activo y las validaciones y registro tradicional se conservan', async () => {
  const view = await auth(); view.go('register');
  let tree = view.render();
  const input = name => find(tree, node => node.props?.autoComplete === name);
  assert.equal(input('new-password').props.minLength, 10); assert.equal(input('new-password').props.required, true);
  for (const [name, value] of [['given-name', ' Ana '], ['family-name', ' Pérez '], ['email', 'ana@example.com'], ['new-password', 'test-password-123']]) {
    input(name).props.onChange({ target: { value } }); tree = view.render();
  }
  await find(tree, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(view.requests[0][0], 'register'); assert.equal(view.requests[0][1].nombres, 'Ana');
  tree = view.render();
  find(tree, node => node.props?.className?.includes('auth-google') && node.type === 'button').props.onClick();
  assert.deepEqual(view.requests.at(-1), ['google', 'register', false]);
  assert.deepEqual(view.assigned, ['/api/auth/google']);
});

test('el acceso tradicional sigue estableciendo la sesión con la opción Recordarme', async () => {
  const view = await auth(); let tree = view.render();
  for (const [name, value] of [['email', 'ana@example.com'], ['current-password', 'test-password-123']]) {
    find(tree, node => node.props?.autoComplete === name).props.onChange({ target: { value } }); tree = view.render();
  }
  find(tree, node => node.props?.type === 'checkbox').props.onChange({ target: { checked: true } }); tree = view.render();
  await find(tree, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(view.requests[0][0], 'login'); assert.equal(view.saved[0][1], true);
  assert.deepEqual(view.assigned, ['/app']);
});

test('los enlaces conservan abrir en otra pestaña y la dirección se invierte al volver', () => {
  assert.equal(settings.accountDirection('login', 'register'), 1);
  assert.equal(settings.accountDirection('register', 'login'), -1);
  for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) assert.equal(settings.shouldHandleAccountLink({ button: 0, [modifier]: true }), false);
  assert.equal(settings.shouldHandleAccountLink({ button: 1 }), false);
  assert.equal(settings.shouldHandleAccountLink({ button: 0 }), true);
  assert.equal(settings.accountModeForPath('/registro/'), 'register');
  assert.equal(settings.accountModeForPath('/auth/google'), null);
});

test('una vista anima 7px en 220ms sin remontar hijos y cancela la animación anterior', async () => {
  const h = hooks(), exports = {}, calls = []; let reduced = false, stops = 0;
  const scope = { current: { style: {} } }, animate = (...args) => { calls.push(args); return { stop: () => stops++ }; };
  vm.runInNewContext(await compile('Transitions.jsx'), { exports, require(name) {
    if (name === 'react') return { __esModule: true, default: h.React, ...h.React };
    if (name === 'motion/react') return { useAnimate: () => [scope, animate], useReducedMotion: () => reduced, motion: {}, useIsPresent: () => true };
    return settings;
  } });
  const child = { type: 'editor', props: {} };
  const render = key => h.render(() => exports.ViewTransition({ transitionKey: key, children: child }));
  render('inicio'); assert.equal(calls.length, 0);
  const next = render('editor:60');
  assert.equal(next.props.children[0], child); assert.equal(next.props.key, undefined);
  assert.deepEqual(Array.from(calls[0][1].transform), ['translateY(7px)', 'none']); assert.equal(calls[0][2].duration, .22);
  render('editor:60'); assert.equal(calls.length, 1);
  reduced = true; render('plantillas'); assert.equal(stops, 1); assert.equal(calls.length, 1);
  assert.equal(scope.current.style.opacity, '1'); assert.equal(scope.current.style.transform, 'none');
  assert.equal(settings.transitionFor('auth', true).duration, 0);
});

test('el anclaje del osito conserva el margen original sin sumar de nuevo la altura del logotipo', async () => {
  const h = hooks(), exports = {}, listeners = new Map();
  let originalMargin = 90;
  const panel = { style: { marginTop: '', marginBottom: '' }, parentElement: {},
    getBoundingClientRect: () => ({ top: 60 + (parseFloat(panel.style.marginTop) || originalMargin) }) };
  vm.runInNewContext(await compile('Transitions.jsx'), { exports,
    window: { addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key) },
    getComputedStyle: () => ({ marginTop: originalMargin + 'px' }),
    require(name) {
      if (name === 'react') return { __esModule: true, default: h.React, ...h.React };
      if (name === 'motion/react') return { motion: {} };
      return settings;
    } });
  const ref = { current: panel };
  h.render(() => exports.useStablePanel(ref));
  assert.equal(panel.style.marginTop, '90px'); assert.equal(panel.getBoundingClientRect().top, 150);
  originalMargin = 120;
  h.render(() => exports.useStablePanel(ref));
  assert.equal(panel.style.marginTop, '90px', 'el cambio de formulario no mueve el panel');
  listeners.get('resize')(); assert.equal(panel.style.marginTop, '120px');
});

test('el modal conserva Escape, Tab, retorno del foco y vuelve inactivo el contenido de salida', async () => {
  const h = hooks(), exports = {}, listeners = new Map(); let present = true, reduced = false, closed = 0;
  const document = { activeElement: null, addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key) };
  const button = () => ({ getClientRects: () => [{}], focus() { document.activeElement = this; } });
  const previous = button(), first = button(), last = button(); document.activeElement = previous;
  const dialog = { querySelectorAll: () => [first, last] };
  const React = { ...h.React, useRef: () => ({ current: dialog }) };
  vm.runInNewContext(await compile('UI.jsx'), { exports, document, require(name) {
    if (name === 'react') return { __esModule: true, default: React, ...React };
    if (name === 'motion/react') return { motion: { div: 'motion.div', section: 'motion.section' }, useIsPresent: () => present, useReducedMotion: () => reduced };
    if (name.endsWith('/motion.js')) return settings;
    return new Proxy({}, { get: () => () => null });
  } });
  const render = () => h.render(() => exports.Modal({ title: 'Confirmación', children: 'Contenido', onClose: () => closed++ }));
  let tree = render(); assert.equal(document.activeElement, first);
  document.activeElement = last;
  listeners.get('keydown')({ key: 'Tab', preventDefault() {} }); assert.equal(document.activeElement, first);
  listeners.get('keydown')({ key: 'Tab', shiftKey: true, preventDefault() {} }); assert.equal(document.activeElement, last);
  listeners.get('keydown')({ key: 'Escape', preventDefault() {} }); assert.equal(closed, 1);
  assert.equal(tree.props.transition.duration, .18);
  present = false; tree = render();
  assert.equal(tree.props['aria-hidden'], true); assert.equal(tree.props.children[0].props.inert, true);
  assert.equal(document.activeElement, previous); assert.equal(listeners.size, 0);
  reduced = true; tree = render(); assert.equal(tree.props.transition.duration, 0);
});
