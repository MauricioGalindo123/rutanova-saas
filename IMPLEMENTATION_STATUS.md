# RutaNova — estado de implementación

<!-- current-private-staging:start -->

## Estado vigente — staging privado 05/11/2026

Worker rutanova-staging desplegado con barrera para todos los documentos/assets/API y acceso limitado al operador verificado. Ocho migraciones aplicadas solo a D1 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1. Código b6d6003 en develop privado, CI correcto:102/102 pruebas, builds y tres suites de navegador aprobados. Pruebas HTTPS de autenticación, recuperación, aislamiento multiempresa, mapa y logo2MiB correctas. Sin R2, pagos, cambios de M&M ni catálogo real. Turnstile real positivo pendiente de ensayo en navegador habitual tras fallo en el navegador automatizado.

Ver [estado, acceso y evidencia actuales](docs/PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Las entradas siguientes son una cronología y no sustituyen este estado.
<!-- current-private-staging:end -->

Actualizado: 4 de noviembre de 2026. Proyecto: C:/BD/RutaNova-SaaS/rutanova-saas, rama develop.

- Implementación técnica de los hallazgos A1–A4, M1–M11 y B1–B3 integrada. El informe detallado, clasificación, archivos y dependencias están en docs/IMPLEMENTATION_REPORT.md.
- Cambios aprobados del mapa protegidos en e445627. SHA-256 de la imagen: 4369c90428ca3f3d6f1ce4ad1cb1addfd9a78d1c691d39597d09c045e86308da. CSS y capturas finales del hero de escritorio/móvil idénticos a los originales. No volver a 5af9e17 como referencia visual.
- Copias locales, diff previo, capturas, mediciones y respaldo D1/R2 en .local-backups/, ignorado por Git. No publicar su contenido.
- Migraciones aditivas 0005_hardening.sql y 0006_operations.sql verificadas localmente; respaldo anterior, integridad y relaciones correctas, conteos preexistentes conservados. No se aplicaron migraciones remotas.
- Build final correcto: TypeScript app/server/config, Vite y Worker dry-run. Navegador final correcto; WhatsApp interceptado sin mensajes reales. Resultado final de API se registra en el informe.
- Retención: cron horario, RETENTION_MODE=dry-run por defecto y aprobación explícita por empresa; no activar eliminación real por iniciativa del agente.
- Correo real, Turnstile del dominio, identidad/documentos legales, política de conservación y recuperación remota requieren configuración/decisión externa. No hay servicios pagos contratados ni despliegue productivo.
- Publicación autorizada en GitHub privado develop, por commits y sin force push. La respuesta final informa los hashes y comprobación remota.

## Fase logística y staging — 05/11/2026

Integración backend preparada y bloqueada sin clave/licencia, selección sin distrito obligatorio, promoción central autorizada 51924868826, corte por minuto y configuración exclusiva staging. Ver docs/LOGISTICS_STAGING_REPORT.md, LOGISTICS.md y STAGING_SETUP.md. RUC/login/WhatsApp de tenants y mapa conservados; retención dry-run. No se creó servicio remoto, contrató proveedor ni activó facturación. La clave y permiso de catálogo, correo, Turnstile y validación de sesión/recursos siguen pendientes del propietario.

## Autenticación Cloudflare verificada — 05/11/2026

Wrangler OAuth válido. Se verificaron solo metadatos: existen Worker/D1 mm-barber-supply, sin recursos RutaNova todavía. Se fijó account_id, origen futuro rutanova-staging.tiendamm.workers.dev, workers_dev=false, preview_urls=false, routes=[] y cron vacío. Preflight ahora valida UUID+nombre D1 y no consulta SQL si falla identidad/Worker/secretos. Billing API403: plan y creación de D1 pendientes de confirmación del propietario; R2 y cualquier gasto requieren autorización. Ver docs/CLOUDFLARE_NEXT_STEPS.md. No se modificaron recursos ajenos ni se publicó un Worker.

Decisión posterior explícita del propietario: **solo preparar archivos por ahora**. No crear D1/R2/Worker ni ejecutar migraciones remotas. La verificación de plan/costos se retoma solo cuando el propietario decida continuar con recursos.

## D1 staging vacía autorizada y creada — 05/11/2026

El propietario confirmó Workers Free y autorizó únicamente rutanova-staging-db vacía. Tras comprobar ausencia del nombre, cuenta y límites gratuitos, se creó con UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1 (ENAM). d1 info:0 tablas y0 lecturas/escrituras SQL; no se ejecutó SQL ni migraciones remotas. wrangler.staging.json actualizado con binding DB. D1 M&M conserva UUID/tamaño; Worker, R2 y servicios de pago no se crearon ni activaron. Rutas, previews y cron siguen deshabilitados. Las restricciones anteriores se mantienen salvo esta autorización puntual de D1.

## Turnstile privado y preparación de correo — 05/11/2026

El propietario creó el widget Managed para rutanova-staging.tiendamm.workers.dev y conserva sus claves. Archivo privado .dev.vars.staging preparado (ignorado y fuera del índice Git); comando staging:secrets:check comprueba presencia/formato sin mostrar ni subir valores. No se guardó ningún valor secreto en configuración versionada.

Corregidos el campo oculto predeterminado del SDK que chocaba con el JSON estricto y el caso de retirada de ambas claves en producción. Verificador Siteverify aislado para probar hostname/action, booleano estricto, respuestas inválidas, tokens rechazados y fallos de red sin filtrar datos. Guía docs/TURNSTILE_AND_EMAIL.md con carga futura de Worker Secrets, restricciones de despliegue y configuración Resend Free/dominio remitente. No se crearon/desplegaron recursos, ejecutaron migraciones remotas, contrataron servicios ni enviaron correos. Prueba real de extremo a extremo pendiente de claves y ensayo privado autorizado en su hostname.

Verificación posterior: propietario guardó ambas claves; staging:secrets:check correcto sin valores en salida. Búsqueda de la Secret Key real en 151 archivos versionables/compilados sin coincidencias. 81/81 pruebas locales, navegador escritorio/móvil (SDK/API Turnstile simulados) y build:staging dry-run correctos. No prueba real de Cloudflare ni correo real. Ver docs/validation-turnstile-2026-11-05.json. Los cambios siguen locales, sin publicación del Worker.

## Resend de prueba y staging restringido — 05/11/2026

El propietario confirmó cuenta Resend Free, prueba recibida en su Gmail y uso limitado a onboarding@resend.dev exclusivamente hacia ese correo. No comprar dominio ni publicar todavía. Se prepara STAGING_RESTRICTED=true con STAGING_ALLOWED_EMAIL privado, guardas de registro/auth/sesión/formulario y destinatario de correo; la verificación se mantiene. El comprobador staging:email:check no envía sin --send-test y no imprime valores. Ver docs/RESEND_RESTRICTED_STAGING.md. Estado del envío y regresión se registrarán tras verificarlos; la confirmación inicial del propietario no acredita configuración activa del archivo ni envío desde el backend.

Validación final de Resend: tres variables EMAIL activadas de comentarios sin mostrar valores; allowlist privada presente. 88/88 pruebas y build staging dry-run correctos. Ensayo backend en workerd/D1/R2 locales aislados, con dos envíos reales aceptados por Resend al único correo autorizado. Activación, login posterior, recuperación, token de un solo uso, revocación de sesiones y cambio de contraseña comprobados; cero fallback dev_mail. Instancia cerrada. Confirmación de recepción en Gmail solicitada y pendiente. Evidencia docs/validation-resend-2026-11-05.json. Sin Worker publicado, migraciones remotas, R2 remoto, compra de dominio ni servicios de pago.

El propietario confirmó llegada de ambos mensajes a Gmail. Evidencia de recepción actualizada. El correo de ensayo personal queda completado; el ensayo real en workers.dev y la apertura a terceros continúan pendientes. Revisión concreta en docs/STAGING_READINESS_REVIEW.md. Secret Key y EMAIL_API_TOKEN reales no aparecen en 158 archivos versionables/compilados revisados; sin valores impresos.

## Despliegue privado autorizado — 05/11/2026

Propietario autorizó migraciones D1 y Worker con acceso restringido, publicación segura develop y ningún pago. Plan Workers Free reconfirmado; Resend rotado y clave Sending access verificada al único Gmail. Gate HTTPS para todos los documentos/assets/API preparado, falla cerrado; logos D1 de hasta2MiB en staging preservan R2 normal sin activación. Ocho migraciones remotas exclusivamente en UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1: quick_checkok/FK0, usuarios/empresas/pedidos0 y tres agencias DEMO excluidas en producción. 102/102 pruebas, tres suites navegador y builds correctos. Mapa/RUC/diseño conservados. Worker todavía no desplegado en esta entrada; resultados efectivos posteriores en docs/PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md.

## Propuesta de demo compartible — 05/11/2026

Propietario confirmó acceso a la barrera privada tras separar sus credenciales de la contraseña SaaS. Solicita una demo por invitación sin acceso administrativo. Alcance revisable en docs/SHAREABLE_DEMO_PROPOSAL_2026-11-05.md: Worker y D1 propios, fichas sintéticas e invitaciones temporales; cuenta exclusiva si se exige separar también cuotas de M&M. Propuesta únicamente, sin cambios de código/acceso ni recursos nuevos. Turnstile positivo en navegador habitual continúa pendiente.

## Delivery propio sin precios públicos — 05/11/2026

Corrección implementada y preparada para staging, sin despliegue remoto. Formulario solo con aviso de costo por confirmar; confirmación y WhatsApp con costo pendiente. Tarifas omitidas en respuestas públicas y conservadas en configuración/D1 privada, distinguiendo null,0 e importe. 105/105 pruebas, cuatro suites de navegador y seis escenarios de costo escritorio/móvil aprobados, más builds normal/staging dry-run. Agencia, RUC, calendario, mapa, diseño y seguridad conservados. Detalle en docs/DELIVERY_COST_PRIVACY_2026-11-05.md.

## Catálogo CSV verificable — 05/11/2026

Importador manual preparado sin API Key, permisos documentales por transportista independientes de Tracking Perú, preview/confirmación, transacción/revisión y metadata de fuente/fecha. Migración0009 aditiva solo local. Selección parcial de31 candidatas Marvisur de copia indexada (14 ubicaciones completas), todas pendientes; Shalom0 filas obtenidas y plantilla vacía. CSV reales en catalogs/review ignorados por Git. Sin autorización comercial confirmada, importación remota ni despliegue; M&M intacto. Ver docs/CATALOG_CSV_REPORT_2026-11-05.md y evidencia de pruebas posterior.

Cierre CSV 06/11/2026:117/117 pruebas y cinco suites navegador aprobadas, TypeScript y empaquetado normal/staging dry-run correctos. Sin SQL remoto, importación real ni Worker publicado. Evidencia docs/validation-catalog-csv-2026-11-06.json.

Tracking Perú 06/11/2026: clave local autenticada; tres GET (carriers + cinco agencias por transportista), 566 Shalom y 195 Marvisur reportadas. Sin caché/D1/sincronización, Worker Secret ni despliegue. Permisos D1/exhibición SaaS aún pendientes. Evidencia docs/TRACKING_PERU_PROBE_2026-11-06.md.

Preparación directa Tracking Perú 06/11/2026:126/126 pruebas, cuatro combinaciones de formulario sintético en escritorio/móvil. Recojo Tracking desconocido/falso queda fuera de selección y POST directo. Secreto preparado mediante versión no desplegada; pendiente autorización antes de cargarlo. Proxy directo no implementado: validar permiso de retención de agencia seleccionada y filtros. Cero consultas API y cero cambios Cloudflare en esta fase. Plan docs/TRACKING_DIRECT_STAGING_PLAN_2026-11-06.md.

Carga autorizada de Tracking Perú 06/11/2026: secreto cifrado en versión NO desplegada 0b838b59-af03-4ca1-b999-44444c5d0236. Sigue activa a36b2546-ccf2-4401-8d2c-ab5c12f95ac4 al 100 %. Gate conservado, caché false, licencia vacía, sin SQL ni llamadas al proveedor. Verificación final docs/validation-tracking-secret-upload-2026-11-06.json.

Modo directo local 06/11/2026: implementado cliente existente + paginación20 + filtros de página sin HTTP por tecla + cuota global de 50 intentos y 20 por minuto + caché opt-in + ticket de selección HMAC + registro transaccional de agencia elegida/histórico. Sintético solo local; real apagado y condicionado a permisos. Propietario confirmó Free 1.000/1.000 y autorizó50; fase con 0 llamadas reales. 145/145 pruebas y 6 suites de navegador aprobadas. Migraciones 0009/0010 preparadas, ninguna aplicada remotamente. Plan docs/TRACKING_DIRECT_IMPLEMENTATION_2026-11-06.md.


## Landing pública, demo y seguridad — 07/11/2026

Implementación local aislada y cinco mejoras conservadas. 240/240 pruebas, siete suites de aplicación y recorridos públicos/demo en escritorio/móvil emulado aprobados; builds/dry-runs correctos. Corregidos límites reales XLSX, carrera de logos y controles de autenticación/correo/sesiones. Sin publicación ni SQL remoto; staging conserva protección total, cron apagado y retención dry-run. Facturación devuelve403; confirmar Free y elegir destino/cuenta exclusiva antes de autorización de recursos/tráfico. Informe docs/PUBLIC_SECURITY_IMPLEMENTATION_2026-11-07.md y JSON adjunto.


## Catálogo Excel y cercanía — 10/11/2026

Integración local del Excel del 07/11:760 registros (565 Shalom/195 Marvisur),676 candidatas tras excluir cuatro observadas, todos inactivos en cuarentena sin licencia ficticia. Cotejo de 47 campos×760 y reimportación idempotente. Importador CSV reutilizado; XLSX y nuevo 0012 aditivo, geolocalización opcional/Haversine global con vecinos.257/257 pruebas Node y ocho suites conjuntas de navegador aprobadas; Worker/D1 local con datos sintéticos. Respaldo D1 por lectura del 07/11 y restauración/upgrade 0009–0012 locales aprobados; nada aplicado a remoto ni desplegado. Permisos comerciales, aprobación de migraciones y tráfico siguen pendientes. Informe docs/CATALOG_WORKBOOK_IMPLEMENTATION_2026-11-10.md.
