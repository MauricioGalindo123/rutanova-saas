# Cloudflare: próximos pasos exactos para RutaNova staging

> Estado vigente: staging privado ya desplegado, ocho migraciones aplicadas, secretos configurados y pruebas HTTPS registradas. Ver [despliegue y requisitos actuales](PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Las instrucciones de preparación que siguen son históricas; no volver a crear recursos ni repetir migraciones.

**Autorización posterior vigente:** migraciones exclusivas de staging y Worker protegido permitidos tras verificaciones; sin R2 ni pagos. El modo privado usa logos en D1 y barrera para todas las solicitudes. Ver [estado actual del despliegue privado](PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Los estados previos que siguen abajo son históricos.

**Autorización posterior del propietario: crear únicamente una D1 vacía.** Ya creada rutanova-staging-db, UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1, sin tablas ni consultas SQL. No crear R2/Worker, aplicar migraciones ni activar servicios de pago. Los demás pasos siguen pendientes de sus autorizaciones.

Verificación del 05/11/2026: Wrangler autenticado correctamente. Cuenta fijada en la configuración; únicamente D1 vacía creada y verificada. Se revisaron solo nombres/metadatos de la cuenta, sin acceder a registros de M&M Barber Supply ni modificar sus recursos.

## 1. Confirmar el plan y el límite de gastos

1. Entrar al [dashboard de Cloudflare](https://dash.cloudflare.com/) y seleccionar la misma cuenta autorizada en Wrangler.
2. Abrir **Manage Account → Billing → Subscriptions**. Comprobar específicamente el producto Workers; el plan de un dominio no equivale al plan de Workers.
3. Completado: el propietario confirmó Workers Free y uso facturable $0.00. No cambiar la suscripción ni añadir un método de pago para avanzar.
4. La D1 exclusiva ya se creó dentro de la capacidad gratuita documentada (dos bases de diez y almacenamiento muy inferior a 5 GB). No es necesario repetir su creación. Revisar Billing → Billable Usage antes de futuras operaciones que puedan generar consumo.

La API de suscripciones respondió403; por eso el agente no puede certificar el plan con el permiso OAuth actual. No hace falta compartir credenciales de facturación ni dar permisos más amplios: se utilizó la confirmación explícita del propietario sobre el dashboard. [Referencia oficial de facturación](https://developers.cloudflare.com/billing/understand/faq/).

## 2. Widget Turnstile creado: guardar las claves sin publicación

El propietario confirmó el widget **RutaNova staging**, modo **Managed**, hostname exacto `rutanova-staging.tiendamm.workers.dev`. No hace falta crearlo de nuevo. No se modificó el widget de M&M.

Abrir el archivo privado local `.dev.vars.staging`, completar `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` y ejecutar `npm run staging:secrets:check`. El comando solo comprueba presencia/formato y exclusión de Git, sin mostrar claves ni contactar Cloudflare. Este archivo no se carga automáticamente en el desarrollo habitual ni se sube por sí solo.

No ejecutar `wrangler secret put` ni Deploy del dashboard ahora: crean/despliegan una versión y el propietario todavía no lo autorizó. La Secret Key irá exclusivamente como Worker Secret cuando se autorice el entorno privado. Ver los [pasos seguros, límites de verificación y correo](TURNSTILE_AND_EMAIL.md).

## 3. Mantener R2 pendiente de autorización

No necesitas activar R2 ahora. El nombre `rutanova-staging-files` solo está reservado en el archivo de configuración, sin bucket creado. Antes de activar R2 o confirmar su checkout se informarán las condiciones y se pedirá autorización expresa. La franquicia Standard publicada es 10 GB-mes, un millón de operaciones clase A y diez millones clase B al mes; puede facturar el exceso y requiere suscripción. No equivale a un límite de gasto garantizado. [Precios](https://developers.cloudflare.com/r2/pricing/), [activación](https://developers.cloudflare.com/r2/get-started/).

## 4. Preparar correo y catálogo

- Resend Free ya creado por el propietario. Preparar ensayo con `onboarding@resend.dev` exclusivamente hacia el Gmail de su cuenta, con allowlist backend y verificación obligatoria. No comprar dominio ahora; no habilitar terceros. Ver [pasos actuales](RESEND_RESTRICTED_STAGING.md).
- Obtener la clave de Tracking Perú y la autorización de caché/uso multiempresa siguiendo [LOGISTICS.md](LOGISTICS.md). El flag de catálogo sigue en false.
- Completar identidad y canal legal reales. El RUC del formulario de registro de empresas continúa siendo opcional y no se modificó.

## 5. Qué prepara el agente después

D1 exclusivo ya preparado. Solo tras una nueva autorización se podrán aplicar las siete migraciones a esa base vacía y preparar los restantes recursos privados; las migraciones siguen pendientes. Nunca usar `mm-barber-supply` como destino.

El Worker se mantendrá sin rutas públicas, URLs de versión ni cron. No habrá formularios abiertos hasta verificar Turnstile, correo, catálogo y el resto de controles. La dirección prevista `https://rutanova-staging.tiendamm.workers.dev` no es una URL desplegada. No renombrar `tiendamm`: es el subdominio compartido de la cuenta y podría afectar al proyecto existente.
