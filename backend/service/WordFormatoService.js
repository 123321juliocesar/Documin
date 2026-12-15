const HttpError = require('../utils/HttpError');
const FONTS = ['Arial', 'Calibri', 'Aptos', 'Times New Roman', 'Georgia', 'Verdana', 'Tahoma', 'Courier New'];
const KEYS = ['alineacion', 'fuente', 'tamano', 'negrita', 'cursiva', 'subrayado'];
function validate(format) {
  if (!format || typeof format !== 'object' || Array.isArray(format) || Object.keys(format).some(key => !KEYS.includes(key))
    || (format.alineacion !== undefined && !['left', 'center', 'right', 'justify'].includes(format.alineacion))
    || (format.fuente !== undefined && !FONTS.includes(format.fuente))
    || (format.tamano !== undefined && (!Number.isFinite(format.tamano) || format.tamano < 6 || format.tamano > 96 || !Number.isInteger(format.tamano * 2)))
    || ['negrita', 'cursiva', 'subrayado'].some(key => format[key] !== undefined && typeof format[key] !== 'boolean')) {
    throw new HttpError(400, 'El formato del párrafo no es válido.', 'INVALID_WORD_FORMAT');
  }
}
function setProperty(xml, tag, replacement) {
  const pattern = new RegExp(`<w:${tag}(?=[\\s/>])[^>]*(?:/>|>[\\s\\S]*?</w:${tag}\\s*>)`, 'g');
  return xml.replace(pattern, '') + replacement;
}
function properties(xml, tag, changes) {
  const pattern = new RegExp(`<w:${tag}(?=[\\s/>])[^>]*(?:/>|>[\\s\\S]*?</w:${tag}\\s*>)`);
  const existing = pattern.exec(xml);
  const content = existing ? existing[0].replace(new RegExp(`^<w:${tag}[^>]*>|</w:${tag}\\s*>$`, 'g'), '') : '';
  const next = `<w:${tag}>${changes(content)}</w:${tag}>`;
  return existing ? xml.replace(pattern, next) : xml.replace(/^(<[^>]+>)/, `$1${next}`);
}
function runProperties(xml, format) {
  for (const [key, tag] of [['negrita', 'b'], ['cursiva', 'i']]) {
    if (format[key] !== undefined) {
      xml = setProperty(xml, tag, `<w:${tag} w:val="${format[key] ? '1' : '0'}"/>`);
      xml = setProperty(xml, `${tag}Cs`, `<w:${tag}Cs w:val="${format[key] ? '1' : '0'}"/>`);
    }
  }
  if (format.subrayado !== undefined) xml = setProperty(xml, 'u', `<w:u w:val="${format.subrayado ? 'single' : 'none'}"/>`);
  if (format.fuente !== undefined) xml = setProperty(xml, 'rFonts', `<w:rFonts w:ascii="${format.fuente}" w:hAnsi="${format.fuente}" w:eastAsia="${format.fuente}" w:cs="${format.fuente}"/>`);
  if (format.tamano !== undefined) {
    xml = setProperty(xml, 'sz', `<w:sz w:val="${format.tamano * 2}"/>`);
    xml = setProperty(xml, 'szCs', `<w:szCs w:val="${format.tamano * 2}"/>`);
  }
  return xml;
}
function apply(xml, format) {
  validate(format);
  if (/^<w:p(?=[\s/>])[^>]*\/>$/.test(xml)) xml = xml.replace(/\/>$/, '></w:p>');
  const inline = ['fuente', 'tamano', 'negrita', 'cursiva', 'subrayado'].some(key => format[key] !== undefined);
  xml = properties(xml, 'pPr', content => {
    if (format.alineacion) {
      content = setProperty(content, 'jc', '');
      const jc = `<w:jc w:val="${format.alineacion === 'justify' ? 'both' : format.alineacion}"/>`;
      content = /<w:(?:rPr|sectPr|pPrChange)(?=[\s/>])/.test(content) ? content.replace(/<w:(?:rPr|sectPr|pPrChange)(?=[\s/>])/, match => jc + match) : content + jc;
    }
    if (inline) {
      if (/<w:rPr(?=[\s/>])/.test(content)) content = properties(`<wrapper>${content}</wrapper>`, 'rPr', value => runProperties(value, format)).replace(/^<wrapper>|<\/wrapper>$/g, '');
      else {
        const rPr = `<w:rPr>${runProperties('', format)}</w:rPr>`;
        content = /<w:(?:sectPr|pPrChange)(?=[\s/>])/.test(content) ? content.replace(/<w:(?:sectPr|pPrChange)(?=[\s/>])/, match => rPr + match) : content + rPr;
      }
    }
    return content;
  });
  if (inline) xml = xml.replace(/<w:r(?=[\s>])[^>]*>[\s\S]*?<\/w:r\s*>/g, run => properties(run, 'rPr', content => runProperties(content, format)));
  return xml;
}
module.exports = { validate, apply };
