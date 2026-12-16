const { rateLimit } = require('express-rate-limit');
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiados intentos, inténtalo más tarde', code: 'RATE_LIMIT' } });
const googleLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 45, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiados intentos con Google. Espera unos minutos e inténtalo nuevamente.', code: 'RATE_LIMIT' } });
const mailLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiadas solicitudes, inténtalo más tarde', code: 'RATE_LIMIT' } });
const recoverySendLimit=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Demasiadas solicitudes de recuperación. Inténtalo más tarde.',code:'RECOVERY_RATE_LIMIT',details:{retryAfter:900}}});
const recoveryVerifyLimit=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Demasiados intentos de verificación. Inténtalo más tarde.',code:'RECOVERY_RATE_LIMIT',details:{retryAfter:900}}});
const recoveryResetLimit=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Demasiados intentos. Inténtalo más tarde.',code:'RECOVERY_RATE_LIMIT',details:{retryAfter:900}}});
module.exports = { authLimit, googleLimit, mailLimit, recoverySendLimit, recoveryVerifyLimit, recoveryResetLimit };
