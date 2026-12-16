import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { createTranslator, normalizeText } from '../src/lib/i18nCore.js';

const es = JSON.parse(await readFile(new URL('../src/i18n/es.json', import.meta.url), 'utf8'));
const qu = JSON.parse(await readFile(new URL('../src/i18n/qu.json', import.meta.url), 'utf8'));
const translator = createTranslator(es, qu);

test('ambos catálogos tienen las mismas claves, traducciones y variables completas', () => {
  assert.deepEqual(Object.keys(es).sort(), Object.keys(qu).sort());
  for (const key of Object.keys(es)) {
    assert.ok(es[key]?.trim() && qu[key]?.trim(), key);
    assert.deepEqual(es[key].match(/\{\w+\}/g)?.sort(), qu[key].match(/\{\w+\}/g)?.sort(), key);
    assert.equal(translator.toSpanish(es[key]), es[key], key);
    if (!es[key].includes('{value')) assert.equal(normalizeText(translator.translate(es[key], 'qu', key)), normalizeText(qu[key]), key);
  }
});

test('los avisos, contadores, errores, fechas y etiquetas variables se traducen en ambos sentidos', () => {
  const phrases = [
    'Continuar con Google', 'No se pudo cargar el documento.', 'Ir a la página 42',
    'Paginación de documentos recientes', '24 resultados', 'Reenviar código en 0:53',
    'Dígito 3 del código', 'El código vence en 4:59. Máximo 3 intentos.',
    'Reenviar en 59 s', '75 por ciento', '16 dic. 2026',
    'Se eliminaron 6 de 8 documentos archivados.',
    'Se archivó 1 de 2 borradores.',
    'Se eliminará definitivamente 1 documento archivado, sus versiones y archivos asociados. Esta acción no se puede deshacer.',
    'Se archivarán 12 borradores. Podrás restaurarlos desde Archivados.',
    'Ocultar confirma la nueva contraseña',
    'Código incorrecto o expirado. Tienes un máximo de 3 intentos; después debes solicitar uno nuevo.',
    'Límite interno de Gemini para edición conversacional: quedan 3 solicitudes esta hora y 4 en 24 horas. Próxima liberación: 16/12/26, 12:00 (hora local).',
  ];
  for (const source of phrases) {
    const target = translator.translate(source);
    assert.notEqual(target, source, source);
    assert.equal(translator.toSpanish(target), source, source);
    assert.equal(translator.translate(translator.toSpanish(target)), target, source);
  }
  assert.equal(translator.translate('Conectando con Google…'), translator.translate('Conectando con Google...'));
  assert.equal(translator.translate('Preguntas'), 'Tapukuykuna');
  assert.equal(translator.translate('Preguntas', 'qu', 'frequentQuestions'), 'Sapa kuti');
  assert.ok(!translator.translate('Ocultar confirma la nueva contraseña').includes('contraseña'));
});

test('los nombres, números, marcadores y contenidos propios conservan su valor', () => {
  for (const name of ['Solicitud de María', 'Nombre', '<img src=x onerror=alert(1)>']) {
    const source = `Quitar ${name}`;
    const target = translator.translate(source);
    assert.ok(target.includes(name));
    assert.equal(translator.toSpanish(target), source);
  }
  assert.equal(translator.translate('Mi documento escrito en español'), 'Mi documento escrito en español');
  assert.equal(translator.translate('12345678'), '12345678');
  assert.ok(translator.translate('___________ o {nombre_cliente}').includes('{nombre_cliente}'));
});

// A small DOM fixture exercises mutations without adding a browser dependency.
class TextNode {
  constructor(value) { this.nodeType = 3; this.nodeValue = value; this.parentElement = null; }
}
class Element {
  constructor(tag, attrs = {}, children = []) {
    this.nodeType = 1; this.tag = tag; this.attrs = { ...attrs }; this.dataset = {};
    this.children = children; children.forEach(child => { child.parentElement = this; });
    if (attrs['data-i18n-key']) this.dataset.i18nKey = attrs['data-i18n-key'];
  }
  get firstChild() { return this.children[0]; }
  matches(selector) {
    return selector.split(',').some(part => {
      if (part === '*') return true;
      if (part === '[contenteditable]:not([contenteditable="false"])') return this.hasAttribute('contenteditable') && this.attrs.contenteditable !== 'false';
      if (part.startsWith('.')) return (this.attrs.class || '').split(' ').includes(part.slice(1));
      const tag = part.match(/^[\w-]+/)?.[0];
      if (tag && tag !== this.tag) return false;
      const attributes = [...part.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];
      return (Boolean(tag) || attributes.length > 0) && attributes.every(([, key, value]) => this.hasAttribute(key) && (value === undefined || this.attrs[key] === value));
    });
  }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector); }
  querySelectorAll(selector) {
    return this.children.flatMap(child => child instanceof Element ? [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)] : []);
  }
  getAttribute(name) { return this.attrs[name] ?? null; }
  hasAttribute(name) { return name in this.attrs; }
  setAttribute(name, value) { this.attrs[name] = value; }
}
const label = (text, attrs) => new Element('span', attrs, [new TextNode(text)]);
async function domFixture() {
  const title = new Element('title', {}, [new TextNode('Iniciar sesión · Documenta IA')]);
  const description = new Element('meta', { name: 'description', content: es.homePageDescription });
  const head = new Element('head', {}, [title, description]);
  const button = label('Continuar con Google', { title: 'Continuar con Google' });
  const editor = new Element('div', { class: 'editor-paper' }, [label('Nombre')]);
  editor.firstChild.setAttribute('data-placeholder', 'Escribe aquí tu documento o genera un borrador con IA...');
  const template = new Element('div', { class: 'template-document-pages' }, [label('Documento')]);
  const editable = new Element('div', { contenteditable: 'true' }, [new TextNode('Enviar')]);
  const ignored = new Element('div', { 'data-i18n-ignore': '' }, [label('Nombre')]);
  const input = new Element('input', { placeholder: 'Correo electrónico', value: 'nombre@correo.com' });
  const body = new Element('body', {}, [button, editor, template, editable, ignored, input]);
  const html = new Element('html', {}, [head, body]);
  const listeners = new Map(); let mutation;
  const document = {
    head, body, documentElement: html,
    querySelector: selector => html.querySelectorAll(selector)[0],
    querySelectorAll: selector => html.querySelectorAll(selector),
    addEventListener(type, callback) { const list = listeners.get(type) || []; list.push(callback); listeners.set(type, list); },
    dispatchEvent(event) { listeners.get(event.type)?.forEach(callback => callback(event)); },
    createTreeWalker(root) {
      const nodes = [];
      const visit = node => node instanceof TextNode ? nodes.push(node) : node.children?.forEach(visit);
      root.children?.forEach(visit); let cursor = -1;
      return { nextNode() { return nodes[++cursor]; }, get currentNode() { return nodes[cursor]; } };
    },
  };
  const source = await readFile(new URL('../src/lib/i18n.js', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {}, storage = new Map();
  vm.runInNewContext(code, {
    exports, document, Element, Node: { TEXT_NODE: 3 }, NodeFilter: { SHOW_TEXT: 4 },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    MutationObserver: class { constructor(callback) { mutation = callback; } observe() {} },
    require(name) { return name.endsWith('es.json') ? es : name.endsWith('qu.json') ? qu : { createTranslator }; },
  });
  exports.initializeI18n();
  return { ...exports, document, button, input, title, description, editor, template, editable, ignored,
    mutate: records => mutation(records), storage };
}

test('el idioma cambia repetidamente sin tocar datos, documentos ni contenido editable, incluso al llegar mutaciones', async () => {
  const dom = await domFixture();
  for (let index = 0; index < 3; index++) {
    dom.setLocale('qu');
    assert.equal(dom.button.firstChild.nodeValue, 'Google-wan qatipay');
    assert.equal(dom.button.getAttribute('title'), 'Google-wan qatipay');
    assert.equal(dom.input.getAttribute('placeholder'), qu.email);
    assert.equal(dom.input.getAttribute('value'), 'nombre@correo.com');
    assert.equal(dom.editor.firstChild.getAttribute('data-placeholder'), translator.translate('Escribe aquí tu documento o genera un borrador con IA...'));
    assert.equal(dom.title.firstChild.nodeValue, qu.signInPageTitle);
    dom.setLocale('es');
    assert.equal(dom.button.firstChild.nodeValue, 'Continuar con Google');
    assert.equal(dom.button.getAttribute('title'), 'Continuar con Google');
    assert.equal(dom.title.firstChild.nodeValue, es.signInPageTitle);
  }
  dom.setLocale('qu');
  const late = label('24 resultados'); dom.document.body.children.push(late); late.parentElement = dom.document.body;
  dom.mutate([{ type: 'childList', addedNodes: [late] }]);
  assert.equal(late.firstChild.nodeValue, '24 tarisqakuna');
  dom.button.firstChild.nodeValue = 'Conectando con Google...';
  dom.mutate([{ type: 'characterData', target: dom.button.firstChild }]);
  assert.equal(dom.button.firstChild.nodeValue, 'Google-man tinkuchkan...');
  dom.title.firstChild.nodeValue = 'Crear cuenta · Documenta IA';
  dom.mutate([{ type: 'characterData', target: dom.title.firstChild }]);
  assert.equal(dom.title.firstChild.nodeValue, qu.registerPageTitle);
  for (const root of [dom.editor, dom.template, dom.editable, dom.ignored]) {
    const before = root.firstChild instanceof TextNode ? root.firstChild.nodeValue : root.firstChild.firstChild.nodeValue;
    dom.mutate([{ type: 'childList', addedNodes: [root] }]);
    assert.equal(root.firstChild instanceof TextNode ? root.firstChild.nodeValue : root.firstChild.firstChild.nodeValue, before);
  }
  const freshQu = label('Google-wan qatipay');
  dom.document.body.children.push(freshQu); freshQu.parentElement = dom.document.body;
  dom.mutate([{ type: 'childList', addedNodes: [freshQu] }]);
  dom.setLocale('es');
  assert.equal(freshQu.firstChild.nodeValue, 'Continuar con Google');
  assert.equal(late.firstChild.nodeValue, '24 resultados');
  assert.equal(dom.button.firstChild.nodeValue, 'Conectando con Google...');
  assert.equal(dom.storage.get('documenta-locale'), 'es');
});

test('los avisos nativos respetan las restricciones, cambian de idioma y se limpian al corregir el campo', async () => {
  const dom = await domFixture(), field = dom.input;
  let custom = '';
  field.validity = { valueMissing: true };
  field.setCustomValidity = message => { custom = message; field.validity.customError = Boolean(message); };
  Object.defineProperty(field, 'validationMessage', { get: () => custom });
  dom.setLocale('qu');
  dom.document.dispatchEvent({ type: 'invalid', target: field });
  assert.equal(custom, 'Kay pampata hunt’apay.'.replace('’', "'"));
  dom.setLocale('es'); assert.equal(custom, 'Se requiere completar este campo.');
  dom.document.dispatchEvent({ type: 'input', target: field }); assert.equal(custom, '');
  field.setCustomValidity('Validación propia');
  dom.document.dispatchEvent({ type: 'invalid', target: field }); assert.equal(custom, 'Validación propia');
});
