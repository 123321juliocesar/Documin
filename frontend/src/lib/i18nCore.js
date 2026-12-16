// Pure dictionary matching, shared by the DOM translator and its tests.
export const normalizeText = value => String(value).trim().replace(/\s+/g, ' ').replace(/…/g, '...');
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const slot = /\{value(\d+)\}/g;

function patternFor(text, constraints = {}) {
  let pattern = '^', previous = 0;
  const slots = [];
  for (const match of text.matchAll(slot)) {
    pattern += escapePattern(text.slice(previous, match.index)) + '(' + (constraints[match[1]] || '[\\s\\S]*?') + ')';
    slots.push(Number(match[1]));
    previous = match.index + match[0].length;
  }
  return slots.length ? { regex: new RegExp(pattern + escapePattern(text.slice(previous)) + '$'), slots } : null;
}

export function createTranslator(es, qu) {
  const forward = new Map(), reverse = new Map(), patterns = [];
  for (const key of Object.keys(es)) {
    if (!qu[key]) continue;
    const source = normalizeText(es[key]), target = normalizeText(qu[key]);
    // First entry is canonical; split headings can explicitly request another key.
    if (!forward.has(source)) forward.set(source, target);
    if (!reverse.has(target)) reverse.set(target, source);
    // Bulk notices put several values together. Constrain verbs/counts so that
    // multiword nouns remain intact when translating back to Spanish.
    const constraints = {}, translatedConstraints = {};
    if (/^Se \{value0\} \{value1\}/.test(source)) {
      const verbs = ['eliminó', 'eliminaron', 'archivó', 'archivaron', 'eliminará', 'eliminarán', 'archivará', 'archivarán'];
      constraints[0] = verbs.map(escapePattern).join('|');
      translatedConstraints[0] = verbs.map(verb => {
        const verbKey = Object.keys(es).find(candidate => es[candidate] === verb);
        return escapePattern(qu[verbKey] || verb);
      }).sort((a, b) => b.length - a.length).join('|');
      constraints[1] = translatedConstraints[1] = '\\d+';
      if (source.includes(' de {value2}')) constraints[2] = translatedConstraints[2] = '\\d+';
    }
    const from = patternFor(source, constraints), to = patternFor(target, translatedConstraints);
    if (from && to) patterns.push({ source, target, from, to });
  }
  patterns.sort((a, b) => b.source.replace(slot, '').length - a.source.replace(slot, '').length);

  function translate(value, locale = 'qu', key, depth = 0) {
    const text = normalizeText(value);
    if (!text || !/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(text)) return value;
    const map = locale === 'qu' ? forward : reverse;
    let result = key && es[key] && qu[key] ? (locale === 'qu' ? qu[key] : es[key]) : map.get(text);
    if (!result && depth < 5 && text.length <= 4096) {
      for (const entry of patterns) {
        const pattern = locale === 'qu' ? entry.from : entry.to;
        const match = text.match(pattern.regex);
        if (!match) continue;
        const values = new Map(pattern.slots.map((index, position) => [index, match[position + 1]]));
        // Names of documents/files are user data. Keep them verbatim inside UI labels.
        const localizeValues = /^(?:Se |Límite interno|Paginación de|Señal de|Ocultar |Mostrar |\{value0\} Algunos|\{value0\} Quedó)/.test(entry.source);
        result = (locale === 'qu' ? entry.target : entry.source).replace(slot, (_, index) => {
          const part = values.get(Number(index)) ?? '';
          return localizeValues ? translate(part, locale, undefined, depth + 1) : part;
        });
        break;
      }
    }
    if (!result) return value;
    return String(value).match(/^\s*/)[0] + result + String(value).match(/\s*$/)[0];
  }
  return { translate, toSpanish: value => forward.has(normalizeText(value)) ? value : translate(value, 'es') };
}
