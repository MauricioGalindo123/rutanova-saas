# RutaNova — logística y preparación de Cloudflare staging

Fecha: 5 de noviembre de 2026. Rama develop. Referencia protegida: a403bce y mapa aprobado e445627.

## Resultado y alcance real

Se completó el trabajo independiente de credenciales: módulo backend de catálogo, sincronización controlada, filtros flexibles, pie comercial, aviso/actualización de corte, borradores legales y configuración de staging. No se declara completa la integración real de Shalom/Marvisur ni un despliegue público.

El propietario confirmó que no tiene API key ni permiso de caché/SaaS y aún no confirmó correo/Turnstile. La sincronización está bloqueada hasta cumplirlos. La última comprobación de Wrangler encontró la sesión vencida; no se crearon recursos remotos, activó facturación ni desplegó un servicio. No hay URL pública de demostración que entregar.

## Funciones implementadas

| Área           | Resultado verificable                                                                                                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proveedor      | Cliente backend para carriers, páginas de agencias y detalle documentados, origen HTTPS fijo, X-API-Key en header, timeout y errores seguros. Nunca expone la clave al comprador.                                                                                         |
| Catálogo D1    | Migración aditiva 0007: ID externo/proveedor, ID interno estable, ubicación disponible, localidad, dirección, coordenadas/servicios opcionales y fechas. Sin distritos inventados.                                                                                        |
| Sincronización | Solo superadministrador, permiso documentado y clave; páginas de 100, ritmo compartido, lease, validación de versión, staging y publicación transaccional completa. 429/5xx con espera/reintentos; preserva copia anterior. No hay consultas externas por cada comprador. |
| Historial      | No borra agencias anteriores; las ausentes se inactivan solo tras una descarga completa. Mantiene asociaciones de pedidos y sus snapshots.                                                                                                                                |
| Formulario     | Búsqueda por nombre, ciudad/localidad, provincia, distrito o dirección; ubicación opcional para agencias y backend comprueba la sede/transportista/geografía canónica. Delivery conserva cobertura estricta. Producción excluye DEMO y rechaza su selección.              |
| Promoción      | «Potenciado por RutaNova», texto solicitado, landing y WhatsApp comercial 51924868826. Mensaje fijo sin datos del comprador; separado del WhatsApp de cada negocio.                                                                                                       |
| Hora de corte  | Reutiliza availability()/horarios existentes. Temporizador al siguiente minuto, refresco al regresar a la pestaña y validación inmediata al enviar. La fecha vencida se limpia con aviso; exige elegir y confirmar otra. Calendario único.                                |
| Privacidad     | Borradores v2026-11-05-draft-v3, aceptación versionada para altas nuevas y expedientes; no reescribe aceptaciones históricas. Procedimiento de incidentes y responsabilidades operador/negocio. No certifica cumplimiento.                                                |
| Staging        | Worker/D1/R2 con nombres exclusivos, HTTPS, seguridad productiva, RETENTION_MODE=dry-run, comprobación de requisitos y empaquetado dry-run. Sin recursos o datos remotos creados.                                                                                         |

Se conserva el RUC opcional exactamente como estaba, login/registro, identidad, mapa, WhatsApp manual y aislamiento multiempresa. No se implementó creación de guías, pagos o seguimiento real.

## Proveedor y datos reales observados

Se priorizó Tracking Perú por su contrato público de agencias y paginación. Es independiente de los transportistas. No se halló una API oficial pública documentada y autorizada en las referencias revisadas; no se usaron endpoints privados ni scraping masivo. La licencia de almacenamiento en RutaNova aún requiere confirmación.

El 05/11/2026 a las 13:28 Lima se consultó una fila y la paginación pública por transportista:

| Transportista | Total reportado por proveedor | Muestras consultadas | Importadas en RutaNova | Estado real                                                    |
| ------------- | ----------------------------: | -------------------: | ---------------------: | -------------------------------------------------------------- |
| Shalom        |                           566 |                    1 |                      0 | Integración preparada; falta clave, permiso y prueba integral. |
| Marvisur      |                           195 |                    1 |                      0 | Integración preparada; falta clave, permiso y prueba integral. |

`/readyz` respondió 200 y `/v1/carriers` sin clave 401. El listado documentado permitió las muestras sin clave; no se interpreta como licencia ni se utiliza para eludir la autenticación. No se descargaron todas las páginas reales ni se probó guardado real autorizado o selección desde una URL pública. Los totales no garantizan todas las agencias oficiales del Perú y pueden cambiar.

Los fixtures de pruebas usan nombres explícitamente sintéticos, no agencias inventadas presentadas a clientes. Las respuestas reales inspeccionadas permanecen en la carpeta local ignorada; no se publica un dataset.

## Pruebas y preservación

- Suite final `npm test`: **68/68 correctas**, cero fallos/omitidas/canceladas, 129,77 s. Incluye 39 HTTP del Worker real, 2 configuración, 8 calendario/migración/WhatsApp, 12 logística con proveedor simulado y 7 operación/recuperación. Se conservaron las 54 originales y se añadieron 14. Evidencia agregada: `validation-logistics-2026-11-05.json`.

- Navegador existente correcto: registro/activación/login, agencia/delivery, persistencia, wa.me interceptado, filtros, calendario independiente de Tus envíos, etiquetas, teclado y responsive.
- Navegador logístico nuevo correcto en 1440 y 390 px: agencia sintética sin distrito, página abierta al corte exacto de Lima, aviso sin fecha sustituta automática, selección confirmada posterior, mensaje comercial separado y sin datos del comprador. No es una prueba de catálogo real autorizado.
- TypeScript, frontend y Worker: compilación habitual y staging dry-run correctas, sin desplegar. `staging:check` devuelve pendiente de forma intencional ante placeholders/licencia ausente.
- Base local respaldada antes de 0007: integridad ok y cero infracciones FK. Comparación de todos los IDs/columnas anteriores confirma conservación de las 14 empresas/usuarios/membresías, 21 pedidos, 3 agencias y 3 transportistas preexistentes. La prueba de navegador añadió únicamente una empresa sintética y dos pedidos sintéticos.
- Imagen aprobada SHA-256 4369c90428ca3f3d6f1ce4ad1cb1addfd9a78d1c691d39597d09c045e86308da. CSS del mapa intacto. Capturas finales del hero de escritorio/móvil idénticas a las originales, misma geometría y sin overflow.
- No se eliminaron los 54 casos previos. No hubo pruebas de carga, mensajes reales de WhatsApp, restauración remota ni cambios destructivos.

## Pasos personales y costos pendientes

Consultar la guía completa [STAGING_SETUP.md](STAGING_SETUP.md) y las instrucciones de clave/licencia [LOGISTICS.md](LOGISTICS.md):

1. Solicitar clave gratuita y confirmar por escrito almacenamiento D1, uso SaaS, caché ante fallas, atribución y vigencia. Registrar autorización real antes de activar el flag.
2. Completar login de Cloudflare y revisar plan/cuotas. No activar Workers Paid ni checkout de R2 por iniciativa del agente. Crear exclusivamente los recursos de staging cuando se autoricen sus condiciones.
3. Crear Turnstile gratuito con hostname staging real; guardar secreto en Worker Secrets y validar action shipment/hostname.
4. Elegir correo autorizado. Resend Free es compatible con el adaptador; requiere dominio verificado para correos a terceros. El remitente de prueba solo permite enviar al titular de la cuenta. No se compró dominio ni servicio.
5. Completar identidad y canal legal reales, probar controles y catálogo en entorno aislado seguro, y después publicar la demo autorizada. Mantener retención dry-run.

Tracking Perú ofrece un plan S/0 de hasta 1000 consultas/mes y 30/minuto según sus términos. Workers/D1/Turnstile tienen opciones gratuitas limitadas. R2 tiene franquicia, requiere suscripción y puede facturar exceso; correo y dominio también requieren revisar condiciones. Cualquier pago, ampliación o suscripción facturable debe informarse y autorizarse antes. No se contrató nada.

Fuentes: [Tracking Perú documentación](https://tracking-peru.com/docs), [términos](https://tracking-peru.com/terms), [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/pricing/), [R2 activación](https://developers.cloudflare.com/r2/get-started/), [Turnstile](https://developers.cloudflare.com/turnstile/plans/) y [Resend](https://resend.com/pricing). Detalles y límites de correo en la guía de staging.

## Archivos principales y publicación

Backend: server/logistics.ts, logistics-routes.ts, catalog.ts, fulfillment.ts, types.ts, db/schema.ts, index.ts y privacy.ts. Interfaz: PublicForm, FulfillmentCalendar, LogisticsCatalogPanel, RutaNovaPromotion, AdminPage y tipos API. Infraestructura: wrangler.staging.json, scripts/staging-check.mjs, package scripts y CI con dry-run staging. Pruebas: logistics.test.mjs, casos añadidos API/calendario y browser-logistics-check.mjs. Documentación: LOGISTICS, STAGING_SETUP, INCIDENT_RESPONSE y borradores legales.

La migración 0007 solo se aplicó localmente después de respaldar. Se publican commits en develop sin force push; los hashes y la verificación remota se informan al cierre. Las muestras del proveedor, las credenciales y las copias locales no se publican.

Commits de implementación:

| Commit  | Alcance                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------- |
| e0589c3 | Catálogo normalizado, sincronización con licencia, endpoints protegidos, validación y pruebas. |
| 716122a | Selector flexible, corte horario y pie comercial con WhatsApp central; navegador.              |

La configuración y este informe se conservan en un commit posterior de preparación de staging.
