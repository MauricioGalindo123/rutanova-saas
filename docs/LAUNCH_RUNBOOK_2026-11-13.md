# RutaNova — preparación de staging y posterior lanzamiento

Fecha de corte: 13/11/2026. Este procedimiento no ejecuta operaciones remotas ni constituye autorización de lanzamiento. La verificación de precios públicos que aparece aquí no consulta el plan, saldo o facturación de una cuenta privada. Las autorizaciones históricas correspondían a operaciones concretas; los nuevos cambios de D1, tráfico o acceso requieren aprobación separada.

## Destinos que no se deben confundir

| Uso                                      | Cuenta Cloudflare                  | Worker / D1                                                                               | URL                                                 |
| ---------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Staging administrativo privado existente | `55dfd9d16af8272ce9a973331b648c83` | `rutanova-staging`; D1 `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1` | <https://rutanova-staging.tiendamm.workers.dev>     |
| Landing informativa pública              | `43eac60afc061c365125e19982232791` | `rutanova-public`; solo ASSETS y variables públicas                                       | <https://rutanova-public.rutanova-saas.workers.dev> |

La primera cuenta también contiene recursos ajenos: el permiso para RutaNova no incluye M&M Barber Supply. No enumerar ni editar esos recursos. La landing es un despliegue distinto y queda fuera de la actualización del sistema privado. No mover D1, replicar secretos entre cuentas ni cambiar DNS como efecto secundario.

La comprobación de lectura del agente principal realizada hoy, antes de este nuevo encargo, registró staging en versión `0c76baec-75d3-45ba-80f2-d13b0bec972d`, tráfico 100 %, deployment `6d2dd5f7-8489-43ee-90da-2ce99104dcf1`, código fuente `dddd056`, con el formulario simplificado y migraciones D1 0001–0012. La landing figuró en versión `6662ebdc-e250-4ba7-bbdd-0637f304d670` en su cuenta exclusiva. Son evidencias previas de lectura; este documento no ejecutó otra consulta ni un despliegue. Antes de una siguiente escritura registrar otra vez versión activa y ledger exactos, sin inferirlos del HEAD local ni de un documento histórico del 05/11. El código nuevo de este encargo es una preparación local posterior.

La consulta API de facturación mantiene el 403 conocido; el propietario confirmó Workers Free. Esa confirmación no es una medición nueva del consumo disponible ni autoriza activar recursos de pago.

## Estado y bloqueos

| Área           | Situación preparada                                                                              | Evidencia pendiente antes de abrir clientes reales                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Formulario     | Mantener identidad, mapa, fechas/corte, Turnstile, WhatsApp manual e idempotencia                | Capturas y recorridos HTTPS de la versión final autorizada en iPhone y escritorio                                     |
| Acceso staging | Basic Auth, sesión del operador y registro público empresarial restringido                       | Nueva autorización para cualquier cambio de acceso o demo por invitación                                              |
| Correo         | Resend real ya ensayado con el Gmail autorizado                                                  | Dominio/remitente propios verificados para terceros; configuración, enlaces y entregabilidad comprobados              |
| Agencias Excel | 760 registros locales en cuarentena, 676 candidatas estructurales                                | Autorización de reutilización y verificación operativa por registro/modalidad; ninguna candidatura equivale a permiso |
| Tracking Perú  | Integración preparada, consulta real anterior confirmada; presupuesto máximo de prueba reservado | Permisos comerciales/de conservación, evidencia de saldo actual y autorización de consumo/activación                  |
| Suscripciones  | Módulo manual y migración 0013 preparados localmente                                             | Ensayo de migración, wiring de vigencia público/autenticado, revisión y autorizaciones remotas separadas              |
| Legal          | Borradores y campos del operador identificados                                                   | Identidad, canales, contratos, transferencias, retención y revisión legal/comercial efectiva                          |
| Continuidad    | Procedimiento de copia/restauración local disponible                                             | Respaldo actualizado previo a la operación, restauración verificada y plan de recuperación de esa versión             |

No declarar la integración logística comercial terminada mientras falte licencia. Las capacidades de recojo desconocidas de Shalom no se confirman por su nombre o ciudad. No copiar el catálogo completo en D1 remoto, abrir registros de cuarentena, activar caché persistente o utilizar una referencia de licencia inventada.

## Preparación local, sin cambios remotos

1. Revisar la rama develop y el diff completo. Conservar cambios de otros colaboradores y separar código de evidencia privada. Verificar que el commit final no incluya `.dev.vars*`, tokens, credenciales Basic Auth, enlaces de recuperación, SQL de respaldo, SQLite privadas ni el catálogo en cuarentena.
2. Ejecutar typecheck, suite completa, build de aplicación y build de landing en modo local/dry-run. Los procesos deben usar bindings de prueba locales; nunca aceptar un `--remote` agregado a un ensayo. Ejecutar las pruebas de formulario y suscripciones con datos sintéticos.
3. Sobre una copia aislada restaurada del respaldo privado con 0001–0012, ensayar exclusivamente 0013. Verificar `integrity_check`, `foreign_key_check`, ledger y conteos de las tablas originales. La nueva migración debe empezar sin solicitudes ni períodos reales, sin cambios de precios y sin cambios en agencias.
4. Comprobar vigencia en el principal y en el alta pública de envíos: los planes anteriores sin períodos manuales conservan su comportamiento; un período manual vencido/suspendido no habilita operaciones de pago. El negocio conserva el acceso previsto a renovación e historial.
5. Ensayar solicitud, reporte, rechazo, aprobación, renovación contigua, suspensión, duplicados y acceso entre empresas. Reportar Yape/Plin/transferencia no debe activar un plan. No recibir dinero real para la prueba.
6. Probar delivery propio, métodos independientes, agencias sintéticas autorizadas, documentos de agencia, calendario/corte, errores sin pérdida de datos y confirmación/WhatsApp manual. Confirmar Kanban, PDF/QR, avisos, Excel y personalización.
7. Guardar el informe con commit y resultados reales. Si hay fallos, corregirlos y repetir solo las comprobaciones afectadas antes de la suite final. Confirmar GitHub Actions para el commit publicado; una ejecución anterior exitosa no valida un commit posterior.

## Próxima actualización protegida: dos autorizaciones

**A. Migración.** Presentar al propietario el commit, hash de 0013, resultado del ensayo y destino: cuenta `55dfd9d16af8272ce9a973331b648c83`, D1 `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`. Solicitar autorización para esa migración solamente. No dar por autorizadas otras migraciones futuras.

Tras la autorización: revalidar identidad/destino, comprobar que solo 0013 está pendiente, actualizar respaldo privado y comprobar su restauración antes de escribir. Aplicar la migración por el procedimiento revisado; después verificar ledger, integridad, conservación de datos, precios, agencias bloqueadas y ausencia de activaciones reales. Mantener el Worker y tráfico actuales durante esa fase.

**B. Worker.** Con D1 verificada, presentar por separado versión/commit del Worker, URL, bindings exactos, variables de seguridad y recuperación. Solicitar autorización para cambiar exclusivamente `rutanova-staging`. Mantener Basic Auth, `STAGING_RESTRICTED=true`, cuenta del operador, secretos cifrados existentes, `RETENTION_MODE=dry-run`, crons vacíos, catálogo real bloqueado y Tracking Perú real desactivado.

Después de esa autorización: desplegar solo ese Worker, registrar la versión activa real y comprobar desde HTTPS acceso denegado sin autorización, login, recuperación/activación vigentes, formulario nuevo y recorrido completo con datos sintéticos. No enviar correos a terceros ni declarar comprobado un desafío Turnstile positivo mediante mocks. Una prueba real del propietario en Safari/Chrome habitual debe confirmar el caso positivo; el backend también debe rechazar tokens inválidos, vencidos/reutilizados y hostname ajeno.

## Recuperación controlada

Registrar antes del despliegue la versión del Worker que recibía tráfico y conservar su artefacto. 0013 es aditiva; no eliminar tablas para deshacerla. Si falla la comprobación y todavía no existen activaciones manuales reales, restaurar únicamente el Worker anterior mediante la acción previamente autorizada de recuperación y volver a verificar el estado. Si ya hay períodos manuales, la versión de recuperación debe conservar las comprobaciones de vigencia o deberá mantenerse bloqueado el alta hasta corregir el servicio. La restauración de D1 es una operación distinta, potencialmente sustitutiva, y exige revisar pérdida de cambios y autorización específica.

No utilizar el SQL privado para reconstruir otra cuenta o base por comodidad. No exponer respaldos en GitHub ni descargar datos ajenos. El objetivo de recuperación debe describir el punto temporal posible y la pérdida tolerada; no prometer RPO/RTO sin medirlos.

## Dominio y correo comercial: pasos del propietario

1. Elegir un dominio, registrar el precio inicial, renovación anual, impuestos y proveedor. **No comprarlo ni activar renovaciones de pago sin aprobación expresa.** Mientras tanto `workers.dev` puede servir para la demostración protegida.
2. Una vez adquirido y autorizado, decidir los nombres de landing, aplicación y remitente, por ejemplo `[DOMINIO]`, `app.[DOMINIO]` y `notificaciones.[DOMINIO]`. Son ejemplos, no dominios existentes. Revisar DNS actual y no reutilizar zonas de M&M.
3. En Resend → Domains, agregar el dominio/subdominio propio y copiar exactamente sus registros DNS de verificación. Revisar SPF y DKIM, y añadir una política DMARC tras inventariar remitentes legítimos. No publicar una API Key como TXT, no crear dos SPF incompatibles ni borrar MX de un correo existente. Verificar el estado antes de cambiar `EMAIL_FROM`. [Guía oficial de dominios](https://resend.com/docs/dashboard/domains/introduction).
4. Crear una clave exclusiva con permiso de envío limitado al dominio cuando esté disponible; guardarla localmente en el archivo privado y como Worker Secret solo mediante una operación autorizada al Worker correcto. No cambiar la clave actual de staging ni mostrar valores en comandos/logs. Guardar `EMAIL_API_URL`, `EMAIL_API_TOKEN`, `EMAIL_FROM` y origen HTTPS coherentes por entorno.
5. Mantener `onboarding@resend.dev` y `STAGING_ALLOWED_EMAIL` para el ensayo actual: ese remitente solo permite pruebas hacia la cuenta asociada a Resend. No abrir altas de terceros con él ni desactivar la verificación de correo. [Restricción oficial](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).
6. Verificar activación y recuperación con el dominio final, caducidad/reutilización y revocación de sesiones, entregabilidad y errores de cuota. Los enlaces deben apuntar al entorno autorizado. Cambiar hostnames/orígenes/Turnstile necesita una revisión y autorización propias; no convertir staging en producción al cambiar un correo.

## Costos de referencia, sin contratación

Verificación de documentación pública: 13/11/2026. Reconfirmar las condiciones en el panel antes de autorizar una operación; estos límites no garantizan capacidad o rendimiento de la demo y pueden cambiar.

| Recurso                          | Referencia gratuita consultada                                     | Acción actual                                                   |
| -------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------- |
| Workers Free                     | 100.000 solicitudes/día, 10 ms CPU por invocación                  | Mantener Free; no activar Upgrade                               |
| D1 en Workers Free               | 5 millones de filas leídas/día, 100.000 escritas/día, 5 GB totales | Mantener la D1 exclusiva; vigilar consultas/indexación y copias |
| Resend Free transaccional        | 100 correos/día y 3.000/mes; enviados y recibidos cuentan          | Usar solo pruebas autorizadas; no adquirir plan/add-ons         |
| Dominio                          | Precio y renovación dependen del dominio/proveedor                 | Pendiente de elección, presupuesto y aprobación                 |
| R2/pasarela/cron/servicios extra | Fuera del alcance autorizado                                       | No activar                                                      |

Fuentes: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [límites Resend](https://resend.com/docs/knowledge-base/account-quotas-and-limits). Las lecturas D1 se miden por filas examinadas; paginar resultados no evita por sí mismo un escaneo grande. Workers Free no es una promesa de escalado comercial ilimitado. Ante un límite, detener el ensayo y revisar; no pasar a Paid de forma automática.

## Apertura comercial: decisiones expresas pendientes

- Aprobar identidad del operador, textos legales finales, contratos por negocio, retención, derechos, incidentes y reclamaciones; completar el [borrador legal](LAUNCH_LEGAL_DRAFTS_2026-11-13.md). Los campos opcionales del producto no sustituyen la formalización del operador ni las obligaciones de cada negocio.
- Aprobar qué agencias pueden mostrarse y seleccionarse, con licencia, fuentes y capacidad de modalidad verificadas. No deducir permiso comercial de que un directorio sea público ni de tener una API Key Free.
- Elegir dónde vivirá el sistema comercial y qué recursos exclusivos usará. La cuenta nueva de landing no implica una migración autorizada de la aplicación/D1. Un traslado debe tener su propio plan, secretos, respaldo, ensayos y costos.
- Autorizar el diseño de una demo compartible con acceso controlado y datos sintéticos, separado del panel. No retirar Basic Auth de todo staging para compartir un formulario.
- Autorizar por separado nuevas escrituras de D1, cambio de tráfico, hostname, acceso, envío real a terceros o servicios de pago. Mantener M&M y la landing intactos.

La aprobación de pruebas locales y de CI es necesaria, pero no constituye una aprobación legal ni una prueba de que el código ya se esté ejecutando en Cloudflare. La entrega final debe distinguir el commit local/publicado de la versión HTTPS realmente desplegada y de las agencias realmente seleccionables en ese entorno.
