const test = require('node:test');
const assert = require('node:assert/strict');
const { Document, Paragraph, Packer, TextRun } = require('docx');
const PizZip = require('pizzip');
const Word = require('../service/WordEdicionService');
const Model = require('../model/Documento');

test('el formato se exporta a Word aunque el texto no cambie y conserva párrafos y partes ajenas', async () => {
  const source = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun({ text: 'Título', bold: true })] }), new Paragraph('Otro párrafo')] }] }));
  const edit = { parte: 'word/document.xml', parrafo: 0, antes: 'Título', despues: 'Título', formato: { alineacion: 'center', fuente: 'Georgia', tamano: 18, negrita: false, cursiva: true, subrayado: true } };
  assert.doesNotThrow(() => Model.manualEdits.parse([edit]));
  const output = Word.apply(source, [edit]);
  assert.deepEqual(Word.manifest(output).map(p => p.texto), ['Título', 'Otro párrafo']);
  const oldZip = new PizZip(source), zip = new PizZip(output), xml = zip.file('word/document.xml').asText();
  assert.match(xml, /<w:jc w:val="center"\/>/);
  assert.match(xml, /<w:rFonts[^>]*w:ascii="Georgia"/);
  assert.match(xml, /<w:sz w:val="36"\/>/);
  assert.match(xml, /<w:b w:val="0"\/>/);
  assert.match(xml, /<w:i w:val="1"\/>/);
  assert.match(xml, /<w:u w:val="single"\/>/);
  assert.equal((xml.match(/<w:jc /g) || []).length, 1);
  for (const name of Object.keys(oldZip.files).filter(name => !oldZip.files[name].dir && name !== 'word/document.xml')) assert.deepEqual(zip.file(name).asNodeBuffer(), oldZip.file(name).asNodeBuffer(), name);
});

test('cambiar texto y formato juntos conserva saltos, Unicode y el tamaño en medios puntos', async () => {
  const source = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Nombre: Ana')] }] }));
  const output = Word.apply(source, [{ parte: 'word/document.xml', parrafo: 0, antes: 'Nombre: Ana', despues: 'Nombre: María\n🙂', formato: { tamano: 11.5, alineacion: 'justify' } }]);
  assert.equal(Word.manifest(output)[0].texto, 'Nombre: María\n🙂');
  const xml = new PizZip(output).file('word/document.xml').asText();
  assert.match(xml, /<w:jc w:val="both"\/>/);
  assert.match(xml, /<w:sz w:val="23"\/>/);
});

test('rechaza formatos no admitidos y texto de fuente que podría alterar el XML', () => {
  for (const formato of [{ fuente: 'Arial"/><w:x>' }, { tamano: 200 }, { tamano: 11.3 }, { cursiva: 'true' }, { color: 'red' }, { alineacion: 'cualquier' }]) {
    const edits = [{ parte: 'word/document.xml', parrafo: 0, antes: '', despues: '', formato }];
    assert.throws(() => Word.validate(edits), { code: 'INVALID_WORD_FORMAT' });
    assert.equal(Model.manualEdits.safeParse(edits).success, false);
  }
});

test('un párrafo autocerrado puede recibir formato sin generar XML fuera del párrafo', async () => {
  const source = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({})] }] }));
  const zip = new PizZip(source);
  zip.file('word/document.xml', zip.file('word/document.xml').asText().replace(/<w:p(?=[\s>])[^>]*>[\s\S]*?<\/w:p>/, '<w:p/>'));
  const output = Word.apply(zip.generate({type:'nodebuffer'}), [{parte:'word/document.xml',parrafo:0,antes:'',despues:'',formato:{alineacion:'center',tamano:14}}]);
  const xml = new PizZip(output).file('word/document.xml').asText();
  assert.match(xml, /<w:p><w:pPr>[\s\S]*?<w:jc w:val="center"\/>[\s\S]*?<w:rPr>[\s\S]*?<\/w:pPr><\/w:p>/);
  assert.equal(Word.manifest(output)[0].texto, '');
});
