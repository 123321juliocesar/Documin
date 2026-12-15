const test = require('node:test');
const assert = require('node:assert/strict');
const { Document, Paragraph, Packer, Header, Footer, Table, TableRow, TableCell, TextRun } = require('docx');
const PizZip = require('pizzip');
const Scan = require('../service/WordEspaciosService');
const Service = require('../service/WordConversacionService');
const Word = require('../service/WordEdicionService');
const AI = require('../service/AIService');
const Model = require('../model/Documento');

test('escanea puntos separados, elipsis y fragmentos de formato en cuerpo, tablas, encabezados y pies', async t => {
  const source = await Packer.toBuffer(new Document({ sections: [{
    headers: { default: new Header({ children: [new Paragraph('Nombre: . . . . .')] }) },
    footers: { default: new Footer({ children: [new Paragraph('Lugar: …')] }) },
    children: [new Paragraph({ children: [new TextRun({ text: 'DNI: ....', bold: true }), new TextRun('......')] }),
      new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('Pedido: ……………')] })] })] }),
      new Paragraph('Firma: ______________'), new Paragraph('Texto fijo que se conserva.')],
  }] }));
  const scanned = Scan.escanear(source);
  const blanks = scanned.filter(p => p.espacios.length);
  assert.equal(blanks.length, 4);
  assert.ok(blanks.some(p => /header/.test(p.parte)));
  assert.ok(blanks.some(p => /footer/.test(p.parte)));
  assert.equal(blanks.find(p => p.texto.startsWith('DNI')).espacios.length, 1);
  t.mock.method(AI, 'execute', async request => {
    const { parrafos } = JSON.parse(request.messages.at(-1).content);
    return { text: JSON.stringify({ respuesta: 'Completé los datos.', rellenos: parrafos.filter(p => p.espacios.length).map(p => ({
      parte: p.parte, parrafo: p.parrafo, espacio: 0,
      valor: p.texto.startsWith('DNI') ? '00000000' : p.texto.startsWith('Nombre') ? 'Ana Pérez' : p.texto.startsWith('Lugar') ? 'Lima' : '10 mesas',
    })) }) };
  });
  const result = await Service.conversar({ source, draft: {}, mensaje: 'Completa los datos indicados' });
  assert.doesNotThrow(() => Model.manualEdits.parse(result.manualEdits));
  const output = Word.apply(source, result.manualEdits);
  const after = Word.manifest(output);
  for (const expected of ['DNI: 00000000', 'Nombre: Ana Pérez', 'Lugar: Lima', 'Pedido: 10 mesas', 'Firma: ______________', 'Texto fijo que se conserva.']) assert.ok(after.some(p => p.texto === expected), expected);
  const changed = new Set(result.manualEdits.map(edit => edit.parte));
  const oldZip = new PizZip(source), newZip = new PizZip(output);
  for (const name of Object.keys(oldZip.files).filter(name => !oldZip.files[name].dir && !changed.has(name))) assert.deepEqual(newZip.file(name).asNodeBuffer(), oldZip.file(name).asNodeBuffer(), name);
  assert.match(newZip.file('word/document.xml').asText(), /<w:b(?:\s|\/)/);
});

test('los mismos índices en partes distintas no colisionan y se rechazan rutas ajenas al DOCX', () => {
  assert.doesNotThrow(() => Model.manualEdits.parse([
    { parte: 'word/document.xml', parrafo: 0, antes: 'Nombre: ...', despues: 'Nombre: Ana' },
    { parte: 'word/header1.xml', parrafo: 0, antes: 'Nombre: ...', despues: 'Nombre: Ana' },
  ]));
  for (const part of ['../word/document.xml', 'word/../../otro.xml', 'word/styles.xml']) {
    assert.throws(() => Word.validate([{ parte: part, parrafo: 0, antes: '', despues: 'Texto' }]), { code: 'INVALID_MANUAL_EDITS' });
  }
});
