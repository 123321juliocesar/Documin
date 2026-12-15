const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../service/AIService');
const Files = require('../repository/ArchivoRepository');
const Storage = require('../service/AlmacenamientoService');

test('prepara texto, PDF e imágenes adjuntos con sus nombres para los proveedores de IA', async t => {
  const data = [Buffer.from('Nombre: Ana Pérez'), Buffer.from('%PDF-1.7\n'), Buffer.from([137,80,78,71,13,10,26,10,0])];
  const files = ['datos.txt', 'solicitud.pdf', 'foto.png'].map((nombre, index) => ({ id_archivo: index + 1, nombre, clave_blob: String(index), tamano_bytes: data[index].length, tipo_mime: ['text/plain', 'application/pdf', 'image/png'][index] }));
  t.mock.method(Files, 'listarDocumento', async id => { assert.equal(id, 60); return files; });
  t.mock.method(Storage, 'leerReferencia', async (name, key) => data[Number(key)]);
  const parts = await AI.cargarReferenciasDocumento(60);
  assert.ok(parts.some(part => part.type === 'text' && part.text.includes('Ana Pérez')));
  assert.equal(parts.find(part => part.mimeType === 'application/pdf').data, data[1].toString('base64'));
  assert.equal(parts.find(part => part.mimeType === 'image/png').data, data[2].toString('base64'));
  assert.ok(parts.filter(part => part.type === 'text').some(part => part.text.includes('datos.txt')));
});

test('rechaza demasiados adjuntos, archivos ausentes y tamaños alterados', async t => {
  let files = Array.from({ length: 4 }, () => ({})), bytes;
  t.mock.method(Files, 'listarDocumento', async () => files);
  t.mock.method(Storage, 'leerReferencia', async () => bytes);
  await assert.rejects(AI.cargarReferenciasDocumento(60), { code: 'REFERENCE_COUNT_EXCEEDED' });
  files = [{ nombre: 'datos.txt', tamano_bytes: 10, tipo_mime: 'text/plain' }];
  await assert.rejects(AI.cargarReferenciasDocumento(60), { code: 'REFERENCE_FILE_MISSING' });
  bytes = Buffer.from('dato');
  await assert.rejects(AI.cargarReferenciasDocumento(60), { code: 'STORAGE_SIZE_MISMATCH' });
  files[0].tamano_bytes = 13 * 1024 * 1024;
  await assert.rejects(AI.cargarReferenciasDocumento(60), { code: 'REFERENCE_TOO_LARGE' });
});
