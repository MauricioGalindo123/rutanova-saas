# Cinco mejoras de RutaNova — implementación local

Trabajo del 06/11/2026 en `develop`. Alcance: cambios locales preparados para revisión, con datos sintéticos. No se publica el Worker ni se ejecuta SQL remoto. La auditoría previa está en `FIVE_IMPROVEMENTS_AUDIT_2026-11-06.md`.

## Funciones implementadas

1. **Pedidos**: selector Tabla/Tablero sobre los cinco estados existentes. Columnas paginadas, contadores del conjunto filtrado, búsqueda por ID/referencia/nombre/teléfono, agencia y destino, urgencia según hora empresarial y fecha. Se conserva el único calendario de proximidad y su orden global antes de paginar. Arrastre en escritorio y selector accesible de estado en cualquier dispositivo. Detalle, selección hasta 100, confirmaciones y actualización tras operaciones reutilizan los endpoints autorizados existentes. Excel de selección o de los filtros actuales.
2. **Etiquetas**: selección individual o masiva, logo/nombre del negocio, destinatario, teléfono, geografía, agencia/dirección/referencia, fecha y remitente. QR con URL `/app/envios?pedido=<id>`, sin PII, contraseñas ni token público. Iniciar sesión conserva el destino interno; la API comprueba empresa y permisos. Vista previa, impresión y PDF real comparten imagen de 300 dpi. Térmico 100 × 150 mm y A4 con cuatro etiquetas 90 × 135 mm. Los textos muy extensos se acortan con aviso; el pedido completo permanece disponible mediante acceso autorizado. No se imprimen importes de delivery.
3. **Notificaciones**: campana, contador no leído, historial resuelto, lectura individual y masiva por usuario y apertura del pedido. Motor persistente de outbox/schedules, programado desde `scheduled`, independiente de visitas al panel. Anticipaciones 24/12 h, adicionales 1–168 h (máximo 4), minutos de aviso de corte y pedido recibido sin preparar configurables o desactivables. Hora de despacho independiente del corte, zona empresarial válida y Lima por defecto. Revisión/lease/identidad estable evitan duplicados y carreras; cambios reales de fecha/estado/configuración invalidan avisos previos. Guardar sin cambios u observaciones no invalida avisos. No hay mensajes externos automáticos.
4. **Excel**: `.xlsx` con encabezados, filtro automático, primera fila fija, anchos y formatos de fecha. Teléfonos/identificadores/valores parecidos a fórmulas se escriben como texto, sin fórmulas ni enlaces externos. Exportación de selección (hasta 100) o de todos los resultados filtrados (máximo 10000; se rechaza excedente sin truncarlo). Permiso y característica de plan se validan en backend; IDs ajenos hacen fallar la selección completa. Se conserva el CSV y no se añade importador.
5. **Personalización**: se reutilizan logo, nombre, razón social, RUC opcional, teléfono, remitente, WhatsApp y calendarios existentes. Se agrega correo público separado del de acceso y publicación de dirección con consentimiento explícito. El formulario muestra como identidad principal el negocio correspondiente; contactos comerciales de RutaNova siguen en su promoción independiente. Los datos privados de acceso y dirección no autorizada se omiten del JSON público.

Dependencias aprobadas por el usuario: `pdf-lib@1.17.1` y `qrcode@1.5.4`, MIT, versiones fijas y `--ignore-scripts`. PDF/QR se generan en el navegador sin servicios externos. Excel usa `fflate` ya instalado. Fuentes de licencia: [pdf-lib](https://github.com/Hopding/pdf-lib/blob/master/LICENSE.md), [qrcode](https://github.com/soldair/node-qrcode/blob/master/license).

## Base de datos

Nueva migración aditiva `migrations/0011_operations.sql`:

- `tenants.public_email`, `public_address_enabled` (desactivada por defecto), `reminder_settings`.
- `shipments.reminder_revision`.
- `reminder_refresh`, `reminder_schedule`, `notifications`, `notification_reads`, `reminder_job_gate` e índices para procesar lotes acotados.
- Triggers de alta y cambios reales; no borran pedidos ni agencias. Las referencias del nuevo módulo se eliminan en cascada sólo cuando el procedimiento existente elimina un pedido/usuario.
- Se encolan pedidos abiertos preexistentes; no se generan avisos mediante una petición del navegador.

`server/db/schema.ts` refleja campos/tablas nuevas. Las migraciones 0009 y 0010 y `src/styles.css` conservan su hash del inicio de esta tarea. El plan local actualizado se obtiene con `npm run staging:direct:migration-plan`; no ejecuta comandos remotos.

## Ejecución de recordatorios

Desactivada por defecto: `REMINDERS_JOB_ENABLED` debe ser exactamente `true`. No se tocó el archivo privado de variables ni se agregaron cron remotos; staging mantiene `crons: []`.

Cada pasada prepara hasta 5 pedidos, entrega hasta 20 avisos y resuelve hasta 20 schedules y 20 notificaciones vencidos. Reutiliza configuración/horarios dentro de la pasada y formateadores de zona acotados. Hay hasta 11 sentencias SQL, agrupadas en hasta 6 llamadas D1, con protección de lease. Estos topes limitan trabajo y permiten vaciar una cola por pasadas sucesivas; no constituyen una medición de capacidad en Cloudflare. Antes de activar cron se debe medir CPU y lecturas/escrituras con la demo pequeña, incluido el mantenimiento existente, y acordar frecuencia y volumen. No se garantiza que cualquier carga comercial quepa en Free. No se activa facturación.

## Validación

La batería Node ejecutada aprobó 183/183 pruebas; tras los últimos ajustes de presentación se repitieron 18/18 pruebas de API de operaciones, PDF y horarios, además de TypeScript. Los Excel descargados también se abrieron con el lector independiente `openpyxl`, que reconoció fechas, teléfonos como texto, filtros y cabecera fija, sin fórmulas.

Los resultados finales y la lista de archivos de esta tarea se registran en `validation-five-improvements-2026-11-06.json` (incluye la ejecución conjunta de siete suites de navegador y la repetición dirigida del ajuste horario). Las capturas y los PDF/XLSX de prueba quedan en `test-results/operations-*` (archivos locales ignorados por Git).

Errores encontrados y corregidos durante las pruebas:

- Los avisos se calculaban en la zona de la empresa pero se mostraban en Lima: el listado incluye la modalidad y la campana muestra su zona de despacho/delivery, con prueba independiente Lima/Madrid.
- El total del listado no unía agencias, aunque el filtro nuevo por destino/agencia las referenciaba: se añadió la unión necesaria y una regresión de API real con paginación.
- Guardar estado/configuración sin cambios reactivaba avisos: triggers condicionados a cambios reales y regresión de lectura/identidad.
- Selección activa Tabla/Tablero perdía contraste al pasar el cursor: se añadió estilo explícito para el estado activo con hover.
- El arrastre de tarjetas situadas fuera de la ventana fallaba: se añadieron asa de arrastre, referencia compartida de React y scroll interno acotado por columna, con prueba de gesto real.
- Se explicitó el nombre accesible del selector de formato PDF y se ajustó el encaje de los controles del tablero en móvil.
- La impresión de etiquetas podía iniciarse antes de terminar las imágenes: los controles esperan a la preparación.

La validación QR compara los píxeles de la matriz dibujada con la URL interna esperada y prueba sesión, retorno y aislamiento por empresa. Esto no reemplaza una lectura óptica con un teléfono físico. Las pruebas móviles/tablet son emulación de navegador, no dispositivos físicos.

## Archivos de implementación

- Nuevos: `src/ShipmentBoard.tsx`, `NotificationBell.tsx`, `ReminderSettingsEditor.tsx`, `LabelOutput.tsx`, `operations.css`, `labels.css`, `src/lib/label-pdf.ts`, `qrcode.d.ts`; `server/operations.ts`, `excel-export.ts`, `reminders.ts`; `shared/operations.ts`; migración 0011.
- Extendidos: ShipmentsPage, OperationsPages, SettingsPage, DashboardLayout, AuthPages, PublicForm, FulfillmentSettingsEditor, FulfillmentCalendar, tipos API/servidor, lib, fulfillment, index y esquema D1; `.dev.vars.example`, `tsconfig.app.json`, dependencias y lockfile.
- Pruebas: `tests/operations.test.mjs`, `operations-api.test.mjs`, `excel-export.test.mjs`, `labels-pdf.test.mjs`, `reminders.test.mjs`, ampliación de `api.test.mjs`; `scripts/browser-operations-check.mjs` y ampliaciones de browser-check/full-check. Plan de migraciones y documentación.

La lista exhaustiva comparada con el respaldo de hashes inicial figura en el JSON de validación. Se preservan los otros cambios locales previos de logística.

## Lo que queda para Cloudflare, con autorización posterior

1. Revisar el diff local y los resultados; volver a verificar autenticación, plan, cuenta y Worker exclusivo `rutanova-staging`, gate privado y D1 `rutanova-staging-db` ID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`. No utilizar recursos de M&M.
2. Hacer respaldo privado, inventario de esquema/filas/índices y versiones. El último estado remoto verificado tenía 8 migraciones; no asumir que sigue igual ni reproducir ciegamente el bootstrap.
3. Revisar y aplicar sólo las pendientes, en orden0009→0010→0011, una vez comprobado qué está aplicado. Mantener la sincronización/caché logística bloqueada. Verificar esquema y referencias tras cada paso. El script `staging-migrate.mjs --apply` sólo admite el arranque inicial con base vacía y no debe usarse para esta actualización incremental. No hay migración destructiva de reversión; conservar esquema aditivo y revertir Worker si hiciera falta.
4. Volver a compilar staging en modo dry-run y escanear secretos. Tras autorización explícita, publicar exclusivamente el Worker protegido con recordatorios aún apagados. Mantener Turnstile, Resend limitado al correo autorizado, verificación de correo, Basic Auth y bloqueo de altas públicas.
5. Probar HTTPS con la cuenta sintética ya autorizada: tablero, autorización, PDF/QR, Excel y contactos. El aislamiento de dos empresas se prueba localmente. Repetir ese ensayo con dos identidades en staging exige una autorización explícita de identidades sintéticas adicionales dentro de la política privada; no se deben abrir altas públicas para lograrlo. Los QR de los PDF de evidencia local apuntan a la instancia temporal local; la aplicación desplegada generará su propio origen HTTPS.
6. Con autorización separada para ejecución programada, medir CPU/cuotas y fijar una frecuencia de cron. El validador `scripts/lib/staging.mjs` actualmente rechaza cualquier cron: habrá que revisar y probar una excepción explícita y limitada, manteniendo intactos los controles de cuenta, D1, acceso y retención; habilitar flag y cron juntos sólo si es viable. La campana puede listar eventos persistidos con el job apagado; no se generarán nuevos recordatorios automáticamente hasta esta activación.
7. Tracking Perú real continúa pendiente de permisos de exhibición/uso comercial/conservación y verificación de recojo de Shalom. Su presupuesto 50 y 20/min permanecen intactos. Estas mejoras no consumieron consultas ni copiaron el catálogo.

No quedan recursos pagos creados ni R2 activado. No se modificó el acceso del staging activo; compartir formularios con terceros sigue requiriendo la propuesta y autorización de acceso que quedaron pendientes.

## Evidencias locales

Datos completamente sintéticos; no son guías oficiales ni una publicación comercial. Los archivos de evidencia se excluyen de Git.

- [Tablero en computadora](../test-results/operations-board-desktop.png), [tablet](../test-results/operations-board-tablet.png) y [móvil](../test-results/operations-board-mobile.png).
- [Formulario marca A](../test-results/operations-form-a-mobile.png) y [marca B](../test-results/operations-form-b-mobile.png), con logos/contactos distintos.
- [Campana y lectura](../test-results/operations-notifications-desktop.png), [móvil](../test-results/operations-notifications-mobile.png) y [segunda empresa](../test-results/operations-notifications-tenant-b.png).
- [PDF térmico](../test-results/operations-labels-thermal.pdf) y [PDF A4](../test-results/operations-labels-a4.pdf); [primera página térmica renderizada](../test-results/operations-pdf-thermal-first.png) y [primera A4 renderizada](../test-results/operations-pdf-a4-1.png).
- [Excel de selección](../test-results/operations-selected.xlsx) y [Excel filtrado](../test-results/operations-filtered.xlsx).
- [Bloqueo de pedido ajeno](../test-results/operations-tenant-guard.png).
