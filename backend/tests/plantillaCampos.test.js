const test = require('node:test');
const assert = require('node:assert/strict');
const { validarValores, camposPendientes } = require('../service/PlantillaCamposService');

const campos = [
  { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', obligatorio: true, longitud_maxima: 40 },
  { clave: 'correo', etiqueta: 'Correo', tipo: 'correo', obligatorio: false, longitud_maxima: 100 },
  { clave: 'tipo', etiqueta: 'Tipo', tipo: 'seleccion', opciones: ['A', 'B'], obligatorio: true, longitud_maxima: 20 },
];

test('valida solo claves autorizadas y devuelve los campos pendientes', () => {
  const values = validarValores(campos, { nombre: 'Ana', tipo: '' });
  assert.deepEqual(values, { nombre: 'Ana', tipo: '' });
  assert.deepEqual(camposPendientes(campos, values), ['tipo']);
});

test('rechaza propiedades que no pertenecen a la plantilla', () => {
  assert.throws(
    () => validarValores(campos, { nombre: 'Ana', firma: 'inventada' }),
    error => error.code === 'UNAUTHORIZED_TEMPLATE_FIELD',
  );
});

test('rechaza texto que excede la longitud configurada sin truncarlo', () => {
  assert.throws(
    () => validarValores(campos, { nombre: 'A'.repeat(41) }),
    error => error.code === 'TEMPLATE_FIELD_TOO_LONG',
  );
});

test('valida formatos de correo y opciones permitidas', () => {
  assert.throws(
    () => validarValores(campos, { correo: 'no-es-correo' }),
    error => error.code === 'INVALID_TEMPLATE_FIELD_VALUE',
  );
  assert.throws(
    () => validarValores(campos, { tipo: 'C' }),
    error => error.code === 'INVALID_TEMPLATE_FIELD_VALUE',
  );
});
