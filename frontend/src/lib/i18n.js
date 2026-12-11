import es from '../i18n/es.json';
import qu from '../i18n/qu.json';

const translations = new Map(
  Object.keys(es).map((key) => [normalize(es[key]), qu[key]]),
);
const originalText = new WeakMap();
const writtenText = new WeakMap();
const originalAttributes = new WeakMap();
const writtenAttributes = new WeakMap();
const translatedAttributes = ['aria-label', 'aria-description', 'alt', 'placeholder', 'title', 'content'];
let activeLocale = 'es';

function normalize(value) {
  return value.trim().replace(/\s+/g, ' ');
}

function withWhitespace(original, translated) {
  const leading = original.match(/^\s*/)?.[0] || '';
  const trailing = original.match(/\s*$/)?.[0] || '';
  return `${leading}${translated}${trailing}`;
}

function translateText(node) {
  const current = node.nodeValue;
  if (!current) return;

  if (current !== writtenText.get(node)) originalText.set(node, current);
  const source = originalText.get(node) || current;
  const translated = activeLocale === 'qu' ? translations.get(normalize(source)) : null;
  const next = translated ? withWhitespace(source, translated) : source;
  writtenText.set(node, next);
  if (current !== next) node.nodeValue = next;
}

function translateAttributes(element) {
  let sources = originalAttributes.get(element);
  let written = writtenAttributes.get(element);
  if (!sources) {
    sources = new Map();
    written = new Map();
    originalAttributes.set(element, sources);
    writtenAttributes.set(element, written);
  }

  for (const name of translatedAttributes) {
    if (!element.hasAttribute(name)) continue;
    const current = element.getAttribute(name);
    if (current !== written.get(name)) sources.set(name, current);
    const source = sources.get(name) || current;
    const translated = activeLocale === 'qu' ? translations.get(normalize(source)) : null;
    const next = translated || source;
    written.set(name, next);
    if (current !== next) element.setAttribute(name, next);
  }
}

function translateDocument() {
  document.documentElement.lang = activeLocale;
  document.documentElement.dataset.locale = activeLocale;
  const ogLocale = document.querySelector('meta[property="og:locale"]');
  if (ogLocale) ogLocale.content = activeLocale === 'qu' ? 'qu' : 'es_PE';
  document.head.querySelectorAll('meta').forEach(translateAttributes);

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue?.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest('script,style,textarea,[contenteditable="true"],.editor-paper')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  while (walker.nextNode()) translateText(walker.currentNode);
  document.body.querySelectorAll('*').forEach(translateAttributes);

  const title = document.querySelector('head title');
  if (title) translateText(title.firstChild);
}

function setLocale(locale, persist = true) {
  if (locale !== 'es' && locale !== 'qu') return;
  activeLocale = locale;
  if (persist) {
    try {
      localStorage.setItem('documenta-locale', locale);
    } catch (error) {
      console.error('No se pudo guardar el idioma seleccionado.', error);
      const status = document.querySelector('[data-locale-status]');
      if (status) status.textContent = 'No se pudo guardar el idioma en este dispositivo.';
    }
  }

  document.querySelectorAll('input[name="documenta-locale"]').forEach((input) => {
    input.checked = input.value === locale;
  });
  translateDocument();
}

export function initializeI18n() {
  const storedLocale = (() => {
    try {
      return localStorage.getItem('documenta-locale');
    } catch (error) {
      console.error('No se pudo recuperar el idioma seleccionado.', error);
      return null;
    }
  })();

  setLocale(storedLocale === 'qu' ? 'qu' : 'es', false);
  document.querySelectorAll('input[name="documenta-locale"]').forEach((input) => {
    input.addEventListener('change', () => setLocale(input.value));
  });

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') translateText(record.target);
      if (record.type === 'attributes') translateAttributes(record.target);
      record.addedNodes?.forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) translateText(node);
        else if (node instanceof Element) {
          translateAttributes(node);
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) translateText(walker.currentNode);
          node.querySelectorAll('*').forEach(translateAttributes);
        }
      });
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: translatedAttributes,
  });
}
