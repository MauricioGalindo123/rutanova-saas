# RutaNova: producción desplegada y cerrada — 18/11/2026

## Resultado real

El SaaS de producción está desplegado en Cloudflare y su URL HTTPS se comprobó realmente. Permanece en mantenimiento por decisión autorizada: todavía no admite negocios, destinatarios ni pagos. No sustituye la landing, demo ni staging existentes.

| Elemento                     | Valor verificado                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| Cuenta exclusiva             | `43eac60afc061c365125e19982232791`                                                                    |
| Perfil utilizado             | `rutanova`                                                                                            |
| Worker                       | `rutanova-app`                                                                                        |
| URL activa                   | https://rutanova-app.rutanova-saas.workers.dev                                                        |
| Versión activa, tráfico 100% | `90ffe469-8447-4ce7-8443-bb4e37d1207d`                                                                |
| Deployment                   | `d4225434-8877-488c-b026-50e98cd8ae64`                                                                |
| Código                       | `00637bb12be0de1a0aa20115c607243ee191f079`                                                            |
| CI                           | [44412120039: aprobado](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/44412120039) |
| D1                           | `rutanova-prod-db`                                                                                    |
| UUID D1                      | `4fac7878-7ac7-4d63-bda7-37118f4188de`                                                                |
| Modo efectivo                | `PRODUCTION_RELEASE_MODE=locked`                                                                      |
| Bindings de recursos         | Sólo `ASSETS` y la D1 indicada                                                                        |
| Secretos cargados            | 0                                                                                                     |
| Cron y previews              | Desactivados                                                                                          |

Los identificadores se comprobaron mediante Cloudflare. El código desplegado corresponde al commit aprobado; la configuración de release utiliza el UUID real autorizado. El binding actualizado permanece local en `wrangler.production.json`; este cambio no se publicó mediante un push adicional.

## Comportamiento HTTPS

Doce comprobaciones reales aprobaron, con validación TLS normal:

- Raíz, login, registro, panel, formulario, documentos legales y un asset real: HTTP 503 con el mensaje de cierre.
- POST de registro: HTTP 503, sin crear cuenta.
- `/api/me` y administración: HTTP 503.
- `/api/health`: HTTP 200 y `status=closed`.
- HEAD de raíz: HTTP 503.

Las respuestas no incluyen desafío HTTP Basic Auth; mantienen `no-store`, `noindex` y política de referencia restrictiva. La raíz muestra «Estamos preparando la apertura de la beta» y el contacto oficial.

La revisión con navegador real también aprobó en escritorio de 1440 px y móvil de 390 px: sin formulario, campos, panel administrativo, desplazamiento horizontal ni errores JavaScript. No hubo solicitudes externas ni uso de credenciales. Capturas locales excluidas de Git:

- `test-results/production-closed-https/desktop-1440.png`
- `test-results/production-closed-https/mobile-390.png`
- `test-results/production-closed-https/RESULTS.json`

La validación inicial pausó preventivamente la URL al encontrar un campo opcional omitido por la API. Se comprobó la representación de observabilidad desactivada conforme al Wrangler instalado y se rehabilitó la misma versión. No hubo otro despliegue ni cambios de datos para resolverlo.

## D1 y conservación de datos

Las quince migraciones autorizadas siguen aplicadas. Esquema verificado: 38 tablas de aplicación, 31 índices y 20 triggers. Integridad correcta, claves foráneas activas y cero violaciones. Los respaldos anterior y posterior se restauraron localmente y permanecen protegidos y excluidos de Git.

Antes y después de las pruebas HTTPS se conservaron en cero: usuarios, empresas, pedidos, agencias, pilotos, solicitudes de planes y períodos de pago. Sólo existen los planes, dos transportistas y estados técnicos iniciales del esquema. No se importaron cuentas ni datos de otros entornos.

Las 760 agencias históricas todavía no están en producción. La importación técnica y su actor autorizado requieren una aprobación independiente; la exhibición comercial seguirá bloqueada mientras no se acrediten los derechos correspondientes. No se consultó Tracking Perú.

## Pruebas y alcance

El CI de ese mismo commit aprobó las 360 pruebas y las cinco compilaciones. La publicación cerrada añade evidencia real de versión, configuración y HTTPS; todavía no prueba registro, correo, Turnstile o recuperación efectivos en producción, porque esas funciones permanecen bloqueadas.

No se cargaron secretos, asignaron roles, activaron pagos, cron, R2 o servicios de pago. Los metadatos de los Workers existentes `rutanova-public` y `rutanova-demo` conservaron sus valores. No se modificó el staging antiguo ni M&M Barber Supply.

## Pendientes personales y siguientes autorizaciones

1. Terminar la cuenta/remitente de Brevo Free y guardar una API Key exclusiva y el remitente aprobado en el archivo privado de producción. Verificar posteriormente entrega real, activación y recuperación sólo con destinatarios autorizados.
2. Preparar un widget Turnstile exclusivo para `rutanova-app.rutanova-saas.workers.dev` y guardar sus claves privadas/locales. No utilizar las de staging o demo.
3. Completar nombre legal y dirección de atención en `operator.json`; revisar y aprobar los avisos y obligaciones aplicables antes de recibir datos reales. El RUC del negocio sigue opcional.
4. Autorizar por separado la carga de secretos propios y la fase técnica controlada. Después comprobar en HTTPS el registro y la recuperación, verificar al operador mediante correo normal y aprobar su rol de plataforma si corresponde.
5. Autorizar la importación histórica bloqueada y, cuando estén completas las verificaciones y condiciones aplicables, la apertura a las empresas concretas de la beta gratuita. Los pagos continúan desactivados.

Guía personal: `docs/PRODUCTION_OWNER_STEPS_2026-11-18.md`. El secreto de autenticación nuevo existe sólo localmente; siguen pendientes las claves de Turnstile, API Key/remitente de correo y datos legales completos. La existencia de una URL no equivale a apertura comercial ni a autorización para datos reales.
