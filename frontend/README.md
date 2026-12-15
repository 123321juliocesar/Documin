# Documenta IA — Frontend profesional

**Astro 6 · Tailwind CSS 4 · React 19 (solo en módulos interactivos) · Heroicons · Node.js 24**

Frontend real para el backend existente `backend-documentos-node20` con Express 5 y 8 tablas MySQL. No incluye datos falsos ni una base de datos nueva.

## 1. Instalación en Windows — VS Code

1. Extrae el ZIP y abre **la carpeta `documenta_ia_astro6_tailwind4`** en VS Code.
2. Instala **Node.js 24**. Verifica que la terminal use la versión correcta:

   ```powershell
   node -v
   npm -v
   ```

   Si `node -v` no indica `v24.x.x`, cambia la versión antes de continuar. Astro 6 necesita Node >=22.12, pero este proyecto está preparado para 24.

3. Instala dependencias (requiere conexión a npm):

   ```powershell
   npm install
   ```

4. Si aun no existe, crea el `.env` general desde la raiz del repositorio:

   ```powershell
   if (!(Test-Path ..\.env)) { Copy-Item ..\.env.example ..\.env }
   ```

5. Comprueba en `..\.env`:

   ```env
   PUBLIC_API_URL=http://localhost:3000/api
   PUBLIC_SITE_URL=http://localhost:3002
   ```

6. Arranca Express/MySQL en **otra terminal** desde la carpeta del backend:

   ```powershell
   npm run dev
   ```

   Prueba `http://localhost:3000/health` (la API debe estar activa y conectada a MySQL).

7. Arranca el frontend:

   ```powershell
   npm run dev
   ```

   Abre la URL local indicada por `FRONTEND_PORT` en `..\.env` (por defecto, **http://localhost:3002**). El dashboard privado se abre desde `/app` después de iniciar sesión.

8. Comprueba el build para publicar:

   ```powershell
   npm run build
   npm run preview
   ```

   También puedes ejecutar `npm run check:static` (verifica referencias e integraciones de forma estática, no sustituye el build).

## 2. Muy importante: conexión al backend

Astro **no se conecta directamente a MySQL**. MySQL se queda en tu Express; Astro usa su API HTTP a través de `PUBLIC_API_URL`.

- Tu Express debe escuchar en `http://localhost:3000`.
- Habilita la URL local del frontend en `CORS_ORIGIN` de `..\.env` (reinicia Express al cambiar `.env`).
- Conserva la base `sistema_documentos` y las 8 tablas que ya implementaste.
- Comprueba que la tabla `usuarios` tenga `correo_recuperacion` y `correo_recuperacion_verificado_en`; de otro modo el registro fallará con `ER_BAD_FIELD_ERROR` (ocurrió anteriormente en tu proyecto).
- El frontend no inventa integración con Google: no aparece “Continuar con Google” porque tu backend no tiene OAuth.
- Las claves y modelos de Gemini/OpenAI, Netlify Blobs y SMTP se configuran **en el backend**, nunca en variables públicas del frontend.

### Rutas reales que se consumen

| Vista | Método y ruta Express |
|---|---|
| Registro | `POST /api/auth/registro` |
| Iniciar sesión | `POST /api/auth/login` |
| Recuperar contraseña | `POST /api/auth/olvide-password` |
| Verificar código de seis dígitos | `POST /api/auth/verificar-codigo-recuperacion` |
| Restablecer contraseña | `POST /api/auth/restablecer-password` |
| Perfil y foto | `GET/PATCH /api/usuarios/me`, `POST /api/usuarios/me/foto` |
| Correo alternativo | `POST /api/auth/correo-alternativo` |
| Catálogo público | `GET /api/tipos-documento` |
| Plantillas | `GET /api/plantillas`, `GET /api/plantillas/:id` |
| Documentos privados | `GET/POST /api/documentos`, `GET/PATCH /api/documentos/:id` |
| Autoguardado | `PUT /api/documentos/:id/autoguardado` (con `revisionEsperada`) |
| Guardar versión | `POST /api/documentos/:id/guardar` |
| IA (Gemini u OpenAI) | `POST /api/documentos/:id/generar-ia` |
| Historial | `GET /api/documentos/:id/versiones` |
| Exportación | `GET /api/documentos/:id/exportar?formato=pdf` o `docx` |
| Administración | CRUD de `/api/plantillas`, `/api/tipos-documento`, `/api/usuarios` (permisos admin) |

Las páginas privadas solo consumen información real tras la autenticación. La portada usa *ilustraciones de ejemplo*, no afirma que existan plantillas concretas en la base de datos.

## 3. Pantallas incluidas

- `/` — Portada pública con navegación por anclas, funcionalidades, catálogo ilustrativo, flujo, preguntas frecuentes y CTA al registro. El visitante no puede crear documentos.
- `/ingresar` — Acceso intuitivo con visibilidad de contraseña, recordarme, error y estado de carga.
- `/registro` — Registro con nombres, apellidos, correo, contraseña y validación básica.
- `/recuperar` — Solicitud al correo de respaldo verificado, seis casillas, caducidad de cinco minutos, reenvío a los sesenta segundos, contraseña con confirmación y pantalla de éxito.
- `/restablecer-password` y `/restablecer-contrasena` — Abren el mismo flujo seguro por código. El token de cambio solo se mantiene en memoria.
- `/verificar-correo-recuperacion?token=...` — Verificación de correo alternativo.
- `/app` — Dashboard, plantillas, borradores, documentos, editor, versiones, Word/PDF, ajustes y administración (por rol). Las plantillas se guardan con nombre, tipo y original sin analizar ni definir campos. El análisis del administrador es opcional; si define campos antes de guardar, revisa sus ubicaciones. Al crear un borrador se reconocen marcadores DOCX y formularios PDF; si no hay campos, se identifican al primer rellenado. El usuario revisa valores y pendientes sobre una vista previa del original completado.

## 4. Guía visual, cinco estados de UX y accesibilidad

Paleta neutra: tinta `#171717`, papel `#ffffff`, fondo `#f7f7f6`, borde `#e9e9e7`; colores de éxito/error únicamente para comunicar estado. Sistema de proximidad basado en 8px, tarjetas agrupadas, botones equivalentes con estilos equivalentes, tipografía DM Sans y Heroicons.

**Cinco estados interactivos:** (1) normal, (2) hover, (3) focus visible con teclado, (4) active/selected/pressed y (5) disabled; también hay feedback de carga, éxito, errores, vacío y autoguardado.

Se incluyen etiquetas asociadas a inputs, controles con nombres accesibles, `aria-pressed`, regiones `role=alert`/`role=status`, enlace para saltar al contenido, preferencia `prefers-reduced-motion`, navegación por teclado de modales y botón lateral para ir al principio o final de la página. La barra lateral privada se convierte en un menú desplegable en móvil.

## 5. SEO y rendimiento

- La portada es **HTML estático de Astro** y no hidrata componentes React; la aplicación divide las vistas en fragmentos y carga el editor solo cuando se abre.
- Títulos/descripciones por ruta, canonical únicamente cuando `PUBLIC_SITE_URL` apunta a un dominio real, Open Graph, Twitter Card, datos estructurados y `robots.txt`.
- Páginas de cuenta y dashboard marcadas como `noindex`.
- Tailwind 4 compilado con su plugin oficial Vite; clases del CSS y tokens neutrales. Se utiliza tipografía del sistema para evitar solicitudes externas de fuentes.
- La interfaz dispone de breakpoints para escritorio, tablet y móvil; en pantallas pequeñas la navegación lateral se convierte en un panel deslizable.

**Nota:** nadie puede garantizar “100/100” en Lighthouse, Core Web Vitals, SEO ni WCAG sin ejecutar pruebas sobre la versión desplegada con datos reales, hardware y conectividad. Estas medidas son una base de calidad, no una certificación. Para auditar, ejecuta `npm run build`, despliega y prueba Lighthouse (móvil y escritorio), axe DevTools, navegación exclusiva por teclado y zoom del navegador al 200%.

## 6. Importante sobre el editor y Word/PDF

El editor Tiptap permite formato y edición en documentos de texto libre. En documentos basados en plantilla, el agente rellena únicamente campos autorizados sobre una copia del original: no reescribe el documento ni borra marcadores que aún no tienen valor. DOCX usa cambios XML localizados; PDF e imágenes se completan en sus áreas designadas. Si una ubicación es ambigua o un valor no cabe, se solicita corregirla. Guardar la plantilla no necesita IA; el análisis previo es opcional y los campos se pueden identificar al usarla.

Los borradores se autoguardan con una breve demora, mientras la API está disponible. Si una pestaña entra en conflicto de revisión, se informa y no se sobrescriben silenciosamente los cambios.

## 7. Publicar el frontend en Netlify

`netlify.toml` está listo para compilar `npm run build` y publicar `dist` con Node 24. Configura en el panel de Netlify `PUBLIC_API_URL=https://TU-BACKEND-PUBLICO/api` (no `localhost`) y `PUBLIC_SITE_URL=https://TU-DOMINIO`; vuelve a desplegar cuando cambies las variables públicas. Tu Express debe aceptar el origen real mediante CORS y servir HTTPS.

Este frontend no hospeda Express ni crea automáticamente Netlify Blobs. El acceso a Blobs debe permanecer en el backend para no revelar tokens de almacenamiento.

## 8. Cómo reportar un error

Adjunta el error de la consola del navegador (F12 > Console), la pestaña Network y el mensaje de la terminal del backend. Si el registro falla con `Unknown column correo_recuperacion`, agrega esas columnas faltantes a MySQL antes de seguir.

Los archivos Word `.docx` se cargan en una única hoja principal con controles de campos, zoom y autoguardado. No se genera una segunda vista previa inferior. Google Docs se admite mediante archivos exportados como Microsoft Word (`.docx`); no hay sincronización directa con una cuenta de Google. Los `.doc` de Word 97–2003 se convierten a una copia `.docx`, conservando el original.

La escritura está activada por defecto en la hoja Word: haz clic en un párrafo para escribir, borrar o añadir saltos de línea. El cursor se mantiene durante el autoguardado; al volver a abrir el documento se recupera el texto. Para descargar estos cambios, usa **Guardar versión** antes de Word. El formato del texto sigue el de la plantilla; los dibujos y las imágenes se conservan.
