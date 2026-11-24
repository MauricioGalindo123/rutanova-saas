# Implementación de nuevos requerimientos — 23 de noviembre de 2026

Los cambios descritos están implementados localmente sobre `develop`, base `c617f0a`. **Todavía no están desplegados.** No se modificaron los Workers, los secretos, los permisos ni los datos de producción, staging, demo o M&M durante este trabajo. Las consultas remotas realizadas fueron de lectura/exportación; no se llamó a la API real de Tracking Perú.

## Funcionalidades implementadas

| Área                | Resultado local                                                                                                                                                                                                          | Límite de la entrega                                                                                                                                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Planes              | Nuevas contrataciones: Gratis, 30 pedidos válidos/mes; Pro, S/45 mensual o S/465 anual, sin límite comercial mensual y hasta 10 usuarios con permisos. Funciones avanzadas conservadas.                                  | Empresa conserva suscripciones, períodos y snapshots históricos, incluido el acceso interno del propietario. Los pagos siguen desactivados.                                                                                                            |
| Cuota               | El trigger cuenta una inserción efectiva. Reintentos idempotentes, duplicados ignorados, solicitudes inválidas y edición no añaden cupos. Cancelar/eliminar un pedido válido no devuelve cupo.                           | «Sin enviar» es un formulario sin registrar, no un borrador persistido en D1. No se añadió almacenamiento de formularios incompletos.                                                                                                                  |
| Clientes frecuentes | Consentimiento opcional; permiso de dispositivo mediante cookie HttpOnly/Secure/SameSite Strict, separado por negocio y con vencimiento máximo de 30 días. Preferencias independientes para delivery, Shalom y Marvisur. | Teléfono solo, otro dispositivo u otro negocio no revelan datos. No se recuerdan DNI, notas ni fecha del pedido. En producción el flag permanece preparado en `false`, con contenido legal aprobado y pendiente de publicación/despliegue autorizados. |
| Revocación          | El comprador puede olvidar su perfil. Un administrador puede simular y confirmar una purga acotada de perfiles vencidos; el mantenimiento existente reutiliza esa operación.                                             | No se añadió cron. Vencimiento bloquea la lectura; eliminación física requiere ejecutar el mantenimiento autorizado. Pedidos y auditoría se conservan.                                                                                                 |
| WhatsApp            | Modelo corto aprobado con emojis, datos del pedido, destino/modalidad y día programado en Perú. Omite referencia vacía, DNI, importes, códigos y notas administrativas.                                                  | Sólo enlace `wa.me` para envío manual; no hay API ni envío automático.                                                                                                                                                                                 |
| Móvil               | Menú accesible, controles táctiles, tablas contenidas, selector de columna de Kanban, estados ilimitados y edición conservada al redimensionar.                                                                          | Navegador con tamaños emulados; no se acredita prueba en dispositivos físicos ni en Safari real.                                                                                                                                                       |
| Catálogos propios   | Administrador verificado del negocio: CSV, permiso documentado, simulación/digest, confirmación, actualizaciones estables y revocación. Agencias y permisos aislados por empresa.                                        | El archivo no concede derechos por sí mismo. Una declaración debe corresponder a un permiso verdadero. Otros negocios no reciben ese catálogo.                                                                                                         |
| Histórico           | Importador reutilizado, origen productivo correcto, carga completa en cuarentena y publicación masiva separada con permisos reales por transportista.                                                                    | No exige visitas físicas para importar; no afirma operación vigente. Los registros inconsistentes siguen fuera de formularios.                                                                                                                         |

### Seguridad y consultas

La recuperación de preferencias requiere conjuntamente empresa, teléfono y una capacidad aleatoria del dispositivo. La base conserva huellas del permiso y del teléfono; las preferencias siguen siendo datos personales, protegidos por los permisos de la aplicación. No se utilizan enlaces públicos con datos, búsqueda pública por teléfono ni localStorage con información personal.

Las actualizaciones simultáneas de preferencias modifican sólo la modalidad correspondiente. Un olvido concurrente prevalece y no vuelve a emitir la cookie. Los endpoints exigen origen, validación y límites de frecuencia. Las agencias recordadas se vuelven a comprobar contra disponibilidad y permiso actuales antes de sugerirlas.

Se mantienen índices por empresa/permiso de dispositivo, vencimiento de perfiles y ámbito/transportista/ubicación de agencias. El selector pagina resultados y conserva las validaciones del servidor; la proximidad se calcula antes de paginar. No se consulta Tracking Perú al escribir cada teléfono o al visitar un formulario.

## Estado real del Excel y de producción

Archivo original cotejado por SHA-256: `d68dd7a2997b1fc9e1949cb534478e5e57744969b2840d55b444551533a2a887`.

| Catálogo                                        | Shalom | Marvisur | Total |
| ----------------------------------------------- | -----: | -------: | ----: |
| Excel histórico ensayado en memoria             |    565 |      195 |   760 |
| Importado en D1 productiva, lectura remota      |      0 |        0 |     0 |
| Disponible administrativamente en D1 productiva |      0 |        0 |     0 |
| Seleccionable en formularios productivos        |      0 |        0 |     0 |

El ensayo del archivo auténtico conserva las **47 columnas originales**, los identificadores y la clasificación **676 candidatas estructurales / 84 restringidas**. La reimportación no duplica registros. El tamaño añadido en SQLite local, incluidos índices y ledger, fue **3.399.680 bytes**; los metadatos originales ocupan **1.442.799 bytes**. Es una medición local, no facturación ni tamaño D1 remoto garantizado.

La importación técnica y la publicación comercial son operaciones distintas. El importador productivo exige contexto, SHA del original y superadministrador verificado. La cuenta actual tiene administrador de negocio y **no existe un superadministrador verificado**: cualquier bootstrap o procedimiento extraordinario de importación exige autorización concreta, sin elevar roles implícitamente.

Para publicar las candidatas históricas faltan referencias verdaderas de permiso de conservación y exhibición, por transportista/fuente. No basta con cambiar un mensaje, poner un flag o declarar operativa una agencia. Como alternativa, cada negocio puede aportar y autorizar su propio directorio mediante el nuevo importador aislado, sin depender de Tracking Perú.

## Tracking Perú preparado y desactivado

Se reutiliza el módulo existente: paginación, staging de páginas, publicación transaccional, actualización de agencias, bajas sin borrar referencias, snapshots de pedidos y conservación de la última copia autorizada ante una caída. El panel muestra fecha/resultado y errores por transportista.

Se corrigió la llamada a `fetch` nativo de Workers y se comprueba con workerd y respuestas sintéticas. Redirecciones no se siguen con la clave. El presupuesto reserva cada intento antes del HTTP, hasta **50 intentos globales**, compartidos con el modo directo, sin reinicio ni devolución automática; ritmo local máximo de 20/minuto. `quota_exceeded` no se reintenta; errores temporales tienen reintentos limitados y respetan espera. Un nuevo saldo/permiso que no coincide con el presupuesto existente exige revisión, no un reinicio silencioso.

En producción no existe el secreto de Tracking, no está autorizada la caché y el cron permanece vacío. Se consumieron **0 consultas reales** en este trabajo. La actualización semanal es una frecuencia propuesta y validada como intervalo mínimo, **no una tarea automática habilitada**. Cada tanda exige saldo fresco y autorización; la renovación del presupuesto se revisa por separado.

Los términos permiten integrar el servicio en productos, pero restringen la redistribución del catálogo como propio y remiten a las condiciones de los couriers. Falta aclarar por escrito copia persistente, exhibición multiempresa, atribución y conservación de referencias históricas. El Free publicado actualmente ofrece 300 consultas/mes; las claves gratuitas antiguas pueden conservar 1.000 hasta el corte notificado. No se comprobó el saldo actual de esta clave. [Términos del proveedor](https://tracking-peru.com/terms).

Las llamadas preparadas son GET de transportistas/agencias, exclusivamente desde backend y sin datos de pedidos o compradores. El catálogo es una copia sincronizada, no una comprobación instantánea de la oficina. [Documentación oficial](https://tracking-peru.com/docs).

## Cloudflare: lectura real y preparación de Paid

Cuenta exclusiva `43eac60afc061c365125e19982232791`; D1 existente `rutanova-prod-db`, UUID `4fac7878-7ac7-4d63-bda7-37118f4188de`. No se necesitan recursos duplicados.

| Recurso activo comprobado                     | Versión                                | Tráfico |
| --------------------------------------------- | -------------------------------------- | ------: |
| `rutanova-app`, `https://app.rutanova.org.pe` | `64dc1ad1-0248-4f04-ada3-e6bed79e7588` |    100% |
| `rutanova-public`, `https://rutanova.org.pe`  | `71e1f762-0b85-4a6e-9ac3-a06a3bf7a14c` |    100% |

App en `commercial`, registro público y pagos `false`; nueve secretos conservados. D1 tiene **18 migraciones**, un negocio, un usuario y tres pedidos. Las migraciones locales nuevas aún no están aplicadas remotamente. La API de suscripciones responde **403**: no se certifica un plan actual desde esa API; la última confirmación del propietario era Free.

Consumo leído para las 24 horas hasta el 23/11 a las 16:43 UTC: app 789 invocaciones y landing 374, sin errores de ejecución de Worker. Esto no demuestra que todos los HTTP fueran exitosos. Métricas D1 por fecha UTC: 22/11, 7.045 filas leídas y 337 escritas; 23/11 hasta la consulta, 306 y 6. Tamaño remoto leído: 2.646.016 bytes. Las ventanas son distintas y no deben sumarse como una factura o una misma jornada de Lima.

Workers Paid: mínimo **USD5/mes por cuenta**, incluye 10 millones de solicitudes y 30 millones de CPU-ms; excedentes USD0,30/millón y USD0,02/millón respectivamente. Assets estáticos tienen reglas gratuitas propias. Puede haber otros cargos; no se promete un costo máximo de USD5. [Tarifas Workers](https://developers.cloudflare.com/workers/platform/pricing/).

D1 Paid incluye 25.000 millones de filas leídas/mes, 50 millones escritas/mes y 5GB; excedentes USD0,001/millón leído, USD1/millón escrito y USD0,75/GB-mes. Los índices también afectan las escrituras. [Tarifas D1](https://developers.cloudflare.com/d1/platform/pricing/).

**Pasos que realizará el propietario sólo si decide contratar:** seleccionar la cuenta indicada en Cloudflare → Workers & Pages → plan/Upgrade → Workers Paid; revisar importe, excedentes y condiciones antes de confirmar. Después, verificar la misma D1 en Storage & Databases → D1 → Metrics → Row Metrics. Revisar notificaciones de uso y el límite de gasto de Workers disponible en el panel: ese límite puede bloquear invocaciones de otros Workers de esta misma cuenta y no sustituye los límites/facturación de D1. No se activaron alertas, límites ni compras; requieren autorización separada.

No se añadió service worker ni caché offline de sesiones, pedidos, documentos o exportaciones. Puede evaluarse instalación de la web más adelante, limitada al shell y assets, con exclusión de respuestas privadas y revocación de cachés. La aplicación responsive actual no necesita una app nativa para estas mejoras.

## Migraciones y recuperación

| Archivo nuevo                          | Efectos                                                                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0019_two_commercial_plans.sql`        | Flags explícitos de planes, oferta nueva sin Empresa, Pro ilimitado/10 usuarios, cuota AFTER INSERT y retirada del antiguo guard SQL exclusivo de pilotos. Conserva límites técnicos y snapshots. |
| `0020_customer_device_preferences.sql` | Tabla de preferencias/capacidades, aislamiento y vencimiento; no copia clientes existentes ni activa el flag.                                                                                     |
| `0021_tenant_catalogs.sql`             | Permisos/revisión por negocio, ámbito de agencias, ledger de publicación e índices/triggers. Conserva IDs; no importa ni publica agencias.                                                        |

Los archivos originales 0001–0018 y sus hashes no cambiaron. El manifiesto revisado contiene 21 archivos. El respaldo privado restaurado conserva 44 tablas y los datos del negocio; se normaliza el BLOB del logo a los mismos bytes al comparar D1 y SQLite. Se documenta una diferencia en `rate_limits` causada por uso concurrente: no se omite esa tabla del respaldo ni se afirma identidad total de datos volátiles.

El ensayo sobre una copia aislada aplica únicamente 0019–0021: **48 tablas**, integridad `ok`, cero violaciones FK, tres pedidos y sus datos preservados, un usuario, un negocio y las 18 entradas anteriores del ledger intactas. Sólo cambian intencionadamente la definición de los planes y los objetos de esquema previstos. No se restaura ese ensayo sobre producción.

### Orden de actualización propuesto; ninguna fase remota está ejecutada

1. Publicar el commit seguro en `develop` mediante push normal y esperar CI. El workflow sólo prueba y compila.
2. Las diferencias legales fueron aprobadas expresamente durante esta revisión. Los tres textos y sus huellas están integrados localmente como `2026-11-23-commercial-v2`, sin fecha efectiva asignada ni publicación. Autorizar su publicación y la configuración de la versión al desplegar, sin alterar las aceptaciones antiguas.
3. Revalidar cuenta, versiones, nueve secretos, gates y plan; renovar respaldo y restauración local antes de cualquier escritura.
4. Con autorización específica de tráfico, preparar y comprobar una recuperación **nueva y cerrada**, compatible con los secretos/configuración actuales. No forzar rollback a versiones incompatibles ni reutilizar una versión antigua que elimine secretos.
5. Con autorización específica de D1, aplicar sólo 0019–0021 al UUID indicado y verificar ledger, integridad, planes, pedidos y aislamiento. No habilitar importación real ni asignar roles como parte de estas migraciones.
6. Con autorización independiente, subir/verificar la candidata de app actualizada y conservar los nueve secretos por herencia, `assets.html_handling=none`, dominio y bindings. Registro público/pagos/Tracking/cron siguen apagados. Habilitar preferencias sólo con el texto legal correcto aprobado y las pruebas acordadas.
7. Realizar pruebas HTTPS restringidas de autenticación, formularios, cuota, pedidos sintéticos y exportaciones, con autorización de las escrituras necesarias. Publicar la landing de dos planes sólo coordinadamente con la app, con autorización de su tráfico.
8. Importar los 760 históricos únicamente con una autorización distinta y un actor/procedimiento autorizado. Publicación de candidatas requiere permisos de fuente; no se mezcla con la importación técnica.
9. Ante fallo, cambiar sólo a la recuperación cerrada compatible, sin `force` y conservando D1/auditoría. Restaurar D1 productiva o borrar pruebas exige aprobación expresa adicional.

## Verificaciones y evidencia

La suite completa final pasó **478/478**, sin pruebas omitidas ni fallos, con los tres textos v2 aprobados integrados. También pasaron typecheck y las **cinco compilaciones locales**: app, staging, landing, demo y producción; los comandos Wrangler se ejecutaron sólo con `--dry-run`. No se eliminó ninguna prueba: los fixtures de piloto conservan su esquema histórico y la transición comercial se verifica separadamente. Las aserciones de planes y WhatsApp se ajustaron al nuevo comportamiento solicitado. El recibo privado conserva logs y hashes; no se atribuye CI a un commit aún no publicado.

Navegador local: 44 pantallas en anchos 360/390/430/1440, menú/foco/Escape, Kanban y edición al redimensionar, sin errores JS ni overflow de página; autocompletado en 390/1440 con recuperación autorizada, separación de modalidades, fallos/reintentos, cambio de teléfono y olvido. APIs simuladas; no son ensayos productivos ni dispositivos físicos. Capturas sintéticas en `test-results/`, excluidas de Git.

También pasaron los recorridos táctiles locales de Shalom/Marvisur/delivery en los cuatro tamaños, 12 comprobaciones de los tres avisos legales y 12 de coordinación de acceso abierto/cerrado/no disponible. Se interceptaron todos los servicios externos. La comprobación real de producción, separada de estos mocks, devolvió HTTP 200 para login, registro, health y los tres avisos; `/api/legal/documents` confirmó que sigue publicada `2026-11-21-commercial-v1`. Un HTTP 200 de la página de registro no significa que el registro público esté habilitado: su flag sigue en `false`.

CI remoto verificado de la base: [run 44947693771, c617f0a aprobado](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/44947693771). El nuevo commit necesita su propio push y CI. Los respaldos, Excel maestro, perfiles, claves y archivos privados se mantienen fuera de Git y de los artefactos públicos.
