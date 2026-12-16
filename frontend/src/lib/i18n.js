import es from '../i18n/es.json';
import qu from '../i18n/qu.json';
import { createTranslator } from './i18nCore.js';

const translator = createTranslator(es, qu);
const originalText = new WeakMap(), writtenText = new WeakMap();
const originalAttributes = new WeakMap(), writtenAttributes = new WeakMap();
const translatedAttributes = ['aria-label', 'aria-description', 'aria-placeholder', 'aria-valuetext', 'aria-roledescription', 'alt', 'placeholder', 'data-placeholder', 'title', 'content', 'label'];
const ignoredText = 'script,style,textarea,code,pre,[contenteditable]:not([contenteditable="false"]),[data-i18n-ignore],.editor-paper,.template-document-pages';
let activeLocale = 'es', initialized = false;
const validationMessages = new WeakMap();

function localizeValidation(input) {
  if (!input.validity || !input.setCustomValidity) return;
  const own = validationMessages.get(input);
  if (own && input.validationMessage !== own) validationMessages.delete(input);
  if (input.validity.customError && !validationMessages.has(input)) return;
  if (validationMessages.has(input)) input.setCustomValidity('');
  const validity = input.validity;
  const source = validity.valueMissing ? (input.matches('select') ? 'Selecciona una opción.' : 'Se requiere completar este campo.')
    : validity.typeMismatch && input.type === 'email' ? 'Introduce un correo electrónico válido.'
    : validity.tooShort || validity.tooLong ? 'El texto no tiene la longitud permitida.'
    : validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch ? 'El valor está fuera del intervalo permitido.'
    : validity.patternMismatch || validity.badInput ? 'Revisa el formato de este campo.' : '';
  if (source) {
    const message = translate(source);
    input.setCustomValidity(message); validationMessages.set(input, message);
  } else validationMessages.delete(input);
}

export function translate(value, locale = activeLocale, key) {
  const source = translator.toSpanish(value);
  return locale === 'qu' ? translator.translate(source, 'qu', key) : (key ? es[key] || source : source);
}

function translateText(node) {
  if (!node?.nodeValue?.trim() || node.parentElement?.closest(ignoredText)) return;
  const current = node.nodeValue;
  if (current !== writtenText.get(node)) originalText.set(node, translator.toSpanish(current));
  const source = originalText.get(node) ?? current;
  const key = node.parentElement?.dataset.i18nKey;
  const next = translate(source, activeLocale, key);
  writtenText.set(node, next);
  if (current !== next) node.nodeValue = next;
}

function translateAttributes(element) {
  if (element.closest('[data-i18n-ignore],.template-document-pages')) return;
  let sources = originalAttributes.get(element), written = writtenAttributes.get(element);
  if (!sources) {
    sources = new Map(); written = new Map();
    originalAttributes.set(element, sources); writtenAttributes.set(element, written);
  }
  const attributes = element.closest('.editor-paper') ? ['data-placeholder'] : [...translatedAttributes];
  // Only button values are labels. Never translate form data or option values.
  if (element.matches('input[type="submit"],input[type="reset"],input[type="button"]')) attributes.push('value');
  for (const name of attributes) {
    if (!element.hasAttribute(name) || (name === 'content' && !element.matches('meta[name="description"],meta[property="og:title"],meta[property="og:description"],meta[name="twitter:title"],meta[name="twitter:description"]'))) continue;
    const current = element.getAttribute(name);
    if (current !== written.get(name)) sources.set(name, translator.toSpanish(current));
    const next = translate(sources.get(name) ?? current);
    written.set(name, next);
    if (current !== next) element.setAttribute(name, next);
  }
}

function translateSubtree(root) {
  if (root.nodeType === Node.TEXT_NODE) { translateText(root); return; }
  if (!(root instanceof Element) || root.closest('script,style,[data-i18n-ignore],.template-document-pages')) return;
  translateAttributes(root);
  if (root.closest('.editor-paper')) {
    root.querySelectorAll('[data-placeholder]').forEach(translateAttributes);
    return;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) translateText(walker.currentNode);
  root.querySelectorAll('*').forEach(translateAttributes);
}

export function setLocale(locale, persist = true) {
  if (!['es', 'qu'].includes(locale)) return;
  activeLocale = locale;
  document.documentElement.lang = locale;
  document.documentElement.dataset.locale = locale;
  const ogLocale = document.querySelector('meta[property="og:locale"]');
  if (ogLocale) ogLocale.content = locale === 'qu' ? 'qu' : 'es_PE';
  if (persist) {
    try { localStorage.setItem('documenta-locale', locale); }
    catch {
      const status = document.querySelector('[data-locale-status]');
      if (status) status.textContent = translate('No se pudo guardar el idioma en este dispositivo.');
    }
  }
  document.querySelectorAll('input[name="documenta-locale"]').forEach(input => { input.checked = input.value === locale; });
  translateSubtree(document.body);
  document.head.querySelectorAll('title,meta').forEach(translateSubtree);
  document.querySelectorAll('input,select,textarea').forEach(input => {
    if (validationMessages.has(input)) localizeValidation(input);
  });
  document.dispatchEvent(new CustomEvent('documenta:locale-change', { detail: { locale } }));
}

export function initializeI18n() {
  if (initialized) return;
  initialized = true;
  let stored;
  try { stored = localStorage.getItem('documenta-locale'); } catch { /* Keep the page usable without storage. */ }
  setLocale(stored === 'qu' ? 'qu' : 'es', false);
  document.addEventListener('change', event => {
    if (event.target.matches('input[name="documenta-locale"]')) setLocale(event.target.value);
  });
  document.addEventListener('invalid', event => localizeValidation(event.target), true);
  const clearValidation = event => {
    const input = event.target;
    if (validationMessages.has(input)) {
      if (input.validationMessage === validationMessages.get(input)) input.setCustomValidity('');
      validationMessages.delete(input);
    }
  };
  document.addEventListener('input', clearValidation, true);
  document.addEventListener('change', clearValidation, true);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') translateText(record.target);
      else if (record.type === 'attributes') translateAttributes(record.target);
      else record.addedNodes.forEach(translateSubtree);
    }
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: [...translatedAttributes, 'value'],
  });
}
