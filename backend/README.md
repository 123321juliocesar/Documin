# Backend Node.js 24 + Express (arquitectura N capas)

Proyecto para **generación de documentos y contratos con IA**, siguiendo las carpetas `config`, `model`, `repository`, `service`, `controller`, `routes` y `server.js` de tu captura. No contiene frontend.

**Tecnologías:** Node.js 24, Express 5, MySQL 8.0.16+, JWT, bcrypt, nodemailer/SMTP, almacenamiento local, Netlify Blobs o Cloudinary, SDK `@google/genai` y SDK oficial `openai`, `docx`, `pdfkit` y extracción de texto con `mammoth`/`pdf-parse`.

## 1. Estructura

```text
backend-documentos-node20/
├─ config/             # Configuración, Cloudinary y pool de MySQL
├─ model/              # Validación de entradas y esquemas JSON
├─ repository/         # SOLO consultas SQL / transacciones
├─ service/            # Reglas de negocio, almacenamiento, proveedores de IA, SMTP
├─ controller/         # Request y Response HTTP
├─ routes/             # SOLO vincula endpoints con controladores
├─ middleware/         # JWT, administrador, errores, archivos, límites
├─ utils/              # Clases y funciones auxiliares
├─ database/schema.sql # Esquema completo para instalaciones nuevas
├─ scripts/            # Administrador inicial y check de sintaxis
├─ examples/           # Ejemplos .http y JSON
├─ tests/              # Pruebas sin servicios externos
├─ app.js              # Configuración de Express
├─ server.js           # Arranque del servidor
├─ package.json
```

Las variables de backend se leen desde el `.env` de la raiz del repositorio.

Flujo de llamadas: `route -> controller -> service -> repository -> MySQL`. `AIService` selecciona un proveedor por solicitud y delega a `GeminiService` u `OpenAIService`; `AIUsageRepository` registra los tokens. Los controladores **no contienen SQL**.

## 2. Ejecutar en Windows con VS Code

1. Instala **Node.js 24** y MySQL 8. Copia/descomprime todo el proyecto.
2. En **MySQL Workbench**, crea y selecciona una **base vacía** con el nombre definido en `DB_NAME` y ejecuta **`database/schema.sql`**. Incluye las 8 tablas principales, `ai_usage`, `ai_quota_requests` y todas las columnas de las migraciones actuales. No apliques esas migraciones otra vez sobre el esquema nuevo. Para una base existente, respáldala y aplica únicamente sus migraciones pendientes.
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

Configura `AI_DEFAULT_PROVIDER=gemini` (predeterminado), las claves y modelos deseados en el `.env` de la raíz. Solo en una instalación anterior que aún no tenga estas tablas, aplica en orden `database/migrations/20261211_ai_usage.sql` y `database/migrations/20261211_ai_request_quotas.sql` para registrar tokens y habilitar los límites internos persistidos.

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

Una plantilla nueva se guarda con nombre, tipo y original DOCX, PDF o imagen JPEG/PNG/WEBP (máximo 8 MB), sin análisis obligatorio. Con `modo: "campos"`, `campos: []` y `analisis_confirmado: false`, se valida el archivo y se conserva sin extraer texto ni llamar a IA; también admite PDF escaneado e imagen. El modo `legacy` de plantillas anteriores mantiene su extracción de texto. La estructura JSON y el original se guardan como recursos `raw` privados en Cloudinary; MySQL conserva las referencias y metadatos. Las descargas usan URL firmada de corta duración y bytes binarios; las credenciales y URLs internas no se entregan al navegador ni a la IA.

Para una base existente, aplica una sola vez `database/migrations/20261202_cloudinary_asset_metadata.sql` después de respaldarla. Después de desplegar el código y configurar Cloudinary, copia los assets existentes del tipo público `upload` al tipo privado:

```powershell
npm run migrate:cloudinary-private -- --apply
```

La migración requiere `STORAGE_DRIVER=cloudinary` y las credenciales de Cloudinary en el backend. Las cargas nuevas ya son privadas; la migración de base de datos no cambia por sí sola el nivel de acceso de los assets históricos.

En plantillas de modo `campos`, la exportación DOCX modifica únicamente los fragmentos XML localizados de una copia del original; no agrega un párrafo `{contenido}` ni reconstruye el documento. Un campo sin valor conserva el texto o marcador original. PDF se completa sobre sus páginas y las imágenes se conservan como fondo del PDF exportado. Si una ubicación no es segura o el valor no cabe, se solicita corregirla; no se sustituye por un documento genérico. El exportador `legacy` de documentos anteriores conserva su flujo con Docxtemplater/PizZip.

### Plantillas inteligentes con campos estructurados

El administrador puede guardar directamente nombre, tipo y original, sin campos ni análisis confirmado. Analizar antes de guardar es opcional. Si decide detectar o agregar campos, revisa sus nombres, significado y ubicaciones antes de guardarlos: selecciona texto en DOCX o marca el área en PDF/imagen. Las coincidencias repetidas se resuelven por parte XML, párrafo, tabla, celda y contexto; una ubicación ambigua requiere selección manual. Al editar una plantilla, se muestra el mismo original privado. La migración `database/migrations/20261211_template_structured_fields.sql` se aplica una sola vez a bases existentes antes del despliegue; el esquema nuevo ya la incluye.

Al crear un borrador, se reconocen de forma determinista marcadores DOCX y campos de formulario PDF. Si no se obtienen campos, el primer rellenado o cambio conversacional prepara el esquema con el proveedor de IA seleccionado y valida las ubicaciones antes de modificar valores. La IA devuelve únicamente valores JSON para campos autorizados; no reescribe la plantilla ni sustituye datos ya ingresados. Los campos sin valor conservan su contenido original, y los obligatorios pendientes impiden la exportación final. La vista previa usa una copia del borrador; DOCX se completa mediante edición XML localizada, PDF con pdf-lib e imágenes como fondo PDF. Las ubicaciones dudosas y los valores que desbordan solicitan corrección. El análisis opcional del administrador sigue disponible en `POST /api/plantillas/analizar`; la vista previa es `GET /api/documentos/:id/preview?formato=pdf|docx`.

El editor también expone `POST /api/documentos/:id/conversacion`: en documentos basados en plantilla modifica únicamente los valores autorizados sobre el original; las ediciones exactas de texto libre se reservan para documentos sin plantilla. Conserva hasta 12 mensajes y hasta cinco snapshots de generación o cambios conversacionales para deshacer; los autoguardados manuales invalidan esos snapshots. La vista previa admite campos pendientes y la exportación final exige completar los obligatorios.

Los adjuntos y borradores nuevos se guardan en Cloudinary con acceso privado. Para no romper documentos creados antes de este cambio, la lectura de borradores también intenta el delivery `upload` legado si los tipos `private` y `authenticated` devuelven 404. Esto conserva la descarga desde la aplicación, pero no cambia la privacidad de esos assets antiguos. Las fotos de perfil se cargan como imágenes y su URL segura de Cloudinary se guarda en MySQL; el perfil la devuelve en `foto_perfil_url` y `/api/usuarios/me/foto` redirige a esa URL. Al cambiar desde otro driver, los archivos preexistentes no se migran automáticamente.

## 4. Proveedores de IA

El backend lee estas variables únicamente desde el `.env` de la raíz en desarrollo; en producción configúralas como variables privadas del servicio:

```ini
AI_DEFAULT_PROVIDER=gemini
AI_FALLBACK_PROVIDER=openai
AI_REQUEST_TIMEOUT_MS=60000
GEMINI_API_KEY=coloca-tu-api-key
GEMINI_MODEL=gemini-3-flash-preview
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4.1-mini
```

`AIService` centraliza la política para chat, análisis de plantillas, generación, campos y edición de Word. `AI_DEFAULT_PROVIDER` debe ser `gemini` y `AI_FALLBACK_PROVIDER` debe ser `openai` (ambos tienen esos valores por defecto). El campo `provider` del cliente se sigue validando por compatibilidad; seleccionar OpenAI no permite saltar la prioridad de Gemini. Se reutilizan las claves, modelos y adaptadores existentes, sin nuevas dependencias ni cambios de esquema MySQL.

OpenAI solo se ejecuta si la reserva de Gemini rechaza un límite interno horario/diario, si Gemini responde HTTP 402 (créditos agotados), o si un HTTP 429 contiene `RESOURCE_EXHAUSTED`, `quota_exceeded`, `rate_limit_exceeded` o un detalle estructurado `google.rpc.QuotaFailure`. Un 429 genérico, claves ausentes, autenticación, permisos, configuración, fallos de red, tiempo agotado, programación o respuestas inválidas no activan el respaldo. El estado 402 y la distinción entre errores de cuota y autenticación se documentan en [errores de Gemini](https://aistudio.google.com/docs/api-errors); los límites por proyecto se explican en [cuotas de Gemini](https://aistudio.google.com/docs/rate-limits).

Cada consulta nueva vuelve a comprobar Gemini: no hay proveedor alternativo permanente, sondeos en segundo plano ni reintentos del mismo adaptador. Si Gemini vuelve a responder, se usa inmediatamente en esa nueva consulta. OpenAI respeta sus propias cuotas por usuario, rol y categoría; si tampoco está disponible, se devuelve un mensaje simple sin ciclos de reintentos. No se cambian los límites existentes ni se garantiza un presupuesto monetario: el costo sigue dependiendo del modelo, los tokens y los límites configurados.

Los dos adaptadores reciben el mismo historial, instrucciones, esquema y archivos de referencia. Los DOCX/TXT se procesan como texto y los PDF como archivos. `ai_quota_requests` cuenta cada intento por proveedor. Un bloqueo interno no consume una reserva de Gemini; un rechazo externo de cuota conserva su intento y reserva el respaldo con una clave derivada determinista. La clave raíz bloquea repeticiones, incluso después de recuperarse Gemini. `ai_usage` guarda una sola respuesta con su proveedor efectivo y la clave lógica original. Un fallo al registrar consumo no repite la llamada. El texto y los archivos siguen siendo datos no confiables, sin capacidad para reemplazar las instrucciones del servidor. El chat conserva solo el contenido de las respuestas, sin añadir contadores técnicos al historial.

Las consultas de chat, generación y edición se cancelan después de `AI_REQUEST_TIMEOUT_MS` (60 segundos por defecto). El análisis usa `AI_TEMPLATE_ANALYSIS_TIMEOUT_MS` (45 segundos). El plazo total se comparte entre Gemini y el respaldo, incluyendo la comprobación de cuotas. El navegador limita esas esperas a 90 y 65 segundos respectivamente; mantén los tiempos del backend por debajo de esos valores. Cada adaptador se llama como máximo una vez por consulta. Una respuesta HTTP 503 se informa como indisponibilidad temporal y no activa OpenAI.

En localhost se lee el `.env` general de la raíz; en Railway configura `AI_DEFAULT_PROVIDER=gemini`, agrega únicamente `AI_FALLBACK_PROVIDER=openai` como nueva variable privada del servicio backend, conserva las cuatro variables de claves/modelos existentes y vuelve a desplegarlo. No agregues claves ni variables `PUBLIC_` de IA al frontend. Docker Compose ya transmite la nueva variable al backend. El frontend sigue en el puerto 3002 y el backend en 3000 (o `PORT` asignado por Railway).

Las pruebas `tests/aiFallback.test.js`, `tests/aiService.test.js` y `tests/aiAdapterErrors.test.js` simulan cuotas, recuperación, contexto, cancelaciones y respuestas HTTP de los adaptadores, sin llamadas pagadas a los proveedores.

La conversación y el botón Generar con IA en un Word sin campos configurados escanean el archivo completo: cuerpo, tablas, encabezados, pies y notas. Reconocen puntos continuos o separados, elipsis, líneas y marcadores con llaves, incluso cuando Word los divide entre fragmentos de formato. Envían la parte, el párrafo y el índice de cada espacio en una sola consulta; la IA aporta valores y el servidor reemplaza exactamente esos espacios. No se necesita pedir a la IA que adivine anclas o coordenadas. Se conservan el texto fijo, las ediciones manuales, las firmas y los espacios cuyos datos no se hayan proporcionado. Los cambios se pueden deshacer desde el editor. Si el navegador cancela la petición, también se cancela la consulta de IA y no se guarda su resultado.

Los límites se cuentan en ventanas móviles de una hora y 24 horas, por usuario y proveedor. Los valores predeterminados son 20 solicitudes por hora y 100 por día para usuarios, y 100 por hora y 500 por día para administradores. Se configuran en el único `.env` de la raíz:

```ini
AI_QUOTA_USER_HOURLY=20
AI_QUOTA_USER_DAILY=100
AI_QUOTA_ADMIN_HOURLY=100
AI_QUOTA_ADMIN_DAILY=500
```

Se pueden sobrescribir por proveedor con `AI_QUOTA_USER_GEMINI_HOURLY`, `AI_QUOTA_USER_OPENAI_DAILY`, etc.; y por proveedor y operación con nombres como `AI_QUOTA_USER_GEMINI_TEMPLATE_ANALYSIS_HOURLY`, `AI_QUOTA_ADMIN_OPENAI_GENERATION_DAILY` o `AI_QUOTA_USER_OPENAI_CONVERSATION_HOURLY`. Las operaciones son `TEMPLATE_ANALYSIS`, `GENERATION` (incluye generación de documentos y valores de plantilla) y `CONVERSATION` (incluye chat y modificaciones conversacionales). El límite por proveedor es el techo agregado; el límite por operación permite restringir aún más una categoría sin elevar ese techo. Cada intento consume un cupo interno antes de contactar al proveedor. El mensaje de límite indica solicitudes disponibles y el próximo restablecimiento. Un `429` de OpenAI o Gemini se identifica por separado: corresponde a la cuota real del proveedor y no a los límites internos de Documin.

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
FRONTEND_URL=http://localhost:3002
```

**Gmail:** normalmente necesitas contraseña de aplicación (si la cuenta y sus políticas lo permiten) o un proveedor transaccional. Nunca uses la contraseña normal de tu cuenta Gmail como credencial de aplicación ni subas `.env` a GitHub.

La recuperación utiliza ahora un código de seis dígitos enviado al respaldo verificado, con HMAC, tres intentos, caducidad, reenvío y revocación de sesiones. No se imprimen códigos ni enlaces en desarrollo.

Consulta la [guía completa de recuperación](docs/password-recovery.md) para migraciones, configuración SMTP, API y pruebas.

## 6. API completa

Las rutas que requieren inicio de sesión deben enviar `Authorization: Bearer TOKEN`. Un administrador también usa un token propio.

| Método | Ruta | Permiso | Acción |
|---|---|---|---|
| POST | `/api/auth/registro` | Público | Registrarse como Usuario |
| POST | `/api/auth/login` | Público | Iniciar sesión, obtener JWT |
| POST | `/api/auth/correo-alternativo` | Autenticado | Registrar alternativo pendiente |
| POST | `/api/auth/verificar-correo-alternativo` | Público con token | Confirmar alternativo |
| POST | `/api/auth/olvide-password` | Público | Enviar código al respaldo verificado |
| POST | `/api/auth/verificar-codigo-recuperacion` | Público con solicitud | Verificar seis dígitos y autorizar el cambio |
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
| POST | `/api/plantillas/analizar` | Administrador | Detectar campos de un archivo original con el proveedor seleccionado |
| POST | `/api/plantillas` | Administrador | Crear plantilla con archivo original PDF, DOCX o imagen |
| PATCH | `/api/plantillas/:id` | Administrador | Editar plantilla / revisión |
| DELETE | `/api/plantillas/:id` | Administrador | Desactivar plantilla |
| GET | `/api/ai/providers` | Autenticado | Consultar proveedores configurados y predeterminado |
| POST | `/api/chat` | Autenticado | Conversar con el proveedor predeterminado y detectar una plantilla activa |
| GET | `/api/documentos?estado=borrador` | Propietario | Listar documentos |
| POST | `/api/documentos` | Autenticado | Crear borrador |
| GET | `/api/documentos/:id` | Propietario | Leer contenido actual |
| PATCH | `/api/documentos/:id` | Propietario | Nombre / descripción |
| PUT | `/api/documentos/:id/autoguardado` | Propietario | Guardar cambios automáticamente |
| POST | `/api/documentos/:id/generar-ia` | Propietario | Generar contenido con el proveedor seleccionado y dejarlo en borrador |
| POST | `/api/documentos/:id/conversacion` | Propietario | Aplicar un cambio conversacional validado al borrador |
| POST | `/api/documentos/:id/deshacer` | Propietario | Deshacer el último cambio conversacional o generación |
| POST | `/api/documentos/:id/guardar` | Propietario | Crear versión confirmada |
| GET | `/api/documentos/:id/versiones` | Propietario | Historial de versiones |
| GET | `/api/documentos/:id/versiones/:numero` | Propietario | Ver versión antigua |
| POST | `/api/documentos/:id/versiones/:numero/restaurar` | Propietario | Copiar versión a borrador |
| GET | `/api/documentos/:id/exportar?formato=pdf` | Propietario | Descargar PDF |
| GET | `/api/documentos/:id/exportar?formato=docx` | Propietario | Descargar Word |
| GET | `/api/documentos/:id/preview?formato=pdf` | Propietario | Previsualizar el borrador con los campos actuales |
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

`POST /api/plantillas` usa `multipart/form-data`: envía el original en `archivo` y el siguiente JSON serializado en `datos`. No necesita una llamada previa a `/analizar`.

```json
{
  "id_tipo_documento": 1,
  "nombre": "Contrato de alquiler",
  "estructura": {
    "modo": "campos",
    "campos": [],
    "analisis_confirmado": false,
    "contenido_base": ""
  }
}
```

La definición se guarda en JSON y en `plantillas.definicion_campos`; no hay una tabla `campos_plantilla`. Los campos pueden identificarse al usar la plantilla. Si el administrador los define antes, debe proporcionar y revisar sus ubicaciones.

### Iniciar documento y autoguardar

`POST /api/documentos` con `{"id_plantilla":1,"nombre":"Mi contrato","descripcion":"Alquiler de departamento"}` crea borrador con `contenido.revision=0` y `formData={}`.

`PUT /api/documentos/1/autoguardado`: este ejemplo supone que el borrador ya tiene las cuatro claves indicadas. Si aún no hay campos identificados, envía `formData: {}` y usa `contexto` para indicar qué debe rellenar el agente.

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

`POST /api/documentos/1/generar-ia` completa valores de campos cuando el borrador parte de una plantilla; si aún no tiene campos, primero los identifica y valida. En documentos sin plantilla puede generar texto libre. `POST /api/documentos/1/guardar` crea una versión confirmada y `/exportar?formato=pdf|docx` descarga la copia completada en los formatos admitidos. El autoguardado posterior conserva la versión anterior.

### Formatos y límites

- JSON HTTP: máximo 1 MB.
- Referencias: PDF, DOCX o TXT, máximo **8 MB** por archivo.
- Foto: JPEG, PNG o WEBP, máximo **3 MB**.
- Gemini u OpenAI usan hasta 3 referencias por petición (máximo 12 MB en conjunto); no se garantiza fidelidad legal o visual de la plantilla.
- Las plantillas se completan sobre una copia del original y solo en ubicaciones validadas. DOCX con anclas ambiguas o valores que desbordan requiere intervención; no se garantiza un rellenado automático de cualquier archivo. Los documentos sin plantilla conservan el exportador de texto libre.
- MySQL guarda **metadatos y claves** de los Blobs, además de consumo de tokens por proveedor/modelo; no almacena binarios ni el historial de prompts y respuestas.

## 8. Pruebas y límites de esta entrega

```powershell
npm run check
npm test
```

- `npm test` comprueba el esquema local y ejecuta las pruebas unitarias sin conectarse a MySQL. Para revisar explícitamente las tablas de una base configurada, establece `RUN_MYSQL_TESTS=true` y ejecuta `node --test tests/esquema.test.js`; esa comprobación solo consulta el esquema, no aplica cambios.
- Se puede comprobar sintaxis sin servicios externos.
- Para pruebas de integración reales debes configurar MySQL, el proveedor de almacenamiento elegido (Netlify o Cloudinary), SMTP y al menos un proveedor de IA. No se probó una conexión real a esas cuentas.
- Netlify Blobs y MySQL no comparten transacciones ACID. Se intentan compensaciones en errores de escritura, pero en producción se recomienda un trabajo periódico de limpieza de Blobs huérfanos y copias de seguridad.
- El mecanismo de roles es básico (`Administrador`/`Usuario`) y no implementa permisos adicionales por organización.
- La interfaz web de recuperación está integrada en Astro/React. Las pruebas MySQL crean una cuenta temporal y la eliminan al finalizar; el envío real exige configurar SMTP.
- Guardar originales de modo `campos` sin campos no requiere extracción de texto ni OCR. Un PDF escaneado o imagen puede necesitar identificar y revisar sus áreas al rellenarlo; una ubicación incierta se corrige manualmente. Para producción incorpora antivirus y límites por usuario.
- Los límites internos de solicitudes de IA se persisten en MySQL y coordinan instancias mediante bloqueos consultivos; no representan una cuota económica de OpenAI o Gemini ni sustituyen las alertas de gasto y límites configurados en esas plataformas.

### Fuentes oficiales

- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Gemini API: https://ai.google.dev/gemini-api/docs/document-processing
- OpenAI API: https://developers.openai.com/api/docs/guides/text
- Express 5: https://expressjs.com/en/5x/guide/error-handling/

### Tiempo de análisis de plantillas

`AI_TEMPLATE_ANALYSIS_TIMEOUT_MS` limita la llamada de análisis a 45000 ms por defecto. Al superar ese tiempo, el backend cancela su conexión al proveedor y devuelve `504 AI_PROVIDER_TIMEOUT`; no reintenta ni cambia de proveedor. Si se cancela el análisis o se cierra el formulario, también se interrumpe la conexión HTTP al proveedor. El proveedor puede haber comenzado a procesar la solicitud antes de la cancelación. Este límite solo afecta al análisis de plantillas.

### Compatibilidad de Word y Google Docs

La importación admite `.docx` (también exportados por Google Docs) y `.doc` binario. Para `.doc`, se conserva el archivo original y una referencia adicional `Archivo editable de la plantilla` en `.docx`; el editor, el relleno y la exportación usan esa copia. La conversión no utiliza IA. Docker incluye LibreOffice. En Windows se detecta LibreOffice y, si no existe, se usa una instancia oculta e independiente de Word instalado. `LIBREOFFICE_PATH` permite indicar la ruta de soffice. La conversión tiene un límite de 60 segundos; si falta el motor o el archivo está protegido, se devuelve un error específico.

Prueba opcional de conversión real en Windows: `$env:RUN_WORD_CONVERSION_TEST='true'; node --test tests/conversionWord.test.js`. Las pruebas normales simulan el motor y no requieren Office.

### Escritura directa sobre Word

`GET /api/documentos/:id/editor` requiere propiedad del documento y devuelve la copia DOCX actual en `base64`, su `mimeType`, `revision` y el manifiesto `paragraphs` (`parte`, `parrafo`, `texto`, `editable`). La respuesta no se almacena en caché.

El autoguardado admite `manualEdits: [{ parte: "word/document.xml", parrafo: 0, antes: "Texto base", despues: "Texto corregido" }]`. El texto base debe coincidir con el párrafo de la copia completada; los índices incluyen párrafos vacíos y tablas. Omitir `manualEdits` conserva las ediciones existentes; enviar `[]` las elimina del borrador. Se validan límites y destinos y se parchea únicamente el texto XML afectado, incluidos tabuladores y saltos, conservando las demás partes. Las ediciones se incluyen en versiones, restauración, vista previa y exportación. No requiere migración SQL.

La IA sigue restringida a campos autorizados. Si intenta modificar un campo del mismo párrafo que una edición manual efectiva, recibe `409 MANUAL_FIELD_CONFLICT`; un texto base desactualizado produce `409 MANUAL_EDIT_TARGET_CHANGED`. El borrador permanece disponible para resolverlo sin perder el texto manual.
