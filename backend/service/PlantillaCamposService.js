const HttpError = require('../utils/HttpError');

function validarValor(campo, valor, status = 422) {
  if (valor === undefined || valor === null || valor === '') return '';
  if (typeof valor === 'number' && ['numero', 'moneda'].includes(campo.tipo)) valor = String(valor);
  if (typeof valor !== 'string') {
    throw new HttpError(status, `El campo "${campo.etiqueta}" debe ser texto`, 'INVALID_TEMPLATE_FIELD_VALUE');
  }
  const longitud = Array.from(valor).length;
  if (longitud > campo.longitud_maxima) {
    throw new HttpError(status, `El campo "${campo.etiqueta}" supera su longitud máxima`, 'TEMPLATE_FIELD_TOO_LONG', {
      clave: campo.clave,
      longitudMaxima: campo.longitud_maxima,
    });
  }
  if (!valor.trim()) return '';

  let valido = true;
  if (campo.tipo === 'correo') valido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor);
  if (campo.tipo === 'fecha') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    if (match) {
      const [, year, month, day] = match;
      const date = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
      valido = !Number.isNaN(date.valueOf())
        && date.getUTCFullYear() === Number(year)
        && date.getUTCMonth() + 1 === Number(month)
        && date.getUTCDate() === Number(day);
    } else valido = false;
  }
  if (['numero', 'moneda'].includes(campo.tipo)) valido = /^-?\d+(?:[.,]\d{1,2})?$/.test(valor);
  if (campo.tipo === 'seleccion') valido = Array.isArray(campo.opciones) && campo.opciones.includes(valor);
  if (!valido) {
    throw new HttpError(status, `El valor del campo "${campo.etiqueta}" no coincide con su tipo`, 'INVALID_TEMPLATE_FIELD_VALUE', {
      clave: campo.clave,
    });
  }
  return valor;
}

function validarValores(campos, values, { status = 422 } = {}) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new HttpError(status, 'Los valores del formulario no son válidos', 'INVALID_TEMPLATE_VALUES');
  }
  const allowed = new Set(campos.map(campo => campo.clave));
  const unknown = Object.keys(values).filter(key => !allowed.has(key));
  if (unknown.length) {
    throw new HttpError(status, 'La solicitud contiene campos que no pertenecen a la plantilla', 'UNAUTHORIZED_TEMPLATE_FIELD', {
      campos: unknown,
    });
  }
  return Object.fromEntries(Object.entries(values).map(([key, value]) => {
    const campo = campos.find(item => item.clave === key);
    return [key, validarValor(campo, value, status)];
  }));
}

function camposPendientes(campos, values = {}) {
  return campos
    .filter(campo => campo.obligatorio && !String(values[campo.clave] ?? '').trim())
    .map(campo => campo.clave);
}

module.exports = { validarValores, camposPendientes };
