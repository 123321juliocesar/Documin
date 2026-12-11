const { randomBytes, createHash, randomUUID } = require('node:crypto');
const HttpError = require('./HttpError');

function assertId(value, label = 'id') {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, `${label} inválido`, 'INVALID_ID');
  return id;
}
function tokenSeguro() {
  const token = randomBytes(32).toString('hex');
  return { token, hash: createHash('sha256').update(token).digest('hex') };
}
const hashToken = token => createHash('sha256').update(token).digest('hex');
function normalizarCorreo(correo) { return String(correo || '').trim().toLowerCase(); }
function safeName(s) { return String(s || '').replace(/[\r\n\\/"<>]/g, '_').slice(0, 120); }
function contentDisposition(filename) {
  const cleaned = Buffer.from(safeName(filename).replace(/[\u0000-\u001F\u007F]/g, '_'), 'utf8').toString('utf8') || 'documento';
  const ascii = cleaned.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '_') || 'documento';
  const encoded = encodeURIComponent(cleaned).replace(/[!'()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
function nuevaClave(prefijo, extension = 'json') { return `${prefijo}/${randomUUID()}.${extension}`; }
function usuarioPublico(u) {
  if (!u) return null;
  const foto = u.foto_perfil_clave_blob;
  return {
    id_usuario: u.id_usuario, id_rol: u.id_rol,
    rol: u.rol || u.nombre_rol,
    nombres: u.nombres, apellidos: u.apellidos,
    correo: u.correo,
    foto_perfil_url: typeof foto === 'string' && /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(foto) ? foto : null,
    foto_perfil_clave_blob: foto,
    correo_recuperacion: u.correo_recuperacion,
    correo_recuperacion_verificado_en: u.correo_recuperacion_verificado_en,
    estado: u.estado, fecha_registro: u.fecha_registro
  };
}
module.exports = { assertId, tokenSeguro, hashToken, normalizarCorreo, safeName, contentDisposition, nuevaClave, usuarioPublico };
