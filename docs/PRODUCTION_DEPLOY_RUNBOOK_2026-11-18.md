# RutaNova: producción independiente y beta gratuita controlada

Preparación local del 18/11/2026, America/Lima. Este documento no autoriza operaciones remotas ni confirma un despliegue. La URL sólo será activa después de publicar el Worker y comprobar HTTPS. No se utilizará la demo como aplicación comercial.

## Destino único permitido

| Elemento                     | Destino                                                                     |
| ---------------------------- | --------------------------------------------------------------------------- |
| Perfil local de credenciales | `rutanova`, sin sustituir otros perfiles                                    |
| Cuenta                       | `43eac60afc061c365125e19982232791`                                          |
| Worker                       | `rutanova-app`                                                              |
| Origen previsto              | `https://rutanova-app.rutanova-saas.workers.dev`                            |
| D1                           | `rutanova-prod-db`, UUID pendiente de creación autorizada                   |
| Binding                      | `DB`, nunca `DEMO_DB` ni una D1 de otro entorno                             |
| Archivos estáticos           | `ASSETS` desde `dist-production`, con el Worker primero en todas las rutas  |
| Configuración local          | `wrangler.production.json`, inicialmente sin publicación y en modo `locked` |
| Migraciones                  | `migrations-production`, secuencia exclusiva de producción                  |

No modificar `rutanova-public`, `rutanova-demo`, `rutanova-staging`, sus bases o secretos, ni M&M. No importar cuentas, pedidos, sesiones o respaldos de esos entornos. Los límites y el uso de Free se comparten con otros recursos de la cuenta exclusiva: comprobar el uso real antes de autorizar un nuevo recurso. Costo objetivo USD 0 dentro de Free; no se afirma haber consultado facturación ni se autoriza contratar o hacer Upgrade.

## Trabajo local verificable

Ejecutar desde `C:\BD\RutaNova-SaaS\rutanova-saas`:

```powershell
node scripts/production-check.mjs
node --test tests/production-config.test.mjs
```

Son operaciones locales, sin Wrangler remoto ni lectura de secretos. El inspector valida destino, aislamiento, cierre inicial, ausencia de recursos adicionales, manifiesto de SQL y un ensayo SQLite en memoria. Las pruebas incluyen una restauración de respaldo sintético, historia de pedidos y conservación de cuotas. No equivalen a un respaldo real de D1 ni a una prueba HTTPS de producción.

Después ejecutar la batería de aplicación, typecheck, builds y navegador correspondiente al commit final; conservar el resultado de CI de ese mismo commit. No sustituir el CI por un resultado anterior ni omitir la compilación de landing/demo porque compartan utilidades.

## Esquema de producción sin datos de otros entornos

`0001` y `0003`–`0013` conservan los bytes y todas las restricciones del SQL versionado existente. `SOURCE_MANIFEST.json` registra los hashes del origen y destino; cualquier diferencia debe revisarse antes de aplicar.

- `0002_reference_seed.sql` conserva los tres planes y sus precios/límites. Sólo siembra Shalom y Marvisur como referencias: cero agencias, ubicaciones ficticias, usuarios, pagos o pedidos.
- `0004` reconstruye internamente `shipments`: copia a la nueva tabla y reemplaza la anterior. No es correcto describir todas las migraciones como puramente aditivas; el ensayo comprueba conservación de historia/consumo y FK. Sólo se aplicarán inicialmente en la D1 nueva y verificada.
- `0008` conserva los nombres técnicos históricos `staging_logo_objects`/`staging_logo_chunks`. Son tablas nuevas vacías en producción, no una copia del staging. El adaptador de producción debe optar por `PRODUCTION_LOGO_STORAGE=d1` y comprobar el propósito de la D1; no habilitarlo usando flags `STAGING_*`.
- `0010` crea tablas vacías de la integración antigua, pero no una aprobación, credencial o consulta de Tracking. El modo permanece apagado y no se usarán sus APIs.
- `0011` añade recordatorios y sus triggers; el barrido de pedidos es vacío en una base nueva. Cron y recordatorios automáticos permanecen desactivados.
- `0014_production_meta.sql` identifica la base con `rutanova-production-v1`; el runtime debe fallar cerrado si falta o no coincide.
- `0015_free_beta_pilots.sql` crea un ledger de pilotos gratuitos separado de los pagos. El piloto puede usar las funciones existentes de Empresa sin cambiar su precio ni crear un pago ficticio. Por defecto son 14 días, con política runtime de 1–90; las concesiones requieren controles y auditoría de plataforma.

El esquema conserva el default histórico de `enabled_carriers` por compatibilidad. El alta debe guardar explícitamente sólo los transportistas realmente disponibles; no habilitar Olva mediante un default que todavía lo mencione.

## Autorización A: crear sólo la D1 independiente

Antes de solicitarla, comprobar por lectura, usando credenciales del perfil `rutanova` en memoria:

1. Acceso a la cuenta exacta, subdominio `rutanova-saas`, plan y cuotas actuales.
2. Inventario de Workers y D1. Si ya existe `rutanova-prod-db` o un recurso con la misma finalidad, no crear otro ni reutilizarlo sin comprobar propósito, UUID y autorización.
3. Ausencia de servicios de pago requeridos. Logos pequeños de la beta pueden usar el adaptador D1 existente adaptado a producción; no crear R2 automáticamente. Revisar almacenamiento y lecturas/escrituras de logos antes de aumentar la beta.

Presentar cuenta, nombre, alcance vacío, costo objetivo condicionado a Free y recursos excluidos. Sólo tras aprobación crear `rutanova-prod-db`; guardar UUID/recibo y actualizar únicamente el binding de producción. El UUID cero es un placeholder y nunca debe llegar al release.

## Autorización B: migraciones sobre el UUID real

Presentar el UUID real, manifiesto de las quince migraciones, ensayo de restauración y efectos de `0004`/`0011`/`0015`. No asumir que aprobar la creación de D1 aprueba migrarla.

Antes de escribir, exportar un respaldo privado fresco de esa D1 —aunque esté vacía— y restaurarlo localmente; registrar hash, propósito cuando exista, ledger, integridad, FK y conteos. Sólo ejecutar desde el helper controlado que pinne la cuenta y el UUID. Comandos subyacentes que deberá revisar el operador, no ejecutados por este documento:

```powershell
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 migrations list rutanova-prod-db --remote --config wrangler.production.json
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 export rutanova-prod-db --remote --config wrangler.production.json --output <RUTA_PRIVADA_VERIFICADA>
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 migrations apply rutanova-prod-db --remote --config wrangler.production.json
```

Los comandos no seleccionan por sí solos un perfil nombrado. El helper debe obtener la credencial correcta sin imprimirla y fijar el Account ID; no ejecutar `auth token --json` con salida visible ni activar/desactivar perfiles ajenos. Después verificar ledger completo, `production_meta`, integridad/FK, planes exactos, transportistas y cero datos personales/pedidos. Crear un respaldo posterior, restaurarlo y guardar los resultados. No activar cron durante esta operación.

## Autorización C: importación técnica histórica

Fuente: Excel maestro existente del propietario. Reutilizar parser/importador y hash ya revisados. Preparar el lote y ensayo local sobre el esquema productivo, sin copiar la D1 del staging.

La revisión estructural previa identifica 760 registros (565 Shalom, 195 Marvisur), con 676 candidatas y 84 restantes. Estos números no acreditan vigencia o licencia. La importación técnica no exige visitar cada agencia individualmente. Presentar el lote exacto, actor de plataforma, ID estable, política de duplicados, respaldo y conteos esperados antes de pedir aprobación.

Con derechos públicos pendientes, conservar los 760 como históricos con fuente/fecha/estado y bloquear la selección pública. Preservar las 84 exclusiones; las 676 candidatas no se convierten en verificadas ni autorizadas automáticamente. No activar `STAGING_EXCEL_CATALOG`, inventar referencias de licencia ni utilizar Tracking. La validación del backend deberá bloquear también IDs manipulados. La beta puede operar con delivery mientras se resuelven los derechos de exhibición del catálogo.

Verificar importación idempotente, IDs, conteos por transportista, revisión, ausencia de duplicados, FK y cero cambios a pedidos históricos. Autorización de importación no equivale a abrir el catálogo comercial.

## Secretos, correo y Turnstile independientes

La plantilla sin credenciales está en `docs/production-env.example`. Preparar un archivo privado fuera de Git, con ACL restringida, y claves nuevas. No usar `.dev.vars.staging` o `.env.demo.private` como archivo fuente de producción; no leer, imprimir ni copiar sus valores. No usar variables `VITE_*` para credenciales.

Crear un widget Turnstile específico para `rutanova-app.rutanova-saas.workers.dev`, con autorización para ese recurso; guardar claves localmente y luego como Worker Secrets sólo después de aprobar su carga. `BETTER_AUTH_SECRET`, credencial de correo y allowlist backend deben ser exclusivos de producción. No conceder roles a usuarios copiados de staging.

`rutanovasaas@gmail.com` es contacto, no un remitente transaccional automáticamente válido. No usar `onboarding@resend.dev` con terceros ni desactivar verificación de correo. Antes de abrir beta se requiere remitente autorizado, entrega real, enlaces HTTPS del origen nuevo, recuperación y límites comprobados. Las pruebas reales se enviarán únicamente a direcciones aprobadas por el propietario. Los proveedores/dominos/costos se revisan antes de contratar; esta guía no crea una cuenta ni envía correo.

## Autorización D: desplegar únicamente el Worker comercial

Presentar commit/CI exactos, configuración de release, cuenta/UUID verificados, secretos presentes sin valores, modos `locked`/`beta`, respaldo restaurado y límites/costos. El config de preparación mantiene `workers_dev=false`; producir una configuración de release separada y revisada con el UUID autorizado. No publicar directamente una plantilla con placeholders.

La publicación puede comenzar cerrada si faltan correo o requisitos legales. Debe tratarse del SaaS real con guardas, no de una nueva simulación; no afirmar que acepta empresas o datos reales hasta aprobar la apertura.

Tras aprobación, ejecutar el deploy sólo con `server/production-entry.ts`, `ASSETS` y `DB`. No adjuntar un archivo de secretos de otro entorno. Mantener desactivados R2, Tracking, cron, pagos y otros servicios. Observabilidad inicial sin logs crudos de invocación; revisar por separado logs estructurados sin correo/documentos, cookies, tokens o URLs de recuperación.

Comprobar por HTTPS raíz/rutas válidas, APIs no autorizadas, rutas privadas, modo efectivo, headers y coincidencia de artefactos; contrastar versiones de landing/demo y no cambiar staging/M&M. Probar el recorrido completo con dos negocios ficticios independientes y correos expresamente autorizados, conservando la separación de datos. No declarar reales las pruebas locales/emuladas ni mandar correo a terceros por conveniencia.

## Apertura de beta y recuperación

Abrir `PRODUCTION_RELEASE_MODE=beta` sólo cuando correo, Turnstile real, allowlist, avisos aprobados y sus datos reales, aislamiento, prueba de recuperación y autorizaciones estén completos. La allowlist `PRODUCTION_BETA_EMAILS` pertenece al backend; no debe publicarse en vars del frontend. `PRODUCTION_LEGAL_VERSION` debe identificar un texto aprobado, nunca un placeholder. Los pagos siguen deshabilitados hasta la formalización y nueva autorización.

Registrar un inventario posterior, backup/restauración, CI, versión activa, pruebas y pendientes. Primero recuperar sólo el Worker a su versión anterior verificada si la comprobación falla y el esquema es compatible. No restaurar ni truncar D1 automáticamente: una restauración puede perder registros posteriores y requiere autorización específica, destino exacto, respaldo del estado actual y evaluación. En el primer despliegue, si no hay versión anterior, mantener cerrado el acceso y corregir antes de abrir; no sustituir demo/landing como recuperación.

Para el futuro dominio, conservar D1 y los datos; cambiar orígenes/cookies/CORS/Turnstile/enlaces de correo en una ventana planificada con pruebas y aprobación. No comprar un dominio ni interpretar que alguno pertenece ya al propietario.
