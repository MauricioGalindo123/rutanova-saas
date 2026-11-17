# RutaNova: demo e invitaciones, cobertura nacional y pendientes

Revisión del 17 de noviembre de 2026. Este informe separa el estado remoto comprobado de los cambios locales. No representa un lanzamiento comercial.

## Conservación del trabajo

- Rama `develop`; punto de partida `5f0d573a29a60bbddc131e4a24d6afedbf7f102c`.
- Implementación guardada en el commit local `f45a002`; todavía sin publicación remota. GitHub `develop` seguía en `5f0d573` al consultarlo con el conector.
- Se preservaron los 19 archivos modificados/no versionados iniciales mediante copias, hashes y un patch en el respaldo privado `resume-20261117-001/source-snapshot`.
- Se conservaron las modificaciones del propietario en `vite.demo.config.ts`, `wrangler.demo.json` y `wrangler.demo.release.json`. El control `PRIVATE_MODULE_IN_DEMO_BUILD` sigue activo.
- La configuración de preparación continúa deshabilitada. La configuración de release conserva el destino real existente y puede versionarse: contiene identificadores y variables públicas, sin claves.
- No se ejecutaron reset, clean, force push, cambio de perfil activo ni operaciones sobre M&M o la landing.

## Demo realmente publicada

| Elemento | Resultado remoto comprobado |
| --- | --- |
| Cuenta | `43eac60afc061c365125e19982232791` |
| Perfil utilizado | `rutanova`, sin activarlo/desactivarlo |
| Worker | `rutanova-demo` |
| URL | https://rutanova-demo.rutanova-saas.workers.dev |
| Versión activa | `5cba9f5f-d5e8-45e9-b676-cc1980255c60`, tráfico 100 % |
| D1 | `rutanova-demo-db`, `905feac0-3da0-449a-a5f1-0a761634f864` |
| Bindings | Sólo `ASSETS` y `DEMO_DB` |
| Migraciones | Únicamente `0001_demo.sql`, ya aplicada; no se volvió a migrar |
| Integridad | `quick_check=ok`, cero violaciones de claves foráneas |
| Secretos | Tres nombres esperados presentes; valores nunca impresos |

La raíz y `/form/rutanova-demo` responden HTTPS 200 sin Basic Auth. Sin una invitación canjeada, la API de sesión y configuración devuelve 401. Las rutas administrativas, autenticación del SaaS, archivos de entorno y configuración devuelven 404. Se verificaron encabezados de no caché/no indexación y aislamiento de recursos.

El código estático de la versión activa coincidía con el build existente del propietario antes de compilar los cambios nuevos. El recorrido ampliado descrito abajo **todavía no está desplegado**.

## Operación de invitaciones autorizada y ejecutada

Después de exportar D1, restaurar el SQL en SQLite local, verificar hashes, propósito e integridad, se ejecutó exclusivamente:

1. Un INSERT de cuatro invitaciones con tokens aleatorios guardados sólo en archivos privados y hashes en D1.
2. Un UPDATE que revocó exclusivamente el control de revocación.

No se borraron ni sustituyeron datos. No se desplegó código, migró el esquema ni cambió secretos.

| Invitación | Alcance |
| --- | --- |
| Reservada para compartir | Hasta cinco registros ficticios; vence el 18/11/2026 a las 15:35, Lima |
| Técnica del operador | Hasta cinco registros ficticios; vence el 17/11/2026 a las 16:35, Lima |
| Control vencido | Rechazado por HTTPS 401 |
| Control revocado | Rechazado por HTTPS 401 |

Los enlaces completos no se incluyen en Git ni en este informe. Están en los archivos privados `INVITACION-PARA-COMPARTIR.txt` e `INVITACION-PRUEBA-OPERADOR.txt`, dentro del respaldo de esta revisión. La primera apertura válida vincula la invitación con ese navegador; no se debe abrir el enlace reservado antes de entregarlo al destinatario. No requiere credenciales del staging.

La primera operación conservó intacta la invitación reservada para compartir. La prueba técnica tuvo que repetirse con una autorización independiente, como se detalla a continuación.

### Actualización: primera solicitud HTTPS comprobada

El enlace técnico de una hora venció sin canjearse. El propietario autorizó por separado una quinta invitación técnica de hasta 24 horas; se insertó después de un respaldo fresco restaurado, sin cambiar las cuatro anteriores. Vence el 18/11/2026 a las 16:42 de Lima y está en el archivo privado `INVITACION-PRUEBA-OPERADOR-24H.txt`.

La lectura remota de las **16:48 de Lima** confirmó:

- **`DEMO-9C7931A4`**, perfil fijo `demo-b`, fecha programada `2026-11-17`, guardado en `rutanova-demo-db`.
- Cinco invitaciones totales; la técnica nueva canjeada y con **un registro de cinco posibles**.
- Invitación reservada para compartir todavía sin canjear, con cinco cupos y vencimiento original intactos.
- Integridad correcta, cero violaciones referenciales y la misma versión del Worker.

El propietario completó Turnstile manualmente y proporcionó el código, cotejado con D1. El backend productivo exige su validación antes del INSERT. Queda verificado un registro real HTTPS con datos sintéticos; no se hicieron cinco registros HTTPS ni se afirma esa prueba. Los límites y carreras siguen comprobados en la suite local y en los constraints/triggers del esquema remoto.

### Turnstile y límites

- Cloudflare confirmó por API el widget independiente, modo Managed y hostname de la demo correcto.
- No se imprimieron las claves ni se utilizaron claves de prueba para el Worker publicado.
- Se rechazaron por HTTPS los controles de vencimiento/revocación, intercambio desde otro origen y acceso anónimo a sesión/configuración/challenge.
- Las pruebas locales cubren cinco registros por invitación, veinte diarios, concurrencia, idempotencia, revocación, expiración y verificación del servidor con dobles sintéticos explícitos.
- No se consumieron las invitaciones válidas automáticamente. La prueba positiva fue completada manualmente por el propietario y cotejada con D1 en la actualización anterior.

## Recorrido demostrativo nuevo, sólo local

- Introducción de RutaNova con identidad existente y separación clara entre simulación y formulario con invitación.
- Ejemplos ficticios identificados de Shalom, Marvisur y delivery propio. No emplea el catálogo real ni acredita operación de agencias.
- Geografía oficial, calendario único y aviso de costo por confirmar.
- Kanban en memoria, configuración ficticia de negocio y cobertura, reinicio del ejemplo.
- Descarga PDF y QR reales que contienen exclusivamente texto fijo DEMO sin validez logística ni tokens de invitación.
- Cero llamadas API o externas durante el recorrido; no almacena datos ni admite información personal nueva.
- La ruta de registro existente conserva su sesión, invitación, Turnstile y D1 exclusiva.

Capturas locales en `test-results`: `demo-tour-hero-1440.png`, `demo-tour-hero-360.png`, `demo-tour-form-360.png`, y variantes de 390/430 px. Son capturas del código local, no de una versión nueva en Cloudflare.

## Delivery nacional terminado localmente

Se reutilizó el trabajo previo, sin reconstruir el módulo ni añadir migraciones.

- Catálogo geográfico INEI de noviembre de 2026: 25 departamentos/jurisdicciones, 196 provincias y 1.893 distritos. Fuente, fecha y SHA-256 están en `shared/peru-ubigeo-data.json`.
- Sólo se extrajeron códigos y nombres geográficos del directorio oficial; no autoridades, teléfonos ni domicilios.
- Departamento → provincia → distritos oficiales, seleccionar todos, desmarcar y combinar provincias/departamentos.
- Lima/Lima conserva 43 distritos; Callao conserva sus siete y no se añade automáticamente.
- Identificadores estables, validación de correspondencia territorial en backend y permisos por tenant.
- Límite acotado a 1.993 zonas: los 1.893 distritos del snapshot más capacidad para las 100 zonas históricas anteriormente permitidas. El catálogo no depende de Tracking Perú.
- Configurar todo el país ocupa 231.474 bytes en el caso ensayado, dentro de los límites de solicitud y de la celda D1 utilizada.
- Se conservan IDs, nombres históricos, zonas desconocidas antiguas sin copiar/alterar su geografía y tarifas históricas `null`, `0` e importes.
- Se rechazan nuevas duplicaciones por código, tildes, mayúsculas o espacios internos. Los alias históricos intactos siguen siendo legibles y editables.
- Tarifa plana interna por empresa; no se muestran importes públicos. Dirección obligatoria, referencia opcional y DNI deshabilitado para delivery se conservan.
- El comprador sólo ve cobertura de su negocio; los resultados se acotan visualmente sin impedir buscar en todas sus zonas.

Fuente oficial: https://www.gob.pe/institucion/inei/informes-publicaciones/3908763-directorio-nacional-de-municipalidades-provinciales-y-distritales-marzo-2026 (publicación actualizada a noviembre). El descargable exacto y su hash están incluidos en los metadatos del snapshot.

## Pruebas ejecutadas

| Comprobación | Resultado |
| --- | --- |
| Suite completa Node | 321 aprobadas, 0 fallos, 0 omitidas |
| Diez suites de navegador del SaaS | Todas aprobadas, incluida cobertura nacional |
| Demo en navegador local | Aprobada: invitación, sesión, registro ficticio, idempotencia, revocación y vencimiento |
| Recorrido local a 360/390/430/1440 px | Aprobado; tres métodos, calendario, Kanban, PDF/QR, sin desbordamiento ni API |
| Build demo y aislamiento de módulos | Aprobado; 19 archivos estáticos, sin módulos privados |
| Build staging y dry-run | Aprobado; no publica ni migra |
| Validación release demo | Aprobada; cuenta/D1/bindings/origen exclusivos |
| Historial Git | 30 commits y 554 blobs examinados, sin coincidencias de secretos locales ni patrones detectados |
| GitHub Actions de `develop` remoto | `5f0d573`: ejecución 43816143640 completada con success; los cambios locales todavía no tienen CI remoto |
| Árbol actual revisado | 286 archivos antes de agregar este informe; sin valores privados encontrados |
| Respaldo local | Hashes válidos, restauración íntegra, propósito exclusivo confirmado |

Las tres nuevas pruebas API se ejecutan antes de la prueba existente que reinicia el servidor en modo staging restringido. Se conservan sus controles y aserciones. El fixture de delivery se corrigió de «Surco» a «Santiago de Surco» para coincidir con el distrito oficial; no se debilitó la validación.

Incidencias resueltas de las comprobaciones: limitaciones del sandbox al ejecutar Wrangler; un timeout inicial de navegación local; y un selector de prueba que usaba un nombre distinto al botón de descarga QR. Las ejecuciones finales arriba son las satisfactorias. La advertencia de tamaño del bundle es no bloqueante; PDF/QR se cargan mediante imports dinámicos.

Los navegadores usan emulación móvil; el propietario no confirmó en qué dispositivo físico hizo el registro. La validación positiva HTTPS se documenta por separado de las pruebas locales.

La ejecución remota consultada es https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/43816143640. No se debe confundir con un resultado de CI del nuevo commit local.

## Staging, agencias y suscripciones

El staging sigue exigiendo Basic Auth por HTTPS. No se modificó su Worker, D1, roles ni tráfico.

La sesión/perfil disponible no autoriza actualmente la cuenta antigua `55dfd9d16af8272ce9a973331b648c83`; la nueva lectura de D1 se detuvo antes de acceder. Se requiere acceso de lectura independiente, sin sustituir el perfil `rutanova`, para confirmar sus cifras actuales.

Última evidencia previa del 16/11: 760 agencias del Excel en staging, 676 habilitadas para pruebas privadas y 84 deshabilitadas. **No son un recuento remoto nuevo de esta revisión.** La autorización comercial sigue pendiente. No se trasladó catálogo, usuarios, pedidos ni suscripciones a la demo. No se consultó Tracking Perú.

Las suites locales de catálogo, aislamiento y operaciones/suscripciones siguen aprobadas. No se aprobó ningún comprobante ficticio como pago real ni se activaron períodos remotos.

## Secretos y rotación coordinada pendiente

`.env.demo.private`, `.dev.vars.staging`, respaldos y enlaces siguen excluidos de Git. Se restringieron los permisos locales de los dos archivos de entorno a propietario actual, SYSTEM y Administradores; esto no es cifrado. Los secretos de autenticación y Turnstile de demo son distintos de staging.

Las credenciales de staging mostradas previamente en una captura se consideran potencialmente expuestas. No se rotaron automáticamente. Procedimiento propuesto, sujeto a autorización separada y acceso a la cuenta antigua:

1. Preparar ventana de mantenimiento, respaldo privado restaurado y procedimiento de acceso alternativo para evitar bloqueo del operador.
2. Propietario: revocar el token de Resend expuesto, generar uno exclusivo con Sending access y guardarlo sólo en el archivo privado. Coordinar el cambio del Worker para evitar interrupción de correo.
3. Generar y guardar una contraseña HTTP nueva, independiente de la cuenta de aplicación; actualizar únicamente el secreto del staging y verificar ambos niveles de acceso.
4. Propietario: cambiar la contraseña de la cuenta sintética mediante el flujo de recuperación y coordinar la invalidación de sus sesiones.
5. Si se expuso el secreto de autenticación de la aplicación, rotarlo con autorización explícita: cerrará sesiones y puede invalidar enlaces/tokens pendientes. No cambia por sí mismo los hashes de contraseñas. Verificar recuperación tras el cambio.
6. Comprobar activación, recuperación, correo restringido al operador y controles de tenant antes de finalizar la ventana. No reutilizar ni copiar secretos entre cuentas o a la demo.

## Siguientes operaciones y autorizaciones

1. Registro ficticio con Turnstile real completado y comprobado por lectura en `DEMO_DB`; conservar esta evidencia y los cupos restantes.
2. Autorizar por separado una nueva publicación de `rutanova-demo` para mostrar el recorrido ampliado. Revalidar cuenta y versión activa, exportar y restaurar un respaldo fresco que incluya las invitaciones, preservar los tres secretos existentes, comprobar el paquete y desplegar sin migraciones. Verificar HTTPS y recuperar sólo el Worker anterior si falla, conservando D1. Costo objetivo USD 0 dentro de los límites Free; no contratar ni habilitar servicios de pago.
3. Confirmar por separado la publicación del código seguro en `develop`, sin force push, y esperar GitHub Actions. Los resultados locales no equivalen a un CI de cambios todavía no publicados.
4. Restablecer acceso de lectura independiente al staging antiguo para revisar catálogo, migraciones y suscripciones actuales; cualquier actualización o rotación remota requiere autorización específica.
5. Para llevar delivery nacional al staging: preparar commit, CI, respaldo restaurado y comprobaciones del destino antiguo; solicitar despliegue independiente. Este cambio no requiere migración nueva.

## Pendientes comerciales

La demo y el staging no son producción. Quedan decisiones del propietario: recursos de producción en la cuenta exclusiva, dominio propio y remitente validado para terceros, autorización comercial del catálogo, revisión legal de términos/privacidad, recorrido de alta/activación y pagos manuales reales, onboarding/soporte, recuperación e inspección móvil física y autorización de lanzamiento. No se compraron dominios, activó facturación, R2, cron, pagos automáticos ni Tracking real.
