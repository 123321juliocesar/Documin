const Word = require('./WordEdicionService');

function escanearParrafos(paragraphs) {
  return paragraphs.map(paragraph => {
    const signatureLine = /^\s*_{3,}\s*$/.test(paragraph.texto);
    const matches = signatureLine ? [] : [...paragraph.texto.matchAll(/\{\{?\s*[a-zA-Z][a-zA-Z0-9_]{0,79}\s*\}?\}|[.…·_](?:[ \t\u00a0]*[.…·_]){2,}|…/g)];
    const spans = matches.filter(match => !/(?:firma|huella|signature)\s*[:：]?\s*$/i.test(paragraph.texto.slice(Math.max(0, match.index - 40), match.index)));
    return { ...paragraph, espacios: spans.map((match, index) => ({
      indice: index, inicio: match.index, fin: match.index + match[0].length,
      longitud_maxima: match[0].replace(/\s/g, '').length > 100 || /fundamento|pedido|peticion|contenido/i.test(match[0]) ? 2000 : 500,
    })) };
  });
}

function escanear(source) { return escanearParrafos(Word.manifest(source)); }

module.exports = { escanear, escanearParrafos };
