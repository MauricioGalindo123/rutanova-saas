# Turnstile y correo: preparación privada de RutaNova staging

**Decisión posterior del propietario:** Resend Free ya creado; ensayo autorizado únicamente con `onboarding@resend.dev` hacia su Gmail exacto, sin comprar dominio ni publicar todavía. Ver [preparación restringida y pasos actuales](RESEND_RESTRICTED_STAGING.md). El dominio propio será necesario para enviar a terceros, no para este ensayo personal.

Actualizado el 05/11/2026. El propietario confirma el widget **RutaNova staging**, modo **Managed**, hostname `rutanova-staging.tiendamm.workers.dev`. No se consultaron sus claves en Cloudflare. No se creó ni publicó un Worker, no se activó R2 y no se ejecutaron migraciones remotas.

## 1. Guardar las claves personalmente

1. Abrir `C:\BD\RutaNova-SaaS\rutanova-saas\.dev.vars.staging` en un editor local.
2. Pegar la Site Key después de `TURNSTILE_SITE_KEY=` y la Secret Key después de `TURNSTILE_SECRET_KEY=`. Una clave por línea, sin prefijo `VITE_`, sin comillas tipográficas ni espacios adicionales. Guardar.
3. No pegar las claves en el chat, tickets, capturas, comandos con valores ni archivos de configuración versionados. Mantener una copia en un gestor de contraseñas.
4. Desde una terminal de esa carpeta ejecutar:

   ```powershell
   npm run staging:secrets:check
   ```

El comprobador es exclusivamente local: informa presencia/formato, rechaza claves de prueba conocidas y confirma que el archivo está ignorado y fuera del índice Git. Nunca muestra valores, no ejecuta el archivo como código ni contacta Cloudflare. Salida 0 significa únicamente comprobaciones locales correctas; no demuestra que la pareja pertenezca al widget. Salida 1 con claves vacías es esperada hasta completarlas.

El archivo contiene texto plano: la exclusión de Git no es cifrado ni protege frente a otros usuarios con acceso al equipo. No compartir la carpeta privada ni usar `git add -f`. Si una Secret Key se expone, rotarla en Turnstile antes de continuar.

Este archivo se conserva separado de `.dev.vars`, que utiliza el desarrollo habitual. Usamos un archivo de configuración staging independiente, no un entorno Wrangler `--env staging`: `.dev.vars.staging` **no se carga con `npm run dev` ni se sube automáticamente**. No copiar las claves reales de staging al desarrollo para saltar la restricción de hostname.

## 2. Configuración Cloudflare preparada, todavía sin cargar

| Nombre               | Tipo futuro en el Worker exclusivo                       | Visibilidad                                         |
| -------------------- | -------------------------------------------------------- | --------------------------------------------------- |
| TURNSTILE_SITE_KEY   | Variable de texto; también puede almacenarse como Secret | Pública por diseño; el backend la entrega al widget |
| TURNSTILE_SECRET_KEY | Secret                                                   | Exclusivamente backend                              |
| EMAIL_API_URL        | Variable de texto                                        | Endpoint HTTPS del proveedor                        |
| EMAIL_FROM           | Variable de texto                                        | Remitente verificado                                |
| EMAIL_API_TOKEN      | Secret                                                   | Exclusivamente backend                              |
| BETTER_AUTH_SECRET   | Secret nuevo exclusivo de staging                        | Exclusivamente backend                              |

`wrangler.staging.json` conserva cuenta, D1 y nombres exclusivos de RutaNova, `workers_dev=false`, `preview_urls=false`, rutas y cron vacíos. La comprobación de configuración rechaza secretos backend escritos en `vars`. No hay claves reales en ese archivo.

**No ejecutar ahora `wrangler secret put`, `secret bulk`, `versions upload` ni Deploy del dashboard.** `secret put` crea y despliega una versión inmediatamente; no sirve para guardar claves remotamente sin desplegar. Incluso la opción de secretos del dashboard termina en Deploy. [Comportamiento oficial](https://developers.cloudflare.com/workers/configuration/secrets/).

Cuando el propietario autorice expresamente preparar el Worker privado, se revisarán primero acceso restringido, bindings, costos y destino. Solo entonces se cargarán las variables y Secrets en **Workers & Pages → rutanova-staging → Settings → Variables and Secrets**, verificando el tipo **Secret** para las claves privadas y el destino exacto. No crear un Hello World público para introducirlas. No seleccionar `mm-barber-supply` ni modificar el subdominio global `tiendamm`.

## 3. Qué valida la integración y qué falta comprobar

El widget utiliza el script oficial y `action: shipment`; entrega el token por callback. Se desactivó el campo oculto automático del SDK, porque el formulario envía JSON con un esquema estricto y ese campo adicional impedía registrar pedidos. [Configuración oficial del campo](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/#form-integration).

El backend consulta por POST el endpoint fijo HTTPS Siteverify con el secreto, el token, el nonce de idempotencia y la IP confiable de Cloudflare cuando existe. Solo acepta `success === true`, el hostname exacto de `APP_ORIGIN` y `action === shipment`. Rechaza ausencia, caducidad/reutilización informada por Cloudflare, respuesta inválida y fallos del proveedor. En producción, retirar ambas claves también bloquea el POST, incluso con un ticket de formulario emitido antes. No registra secretos, tokens ni la respuesta del proveedor.

Los tokens vencen a los cinco minutos y son de un solo uso; el widget limpia tokens vencidos y el formulario conserva datos al rechazar/reintentar. [Validación oficial](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

Pruebas preparadas:

- `npm test`: regresión de API local y pruebas del verificador con respuestas Siteverify simuladas, incluyendo hostname/acción incorrectos, `success` no booleano, JSON ilegible, claves ausentes y errores de red.
- `npm run test:browser:turnstile`: escritorio y móvil con SDK/API simulados explícitamente; comprueba ausencia/expiración de token, rechazo, reintento, conservación de datos y ausencia del campo oculto extra.
- `npm run build:staging`: compilación y empaquetado local con dry-run, sin publicación.

**La prueba real de extremo a extremo sigue pendiente.** El hostname autorizado todavía no sirve esta aplicación; guardar las claves no lo hace accesible. No desactivar controles ni añadir localhost al widget de staging para fingir una validación real. Las pruebas con dobles no acreditan la pareja real. Tras autorizar un ensayo privado con ese hostname se probarán manualmente un envío sintético válido, token omitido/manipulado/vencido/repetido, errores recuperables y ausencia de secretos en navegador/assets. Revisar también Turnstile Analytics → Token validation. No admitir registros reales hasta completar los controles restantes.

## 4. Configurar correo transaccional con costo previo conocido

La integración existente admite el endpoint de Resend sin instalar un SDK. **Resend Free publica USD 0/mes, 3000 correos/mes y máximo 100/día**, consultado el 05/11/2026. No activar Pro, extras ni pago por uso. Si el alta solicita contratar, comprar o cambiar de plan, revisar el costo antes de confirmar. El dominio remitente debe estar disponible: su compra, si hace falta, es un costo separado todavía no autorizado. [Precios actuales](https://resend.com/pricing).

Pasos personales:

1. Crear una cuenta de Resend para RutaNova en el plan gratuito y proteger el acceso con MFA. No se abrió ni conectó una cuenta por parte del agente.
2. Elegir un dominio propio destinado a RutaNova, o un subdominio de envío de un dominio apto que ya controles. `workers.dev` no permite gestionar el DNS de un remitente de correo. No reutilizar claves, remitentes ni DNS de M&M sin autorización específica.
3. En **Domains → Add Domain**, añadir el dominio/subdominio elegido. Copiar exactamente los registros DNS mostrados para habilitar envío (DKIM y SPF, y los registros de retorno indicados).
4. Si ese dominio usa Cloudflare DNS: abrir su zona **DNS → Records → Add record**, añadir solo los registros nuevos del subdominio elegido, respetando nombres, tipo, valor y prioridad mostrados. No reemplazar MX del correo existente ni duplicar un SPF del mismo nombre; revisar conflictos antes de cambiarlo. Desactivar proxy si el proveedor exige un registro DNS only. Volver a Resend y esperar el estado Verified para envío. No configurar recepción de correo para esta integración. [Verificación DNS](https://resend.com/changelog/domain-verification-events).
5. En **API Keys → Create API Key**, nombre **RutaNova staging**, permiso **Sending access**, restringido al dominio verificado. Guardar el valor una sola vez en el gestor de contraseñas y después en el archivo privado como `EMAIL_API_TOKEN`. [Permisos](https://resend.com/changelog/new-api-key-permissions).
6. Añadir personalmente estas tres variables al archivo privado, reemplazando el remitente con uno de tu dominio real:

   ```dotenv
   EMAIL_API_URL=https://api.resend.com/emails
   EMAIL_API_TOKEN=PEGAR_SOLO_EN_EL_ARCHIVO_PRIVADO
   EMAIL_FROM="RutaNova <cuentas@TU_DOMINIO_VERIFICADO>"
   ```

   El marcador no es una dirección válida ni una configuración lista. No poner el token en `wrangler.staging.json`, frontend o GitHub. Más adelante irá como Worker Secret.

7. En la configuración de envío del dominio, mantener desactivado el tracking de aperturas/enlaces para mensajes de acceso. El backend envía texto con enlaces personales usando POST HTTPS y Bearer token. [Contrato compatible](https://resend.com/docs/api-reference/emails/send-email).
8. Antes de abrir registros, autorizar una prueba con correos controlados: alta sin sesión hasta activar, correo de verificación recibido, enlace inválido/vencido, recuperación, token de recuperación de un solo uso y revocación de sesiones previas. Revisar estado de entrega del proveedor y bandeja de spam; no compartir URLs de activación/recuperación.

El remitente `onboarding@resend.dev` permite pruebas solo al correo de la cuenta Resend, no a otros clientes. Para esos destinatarios es obligatorio verificar el dominio remitente. [Restricción oficial](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

La aplicación ya exige correo verificado, usa enlaces de activación de una hora y recuperación de treinta minutos, y revoca sesiones al cambiar contraseña. En producción no habilita el buzón de desarrollo como sustituto del proveedor. Falta probar la entrega real; no se enviaron correos reales ni se configuró un proveedor remoto en este trabajo.

## 5. Verificación local completada

El propietario guardó las claves y el comprobador local terminó con ambas presentes, formato válido, sin claves de prueba conocidas y archivo ignorado/fuera del índice Git. No se mostraron valores. Se buscaron coincidencias de la Secret Key real en 151 archivos versionables y compilados: ninguna.

Resultado: **81/81 pruebas locales**, navegador escritorio/móvil con SDK y API simulados y compilación staging con dry-run correctos. Rutas, previews y cron siguen deshabilitados. No hubo llamadas remotas para validar el widget ni envío de correo. `checkedWithCloudflare=false` y `readyToDeploy=false` son correctos. Evidencia sin valores de claves: [validation-turnstile-2026-11-05.json](validation-turnstile-2026-11-05.json).

## 6. Requisitos que siguen pendientes para abrir staging

Ensayo Turnstile en hostname autorizado con acceso restringido; correo y dominio remitente verificados; clave/licencia de Tracking Perú; identidad/canal legal; aprobación de recursos y migraciones exclusivos de staging. R2 y cualquier gasto necesitan autorización expresa previa. D1 staging ya existe vacía y no debe recrearse. Mantener RUC opcional, diseño, WhatsApp por empresa y promoción comercial separados.
