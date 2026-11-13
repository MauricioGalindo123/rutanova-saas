# RutaNova: implementación local y preparación de lanzamiento

Fecha: 13/11/2026. El código de esta entrega se prepara en develop. **No se desplegó esta actualización, no se modificó D1 remota y no se abrió el SaaS a clientes reales.** La preparación técnica no equivale a autorización comercial del catálogo ni a cumplimiento legal certificado.

## Funcionalidades implementadas

El formulario conserva la identidad del negocio y de RutaNova, con WhatsApp +51 primero. Un móvil peruano válido habilita nombre; un nombre válido habilita los métodos guardados por la empresa. Después se muestran destino, calendario único y confirmación. Se admite pegar el prefijo +51 sin duplicarlo. Los valores permanecen en memoria durante errores recuperables y se conserva la clave idempotente al reintentar. No se verifica el teléfono mediante servicios externos.

Shalom solicita DNI de ocho dígitos. Marvisur permite DNI, carné de extranjería y pasaporte según el documento oficial consultado. Se aplican formatos técnicos locales; no se certifica la identidad ni la admisión de todo documento extranjero por el operador. El documento identifica al destinatario: el negocio debe completar sus documentos de remitente y demás requisitos al despachar. La validación del servidor impide omitir el documento de estos transportistas o introducir una agencia ajena, inactiva o fuera de la configuración. La confirmación, WhatsApp y QR no publican el documento completo.

Delivery no solicita documento ni agencia. Al cambiar desde agencia se eliminan los campos de documento y el servidor descarta documentos residuales del payload de delivery. Se busca el distrito directamente en la cobertura guardada, con provincia/departamento visibles para desambiguar, dirección obligatoria y referencia opcional. Sigue apareciendo el costo pendiente, sin mostrar tarifas.

Configuraciones ofrece un preset opcional de los 43 distritos de la provincia de Lima y selección individual. No añade Callao ni cambia las coberturas existentes de otros departamentos. Conserva identificadores y tarifas de zonas históricas. La tarifa plana por negocio se almacena en el JSON existente, con importe interno en céntimos, sin nueva migración para delivery. Un importe nuevo se fija al registrar la solicitud y no recalcula pedidos anteriores; null y cero siguen siendo distintos.

Los controles de Shalom y Marvisur se obtienen mediante `/api/catalog/carriers?scope=configuration`, con autorización administrativa. Así se puede guardar cada preferencia aunque no exista catálogo publicable. El endpoint habitual y el formulario conservan los filtros de publicación/licencia. Guardar una preferencia no habilita agencias en cuarentena ni crea destinos. Los transportistas deshabilitados para el negocio no aparecen en su formulario.

Suscripciones manuales: solicitud de plan, reporte Yape/Plin/transferencia, revisión exclusiva del superadministrador, activación con comprobación externa e importe exacto, vigencia, renovación, historial, avisos y suspensión. Se conservan los precios persistidos. Reportar un pago no activa un plan. La vigencia se comprueba en sesiones, colaboradores y nuevas solicitudes públicas; el administrador conserva el acceso previsto al historial y renovación. No se agregan pasarelas, R2 ni cron.

## Entrega solicitada: 20 puntos

| Punto                     | Resultado y evidencia                                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Implementación         | Formulario progresivo, documentos por transportista, delivery, ajustes independientes y cobro manual implementados localmente.                                                                  |
| 2. Capturas               | `test-results/launch-form-agency-{360,390,430,1440}.png` y `launch-form-delivery-{360,390,430,1440}.png`; datos sintéticos, no prueba física de iPhone.                                         |
| 3. Shalom / Marvisur      | Preferencias independientes; documento requerido; selector existente reutilizado con validación de destino y permisos.                                                                          |
| 4. Delivery               | Búsqueda de distrito, preset Lima43 optativo, otras regiones conservadas, tarifa plana interna y costo público pendiente.                                                                       |
| 5. Excel maestro          | Archivo local de revisión en `.local-backups/catalog-national-20261113/outputs/national-review/RutaNova_Catalogo_Nacional_Revision_2026-11-13.xlsx`. No es un archivo de activación.            |
| 6. Verificación operativa | 0 agencias con operación actual individual confirmada en esta revisión.                                                                                                                         |
| 7. Nuevas agencias        | 0 agencias nuevas individualmente acreditadas; los totales agregados de webs no permiten determinar altas y bajas.                                                                              |
| 8. Activas / habilitables | 0 reales habilitadas por esta entrega, 0 comercialmente habilitables con permiso acreditado.                                                                                                    |
| 9. Restricciones          | 0 operativas con restricciones confirmadas; no se interpreta la falta de evidencia como ausencia de restricciones.                                                                              |
| 10. Inactivas             | 0 cierres confirmados; no se inventan cierres por ausencia de publicación.                                                                                                                      |
| 11. Pendientes            | 700 pendientes, 56 no publicadas históricamente y 4 inconsistentes, todas en cuarentena.                                                                                                        |
| 12. Distribución          | Los 25 ámbitos geográficos informados se detallan en el Excel y JSON de revisión; representan el archivo histórico.                                                                             |
| 13. Evidencias            | Fuentes, consultas permitidas y limitaciones en `CATALOG_NATIONAL_REVIEW_2026-11-13.md`; 12 fichas observadas en una búsqueda UI de Huancayo no equivalen a operación confirmada.               |
| 14. Permisos              | Shalom, Marvisur y Tracking Perú: condiciones de exhibición SaaS, D1 y conservación pendientes; solicitudes redactadas, no enviadas.                                                            |
| 15. D1                    | Importador previo reutilizado; identificadores estables e historial conservados. Catálogo real no importado remotamente.                                                                        |
| 16. Pruebas               | Ver acta JSON de validación final y resultados descritos abajo.                                                                                                                                 |
| 17. Seguridad             | Gate privado, sesión/correo verificado, permisos, aislamiento, Turnstile, idempotencia y rate limiting conservados. Escaneo de secretos previo al commit.                                       |
| 18. Suscripciones         | Módulo local y migración aditiva 0013; revisión de carreras y compatibilidad con planes anteriores.                                                                                             |
| 19. Pendientes            | Permisos y verificación logística, identidad/textos legales definitivos, dominio/remitente comercial, verificación HTTPS de la versión futura en dispositivos físicos y autorizaciones remotas. |
| 20. Despliegue            | Ensayo local aprobado; respaldo fresco, autorización de 0013 y autorización independiente del Worker antes de modificar tráfico.                                                                |

## Catálogo: cifras sin equivalencias engañosas

| Estado                                  | Shalom | Marvisur | Total |
| --------------------------------------- | -----: | -------: | ----: |
| Filas históricas revisadas              |    565 |      195 |   760 |
| Candidatas estructurales históricas     |    499 |      177 |   676 |
| Pendiente de confirmación               |    509 |      191 |   700 |
| No publicada históricamente             |     56 |        0 |    56 |
| Inconsistente                           |      0 |        4 |     4 |
| Ubicación informada completa            |    563 |      195 |   758 |
| Coordenadas numéricas presentes         |    545 |      195 |   740 |
| Operación y retiro confirmados          |      0 |        0 |     0 |
| Permiso comercial suficiente acreditado |      0 |        0 |     0 |

No hubo llamadas autenticadas a Tracking Perú en esta entrega. Las capacidades de despacho, retiro en destino y recojo domiciliario son independientes. Los indicadores del Excel y `services.pickup` no se convierten en nuevas verificaciones de capacidad. El modo real y la sincronización persistente siguen apagados.

## Verificación, correcciones y conservación

La suite Node final tiene 294 pruebas aprobadas, sin omitidas, canceladas o pendientes. Incluye 17 casos del módulo manual y carreras interpuestas entre lectura y escritura; además documentos, entrega sin DNI, importador, cuotas, roles, aislamiento, correo, privacidad e histórico. El test de búsqueda usa 760 agencias sintéticas, paginación y seis departamentos; su medición SQLite local no es una medición de red/Cloudflare ni prueba de cobertura real.

Las pruebas de navegador cubren las suites existentes y los nuevos recorridos móviles/escritorio. Los fixtures se adaptaron a WhatsApp primero y documentos obligatorios; la prueba de reinicio vuelve a introducir WhatsApp/nombre antes de acceder a métodos. No se eliminaron suites ni se desactivaron controles para hacerlas pasar. Se mantiene el ajuste anterior de `tests/api.test.mjs`: Wrangler asíncrono, errores explícitos y conexión local nueva, con las aserciones de API existentes conservadas. La regresión 0008→0012 sigue ensayando exactamente esas migraciones; 0013 cuenta con cobertura y ensayo propios.

Se corrigieron dos carreras de aprobación/reporte/suspensión para no confirmar operaciones sin filas afectadas ni auditar éxitos falsos. También se impide que la primera renovación futura suspenda anticipadamente un plan anterior, y se calcula la vigencia efectiva antes de autorizar colaboradores.

El ensayo de 0013 en una copia restaurada y protegida conserva las 36 tablas originales, índices y triggers; integridad correcta y cero errores de claves foráneas. Crea dos tablas vacías y no altera precios, pedidos, agencias, sesiones o logos. La fuente mantiene su hash. Detalle agregado en `LAUNCH_MIGRATION_REHEARSAL_2026-11-13.md`; el detalle privado no se incorpora a Git.

Los builds de aplicación/staging son locales o dry-run. Landing y demo se comprueban por separado; el mapa original permanece sin cambios. El build de demo permite únicamente los nuevos módulos de UI/validación públicos, manteniendo el rechazo de módulos privados.

## Archivos principales

- Formulario: `src/PublicForm.tsx`, `src/PublicDeliveryPicker.tsx`, `src/public-form.css`, `shared/shipment-input.ts`.
- Cobertura y tarifas: `shared/delivery-coverage.ts`, `shared/fulfillment.ts`, `src/FulfillmentSettingsEditor.tsx`, `server/fulfillment.ts`.
- Configuración de métodos: `server/catalog.ts`, `server/index.ts`, `src/SettingsPage.tsx`.
- Suscripciones: `server/manual-subscriptions.ts`, `shared/manual-subscriptions.ts`, `src/ManualSubscriptionsPage.tsx`, `src/ManualSubscriptionsAdminPanel.tsx`, `migrations/0013_manual_subscriptions.sql`; integración en principal, cuota pública y navegación.
- Catálogo: `shared/catalog-verification.ts`, `scripts/catalog-verification.mjs` y reporte nacional agregado; artefactos con filas reales excluidos de Git.
- Pruebas y seguridad de entrega: tests/regresiones, scripts de navegador, allowlist explícita de demo y plan/ensayo de migración.

## Operaciones pendientes de autorización

1. Revalidar cuenta `55dfd9d16af8272ce9a973331b648c83`, Worker `rutanova-staging`, D1 `rutanova-staging-db` UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`, ledger 0001–0012 y versión activa. Generar un respaldo nuevo y comprobarlo.
2. Obtener autorización específica para aplicar exclusivamente 0013 con su hash final. Verificar después ledger, integridad, tablas y conservación. No importar catálogo ni cambiar tráfico en ese paso.
3. Obtener autorización independiente para desplegar el commit revisado sólo en el Worker privado, preservando secretos y protecciones. La versión anterior registrada es `0c76baec-75d3-45ba-80f2-d13b0bec972d` (fuente `dddd056`).
4. Comprobar la URL HTTPS protegida en iPhone y escritorio con datos sintéticos. Probar correo/Turnstile reales sólo dentro del alcance autorizado; nunca relajar el gate para facilitar el ensayo.
5. Resolver permisos y evidencia de agencias antes de cualquier activación. Acordar dominio, correo comercial, textos y costes antes de abrir clientes reales o contratar servicios.

No se cambia la landing `rutanova-public` de la cuenta `43eac60afc061c365125e19982232791`, M&M Barber Supply ni la versión activa del staging por esta entrega. Se mantienen cron, Tracking Perú real y R2 desactivados. Véanse `LAUNCH_RUNBOOK_2026-11-13.md`, `LAUNCH_LEGAL_DRAFTS_2026-11-13.md` y `MANUAL_SUBSCRIPTIONS_2026-11-13.md` para los pasos operativos, costes de referencia y textos pendientes de revisión.
