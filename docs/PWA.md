# PWA de Documenta IA

El frontend sigue siendo Astro 6 + React + Tailwind, generado como sitio estático y servido por Nginx. Express, MySQL, JWT, Google OAuth y el proxy `/api` conservan su arquitectura. No hay migraciones de base de datos.

## Dependencias y compilación

`@vite-pwa/astro` 2.0.5 declara compatibilidad con Astro 6. En esta versión, el worker personalizado se compila con `strategies: 'buildSW'` y Rolldown; Workbox realiza el precache y la resolución de rutas. No se ha forzado la instalación de una versión antigua incompatible. `sharp` genera los iconos desde `public/brand-mark.svg`; los PNG resultantes están incluidos en el proyecto.

Dependencias directas agregadas de desarrollo: `@vite-pwa/astro@2.0.5`, `rolldown@1.0.0`, `workbox-precaching@7.4.1`, `workbox-routing@7.4.1` y `sharp@0.35.6`. Sus versiones y dependencias transitivas quedan fijadas en `package-lock.json`.

Desde `frontend`:

```powershell
npm ci
npm run pwa:icons
npm test
npm run check:i18n
npm run check:static
npm run build
npm run check:pwa
npm run preview
```

Abrir `http://localhost:3002`. `npm run dev` conserva el desarrollo habitual, pero no registra el SW para evitar cachés que interfieran con HMR. Para comprobar el proxy real, usar Docker/Nginx; `astro preview` solo sirve los archivos estáticos y no sustituye el proxy `/api` de Nginx. No se debe evaluar la autenticación de producción con `astro preview` sin ese proxy.

## Qué se almacena

El worker solo precarga archivos estáticos de `/_astro/`, los iconos, el manifest público, los SVG de marca, el osito PNG y `offline/index.html`. La lista se filtra y normaliza en `pwaPolicy.js`, incluyendo la transformación de rutas HTML que realiza Astro. Incluye todos los JS/CSS locales y las fuentes/imágenes compiladas presentes en esos archivos. No hay fuentes remotas. El GLB de 24 MB no es esencial para la recuperación offline y queda fuera; la pantalla offline usa exclusivamente el osito PNG local, conservando sus colores.

No se almacenan respuestas `/api`, HTML de `/app`, login/registro, callbacks OAuth, documentos PDF/Word, JSON privados, fotografías de usuarios, credenciales, tokens ni cuerpos POST. Las navegaciones normales se solicitan por red sin guardarlas; si la red falla se entrega la página offline pública. Las URL con parámetros de autenticación y las peticiones con Authorization siempre pasan a la red. No hay Background Sync ni reenvío automático de operaciones de escritura.

El informe `frontend/.cache/pwa-audit.json` enumera los recursos permitidos del build. `npm run check:pwa` falla si encuentra una entrada inesperada. La caché contiene **código de la aplicación**, no documentos de usuario. Sesiones y preferencias siguen utilizando los mecanismos ya existentes de la aplicación; esta mejora no los copia a Cache Storage.

## Desconexión y reconexión

Tras una primera carga conectada, esperar a que el SW termine de instalarse. El osito y la página offline estarán precargados. Si la página ya está abierta, se conserva el DOM y los formularios. El aviso no recarga ni desmonta el editor. Al volver la red, la comprobación pública puede recuperar los listados sin repetir escrituras. Una caída del backend se anuncia como problema del servidor, no como ausencia comprobada de internet.

Si se navega o se recarga sin red, se muestra `/offline/index.html` bajo la URL solicitada. Esa página no contiene datos personales ni pretende permitir editar documentos que no se han cargado. Al regresar internet intenta volver a la navegación original. El botón permite reintentar manualmente. Los callbacks OAuth y las URL con tokens no tienen fallback cacheado.

Una PWA no puede mostrar una página offline antes de haber completado su primera instalación conectada, ni después de que el usuario borre los datos del sitio. Cerrar/recargar una página con datos sin guardar sigue teniendo las consecuencias y protecciones existentes del navegador/editor.

## Actualizaciones

Cada build cambia las revisiones del precache. Workbox elimina recursos obsoletos al activar la nueva versión. No se utiliza `autoUpdate` ni `skipWaiting` incondicional.

Se muestra un aviso de actualización. El usuario puede elegir «Más tarde». «Actualizar aplicación» bloquea formularios modificados, consulta la protección de cambios del editor y pide al worker activar la actualización. El worker rechaza la activación si hay más de una ventana del origen. Solo la ventana que aceptó puede recargarse tras `controllerchange`, y vuelve a comprobar si el formulario cambió mientras esperaba. En otras ventanas no se fuerza una recarga. Si no se acepta, la actualización espera al cierre de las ventanas según el ciclo normal del navegador.

## Instalación y dispositivos

En Chrome/Edge y Android el botón aparece al recibir `beforeinstallprompt`; el navegador decide si se cumplen sus criterios y si presenta el diálogo. Si el usuario cancela, el botón puede desaparecer hasta que el navegador vuelva a ofrecerlo. En iPhone/iPad se ofrecen instrucciones: abrir en Safari → Compartir → Añadir a pantalla de inicio. En modo instalado (`display-mode: standalone` o `navigator.standalone`) el botón se oculta. No se solicitan permisos de notificación, cámara o ubicación.

Para probar en celular, desplegar **la nueva versión del frontend** en Railway y abrir su URL HTTPS desde Safari/Chrome. El dispositivo debe completar la primera carga y la instalación del worker con internet. Luego activar modo avión y navegar/recargar. Desactivarlo y comprobar la recuperación. Una dirección `http://192.168.x.x:3002` sirve para revisar el diseño en la misma red, pero **no es un contexto seguro para instalar/probar el SW**. HTTPS o localhost es obligatorio. Railway termina HTTPS y Nginx conserva el proxy y los encabezados actuales.

La PWA no añade variables de entorno. En Railway se conservan `PUBLIC_API_URL=/api`, `PUBLIC_SITE_URL=https://documenta-ia.up.railway.app` y `API_UPSTREAM=https://documin-production.up.railway.app` en el servicio frontend, además del `PORT` asignado por Railway. Las credenciales Google/IA y los secretos de sesión permanecen exclusivamente en el backend; no deben convertirse en variables `PUBLIC_`. El cambio requiere desplegar el frontend nuevo y no publica automáticamente los archivos locales.

## Docker y Nginx

El Dockerfile existente ya ejecuta `npm ci`, `npm run build` y copia **todo** `dist`, incluidos `sw.js`, manifest, iconos y offline. No necesita copiar credenciales ni herramientas de desarrollo al contenedor Nginx.

Desde la raíz, con Docker Desktop y el motor Linux iniciados:

```powershell
docker compose config --quiet
# Crear la red externa configurada en Compose solo si no existe:
docker network create dokploy-network
docker compose build frontend
# Alternativa para una imagen de prueba con nombre conocido:
docker build -t documenta-pwa-check:local ./frontend
```

Para comprobar el frontend aislado con el backend de Railway existente:

```powershell
docker run --rm -p 127.0.0.1:3002:3002 -e PORT=3002 -e API_UPSTREAM=https://documin-production.up.railway.app documenta-pwa-check:local
```

Si se usa Compose, obtener el nombre de imagen con `docker compose images frontend`. Detener primero `astro preview` si ocupa el puerto 3002. Para OAuth local usar las variables y callback local ya documentados; mezclar el frontend localhost con credenciales/callback de producción no equivale a una prueba válida del acceso con Google.

Si el contenedor local usa el backend de Railway, agregar `http://localhost:3002` a `CORS_ORIGIN` **del servicio backend** y aplicar/desplegar sus cambios. Conservar todos los orígenes ya permitidos; por ejemplo: `CORS_ORIGIN=https://documenta-ia.up.railway.app,http://localhost:3002`. Usar orígenes exactos, sin barra final ni comodines. No cambiar `FRONTEND_URL` ni el callback Google de producción para permitir esta prueba de correo/contraseña. Las peticiones POST del navegador incluyen Origin aunque Nginx las reenvíe; el proxy lo conserva por seguridad. Un GET público puede funcionar y el login seguir bloqueado por el origen. En la implementación actual, un origen rechazado dentro de `/api/auth` se presenta como 503 `AUTH_SERVICE_UNAVAILABLE`, porque el manejador oculta errores internos de autenticación. Esto no prueba que la contraseña sea incorrecta ni que el backend esté caído.

Nginx entrega `sw.js` con JavaScript, `Service-Worker-Allowed: /` y `Cache-Control: no-store, no-cache, must-revalidate`; el manifest usa `application/manifest+json` y revalidación. Los recursos con hash de `/_astro/` usan caché larga e immutable. HTML y `/api` llevan no-store. No hay fallback SPA que convierta un JS inexistente en HTML.

## Verificación manual

1. Build/preview o Docker: DevTools → Application → Manifest: nombre, iconos, standalone; Service Workers: estado activated y scope `/`.
2. Application → Cache Storage: debe haber solo recursos de la lista pública; nunca `/api`, `/app`, OAuth ni PDF/DOCX. Hacer login/consulta/descarga no debe añadir entradas privadas.
3. Network → Offline, navegar a una ruta de aplicación: osito, título, botón; ninguna API ficticia debe responder desde caché. Volver a Online: recuperar la navegación sin bucle.
4. Cortar solo el backend con frontend accesible: el aviso debe hablar del servidor y conservar el formulario. Reponer backend: reintentar recupera listados.
5. Escribir en un formulario; publicar otro build; comprobar el aviso. Intentar actualizar: debe bloquearse hasta terminar/guardar. Abrir dos pestañas: debe pedir cerrar las otras. No borrar el almacenamiento ni las sesiones para actualizar.
6. Instalar en escritorio/Android/iOS, cerrar y abrir el icono instalado. Comprobar que no muestra el botón de instalar y conserva el inicio de sesión existente.

Pruebas automatizadas: políticas de caché, navegación offline con Workbox simulado, restricción multiventana, instalación mediante evento simulado, detección iOS/standalone, protección de formularios, reconexión y auditoría de artefactos. Estas pruebas no sustituyen los diálogos reales de instalación ni los navegadores móviles. El motor Docker debe estar disponible para ejecutar y validar el contenedor; `docker compose config` solo valida su configuración.

## Resultado de la validación realizada

- Build de producción local correcto y build final de la imagen `documenta-pwa-check:local` correcto con Node 24 Alpine y Nginx.
- Suite de frontend: 107/107 pruebas correctas, sin omisiones, incluyendo el proxy HTTPS real con Nginx, cookies, OAuth, archivos, editor y formularios. Después del último ajuste de protección del editor se repitieron las seis pruebas PWA: 6/6 correctas.
- Auditoría de idiomas: 0 textos pendientes. Auditoría estática: 56 archivos con imports/rutas correctos. Auditoría de artefactos: 45 recursos públicos y dimensiones de iconos correctas.
- Chrome de escritorio: Service Worker `sw.js` activado y ejecutándose con scope `/`; Cache Storage muestra 45 entradas. Recarga con Offline activado: aparece la página local con osito blanco y bufanda roja. Al desactivar Offline vuelve automáticamente a la portada. Se comprobó el botón y se abrió el diálogo nativo de instalación, que se canceló sin instalar. También se observó el aviso de nueva versión.
- Docker: contenedor ejecutado temporalmente en `127.0.0.1:3102`; `nginx -t` correcto y 13 rutas verificadas por HTTP. SW con no-store/no-cache y scope `/`, manifest con MIME correcto, HTML/API con no-store, archivos con hash immutable y JS inexistente con 404. El worker del contenedor también enumera 45 recursos públicos. `docker compose config --quiet` correcto. No se iniciaron servicios de base de datos.
- Pendiente: instalación definitiva y apertura standalone en escritorio, Android/iOS reales, prueba de actualización con formularios en varias ventanas en un navegador real y repetición de estas verificaciones tras desplegar el frontend nuevo en Railway. La protección de formularios y de varias ventanas sí tiene pruebas automatizadas.

El build emite los avisos de chunks grandes y una advertencia de opciones de Rolldown de la integración (`codeSplitting.groups...debugName`). Ambos builds completaron y generaron el worker; no se han ocultado esas advertencias ni modificado dependencias internamente para silenciarlas.

## Archivos de esta implementación

- Configuración: `frontend/astro.config.mjs`, `frontend/nginx.conf`, `frontend/package.json`, `frontend/package-lock.json`.
- Worker y política: `frontend/src/sw.js`, `frontend/src/lib/pwaPolicy.js`.
- Interfaz y recuperación: `frontend/src/components/OfflineState.jsx`, `frontend/src/components/PwaControls.jsx`, `frontend/src/components/ConnectionStatus.jsx`, `frontend/src/components/UI.jsx`, `frontend/src/pages/offline.astro`, `frontend/src/lib/offlineRecovery.js`, `frontend/src/layouts/BaseLayout.astro`, `frontend/src/styles/global.css`.
- Iconos: `frontend/public/icons/pwa-192.png`, `pwa-512.png`, `pwa-maskable.png`, `pwa-apple.png`. Se reutiliza `frontend/public/offline-bear.png`, sin modificar sus colores.
- Idiomas: `frontend/src/i18n/es.json`, `frontend/src/i18n/qu.json`, `frontend/scripts/auditarTraducciones.mjs`.
- Herramientas y pruebas: `frontend/scripts/generarIconosPwa.mjs`, `frontend/scripts/verificarPwa.mjs`, `frontend/tests/pwa.test.mjs`, `frontend/tests/connectionStatus.test.mjs`.
- Documentación: `README.md` y este archivo. Dockerfile, Compose, backend y base de datos no requieren cambios.

La auditoría de npm sigue indicando seis avisos en el árbol existente de Astro y sus dependencias (uno crítico, uno alto, tres moderados y uno bajo). El informe propone un salto mayor a Astro 7; no se aplica `npm audit fix --force` ni se cambia de versión mayor como parte de la PWA. El runtime de la imagen final es Nginx estático, no el servidor Node de Astro. La evaluación y actualización de esas dependencias queda como tarea independiente.
