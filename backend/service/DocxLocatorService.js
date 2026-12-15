const PizZip = require('pizzip');
const { randomBytes } = require('node:crypto');
const HttpError = require('../utils/HttpError');

const PART_PATTERN = /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;
const TAG_PATTERN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[A-Za-z_][\w:.-]*(?:\s[^<>]*?)?\/?>/g;
const XML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function normalizeText(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntity(entity) {
  if (Object.hasOwn(XML_ENTITIES, entity)) return XML_ENTITIES[entity];
  if (/^#x[\da-f]+$/i.test(entity)) {
    const codePoint = Number.parseInt(entity.slice(2), 16);
    return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : null;
  }
  if (/^#\d+$/.test(entity)) {
    const codePoint = Number.parseInt(entity.slice(1), 10);
    return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : null;
  }
  return null;
}

function decodeTextFragment(raw, fragment, absoluteStart) {
  const units = [];
  let index = 0;
  let fragmentOffset = 0;
  while (index < raw.length) {
    const entityMatch = raw[index] === '&' ? /^&([^;]+);/.exec(raw.slice(index)) : null;
    const entityValue = entityMatch ? decodeEntity(entityMatch[1]) : null;
    const value = entityValue ?? String.fromCodePoint(raw.codePointAt(index));
    const sourceLength = entityMatch
      ? entityMatch[0].length
      : value.length;
    for (const character of value) {
      units.push({
        character,
        range: {
          fragment,
          fragmentOffset,
          start: absoluteStart + index,
          end: absoluteStart + index + sourceLength,
        },
      });
      fragmentOffset += 1;
    }
    index += sourceLength;
  }
  return units;
}

function normalizeUnits(units) {
  const characters = [];
  for (const unit of units) {
    if (/\s/u.test(unit.character)) {
      const previous = characters[characters.length - 1];
      if (previous?.character === ' ') {
        previous.ranges.push(unit.range);
        continue;
      }
      characters.push({ character: ' ', ranges: [unit.range] });
      continue;
    }
    characters.push({ character: unit.character, ranges: [unit.range] });
  }
  while (characters[0]?.character === ' ') characters.shift();
  while (characters[characters.length - 1]?.character === ' ') characters.pop();
  return {
    text: characters.map(character => character.character).join(''),
    characters,
  };
}

function paragraphText(xml, start, end, metadata) {
  const innerStart = metadata.openEnd;
  const inner = xml.slice(innerStart, end);
  const units = [];
  const fragments = [];
  const ignoredRanges = [];
  const ignoredPattern = /<(?:w:del|w:moveFrom)\b[^>]*>[\s\S]*?<\/w:(?:del|moveFrom)\s*>/g;
  let ignored = ignoredPattern.exec(inner);
  while (ignored) {
    ignoredRanges.push([ignored.index, ignored.index + ignored[0].length]);
    ignored = ignoredPattern.exec(inner);
  }
  const tokenPattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t\s*>|<(w:tab|w:br|w:cr)\b[^>]*\/>/g;
  let token = tokenPattern.exec(inner);
  while (token) {
    const tokenStart = token.index;
    if (!ignoredRanges.some(([from, to]) => tokenStart >= from && tokenStart < to)) {
      if (token[1] !== undefined) {
        const openingEnd = token[0].indexOf('>') + 1;
        const contentStart = tokenStart + openingEnd;
        const fragmentIndex = fragments.length;
        const fragment = {
          index: fragmentIndex,
          text: '',
        };
        const decoded = decodeTextFragment(
          token[1],
          fragmentIndex,
          innerStart + contentStart,
        );
        fragment.text = decoded.map(unit => unit.character).join('');
        fragments.push(fragment);
        units.push(...decoded);
      } else {
        const sourceStart = innerStart + tokenStart;
        const sourceEnd = sourceStart + token[0].length;
        units.push({
          character: ' ',
          range: {
            fragment: -1,
            fragmentOffset: -1,
            start: sourceStart,
            end: sourceEnd,
          },
        });
      }
    }
    token = tokenPattern.exec(inner);
  }
  const normalized = normalizeUnits(units);
  return {
    ...metadata.location,
    text: normalized.text,
    characters: normalized.characters,
    fragments,
  };
}

function structureFromXml(xml, part) {
  const paragraphs = [];
  const tables = [];
  let paragraphIndex = 0;
  let tableIndex = 0;
  let paragraph = null;
  TAG_PATTERN.lastIndex = 0;
  let token = TAG_PATTERN.exec(xml);
  while (token) {
    const tag = token[0];
    if (tag.startsWith('<!--') || tag.startsWith('<![CDATA[') || tag.startsWith('<?')) {
      token = TAG_PATTERN.exec(xml);
      continue;
    }
    const parsedTag = /^<\s*(\/?)\s*([A-Za-z_][\w:.-]*)/.exec(tag);
    if (!parsedTag) {
      token = TAG_PATTERN.exec(xml);
      continue;
    }
    const closing = Boolean(parsedTag[1]);
    const name = parsedTag[2];
    const selfClosing = /\/\s*>$/.test(tag);
    if (!closing && name === 'w:tbl') {
      const table = { index: tableIndex++, row: -1, cell: -1 };
      tables.push(table);
    } else if (closing && name === 'w:tbl') {
      tables.pop();
    } else if (!closing && name === 'w:tr' && tables.length) {
      const table = tables[tables.length - 1];
      table.row += 1;
      table.cell = -1;
    } else if (!closing && name === 'w:tc' && tables.length) {
      tables[tables.length - 1].cell += 1;
    } else if (!closing && name === 'w:p' && !paragraph) {
      const table = tables[tables.length - 1];
      paragraph = {
        openEnd: token.index + tag.length,
        location: {
          part,
          paragraph: paragraphIndex++,
          table: table?.index ?? -1,
          row: table?.row ?? -1,
          cell: table?.cell ?? -1,
        },
      };
    } else if (closing && name === 'w:p' && paragraph) {
      const result = paragraphText(xml, paragraph.openEnd, token.index, paragraph);
      paragraphs.push(result);
      paragraph = null;
    }
    if (selfClosing && name === 'w:p' && paragraph?.openEnd === token.index + tag.length) {
      paragraphs.push(paragraphText(xml, paragraph.openEnd, paragraph.openEnd, paragraph));
      paragraph = null;
    }
    if (selfClosing && name === 'w:tbl') tables.pop();
    token = TAG_PATTERN.exec(xml);
  }
  return paragraphs;
}

function inspect(buffer) {
  const zip = new PizZip(buffer);
  const parts = Object.keys(zip.files)
    .filter(name => PART_PATTERN.test(name) && !zip.files[name].dir)
    .sort();
  if (!parts.includes('word/document.xml')) {
    throw new Error('El DOCX no contiene word/document.xml');
  }
  const paragraphs = parts.flatMap(part =>
    structureFromXml(zip.file(part).asText(), part),
  );
  return { zip, parts, paragraphs };
}

function occurrences(paragraph, anchor) {
  const needle = normalizeText(anchor);
  if (!needle) return [];
  const found = [];
  let offset = paragraph.text.indexOf(needle);
  while (offset >= 0) {
    found.push({ paragraph, start: offset, end: offset + needle.length });
    offset = paragraph.text.indexOf(needle, offset + 1);
  }
  return found;
}

function makeLocator(candidate) {
  const selected = candidate.paragraph.characters
    .slice(candidate.start, candidate.end)
    .flatMap(character => character.ranges);
  const textRanges = selected.filter(range => range.fragment >= 0);
  const first = textRanges[0];
  const last = textRanges[textRanges.length - 1];
  const locator = {
    parte: candidate.paragraph.part,
    parrafo: candidate.paragraph.paragraph,
    tabla: candidate.paragraph.table,
    fila: candidate.paragraph.row,
    celda: candidate.paragraph.cell,
    inicio: candidate.start,
    fin: candidate.end,
    fragmento_inicio: first?.fragment ?? -1,
    offset_fragmento_inicio: first?.fragmentOffset ?? -1,
    fragmento_fin: last?.fragment ?? -1,
    offset_fragmento_fin: last ? last.fragmentOffset + 1 : -1,
    texto_normalizado: candidate.paragraph.text.slice(candidate.start, candidate.end),
    contexto_antes: candidate.paragraph.text.slice(Math.max(0, candidate.start - 80), candidate.start),
    contexto_despues: candidate.paragraph.text.slice(candidate.end, candidate.end + 80),
  };
  return { ...locator, _sourceRanges: selected };
}

function matchesLocator(candidate, locator, paragraphs = []) {
  const paragraph = candidate.paragraph;
  if (!locator || typeof locator !== 'object') return false;
  if (locator.parte && locator.parte !== paragraph.part) return false;
  if (Number.isInteger(locator.parrafo) && locator.parrafo >= 0 && locator.parrafo !== paragraph.paragraph) return false;
  if (Number.isInteger(locator.tabla) && locator.tabla >= 0 && locator.tabla !== paragraph.table) return false;
  if (Number.isInteger(locator.fila) && locator.fila >= 0 && locator.fila !== paragraph.row) return false;
  if (Number.isInteger(locator.celda) && locator.celda >= 0 && locator.celda !== paragraph.cell) return false;
  if (Number.isInteger(locator.inicio) && locator.inicio >= 0 && locator.inicio !== candidate.start) return false;
  if (Number.isInteger(locator.fin) && locator.fin >= 0 && locator.fin !== candidate.end) return false;
  const paragraphContext = normalizeText(locator.contexto_parrafo);
  if (paragraphContext && paragraphContext !== paragraph.text) return false;
  const paragraphIndex = paragraphs.indexOf(paragraph);
  const previous = normalizeText(locator.contexto_previo);
  const next = normalizeText(locator.contexto_siguiente);
  if (
    previous &&
    (paragraphIndex < 1 || paragraphs[paragraphIndex - 1].part !== paragraph.part ||
      paragraphs[paragraphIndex - 1].text !== previous)
  ) return false;
  if (
    next &&
    (paragraphIndex < 0 || !paragraphs[paragraphIndex + 1] ||
      paragraphs[paragraphIndex + 1].part !== paragraph.part ||
      paragraphs[paragraphIndex + 1].text !== next)
  ) return false;
  const before = normalizeText(locator.contexto_antes);
  const after = normalizeText(locator.contexto_despues);
  if (before && !normalizeText(paragraph.text.slice(0, candidate.start)).endsWith(before)) return false;
  if (after && !normalizeText(paragraph.text.slice(candidate.end)).startsWith(after)) return false;
  const resolved = makeLocator(candidate);
  for (const key of [
    'fragmento_inicio',
    'offset_fragmento_inicio',
    'fragmento_fin',
    'offset_fragmento_fin',
  ]) {
    if (Number.isInteger(locator[key]) && locator[key] >= 0 && locator[key] !== resolved[key]) {
      return false;
    }
  }
  if (
    locator.texto_normalizado &&
    normalizeText(locator.texto_normalizado) !== resolved.texto_normalizado
  ) return false;
  return true;
}

function findCandidate(paragraphs, anchor, requestedLocator) {
  const candidates = paragraphs.flatMap(paragraph => occurrences(paragraph, anchor));
  if (requestedLocator && typeof requestedLocator === 'object') {
    const matches = candidates.filter(candidate =>
      matchesLocator(candidate, requestedLocator, paragraphs),
    );
    if (matches.length === 1) return { candidate: matches[0], ambiguous: false };
    if (matches.length > 1) return { candidate: null, ambiguous: true };
    const hasSelector = Boolean(
      requestedLocator.parte ||
      (Number.isInteger(requestedLocator.parrafo) && requestedLocator.parrafo >= 0) ||
      (Number.isInteger(requestedLocator.inicio) && requestedLocator.inicio >= 0) ||
      requestedLocator.contexto_parrafo ||
      requestedLocator.contexto_previo ||
      requestedLocator.contexto_siguiente ||
      requestedLocator.contexto_antes ||
      requestedLocator.contexto_despues,
    );
    if (hasSelector) {
      if (candidates.length === 1) {
        return { candidate: candidates[0], ambiguous: false, invalidSelector: true };
      }
      return { candidate: null, ambiguous: candidates.length > 1, invalidSelector: true };
    }
  }
  if (candidates.length === 1) return { candidate: candidates[0], ambiguous: false };
  return { candidate: null, ambiguous: candidates.length > 1 };
}

function resolveFields(buffer, fields) {
  const structure = inspect(buffer);
  const resolved = fields.map(field => {
    if (field.ubicacion?.tipo !== 'docx_anchor') return field;
    const marker = `{${field.clave}}`;
    const anchor = normalizeText(field.ubicacion.texto_ancla) || marker;
    const result = findCandidate(
      structure.paragraphs,
      anchor,
      field.ubicacion.docx_locator,
    );
    if (!result.candidate) {
      return {
        ...field,
        requiere_confirmacion_visual: true,
        ubicacion_confirmada: false,
        ubicacion: {
          ...field.ubicacion,
          docx_locator: undefined,
        },
      };
    }
    const locator = makeLocator(result.candidate);
    const { _sourceRanges, ...publicLocator } = locator;
    return {
      ...field,
      ubicacion: {
        ...field.ubicacion,
        texto_ancla: field.ubicacion.texto_ancla || '',
        docx_locator: publicLocator,
      },
    };
  });
  return { ...structure, fields: resolved };
}

function prepareMarkers(zip, fields, values = {}) {
  const structure = inspect(zip.generate({ type: 'nodebuffer' }));
  const partXml = new Map(structure.parts.map(part => [part, zip.file(part).asText()]));
  const replacements = new Map();
  const claimed = [];
  const renderValues = {};
  for (const [fieldIndex, field] of fields.entries()) {
    if (field.ubicacion?.tipo !== 'docx_anchor') continue;
    const anchor = normalizeText(field.ubicacion.texto_ancla);
    if (!anchor) {
      throw new HttpError(
        422,
        `El campo "${field.etiqueta}" no tiene una ubicación DOCX válida`,
        'TEMPLATE_FIELD_ANCHOR_MISSING',
        { clave: field.clave },
      );
    }
    const part = field.ubicacion.docx_locator?.parte;
    const paragraphIndex = field.ubicacion.docx_locator?.parrafo;
    const xml = partXml.get(part);
    const paragraph = structure.paragraphs.find(
      item => item.part === part && item.paragraph === paragraphIndex,
    );
    if (!xml || !paragraph) {
      throw new HttpError(
        422,
        `No se pudo resolver la ubicación de "${field.etiqueta}" en el DOCX. Selecciona el texto correspondiente en la vista previa.`,
        'TEMPLATE_FIELD_ANCHOR_AMBIGUOUS',
        { clave: field.clave },
      );
    }
    const start = field.ubicacion.docx_locator.inicio;
    const end = field.ubicacion.docx_locator.fin;
    const actualText = paragraph.text.slice(start, end);
    if (actualText !== anchor || !matchesLocator(
      { paragraph, start, end },
      field.ubicacion.docx_locator,
      structure.paragraphs,
    )) {
      throw new HttpError(
        422,
        `La ubicación seleccionada para "${field.etiqueta}" ya no coincide con el original`,
        'TEMPLATE_FIELD_LOCATION_INVALID',
        { clave: field.clave },
      );
    }
    const locator = makeLocator({ paragraph, start, end });
    const firstTextRange = locator._sourceRanges.find(range => range.fragment >= 0);
    if (!firstTextRange) {
      throw new HttpError(
        422,
        `No se pudo completar de forma segura la ubicación de "${field.etiqueta}"`,
        'TEMPLATE_FIELD_LOCATION_INVALID',
        { clave: field.clave },
      );
    }
    for (const range of locator._sourceRanges) {
      if (claimed.some(item => item.part === part && range.start < item.end && item.start < range.end)) {
        throw new HttpError(
          422,
          'Dos campos señalan el mismo fragmento del documento. Revisa las ubicaciones antes de publicar.',
          'TEMPLATE_FIELD_LOCATION_OVERLAP',
        );
      }
      claimed.push({ part, start: range.start, end: range.end });
    }
    const markerKey = `__DOCUMIN_${randomBytes(12).toString('hex')}_${fieldIndex}__`;
    const marker = `{${markerKey}}`;
    renderValues[markerKey] = values[field.clave] ?? '';
    const partReplacements = replacements.get(part) || [];
    partReplacements.push({
      ranges: locator._sourceRanges,
      marker,
      firstTextRange,
    });
    replacements.set(part, partReplacements);
  }
  for (const [part, partReplacements] of replacements) {
    let xml = partXml.get(part);
    const operations = partReplacements.flatMap(({ ranges, marker, firstTextRange }) => {
      const unique = [...new Map(
        ranges.map(range => [`${range.start}:${range.end}`, range]),
      ).values()];
      return unique.map(range => ({
        start: range.start,
        end: range.end,
        text: range === firstTextRange ? marker : '',
      }));
    }).sort((a, b) => b.start - a.start);
    for (const operation of operations) {
      xml = xml.slice(0, operation.start) + operation.text + xml.slice(operation.end);
    }
    partXml.set(part, xml);
  }
  for (const [part, xml] of partXml) {
    if (zip.file(part)) zip.file(part, xml);
  }
  return renderValues;
}

function structureForModel(buffer, maxCharacters = 70000) {
  const { paragraphs } = inspect(buffer);
  let remaining = maxCharacters;
  const output = [];
  for (const paragraph of paragraphs) {
    if (!paragraph.text || remaining <= 0) continue;
    const text = paragraph.text.slice(0, Math.min(2000, remaining));
    const entry = {
      parte: paragraph.part,
      parrafo: paragraph.paragraph,
      tabla: paragraph.table,
      fila: paragraph.row,
      celda: paragraph.cell,
      fragmentos: paragraph.fragments.slice(0, 30).map(fragment => ({
        indice: fragment.index,
        texto: fragment.text.slice(0, 300),
      })),
      texto: text,
    };
    const size = JSON.stringify(entry).length;
    if (size > remaining) break;
    remaining -= size;
    output.push(entry);
  }
  return output;
}

module.exports = {
  inspect,
  normalizeText,
  structureForModel,
  resolveFields,
  prepareMarkers,
  findCandidate,
};
