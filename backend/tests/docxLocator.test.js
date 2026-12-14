const test = require('node:test');
const assert = require('node:assert/strict');
const PizZip = require('pizzip');
const {
  Document,
  Header,
  Paragraph,
  Packer,
  Table,
  TableCell,
  TableRow,
  TextRun,
} = require('docx');
const DocxLocator = require('../service/DocxLocatorService');
const Exportacion = require('../service/ExportacionService');

function packageXml() {
  const zip = new PizZip();
  zip.file('word/document.xml', `<w:document xmlns:w="urn:w"><w:body>
    <w:p><w:r><w:t>Lugar</w:t></w:r><w:r><w:t xml:space="preserve"> y</w:t></w:r><w:r><w:tab/><w:t>Fecha</w:t></w:r></w:p>
    <w:p><w:r><w:t>Contexto anterior</w:t></w:r></w:p>
    <w:p><w:r><w:t>Lugar y Fecha</w:t></w:r></w:p>
    <w:p><w:r><w:t>Contexto posterior</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Lugar y Fecha</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:t>Lugar y Fecha / Lugar y Fecha</w:t></w:r></w:p>
  </w:body></w:document>`);
  zip.file('word/header1.xml', '<w:hdr xmlns:w="urn:w"><w:p><w:r><w:t>Lugar y Fecha</w:t></w:r></w:p></w:hdr>');
  return zip.generate({ type: 'nodebuffer' });
}

test('structureForModel extrae texto y ubicaciones desde un DOCX con encabezado y tabla', async () => {
  const document = await Packer.toBuffer(new Document({
    sections: [{
      headers: {
        default: new Header({
          children: [new Paragraph({ text: 'Municipalidad Provincial' })],
        }),
      },
      children: [
        new Paragraph({
          children: [new TextRun({ text: 'SOLICITUD', bold: true })],
        }),
        new Paragraph({
          children: [
            new TextRun('Lugar '),
            new TextRun({ text: 'y Fecha', bold: true }),
            new TextRun(': Cusco'),
          ],
        }),
        new Table({
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  children: [new Paragraph({ text: 'Nombre del solicitante' })],
                }),
                new TableCell({
                  children: [new Paragraph({ text: '________________' })],
                }),
              ],
            }),
          ],
        }),
        new Paragraph({ text: 'Firma del solicitante' }),
      ],
    }],
  }));

  const structure = DocxLocator.structureForModel(document);
  const bodyParagraph = structure.find(item => item.texto === 'Lugar y Fecha: Cusco');
  const tableCell = structure.find(item => item.texto === 'Nombre del solicitante');
  const header = structure.find(item => item.texto === 'Municipalidad Provincial');

  assert.ok(bodyParagraph);
  assert.equal(bodyParagraph.fragmentos.length, 3);
  assert.ok(tableCell);
  assert.equal(tableCell.tabla, 0);
  assert.ok(tableCell.fila >= 0);
  assert.ok(tableCell.celda >= 0);
  assert.ok(header);
  assert.equal(header.parte, 'word/header1.xml');
  assert.deepEqual(
    Object.keys(bodyParagraph).sort(),
    ['celda', 'fila', 'fragmentos', 'parrafo', 'parte', 'tabla', 'texto'].sort(),
  );
});

test('normaliza fragmentos y espacios de Word y desambigua usando tabla, celda y parte', () => {
  const structure = DocxLocator.inspect(packageXml());
  assert.equal(structure.paragraphs[0].text, 'Lugar y Fecha');

  const duplicate = DocxLocator.findCandidate(structure.paragraphs, 'Lugar y Fecha');
  assert.equal(duplicate.ambiguous, true);

  const tableCell = DocxLocator.findCandidate(
    structure.paragraphs,
    'Lugar y Fecha',
    { parte: 'word/document.xml', tabla: 0, fila: 0, celda: 0 },
  );
  assert.equal(tableCell.candidate.paragraph.table, 0);
  assert.equal(tableCell.candidate.paragraph.cell, 0);

  const header = DocxLocator.findCandidate(
    structure.paragraphs,
    'Lugar y Fecha',
    { parte: 'word/header1.xml', parrafo: 0 },
  );
  assert.equal(header.candidate.paragraph.part, 'word/header1.xml');

  const repeatedParagraph = structure.paragraphs.find(
    paragraph => paragraph.text === 'Lugar y Fecha / Lugar y Fecha',
  );
  const sameParagraph = DocxLocator.findCandidate(
    structure.paragraphs,
    'Lugar y Fecha',
    { parte: 'word/document.xml', parrafo: repeatedParagraph.paragraph },
  );
  assert.equal(sameParagraph.candidate, null);
  assert.equal(sameParagraph.ambiguous, true);
});

test('usa párrafos vecinos para resolver duplicados y rechaza contexto que no coincide', () => {
  const structure = DocxLocator.inspect(packageXml());
  const locator = {
    contexto_parrafo: 'Lugar y Fecha',
    contexto_previo: 'Contexto anterior',
    contexto_siguiente: 'Contexto posterior',
  };
  const selected = DocxLocator.findCandidate(
    structure.paragraphs,
    'Lugar y Fecha',
    locator,
  );
  assert.equal(selected.candidate.paragraph.paragraph, 2);

  const invalid = DocxLocator.findCandidate(
    structure.paragraphs,
    'Lugar y Fecha',
    { ...locator, contexto_previo: 'Otro párrafo' },
  );
  assert.equal(invalid.candidate, null);
  assert.equal(invalid.ambiguous, true);
});

test('reemplaza solo la ubicación DOCX seleccionada aunque el ancla se repita', async () => {
  const original = await Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph({ children: [new TextRun('Lugar y Fecha A')] }),
        new Paragraph({ children: [
          new TextRun('Lugar '),
          new TextRun({ text: 'y Fecha', bold: true }),
          new TextRun(' B'),
        ] }),
      ],
    }],
  }));
  const before = Buffer.from(original);
  const fields = [{
    clave: 'lugar',
    etiqueta: 'Lugar',
    tipo: 'texto',
    obligatorio: true,
    longitud_maxima: 100,
    ubicacion: {
      tipo: 'docx_anchor',
      texto_ancla: 'Lugar y Fecha',
      docx_locator: {
        parte: 'word/document.xml',
        parrafo: 1,
        inicio: 0,
        fin: 'Lugar y Fecha'.length,
        contexto_parrafo: 'Lugar y Fecha B',
      },
    },
  }];
  const result = await Exportacion.renderizarPlantillaOriginal({
    source: original,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    fields,
    values: { lugar: 'Cusco' },
  });
  const extracted = await require('mammoth').extractRawText({ buffer: result.bytes });

  assert.match(extracted.value, /Lugar y Fecha A/);
  assert.match(extracted.value, /Cusco B/);
  assert.doesNotMatch(extracted.value, /Cusco A/);
  assert.deepEqual(original, before);
});
