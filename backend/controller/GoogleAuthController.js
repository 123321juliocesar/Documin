const Service = require('../service/GoogleAuthService');
const { env } = require('../config/env');
const HttpError = require('../utils/HttpError');

const BROWSER = 'documenta_google_browser', TICKET = 'documenta_google_ticket';
const cookieOptions = (secure,path,maxAge) => ({httpOnly:true,secure,sameSite:'lax',path,maxAge});
function leerCookie(req,name) {
  const values = String(req.headers.cookie || '').split(';').map(value=>value.trim()).filter(value=>value.startsWith(`${name}=`));
  // También se rechazan cookies ambiguas con el mismo nombre.
  return values.length === 1 && /^[a-f0-9]{64}$/.test(values[0].slice(name.length+1)) ? values[0].slice(name.length+1) : null;
}
function limpiar(res,secure) {
  res.clearCookie(BROWSER,cookieOptions(secure,'/api/auth/google'));
  res.clearCookie(TICKET,{...cookieOptions(secure,'/api/auth/google/sesion'),sameSite:'strict'});
}
const errores = {
  GOOGLE_CANCELLED:'cancelado',GOOGLE_INVALID_FLOW:'expirado',GOOGLE_TOKEN_INVALID:'respuesta_invalida',
  GOOGLE_EMAIL_EXISTS:'correo_existente',GOOGLE_EMAIL_UNVERIFIED:'correo_no_verificado',
  GOOGLE_ACCOUNT_DISABLED:'cuenta_inactiva',GOOGLE_NOT_CONFIGURED:'configuracion',
};
function errorRedirect(error,res) {
  // Solo códigos públicos constantes, sin datos del proveedor ni de la cuenta.
  const code = errores[error.code] || 'no_disponible';
  if (!errores[error.code]) console.error('No se pudo completar el acceso de Google.',/^[A-Z_]+$/.test(error.code||'')?error.code:'INTERNAL_ERROR');
  const secure = /^https:\/\//.test(env.google.callbackUrl);
  limpiar(res,secure);
  return res.redirect(303,`${env.frontendUrl}/ingresar?google_error=${code}`);
}
async function iniciar(req,res) {
  try {
    if ((req.query.recordar !== undefined && !['0','1'].includes(req.query.recordar)) ||
      (req.query.modo !== undefined && !['login','register'].includes(req.query.modo))) throw new HttpError(400,'Solicitud inválida','GOOGLE_INVALID_FLOW');
    const g = Service.configuracion();
    const flow = await Service.iniciar({recordar:req.query.recordar==='1'});
    limpiar(res,g.secure);
    res.cookie(BROWSER,flow.navegador,cookieOptions(g.secure,'/api/auth/google',300000));
    return res.redirect(302,flow.url);
  } catch (error) { return errorRedirect(error,res); }
}
async function callback(req,res) {
  try {
    const g = Service.configuracion();
    const ticket = await Service.callback(req.query,leerCookie(req,BROWSER));
    res.cookie(TICKET,ticket,{...cookieOptions(g.secure,'/api/auth/google/sesion',60000),sameSite:'strict'});
    return res.redirect(303,`${g.frontendOrigin}/auth/google`);
  } catch (error) { return errorRedirect(error,res); }
}
async function sesion(req,res) {
  const g = Service.configuracion();
  // CORS no sustituye a CSRF: el canje exige el origen exacto del frontend.
  if (req.get('origin') !== g.frontendOrigin) throw new HttpError(403,'Origen no permitido para iniciar sesión.','GOOGLE_ORIGIN_INVALID');
  let session;
  try { session=await Service.completar(leerCookie(req,TICKET),leerCookie(req,BROWSER)); }
  finally { limpiar(res,g.secure); }
  // Las cookies deben borrarse antes de enviar las cabeceras de la respuesta.
  return res.json(session);
}
module.exports = {iniciar,callback,sesion,leerCookie};
