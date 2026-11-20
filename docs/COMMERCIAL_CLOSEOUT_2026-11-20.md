# RutaNova: cierre técnico y preparación comercial

Fecha: 20 de noviembre de 2026. Rama: develop. Este informe distingue código local, publicación y comprobaciones HTTPS. No autoriza escrituras remotas.

## Resultado funcional local

| Área                     | Resultado                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delivery nacional        | Catálogo INEI integrado con corte 2026-11-04: 25 jurisdicciones de primer nivel, 196 provincias y 1.893 distritos. Cobertura por empresa, selección de provincias/distritos y tarifa plana interna; límite escalable de 1.993 zonas incluyendo margen para registros históricos.                                                   |
| Lima y Callao            | Lima provincia conserva 43 distritos; Callao tiene siete y se selecciona independientemente. Sólo destinos habilitados aparecen en el formulario. Dirección obligatoria, referencia opcional, sin DNI ni importes públicos.                                                                                                        |
| Agencias                 | Excel maestro comprobado por SHA-256: 565 Shalom + 195 Marvisur = 760; 676 candidatas y 84 restringidas. Ensayo local de importación/reimportación idempotente e integridad, con todas en cuarentena y cero publicadas en producción. No se usó Tracking Perú.                                                                     |
| Excel                    | Conserva las 14 columnas anteriores y añade tipo/número de documento; texto literal, ceros iniciales, delivery vacío, filtros/selección, permisos y auditoría sin DNI. Apertura e impresión a PDF verificadas en Microsoft Excel 16 con datos sintéticos.                                                                          |
| Pedidos                  | Formulario progresivo, calendario único/corte, mapa, personalización, WhatsApp manual, Kanban, historial, PDF/QR, reportes, estadísticas y permisos conservados y cubiertos por regresiones. No se añade seguimiento público ni API Meta.                                                                                          |
| Registro y autenticación | RUC opcional; Better Auth, verificación, recuperación, caducidad/uso único y sesiones cubiertos por runtime local. Turnstile y rate limiting se conservan. Las comprobaciones reales HTTPS comerciales siguen pendientes de autorización de despliegue/acceso.                                                                     |
| Planes                   | Gratis S/0; Pro S/45 mensual o S/465 anual (ahorro S/75); Empresa S/79 o S/790 (ahorro S/158). Selector mensual/anual en landing fuente, suscripción, solicitudes y superadmin. No se afirma «2 meses gratis» en Pro. La landing publicada no se actualizó.                                                                        |
| Vigencias                | Uno o doce meses del calendario de Lima desde activación efectiva, con fin de mes/bisiestos, renovación contigua e idempotencia. Las cuotas siguen siendo mensuales. Snapshots y condiciones históricas se preservan.                                                                                                              |
| Pagos manuales           | Solicitud y comunicación por WhatsApp, reporte por Yape/Plin/transferencia y revisión externa por superadmin. Reportar no activa. Se bloquea asignar planes de producción por el endpoint antiguo; sólo puede suspender el plan actual. Sin pasarela, cargos automáticos, cuentas bancarias inventadas ni facturación electrónica. |
| Acuerdos                 | Cuerpo v2 aprobado integrado en fuente separada del JSX; aceptación específica del DPA y representación, versión/huella exactas, fecha, actor y archivo de los tres textos. Se rechaza reutilizar una versión con contenido diferente. Pantalla para revisar/registrar aceptación.                                                 |
| Derechos                 | Responsable, fechas, recordatorio provisional de plazo con confirmación humana, actuaciones y evidencia de respuesta manual. Las rutas mínimas de derechos siguen disponibles al vencer/suspender; no abren pedidos ni panel.                                                                                                      |
| Cierre e incidentes      | Solicitud/revisión de cierre con representación, devolución, conservación y respaldos antes de suspender sólo la empresa objetivo. Sin purga automática ni borrado global de sesiones. Incidentes con responsable, evaluación, escalamiento y evidencia de comunicación manual.                                                    |

## Infraestructura real comprobada por lectura

- Cuenta exclusiva: `43eac60afc061c365125e19982232791`, subdominio `rutanova-saas`, perfil `rutanova`.
- Workers inventariados: `rutanova-app`, `rutanova-public`, `rutanova-demo`. No se consultaron ni modificaron recursos de M&M.
- Aplicación: https://rutanova-app.rutanova-saas.workers.dev.
- Activa: `90ffe469-8447-4ce7-8443-bb4e37d1207d`, 100 % del tráfico, `locked`, sin secretos en esa versión.
- Candidata: `89a9871f-fafa-492b-8342-43535736831e`, cero tráfico; siete nombres de secretos presentes: autenticación, tres de Brevo, dos de Turnstile y allowlist. Su código sigue siendo el anterior; no ejecuta los cambios locales por contener secretos.
- D1: `rutanova-prod-db`, `4fac7878-7ac7-4d63-bda7-37118f4188de`, migraciones 0001–0015 aplicadas. Cero usuarios, empresas, pedidos, agencias y solicitudes manuales. Pro remoto todavía S/39; 0016 prepara el cambio aprobado.
- HTTPS: health devuelve `closed` y las rutas de login/registro/formulario/APIs permanecen 503 sin Basic Auth. No se crearon cuentas reales ni enviaron correos en esta ejecución.
- Widget comercial verificado por lectura: Managed, sin pre-clearance, hostname exclusivo `rutanova-app.rutanova-saas.workers.dev`.
- Facturación API: 403; no se afirma comprobación independiente de la suscripción. Se conserva la confirmación del propietario de Workers Free, sin upgrades. El objetivo de las operaciones propuestas es USD0 dentro de sus cuotas. [Límites y precios oficiales](https://developers.cloudflare.com/workers/platform/pricing/).

## Respaldo y migraciones preparadas

Se exportó únicamente la D1 productiva por lectura. SQL privado de 32.228 bytes, SHA-256 `d9380286e0807a0893780a06c9b2d57b29e2b5007caed2d22daba33a4640cfca`. Restauración local correcta, 39 tablas originales contrastadas, integridad `ok`, cero violaciones FK. La copia ensayada conserva los registros originales y llega a 18 migraciones; la base remota conserva 15.

Los respaldos y sus reportes permanecen en `.local-backups/production-private`, ignorados por Git y con acceso restringido al propietario Windows, SYSTEM y Administradores. No se incluyen SQL, SQLite, Excel, claves ni identidad privada del operador en el repositorio.

| Migración                   | Efectos                                                                                                                                                                                                                       | SHA-256 del SQL Git LF                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 0016_commercial_billing.sql | Añade precio anual y ciclo/duración en solicitudes; actualiza sólo precios de los tres planes. Triggers de coherencia e inmutabilidad para snapshots nuevos. No reconstruye tablas ni cambia solicitudes/períodos históricos. | cd10469873a983b6ccdf26dfacda79e8df6c90d8c9bbf8c0304ed3908fdc4a49 |
| 0017_privacy_operations.sql | Añade campos de expedientes e índices; crea actuaciones, solicitudes de cierre e incidentes. No suspende, borra, envía correos ni cambia empresas existentes.                                                                 | 907c73e3d4dcafa2121ee98a2b7d56fffd0fab168f22edba600cd7345ef05f33 |
| 0018_legal_acceptance.sql   | Crea archivo de versiones y aceptaciones con FK, unicidad y triggers que rechazan actualizaciones de contenido/aceptación. No crea cuentas ni acepta por los usuarios.                                                        | 972d99bbd855f923c303deb94295757f4b7f5a6f755e48de928be475a2b5aabe |

La recuperación de esta actualización debe conservar D1 y volver sólo al Worker anterior si aún no hay datos incompatibles con él. Una restauración remota D1 es una operación separada, puede perder escrituras posteriores y requiere autorización e inventario de diferencias; no se ejecuta como rollback automático ni se borran tablas nuevas para simular una reversión.

## Verificación ejecutada

| Comprobación                | Resultado                                                                                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suite automatizada completa | 408 aprobadas, cero fallos, cero omitidas.                                                                                                                                                                                                 |
| Typecheck y builds          | Aplicación, staging, landing, demo y producción compilados localmente; empaquetados de Worker en dry-run. Ningún deploy.                                                                                                                   |
| Runtime real local          | Dos negocios independientes; registro, activación/recuperación con proveedores sintéticos, aislamiento, suscripciones mensuales/anuales, aprobación manual, cuota mensual y derechos tras suspensión.                                      |
| Navegador                   | Formulario, selector/cuarentena, acceso/aceptación, beta/contratación y expedientes con APIs sintéticas, móvil y escritorio; errores/reintentos y ausencia de overflow. Nueve capturas del recorrido comercial/legal y tres de privacidad. |
| Excel nativo                | Microsoft Excel16: texto, ceros, documentos completos, delivery vacío, literales que parecen fórmulas y PDF A4 horizontal con referencia/cabecera repetidas.                                                                               |
| Datos privados              | 362 archivos escaneados contra nueve credenciales privadas; cero coincidencias. Sin copia de identidad privada del operador a fuentes públicas.                                                                                            |
| GitHub Actions              | Último publicado `3f0e4053a438b25ef7a9ea89872e92c99810432d`, [CI aprobado](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/44611146470). No acredita el código nuevo, pendiente de push autorizado y CI propio.           |

La primera suite integrada detectó cuatro diferencias corregidas: respuesta administrativa sin precio anual, expectativa de precio viejo, extracción legal obsoleta y ensayo de cierre sin evidencia de respuesta. Los fallos iniciales de navegador por entorno/servidor local se resolvieron; las pruebas finales anteriores sí se ejecutaron. No se eliminaron pruebas ni se relajaron permisos para obtener el resultado.

## Textos legales y límites

Se conserva `2026-11-20-controlled-v2`, sin generar una nueva revisión editorial. Los originales privados aprobados permanecen intactos. La copia técnica omite etiquetas de revisión privada y placeholder de operador; corrige las descripciones de Excel y aceptación que quedaron obsoletas, tras informar al propietario. Las diferencias/huellas de procedencia se guardan en privado. El nombre, dirección y RUC opcional se suministrarán sólo mediante configuración revisada: no se copiaron a GitHub. La publicación/configuración remota sigue pendiente de autorización independiente.

El cómputo de derechos es un recordatorio provisional; exige revisión humana de feriados, ampliaciones/suspensiones y plazo aplicable. La aplicación no acredita automáticamente identidad/representación, entrega de respuestas, avisos a autoridades, eliminación de copias ni cumplimiento ANPD. Los procedimientos de conservación, atención y contratación de proveedores deben tener responsables y decisiones reales.

La v2 regula la beta gratuita. Preparar pagos manuales no convierte ese texto en unas condiciones comerciales pagadas aprobadas ni autoriza cobros. Antes de activar contratación real deben aprobarse las condiciones aplicables y resolver las obligaciones externas correspondientes; el RUC opcional del negocio no es un bloqueo técnico de suscripciones.

## Secuencia de autorizaciones para continuar

1. Publicar el commit local seguro en develop mediante push normal, sin force; esperar su CI. Sin deploy en el workflow.
2. Autorizar por separado sólo 0016–0018 en la D1 indicada. Antes de escribir: revalidar cuenta/perfil/UUID, hashes y frescura del respaldo; si hay diferencias, detenerse. Después: ledger18, integridad/FK, cantidades originales, planes y ausencia de importaciones/cuentas. Mantener Worker y tráfico intactos.
3. Preparar y autorizar una candidata de código cerrada de `rutanova-app` después del CI/migraciones. Conservar los siete secretos existentes, sin recargarlos por rutina; revisar sólo campos legales faltantes desde los archivos privados. Verificar bindings, versión, artefactos y cero tráfico antes de otra autorización.
4. Autorizar por separado los datos legales exactos y configuración de `verification`, tráfico y prueba HTTPS. No incluye apertura general ni pagos. Usar sólo el Gmail ya autorizado, presupuesto inicial acotado de correos y cuenta sintética. El propietario completa Turnstile y los enlaces de activación/recuperación; nunca se imprimen tokens o contraseñas.
5. Para dos cuentas HTTPS independientes hace falta un segundo destinatario expresamente autorizado y modificar la allowlist con aprobación específica; no se inventarán alias. El superadmin productivo todavía no existe: su asignación debe aprobarse separadamente para la cuenta exacta ya verificada, con respaldo/auditoría y sin autoasignación.
6. Tras éxito real, proponer la beta gratuita restringida con responsables operativos, participantes, vigencia y alcance de formularios. No abrir el registro general ni activar pagos por esa aprobación.
7. Importación/publicación de agencias y contratación pagada tienen bloqueos/autorizaciones propios. Los 760 registros no se publican por ejecutar las migraciones o desplegar código.

No sólo falta el dominio: están pendientes CI nuevo, migraciones/despliegue autorizados, prueba HTTPS real, rol operador, decisiones operativas/legales y permisos del catálogo comercial. No se habilitaron cron, Tracking Perú, R2, pasarelas, pagos ni recursos nuevos; M&M, staging, demo y landing publicados permanecen intactos.

La preparación de `rutanova.org.pe` está en [DOMAIN_CUTOVER_RUTANOVA.md](DOMAIN_CUTOVER_RUTANOVA.md). No se consultó disponibilidad ni cambió DNS. La asociación requiere zona activa, hostname sin CNAME conflictivo y certificado; Cloudflare administra los registros/certificados al autorizar Custom Domains. [Documentación oficial](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
