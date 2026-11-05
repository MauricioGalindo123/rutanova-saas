# Cloudflare: próximos pasos exactos para RutaNova staging

**Decisión del propietario: solo preparar archivos por ahora.** No crear D1, R2 ni Worker. Los pasos de servicios siguientes son una referencia para una futura autorización, no acciones que debas realizar ahora.

Verificación del 05/11/2026: Wrangler autenticado correctamente. Cuenta fijada en la configuración; recursos de RutaNova todavía sin crear. Se revisaron solo nombres/metadatos de la cuenta, sin acceder a registros de M&M Barber Supply ni modificar sus recursos.

## 1. Confirmar el plan y el límite de gastos

1. Entrar al [dashboard de Cloudflare](https://dash.cloudflare.com/) y seleccionar la misma cuenta autorizada en Wrangler.
2. Abrir **Manage Account → Billing → Subscriptions**. Comprobar específicamente el producto Workers; el plan de un dominio no equivale al plan de Workers.
3. Indicar si Workers está en Free, Paid o si no aparece claramente. No cambiar la suscripción ni añadir un método de pago para avanzar.
4. Revisar **Billing → Billable Usage** para conocer el consumo actual. Si estás en Free y autorizas una base vacía exclusiva, se puede crear `rutanova-staging-db` sin publicar un Worker y sin activar R2. Si el plan es de pago o incierto, se revisa antes de cualquier creación o migración.

La API de suscripciones respondió403; por eso el agente no puede certificar el plan con el permiso OAuth actual. No hace falta compartir credenciales de facturación ni dar permisos más amplios: basta confirmar lo que muestra el dashboard. [Referencia oficial de facturación](https://developers.cloudflare.com/billing/understand/faq/).

## 2. Crear un widget Turnstile exclusivo y guardar sus claves

1. Abrir [Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) dentro de esa cuenta.
2. Pulsar **Add widget**.
3. Nombre: **RutaNova staging**.
4. En **Hostname management**, agregar exactamente `rutanova-staging.tiendamm.workers.dev`, sin https ni ruta. Es el hostname previsto, todavía no público.
5. Elegir **Managed**. Dejar Pre-clearance sin activar; esta integración valida tokens de formulario con action `shipment`.
6. Pulsar **Create** y guardar sitekey y secret key en un gestor o archivo local ignorado `.dev.vars.staging`, nunca en Git ni en este chat. Si se muestra contratación, Enterprise o checkout, detenerse antes de confirmar.
7. Sitekey irá como variable `TURNSTILE_SITE_KEY`; secret key como Worker Secret `TURNSTILE_SECRET_KEY`. Como todavía no se creó el Worker privado, conservarlas localmente hasta preparar su carga segura. No crear un Hello World público solo para introducirlas ni copiar el token OAuth de Wrangler a la aplicación.

Esta instrucción no configura el widget de M&M ni cambia sus dominios. [Pasos oficiales para widgets](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/).

## 3. Mantener R2 pendiente de autorización

No necesitas activar R2 ahora. El nombre `rutanova-staging-files` solo está reservado en el archivo de configuración, sin bucket creado. Antes de activar R2 o confirmar su checkout se informarán las condiciones y se pedirá autorización expresa. La franquicia Standard publicada es 10 GB-mes, un millón de operaciones clase A y diez millones clase B al mes; puede facturar el exceso y requiere suscripción. No equivale a un límite de gasto garantizado. [Precios](https://developers.cloudflare.com/r2/pricing/), [activación](https://developers.cloudflare.com/r2/get-started/).

## 4. Preparar correo y catálogo

- Elegir un proveedor de correo autorizado y un dominio remitente que controles. No reutilizar remitentes, claves ni DNS de M&M sin una decisión específica. El adaptador es compatible con Resend; el remitente de prueba no permite altas de terceros. Ver [guía de correo y costos](STAGING_SETUP.md#correo-compatible-con-la-integración-existente).
- Obtener la clave de Tracking Perú y la autorización de caché/uso multiempresa siguiendo [LOGISTICS.md](LOGISTICS.md). El flag de catálogo sigue en false.
- Completar identidad y canal legal reales. El RUC del formulario de registro de empresas continúa siendo opcional y no se modificó.

## 5. Qué prepara el agente después

Tras confirmar las condiciones y autorizar la creación correspondiente: D1 exclusivo, siete migraciones en la base staging vacía, comprobación de relaciones e inventario y recursos privados autorizados. Nunca usar `mm-barber-supply` como destino.

El Worker se mantendrá sin rutas públicas, URLs de versión ni cron. No habrá formularios abiertos hasta verificar Turnstile, correo, catálogo y el resto de controles. La dirección prevista `https://rutanova-staging.tiendamm.workers.dev` no es una URL desplegada. No renombrar `tiendamm`: es el subdominio compartido de la cuenta y podría afectar al proyecto existente.
