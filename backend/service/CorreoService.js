const nodemailer=require('nodemailer');
const HttpError=require('../utils/HttpError');
const {env}=require('../config/env');
let transporte;
async function enviar({para,asunto,texto,html}){
 if(!env.smtp.host||!env.smtp.user||!env.smtp.pass){
  if(env.nodeEnv!=='production'&&env.devEmailLog){
   console.log(`[DEV MAIL] Para: ${para} | Asunto: ${asunto}\n${texto}`);
   return;
  }
  throw new HttpError(503,'Servicio de correo no configurado','MAIL_UNAVAILABLE');
 }
 if(!transporte)transporte=nodemailer.createTransport({host:env.smtp.host,port:env.smtp.port,secure:env.smtp.secure,auth:{user:env.smtp.user,pass:env.smtp.pass}});
 await transporte.sendMail({from:env.smtp.from,to:para,subject:asunto,text:texto,html});
}
async function enlaceRecuperacion(correo,token){
 const url=`${env.frontendUrl}/restablecer-contrasena?token=${encodeURIComponent(token)}`;
 await enviar({para:correo,asunto:'Recuperación de contraseña',texto:`Solicitaste cambiar tu contraseña. Abre este enlace (válido 15 minutos):\n${url}\nSi no lo solicitaste, ignora este mensaje.`});
}
async function enlaceVerificacion(correo,token){
 const url=`${env.frontendUrl}/verificar-correo-recuperacion?token=${encodeURIComponent(token)}`;
 await enviar({para:correo,asunto:'Verifica tu correo alternativo',texto:`Para confirmar tu correo alternativo, abre este enlace (válido 30 minutos):\n${url}\nSi no lo solicitaste, ignora este mensaje.`});
}
module.exports={enlaceRecuperacion,enlaceVerificacion};
