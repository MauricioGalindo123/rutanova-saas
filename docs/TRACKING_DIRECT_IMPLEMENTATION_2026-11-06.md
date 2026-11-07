# RutaNova — modo directo implementado localmente

Fecha: 06/11/2026, America/Lima. El staging activo y la versión no desplegada con el secreto no se modificaron durante esta etapa. No se hicieron consultas autenticadas reales a Tracking Perú.

## Comportamiento implementado

El modo directo reutiliza TrackingPeruClient y los endpoints existentes del formulario. TRACKING_DIRECT_MODE queda apagado si falta o vale off. synthetic utiliza respuestas ficticias internas y se rechaza en producción; live requiere configuración privada de permisos y saldo antes de cualquier HTTP. No hay fallback de live a agencias DEMO.

La consulta obtiene una sola página de hasta 20 agencias con carrier, page y per_page documentados. No recorre el catálogo ni genera una tabla de agencias al consultar. Shalom con pickup desconocido o false queda fuera de selección; pickup=true se trata como declaración del proveedor, no auditoría física independiente. Se conserva el distrito vacío cuando el origen no lo informa.

La búsqueda y los filtros geográficos del selector directo se aplican únicamente a la página recibida. Se indica ese alcance y que el total bruto del proveedor puede incluir oficinas pendientes/no aptas para recojo. No se deduce cobertura nacional a partir de esa página ni se envían filtros no documentados al proveedor. Escribir o cambiar un filtro local no solicita otra página. Cambiar transportista, página o pulsar actualización sí puede consumir un intento.

El modo directo se limita a Shalom y Marvisur. Delivery y otros transportistas conservan su flujo existente. Se mantuvieron diseño, mapa, RUC opcional, fechas, hora de corte y delivery sin importes públicos.

## Presupuesto y saldo

El propietario confirmó el 06/11/2026: plan Free, 1.000 disponibles de 1.000, 0 usadas, clave activa y 0 errores recientes. Autorizó un máximo de 50 solicitudes para las pruebas. Esta es evidencia del panel aportada por el propietario, no una lectura autenticada nueva del agente ni una reserva realizada en Tracking Perú.

No se informó hora exacta. Para una configuración posterior dentro del mismo día puede utilizarse conservadoramente 2026-11-06T00:00:00-05:00, identificándolo como inicio del día informado y no como hora real de consulta. La validación exige una confirmación de menos de 24 horas. Si se activa otro día, confirmar el saldo de nuevo.

La autorización del presupuesto no autoriza almacenamiento comercial ni publicación. El modo real permanece apagado. Los tres HTTP 200 observados en la fase anterior y la estimación de consumo derivada de la documentación no se reemplazan por una afirmación de conciliación: el panel ahora informa 0. El proveedor deberá aclarar si hay desfase o reglas específicas de contabilización; no se presupone la causa.

El control implementado usa D1 solo para metadatos: un presupuesto global inicial e inmutable, ledger de intentos y gate compartido entre empresas. El máximo es min(50, saldo confirmado). Reservar antes de HTTP evita carreras; un error posterior también consume un intento del presupuesto local, de forma conservadora. No hay endpoint de reset, devolución ni rotación de ID para eludirlo. Cambiar aprobación requiere revisión del operador. Además se aplica una ventana móvil de 20 intentos/minuto y cooldown global ante 429.

El saldo es una confirmación inicial, no un saldo en vivo: otras aplicaciones podrían usar la misma cuenta. No se invocó ningún endpoint de saldo no documentado; el OpenAPI consultado no publica uno. No se puede certificar saldo restante mediante un header de límite por minuto.

## Caché

Por defecto no se cachean páginas. Solo una política privada con cache.approved=true, referencia documental y TTL permite una caché transitoria de hasta 60 segundos, limitada en memoria a 20 páginas por instancia. No es una copia D1 del catálogo ni un control global de cuota. Los contadores persistentes siguen siendo la protección compartida entre instancias. Se vuelven a comprobar permisos/saldo antes de reutilizar una página; revocar el permiso impide servirla. No se cachean tickets de selección, datos de compradores ni respuestas con errores.

## Selección y referencia histórica

Cada opción elegible recibe un ticket HMAC ligado a empresa, cliente, modo, transportista, ID externo, huella de datos y vencimiento de cinco minutos. El cliente no puede inventar o reutilizarlo para otra empresa/IP. Al registrar, el backend valida el ticket y vuelve a consultar únicamente el detalle de la agencia elegida, reservando otro intento. Si cambian sus datos o el recojo deja de estar confirmado, solicita nueva selección.

La conservación se autoriza independientemente de la exhibición. Sin retentionApproved y una referencia documental, live rechaza el registro antes de pedir el detalle y no almacena agencias. synthetic solo puede guardar oficinas DEMO locales. La página completa nunca se persiste.

Cuando haya permiso real, se preparó la conservación de una sola fila operativa por agencia seleccionada, con ID determinista separado del catálogo masivo y procedencia tracking-peru-direct. La ubicación, upsert y pedido se ejecutan juntos en un batch transaccional. Los snapshots históricos existentes se reutilizan; un cambio posterior no sustituye el nombre/dirección del pedido anterior. Esas filas no se convierten en un catálogo público alternativo al apagar el modo directo. El alta/edición genérica de agencias no puede modificarlas.

La clave de idempotencia y hash del pedido excluyen el ticket renovable: un reintento del mismo pedido devuelve su confirmación sin crear otra fila ni volver a consultar al proveedor. Un destino, ubicación o cuerpo distinto conserva las comprobaciones existentes. No se quitaron FK ni triggers para conseguir que el flujo pase.

## Errores y estado del operador

Las respuestas al navegador contienen códigos estables y mensajes útiles, nunca cuerpo privado del proveedor o API Key. Se manejan clave/permiso ausente, 401/403, 429, timeout/red, paginación inválida, presupuesto agotado, saldo vencido y selección manipulada/cambiada. No hay reintentos automáticos al proveedor. El formulario conserva la información escrita y ofrece actualización manual de agencias para renovar una selección.

GET /api/admin/logistics/direct está reservado al superadministrador y expone modo, flags y contadores globales, sin claves ni referencias documentales privadas. El panel visual existente no se rediseñó.

## Configuración que sigue pendiente

TRACKING_DIRECT_MODE=off en la plantilla. TRACKING_DIRECT_AUTHORIZATION debe guardarse solo como configuración privada del backend. El preflight de staging rechaza incluirla en vars públicas del repositorio. No se guardó ningún permiso ficticio en archivos privados del propietario ni se activó live.

La política real requiere:

- displayApproved y displayReference: permiso real de consulta/exhibición multiempresa.
- retentionApproved y retentionReference: permiso real de conservar la agencia elegida y snapshots del pedido, si se desea permitir registrar.
- balance: ID de la prueba, saldo confirmado, fecha/hora o criterio conservador documentado y referencia a la comprobación del propietario; máximo local 50.
- cache: completamente omitido hasta que haya permiso específico, con referencia y TTL autorizado de hasta 60 segundos.

El presupuesto confirmado está registrado localmente sin la API Key. La política no sustituye un acuerdo del proveedor; completar referencias solo después de recibir evidencia real. No se envió ningún correo al proveedor en nombre del propietario.

## Decisiones que dependen de Tracking Perú

1. Exhibición del catálogo mediante consultas directas en formularios de varias empresas y atribución exigida.
2. Conservación del ID/nombre/dirección de la agencia elegida en pedidos, respaldos e históricos, y sus plazos.
3. Si permite caché transitoria, su TTL y reglas de retirada; de lo contrario se mantiene sin caché.
4. Qué oficinas de Shalom permiten recojo y cómo publica esa capacidad. Hasta entonces, desconocido no es seleccionable.
5. Qué filtros geográficos y de búsqueda admite oficialmente; hasta confirmarlo, el filtro es explícitamente de la página actual.
6. Cómo conciliar el saldo mostrado en el panel con consultas de agencias y qué límites comparte la cuenta Free.

## Plan exacto de actualización segura

El comando npm run staging:direct:migration-plan solo revisa el destino local y calcula SHA-256; no ejecuta Wrangler ni SQL remoto. La última evidencia del staging tenía ocho migraciones aplicadas: debe revalidarse antes de intervenir.

1. Confirmar permisos, saldo fresco y alcance de la demo. Mantener LOGISTICS_CATALOG_CACHE_APPROVED=false y referencia de copia masiva vacía.
2. Revisar todos los cambios locales y secretos, ejecutar comprobaciones y preparar el código seguro para revisión. No basta desplegar la versión anterior que solo recibió la clave: no contiene este modo directo.
3. Con autorización de operaciones remotas, verificar cuenta 55dfd9d16af8272ce9a973331b648c83, Worker rutanova-staging, inventario D1 y UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1. Confirmar esquema con PRAGMA table_info(agencies), tablas existentes, quick_check y foreign_key_check; informar solo metadatos/conteos.
4. Crear respaldo privado de esa D1 y comprobar su integridad. No escribir respaldos o claves en Git.
5. Revisar SHA de 0009_csv_catalog.sql y 0010_tracking_direct.sql. La primera añade metadatos de agencias y auditoría CSV; la segunda añade únicamente presupuesto/gate/ledger. No eliminan tablas ni pedidos. Si el esquema está parcialmente actualizado, detenerse y revisar, sin repetir ALTER TABLE.
6. Aplicar cada archivo pendiente explícitamente y por separado a esa D1, tras aprobación. No utilizar el bootstrap antiguo de base vacía ni migrations apply sin revisar el historial real: la aplicación previa pudo no usar el ledger de Wrangler. Repetir comprobaciones de integridad y comparar conteos existentes.
7. Preparar una nueva versión con código actualizado, gate, correo restringido y secretos existentes preservados. La carga de nuevas políticas/flags y el despliegue requieren autorización separada. No activar R2, planes pagos, rutas públicas o registros de terceros. La API Key ya cargada debe conservarse al crear la versión de código.
8. Autorizar promoción solo de la versión revisada. Verificar primero que consultas anónimas sigan bloqueadas. Probar con comprador sintético y agencias reales únicamente cuando los permisos y el presupuesto lo permitan.
9. Conciliar intentos locales/consumo del proveedor y resultados. Si hace falta volver atrás, restaurar la versión anterior del Worker y conservar las adiciones de esquema; no ejecutar una reversión destructiva automática ni restaurar sobre otra base/proyecto.

La demo real completa sigue dependiendo de esos permisos y de la prueba HTTPS autorizada; el resultado sintético no se declara integración comercial verificada.

## Evidencia de pruebas

145/145 pruebas aprobadas, cero fallos y cero omitidas: las 126 anteriores y 19 casos nuevos. Dos compilaciones normal/staging en dry-run y TypeScript correctos. Seis suites de navegador aprobadas, incluyendo ocho escenarios del selector directo (Shalom, Marvisur, recojo desconocido y 429, cada uno en escritorio y móvil). El ensayo Worker/D1 local comprobó registro, snapshots, aislamiento e idempotencia; los ensayos UI usan respuestas interceptadas explícitas. No se consumieron solicitudes reales del plan Free.

La revisión estática detectó y se corrigió una vía de reasignación privada desde modo sintético a una fila marcada como real: ahora exige igualdad entre modo/is_demo y referencia de retención. Las ediciones ordinarias de estado/notas conservan su flujo y los históricos no se modifican. Durante el desarrollo se corrigieron también la compatibilidad del constructor con Node strip-only y un selector ambiguo de la prueba de navegador; no quedan fallos pendientes.

Se revisaron ocho valores privados, incluida la API Key real, sin coincidencias en archivos versionables ni paquetes generados. El CSS, mapa, calendario compartido y configuración de staging no se alteraron. Evidencia estructurada: [validation-tracking-direct-implementation-2026-11-06.json](validation-tracking-direct-implementation-2026-11-06.json).

Comprobaciones reproducibles desde la carpeta del proyecto: npm test; npm run test:browser:all; npm run staging:direct:migration-plan. Las dos primeras levantan únicamente recursos locales de prueba y la última no ejecuta red. Para habilitar un ensayo manual, usar una D1 local aislada con las diez migraciones, ENVIRONMENT=development y TRACKING_DIRECT_MODE=synthetic; no cambiar esos flags en el staging productivo. Las pruebas Worker generan esa configuración aislada automáticamente en .test-state y finalizan sus propios procesos.
