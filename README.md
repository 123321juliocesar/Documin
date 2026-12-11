# DocumentaAI

Aplicacion con frontend Astro/React, API Express y MySQL externo. Gemini y las credenciales de almacenamiento se usan exclusivamente desde el backend.

## Despliegue en Dokploy

El `docker-compose.yml` despliega solo frontend y backend. MySQL debe estar desplegado por separado.

1. Crea una aplicacion **Docker Compose** en Dokploy para este repositorio y usa la raiz del repositorio como directorio Compose.
2. En **Environment**, configura las variables listadas en `.env.example` con los valores reales. El Compose no usa `env_file` ni requiere que exista `backend/.env`; las variables del panel se inyectan al backend al crear el contenedor.
3. Conecta MySQL a la red Docker externa `dokploy-network` y usa `DB_HOST=dump-dump-lgz0gc` (o el alias DNS real del contenedor visible en esa red). Si Dokploy usa otro nombre de red, establece `DOKPLOY_NETWORK_NAME` con ese nombre. No uses `localhost` ni `127.0.0.1` para una base en otro contenedor.
4. En Dokploy > Domains, asigna `dump.innovationunamba.tech` al servicio `frontend`, puerto de contenedor `80`, y `dumpbackend.innovationunamba.tech` al servicio `backend`, puerto `3002`. Habilita HTTPS y confirma que ambos dominios apunten al servidor Dokploy.
5. Configura `PUBLIC_SITE_URL`, `FRONTEND_URL` y `CORS_ORIGIN` con `https://dump.innovationunamba.tech`, y `PUBLIC_API_URL` con `https://dumpbackend.innovationunamba.tech/api`.
6. Despliega y comprueba `https://dump.innovationunamba.tech/health` y `https://dumpbackend.innovationunamba.tech/health`.

### Variables

`.env.example` es una plantilla, no contiene valores validos de produccion. No guardes credenciales en Git. Configura las variables en el panel Environment de Dokploy.

- **MySQL:** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` y opcionalmente `DB_CONNECTION_LIMIT`. La aplicacion y su esquema deben existir antes de arrancar la API.
- **JWT:** `JWT_SECRET` debe ser aleatorio y tener al menos 32 caracteres. Genera uno con `openssl rand -base64 48`; no lo guardes en Git ni uses una clave de ejemplo.
- **Archivos:** `STORAGE_DRIVER=cloudinary` requiere `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` y `CLOUDINARY_API_SECRET`. No uses almacenamiento local en contenedores efimeros. Netlify Blobs solo es una alternativa si sus credenciales estan configuradas.
- **IA:** configura `GEMINI_API_KEY` para habilitar la generacion.
- **Correo:** configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` y `MAIL_FROM` para recuperar y verificar cuentas.
- **Origen web:** `PUBLIC_SITE_URL`, `FRONTEND_URL` y `CORS_ORIGIN` deben coincidir con el dominio HTTPS del frontend. Si se aceptan varios origenes, separalos con comas en `CORS_ORIGIN`.
- **Red:** `DOKPLOY_NETWORK_NAME` identifica una red Docker externa existente y compartida con MySQL; por defecto es `dokploy-network`. Confirma en Dokploy que la base de datos está conectada a esa red.

`PUBLIC_API_URL` es una variable pública de compilación del frontend; reconstruye la imagen después de cambiarla. El navegador usa el dominio API dedicado. Nginx conserva `/api` como proxy y responde `/health` localmente para comprobar el frontend; el backend tiene su propio healthcheck.

El Compose no expone puertos del host. Dokploy publica frontend y backend mediante su proxy HTTPS; MySQL permanece accesible solo por la red privada compartida. No abras el puerto MySQL publicamente.

### Si la base de datos es otro servicio de Dokploy

El backend de DocumentaAI y MySQL deben compartir una red Docker externa. Configura `DOKPLOY_NETWORK_NAME` con esa red si no se llama `dokploy-network`, conecta MySQL a ella y usa como `DB_HOST` el nombre de servicio o alias de red de MySQL. Confirma el nombre DNS visible en Dokploy antes de desplegar.

## Desarrollo local

Requiere Docker Compose V2, o Node.js `20.16+` para backend y Node.js 24 para frontend.

```powershell
cd backend
npm ci
npm run dev
```

En otra terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Para desarrollo local, usa el `.env` de la raiz para ambos proyectos. Configura `DB_HOST=127.0.0.1`, `STORAGE_DRIVER=local`, `CORS_ORIGIN=http://localhost:3002`, `FRONTEND_URL=http://localhost:3002`, `PUBLIC_API_URL=http://localhost:3000/api` y `PUBLIC_SITE_URL=http://localhost:3002`. El backend y Astro leen ese mismo archivo; `FRONTEND_PORT` controla el puerto local del frontend. No uses el URL de API local en el despliegue de Dokploy.

## Validacion

```bash
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
docker compose logs --tail=100
```

Comprobaciones del codigo:

```bash
cd backend && npm test && npm run check
cd ../frontend && npm run check && npm run check:static && npm run build
```

El backend comprueba la conectividad MySQL (`SELECT 1`) antes de iniciar. El healthcheck de backend depende de que esa conexion funcione. Los archivos persistentes dependen de Cloudinary (o del driver remoto configurado), no del filesystem efimero del contenedor.
