# Resultado de preparación de producción — 18/11/2026

## Estado real

Rama `develop`; base revisada `29135a036bd25a4250927a022917551dfb83277c`. Los cambios descritos se han implementado y comprobado localmente. No se han creado recursos, importado datos, cargado secretos, aplicado migraciones ni desplegado en Cloudflare durante esta preparación. Tampoco se ha efectuado un push de esta entrega todavía.

El inventario remoto de lectura confirmó acceso con el perfil `rutanova` a la cuenta `43eac60afc061c365125e19982232791` y subdominio `rutanova-saas`. Sólo aparecen `rutanova-public`, `rutanova-demo` y la D1 `rutanova-demo-db`. No existen `rutanova-app` ni `rutanova-prod-db`. Facturación devuelve 403; el propietario confirmó nuevamente Workers Free. La URL propuesta de producción **todavía no está activa**.

## Cambios terminados

- Configuración, entrada y assets independientes de producción. Cierre previo a servir SPA/API si faltan aprobaciones, claves o identidad de la D1. No se depende de Basic Auth para la futura beta. CSP, no-index, no-store y rechazo de orígenes/rutas inesperados.
- Alta sólo por allowlist privada. Se conserva Better Auth, verificación de correo obligatoria, recuperación y revocación de sesiones. Turnstile exige hostname y acción específica para registro y envío. Se conserva el límite persistente de correo de producción (80 intentos/día), además de límites por destinatario y cuenta.
- Pilotos gratuitos con funciones y límites existentes de Empresa: 3.000 registros mensuales y 10 usuarios. Propuesta inicial de 14 días, máximo de renovación 90 días desde hoy. Renovación/suspensión por superadmin verificado, CAS contra carreras, motivo y auditoría. Los pagos siguen bloqueados; planes y precios guardados no cambian.
- Delivery nacional existente conservado. Desactivar/reactivar distritos conserva identificadores, ubigeos y tarifas. Sólo zonas habilitadas son públicas y válidas en backend. La tarifa plana es interna; no se muestra al comprador. Historial `null`, cero e importes previos permanece intacto. Lima43 y Callao7 se mantienen separados.
- Logos limitados a 2 MiB por objeto mediante D1 propia, sin R2. La configuración productiva incompleta o mezclada falla cerrada. El endpoint sigue autorizando la empresa propietaria y la publicación del logo usa CAS.
- Importación histórica productiva preparada sobre el importador existente. Exige D1 con propósito correcto, superadmin realmente verificado, preview/revisión/digest y el hash del Excel original. Revalida contexto/actor atómicamente antes de escribir. No utiliza Tracking.
- Adaptadores de correo Resend y Brevo. Por decisión del propietario se prepara Brevo Free. Aún no hay credencial/remitente productivos ni prueba de entrega real.
- Avisos de producción separados de los borradores MVP; el build productivo excluye los tres Markdown históricos. Borradores internos y checklist con fuentes oficiales, sin publicar datos legales ficticios.

## Catálogo histórico

Ensayo offline sobre el Excel original, sin modificar el archivo ni consultar APIs:

| Resultado                                      | Cantidad |
| ---------------------------------------------- | -------: |
| Registros conservados                          |      760 |
| Shalom                                         |      565 |
| Marvisur                                       |      195 |
| Candidatas estructurales                       |      676 |
| Restricciones estructurales                    |       84 |
| Columnas originales preservadas                |       47 |
| Seleccionables en producción durante el ensayo |        0 |

Las 760 permanecen inactivas históricas, con origen y metadatos; la candidatura estructural no se presenta como permiso o verificación operativa. El ensayo comprobó IDs estables, reimportación sin duplicados, integridad y revocación de permisos durante el lote. En Cloudflare producción hay **cero agencias importadas**, porque la nueva D1 todavía no se ha creado. No confundir con el catálogo del staging antiguo.

## Pruebas y límites de la evidencia

- Suite Node completa: **357 aprobadas, 0 fallos, 0 omitidas**, incluidas 57 integraciones del Worker real con D1 local.
- Se añadieron después tres regresiones: gate/CSP, remitente y portabilidad Windows/Linux del manifiesto SQL. Las 28 pruebas de producción aprobaron juntas tras esa corrección. El árbol actual tiene **360 pruebas verificadas**; el próximo CI debe ejecutar nuevamente todas juntas sobre el commit publicado.
- Runtime productivo compilado real y SQLite independiente: dos negocios sintéticos, verificación y recuperación con tokens reales del código y proveedores interceptados, cookies Secure, funciones de Empresa a precio cero, delivery con costo oculto, aislamiento, vencimiento y bloqueo de pagos. Los mensajes no salieron a Internet y Turnstile se simuló en este ensayo.
- Cinco builds: aplicación, staging, landing, demo y producción; typecheck y empaquetados `--dry-run` aprobados. Se repitió el build final de producción con Brevo seleccionado. Ningún comando de build publica recursos.
- Diez recorridos existentes de navegador aprobados: general, logística, Turnstile simulado, delivery sin importes, CSV, logística directa sintética, formulario simplificado, cobertura nacional, operaciones y Excel.
- Recorrido visual adicional de beta: seis grupos de comprobaciones, 84 solicitudes API simuladas, escritorio y móvil de 360 px; renovación/suspensión, permisos y ausencia de acciones de pago. Cinco capturas locales en `test-results/production-beta/`.
- Ensayo de las quince migraciones en una base nueva, copia/restauración SQLite, integridad/FK, conservación de historia sintética y precios. Esto no es un respaldo remoto de la futura D1.
- Revisión de fuentes y coincidencia de secretos nuevos sin imprimir valores. Los archivos privados, bases, capturas y artefactos están excluidos de Git. El escaneo es evidencia complementaria; no certifica ausencia absoluta de vulnerabilidades.

No se han realizado HTTPS, correo ni Turnstile reales de `rutanova-app`: el Worker aún no existe. El CI de esta entrega aún no existe mientras no se autorice su push. El CI aprobado de `29135a0` es evidencia anterior, no de estos cambios.

## Migraciones y recuperación

Se preparan `0001`–`0015` en `migrations-production` con manifiesto SHA-256 de la representación Git LF. La nueva regresión comprueba CRLF de Windows y LF de Linux; cambiar instrucciones SQL sigue invalidando el manifiesto. `0001` y `0003`–`0013` conservan el SQL original. `0002` sólo referencia planes/transportistas y omite los datos DEMO. `0014` fija el propósito de la nueva D1. `0015` agrega pilotos y un trigger que bloquea nuevas solicitudes si el piloto no está vigente, incluso ante carreras.

`0004` reconstruye la tabla de envíos conservando datos; `0011` incorpora triggers y recordatorios. Sólo se aplicarían inicialmente a una D1 nueva, con respaldo previo restaurado y autorización específica. Cron y trabajo automático de recordatorios siguen apagados.

Recuperación: mantener la aplicación cerrada ante fallos; después del primer release conservar el identificador de su versión. Priorizar recuperación del Worker compatible con el esquema. No restaurar D1 automáticamente ni perder escrituras posteriores; cualquier recuperación de datos requiere nueva aprobación, respaldo del estado presente y destino exacto.

## Orden remoto pendiente

1. Autorizar y publicar el commit seguro en `develop`, sin force; esperar CI del mismo hash. El workflow comprueba código y no despliega.
2. Revalidar inventario/Free y autorizar **sólo crear D1 vacía** `rutanova-prod-db` en la cuenta exclusiva. Obtener UUID real y actualizar únicamente el binding productivo.
3. Autorizar por separado las quince migraciones sobre ese UUID; antes exportar y restaurar un respaldo fresco de la D1 nueva. Verificar ledger, propósito, FK, planes y ausencia de cuentas/pedidos.
4. Autorizar despliegue cerrado del SaaS real `rutanova-app`, con `dist-production`, la nueva D1 y sin otros recursos. Verificar HTTPS del mantenimiento y endpoints bloqueados. Esta fase puede completarse aunque todavía falten correo y avisos.
5. Completar remitente Brevo, widget Turnstile exclusivo y datos/avisos legales. Cargar sólo secretos propios mediante autorización específica. Probar correos reales únicamente a direcciones autorizadas. No reusar claves de otro ambiente.
6. Autorizar prueba técnica con allowlist limitada al operador y direcciones de prueba aprobadas; verificar registro, activación, recuperación, Turnstile real y aislamiento en HTTPS. Registrar/verificar al operador mediante correo normal; aprobar aparte su rol superadmin. No copiar ni falsear su verificación.
7. Autorizar la importación histórica del Excel a la D1 productiva usando el actor verificado y respaldo fresco. Puede ejecutarse mediante herramienta de mantenimiento controlada, sin exponer ni habilitar globalmente el flag de importación en el Worker público. Mantener bloqueados los 760 para exhibición comercial hasta acreditar derechos.
8. Aprobar apertura a las empresas concretas de la beta después de las verificaciones, observabilidad y requisitos legales. No cobrar, activar cron, R2 ni Tracking. Delivery podrá funcionar independientemente de los permisos pendientes del catálogo.

La observabilidad inicial permanece deshabilitada para evitar logs crudos con URLs/tokens. Antes de abrir datos reales se debe revisar y autorizar logs estructurados, sin logs de invocación, trazas ni exportaciones externas. Cloudflare incluye actualmente cuota de Workers Logs en Free y anuncia un cambio de precios el 1 de diciembre de 2026; se revisará el plan aplicable entonces, sin contratar automáticamente. [Documentación y precios oficiales](https://developers.cloudflare.com/workers/observability/logs/workers-logs/).

Pasos personales y archivos privados: `docs/PRODUCTION_OWNER_STEPS_2026-11-18.md`. Procedimiento detallado: `docs/PRODUCTION_DEPLOY_RUNBOOK_2026-11-18.md`. La identidad/domicilio, aprobación legal, remitente y claves de Turnstile siguen pendientes. No se han modificado remotamente M&M, landing, demo ni staging.
