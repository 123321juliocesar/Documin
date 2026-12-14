const test = require('node:test');
const assert = require('node:assert/strict');
const { Document, Paragraph, Packer, TextRun, HeadingLevel } = require('docx');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const PizZip = require('pizzip');
const { PDFParse } = require('pdf-parse');
const sharp = require('sharp');
const Exportacion = require('../service/ExportacionService');

const field = (overrides = {}) => ({
  clave: 'nombre',
  etiqueta: 'Nombre',
  tipo: 'texto',
  obligatorio: true,
  longitud_maxima: 60,
  ubicacion: {
    tipo: 'pdf_position',
    texto_ancla: '',
    nombre_campo_pdf: '',
    pagina: 1,
    x: 100,
    y: 120,
    ancho: 500,
    alto: 80,
    tamano_fuente: 12,
    lineas_maximas: 2,
    alineacion: 'left',
  },
  ...overrides,
});

test('completa una copia DOCX en el ancla y conserva el contenido y formato original', async () => {
  const original = await Packer.toBuffer(new Document({ sections: [{ children: [
    new Paragraph({ text: 'Plantilla original', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ children: [new TextRun({ text: 'Nombre: ________________', bold: true })] }),
    new Paragraph({ text: 'Sello fijo' }),
  ] }] }));
  const before = Buffer.from(original);
  const result = await Exportacion.renderizarPlantillaOriginal({
    source: original,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    fields: [field({ ubicacion: { ...field().ubicacion, tipo: 'docx_anchor', texto_ancla: '________________' } })],
    values: { nombre: 'Ana Pérez' },
  });
  const xml = new PizZip(result.bytes).file('word/document.xml').asText();
  const text = await require('mammoth').extractRawText({ buffer: result.bytes });

  assert.equal(result.extension, 'docx');
  assert.match(text.value, /Plantilla original/);
  assert.match(text.value, /Nombre: Ana Pérez/);
  assert.match(text.value, /Sello fijo/);
  assert.match(xml, /<w:b(?:\s|\/)/);
  assert.deepEqual(original, before);
});

test('completa el PDF original con coordenadas y conserva la página fuente', async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 800]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText('ENCABEZADO ORIGINAL', { x: 50, y: 750, size: 14, font, color: rgb(0, 0, 0) });
  const original = Buffer.from(await pdf.save());
  const before = Buffer.from(original);

  const result = await Exportacion.renderizarPlantillaOriginal({
    source: original,
    mimeType: 'application/pdf',
    fields: [field()],
    values: { nombre: 'Ana Pérez' },
  });
  const rendered = await PDFDocument.load(result.bytes);
  const parser = new PDFParse({ data: result.bytes });
  let text;
  try { text = (await parser.getText()).text; }
  finally { await parser.destroy(); }

  assert.equal(result.extension, 'pdf');
  assert.equal(rendered.getPageCount(), 1);
  assert.match(text, /ENCABEZADO ORIGINAL/);
  assert.match(text, /Ana Pérez/);
  assert.deepEqual(original, before);
});

test('genera una vista previa parcial sin quitar la validación de la exportación final', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 800]);
  const original = Buffer.from(await pdf.save());
  const options = {
    source: original,
    mimeType: 'application/pdf',
    fields: [field()],
    values: {},
  };

  await assert.rejects(
    Exportacion.renderizarPlantillaOriginal(options),
    error => error.code === 'REQUIRED_TEMPLATE_FIELDS',
  );
  const preview = await Exportacion.renderizarPlantillaOriginal({
    ...options,
    allowPending: true,
  });
  assert.equal((await PDFDocument.load(preview.bytes)).getPageCount(), 1);
});

test('rechaza valores que no caben en la ubicación de la plantilla PDF', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 800]);
  await assert.rejects(
    Exportacion.renderizarPlantillaOriginal({
      source: Buffer.from(await pdf.save()),
      mimeType: 'application/pdf',
      fields: [field({ longitud_maxima: 1000 })],
      values: { nombre: 'W'.repeat(1000) },
    }),
    error => error.code === 'TEMPLATE_FIELD_OVERFLOW',
  );
});

test('mantiene la imagen original como fondo en el PDF generado', async () => {
  const original = await sharp({
    create: { width: 80, height: 40, channels: 3, background: { r: 220, g: 35, b: 45 } },
  }).png().toBuffer();
  const before = Buffer.from(original);
  const result = await Exportacion.renderizarPlantillaOriginal({
    source: original,
    mimeType: 'image/png',
    fields: [],
    values: {},
  });
  const rendered = await PDFDocument.load(result.bytes);

  assert.equal(result.extension, 'pdf');
  assert.equal(rendered.getPageCount(), 1);
  assert.match(result.bytes.toString('latin1'), /\/Subtype\s*\/Image/);
  assert.deepEqual(original, before);
});
