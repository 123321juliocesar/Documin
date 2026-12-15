const HttpError = require('../utils/HttpError');
function notFound(req, res) { res.status(404).json({ error: 'Ruta no encontrada', code: 'NOT_FOUND' }); }
function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Archivo demasiado grande', code: 'FILE_TOO_LARGE' });
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
  if (error.code === 'DOCUMENT_DELETED_STORAGE_CLEANUP_FAILED') return res.status(500).json({ error: error.message, code: error.code });
  if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe un registro con esos datos', code: 'DUPLICATE' });
  if (['ER_ROW_IS_REFERENCED_2', 'ER_ROW_IS_REFERENCED'].includes(error.code)) return res.status(409).json({ error: 'El registro está siendo utilizado', code: 'IN_USE' });
  if (/^\/api\/(?:auth(?:\/|$)|usuarios\/me(?:\/|$))/.test(req.originalUrl||req.path||'')) {
    console.error('Falló una operación de autenticación o perfil.', /^[A-Z_]+$/.test(error.code||'')?error.code:'INTERNAL_ERROR');
    return res.status(503).json({error:'No se pudo completar la operación. Inténtalo más tarde.',code:'AUTH_SERVICE_UNAVAILABLE'});
  }
  console.error('========== ERROR INTERNO ==========');
  console.error('Ruta:', req.originalUrl);
  console.error('Método:', req.method);
  console.error('Mensaje:', error.message);
  console.error('Código:', error.code);
  console.error('Stack:', error.stack);
  console.error('===================================');
  res.status(500).json({ error: 'Error interno del servidor', code: 'INTERNAL_ERROR' });
}
module.exports = { notFound, errorHandler };
