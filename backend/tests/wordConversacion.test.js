const test = require('node:test');
const assert = require('node:assert/strict');
const { Document, Paragraph, Packer } = require('docx');
const Service = require('../service/WordConversacionService');
const Word = require('../service/WordEdicionService');
const AI = require('../service/AIService');

async function source() {
  return Packer.toBuffer(new Document({ sections: [{ children: [
    new Paragraph('Título original'),
    new Paragraph('Yo, ………………, DNI ………………, domicilio ……………….'),
    new Paragraph('…………………………………………………………………………………………………………………………………………'),
    new Paragraph('________________________'), new Paragraph('Firma'),
  ] }] }));
}
function mockAI(t, callback) {
  t.mock.method(AI, 'execute', async request => ({ text: JSON.stringify(await callback(request)), provider: 'openai', model: 'test', usageLogged: true }));
  t.mock.method(AI, 'analizarPlantilla', async () => { throw new Error('No debe analizar la plantilla'); });
}

test('rellena espacios idénticos por índice en una sola consulta y conserva texto manual y firmas', async t => {
  const buffer = await source();
  const draft = { manualEdits: [{ parte: 'word/document.xml', parrafo: 0, antes: 'Título original', despues: 'Título escrito por el usuario' },
    { parte: 'word/document.xml', parrafo: 1, antes: Word.manifest(buffer)[1].texto, despues: 'Yo, ………………, DNI ………………, domicilio ……………….' }] };
  let calls = 0;
  mockAI(t, request => {
    calls++;
    assert.equal(request.operation, 'document_conversation');
    const paragraphs = JSON.parse(request.messages.at(-1).content).parrafos;
    assert.equal(paragraphs[0].texto, 'Título escrito por el usuario');
    assert.equal(paragraphs[1].espacios.length, 3);
    assert.deepEqual(paragraphs[3].espacios, []);
    return { respuesta: 'Completé los datos.', rellenos: [
      { parrafo: 1, espacio: 0, valor: 'Ana Pérez' }, { parrafo: 1, espacio: 1, valor: '00000000' },
      { parrafo: 1, espacio: 2, valor: 'Lima' }, { parrafo: 2, espacio: 0, valor: 'Solicito 10 mesas para atender a 50 personas.' },
    ] };
  });
  const result = await Service.conversar({ source: buffer, draft, mensaje: 'Completa mis datos', provider: 'openai' });
  const paragraphs = Word.manifest(Word.apply(buffer, result.manualEdits));
  assert.equal(paragraphs[0].texto, 'Título escrito por el usuario');
  assert.equal(paragraphs[1].texto, 'Yo, Ana Pérez, DNI 00000000, domicilio Lima');
  assert.match(paragraphs[2].texto, /10 mesas/);
  assert.equal(paragraphs[3].texto, '________________________');
  assert.equal(calls, 1);
});

test('rechaza espacios inexistentes, firmas y rellenos duplicados antes de guardar', async t => {
  const buffer = await source();
  let fills;
  mockAI(t, () => ({ respuesta: 'Cambio', rellenos: fills }));
  for (const entries of [
    [{ parrafo: 0, espacio: 0, valor: 'Título cambiado' }],
    [{ parrafo: 3, espacio: 0, valor: 'Firma inventada' }],
    [{ parrafo: 1, espacio: 4, valor: 'Otro' }],
    [{ parrafo: 1, espacio: 0, valor: 'Ana' }, { parrafo: 1, espacio: 0, valor: 'Beatriz' }],
  ]) {
    fills = entries;
    await assert.rejects(Service.conversar({ source: buffer, draft: {}, mensaje: 'Completa' }), { code: 'UNAUTHORIZED_DOCUMENT_EDIT' });
  }
});

test('cuando faltan datos responde sin alterar el Word', async t => {
  const buffer = await source();
  mockAI(t, () => ({ respuesta: 'Indica tu nombre.', rellenos: [] }));
  const result = await Service.conversar({ source: buffer, draft: {}, mensaje: 'Hola' });
  assert.deepEqual(result.manualEdits, []);
  assert.deepEqual(Word.apply(buffer, result.manualEdits), buffer);
});

test('la consulta de relleno incluye los archivos adjuntos junto al documento actual', async t => {
  const buffer = await source();
  mockAI(t, request => {
    const content = request.messages.at(-1).content;
    assert.ok(Array.isArray(content));
    assert.equal(JSON.parse(content[0].text).mensaje, 'Usa el archivo adjunto');
    assert.equal(content[1].text, 'Nombre: Ana Pérez');
    return { respuesta: 'Nombre completado.', rellenos: [{ parte: 'word/document.xml', parrafo: 1, espacio: 0, valor: 'Ana Pérez' }] };
  });
  const result = await Service.conversar({ source: buffer, draft: {}, mensaje: 'Usa el archivo adjunto', referenceParts: [{ type: 'text', text: 'Nombre: Ana Pérez' }] });
  assert.match(Word.manifest(Word.apply(buffer, result.manualEdits))[1].texto, /Ana Pérez/);
});
