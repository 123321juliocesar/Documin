const multer = require('multer');
const HttpError = require('../utils/HttpError');
const imagen = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
const documento = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
function validarImagen(file) {
  if (!file) throw new HttpError(400, 'Debes adjuntar una foto', 'FILE_REQUIRED');
  const b = file.buffer;
  const jpg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp = b.length > 12 && b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WEBP';
  if (jpg) return { tipoMime: 'image/jpeg', extension:'jpg' };
  if (png) return { tipoMime: 'image/png', extension:'png' };
  if (webp) return { tipoMime: 'image/webp', extension:'webp' };
  throw new HttpError(400, 'Solo se permiten imágenes JPEG, PNG o WEBP', 'INVALID_IMAGE');
}
function validarDocumento(file) {
  if (!file) throw new HttpError(400, 'Debes adjuntar un archivo', 'FILE_REQUIRED');
  const b = file.buffer;
  const pdf = b.subarray(0,5).toString('ascii') === '%PDF-';
  const zip = b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b;
  const nombre = String(file.originalname || '').toLowerCase();
  const jpg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp = b.length > 12 && b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WEBP';
  if (nombre.endsWith('.doc') && require('../service/ConversionWordService').esDoc(b)) return { tipoMime:'application/msword', extension:'doc' };
  if (pdf && nombre.endsWith('.pdf')) return { tipoMime:'application/pdf', extension:'pdf' };
  if (zip && nombre.endsWith('.docx')) return { tipoMime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension:'docx' };
  if (nombre.endsWith('.txt') && !b.includes(0)) return { tipoMime:'text/plain', extension:'txt' };
  if (jpg && /\.(jpe?g)$/.test(nombre)) return { tipoMime:'image/jpeg', extension:nombre.endsWith('.jpeg')?'jpeg':'jpg' };
  if (png && nombre.endsWith('.png')) return { tipoMime:'image/png', extension:'png' };
  if (webp && nombre.endsWith('.webp')) return { tipoMime:'image/webp', extension:'webp' };
  throw new HttpError(400, 'Solo se permiten archivos PDF, DOC, DOCX, TXT e imágenes JPEG, PNG o WEBP válidos', 'INVALID_FILE');
}
module.exports = { imagen, documento, validarImagen, validarDocumento };
