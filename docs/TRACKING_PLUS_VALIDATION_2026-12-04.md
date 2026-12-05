# Validación local de la preparación Tracking Plus

Base: `15935c5`. Rama: `feature/tracking-plus-launch-preparation`. Producción no desplegada ni consultada; no migraciones ni escrituras remotas, cambios de usuarios, compras, DNS, registros públicos o pagos. Ninguna llamada real al API Tracking Perú.

Comprobaciones aprobadas:

- 26 pruebas del núcleo de seguimiento y tres de integración del middleware real: cuotas atómicas, permisos, tokens, HMAC, reenvíos, eventos fuera de orden, movimientos en bloque, privacidad, disponibilidad, errores y conservación del ledger de 50 intentos. Las reservas mensuales usan hora de Lima; una nota manual no sustituye el estado del transportista mientras existe una reserva automática.
- 57 regresiones API del Worker local: autenticación, aislamiento, formularios, cuotas/idempotencia, catálogo, documentos, exportaciones, delivery y staging restringido. El fixture habilita Olva sintético explícitamente; las validaciones de producción/default-OFF se conservan por separado. No se eliminó ninguna aserción.
- Regresiones específicas de Olva, memoria, WhatsApp, Excel, catálogo y cobertura; dos casos workerd de logística directa y el recorrido productivo sintético de dos negocios. No se repitió la suite completa.
- Typecheck y compilación de la aplicación; empaquetado Worker exclusivamente `--dry-run`. No dependencias nuevas.
- Navegador local con respuestas simuladas y tráfico externo bloqueado: página pública en 360/390/430/1440, doce visitas, paginación y enlace inválido; panel móvil de guía, enlace revocable y regenerable, WhatsApp dirigido al cliente y disminución auditada de límites. Cero mensajes reales, consultas externas o desbordamiento horizontal. Capturas y recibos en `test-results/`, excluidos de Git.
- Esquema productivo local de 23 migraciones, manifiesto SHA-256, conservación de datos históricos, integridad/FK y restauración SQLite sintética. Las nuevas 0022–0023 no se aplicaron en Cloudflare.
- Ensayo local de 100 empresas y 10.000 pedidos con lecturas paginadas e índice. Es una medición SQLite acotada, no una garantía de capacidad ni carga sobre producción.

Los precios publicados, los tres avisos aprobados, la landing, las configuraciones de despliegue y las dependencias quedan intactos. Los ajustes legales y S/59 son únicamente propuestas pendientes; la anualidad nueva no está definida.

El commit de esta preparación usa `[skip ci]` para no iniciar cómputo remoto. No se atribuye CI aprobado a esta rama. Antes de fusionar o desplegar será obligatorio autorizar/ejecutar el workflow completo y resolver los bloqueos del [procedimiento de activación](TRACKING_PLUS_PREPARATION.md), incluidos permisos, lifecycle del proveedor y transición controlada del ledger heredado.

Archivos principales: `server/tracking-*`, `shared/tracking.ts`, `shared/carriers.ts`, `server/carrier-policy.ts`, paneles y página `src/*Tracking*.tsx`, `src/tracking.css`, integración de rutas y flujos existentes de Olva; migraciones `0022_olva.sql` y `0023_tracking.sql` en ambos directorios y manifiesto. Los tests y scripts de navegador acompañan esos cambios. El diff del commit proporciona la lista exacta.
