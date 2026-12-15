const escape = value => String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
function plantilla({ nombre, titulo, cuerpo, destacado, pie }) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f7f7f6;font-family:Arial,Helvetica,sans-serif;color:#161616"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#fff;border:1px solid #e3e3e1;border-radius:18px"><tr><td style="padding:32px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="cid:documenta-logo" width="44" height="44" alt="Logotipo de Documenta IA" style="display:block"></td><td style="padding-left:12px;font-size:20px;font-weight:bold">Documenta IA</td></tr></table><h1 style="font-size:24px;line-height:1.3;margin:28px 0 18px">${escape(titulo)}</h1><p style="font-size:15px;line-height:1.7">Hola, ${escape(nombre || 'usuario')}:</p><p style="font-size:15px;line-height:1.7">${escape(cuerpo)}</p>${destacado}<p style="font-size:14px;line-height:1.7;color:#595959">${escape(pie)}</p><hr style="border:0;border-top:1px solid #e3e3e1;margin:28px 0"><p style="font-size:12px;line-height:1.7;color:#595959;margin:0">Documenta IA · Tus documentos. Tu control.<br>Nunca compartas tus códigos ni contraseñas. No respondas a este correo.</p></td></tr></table></td></tr></table></body></html>`;
}
function codigoRecuperacion(nombre, codigo) {
  return {
    asunto: 'Código para recuperar tu contraseña · Documenta IA',
    texto: `Hola, ${nombre || 'usuario'}:\nSolicitaste recuperar tu contraseña de Documenta IA.\nTu código de verificación es: ${codigo}\nCaduca en 5 minutos. Solo puedes usarlo una vez y tienes un máximo de 3 intentos.\nSi no solicitaste este cambio, ignora este mensaje. Tu contraseña no cambiará.`,
    html: plantilla({ nombre, titulo: 'Recupera tu acceso', cuerpo: 'Recibimos una solicitud para cambiar tu contraseña. Introduce este código en la pantalla de recuperación:', destacado: `<div style="background:#f4f4f2;border:1px solid #dededb;border-radius:12px;text-align:center;padding:22px 10px;margin:24px 0"><span style="font-family:Consolas,monospace;font-size:36px;font-weight:bold;letter-spacing:8px;color:#161616">${escape(codigo)}</span><p style="font-size:13px;margin:12px 0 0;color:#595959">Válido durante 5 minutos · Un solo uso · Máximo 3 intentos</p></div>`, pie: 'Si no solicitaste recuperar tu contraseña, ignora este mensaje. Tu contraseña seguirá siendo la misma.' }),
  };
}
function verificacion(nombre, url) {
  return {
    asunto: 'Verifica tu correo de respaldo · Documenta IA',
    texto: `Hola, ${nombre || 'usuario'}:\nConfirma que este correo de respaldo te pertenece:\n${url}\nEl enlace caduca en 30 minutos y solo puede utilizarse una vez. Si no solicitaste este cambio, ignora el mensaje.`,
    html: plantilla({ nombre, titulo: 'Confirma tu correo de respaldo', cuerpo: 'Verifica este correo para poder recuperar tu cuenta cuando lo necesites.', destacado: `<p style="margin:24px 0"><a href="${escape(url)}" style="display:inline-block;background:#161616;color:#fff;text-decoration:none;padding:14px 22px;border-radius:9px;font-size:15px;font-weight:bold">Verificar correo</a></p>`, pie: 'Este enlace caduca en 30 minutos. Si no solicitaste este cambio, ignora el mensaje.' }),
  };
}
module.exports = { codigoRecuperacion, verificacion };
