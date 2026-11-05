# Informe de implementación integral — RutaNova

Fecha de cierre: 4 de noviembre de 2026. Rama: develop. Referencia visual aprobada: e445627.

## Resultado y alcance

Se integraron las mejoras técnicas de los 18 hallazgos conservando React, Hono, Workers, D1, R2 y Better Auth. No se reconstruyó la aplicación ni se contrataron servicios. El diseño aprobado, logo, identidad, mapa y enlaces manuales wa.me se conservan. No hubo despliegue, migraciones remotas ni restauración productiva.

La funcionalidad local está preparada para validación externa de correo, Turnstile, recuperación Cloudflare y documentos legales. No se declara certificación de seguridad, cumplimiento legal ni preparación productiva definitiva.

## Estado por hallazgo

| Hallazgo                 | Clasificación                                  | Implementación y evidencia / dependencia                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1 Abuso público         | Implementado y pendiente de validación externa | Ticket HMAC por empresa/IP, espera, vencimiento, nonce único, límites D1 por plan, Turnstile en servidor y devolución controlada de spam. Pruebas locales de falsificación, concurrencia y límites; falta widget/hostname autorizado real. |
| A2 Retención             | Implementado y verificado                      | Cron horario, simulación predeterminada, aprobación por empresa y entorno, leases, lotes, reintentos y auditoría. Ensayos sintéticos de concurrencia y borrado; períodos reales pendientes del propietario.                                |
| A3 Recuperación          | Implementado y pendiente de validación externa | CLI local de copia/restauración aislada con hashes, relaciones y logos; herramientas R2 con bytes y metadatos. Ensayos sintéticos correctos. Falta probar recursos y procedimientos remotos autorizados.                                   |
| A4 Preparación legal     | Pendiente por decisión del propietario         | Infraestructura y borradores implementados: identidad configurable, consentimiento versionado, solicitudes por empresa y revisión de identidad. Faltan identidad/RUC/contacto reales, responsables, plazos, contratos y revisión jurídica. |
| M1 Correo verificado     | Implementado y pendiente de validación externa | Better Auth exige activación, token de una hora, reenvío limitado y login posterior; recuperación de 30 minutos revoca sesiones. Bandeja sintética local y adaptador HTTPS preparados; entrega real pendiente de proveedor autorizado.     |
| M2 Producción            | Implementado y verificado                      | Validación de secreto/orígenes, producción HTTPS del mismo origen, desarrollo solo loopback, cookies HttpOnly/SameSite/Secure según entorno, CORS explícito y herramientas locales restringidas.                                           |
| M3 Lotes D1              | Implementado y verificado                      | JSON con json_each evita superar parámetros; deduplicación, máximo 100, propiedad validada dentro de la escritura y auditoría transaccional. Pruebas de 1/50/97/98/99/100, IDs ajenos/ausentes y permisos.                                 |
| M4 Etiquetas históricas  | Implementado y verificado                      | Búsqueda y páginas de 25, selección entre páginas y máximo 100 por impresión. Backend probado con 105 históricos; UI con 126 filas sintéticas e intercepción explícita.                                                                    |
| M5 Información histórica | Implementado y verificado                      | Snapshots de transportista/agencia/dirección, migración aditiva y renovación al reasignar agencia. Cambiar el catálogo no altera etiquetas anteriores. El pasado ya sobrescrito antes de migrar no puede reconstruirse.                    |
| M6 Legibilidad           | Implementado y verificado                      | Ajustes acotados de tamaño/contraste en filtros, tablas y ayudas de trabajo/formulario; controles móviles. Capturas revisadas sin rediseño general.                                                                                        |
| M7 Accesibilidad         | Implementado y verificado                      | Foco inicial y contenido inerte, ciclo Tab, Escape, restauración del foco y menú móvil; comprobación de teclado en navegador.                                                                                                              |
| M8 Errores de formulario | Implementado y verificado                      | Mensajes junto a campos, asociación ARIA, foco en error y conservación de contenido; validación real local.                                                                                                                                |
| M9 Búsquedas             | Implementado y verificado                      | Debounce, AbortController, descarte de respuestas antiguas y reinicio/sincronización de filtros y paginación.                                                                                                                              |
| M10 Agencias             | Implementado y verificado                      | SQL filtrado, índice por destino, paginación y facetas progresivas. Pruebas de ubicación, búsqueda literal y transportistas permitidos. Catálogo DEMO conservado, sin integraciones oficiales inventadas.                                  |
| M11 Carga inicial        | Implementado y verificado                      | React.lazy/Suspense y rutas separadas. JS de entrada 478791 → 380191 bytes, reducción 20,59 %.                                                                                                                                             |
| B1 Próxima fecha         | Implementado y verificado                      | Acción explícita muestra y enfoca primer día disponible según reglas compartidas, sin seleccionar. Un calendario público y referencia independiente en Tus envíos.                                                                         |
| B2 Planes dinámicos      | Implementado y verificado                      | D1 suministra nombres, precios, capacidades y funciones a landing, suscripción y gates. Se conserva recomendación del plan Pro por ID; sin cobros ni planes nuevos.                                                                        |
| B3 Dashboard             | Implementado y verificado                      | Cuatro lecturas independientes agrupadas en D1 batch; misma respuesta. Mediana local pequeña 113,90 → 57,37 ms.                                                                                                                            |

## Validaciones

- Suite final npm test: **54/54 correctas, cero fallos, omitidas o canceladas** (161,64 s). Incluye 38 pruebas HTTP del Worker real, 2 de configuración, 7 de calendarios/WhatsApp/migración y 7 de operación/recuperación. La primera ejecución ampliada detectó una dirección de snapshot no devuelta por SELECT; se corrigió y la suite completa se repitió correctamente.

- Compilación: TypeScript de app/servidor/configuración, Vite y empaquetado Worker con --dry-run correctos. No despliega.
- Navegador: Edge/Chromium local; registro/activación/login, formulario agency y delivery, persistencia y WhatsApp interceptado, calendario y filtros/limpieza, teclado/modal/menú, etiquetas históricas y privacidad. Sin mensajes reales de WhatsApp ni errores JavaScript/desbordamientos en la ejecución final.
- Los avisos de entrega de activación de colaboradores se comprobaron con fixtures UI; la creación/activación y permisos reales se comprueban por API.
- Base local: respaldo consistente anterior a migraciones, integrity_check=ok, cero infracciones de claves foráneas y mismos conteos preexistentes inmediatamente después: 7 empresas, 7 usuarios/membresías, 11 pedidos, 3 transportistas y 3 agencias. Las pruebas de navegador añadieron únicamente empresas/pedidos sintéticos posteriores.
- No se eliminaron pruebas previas. La suite API emplea otro estado temporal exclusivo y nunca reutiliza la base operativa local.

## Preservación de la landing y mapa

La fase inicial protegió expresamente los cambios del usuario en un commit independiente e445627. Se mantuvo copia ignorada con diff, archivos, manifiesto y capturas previas. La imagen sigue siendo rutanova-mapa-integrado.webp, 1672×941, 116944 bytes; SHA-256: 4369c90428ca3f3d6f1ce4ad1cb1addfd9a78d1c691d39597d09c045e86308da.

El bloque CSS del mapa coincide byte por byte con el respaldo. Las capturas finales del hero de escritorio 1440×1000 y móvil 390×844 coinciden byte por byte con las previas. Posición y dimensiones son iguales y scrollWidth coincide con el viewport en ambas. No cambiaron rutas, nubes, contorno, proporciones ni integración. La única modificación funcional de Landing.tsx es consultar planes D1.

Las capturas y copias privadas permanecen fuera de Git en .local-backups/; no se publica estado de bases, cookies, buzones ni datos de prueba.

## Rendimiento medido

Baseline e445627 compilado desde un archivo Git en una carpeta ignorada, con las mismas dependencias instaladas y herramienta Vite. No se sustituyó el working tree.

| Medida                                             | Antes        | Después               |
| -------------------------------------------------- | ------------ | --------------------- |
| JS de entrada sin comprimir                        | 478791 bytes | 380191 bytes          |
| JS de entrada gzip (node:zlib)                     | 141292 bytes | 117930 bytes          |
| Archivos JS generados                              | 1            | 24, cargados por ruta |
| Dashboard: mediana, 9 lecturas + calentamiento     | 113,90 ms    | 57,37 ms              |
| Dashboard: viajes para las 4 consultas del resumen | 4            | 1 batch               |

El dashboard se midió sobre una empresa sintética con dos pedidos en el mismo Worker local; se comprobó igualdad de la respuesta. Es una comparación pequeña, sensible al entorno, no una prueba de carga ni una promesa de mejora porcentual en producción. Los bytes gzip se calcularon de la misma manera en ambas versiones; pueden diferir de la estimación del empaquetador. Datos reproducibles de esta ejecución: validation-2026-11-04.json.

## Archivos y migraciones

- Backend: server/auth.ts, config.ts, public-protection.ts, catalog.ts, fulfillment.ts, index.ts, lib.ts, management.ts, privacy.ts, maintenance.ts, recovery.ts, types.ts y db/schema.ts.
- Frontend: rutas App, AuthPages, Landing (planes), DashboardLayout, ShipmentsPage, OperationsPages, PublicForm, FulfillmentCalendar, FormCatalogPages, AdminPage, UsersPage, SettingsPage, LegalPage, PrivacyPage, TurnstileChallenge, componentes y utilidades api/accessibility/plans; estilos acotados.
- Operación: wrangler.jsonc, scripts/recovery.mjs, scripts/browser-check.mjs y .dev.vars.example.
- Pruebas: tests/api.test.mjs, config.test.mjs y operations.test.mjs; se conservan las anteriores de calendario/migración.
- Documentación: README, ARCHITECTURE, SECURITY, DEPLOYMENT, OPERATIONS, RECOVERY y borradores legal/TERMS, PRIVACY y DPA.
- 0005_hardening.sql: columnas/snapshots históricos, nonce único, índice de agencias y ledger de recuperación de cupo con guardas/triggers.
- 0006_operations.sql: aprobación de retención por empresa, ejecuciones de mantenimiento y solicitudes de privacidad.

Ambas migraciones son aditivas y se aplicaron solo a bases locales (aisladas de pruebas y desarrollo respaldado). Los SQL anteriores no se modificaron.

## Configuraciones externas y decisiones pendientes

1. Configurar y validar EMAIL_API_URL/TOKEN/FROM de un proveedor HTTPS autorizado. Probar entrega, remitente, expiración, reenvío y recuperación; no se han comprado servicios ni enviado correos reales.
2. Configurar Turnstile del sitio autorizado y validar hostname/action shipment. Producción sin protección configurada falla cerrado; HMAC por sí solo no impide bots distribuidos.
3. Completar identidad, RUC, domicilio, contactos y responsabilidades reales. Los documentos son borradores sujetos a revisión peruana; se contrastó el artículo 34 del DS 016-2024-JUS con el texto oficial del Congreso: https://www3.congreso.gob.pe/Docs/DGP/DIDP/files/ds_016-2024-jus.pdf . No se certifica cumplimiento.
4. Definir y aprobar plazos para pedidos, auditoría, expedientes y copias; mantener RETENTION_MODE=dry-run hasta la aprobación operativa y de cada empresa. Cambiar el plazo por ajustes generales revoca la aprobación anterior.
5. Revisar el freno técnico inicial de devoluciones de spam (10 % del cupo mensual, mínimo uno), siete días y estado Recibido. No cambia límites comerciales ni devuelve cupo al borrar ordinariamente.
6. Aprobar recursos Cloudflare/staging, respaldo cifrado, responsables, objetivos RPO/RTO y ensayo remoto D1/R2. Las herramientas locales no prueban recuperación de la cuenta remota. Restauración productiva requiere autorización específica.
7. Verificar directorios reales autorizados para reemplazar DEMO. No hay API oficial de transportistas, pagos ni seguimiento oficial.

Los falsos positivos de IP compartida y el abuso distribuido requieren observación y ajuste con tráfico legítimo. No se han hecho ataques de carga o pruebas sobre producción. Las operaciones sensibles siguen sujetas a autorización y controles de servidor.

## GitHub y trazabilidad

Repositorio privado validado: https://github.com/MauricioGalindo123/rutanova-saas . Rama develop, sin force push. El código y la documentación se confirman por fases, separados del commit del mapa. El cierre de publicación se comprueba comparando HEAD y el SHA remoto; los hashes finales se entregan en la respuesta de cierre. Los recursos de producción no forman parte de esta publicación.

Commits de implementación:

| Commit  | Alcance                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------ |
| e445627 | Preservación independiente de la landing y mapa aprobados del usuario.                                 |
| 8484664 | Seguridad, verificación de correo, lotes, catálogo, privacidad, mantenimiento, recuperación y pruebas. |
| d12a161 | Flujos de interfaz, accesibilidad, planes dinámicos y carga por rutas; navegador.                      |

Este informe y las guías operativas se guardan en un commit de documentación posterior.
