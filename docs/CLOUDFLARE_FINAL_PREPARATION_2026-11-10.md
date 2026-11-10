# Preparación final de Cloudflare y catálogo — 10/11/2026

Implementación local y revisión de lectura. **No se desplegó ningún Worker, no se aplicaron migraciones remotas ni se publicó el catálogo real.** No se modificaron recursos de M&M Barber Supply ni el staging administrativo antiguo.

## Landing: destino corregido, sin despliegue

| Elemento                                     | Configuración preparada                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| Cuenta exclusiva indicada por el propietario | `43eac60afc061c365125e19982232791`                                                      |
| Subdominio indicado                          | `rutanova-saas.workers.dev`                                                             |
| Worker previsto                              | `rutanova-public`                                                                       |
| Origen previsto                              | `https://rutanova-public.rutanova-saas.workers.dev`                                     |
| Entrada                                      | `server/public-entry.ts`                                                                |
| Bindings                                     | Sólo `ASSETS`, sin D1/R2/KV/servicios/secretos                                          |
| Superficie permitida                         | Landing, documentos legales informativos, assets locales y GET/HEAD de planes estáticos |
| Login, registro, formularios y APIs privadas | 404, sin fallback SPA ni Basic Auth en la landing                                       |
| Estado de publicación                        | No autorizado; `readyToDeploy=false`                                                    |

Se corrigieron `wrangler.landing.json`, el origen canónico del Worker y el verificador. Éste también rechaza un `CLOUDFLARE_ACCOUNT_ID` de entorno distinto. El build público rechaza referencias a la cuenta anterior en HTML, CSS, JavaScript y SVG. Se conservaron las referencias históricas y las pruebas negativas del destino anterior: no son destinos operativos. La demo sigue deshabilitada y sin cuenta/D1/origen asignados; no apunta a M&M.

**Limitación comprobada:** Wrangler está autenticado para la cuenta antigua, pero no enumera la nueva. Las consultas de subdominio, inventario y suscripción de `43eac60afc061c365125e19982232791` devolvieron **403**. Por tanto, la configuración coincide con los datos proporcionados, pero **no se certificaron remotamente el subdominio, disponibilidad del nombre ni plan Free de esa cuenta**. No se supone que el Worker esté vacío o que no exista.

La landing conserva colores, planes, mapa y componentes aprobados. No abre altas empresariales ni formularios comerciales. Sus CTA mantienen el WhatsApp comercial del operador. Los documentos legales aún se identifican como borradores; la identidad y canales legales del operador requieren revisión antes del uso comercial.

## Formulario simplificado

Ya implementado en `f57e6c8`, se verificó sin reconstruirlo ni cambiar su diseño en esta entrega. Conserva marca y logo del negocio, nombre y WhatsApp con +51, documento/RUC opcional desplegable, tarjetas de métodos habilitados, buscador de agencias con sugerencias y filtros secundarios, calendario único y corte por negocio. Delivery mantiene cobertura/dirección y costo pendiente sin precios públicos. La confirmación conserva código, resumen, acción manual de WhatsApp y nuevo envío.

Las pruebas cubren móvil 360/390/430 y escritorio, estados de carga/vacío/error, datos conservados tras 503, idempotencia, teclado y tacto, ausencia de distrito sin inventarlo y separación de WhatsApp comercial/negocio. En modo directo el filtro sólo opera sobre la página cargada y la paginación es explícita; escribir no consulta Tracking Perú. Las capturas y comparación están en [el informe del formulario](PUBLIC_FORM_SIMPLIFICATION_2026-11-10.md).

## Catálogo local conservado

La SQLite de cuarentena se abrió sólo en modo lectura y se comparó su SHA-256 antes/después: no cambió. `quick_check=ok`; cero violaciones FK.

| Estado                               | Shalom | Marvisur | Total |
| ------------------------------------ | -----: | -------: | ----: |
| Registros reales en cuarentena local |    565 |      195 |   760 |
| Candidatas estructurales del archivo |    499 |      177 |   676 |
| Activas                              |      0 |        0 |     0 |
| Con referencia de licencia           |      0 |        0 |     0 |
| Pendientes de verificación           |    565 |      195 |   760 |

Se conservan los IDs, metadatos e integración de `bd5983d`. Los cuatro Marvisur observados (`marvisur_9`, `marvisur_18`, `marvisur_25`, `marvisur_198`) continúan bloqueados; no se resolvieron por suposición. Las 56 no publicadas, las publicadas sin selección sugerida y las observadas no se habilitan por tener dirección/coordenadas.

**Hallazgo operativo:** el adaptador Excel puede derivar `verificada` de los indicadores de la fuente. Si más adelante se añaden permisos y se reimporta el libro original sin cuarentena, sus 676 candidatas podrían resultar elegibles. Eso no acredita una revisión independiente. Hoy no se publican porque cuarentena fuerza `active=0`, verificación pendiente y licencia NULL, y faltan los permisos. No se cambió ningún flag para eludirlo.

### Activación selectiva futura

1. Conseguir permiso escrito de almacenamiento, exhibición y uso comercial por transportista; registrar alcance, referencia verdadera y vigencia. No inventar licencias ni usar permisos de Tracking Perú para justificar otra fuente.
2. Verificar individualmente vigencia, dirección, identidad y **recojo** de cada agencia. Conservar evidencia por ID; una localidad/destino no basta. Recojo desconocido de Shalom permanece no seleccionable.
3. Preparar **un subconjunto curado** con esos IDs y todos los metadatos/restricciones, no el Excel original como lote general de activación. No usar `is_demo=1`. Los registros observados requieren corrección documentada de la fuente y revisión explícita; el CSV legado no borra sus exclusiones.
4. Ensayar el mismo subconjunto con fixtures locales, preview de superadmin, referencias de permiso reales y recuento activo esperado. Revisar digest/revisión; confirmar exactamente ese lote. No configurar grants generales para probar sobre el catálogo completo.
5. Conservar las otras agencias inactivas y las referencias de pedidos: un CSV parcial **no borra ni desactiva automáticamente las ausentes**. No renumerar ni borrar agencias relacionadas con pedidos.
6. Habilitar sólo los transportistas del negocio autorizado y comprobar listado, selección y POST en servidor. Requiere autorización separada para cargar datos reales a Cloudflare, aunque sea un lote pequeño.

Tracking Perú real, sincronización, caché persistente y conservación de selecciones siguen sin habilitar. No se consumieron consultas de Tracking Perú en esta tarea. Importar desde Excel/CSV no requiere API Key.

## Staging antiguo: lectura actual y respaldo

Destino verificado por lectura: cuenta `55dfd9d16af8272ce9a973331b648c83`, Worker `rutanova-staging`, D1 `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`. Este destino **no se cambió** a la cuenta nueva.

- Ledger remoto: 0001–0008; pendientes revisadas: 0009–0012.
- Integridad remota correcta y cero violaciones FK; 3 agencias DEMO, **0 agencias reales**.
- Versión activa `a36b2546-ccf2-4401-8d2c-ab5c12f95ac4`, al 100%; sin despliegue nuevo.
- Gate HTTP y restricción del operador activos; logos en D1, retención dry-run, caché logística desactivada, sin modo directo real ni cron; cero bindings R2.
- Se verificaron presencia y tipo cifrado de secretos esenciales, no sus valores. No se enviaron correos de activación/recuperación reales; esas funciones se comprobaron con la suite local.
- Cuatro GET HTTPS sin credenciales a `/`, `/login`, `/api/me` y `/api/shipments` devolvieron401, Basic Auth y caché privada/no-store. No se abrieron formularios.
- Exportación nueva y de lectura de la D1 exclusiva: respaldo SQL privado de 30.347 bytes, SHA-256 `959ceb7347f2379ba9654bb8073353e340e1c2b7f3a28ea8302f77773346e386`. Coincide con el respaldo anterior; no se expuso su contenido.
- Se restauró ese respaldo en una SQLite local nueva y se ensayaron 0009→0012. Todos los valores previos se conservaron, `quick_check=ok` y FK=0. No se restauró ni migró ninguna D1 remota.

El respaldo y sus bases de ensayo están únicamente en `.local-backups/cloudflare-final-20261110/`, excluidos de Git. Un cambio futuro requiere un respaldo recién tomado, no asumir que esta copia permanece actual. [Exportación oficial D1](https://developers.cloudflare.com/d1/wrangler-commands/) y [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) complementan el procedimiento; no se ejecutó restauración remota.

## Revisión de migraciones

- **0009:** estructura CSV, verificación/procedencia/licencias y control de importación; sin importar agencias ni otorgar licencias.
- **0010:** presupuesto y metadatos de consultas directas; no habilita Tracking ni ejecuta consultas reales.
- **0011:** estructura de operaciones, avisos e históricos; sí hace backfill de pedidos abiertos en `reminder_refresh` y crea triggers. No debe describirse como libre de escrituras; no habilita cron ni envía avisos externos.
- **0012:** metadatos y flags del Excel; no activa el catálogo por sí misma.

Las cuatro son aditivas, sin DROP, borrados masivos ni reconstrucción de tablas. **No son idempotentes para replay:** repetir ALTER falla. Las pruebas comprueban conservación histórica, null/0 y rollback del replay. El plan local imprime hashes y exige concordancia entre ledger, esquema y lista pendiente.

## Plan exacto, aún sin autorización de ejecución

### Publicar primero sólo la landing

1. Desde `C:\BD\RutaNova-SaaS\rutanova-saas`, el propietario debe ejecutar `node --use-system-ca node_modules/wrangler/bin/wrangler.js login` y autorizar usando la cuenta exclusiva. Después comprobar `whoami --json`; no compartir tokens ni contraseñas. Repetir la lectura y detenerse si la cuenta nueva sigue ausente o hay403.
2. Verificar en esa cuenta subdominio `rutanova-saas`, inventario del Worker `rutanova-public`, plan Free y uso/cuotas. No sobrescribir un Worker existente sin revisión. La documentación de [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) indica 100.000 solicitudes/día y 10ms de CPU por invocación; esto no prueba el plan contratado de la cuenta nueva. No pulsar Upgrade, activar R2 ni aceptar pagos.
3. Revisar información legal y ejecutar `npm.cmd run build:landing` y `npm.cmd run landing:check`; revisar cuenta/origen, bundle sin SaaS ni secretos y mapa idéntico. Esos comandos son locales y no publican.
4. Solicitar autorización **específica de creación/despliegue** del Worker público en la cuenta nueva y con sólo ASSETS. Sólo después se puede ejecutar Wrangler deploy con `--config wrangler.landing.json`. No usar configuración staging/general ni migrar D1 para esta landing.
5. Comprobar desde HTTPS landing/legal/assets/planes y404 en login/registro/formularios/APIs privadas; sin cookies ni Basic Auth. No abrir formularios comerciales como parte de este paso.

### Actualizar después el sistema protegido

**Decisión pendiente de destino:** el staging existente sigue en la cuenta antigua y comparte sus cuotas. Para independencia de consumo con M&M se recomienda preparar posteriormente otro staging protegido en la cuenta exclusiva; requiere autorización de recursos, D1/UUID propios, origen y widget Turnstile dedicados. No se asignan UUID ni se copian secretos por suposición. No existe una transferencia automática entre cuentas.

Si se autoriza expresamente actualizar el staging **existente**, el procedimiento preparado es:

1. Reconfirmar la cuenta antigua, Worker y UUID exactos arriba, plan/cuotas y aceptación del consumo compartido. Si se elige la cuenta exclusiva nueva, **detener este plan y preparar otro destino**, sin modificar `wrangler.staging.json` por reemplazo masivo.
2. Leer versión activa, esquema/columnas, ledger y listado pendiente. Deben concordar exactamente con 0001–0008 aplicadas y únicamente 0009,0010,0011,0012 pendientes; comparar sus hashes con `npm.cmd run staging:direct:migration-plan`. Detenerse ante diferencias.
3. Tomar nuevo respaldo privado de la D1 exacta y ensayar restore+upgrade local; revisar integridad, FK, recuentos e históricos. Presentar manifiesto y backup al propietario sin exponer registros.
4. Obtener autorización específica de las cuatro migraciones y el UUID. Sólo entonces usar `node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 migrations apply rutanova-staging-db --remote --config wrangler.staging.json`, en una consola con la cuenta antigua fijada y verificada. No ejecutar ahora. **No usar `staging:migrate --apply/--verify`**, que corresponde al bootstrap de ocho migraciones/base vacía; no repetir0001–0008 ni aplicar archivos sueltos sin reconciliar ledger.
5. Verificar ledger12, columnas/índices/triggers, `quick_check`, FK, registros históricos y flags inactivos; no importar las 760 agencias reales. Ante error, detener; no reintentar todo el esquema.
6. Con autorización separada de despliegue/tráfico, publicar sólo el Worker protegido del destino aprobado. Conservar gate total, allowlist del correo, Turnstile y secretos existentes, R2/cron/Tracking apagados y retención dry-run. La versión de código requiere0012; no desplegarla sobre esquema0008.
7. Comprobar HTTPS con datos sintéticos: acceso anónimo denegado, autenticación/activación/recuperación, dos empresas aisladas, Shalom/Marvisur sintéticos, delivery sin precios, calendario/corte, reintento único, Kanban/QR/Excel y Turnstile real. Resend de prueba sólo al Gmail autorizado; no correo a terceros.
8. Rollback de aplicación: volver a la versión anterior conservando esquema aditivo, tras verificar compatibilidad. No hay down destructivo automático. Toda restauración remota/Time Travel necesita revisión y autorización propias.

## Pruebas y auditoría

- **266 pruebas Node aprobadas**, cero fallos y omisiones; incluye3 regresiones nuevas para cuenta/origen anterior y contaminación de assets públicos.
- **9 suites de navegador aprobadas** en la corrida completa secuencial, más las2 aisladas de landing y demo. Auth, permisos, tenants, spam/rate limiting, Turnstile, fechas, idempotencia, CSV/XLSX, referencias históricas, Kanban, PDF/QR y Excel conservan sus comprobaciones. Sin consultas reales de Tracking Perú, pagos o mensajes a terceros.
- Builds app/staging (dry-run), landing y demo aprobados; mapa idéntico y ausencia de errores JavaScript/CSP en la landing aislada. No se alteró el formulario existente.
- Primera corrida de navegador: fallo de espera de5s del Kanban (esperaba2 tarjetas y observó0 durante navegación) con otros procesos de prueba simultáneos. La repetición completa secuencial pasó sin modificar código ni aserciones del Kanban. La causa exacta no está confirmada; se conserva el fallo como evidencia y posible inestabilidad del ensayo.
- Auditoría estática acotada: sin bypass actual de cuarentena; se documentó el riesgo de activar candidatas estructurales mediante reimportación futura no curada.
- `npm audit` completado con los certificados confiables del sistema: cero vulnerabilidades conocidas; no se instalaron ni actualizaron dependencias.
- Archivos privados ignorados, escaneo de fuentes/bundles y revisión de índice/historial antes del push, sin imprimir secretos. No se suben Excel real, SQLite, SQL de respaldo ni capturas privadas.
- Evidencia sanitizada: [CLOUDFLARE_FINAL_VALIDATION_2026-11-10.json](CLOUDFLARE_FINAL_VALIDATION_2026-11-10.json). Logs y resultados privados en .local-backups/cloudflare-final-20261110/.

GitHub Actions de `f57e6c8bcdbc4d2099ab111b0807610bee1b42b7`: **success**, [run42871703058](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/42871703058). Se amplió CI para construir también landing y demo de forma local, además de app/staging dry-run y tests. El resultado del nuevo commit publicado se verificará al cierre y se comunicará con su URL; este dato no se infiere del éxito del commit anterior.

La revisión de seguridad fue estática y con pruebas controladas: no constituye una prueba de penetración ilimitada ni certifica permisos comerciales. La integridad del catálogo, referencias históricas, roles y aislamiento se verifican con fixtures; no se crearon empresas reales en el staging remoto.

## Autorizaciones y requisitos pendientes

- Acceso de Wrangler a la cuenta nueva y confirmación de plan/subdominio/inventario; actualmente403.
- Revisión de identidad/información legal y autorización de publicar la landing aislada.
- Decidir destino del futuro staging protegido y autorizar por separado recursos, migraciones, secretos y despliegue. El staging antiguo permanece intacto.
- Permisos de reutilización, verificación por agencia y aprobación de un lote curado antes de cualquier carga real remota. No activar permisos generales para reimportar automáticamente el Excel original.
- Verificación positiva de Turnstile en la URL HTTPS aprobada y móvil físico. Los tests locales del widget usan respuestas sintéticas.
- Medir un lote pequeño antes de cualquier importación mayor: que760 filas funcionen localmente no certifica que quepan en los10ms de CPU de Workers Free. No activar Paid para resolverlo sin informar costos y pedir aprobación.
- R2, cron, Tracking Perú real, suscripciones/pagos, restauraciones remotas y formularios comerciales siguen fuera de la autorización actual.
