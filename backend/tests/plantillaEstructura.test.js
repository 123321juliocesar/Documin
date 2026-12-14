const test = require('node:test');
const assert = require('node:assert/strict');
const Plantilla = require('../model/Plantilla');

const ubicacionDocx = {
  tipo: 'docx_anchor',
  texto_ancla: '________________',
  nombre_campo_pdf: '',
  pagina: 0,
  x: 0,
  y: 0,
  ancho: 0,
  alto: 0,
  tamano_fuente: 11,
  lineas_maximas: 1,
  alineacion: 'left',
};

const estructuraValida = {
  campos: [{
    clave: 'nombre_cliente',
    etiqueta: 'Nombre del cliente',
    tipo: 'texto',
    obligatorio: true,
    significado: 'Nombre legal de quien firma',
    longitud_maxima: 120,
    confianza: 0.96,
    ubicacion: ubicacionDocx,
  }],
  elementos_fijos: [{
    tipo: 'logo',
    descripcion: 'Logotipo institucional en el encabezado',
    pagina: 1,
  }],
  metadatos: {
    formato: 'docx',
    mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    paginas: 1,
    proveedor_analisis: 'gemini',
  },
  modo: 'campos',
  analisis_confirmado: true,
  contenido_base: '',
  instrucciones_ia: '',
};

test('acepta ubicaciones, longitud y elementos fijos en la definición de plantilla', () => {
  const parsed = Plantilla.estructura.parse(estructuraValida);
  assert.equal(parsed.campos[0].longitud_maxima, 120);
  assert.equal(parsed.campos[0].ubicacion.texto_ancla, '________________');
  assert.equal(parsed.elementos_fijos[0].tipo, 'logo');
  assert.equal(parsed.metadatos.proveedor_analisis, 'gemini');
});

test('rechaza límites de campo mayores al máximo permitido', () => {
  const invalid = structuredClone(estructuraValida);
  invalid.campos[0].longitud_maxima = 2001;
  assert.equal(Plantilla.estructura.safeParse(invalid).success, false);
});

test('rechaza ubicaciones fuera del documento y claves duplicadas', () => {
  const invalidLocation = structuredClone(estructuraValida);
  invalidLocation.campos[0].ubicacion.x = 1001;
  assert.equal(Plantilla.estructura.safeParse(invalidLocation).success, false);

  const duplicate = structuredClone(estructuraValida);
  duplicate.campos.push({ ...duplicate.campos[0] });
  assert.equal(Plantilla.estructura.safeParse(duplicate).success, false);
});

test('rechaza propiedades no autorizadas en un campo', () => {
  const invalid = structuredClone(estructuraValida);
  invalid.campos[0].firma = 'inventada';
  assert.equal(Plantilla.estructura.safeParse(invalid).success, false);
});
