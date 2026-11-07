# RutaNova — consulta directa y preparación del secreto

Fecha: 06/11/2026, America/Lima. Estado actualizado: carga del secreto autorizada y completada en una versión no desplegada; integración directa y publicación todavía pendientes. No hay consultas nuevas a Tracking Perú en esta fase.

## Alcance preparado para autorización

- Worker único: rutanova-staging.
- Cuenta: 55dfd9d16af8272ce9a973331b648c83.
- D1 de referencia: rutanova-staging-db, 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1; sin operaciones SQL en esta preparación.
- Secreto único: TRACKING_PERU_API_KEY, leído únicamente desde .dev.vars.staging ignorado por Git.
- Acción propuesta: crear una versión del Worker con el secreto cifrado, sin desplegarla ni dirigirle tráfico.
- Sin cambios a Turnstile, Resend, gate HTTP, registros empresariales, R2 o recursos de M&M.
- LOGISTICS_CATALOG_CACHE_APPROVED continúa false y LOGISTICS_LICENSE_REFERENCE vacío.

La preparación reproducible se ejecuta con npm run staging:tracking:prepare. Solo valida archivos y destino, y muestra el plan sin valores privados. No incluye una opción de carga ni hace llamadas de red.

Comando remoto propuesto para después de autorización expresa:

    node --use-system-ca node_modules/wrangler/bin/wrangler.js versions secret put TRACKING_PERU_API_KEY --config wrangler.staging.json --name rutanova-staging

El valor entrará mediante prompt oculto o stdin de un proceso, sin argumentos ni archivos temporales. No ejecutar secret put convencional: despliega inmediatamente. La variante versions secret put crea una versión sin publicarla, según [Cloudflare](https://developers.cloudflare.com/workers/configuration/secrets/). Se comprobó también en el código instalado de Wrangler: usa prompt isSecret o stdin y no llama a versions deploy.

Antes de ejecutar la carga autorizada se verificará remotamente que el Worker existe, la cuenta es la indicada y qué versión recibe tráfico y cuál es la última versión cargada que servirá como base. Si esa última versión no coincide con la versión prevista/revisada, se detiene la carga para revisar su alcance. La operación copia la última versión cargada del mismo Worker; no publica el código local ni aplica migraciones. Después se verificará el nombre del secreto en la versión nueva y que el despliegue activo permanezca idéntico. Si el Worker falta, falla la autenticación o cambia el destino, se detiene la operación. No crear sustitutos ni desplegar por conveniencia.

## Consulta directa: conclusión técnica

El cliente actual puede pedir páginas pequeñas desde el backend, con X-API-Key exclusivamente en servidor. No hace falta reconstruirlo ni sincronizar el catálogo completo.

Sin embargo, sustituir el listado por un proxy no completa el registro:

1. server/fulfillment.ts, validateAgency, exige una agencia D1 y comprueba transportista y ubicación.
2. migrations/0004_fulfillment.sql conserva FK y triggers que exigen agencia activa, transportista y ubicación compatibles.
3. migrations/0005_hardening.sql construye los snapshots históricos desde agencies.
4. server/catalog.ts obtiene los filtros geográficos y los transportistas productivos desde D1. Los filtros de una sola página remota no equivalen a la cobertura del catálogo completo.

Camino mínimo recomendado: lectura paginada desde backend y guardar únicamente la agencia finalmente seleccionada como referencia operativa del pedido, con su ID externo estable y snapshot. No importa el catálogo completo ni activa startCatalogSync o advanceCatalogSync. Sigue siendo almacenamiento y debe quedar cubierto por el permiso. Una selección deberá validarse nuevamente en servidor, ligada al negocio y al transportista habilitado; no confiar en un nombre, dirección o ID enviado libremente por el navegador.

Si se exige cero registros persistentes de agencias, se necesita otro modelo de referencia externa y migración específica. No se harán cambios de FK, se eliminarán históricos ni se alterará el flujo aprobado sin revisar ese alcance.

Los filtros carrier, page y per_page están documentados en el [OpenAPI](https://tracking-peru.com/openapi.json). La documentación muestra ubigeo pero reconoce que la tabla exhaustiva de filtros está incompleta. Confirmar con el proveedor los filtros de búsqueda, departamento, provincia y localidad antes de sustituir las facetas actuales. No invocar parámetros o endpoints internos por suposición.

## Condiciones y datos autorizados

Los [términos vigentes](https://tracking-peru.com/terms), efectivos desde 17/09/2026, admiten uso dentro de la operación o producto y prohíben revender/redistribuir el catálogo presentándolo como propio. Interpretación: una consulta directa para un selector es compatible en principio con la integración de producto, pero no se considera confirmada la exhibición multiempresa ni la retención operativa solo por disponer de una key. La consulta directa reduce almacenamiento; no elimina las condiciones del proveedor y de los couriers.

Se reutiliza la evidencia autenticada anterior: 566 agencias Shalom y 195 Marvisur reportadas; muestras de cinco. No se volvieron a pedir esos conteos ni se conservaron filas reales. La guía vigente de consumo está en [TRACKING_PERU_PROBE_2026-11-06.md](TRACKING_PERU_PROBE_2026-11-06.md).

Solicitud precisa que debe enviar el propietario a hola@tracking-peru.com (no fue enviada automáticamente):

> RutaNova es un SaaS multiempresa. Queremos consultar páginas de agencias desde nuestro backend y permitir que compradores seleccionen una, sin ofrecer descargas ni copiar el catálogo completo. ¿Confirman ese uso comercial y exhibición con atribución? ¿Podemos guardar únicamente ID, nombre y dirección de la agencia elegida dentro del pedido y sus respaldos/históricos? ¿Qué plazo y condiciones de conservación corresponden? ¿Qué filtros documentados admiten para departamento, provincia, localidad y búsqueda? Para Shalom, ¿la ausencia de services.pickup significa desconocido y cómo confirman las oficinas que permiten recoger? ¿El plan Gratuito admite este ensayo y qué condiciones/cuotas se comparten entre empresas?

La sincronización persistente permanece desactivada hasta permiso escrito específico. No se utilizará una autorización de consulta directa para inventar un permiso de copia masiva.

## Shalom y capacidad de recojo

La muestra anterior tiene cinco distritos ausentes y cinco capacidades de recojo desconocidas. No demuestra que ninguna agencia real de Shalom permita recoger, ni que todas lo impidan. No se hicieron consultas adicionales, seguimiento de paquetes o llamadas al courier.

El contrato expone services.pickup booleano. Ahora los listados públicos, transportistas disponibles en modo productivo y validación directa de pedidos exigen pickup booleano true para filas external_provider=tracking-peru. false o campo ausente quedan fuera de selección; siguen disponibles en el catálogo privado. active=true no equivale a recojo confirmado ni verificación física. No se cambió esa normalización histórica ni se inventaron distritos.

Esta guarda es una corrección local preparada, no está publicada en el Worker vigente. Un futuro modo directo debe aplicar el mismo criterio tanto al listado como a la validación final. Incluso pickup=true se describe como declaración del proveedor, no como auditoría física independiente. Si no hay evidencia suficiente para Shalom, la demo real continuará con Marvisur y Shalom quedará pendiente; el caso positivo sintético no se utilizará como prueba de agencias reales.

## Presupuesto propuesto para demo

La documentación publica 1.000 consultas mensuales y 30 por minuto para el plan Gratuito. El saldo actual no se consultó: no se asume que queden 997 ni que toda la cuota esté libre.

Propuesta, todavía no implementada como proxy público:

- Tope global de 20 intentos/minuto, compartido entre negocios, además de límites por IP y negocio.
- Presupuesto separado de hasta 50 intentos para la demo, únicamente tras confirmar saldo disponible. Sin actualización automática del plan.
- Sin precarga del catálogo, escaneo de todas las páginas, polling, descubrimiento repetido ni consultas en cada pulsación. Buscar al confirmar y reutilizar en memoria de la misma sesión la página ya recibida, sujeto al permiso correspondiente.
- Un recorrido controlado de ambos transportistas puede presupuestar dos páginas y dos validaciones finales: cuatro consultas por persona si no cambia páginas ni se reintenta. Diez personas equivaldrían a 40; reservar diez para incidencias dentro del presupuesto propuesto. Es una estimación de diseño, no consumo medido ni garantía del proveedor.
- Contadores/leases atómicos globales de cuota en D1 pueden almacenar solo metadatos de uso, sin catálogo. Deben contemplar concurrencia y cuota compartida; no basta memoria del Worker.
- Ante 429, agotamiento o indisponibilidad: detener consultas, conservar los datos escritos en el formulario y explicar la falta de disponibilidad. Sin reintentos automáticos que agoten el cupo ni fallback a agencias DEMO.
- Como la cuota podría usarse fuera de RutaNova, los contadores locales no certifican el saldo total de la cuenta; revisar el panel antes de cada ronda autorizada.

## Pruebas preparadas

- Reejecutar las 122 existentes y los casos nuevos de secreto/eligibilidad.
- Backend Worker/D1 local: excluir recojo desconocido y falso incluso con active=1; rechazar POST por ID; conservar pedido histórico; aceptar distrito vacío solo cuando corresponde a la agencia; rechazar transportista alterado.
- Formulario real en navegador con respuestas interceptadas y datos ficticios explícitos: Shalom sin distrito y pickup=true únicamente artificial para probar el flujo, Marvisur con distrito y pickup=true; ambos en escritorio y móvil. Selección, calendario, hora de corte, confirmación y payload coherentes. No se prueba ni se afirma una integración directa real con ese fixture.
- Preparación del secreto: rechazar otra cuenta, Worker, UUID D1, R2, gate desactivado, archivo privado versionado, clave ausente, alias VITE y sincronización activa.
- Los fallos HTTP/429 y ausencia de key ya tienen pruebas sin respuesta privada ni reintentos ilimitados.

## Secuencia exacta para demo real

1. Completado: carga cifrada autorizada en la versión NO desplegada 0b838b59-af03-4ca1-b999-44444c5d0236 de rutanova-staging. Este paso no habilita agencias.
2. Obtener la respuesta escrita sobre consulta directa, exhibición y retención de la agencia elegida, y confirmar recojo Shalom y filtros. No presupone permiso para importar el catálogo.
3. Aprobar el alcance mínimo del modo directo con referencia operativa de la agencia seleccionada, control global de cuota y ausencia de copia masiva; implementarlo y probarlo localmente. El proxy aún no existe y no se declara terminado.
4. Revisar los cambios locales pendientes frente al Worker actual, con respaldo y destino D1 exacto. La migración 0009 está pendiente en staging; no ejecutar el bootstrap de una base vacía. Cualquier SQL remoto o nueva migración requiere autorización correspondiente.
5. Revisar secretos/Git, ejecutar las comprobaciones y autorizar por separado la actualización protegida del Worker. No abrir registros empresariales ni quitar Basic Auth.
6. Con saldo confirmado y presupuesto acotado, efectuar una selección real autorizada, registrar solo datos sintéticos de comprador y verificar pedido, aislamiento, fecha/corte, resumen, idempotencia y bloqueo de agencias sin recojo. No crear guías de transporte ni mandar correos a terceros.
7. Registrar consumo y resultados. La demo será completa cuando ambos transportistas tengan evidencia suficiente y el registro HTTPS haya sido verificado; si Shalom sigue sin confirmación, informar claramente esa limitación.

## Resultado final de comprobación local

126/126 pruebas aprobadas: las 122 anteriores y cuatro nuevas; cero fallos y cero omitidas. Compilaciones normal/staging dry-run y TypeScript correctos. Formulario de Shalom y Marvisur aprobado en escritorio y móvil (cuatro combinaciones) con fixtures; sin consultas reales. Escaneo de ocho valores privados sin coincidencias en archivos versionables ni paquetes generados. Revisión estática de guardas SQL y preparación del secreto sin bloqueos nuevos.

Durante la preparación hubo dos fallos en los casos nuevos: la prueba unitaria contaba una fila DEMO preexistente y la prueba de navegador de Marvisur leía el distrito antes de terminar la actualización asíncrona. Se acotó el fixture y se esperó el valor esperado; ambas correcciones quedaron comprobadas. No hay fallos pendientes ni se modificó la interfaz para resolverlos.

## Carga autorizada completada

El propietario autorizó únicamente cargar TRACKING_PERU_API_KEY sin despliegue. Se ejecutó una sola operación versions secret put, con el valor enviado por stdin y logs sanitizados. Se creó 0b838b59-af03-4ca1-b999-44444c5d0236 y se verificó el binding secret_text. El despliegue 25bd221d-0dec-4f59-9f5d-292d0ca519fc continúa enviando 100 % del tráfico a a36b2546-ccf2-4401-8d2c-ab5c12f95ac4. La versión nueva no recibe tráfico y la clave no está activa en el Worker servido.

Código, handlers, bindings no secretos y nombres/tipos de los secretos anteriores se conservaron. Los valores cifrados anteriores no se leyeron; la operación fue un merge-patch de una sola clave. Sin SQL, llamadas Tracking Perú, pagos o cambios a M&M. HTTPS mantiene 401 anónimo y 200 con el gate privado, ambos no-store.

La comparación estricta inicial del runtime detectó un campo nuevo: assets.html_handling=auto-trailing-slash, ausente en la versión anterior. Se verificó por lectura que era la única diferencia y que corresponde al [valor predeterminado documentado de Cloudflare](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/). Al comparar la configuración efectiva, el runtime es equivalente. Se conserva la evidencia inicial y la resolución, sin ocultar esa normalización ni efectuar otra carga.

Se revisaron nueve archivos de log generados en la carpeta privada y no contienen la API Key. Evidencia final: [validation-tracking-secret-upload-2026-11-06.json](validation-tracking-secret-upload-2026-11-06.json). No se reejecutaron pruebas de aplicación: no hubo cambios de código desde las 126 aprobadas; la comprobación correspondiente fue del secreto, metadatos, tráfico y HTTPS.
