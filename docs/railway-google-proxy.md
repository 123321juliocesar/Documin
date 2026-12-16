# Google OAuth en Railway con un único origen público

El navegador accede a `https://documenta-ia.up.railway.app/api/*`. El Nginx del frontend envía esas solicitudes a `https://documin-production.up.railway.app/api/*` por HTTPS. El backend procesa OAuth y sesiones, pero el navegador recibe sus cookies bajo el dominio del frontend. Los dos servicios pueden permanecer separados.

## Servicio frontend

En Railway, configurar **Root Directory** como `/frontend` y usar su `Dockerfile`. El proceso de arranque debe ser el predeterminado de la imagen Nginx: quitar cualquier Start Command que ejecute `astro preview`, `npm run preview` o `npm run dev`, ya que esos servidores no utilizan el proxy de producción. El frontend sigue siendo Astro estático; no se necesita un adaptador SSR.

Configurar estas variables en el servicio frontend:

```dotenv
PORT=3002
PUBLIC_API_URL=/api
PUBLIC_SITE_URL=https://documenta-ia.up.railway.app
API_UPSTREAM=https://documin-production.up.railway.app
```

`PUBLIC_SITE_URL` se usa durante la compilación y requiere redesplegar el frontend. `API_UPSTREAM` es una variable exclusiva del servidor Nginx, sin prefijo PUBLIC: debe ser un origen sin `/api`, rutas, barra final, credenciales ni parámetros. Su Host y SNI corresponden al backend; se verifica su certificado TLS. También se admite `http://nombre-del-servicio.railway.internal:3000` si se configura y comprueba previamente esa conectividad privada, o `http://backend:3000` en Compose. No se debe apuntar el upstream al propio frontend, porque produciría un bucle.

El puerto público del servicio debe dirigir a 3002 y el healthcheck debe ser `/health`. El contenedor también respeta otro valor válido de `PORT` si Railway lo asigna, siempre que el puerto de destino coincida. Nginx sustituye solamente PORT, API_UPSTREAM y API_UPSTREAM_HOST: las variables de Nginx no se sobrescriben y las credenciales del backend no entran en la plantilla ni en los archivos del navegador.

La aplicación fuerza `/api` en las compilaciones de producción incluso si quedó un PUBLIC_API_URL externo antiguo. En desarrollo conserva PUBLIC_API_URL o `http://localhost:3000/api`.

## Servicio backend

Mantener **Root Directory** `/backend`, su `Dockerfile` y el arranque `node server.js`. Configurar:

```dotenv
NODE_ENV=production
PORT=3000
FRONTEND_URL=https://documenta-ia.up.railway.app
CORS_ORIGIN=https://documenta-ia.up.railway.app
GOOGLE_CALLBACK_URL=https://documenta-ia.up.railway.app/api/auth/google/callback
GOOGLE_CLIENT_ID=<credencial existente de Google>
GOOGLE_CLIENT_SECRET=<secreto existente de Google>
```

Mantener las variables actuales de MySQL, JWT, recuperación, almacenamiento y proveedores de IA. El dominio público del backend sigue apuntando al puerto 3000; su healthcheck es `/health`.

No utilizar el dominio del backend en GOOGLE_CALLBACK_URL. No copiar GOOGLE_CLIENT_SECRET, JWT_SECRET ni credenciales MySQL al servicio frontend ni crear versiones PUBLIC de estas variables. No hay migraciones MySQL nuevas para este cambio.

## Google Cloud Console

En el cliente OAuth de tipo **Aplicación web**, registrar como **URI de redirección autorizada**, exactamente:

```text
https://documenta-ia.up.railway.app/api/auth/google/callback
```

Conservar esta URI adicional para el entorno local:

```text
http://localhost:3000/api/auth/google/callback
```

El flujo del servidor no requiere una librería de autenticación Google en el navegador. Si el cliente tiene configurados orígenes JavaScript autorizados, usar `https://documenta-ia.up.railway.app` y, para desarrollo, `http://localhost:3002`; no son las URI completas del callback. Mantener las condiciones actuales de la pantalla de consentimiento y los usuarios de prueba si el proyecto de Google sigue en modo de pruebas.

## Despliegue y verificación

1. Guardar la URI en Google Cloud, actualizar las variables del backend y desplegarlo.
2. Guardar las variables del frontend y reconstruir/desplegar su imagen Docker. Confirmar en los logs que se utiliza Dockerfile y que Nginx está escuchando en PORT. Railway detecta el Dockerfile dentro del Root Directory; no se añade configuración heredada railway.json.
3. Abrir `https://documenta-ia.up.railway.app/api/auth/google`. Debe responder con una redirección a Google, estableciendo una cookie HttpOnly, Secure y SameSite=Lax para el frontend.
4. Confirmar que el redirect_uri de Google es el callback del frontend. Después del consentimiento, se vuelve a `/auth/google` del frontend y se hace POST a `/api/auth/google/sesion` del mismo origen. No debe haber llamadas del navegador al dominio público del backend.
5. El ticket de un uso utiliza HttpOnly, Secure y SameSite=Strict. Las cookies no incluyen Domain ni se reescriben en el proxy. El canje exige el Origin exacto del frontend y borra las cookies antes de enviar el JWT en JSON. Los roles y el almacenamiento de sesión existentes se conservan.
6. Comprobar también el login tradicional, adjuntos y descarga de documentos. El proxy conserva rutas, parámetros, cuerpos binarios, Origin, Authorization y Cookie; no transforma los errores de API en HTML ni reintenta canjes. Los tiempos de espera existentes para IA se mantienen.

Permanecen activos state, nonce, PKCE S256, validación del ID token y del correo verificado, expiración y consumo atómico de flujos/tickets, HTTPS y mismo origen en producción. No se confía en Host ni X-Forwarded-Host para construir el callback. En local permanecen frontend 3002 y backend 3000.

## Pruebas

Ejecutar `npm test` en ambos proyectos, `npm run check` en backend y `npm run check:static` y `npm run build` en frontend. `frontend/tests/reverseProxy.test.mjs` prueba el script de arranque y, cuando se define `NGINX_BINARY`, arranca Nginx real contra un servidor HTTPS temporal con un certificado de prueba. Requiere OpenSSL; se puede indicar OPENSSL_BINARY. Comprueba cookies, callback, cabeceras, cuerpos binarios, errores, logs sin query y rechazo de un hostname TLS incorrecto. No desactiva la verificación TLS ni utiliza cuentas reales.

Referencias: [Dockerfiles en Railway](https://docs.railway.com/builds/dockerfiles), [monorepos y Root Directory](https://docs.railway.com/deployments/monorepo), [proxy_pass y TLS de Nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html), [OAuth para aplicaciones web de Google](https://developers.google.com/identity/protocols/oauth2/web-server).
