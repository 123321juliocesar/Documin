const HttpError = require('../utils/HttpError');
const validar = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) return next(new HttpError(400, 'Datos inválidos', 'VALIDATION', result.error.flatten()));
  req.body = result.data;
  next();
};
module.exports = validar;
