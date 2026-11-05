# Staging Cloudflare — configuración segura y pasos pendientes

**Autorización posterior vigente:** migraciones exclusivas de staging y Worker protegido permitidos tras verificaciones; sin R2 ni pagos. El modo privado usa logos en D1 y barrera para todas las solicitudes. Ver [estado actual del despliegue privado](PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Los estados previos que siguen abajo son históricos.

**Decisión posterior del propietario:** Resend Free ya creado; ensayo autorizado únicamente con `onboarding@resend.dev` hacia su Gmail exacto, sin comprar dominio ni publicar todavía. Ver [preparación restringida y pasos actuales](RESEND_RESTRICTED_STAGING.md). El dominio propio será necesario para enviar a terceros, no para este ensayo personal.

Estado actualizado 05/11/2026: Wrangler autenticado y cuenta fijada. Únicamente se creó la D1 vacía rutanova-staging-db con autorización del propietario; UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1. Cloudflare reporta cero tablas y cero consultas SQL. No se creó Worker ni R2, ni se aplicaron migraciones remotas. El propietario ya creó el widget Turnstile Managed para el hostname previsto; las claves ya están guardadas y comprobadas localmente, sin publicarlas. Faltan carga remota autorizada y ensayo real. Faltan clave/licencia de catálogo, correo y validación de controles; el propietario pidió no habilitar registros reales mientras falten.

## Pasos personales antes de publicar

1. La sesión ya fue verificada correctamente; no es necesario repetir el login. Para futuras renovaciones, desde una terminal del proyecto, iniciar sesión: `node --use-system-ca node_modules/wrangler/bin/wrangler.js login`. Confirmar la cuenta y permisos con `whoami`. No compartir tokens. No subir el plan ni activar facturación al iniciar sesión.
2. Revisar plan/cuotas disponibles y condiciones de R2. La configuración reserva exclusivamente `rutanova-staging`, `rutanova-staging-db` y `rutanova-staging-files`; no utiliza recursos de otros proyectos ni de producción. Si alguno ya existe, comprobar propiedad antes de reutilizarlo o elegir nombres exclusivos distintos de forma coordinada.
3. Obtener la clave y autorización del catálogo siguiendo [LOGISTICS.md](LOGISTICS.md).
4. Configurar Turnstile y correo como se indica abajo; proporcionar identidad y canal legal reales antes de recibir datos personales. El RUC opcional del registro de empresas NO se ha modificado.
5. D1 staging ya creada en Workers Free confirmado por el propietario; su ID real está en `wrangler.staging.json`. No crear otra base. Crear R2 únicamente si su suscripción está autorizada; si el dashboard exige checkout/facturación, detenerse y revisar costos con el propietario. No activar una suscripción por asumir que su franquicia implica ausencia de facturación.
6. El subdominio existente de la cuenta es `tiendamm`. El origen previsto ya se fijó como `https://rutanova-staging.tiendamm.workers.dev` en APP_ORIGIN y BETTER_AUTH_URL; es una dirección futura, no una demo publicada. No renombrar el subdominio de cuenta: afectaría a otros proyectos. La separación se realiza con Worker y bindings exclusivos de RutaNova.
7. Las migraciones remotas NO están autorizadas todavía. Cuando se autoricen, aplicarlas SOLO a la nueva base aislada; comprobar integridad/relaciones y registro de migraciones. Para la preparación local equivalente ya se probaron las siete migraciones, pero esto no acredita aplicación remota.
8. Conservar por ahora las claves en el archivo privado local y un gestor. No ejecutar `wrangler secret put`: crea/despliega una versión. Solo después de autorización expresa para el Worker privado se cargan Secrets en su destino exclusivo. Generar `BETTER_AUTH_SECRET` aleatorio nuevo de al menos 32 caracteres para ese entorno. Ver [Turnstile y correo](TURNSTILE_AND_EMAIL.md).
9. Sincronizar y comprobar ambos catálogos, probar correo, Turnstile, registro/login, RUC omitido, calendario, roles, aislamiento, recuperación y agencia seleccionada. Usar datos sintéticos en el ensayo; no habilitar captación real hasta cerrar controles. Revisar también límites de CPU del plan gratuito con Better Auth y la sincronización; no debilitar el hash ni contratar un plan si exceden recursos.
10. Solo entonces publicar la demo autorizada, confirmar su URL, probar desde ella y conservar evidencia. Mantener producción separada y `RETENTION_MODE=dry-run`.

## Comandos preparados

`npm run build:staging` comprueba tipos, compila y ejecuta `wrangler deploy --dry-run` con configuración staging. No crea recursos ni publica.

`npm run staging:check` verifica cuenta fijada, nombres exclusivos, origen, exposición deshabilitada, dry-run y dependencias pendientes. Actualmente devuelve pendiente (salida 1), que es el resultado correcto. `--remote` contrasta primero el UUID y nombre D1 contra el inventario de la cuenta; si no coinciden, no ejecuta SQL. Si falla el acceso al Worker o faltan secretos, también detiene la consulta de datos. Solo después consulta los conteos del catálogo en D1 staging. No muestra valores de credenciales, no crea recursos y no aprueba por sí mismo un despliegue.

Tras aprobar los recursos y resolver las condiciones anteriores, los comandos se ejecutan sobre el archivo exclusivo staging:

```text
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 create rutanova-staging-db
node --use-system-ca node_modules/wrangler/bin/wrangler.js r2 bucket create rutanova-staging-files
node --use-system-ca node_modules/wrangler/bin/wrangler.js d1 migrations apply rutanova-staging-db --remote --config wrangler.staging.json
node --use-system-ca node_modules/wrangler/bin/wrangler.js secret put BETTER_AUTH_SECRET --config wrangler.staging.json
```

La creación D1 es el único paso de esa lista ya ejecutado. No repetirla. R2, migraciones y secretos remotos no se ejecutaron ni quedan autorizados por esta lista. La sincronización y pruebas del entorno aislado deben completarse antes de abrirlo a compradores. Para un ensayo remoto previo se debe mantener el Worker inaccesible al público (acceso autenticado/previsualización controlada) mientras se cargan y validan controles. No resolverlo publicando el formulario inseguro ni desactivando autenticación/Turnstile.

El comando de despliegue, reservado para cuando se cumplan y revisen los requisitos y autorizaciones, es `wrangler deploy --config wrangler.staging.json`. No se ejecutó. Actualmente workers_dev=false, preview_urls=false, routes=[] y crons=[]: desplegar esta preparación no habilita una ruta pública ni tareas programadas. Cualquier apertura posterior exige un cambio explícito revisado y acceso controlado; no habilitar workers.dev para saltar los controles pendientes.

## Turnstile

Widget ya creado por el propietario: **RutaNova staging**, **Managed**, hostname `rutanova-staging.tiendamm.workers.dev`. Guardar las claves personalmente en el archivo privado `.dev.vars.staging` y comprobar con `npm run staging:secrets:check`; no se cargan automáticamente ni se publican. La [guía completa](TURNSTILE_AND_EMAIL.md) distingue las pruebas locales de la validación real pendiente. Guardar `TURNSTILE_SECRET_KEY` como Worker Secret; `TURNSTILE_SITE_KEY` puede ser una variable pública del Worker (también se admite como secreto). El backend ya comprueba hostname y action `shipment`. Las claves de prueba no acreditan protección real. Ensayar desafío válido, ausente, vencido e inválido antes de abrir la demo.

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

## Comprobación de cuenta e independencia respecto a M&M

`wrangler whoami` confirmó OAuth válido. La cuenta fijada es 55dfd9d16af8272ce9a973331b648c83. El inventario de nombres contiene el Worker y D1 `mm-barber-supply`; se consultaron metadatos, nunca registros de esa base ni código de ese Worker. No se modificó ningún recurso de M&M. No existían recursos llamados rutanova-staging o rutanova-staging-db en el inventario observado.

La API de suscripciones respondió403 con el token OAuth actual: esto no demuestra que la cuenta sea Free o de pago. El valor técnico default_usage_model=standard tampoco acredita el plan ni ausencia de gasto. No se amplió el permiso de facturación ni se solicitó una clave con más privilegios. El propietario confirmó Workers Free mediante el dashboard (81/100000 solicitudes diarias, Upgrade y $0.00) y autorizó después una única D1 vacía. Esa base ya se creó, sin migraciones. La consulta automática de facturación sigue limitada por OAuth; no se cambió el plan. R2 sigue solo como nombre reservado.

Guía de pasos personales actualizados: [CLOUDFLARE_NEXT_STEPS.md](CLOUDFLARE_NEXT_STEPS.md).
