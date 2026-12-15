# Recuperación de contraseña por código

El flujo está integrado en `/recuperar` y en Configuración → Correo de respaldo. Reutiliza Express, MySQL, Nodemailer, bcrypt y los campos `correo_recuperacion` y `correo_recuperacion_verificado_en` existentes. No requiere instalar dependencias nuevas ni cambiar el módulo de IA.

## Archivos de la integración

| Área | Archivos principales |
| --- | --- |
| Servicios | Nuevos `service/PasswordRecoveryService.js`, `service/CorreoPlantillaService.js` y `utils/recoverySecurity.js`; adaptados `AuthService.js`, `UsuarioService.js` y `CorreoService.js`. |
| Persistencia | Nuevo `repository/AuthRateRepository.js`; ampliados `UsuarioRepository.js`, `RecuperacionRepository.js` y `database/schema.sql`. |
| API y sesiones | `controller/AuthController.js`, `routes/AuthRoutes.js`, `model/Usuario.js`, `middleware/autorizacion.js`, `limites.js` y `errores.js`; cierre ordenado en `server.js`. |
| Interfaz | Nuevo `frontend/src/components/PasswordRecoveryForm.jsx`; adaptados `AuthPage.jsx`, `SettingsPage.jsx`, `frontend/src/lib/api.js`, `BaseLayout.astro` y estilos globales. |
| Operación | Migración `20261215_password_recovery_codes.sql`, scripts `migrarRecuperacion.js` y `verificarSmtp.js`, logotipo `assets/email-logo.svg`, variables de ejemplo, Docker y documentación. |
| Pruebas | Nuevas `passwordRecovery.mysql.test.js`, `recoverySecurity.test.js`, `correoRecovery.test.js` y `frontend/tests/passwordRecovery.test.mjs`; ampliada la validación del esquema. |

## Configuración y migración

El backend lee el `.env` de la raíz del proyecto. Completa allí `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER` y `SMTP_PASSWORD`. No las declares como variables `PUBLIC_*`. `MAIL_FROM` debe ser un remitente autorizado por tu proveedor; si está vacío se usa `Documenta IA <SMTP_USER>`. Elimina cualquier remitente de ejemplo que haya quedado de una configuración anterior.

En el puerto 465 usa `SMTP_SECURE=true`; en 587 usa `false` y STARTTLS obligatorio. La conexión verifica certificados y requiere TLS 1.2 o superior. `FRONTEND_URL` debe apuntar al frontend real y usar HTTPS en producción. No se imprimen enlaces, códigos ni credenciales, incluso si quedó configurado `DEV_EMAIL_LOG=true`.

`RECOVERY_HMAC_SECRET` es opcional y puede contener una clave aleatoria independiente de al menos 32 caracteres. Si se omite se reutiliza `JWT_SECRET`, con separación criptográfica de propósitos. Mantén estable la clave entre instancias; cambiarla invalida códigos pendientes y reinicia las identidades de los límites.

Desde `backend`:

```powershell
npm run migrate:recovery
npm run smtp:verify
```

`migrate:recovery` es reanudable: añade `usuarios.version_sesion`, amplía la tabla existente `recuperaciones_password` con solicitud, intentos y marca de verificación, y crea `auth_rate_limits`. Invalida enlaces de recuperación antiguos que no pasaron por un código. No cambia contraseñas, correos ni documentos. En instalaciones nuevas ya está incorporado en `database/schema.sql`; no ejecutes el esquema completo sobre una base existente. El SQL equivalente está en `database/migrations/20261215_password_recovery_codes.sql`.

Reinicia el backend después de modificar `.env`. El contenedor incluye el logotipo, scripts y migraciones; Docker Compose transmite las mismas variables SMTP y la clave HMAC opcional.

## API y recorrido

| Método y ruta | Entrada | Resultado |
| --- | --- | --- |
| `POST /api/auth/correo-alternativo` (sesión requerida) | `correo`, `passwordActual` | Envía un enlace de propiedad, válido 30 minutos. El respaldo no sirve para recuperar hasta verificarlo. |
| `POST /api/auth/verificar-correo-alternativo` | `token` | Confirma la propiedad una sola vez. |
| `POST /api/auth/olvide-password` | `correo` de respaldo | Respuesta genérica, identificador aleatorio `solicitud`, `expiraEn: 300`, `reenviarEn: 60`. |
| `POST /api/auth/verificar-codigo-recuperacion` | `solicitud`, `codigo` (seis dígitos como texto) | Token opaco de un uso y `expiraEn: 600`. |
| `POST /api/auth/restablecer-password` | `token`, `passwordNueva`, `passwordConfirmacion` | Cambio atómico, revocación de sesiones y mensaje de éxito. |

El frontend conserva el token de cambio exclusivamente en memoria: no lo coloca en URLs ni en almacenamiento del navegador. Si recargas durante la recuperación, solicita un código nuevo. Las antiguas rutas `/restablecer-password` y `/restablecer-contrasena` abren el flujo por código y no aceptan el antiguo enlace como autorización de cambio.

Las contraseñas requieren al menos diez caracteres y como máximo 72 bytes UTF-8 para evitar el truncamiento de bcrypt. El servidor valida la confirmación y usa bcrypt con coste 12. Al cambiar la contraseña también se invalidan códigos y tokens pendientes. Los JWT llevan la versión de sesión y se comprueba contra MySQL en cada petición autenticada. El cambio normal de contraseña desde Configuración también cierra sesiones.

## Límites y errores

- Código generado con `crypto.randomInt`, ligado a la solicitud y al correo mediante HMAC-SHA-256. La base no conserva el código en texto claro. Comparación con `timingSafeEqual`.
- Caducidad de cinco minutos, máximo tres intentos confirmados en MySQL y sesenta segundos antes de reenviar. Cada reenvío invalida códigos y autorizaciones anteriores.
- Máximo cinco envíos por cuenta en una hora, incluso si cambia el respaldo, y diez por IP en quince minutos. Para correos desconocidos se aplica el mismo límite de solicitudes por identidad. Los identificadores de los límites son HMAC; no se almacenan IP o correo en esa tabla. Verificación y restablecimiento tienen límites HTTP separados.
- Respuesta y formato iguales para respaldos inexistentes, sin verificar o de cuentas inactivas; trabajo de base comparable y demora mínima con variación para reducir diferencias de tiempo.
- El envío SMTP ocurre fuera de los bloqueos y de la respuesta pública para evitar que la latencia de correo permita enumerar cuentas. Hay tres entregas simultáneas y una cola en memoria acotada. La parada normal espera las entregas pendientes. Tras una caída abrupta del proceso puede ser necesario reenviar; no hay reintentos automáticos que generen varios códigos.
- Un fallo de SMTP inutiliza el código y se registra sin destinatarios, códigos o mensajes internos del proveedor. El formulario mantiene la respuesta pública genérica. Si falla el envío de verificación del respaldo se intenta restituir el respaldo anterior.
- Los errores inesperados de autenticación/perfil no imprimen consultas, parámetros ni trazas con secretos. Fallos SMTP de configuración producen `MAIL_UNAVAILABLE`; límites devuelven `RECOVERY_RATE_LIMIT` con `details.retryAfter`; código y autorización inválidos usan `INVALID_RECOVERY_CODE` e `INVALID_RESET_TOKEN`.
- Los códigos, autorizaciones y contraseñas se actualizan con bloqueos de filas y transacciones para impedir usos simultáneos. Un fallo de MySQL revierte el cambio de contraseña y permite reintentar un token todavía válido.

## Pruebas

```powershell
# Backend, sin servicios externos
npm test
npm run check

# Integración real con la base configurada
$env:RUN_MYSQL_TESTS='true'
node --test tests/passwordRecovery.mysql.test.js tests/esquema.test.js
Remove-Item Env:RUN_MYSQL_TESTS

# Desde frontend
npm test
npm run check:static
npm run build
```

La integración crea una cuenta de prueba con correos `example.test`, captura los correos en memoria y borra únicamente esa cuenta y sus registros temporales al finalizar. Comprueba propiedad del respaldo, HMAC, caducidad, tres intentos, reenvío, límites por cuenta e IP, uso simultáneo, fallos SMTP y rollback de base, contraseña nueva/anterior y rechazo del JWT previo. Las pruebas de correo usan Nodemailer y su transporte de flujo para validar el HTML, el logotipo adjunto y los parámetros TLS sin enviar mensajes a personas reales.

`npm run smtp:verify` comprueba la conexión y autenticación del servidor SMTP; no demuestra entrega a una bandeja. Para comprobarla, completa SMTP y solicita un código desde la aplicación con un respaldo propio ya verificado. No compartas credenciales o códigos en registros, capturas ni conversaciones de soporte.

La implementación toma como referencia [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) y la [configuración SMTP oficial de Nodemailer](https://nodemailer.com/smtp).
