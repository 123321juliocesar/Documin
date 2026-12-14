const { rateLimit } = require('express-rate-limit');
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiados intentos, inténtalo más tarde', code: 'RATE_LIMIT' } });
const mailLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiadas solicitudes, inténtalo más tarde', code: 'RATE_LIMIT' } });
module.exports = { authLimit, mailLimit };
