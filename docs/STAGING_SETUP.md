# Staging Cloudflare — configuración segura y pasos pendientes

Estado: configuración y empaquetado preparados. No se creó ni desplegó un servicio remoto en esta fase. Faltan clave/licencia de catálogo, correo, Turnstile y validación de controles; el propietario pidió no habilitar registros reales mientras falten.

## Pasos personales antes de publicar

1. Desde una terminal del proyecto, iniciar sesión: `node --use-system-ca node_modules/wrangler/bin/wrangler.js login`. Confirmar la cuenta y permisos con `whoami`. No compartir tokens. No subir el plan ni activar facturación al iniciar sesión.
2. Revisar plan/cuotas disponibles y condiciones de R2. La configuración reserva exclusivamente `rutanova-staging`, `rutanova-staging-db` y `rutanova-staging-files`; no utiliza recursos de otros proyectos ni de producción. Si alguno ya existe, comprobar propiedad antes de reutilizarlo o elegir nombres exclusivos distintos de forma coordinada.
3. Obtener la clave y autorización del catálogo siguiendo [LOGISTICS.md](LOGISTICS.md).
4. Configurar Turnstile y correo como se indica abajo; proporcionar identidad y canal legal reales antes de recibir datos personales. El RUC opcional del registro de empresas NO se ha modificado.
5. Tras aprobar los recursos y verificar que no se genera gasto, crear D1 staging y registrar su ID real en `wrangler.staging.json`. Crear R2 únicamente si su suscripción está autorizada; si el dashboard exige checkout/facturación, detenerse y revisar costos con el propietario. No activar una suscripción por asumir que su franquicia implica ausencia de facturación.
6. Obtener el subdominio workers.dev y reemplazar `REPLACE_SUBDOMAIN`. `APP_ORIGIN` y `BETTER_AUTH_URL` deben ser el mismo origen HTTPS. Nunca usar localhost, el secreto local o recursos productivos en staging.
7. Aplicar migraciones SOLO a la nueva base aislada; comprobar integridad/relaciones y registro de migraciones. Para la preparación local equivalente ya se probaron las siete migraciones, pero esto no acredita aplicación remota.
8. Cargar los secretos desde un gestor o con `wrangler secret put NOMBRE --config wrangler.staging.json` y entrada oculta/interactiva. Generar `BETTER_AUTH_SECRET` aleatorio nuevo de al menos 32 caracteres. No escribir valores de claves en líneas de comandos, archivos versionados o mensajes.
9. Sincronizar y comprobar ambos catálogos, probar correo, Turnstile, registro/login, RUC omitido, calendario, roles, aislamiento, recuperación y agencia seleccionada. Usar datos sintéticos en el ensayo; no habilitar captación real hasta cerrar controles. Revisar también límites de CPU del plan gratuito con Better Auth y la sincronización; no debilitar el hash ni contratar un plan si exceden recursos.
10. Solo entonces publicar la demo autorizada, confirmar su URL, probar desde ella y conservar evidencia. Mantener producción separada y `RETENTION_MODE=dry-run`.

## Comandos preparados

`npm run build:staging` comprueba tipos, compila y ejecuta `wrangler deploy --dry-run` con configuración staging. No crea recursos ni publica.

`npm run staging:check` verifica placeholders, destino, origen, dry-run y aprobación del catálogo. Actualmente devuelve pendiente (salida 1), que es el resultado correcto. `--remote` permite lectura posterior de nombres de secretos y conteos D1 tras completar la configuración. No muestra valores de credenciales, no crea recursos y no aprueba por sí mismo un despliegue.

Tras aprobar los recursos y resolver las condiciones anteriores, los comandos se ejecutan sobre el archivo exclusivo staging:

```text
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 create rutanova-staging-db
node --use-system-ca node_modules/wrangler/bin/wrangler.js r2 bucket create rutanova-staging-files
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 migrations apply rutanova-staging-db --remote --config wrangler.staging.json
node --use-system-ca node_modules/wrangler/bin/wrangler.js secret put BETTER_AUTH_SECRET --config wrangler.staging.json
```

No son pasos ejecutados ni una orden de activar facturación. La sincronización y pruebas del entorno aislado deben completarse antes de abrirlo a compradores. Para un ensayo remoto previo se debe mantener el Worker inaccesible al público (acceso autenticado/previsualización controlada) mientras se cargan y validan controles. No resolverlo publicando el formulario inseguro ni desactivando autenticación/Turnstile.

El comando de publicación, reservado para cuando se cumplan y revisen todos esos requisitos, es `wrangler deploy --config wrangler.staging.json`. No se ejecutó.

## Turnstile

Crear un widget gratuito exclusivo para staging desde el dashboard y limitarlo al hostname real `rutanova-staging.<tu-subdominio>.workers.dev`. Guardar `TURNSTILE_SECRET_KEY` como Worker Secret; `TURNSTILE_SITE_KEY` puede ser una variable pública del Worker (también se admite como secreto). El backend ya comprueba hostname y action `shipment`. Las claves de prueba no acreditan protección real. Ensayar desafío válido, ausente, vencido e inválido antes de abrir la demo.

## Correo compatible con la integración existente

Una opción a evaluar es Resend Free, cuyo endpoint HTTPS es compatible con el adaptador existente: `EMAIL_API_URL=https://api.resend.com/emails`, `EMAIL_API_TOKEN` como Worker Secret y `EMAIL_FROM` con el remitente verificado. No se abrió cuenta ni se contrató servicio.

Crear la cuenta gratuita, verificar un dominio que ya controles mediante los registros DNS indicados y emitir una clave con permiso de envío mínimo, exclusiva de staging. Desactivar tracking de aperturas/enlaces para mensajes de acceso cuando el proveedor lo permita; probar entrega y expiración. No alterar MX de correo existente sin revisar la guía del proveedor.

El remitente de prueba `onboarding@resend.dev` solo sirve para escribir al correo del titular de la cuenta. No permite probar altas arbitrarias de clientes. Un subdominio workers.dev no te da propiedad de un dominio de correo; si no tienes uno adecuado, cualquier compra requiere tu decisión y costo previo. No se compró un dominio.

## Costos y cuotas consultados el 05/11/2026

| Servicio       | Opción gratuita consultada                                          | Condición / pendiente                                                                   |
| -------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Tracking Perú  | S/0; hasta 1000 consultas/mes, 30/minuto                            | Clave y licencia de caché/SaaS pendientes; no activar plan pago.                        |
| Workers Free   | 100000 solicitudes/día; 10 ms CPU por invocación                    | Probar CPU real; no se promete capacidad ilimitada ni se activa plan Paid.              |
| D1 Free        | 5 millones de filas leídas/día, 100000 escritas/día, 5 GB totales   | Verificar cuota compartida y cuenta; al agotarse, el plan Free rechaza consultas.       |
| R2 Standard    | Franquicia de 10 GB-mes, 1 millón clase A y 10 millones clase B/mes | Requiere suscripción R2 y puede facturar excesos. No se activó checkout ni facturación. |
| Turnstile Free | Widget gratuito y desafíos sin límite de solicitudes                | Configurar el hostname real y secreto, sin Enterprise.                                  |
| Resend Free    | 3000 correos/mes y 100/día                                          | Dominio verificado y autorización; no activar extras o pago por uso.                    |

No se garantizan costos nulos sin revisar la cuenta y su consumo global. Ningún servicio pago fue contratado. Debe aprobarse cualquier costo antes de contratar, aumentar plan, comprar dominio o habilitar una suscripción facturable.

Fuentes oficiales: [Tracking Perú](https://tracking-peru.com/terms), [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/), [activación R2](https://developers.cloudflare.com/r2/get-started/), [Turnstile](https://developers.cloudflare.com/turnstile/plans/), [Resend](https://resend.com/pricing), [restricción del remitente de prueba](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) y [contrato de envío](https://resend.com/docs/api-reference/emails/send-email). Revalidar antes de contratar.
