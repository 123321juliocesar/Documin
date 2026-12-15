import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/AdminPanel.jsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: 'AdminPanel.jsx',
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React,
    esModuleInterop: true,
  },
}).outputText;

function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const result = find(child, predicate);
      if (result) return result;
    }
    return null;
  }
  return predicate(node) ? node : find(node.props?.children, predicate);
}

function text(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(text).join('');
  return node && typeof node === 'object' ? text(node.props?.children) : '';
}

// Run the real component's handlers without a browser or provider connection.
// Only React hooks, child views and HTTP are replaced; analysis logic is unchanged.
async function openPanel() {
  const slots = [];
  const effects = [];
  const notifications = [];
  const analyses = [];
  const saves = [];
  let cursor = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: Symbol('Fragment'),
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, update => {
        slots[index].value = typeof update === 'function' ? update(slots[index].value) : update;
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { current: initial };
      return slots[index];
    },
    useEffect(effect, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(previous.deps[i], value))) {
        slots[index] = { deps };
        effects.push(() => {
          previous?.cleanup?.();
          slots[index].cleanup = effect();
        });
      }
    },
  };
  const TemplateSetupModal = () => null;
  const Stub = () => null;
  const api = {
    newTemplate: async form => { saves.push(form); return { id_plantilla: 12 }; },
    types: async () => [{ id_tipo_documento: 1, nombre: 'Contrato' }],
    templates: async () => [], users: async () => [], roles: async () => [],
    analyzeTemplate(form, signal) {
      return new Promise((resolve, reject) => analyses.push({ form, signal, resolve, reject }));
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, AbortController, FormData,
    require(name) {
      if (name === 'react') return { __esModule: true, default: React, ...React };
      if (name.endsWith('/api.js')) return { api, getSession: () => null };
      if (name.endsWith('/aiQuota.js')) return { formatAiQuota: () => '', formatAiQuotaError: error => error.message };
      if (name.endsWith('/TemplateSetupModal.jsx')) return { __esModule: true, default: TemplateSetupModal };
      return new Proxy({ __esModule: true, default: Stub }, { get: (object, key) => object[key] || Stub });
    },
  });
  function render() {
    cursor = 0;
    const tree = exports.default({ notify: (...args) => notifications.push(args), refresh() {} });
    while (effects.length) effects.shift()();
    return tree;
  }
  render();
  await new Promise(setImmediate);
  const panel = render();
  const open = find(panel, node => node.type === 'button' && text(node).includes('Nueva plantilla'));
  assert.ok(open, 'loaded panel has the create-template action');
  open.props.onClick();
  function modal() {
    return find(render(), node => node.type === TemplateSetupModal)?.props;
  }
  const file = new File(['original'], 'contrato.docx');
  assert.equal(modal().onOriginalFile(file), true);
  return { modal, render, file, analyses, notifications, saves };
}

const result = label => ({ estructura: { campos: [{ clave: label, etiqueta: label }] } });

test('rapid duplicate analysis actions send one request and accept the current result', async () => {
  const panel = await openPanel();
  const props = panel.modal();
  const first = props.onAnalyze();
  const duplicate = props.onAnalyze();
  assert.equal(panel.analyses.length, 1, 'the ref guard applies before React rerenders');
  assert.equal(panel.modal().analyzing, true);
  assert.equal(panel.analyses[0].form.get('archivo').name, panel.file.name);
  panel.analyses[0].resolve(result('actual'));
  await Promise.all([first, duplicate]);
  assert.equal(panel.modal().template.estructura.campos[0].clave, 'actual');
  assert.equal(panel.modal().analyzing, false);
  assert.equal(panel.modal().busy, false);
});

test('cancel preserves the selected file and an old result cannot replace or finish a newer analysis', async () => {
  const panel = await openPanel();
  const first = panel.modal().onAnalyze();
  panel.modal().onCancelAnalysis();
  assert.equal(panel.analyses[0].signal.aborted, true);
  assert.equal(panel.modal().templateFile, panel.file);
  assert.equal(panel.modal().analyzing, false);
  assert.match(panel.modal().analysisError, /cancelado/i);
  const second = panel.modal().onAnalyze();
  assert.equal(panel.analyses.length, 2);
  panel.analyses[0].resolve(result('obsoleto'));
  await first;
  assert.equal(panel.modal().template.estructura.campos.length, 0);
  assert.equal(panel.modal().analyzing, true, 'old finally must not release the newer request');
  assert.equal(panel.modal().busy, true);
  assert.equal(panel.notifications.length, 0);
  panel.analyses[1].resolve(result('actual'));
  await second;
  assert.equal(panel.modal().template.estructura.campos[0].clave, 'actual');
  assert.equal(panel.modal().analyzing, false);
});

test('closing the modal aborts analysis and ignores late errors or successful results', async t => {
  for (const settle of ['resolve', 'reject']) {
    await t.test(settle, async () => {
      const panel = await openPanel();
      const pending = panel.modal().onAnalyze();
      panel.modal().onClose();
      assert.equal(panel.analyses[0].signal.aborted, true);
      assert.equal(panel.modal(), undefined);
      if (settle === 'resolve') panel.analyses[0].resolve(result('obsoleto'));
      else panel.analyses[0].reject(new Error('late provider error'));
      await pending;
      assert.equal(panel.modal(), undefined);
      assert.equal(panel.notifications.length, 0);
      const open = find(panel.render(), node => node.type === 'button' && text(node).includes('Nueva plantilla'));
      open.props.onClick();
      assert.equal(panel.modal().template.estructura.campos.length, 0);
      assert.equal(panel.modal().analyzing, false);
      assert.equal(panel.modal().busy, false);
    });
  }
});


test('the original template saves with zero fields and no analysis request', async () => {
  const panel = await openPanel();
  panel.modal().onChange({ nombre: 'Contrato original' });
  await panel.modal().onSubmit({ preventDefault() {} });
  assert.equal(panel.analyses.length, 0);
  assert.equal(panel.saves.length, 1);
  const data = JSON.parse(panel.saves[0].get('datos'));
  assert.equal(data.id_tipo_documento, 1);
  assert.equal(data.nombre, 'Contrato original');
  assert.equal(data.estructura.modo, 'campos');
  assert.deepEqual(data.estructura.campos, []);
  assert.equal(data.estructura.analisis_confirmado, false);
  assert.equal(panel.saves[0].get('archivo').name, panel.file.name);
});

test('saving existing fields still requires their locations to be confirmed', async () => {
  const panel = await openPanel();
  panel.modal().onChange({ nombre: 'Contrato con campos' });
  panel.modal().onSchemaChange({ campos: [{
    clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto',
    requiere_confirmacion_visual: true, ubicacion_confirmada: false,
  }], modo: 'campos' });
  panel.modal().onSchemaChange({ analisis_confirmado: true });
  await panel.modal().onSubmit({ preventDefault() {} });
  assert.equal(panel.saves.length, 0);
  assert.equal(panel.analyses.length, 0);
  assert.match(panel.notifications.at(-1)[0], /Confirma visualmente/);
});

const setupSource = await readFile(new URL('../src/components/TemplateSetupModal.jsx', import.meta.url), 'utf8');
const setupCompiled = ts.transpileModule(setupSource, {
  fileName: 'TemplateSetupModal.jsx',
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React,
    esModuleInterop: true,
  },
}).outputText;

function renderSetup(props) {
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: Symbol('Fragment'),
    useState: initial => [initial, () => {}],
    useRef: initial => ({ current: initial }),
    useEffect() {},
  };
  const Stub = () => null;
  const exports = {};
  vm.runInNewContext(setupCompiled, {
    exports,
    require(name) {
      if (name === 'react') return { __esModule: true, default: React, ...React };
      return new Proxy({ __esModule: true, default: Stub }, { get: (object, key) => object[key] || Stub });
    },
  });
  return exports.default(props);
}

test('selecting the original does not run analysis and the original can be saved immediately', () => {
  const file = new File(['original'], 'contrato.docx');
  const calls = { selected: [], analyses: [] };
  const tree = renderSetup({
    template: { nombre: 'Contrato', id_tipo_documento: 1, estructura: {
      modo: 'campos', campos: [], analisis_confirmado: false,
    } },
    types: [], refs: [], templateFile: file,
    onOriginalFile: selected => { calls.selected.push(selected); return true; },
    onAnalyze: selected => calls.analyses.push(selected),
  });
  const input = find(tree, node => node.type === 'input' && node.props.id === 'template-original-file');
  input.props.onChange({ target: { files: [file] } });
  assert.deepEqual(calls.selected, [file]);
  assert.equal(calls.analyses.length, 0);
  const save = find(tree, node => node.type === 'button' && node.props.type === 'submit');
  assert.equal(save.props.disabled, false);
  const analyze = find(tree, node => node.type === 'button' && text(node).includes('Analizar campos (opcional)'));
  assert.ok(analyze);
  analyze.props.onClick();
  assert.deepEqual(calls.analyses, [file]);
});
