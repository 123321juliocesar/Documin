const nodemailer = require('nodemailer');
const path = require('node:path');
const HttpError = require('../utils/HttpError');
const { env } = require('../config/env');
const Plantilla = require('./CorreoPlantillaService');
let transporte, logo;
const queue = [], pending = new Set();
let active = 0;
function comprobarConfiguracion() {
  if (!env.smtp.host || !env.smtp.user || !env.smtp.pass || !env.smtp.from) throw new HttpError(503, 'El servicio de correo no está disponible. Inténtalo más tarde.', 'MAIL_UNAVAILABLE');
}
function getTransport() {
  comprobarConfiguracion();
  return transporte ||= nodemailer.createTransport({
    host: env.smtp.host, port: env.smtp.port, secure: env.smtp.secure,
    requireTLS: !env.smtp.secure, tls: { minVersion: 'TLSv1.2' },
    auth: { user: env.smtp.user, pass: env.smtp.pass },
    connectionTimeout: 10000, greetingTimeout: 8000, socketTimeout: 15000, dnsTimeout: 5000,
    logger: false, debug: false, disableFileAccess: true, disableUrlAccess: true,
  });
}
async function enviar(para, content) {
  try {
    const transport = getTransport();
    logo ||= require('sharp')(path.resolve(__dirname, '../assets/email-logo.svg')).png().toBuffer();
    await transport.sendMail({
      from: env.smtp.from, to: para, subject: content.asunto, text: content.texto, html: content.html,
      attachments: [{ filename: 'documenta-ia.png', content: await logo, cid: 'documenta-logo' }],
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(503, 'No se pudo enviar el correo. Inténtalo más tarde.', 'MAIL_DELIVERY_FAILED');
  }
}
const codigoRecuperacion = (correo, nombre, codigo) => enviar(correo, Plantilla.codigoRecuperacion(nombre, codigo));
const enlaceVerificacion = (correo, token, nombre) => enviar(correo, Plantilla.verificacion(nombre, `${env.frontendUrl}/verificar-correo-recuperacion?token=${encodeURIComponent(token)}`));
function pump() {
  while (active < 3 && queue.length) {
    const task = queue.shift(); active++;
    Promise.resolve().then(task.run).catch(() => console.error('No se pudo completar una entrega de correo.')).finally(() => { active--; pending.delete(task.done); task.resolve(); pump(); });
  }
}
function encolar(run) {
  if (pending.size >= 60) return false;
  let resolve;
  const done = new Promise(finish => { resolve = finish; });
  pending.add(done); queue.push({ run, done, resolve }); pump();
  return true;
}
async function esperarPendientes() { while (pending.size) await Promise.allSettled([...pending]); }
async function verificarConexion() { await getTransport().verify(); return true; }
module.exports = { comprobarConfiguracion, codigoRecuperacion, enlaceVerificacion, encolar, esperarPendientes, verificarConexion };
