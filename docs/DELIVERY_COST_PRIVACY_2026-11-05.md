# Delivery propio: costo pendiente de confirmación

Fecha: 05/11/2026. Estado: implementado y probado localmente, preparado para staging; todavía no desplegado.

## Comportamiento

El formulario público de Delivery propio muestra únicamente:

> Costo de delivery por confirmar. El negocio te informará el costo de entrega según tu dirección.

No muestra S/0.00 ni importes, aunque la zona tenga una tarifa interna. Conserva departamento, provincia, distrito, dirección, referencia y calendario de entrega. El comprador no introduce ni acepta un importe.

La confirmación y el resumen de WhatsApp indican:

> Costo del delivery: pendiente de confirmación por el negocio

La modalidad se recuerda junto al código de confirmación para conservar ese aviso al recargar. No se almacena el resumen personal en el navegador. El negocio confirma el costo directamente con el comprador.

## Datos y alcance

- La respuesta de configuración pública omite zones[].feeCents; la confirmación pública de delivery omite deliveryFeeCents, incluidos reintentos. Las vistas y respuestas administrativas conservan las tarifas.
- No se cambió el cálculo ni la persistencia: null es desconocido, 0 es cero explícito y una tarifa configurada sigue siendo su valor interno. Las actualizaciones de zona conservan esa distinción. Un precio enviado por el cliente es rechazado por el esquema estricto.
- Zonas, editor interno y estructura de base de datos intactos; no hay migraciones nuevas.
- Método por agencia, RUC opcional, mapa, calendario, estilos, autenticación, rate limiting, Turnstile y aislamiento multiempresa conservados.
- La propuesta de demo compartible sigue siendo independiente: no se modificó ningún acceso ni se abrió el staging a terceros.

## Validación

- 105/105 pruebas automatizadas, cero fallos y cero omitidas. Incluyen lectura pública sin tarifas, snapshots internos null/0/1250, cambios de zona, importe de cliente rechazado, idempotencia y resumen recuperado.
- Cuatro suites de navegador completas: general, logística, Turnstile y delivery sin precios.
- Nueva matriz con backend y D1 reales locales: null, 0 y1250 centavos por escritorio y móvil. En los seis casos el pedido se guardó, no hubo campos ni importes públicos, el resumen y la URL WhatsApp coincidieron, y el aviso se conservó al recargar.
- Capturas de formulario y confirmación revisadas. Sin desbordamientos horizontales ni errores JavaScript.
- Build normal y build:staging correctos, ambos con Wrangler dry-run. No se desplegó Worker ni se aplicó SQL remoto; no se crearon servicios o gastos.
- Sin mensajes reales: WhatsApp bloqueado y activación local de cuentas sintéticas mediante buzón de desarrollo. El ensayo nuevo no acredita un desafío real del proveedor Turnstile.

La imagen del mapa conserva SHA256 4369c90428ca3f3d6f1ce4ad1cb1addfd9a78d1c691d39597d09c045e86308da. Los archivos de estilos, landing, calendario, configuración de acceso y migraciones no se modificaron.

[Evidencia saneada](validation-delivery-cost-2026-11-05.json). Capturas locales en test-results/delivery-cost-{form,confirmation}-{desktop,mobile}.png, excluidas de Git.

## Staging

El Worker remoto conserva la versión previamente desplegada. Esta corrección está preparada para una actualización controlada del mismo staging privado cuando se autorice su publicación. La compilación dry-run no cambia el servicio remoto.
