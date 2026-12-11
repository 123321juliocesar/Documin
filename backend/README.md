# Backend Node.js 20.16+ + Express (arquitectura N capas)

Proyecto para **generación de documentos y contratos con IA**, siguiendo las carpetas `config`, `model`, `repository`, `service`, `controller`, `routes` y `server.js` de tu captura. No contiene frontend.

**Tecnologías:** Node.js 20.16+, Express 5, MySQL 8.0.16+, JWT, bcrypt, nodemailer/SMTP, almacenamiento local, Netlify Blobs o Cloudinary, SDK `@google/genai`, `docx`, `pdfkit` y extracción de texto con `mammoth`/`pdf-parse`.

## 1. Estructura

```text
backend-documentos-node20/
├─ config/             # Configuración, Cloudinary y pool de MySQL
├─ model/              # Validación de entradas y esquemas JSON
├─ repository/         # SOLO consultas SQL / transacciones
├─ service/            # Reglas de negocio, almacenamiento, Gemini, SMTP
├─ controller/         # Request y Response HTTP
├─ routes/             # SOLO vincula endpoints con controladores
├─ middleware/         # JWT, administrador, errores, archivos, límites
├─ utils/              # Clases y funciones auxiliares
├─ database/schema.sql # Tus 8 tablas originales
├─ scripts/            # Administrador inicial y check de sintaxis
├─ examples/           # Ejemplos .http y JSON
├─ tests/              # Pruebas sin servicios externos
├─ app.js              # Configuración de Express
├─ server.js           # Arranque del servidor
├─ package.json
```

Las variables de backend se leen desde el `.env` de la raiz del repositorio.

Flujo de llamadas: `route -> controller -> service -> repository -> MySQL`. Los servicios pueden acceder a `AlmacenamientoService`, `GeminiService` o `CorreoService`; los controladores **no contienen SQL**.

## 2. Ejecutar en Windows con VS Code

1. Instala **Node.js 20.16 o superior (dentro de la rama 20)** y MySQL 8. Copia/descomprime todo el proyecto.
2. En **MySQL Workbench**, ejecuta **`database/schema.sql`** sobre una **base nueva**. Si ya tienes las 8 tablas, no ejecutes de nuevo los `CREATE TABLE` sin revisar.
3. Abre la carpeta en VS Code, abre una terminal PowerShell y ejecuta:

```powershell
node -v
npm install
if (!(Test-Path ..\.env)) { Copy-Item ..\.env.example ..\.env }
```

4. Edita `..\.env`. Cambia el usuario y contraseña MySQL y coloca un `JWT_SECRET` aleatorio de **al menos 32 caracteres** (généralo con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). `STORAGE_DRIVER=local` permite probar archivos localmente sin Netlify.
5. Inicia:

```powershell
npm run dev
```

`GET http://localhost:3000/health` debería responder `{ "ok": true, "servicio": "documentos-ia" }`.

> Requiere **conexión MySQL** incluso para iniciarse. Las dependencias deben instalarse con internet desde tu computadora. Si la base está vacía, crea el esquema antes de iniciar.

### Crear el primer administrador (sin permitir que un usuario se asigne el rol)

Con el esquema ya cargado:

```powershell
$env:ADMIN_EMAIL="admin@ejemplo.com"
$env:ADMIN_PASSWORD="una-clave-fuerte-de-mas-de-12"
$env:ADMIN_NOMBRES="Administrador"
$env:ADMIN_APELLIDOS="Principal"
npm run admin
```

Luego **borra las variables temporales de la terminal** o cierra la terminal. Las cuentas registradas por la API reciben automáticamente rol `Usuario`. No existe registro público de administradores.

## 3. Configurar Netlify Blobs

- Crea un sitio/proyecto Netlify (los blobs son persistentes a través de los despliegues de ese sitio).
- Desde el panel copia **Project ID / Site ID** y crea un **Personal Access Token** con acceso al proyecto.
- Define en el backend (NO en Astro público):

```ini
STORAGE_DRIVER=netlify
NETLIFY_SITE_ID=tu-project-id
NETLIFY_API_TOKEN=tu-token-privado
NETLIFY_BLOBS_REGION=us-east-2
```

Los *stores* usados son `plantillas`, `documentos`, `referencias` y `perfiles`. El almacenamiento persiste JSON y archivos: el editor real debes implementarlo en Astro. Nunca entregues las credenciales al navegador. La autorización de lecturas/escrituras se realiza en Express. Si eliges `STORAGE_DRIVER=local`, se usa `data/` (solo para desarrollo).

### Usar Cloudinary para plantillas y archivos

En `.env`, selecciona Cloudinary e incluye las credenciales del servidor obtenidas en el panel de Cloudinary:

```ini
STORAGE_DRIVER=cloudinary
CLOUDINARY_CLOUD_NAME=tu-cloud-name
CLOUDINARY_API_KEY=tu-api-key
CLOUDINARY_API_SECRET=tu-api-secret
```

Al crear una plantilla, se requiere un archivo original PDF o DOCX. Si `estructura.contenido_base` está vacío, el backend extrae su texto con `pdf-parse` o `mammoth`; si el resultado sigue vacío, rechaza la plantilla y solicita completar el contenido base. Los PDF escaneados sin capa de texto requieren texto manual (no se aplica OCR). La estructura JSON y el archivo original se guardan como recursos `raw` **privados** en Cloudinary. MySQL conserva `secure_url`, `public_id`, `resource_type`, `delivery_type` y el tamaño; `archivos_referencia` mantiene además el MIME. El `public_id` de archivos raw conserva su extensión, por ejemplo `.docx`. Las descargas se realizan en el backend con URL firmada de corta duración y bytes binarios; las claves y URLs internas no se devuelven a Astro ni a Gemini.

Para una base existente, aplica una sola vez `database/migrations/20261202_cloudinary_asset_metadata.sql` después de respaldarla. Después de desplegar el código y configurar Cloudinary, copia los assets existentes del tipo público `upload` al tipo privado:

```powershell
npm run migrate:cloudinary-private -- --apply
```

La migración requiere `STORAGE_DRIVER=cloudinary` y las credenciales de Cloudinary en el backend. Las cargas nuevas ya son privadas; la migración de base de datos no cambia por sí sola el nivel de acceso de los assets históricos.

Al generar una exportación DOCX desde una plantilla DOCX, se conserva el documento original y se sustituyen sus marcadores con Docxtemplater/PizZip. `{contenido}` inserta el texto generado y `{clave_del_campo}` inserta un campo, por ejemplo `{nombre_cliente}`. Si falta `{contenido}`, se agrega al final del documento exportado; si la plantilla está dañada o no se puede procesar, se descarga un Word básico con el título y el texto generado. El original almacenado no se modifica y la plantilla no bloquea la descarga. La exportación PDF mantiene su flujo PDF actual.

Los adjuntos y borradores nuevos se guardan en Cloudinary con acceso privado. Para no romper documentos creados antes de este cambio, la lectura de borradores también intenta el delivery `upload` legado si los tipos `private` y `authenticated` devuelven 404. Esto conserva la descarga desde la aplicación, pero no cambia la privacidad de esos assets antiguos. Las fotos de perfil se cargan como imágenes y su URL segura de Cloudinary se guarda en MySQL; el perfil la devuelve en `foto_perfil_url` y `/api/usuarios/me/foto` redirige a esa URL. Al cambiar desde otro driver, los archivos preexistentes no se migran automáticamente.

## 4. Gemini

En `.env`:

```ini
GEMINI_API_KEY=coloca-tu-api-key
GEMINI_MODEL=gemini-3-flash-preview
```

Puedes cambiar el modelo por otro habilitado en tu cuenta. La ruta `POST /api/documentos/:id/generar-ia` usa Gemini para redactar documentos; crear y guardar plantillas se hace manualmente y no requiere Gemini. El chat independiente usa `POST /api/chat`: conserva el historial enviado por el cliente, responde en español y devuelve una plantilla activa cuando reconoce el tipo de documento. El frontend crea un borrador con esa plantilla y abre el editor automáticamente. El botón de voz transcribe en el navegador y envía la transcripción como mensaje. **No** se crea una tabla `generaciones_ia`, respetando tu decisión. Gemini recibe los campos actuales, el JSON de plantilla, el contexto y hasta 3 archivos asociados (PDF, DOCX o TXT). Para PDF usa bytes inline; para DOCX extrae texto con `mammoth`. El texto de referencia no tiene permiso para modificar instrucciones del servidor.

**Importante:** los contratos generados deben revisarse por personas competentes antes de usarse como instrumentos legales.

## 5. Correo SMTP / contraseña olvidada

Configura un servidor SMTP autorizado:

```ini
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=cuenta-que-envia@gmail.com
SMTP_PASSWORD=contraseña-de-aplicacion-o-credencial-SMTP
MAIL_FROM="Documentos IA <cuenta-que-envia@gmail.com>"
FRONTEND_URL=http://localhost:4321
```

**Gmail:** normalmente necesitas contraseña de aplicación (si la cuenta y sus políticas lo permiten) o un proveedor transaccional. Nunca uses la contraseña normal de tu cuenta Gmail como credencial de aplicación ni subas `.env` a GitHub.

Para probar **solo en desarrollo** sin SMTP, establece `DEV_EMAIL_LOG=true`. Los enlaces aparecen en consola; nunca actives esta opción en producción.

### Recuperación segura con correo alternativo

1. El usuario inicia sesión y llama a `POST /api/auth/correo-alternativo` con `{"correo":"alternativo@ejemplo.com"}`.
2. El servidor guarda ese correo **sin verificar**, crea un token aleatorio y envía el enlace `/verificar-correo-recuperacion?token=...` del frontend.
3. La página Astro recoge el token y llama a `POST /api/auth/verificar-correo-alternativo` con `{ "token": "..." }`.
4. Una vez verificado, el usuario puede solicitar `POST /api/auth/olvide-password` escribiendo su correo principal **o el alternativo previamente verificado**.
5. Astro muestra el enlace recibido y envía `POST /api/auth/restablecer-password` con `{"token":"...","passwordNueva":"..."}`.
6. El token se guarda **solo como SHA-256**, dura 15 minutos (verificación alternativa 30 minutos) y es de un solo uso.

El servidor siempre responde genéricamente a la solicitud de recuperación (no dice si el correo existe). Conviene añadir HTTPS, monitoreo, bloqueo por cuenta y revocación de JWT para producción. Los JWT actuales duran 1 hora; **este esquema no permite revocación inmediata de JWT emitidos previamente** sin tabla/columna adicional.

## 6. API completa

Las rutas que requieren inicio de sesión deben enviar `Authorization: Bearer TOKEN`. Un administrador también usa un token propio.

| Método | Ruta | Permiso | Acción |
|---|---|---|---|
| POST | `/api/auth/registro` | Público | Registrarse como Usuario |
| POST | `/api/auth/login` | Público | Iniciar sesión, obtener JWT |
| POST | `/api/auth/correo-alternativo` | Autenticado | Registrar alternativo pendiente |
| POST | `/api/auth/verificar-correo-alternativo` | Público con token | Confirmar alternativo |
| POST | `/api/auth/olvide-password` | Público | Enviar enlace (correo existente) |
| POST | `/api/auth/restablecer-password` | Público con token | Nueva contraseña |
| GET | `/api/usuarios/me` | Autenticado | Consultar perfil |
| PATCH | `/api/usuarios/me` | Autenticado | Editar nombres y apellidos |
| PATCH | `/api/usuarios/me/password` | Autenticado | Cambiar contraseña actual |
| POST | `/api/usuarios/me/foto` | Autenticado | Subir foto (`multipart: foto`) |
| GET | `/api/usuarios/me/foto` | Autenticado | Redirigir a la URL de Cloudinary (o servir foto antigua) |
| GET | `/api/usuarios` | Administrador | Listar usuarios |
| GET | `/api/usuarios/roles` | Administrador | Listar roles |
| PATCH | `/api/usuarios/:id/rol` | Administrador | Cambiar rol |
| PATCH | `/api/usuarios/:id/estado` | Administrador | Activar / desactivar una cuenta |
| GET | `/api/tipos-documento` | Público | Tipos activos |
| POST | `/api/tipos-documento` | Administrador | Crear tipo |
| PATCH | `/api/tipos-documento/:id` | Administrador | Editar o desactivar tipo |
| GET | `/api/plantillas` | Público | Plantillas activas |
| GET | `/api/plantillas/:id` | Público | Plantilla con esquema JSON |
| POST | `/api/plantillas` | Administrador | Crear plantilla con archivo PDF/DOCX obligatorio |
| PATCH | `/api/plantillas/:id` | Administrador | Editar plantilla / revisión |
| DELETE | `/api/plantillas/:id` | Administrador | Desactivar plantilla |
| POST | `/api/chat` | Autenticado | Conversar con Gemini y detectar una plantilla activa |
| GET | `/api/documentos?estado=borrador` | Propietario | Listar documentos |
| POST | `/api/documentos` | Autenticado | Crear borrador |
| GET | `/api/documentos/:id` | Propietario | Leer contenido actual |
| PATCH | `/api/documentos/:id` | Propietario | Nombre / descripción |
| PUT | `/api/documentos/:id/autoguardado` | Propietario | Guardar cambios automáticamente |
| POST | `/api/documentos/:id/generar-ia` | Propietario | Generar contenido y dejarlo en borrador |
| POST | `/api/documentos/:id/guardar` | Propietario | Crear versión confirmada |
| GET | `/api/documentos/:id/versiones` | Propietario | Historial de versiones |
| GET | `/api/documentos/:id/versiones/:numero` | Propietario | Ver versión antigua |
| POST | `/api/documentos/:id/versiones/:numero/restaurar` | Propietario | Copiar versión a borrador |
| GET | `/api/documentos/:id/exportar?formato=pdf` | Propietario | Descargar PDF |
| GET | `/api/documentos/:id/exportar?formato=docx` | Propietario | Descargar Word |
| DELETE | `/api/documentos/:id` | Propietario | Archivar (no elimina definitivamente) |
| POST | `/api/documentos/:id/desarchivar` | Propietario | Restaurar desde archivo |
| POST | `/api/archivos/plantilla/:id` | Administrador | Subir referencia para plantilla |
| POST | `/api/archivos/documento/:id` | Propietario | Subir referencia para documento |
| GET | `/api/archivos?documentoId=1` | Propietario | Listar archivos |
| GET | `/api/archivos?plantillaId=1` | Administrador | Listar archivos de plantilla |
| GET | `/api/archivos/:id/descargar` | Autorizado | Descargar referencia |
| DELETE | `/api/archivos/:id` | Autorizado | Borrar referencia |

## 7. Flujo completo en Astro 7

### Crear plantilla (admin)

`POST /api/plantillas`:

```json
{
  "id_tipo_documento": 1,
  "nombre": "Contrato de alquiler",
  "descripcion": "Contrato de vivienda",
  "estructura": {
    "campos": [
      {"clave":"arrendador","etiqueta":"Nombre del arrendador","tipo":"texto","obligatorio":true},
      {"clave":"arrendatario","etiqueta":"Nombre del arrendatario","tipo":"texto","obligatorio":true},
      {"clave":"monto","etiqueta":"Monto mensual","tipo":"moneda","obligatorio":true},
      {"clave":"fecha_inicio","etiqueta":"Fecha de inicio","tipo":"fecha","obligatorio":true}
    ],
    "contenido_base": "CONTRATO DE ARRENDAMIENTO...",
    "instrucciones_ia": "Redactar en español formal sin inventar datos."
  }
}
```

**Los campos diferentes se guardan dentro del Blob JSON**, no en una tabla `campos_plantilla`.
Si `contenido_base` se envía vacío, se extrae el texto del PDF/DOCX adjunto para usarlo como contenido inicial; en un PDF escaneado, pega el texto en ese campo.

### Iniciar documento y autoguardar

`POST /api/documentos` con `{"id_plantilla":1,"nombre":"Mi contrato","descripcion":"Alquiler de departamento"}` crea borrador con `contenido.revision=0` y `formData={}`.

`PUT /api/documentos/1/autoguardado`:

```json
{
  "revisionEsperada": 0,
  "formData": {
    "arrendador": "Ana López",
    "arrendatario": "Luis Pérez",
    "monto": 1200,
    "fecha_inicio": "2026-12-01"
  },
  "contenido": "",
  "contexto": "Duración de un año"
}
```

La respuesta devuelve `revision=1`. Para el siguiente autoguardado manda la revisión actual; si otro cambio ocurrió en paralelo, se devuelve **409 `REVISION_CONFLICT`** y debes refrescar/combinar, en lugar de perder datos. Recomiendo autoguardar con *debounce* de 1–3 segundos y también al salir de un campo, NO por tecla.

`POST /api/documentos/1/generar-ia` genera texto y lo guarda como borrador. `POST /api/documentos/1/guardar` crea la primera versión. Después `GET /api/documentos/1/exportar?formato=pdf` entrega un PDF. Para volver a editar, basta abrir el documento y realizar otro autoguardado: el backend conserva la versión anterior.

### Formatos y límites

- JSON HTTP: máximo 1 MB.
- Referencias: PDF, DOCX o TXT, máximo **8 MB** por archivo.
- Foto: JPEG, PNG o WEBP, máximo **3 MB**.
- Gemini usa hasta 3 referencias por petición (máximo 12 MB en conjunto); no se garantiza fidelidad legal o visual de la plantilla.
- El PDF conserva el flujo de exportación existente. Un DOCX creado sin plantilla de origen es genérico; cuando se parte de una plantilla DOCX, se preserva su estructura y formato al reemplazar los marcadores, aunque plantillas complejas requieren validación visual.
- MySQL guarda **metadatos y claves** de los Blobs; no almacena binarios ni el historial de Gemini.

## 8. Pruebas y límites de esta entrega

```powershell
npm run check
npm test
```

- Se puede comprobar sintaxis sin servicios externos.
- Para pruebas de integración reales debes configurar MySQL, el proveedor de almacenamiento elegido (Netlify o Cloudinary), SMTP y Gemini. No se probó una conexión real a esas cuentas.
- Netlify Blobs y MySQL no comparten transacciones ACID. Se intentan compensaciones en errores de escritura, pero en producción se recomienda un trabajo periódico de limpieza de Blobs huérfanos y copias de seguridad.
- El mecanismo de roles es básico (`Administrador`/`Usuario`) y no implementa permisos adicionales por organización.
- La interfaz web de recuperación de contraseña debe implementarse en Astro usando las rutas indicadas.
- Las plantillas extraen texto de PDF y DOCX; los PDF escaneados no incluyen texto extraíble. Para producción incorpora antivirus, detección avanzada de archivos y límites por usuario.
- Las cuotas de uso de Gemini de este ejemplo son por IP/usuario **en memoria** y no equivalen a límites económicos globales. Si despliegas múltiples servidores, conviene límites distribuidos y presupuesto API.

### Fuentes oficiales

- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Gemini API: https://ai.google.dev/gemini-api/docs/document-processing
- Express 5: https://expressjs.com/en/5x/guide/error-handling/
