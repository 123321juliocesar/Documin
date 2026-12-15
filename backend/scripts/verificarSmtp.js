const Correo = require('../service/CorreoService');
Correo.verificarConexion().then(() => console.log('Conexión y autenticación SMTP verificadas. No se enviaron correos.')).catch(error => {
  const code = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'MAIL_UNAVAILABLE'].includes(error.code) ? error.code : 'MAIL_CONNECTION_FAILED';
  console.error(`No se pudo verificar SMTP (${code}). Revisa las variables SMTP y la conexión; no compartas las credenciales.`);
  process.exitCode = 1;
});
