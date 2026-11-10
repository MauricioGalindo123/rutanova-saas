# RutaNova — landing pública, demo aislada y revisión de seguridad

> Actualización del 10/11/2026: el destino de landing propuesto en este informe histórico fue sustituido por la cuenta exclusiva `43eac60afc061c365125e19982232791` y `https://rutanova-public.rutanova-saas.workers.dev`. No se modificó el staging antiguo. Este documento conserva la evidencia del 07/11; para las instrucciones vigentes, consultar [preparación final de Cloudflare](CLOUDFLARE_FINAL_PREPARATION_2026-11-10.md).


Fecha: 07/11/2026 (Lima). Rama: `develop`. Estado: implementación local preparada; ninguna publicación, migración remota ni apertura de acceso externo realizada en esta etapa.

## Resultado y arquitectura

La landing se compila por separado con los mismos componentes comerciales, colores, mapa y planes. El Worker propuesto `rutanova-public` sólo entrega la landing, documentos legales informativos, sus assets y una instantánea de los planes comprobados. No importa los routers de autenticación/administración y no tiene D1, R2, secretos, cron ni service bindings. Login, registro, formularios, herramientas y APIs privadas responden404; GET/HEAD permitidos y demás métodos rechazados. No emite cookies ni WWW-Authenticate. Los CTA públicos usan únicamente el WhatsApp comercial oficial51924868826; no abren altas empresariales.

El Worker existente `rutanova-staging` conserva HTTP Basic Auth en todo el entorno, verificación de correo, allowlist del propietario, Turnstile, Resend limitado y autenticación/permisos por empresa. No se cambió su tráfico ni sus secretos.

La demo propuesta `rutanova-demo` tiene entrada y build independientes y una D1 exclusiva `rutanova-demo-db`. Su configuración queda deshabilitada, sin cuenta, UUID ni origen asignados. No puede conectarse por sus bindings a staging o M&M. Se reutiliza `SHAREABLE_DEMO_PROPOSAL_2026-11-05.md`; esta implementación no autoriza desplegarla.

## Cinco mejoras preservadas

| Función | Estado local y controles |
| --- | --- |
| Kanban | Columnas por estado, paginación y filtros; autorización y tenant en servidor, incluso operaciones masivas. Calendario único y orden global por proximidad preservados. |
| Etiquetas PDF/QR | PDF real y QR con enlace interno al pedido, sin PII ni token público en el QR. El acceso requiere sesión y permisos. Lotes limitados y formatos térmico/A4. |
| Notificaciones | Persistentes, por empresa/usuario, hora empresarial con Lima por defecto, anticipaciones24/12h configurables, idempotencia y reintentos acotados. El job remoto sigue apagado. |
| Excel | Exportación con permisos/plan, IDs ajenos rechazados, texto seguro frente a fórmulas y límites explícitos. Se endurece también el importador administrativo existente. |
| Personalización | Logo, contactos y configuración independientes; dirección pública sólo con consentimiento. RUC opcional, calendario, mapa, delivery sin importes públicos y WhatsApp de cada negocio conservados. |

Detalle previo: `FIVE_IMPROVEMENTS_IMPLEMENTATION_2026-11-06.md`.

## Invitaciones de demostración

- Token aleatorio de32bytes, guardado como hash; enlace con fragmento retirado antes de cargar recursos externos. Canje atómico de un solo uso, sesión independiente y revocación/vencimiento comprobados en cada operación.
- Vigencia24h, cinco registros por invitación y veinte registros globales diarios en Lima. Límites adicionales por IP, invitación y API, con claves derivadas y limpieza acotada de contadores.
- Cookie de producción host-only, Secure, HttpOnly, SameSite=Strict. La excepción HTTP para loopback está limitada al desarrollo explícito.
- Sólo fichas sintéticas predefinidas. Backend rechaza datos personales libres, documentos, cargas, agencias reales y tenant/slug ajenos. No crea cuentas empresariales ni acceso administrativo.
- Tickets HMAC, idempotencia, validaciones de calendario y Turnstile Siteverify con hostname/action exactos. En producción las claves ausentes bloquean; las pruebas locales declaran expresamente que no utilizan Turnstile real.
- Sin Resend, WhatsApp de pedidos, Tracking Perú, exportaciones o herramientas internas. La CLI local únicamente prepara invitaciones/revocaciones privadas; no tiene función de aplicación remota.

## Hallazgos y correcciones

P2 corresponde a prioridad media y P3 a baja.

No se confirmaron hallazgos críticos o altos en el alcance revisado. Esto es revisión interna de código y pruebas, no certificación ni auditoría externa.

| Prioridad | Hallazgo confirmado | Corrección / estado |
| --- | --- | --- |
| P2 | Registro distinguía correos ya existentes por409/201; respuestas podían revelar estado de entrega. | Respuesta genérica201, sin sesión anticipada ni bandera de entrega. Se comprueba el usuario realmente persistido para evitar provisión incorrecta bajo carreras. Fallos de login unificados. |
| P2 | Recuperación/verificación limitadas sólo por IP permitían multiplicar correo cambiando de IP. | Presupuesto global de correo y límite por destinatario derivado de hash, además de límites existentes por IP. Login también limita por cuenta. |
| P2 | Importador XLSX confiaba en tamaños ZIP declarados; tamaños falsos podían eludir límites. | Contenedor clásico validado, CRC y longitud real, STORE coherente, rutas/nombres/offsets sin ambigüedad y descompresión incremental acotada por salida real (2MiB/entrada,8MiB total,2MiB de archivo,120entradas). Se mantienen rechazos de fórmulas, relaciones externas y DTD/ENTITY. |
| P3 | Cambio de contraseña podía mantener otras sesiones por una opción del cliente. | Backend fuerza revocación de las demás sesiones; regresión con dos sesiones. |
| P3 | Dos uploads simultáneos de logo podían dejar un archivo huérfano. | Publicación condicional sobre la referencia previa; la carga perdedora borra únicamente su propio objeto y devuelve409. Pruebas de concurrencia, rollback y null. |
| P3 | Cabeceras del staging podían reforzarse. | CSP compatible con Turnstile, frame-ancestors/X-Frame-Options, no-referrer y Permissions-Policy. Se conserva la barrera Basic y no se amplía CORS. |

Revisados permisos servidor, SQL parametrizado, CSRF/origen, límites de cuerpo/lotes, aislamiento, QR y archivos. No se confirmó un bypass de tenant, SQLi, XSS, XXE ni Basic Auth en las rutas revisadas. La ausencia de hallazgo no garantiza ausencia de vulnerabilidades.

Riesgos residuales y límites:

- Un administrador autorizado puede inferir indirectamente que un correo ya tiene membresía al observar si aparece en su lista. La respuesta directa ya es genérica; eliminar esa inferencia requiere un flujo de invitación/aceptación distinto, no implementado sin ampliar el alcance.
- Los presupuestos globales de autenticación limitan consumo de correo, pero un abuso puede agotarlos y afectar temporalmente solicitudes legítimas; requieren supervisión antes de altas comerciales.
- El lector ZIP usa sólo API pública de fflate. Esta no informa bits consumidos; no identifica por separado bytes opacos al final de un segmento DEFLATE declarado. Los límites reales/CRC/tamaño siguen aplicándose y esos bytes no se ejecutan.
- Validación de imagen limita bytes, MIME/firma y excluye SVG; no se añadió un límite nuevo de dimensiones/píxeles. Se recomienda revisarlo antes de cargas comerciales amplias.
- Los documentos legales siguen marcados como borrador; faltan datos definitivos del operador y revisión previa al uso comercial. No se inventó identidad legal.
- No se ejecutaron ataques de carga, DoS ni pruebas destructivas o sobre datos reales.

## Verificaciones

Resultados reproducibles y contadores finales en `validation-public-security-2026-11-07.json`. Pruebas de API usan el Worker real local, Better Auth y D1 sintética; otras pruebas unitarias usan SQLite/respuestas sintéticas según su nombre. No se sustituyen las comprobaciones externas pendientes.

- Batería Node completa: **240/240 aprobadas, cero fallos y cero omitidas** (183 previas +57 nuevas). Ensayo incremental y rollback de replay incluidos.
- TypeScript y compilaciones de aplicación/staging en dry-run, landing y demo.
- Landing en Chrome con contextos aislados, sesión local sintética e incógnito: escritorio1440, tablet768 y móvil390. Sin Basic Auth/cookies del origen, rutas privadas404, assets/CSP sin errores y sin desbordamiento horizontal. Inspección visual de captura móvil conserva mapa/identidad.
- Invitaciones demo: recorrido completo aprobado en Chrome escritorio/móvil emulado, canje/configuración200 y alta201, cookies del origen, cupos e idempotencia, PII422, privados404, revocación/expiración401. Se corrigió una ruta literal que no proporcionaba el parámetro slug al formulario reutilizado.
- Las siete suites de navegador de la aplicación aprobaron: autenticación/formulario, logística, transporte Turnstile simulado, delivery sin precios, CSV, consulta directa sintética y cinco mejoras.
- `npm audit`: cero vulnerabilidades conocidas reportadas para el lockfile instalado; no se actualizaron dependencias por esta auditoría.
- Escaneo seguro:304 archivos versionables/compilados,117 archivos en el índice Git y23 commits/305 blobs históricos, sin coincidencias de secretos. Se compararon nueve valores privados en memoria sin imprimirlos; ambos archivos de variables están ignorados y no rastreados.
- CI de GitHub sólo instala/compila/prueba; no contiene despliegue automático a Cloudflare.

Los modos móvil/tablet son emulación de navegador, no teléfono físico. El navegador normal manual y una validación positiva real de Turnstile en el hostname demo quedan pendientes de publicación autorizada/widget dedicado. Los flujos reales de Resend activación/recuperación ya se habían validado con el propietario; en esta etapa se comprueba la regresión local sin enviar nuevos correos.

El chequeo general de staging sigue devolviendo no-listo por los permisos del catálogo y las aprobaciones pendientes; no bloquea el paquete informativo independiente. El escaneo encontró inicialmente sólo un marcador PEM literal del parser público de `jose` en sourcemaps locales; se verificó que no era un bloque de clave, y no hubo coincidencias con secretos privados.

Incidente de prueba: una aserción inicial de un perfil temporal persistente Edge imprimió cookies ajenas a RutaNova en salida de herramienta/informe local. El informe se redactó sin reproducir valores y se eliminaron exclusivamente esos perfiles temporales. Los runners usan ahora contextos no persistentes, sólo inspeccionan cookies del origen local y registran códigos seguros. No se publicaron esos archivos ni se usó el perfil habitual del usuario. No es posible retirar la salida de herramienta ya emitida; no se reproducen esos datos en este reporte ni en Git.

## D1 y actualización segura

Destino comprobado por lectura: cuenta `55dfd9d16af8272ce9a973331b648c83`, base `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`. Inventario/esquema remoto coincide con etapa0008; cero violaciones de FK. No se aplicó SQL remoto. La presencia de `d1_migrations` no sustituye comparar su ledger con el esquema real, dado el bootstrap previo.

Pendientes, todas aditivas: `0009_csv_catalog.sql` (procedencia CSV), `0010_tracking_direct.sql` (metadatos de presupuesto), `0011_operations.sql` (contactos públicos/notificaciones). No borran ni reconstruyen pedidos existentes. Prueba local específica de0008→0011 conserva usuarios, tenants, agencias, pedidos, cuotas, referencias y diferencia null/0; encola sólo abiertos. No son scripts idempotentes para ejecutar repetidamente: el replay falla y debe evitarse con inventario/ledger. `migrations-demo/0001_demo.sql` es exclusivamente para la futura base demo, nunca staging.

Plan posterior, sujeto a autorización separada:

1. Revalidar cuenta/nombre/UUID, esquema, ledger, versión activa y flags; comprobar Free/capacidad con el propietario. Detenerse ante cualquier diferencia.
2. Exportar respaldo privado de la D1 exclusiva y registrar versión/puntos de recuperación disponibles. Ensayar restauración local y comprobar recuentos/FK. No guardar export en Git.
3. Revisar hashes con `npm run staging:direct:migration-plan`; ejecutar sólo cada pendiente0009→0010→0011, una por una y únicamente contra el UUID comprobado. Verificar columnas/índices/triggers, filas históricas y FK tras cada paso. No usar `staging-migrate.mjs --apply`, que es para bootstrap vacío, ni reproducir0001–0008.
4. Publicar el Worker protegido únicamente con aprobación de tráfico, conservando logística real/cron apagados; repetir HTTPS con identidad sintética autorizada. Conservar esquema aditivo si se revierte al Worker anterior; no realizar down destructivo. Recuperar la base sólo tras revisar el incidente y autorizar restauración.

## Cloudflare, cuotas y costo

Wrangler autenticado y cuenta/destinos comprobados por lectura. La versión activa privada permanece `a36b2546-ccf2-4401-8d2c-ab5c12f95ac4` al100%; la versión con secreto Tracking preparada `0b838b59-af03-4ca1-b999-44444c5d0236` continúa sin tráfico. No se crearon Workers/D1/R2, secretos remotos, crons ni suscripciones.

La consulta de suscripción/facturación devuelve403: no se afirma una comprobación automática actual de Workers Free. La última confirmación del propietario es Free; antes de crear/publicar se requiere confirmación vigente del panel y capacidad disponible.

Workers Free incluye100000 solicitudes/día por cuenta y10ms de CPU por invocación. Las cuotas se comparten con M&M cuando se usa la misma cuenta, aunque Worker/base estén separados. La landing actual usa `run_worker_first=true` para restringir rutas/asset y aplicar cabeceras: sus assets también invocan Worker y consumen cuota. Los rechazos de abuso igualmente consumen invocaciones; un límite del código no garantiza independencia de cuota.

Por ello se recomienda cuenta exclusiva de RutaNova para landing y demo si se exige independencia de consumo. La configuración landing propone la cuenta ya conocida y URL futura `https://rutanova-public.tiendamm.workers.dev`; **no existe una nueva URL pública publicada en esta etapa**. Usar ese destino necesita aceptación explícita de cuota compartida, confirmación Free y aprobación de creación/despliegue. La demo exige cuenta exclusiva y no tiene destino inventado. Si se elige otra cuenta para la landing se revisarán el origen fijado en el Worker, la configuración y sus pruebas antes de solicitar el despliegue.

No se necesita R2, dominio propio, correo ni Tracking para la landing. D1 Free incluye5millones de filas leídas/día,100000 escritas/día,5GB totales y10bases; Turnstile tiene plan gratuito. Se debe verificar disponibilidad en el destino. La compatibilidad/capacidad real de los jobs con10ms no se garantiza sin medición autorizada. Agotar Free puede interrumpir servicio; no se activará Paid automáticamente por este trabajo.

Fuentes oficiales consultadas: [Workers](https://developers.cloudflare.com/workers/platform/limits/), [assets estáticos](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Turnstile](https://developers.cloudflare.com/turnstile/plans/).

## Cron, Tracking Perú y pendientes comerciales

Cron remoto `[]`, `REMINDERS_JOB_ENABLED` sin activar y `RETENTION_MODE=dry-run`. La generación programada requiere medición pequeña de CPU/lecturas/escrituras y autorización específica de frecuencia; la campana no enciende el job al visitarla.

Tracking Perú: cero consultas reales en esta etapa; modo directo/sincronización/caché persistente desactivados. No se copió catálogo a D1 ni se habilitó almacenamiento de referencias reales. Presupuesto máximo50 y20/min preparado, sujeto a saldo vigente y permisos. Los totales566Shalom/195Marvisur son evidencia de la prueba anterior, no una consulta repetida. Continúan pendientes permiso escrito de exhibición/uso comercial/conservación y confirmación de recojo de Shalom; capacidad desconocida no es selección confirmada. Importador CSV independiente preparado con permisos de superadministrador y validaciones; catálogo sin licencia no se activa.

Para continuar: elegir cuenta exclusiva o aceptar explícitamente cuota compartida sólo para landing; confirmar Free y autorizar su Worker exacto. Después, por separado, aprobar destino demo, D1/widget exclusivos e instalación de secretos propios, migración demo y publicación controlada. Probar Turnstile real, navegador habitual y teléfono físico antes de compartir invitaciones. Las migraciones de staging y activación de cron requieren autorizaciones independientes. Completar identidad/legal, monitoreo, respaldos/recuperación y permisos logísticos antes de registros/datos comerciales.

## GitHub y evidencias

El commit y resultado del push se comunicarán al cerrar; no se usa force push. GitHub no recibe secretos, bases, cookies, perfiles, invitaciones, capturas o informes privados. Este reporte y el JSON contienen únicamente resultados sanitizados. Los respaldos de esta etapa se limitan a archivos versionables y evidencias locales privadas, no son un backup remoto D1.

Evidencias locales ignoradas: `test-results/public-*`, `test-results/demo-*`, `test-results/operations-*` y `.local-backups/public-security-20261107/`. La lista de verificaciones y hashes de preservación figura en el JSON adjunto.
