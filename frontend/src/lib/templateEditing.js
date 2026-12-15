export function normalizeDocumentText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// Ambiguous text is never used as an editable target.
export function findUniqueTextMatch(paragraphs, target, context = '') {
  const needle = normalizeDocumentText(target);
  if (!needle) return null;
  const matches = [];
  paragraphs.forEach((paragraph, paragraphIndex) => {
    const text = normalizeDocumentText(paragraph);
    let index = text.indexOf(needle);
    while (index !== -1) {
      matches.push({ paragraphIndex, start: index, length: needle.length });
      index = text.indexOf(needle, index + 1);
    }
  });
  if (matches.length === 1) return matches[0];
  const expected = normalizeDocumentText(context);
  const contextual = expected ? matches.filter(match => normalizeDocumentText(paragraphs[match.paragraphIndex]) === expected) : [];
  return contextual.length === 1 ? contextual[0] : null;
}

export function normalizedTextOffsets(value) {
  const raw = String(value ?? '');
  let text = '';
  const offsets = [];
  for (let index = 0; index < raw.length; index++) {
    if (/\s/.test(raw[index])) {
      if (text && text.at(-1) !== ' ') { text += ' '; offsets.push(index); }
    } else { text += raw[index]; offsets.push(index); }
  }
  if (text.endsWith(' ')) { text = text.slice(0, -1); offsets.pop(); }
  return { text, offsets };
}

export function mergeManualEdit(edits, change) {
  const same = edit => edit.parte === change.parte && edit.parrafo === change.parrafo;
  const previous = edits.find(same);
  const next = { ...previous, ...change, antes: previous && previous.antes !== previous.despues ? previous.antes : change.antes };
  const others = edits.filter(edit => !same(edit));
  return next.despues === next.antes && !Object.keys(next.formato || {}).length ? others : [...others, next];
}

export function annotateWordParagraphs(wordDocument) {
  let index = 0;
  const walk = element => {
    if (element?.type === 'paragraph') {
      element.className = [element.className, 'documenta-paragraph', `documenta-paragraph-${index++}`].filter(Boolean).join(' ');
    }
    for (const child of element?.children || []) walk(child);
  };
  walk(wordDocument.documentPart?.body);
  return index;
}

export function enableParagraphWriting(element, paragraphs, readOnly) {
  const byIndex = new Map(paragraphs.filter(paragraph => paragraph.parte === 'word/document.xml').map(paragraph => [paragraph.parrafo, paragraph]));
  for (const paragraph of element.querySelectorAll('p.documenta-paragraph')) {
    if (readOnly) paragraph.contentEditable = 'false';
    const index = /\bdocumenta-paragraph-(\d+)\b/.exec(paragraph.className)?.[1];
    const source = byIndex.get(Number(index));
    // Never bind a different paragraph or replace drawings with editable text.
    const renderedText = readEditingText(paragraph);
    if (!source || source.editable === false || normalizeDocumentText(renderedText) !== normalizeDocumentText(source.texto) || paragraph.querySelector('img,svg,canvas,math')) continue;
    paragraph.dataset.wordPart = source.parte;
    paragraph.dataset.wordParagraph = String(source.parrafo);
    paragraph.dataset.wordBefore = source.texto;
    paragraph.dataset.wordRenderedBefore = renderedText;
    paragraph.classList.add('documenta-editable');
    paragraph.contentEditable = readOnly ? 'false' : 'plaintext-only';
    paragraph.setAttribute('role', 'textbox');
    paragraph.setAttribute('aria-multiline', 'true');
    paragraph.setAttribute('aria-label', `Texto del documento, párrafo ${source.parrafo + 1}`);
    paragraph.setAttribute('spellcheck', 'true');
  }
}

export function readEditingText(paragraph, inputType = '') {
  let text = String(paragraph.innerText ?? paragraph.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const last = paragraph.lastElementChild;
  if (last?.tagName === 'DIV' && last.childNodes.length === 1 && last.firstChild?.nodeName === 'BR' && text.endsWith('\n\n')) text = text.slice(0, -1);
  if (!paragraph.textContent && text === '\n' && /^(delete|historyUndo)/.test(inputType)) text = '';
  return text;
}

export function manualChangeFromParagraph(paragraph, inputType = '') {
  const before = paragraph.dataset.wordBefore;
  const renderedBefore = paragraph.dataset.wordRenderedBefore ?? before;
  let after = readEditingText(paragraph, inputType);
  const source = Array.from(before), rendered = Array.from(renderedBefore), next = Array.from(after);
  // Keep untouched Word tabs/spacing instead of serializing their visual substitutes.
  if (source.length === rendered.length) {
    let prefix = 0, suffix = 0;
    while (prefix < rendered.length && prefix < next.length && rendered[prefix] === next[prefix]) prefix++;
    while (suffix < rendered.length - prefix && suffix < next.length - prefix && rendered[rendered.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
    after = [...source.slice(0, prefix), ...next.slice(prefix, next.length - suffix), ...source.slice(source.length - suffix)].join('');
  }
  let formato;
  try { formato = JSON.parse(paragraph.dataset.wordFormat || 'null'); } catch { /* Usa el último formato guardado. */ }
  return { parte: paragraph.dataset.wordPart, parrafo: Number(paragraph.dataset.wordParagraph), antes: before, despues: after, ...(formato && Object.keys(formato).length ? { formato } : {}) };
}
