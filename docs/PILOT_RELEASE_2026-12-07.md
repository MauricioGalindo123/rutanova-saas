# Piloto de RutaNova — 7 de diciembre de 2026

Se publica únicamente lo independiente de los permisos pendientes de Tracking Perú: calendarios existentes con compatibilidad histórica, memoria silenciosa autorizada sin DNI, oferta Pro S/59 mensual sin nueva anualidad y avisos `2026-12-07-pilot-v1`. Se conservan contratos/aceptaciones anteriores y Empresa histórica.

Migraciones adicionales: 0022 referencia Olva; 0023 seguimiento local y cuotas; 0024 presupuesto Básico sin reiniciar el ledger histórico; 0025 piloto Pro gratuito; 0026 nueva oferta; 0027 incorporación privada por correo. El manifiesto fija sus SHA-256. Respaldo y ensayo de conservación antes de aplicar.

## Primer cliente

1. Propietario verificado: abrir Administración → Pilotos gratuitos → Incorporación privada. Autorizar el correo del cliente con vigencia, motivo y enlace `/registro`.
2. Compartir ese enlace personalmente. El cliente elige su contraseña, completa Turnstile y acepta personalmente los avisos; verifica el correo de Brevo. La autorización no crea cuentas ni aceptaciones.
3. Conceder Pro gratuito a su empresa desde el mismo panel: 15 días recomendados, plazo configurable. Renovar, suspender o finalizar con motivo; no se cobran ni convierten automáticamente. Vencimiento validado también al registrar pedidos.
4. Cliente: configurar logo, WhatsApp, coberturas de delivery y ambos calendarios, y compartir su formulario. Las agencias del proveedor requieren resolver el bloqueo siguiente; no se ofrecen destinos inventados.

## Integración externa aún pendiente

Una lectura autenticada de `/v1/carriers` confirmó la clave y 60 HTTP/min. El propietario confirmó Básico activo y 5.000 rastreos disponibles el 07/12/2026; no pudo verificar seguimientos activos. No se rastrearon guías ni se crearon órdenes, suscripciones o webhooks.

Los permisos SaaS/almacenamiento/exhibición y DELETE se confirmaron para Plus, no expresamente para Básico. Falta esa confirmación, el protocolo de aprovisionamiento del secreto antes del ping firmado y una guía propia autorizada. No se inventa ningún permiso ni se omite HMAC.

Por ello no se carga todavía la clave en producción ni se activa catálogo, actualización automática o cron. El seguimiento local/manual queda separado del proveedor; su página no consulta API externa. La capacidad automática nueva queda desactivada hasta verificar cupos y contrato.

Presupuesto preparado: 4.000 consultas directas exitosas/mes, 30 HTTP/min, 40 activos globales, cinco por Pro, 20 altas mensuales por Pro; tres de Shalom por Pro como límite conservador, con excepciones auditadas para pilotos sin saltar límites globales. El registro de pedidos nunca depende del saldo del proveedor.

Registro general, pagos y tareas programadas continúan apagados. No se modifica M&M, staging o demo. Los recibos privados del despliegue, respaldo, CI y HTTPS no se incorporan a Git.
