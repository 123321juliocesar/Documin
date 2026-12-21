# DocumentaAI

Aplicacion con frontend Astro/React, API Express y MySQL externo. Gemini, OpenAI y las credenciales de almacenamiento se usan exclusivamente desde el backend.

## Despliegue en Dokploy

El `docker-compose.yml` despliega solo frontend y backend. MySQL debe estar desplegado por separado.

1. Crea una aplicacion **Docker Compose** en Dokploy para este repositorio y usa la raiz del repositorio como directorio Compose.
2. En **Environment**, configura las variables listadas en `.env.example` con los valores reales. El Compose no usa `env_file` ni requiere que exista `backend/.env`; las variables del panel se inyectan al backend al crear el contenedor.
3. Conecta MySQL a la red Docker externa `dokploy-network` y usa `DB_HOST=dump-dump-lgz0gc` (o el alias DNS real del contenedor visible en esa red). Si Dokploy usa otro nombre de red, establece `DOKPLOY_NETWORK_NAME` con ese nombre. No uses `localhost` ni `127.0.0.1` para una base en otro contenedor.
4. En Dokploy > Domains, asigna `dump.innovationunamba.tech` al servicio `frontend`, puerto de contenedor `3002`, y `dumpbackend.innovationunamba.tech` al servicio `backend`, puerto `3000`. Habilita HTTPS y confirma que ambos dominios apunten al servidor Dokploy.
5. Configura `PUBLIC_SITE_URL`, `FRONTEND_URL` y `CORS_ORIGIN` con `https://dump.innovationunamba.tech`, y `PUBLIC_API_URL` con `https://dumpbackend.innovationunamba.tech/api`.
6. Despliega y comprueba `https://dump.innovationunamba.tech/health` y `https://dumpbackend.innovationunamba.tech/health`.

### Variables

`.env.example` es una plantilla, no contiene valores validos de produccion. No guardes credenciales en Git. Configura las variables en el panel Environment de Dokploy.

- **MySQL:** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` y opcionalmente `DB_CONNECTION_LIMIT`. La aplicacion y su esquema deben existir antes de arrancar la API.
- **JWT:** `JWT_SECRET` debe ser aleatorio y tener al menos 32 caracteres. Genera uno con `openssl rand -base64 48`; no lo guardes en Git ni uses una clave de ejemplo.
- **Archivos:** `STORAGE_DRIVER=cloudinary` requiere `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` y `CLOUDINARY_API_SECRET`. No uses almacenamiento local en contenedores efimeros. Netlify Blobs solo es una alternativa si sus credenciales estan configuradas.
- **IA:** configura `AI_DEFAULT_PROVIDER=gemini` y `AI_FALLBACK_PROVIDER=openai`, junto con las claves y modelos existentes `GEMINI_API_KEY`/`GEMINI_MODEL` y `OPENAI_API_KEY`/`OPENAI_MODEL`, solo en el backend. Gemini siempre tiene prioridad; OpenAI solo interviene ante límites internos o cuota/créditos agotados confirmados por Gemini. Se conservan los límites independientes de cada proveedor y la protección contra consultas duplicadas. Consulta los detalles de [fallback y despliegue](backend/README.md#proveedores-de-ia).
- **Consumo y límites internos de IA:** aplica, en orden, `backend/database/migrations/20261211_ai_usage.sql` y `backend/database/migrations/20261211_ai_request_quotas.sql` a MySQL antes del despliegue. Los límites horarios/diarios son configurables por rol, proveedor y operación; son independientes de las cuotas reales de OpenAI y Gemini.
- **Plantillas estructuradas:** aplica una vez `backend/database/migrations/20261211_template_structured_fields.sql` a una base existente después de respaldarla. El administrador puede guardar nombre, tipo y original DOC/DOCX, PDF o imagen sin analizar ni definir campos. El análisis previo es opcional; si se definen campos antes de guardar, sus ubicaciones deben revisarse. Al usar la plantilla, la IA solo propone valores de campos localizados y autorizados. La vista previa admite pendientes; los campos obligatorios impiden la exportación final.
- **Correo:** configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` y `MAIL_FROM` para recuperar y verificar cuentas.
- **Recuperación por código:** aplica `npm run migrate:recovery` desde `backend` a una base existente y revisa [la guía de recuperación](backend/docs/password-recovery.md). Usa un respaldo verificado, seis dígitos y autorización de un solo uso; el cambio revoca las sesiones previas.
- **Origen web:** `PUBLIC_SITE_URL`, `FRONTEND_URL` y `CORS_ORIGIN` deben coincidir con el dominio HTTPS del frontend. Si se aceptan varios origenes, separalos con comas en `CORS_ORIGIN`.
- **Red:** `DOKPLOY_NETWORK_NAME` identifica una red Docker externa existente y compartida con MySQL; por defecto es `dokploy-network`. Confirma en Dokploy que la base de datos está conectada a esa red.

`PUBLIC_API_URL` es una variable pública de compilación del frontend; reconstruye la imagen después de cambiarla. Nginx escucha en `3002`, conserva `/api` como proxy y responde `/health` localmente para comprobar el frontend. El backend escucha en `3000` y tiene su propio healthcheck.

El Compose no expone puertos del host. Dokploy publica frontend y backend mediante su proxy HTTPS; MySQL permanece accesible solo por la red privada compartida. No abras el puerto MySQL publicamente.

### Si la base de datos es otro servicio de Dokploy

El backend de DocumentaAI y MySQL deben compartir una red Docker externa. Configura `DOKPLOY_NETWORK_NAME` con esa red si no se llama `dokploy-network`, conecta MySQL a ella y usa como `DB_HOST` el nombre de servicio o alias de red de MySQL. Confirma el nombre DNS visible en Dokploy antes de desplegar.

### Plantillas documentales inteligentes

Las migraciones de consumo de IA y de campos estructurados son aditivas y no eliminan datos. En instalaciones existentes, aplícalas una sola vez a la base usada por el backend antes de desplegar el código que las requiere. Guardar el original no ejecuta IA ni exige texto extraíble. Al crear un borrador se reconocen marcadores DOCX y campos de formulario PDF; si aún no hay campos, se identifican al primer rellenado con IA. Solo se completan ubicaciones válidas sobre una copia: el original permanece intacto y los valores vacíos no borran sus marcadores. Las ubicaciones ambiguas solicitan selección manual; no se reemplazan por conjetura.

Para una instalación nueva, crea y selecciona una base vacía con el nombre configurado en `DB_NAME` y ejecuta `backend/database/schema.sql`. Este esquema ya incluye las tablas de IA, cuotas y campos estructurados: las migraciones mencionadas arriba son solo para instalaciones anteriores y no se deben volver a ejecutar sobre este esquema.

## Desarrollo local

Requiere Docker Compose V2, o Node.js 24 para backend y frontend.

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

Para desarrollo local, usa el `.env` de la raiz para ambos proyectos. Configura `DB_HOST=127.0.0.1`, `STORAGE_DRIVER=local`, `CORS_ORIGIN=http://localhost:3002`, `FRONTEND_URL=http://localhost:3002`, `PUBLIC_API_URL=http://localhost:3000/api` y `PUBLIC_SITE_URL=http://localhost:3002`. El backend y Astro leen ese mismo archivo. Astro sirve el frontend en el puerto `3002` y Express en `3000`.

### Railway

Despliega `backend` y `frontend` como servicios separados desde sus respectivos Dockerfiles. Define las variables del backend en Railway (incluidas las variables de IA; nunca las expongas al frontend) y ejecuta la migración de consumo de IA indicada arriba. El frontend usa `API_UPSTREAM=documin.railway.internal:3000` por defecto para enviar `/api` al backend privado. Publica el frontend en el puerto `3002` y el backend en `3000`; conserva esos puertos al configurar los health checks y dominios.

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

El editor de Word permite escribir directamente en los párrafos de la hoja, sin análisis ni campos previos. Las ediciones manuales se autoguardan en el borrador y se conservan en versiones, restauración y descarga al guardar una versión. Se aplican sobre una copia del DOCX; el original permanece intacto. La IA conserva los párrafos editados manualmente y avisa si un campo solicitado entra en conflicto.

La instalación PWA, la política de caché pública, el estado sin conexión y las pruebas en computadora/celular se documentan en [docs/PWA.md](docs/PWA.md).
