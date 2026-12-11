const { rateLimit } = require('express-rate-limit');
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiados intentos, inténtalo más tarde', code: 'RATE_LIMIT' } });
const mailLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiadas solicitudes, inténtalo más tarde', code: 'RATE_LIMIT' } });
const aiLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Límite horario de generación alcanzado', code: 'RATE_LIMIT' }, keyGenerator: req => String(req.usuario.id_usuario) });
module.exports = { authLimit, mailLimit, aiLimit };
