# Acceso con Google

Se conserva el acceso tradicional y la sesión JWT existente. Los secretos se leen exclusivamente en el backend desde el `.env` de la raíz:

```dotenv
GOOGLE_CLIENT_ID=tu_cliente_web.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=tu_secreto
GOOGLE_CALLBACK_URL=http://localhost:3000/api/auth/google/callback
FRONTEND_URL=http://localhost:3002
CORS_ORIGIN=http://localhost:3002
PORT=3000
FRONTEND_PORT=3002
PUBLIC_API_URL=http://localhost:3000/api
```

En Google Cloud, usar un cliente OAuth de tipo **Aplicación web**, configurar la pantalla de consentimiento y registrar exactamente `http://localhost:3000/api/auth/google/callback` como URI de redirección. Mientras la aplicación de Google esté en pruebas, añadir las cuentas permitidas como usuarios de prueba. No se necesita acceso offline ni permisos de Drive.

## Instalación existente

Desde `backend`, ejecutar `npm run migrate:google` y reiniciar el backend. El script ajusta las claves foráneas al tipo real de `usuarios.id_usuario`, incluyendo instalaciones anteriores con INT de signo. La migración es repetible: añade tres tablas y permite `password_hash = NULL` para cuentas que usan únicamente Google. No elimina usuarios, contraseñas existentes, documentos, roles ni permisos. `database/schema.sql` ya incorpora estas tablas para instalaciones vacías.

Frontend: `npm run dev` en `frontend` (3002). Backend: `npm run dev` en `backend` (3000).

## Flujo y protección

1. `GET /api/auth/google` genera state, nonce y PKCE S256. El flujo vive cinco minutos en MySQL; state, nonce e identificador del navegador se guardan como hashes. El verificador PKCE permanece exclusivamente en el servidor. La cookie del navegador es HttpOnly, SameSite=Lax y Secure bajo HTTPS.
2. `GET /api/auth/google/callback` consume el flujo una sola vez, valida el navegador y canjea el código usando PKCE. `google-auth-library` valida la firma del ID token y sus claves públicas, audiencia, emisor y vigencia. Se verifican adicionalmente nonce, azp, exp y `email_verified === true`.
3. La identidad se busca por `sub` de Google, con comparación binaria y clave única. Si ya está vinculada, se mantiene el usuario y su rol. Si no existe y el correo está libre, se crea una cuenta de rol **Usuario** dentro de una transacción. Un correo principal o de respaldo ya asociado bloquea el registro: nunca se vincula por coincidencia de correo. Una cuenta de Google vinculada no depende de que su correo siga siendo el mismo.
4. El callback redirige a `http://localhost:3002/auth/google` sin JWT, ID token ni access token. Se entrega un ticket aleatorio de 60 segundos mediante cookie HttpOnly SameSite=Strict, ligado al navegador y guardado como hash en MySQL.
5. `POST /api/auth/google/sesion` exige el Origin exacto del frontend y consume ese ticket una sola vez. Comprueba de nuevo estado y versión de sesión del usuario, y emite el mismo JWT que el login tradicional. React lo recibe en JSON y reutiliza `saveSession` (sessionStorage o la opción Recordarme). Los tokens del proveedor no se guardan ni se envían al frontend.

El código de autorización, state, nonce y challenge forman parte del protocolo OAuth/OIDC; únicamente se usan en la navegación al proveedor y en el callback del backend. Ningún JWT, secreto de cliente, access token o ID token se incorpora a las URL. Los errores públicos están en español y los registros no incluyen respuestas de Google ni sus credenciales.

En local, frontend y callback usan el mismo hostname (`localhost` en ambos, sin mezclarlo con `127.0.0.1`) y pueden tener puertos diferentes. En producción, el callback público debe tener exactamente el mismo origen HTTPS que el frontend; el backend puede vivir en otro dominio detrás del proxy `/api/`. Ver [configuración de Railway](railway-google-proxy.md). Las cookies no dependen de cookies de terceros. La vinculación manual de una cuenta tradicional no se realiza en este flujo; requiere un proceso separado con reautenticación.

## Pruebas

`npm test` y `npm run check` en backend; `npm test`, `npm run check:static` y `npm run build` en frontend. Las pruebas de Google verifican tokens RS256 con la librería real y claves de prueba, sin enviar códigos ni datos personales a Google. Las pruebas MySQL están habilitadas con `RUN_MYSQL_TESTS=true` y eliminan solamente sus usuarios sintéticos.

La prueba interactiva final requiere seleccionar una cuenta en Google. Comprobar: usuario nuevo → rol Usuario; identidad ya vinculada → misma cuenta y rol; correo tradicional existente → rechazo de vinculación automática; cancelación → mensaje en español; cuenta inactiva → acceso bloqueado. El login tradicional sigue disponible.

Referencias: [OpenID Connect de Google](https://developers.google.com/identity/openid-connect/openid-connect), [OAuth2Client de google-auth-library](https://googleapis.dev/nodejs/google-auth-library/latest/classes/OAuth2Client.html).
