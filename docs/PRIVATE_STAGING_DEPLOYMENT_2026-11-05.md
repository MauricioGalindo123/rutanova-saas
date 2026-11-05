# Despliegue privado RutaNova — 05/11/2026

## Estado vigente

Staging desplegado y protegido en [rutanova-staging.tiendamm.workers.dev](https://rutanova-staging.tiendamm.workers.dev). Worker exclusivo rutanova-staging, versión a36b2546-ccf2-4401-8d2c-ab5c12f95ac4; código del commit b6d60033085d8fe0d2ea990e3a1810f6b5995863 publicado en GitHub privado develop antes del despliegue, sin force push. [CI del código: éxito](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/42122653842).

La URL es accesible por Internet con autenticación obligatoria para cada documento, imagen, asset y API. Los registros de terceros permanecen bloqueados y solo se usan datos sintéticos con el correo del operador autorizado. No es un lanzamiento comercial.

## Acceso del propietario

1. Abrir primero /login en Edge o Chrome habitual. La ventana HTTP de acceso utiliza el valor privado STAGING_ALLOWED_EMAIL como usuario y STAGING_HTTP_PASSWORD como contraseña. Ambos están en C:/BD/RutaNova-SaaS/rutanova-saas/.dev.vars.staging, excluido de Git. No son credenciales de Gmail ni Cloudflare.
2. Iniciar sesión dentro de RutaNova con el mismo correo y la contraseña de la cuenta SaaS. Tras la recuperación personal, utilizar la contraseña elegida por el propietario; STAGING_APP_TEST_PASSWORD solo refleja el último valor guardado localmente y no se sincroniza automáticamente. No confundirla con STAGING_HTTP_PASSWORD ni con una variable NEXT de un ensayo anterior.
3. Usar únicamente el negocio sintético y su formulario. El acceso al formulario requiere sesión verificada del propietario del mismo negocio. No compartir credenciales ni cargar datos reales.

La activación por correo sigue obligatoria. Activación y recuperación remotas se comprobaron con Resend real, solo hacia el Gmail autorizado. El propietario confirmó los correos y abrió sus enlaces. Un ensayo controlado posterior utilizó un token generado por el backend, leído de la D1 exclusiva y mantenido solo en memoria, para verificar restablecimiento, rechazo de reutilización y revocación de la sesión anterior. Se aceptó una solicitud adicional de recuperación; después el propietario aclaró que su dificultad correspondía a la barrera HTTP, no a la contraseña SaaS. Las credenciales locales de esa barrera se verificaron con HTTP200 y el propietario confirmó que ya ve la página de RutaNova. No se publicaron enlaces ni contraseñas.

## Recursos y plan

Cuenta fijada: 55dfd9d16af8272ce9a973331b648c83. Ocho migraciones aplicadas exclusivamente a D1 rutanova-staging-db, UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1. Se verificó el esquema vacío antes de migrar y se revisó la reconstrucción de shipments que copia los datos antes de DROP/RENAME. Después de las pruebas: quick_check=ok y cero violaciones de claves foráneas. Ahora hay datos de ensayo; no debe volver a asumirse una base vacía. Ver [revisión de migraciones](STAGING_MIGRATION_REVIEW_2026-11-05.md).

Workers Free fue reconfirmado por el propietario en su panel. La API de facturación devuelve403; no se ampliaron permisos ni se certificó la suscripción por API. Autenticación HTTPS y logo de 2MiB funcionaron en el plan actual, sin debilitar el hash. No se activaron servicios de pago. Los límites Free de la cuenta se comparten con otros Workers; los ensayos fueron acotados, sin carga.

No existe binding R2 en staging ni se activó R2. Los logos mantienen rutas, validación y máximo2MiB usando D1 por fragmentos128KiB con escritura transaccional y respaldo/restauración. El entorno habitual conserva su adaptador R2. Retención dry-run, cron vacío, previews deshabilitadas y sin rutas personalizadas.

Se consultaron solo metadatos de M&M: su D1 conserva UUID y tamaño233472 y su Worker sigue presente. No se consultó SQL ni se modificaron recursos de ese proyecto; el subdominio compartido tiendamm permanece intacto.

## Seguridad y pruebas

- run_worker_first=true protege también assets; accesos anónimos y credenciales incorrectas reciben401, configuración privada incompleta falla cerrado y respuestas privadas no se guardan en caché pública.
- Ocho valores de configuración están como Worker Secrets cifrados; ninguna clave actual se incluyó en código, Git o los informes públicos. La clave anterior de Resend fue revocada por el propietario tras exposición en el título de una nota y reemplazada por una clave exclusiva Sending access.
- 102/102 pruebas automatizadas, compilación normal y staging, y tres suites de navegador locales en escritorio/móvil aprobadas. Los dobles SDK/API locales están identificados y no acreditan un desafío real.
- HTTPS real: assets protegidos, login y cookie Secure/HttpOnly, verificación obligatoria, recuperación de un solo uso, sesión anterior revocada, buzón dev deshabilitado y registro ajeno bloqueado.
- Aislamiento HTTPS: lectura, edición, eliminación y edición masiva de un pedido ajeno rechazadas; manipular tenantId no cambia el alcance y el formulario de otro negocio responde403. El pedido ajeno quedó intacto y todos los registros temporales de la empresa B se retiraron.
- Logo de 2MiB subido y leído con bytes/hash idénticos por HTTPS; se restauró un logo pequeño para la demostración. RUC opcional y diseño conservados. La imagen del mapa servido mantiene SHA2564369c90428ca3f3d6f1ce4ad1cb1addfd9a78d1c691d39597d09c045e86308da.

## Turnstile y catálogo

Widget Managed, hostname y pareja de claves coincidentes comprobados con Cloudflare. El backend real rechazó un token inválido antes de guardar un pedido. La prueba positiva sigue pendiente: el propietario reportó fallo del desafío en la ventana de pruebas automatizadas. Esa ventana se cerró al vencer el ensayo, sin pedido guardado. [Cloudflare indica que los navegadores automatizados no admiten sus desafíos de producción](https://developers.cloudflare.com/turnstile/troubleshooting/testing/). Se solicitó repetir en un navegador habitual; no se reemplazaron claves reales por claves de prueba ni se desactivó la protección.

Tracking Perú permanece deshabilitado sin clave ni autorización de uso/caché multiempresa. Las tres agencias DEMO están marcadas is_demo=1 y excluidas de producción; no hay agencias reales cargadas. Activar un transportista en administración no proporciona su catálogo. El negocio sintético tiene delivery propio de prueba con tarifa S/0, zona LIMA/LIMA/MIRAFLORES y WhatsApp de envíos deshabilitado para no abrir conversaciones con teléfonos ficticios.

## Requisitos antes de abrir a terceros

Completar la comprobación positiva pendiente de Turnstile si todavía figura así en la evidencia. Mantener las dos barreras de acceso durante la demostración. Antes de registrar clientes reales: verificar dominio remitente en Resend y DNS correspondiente, revisar identidad/documentación legal y conservación/recuperación, obtener clave/licencia del catálogo cuando se usen agencias reales y autorizar expresamente la apertura. Comprar dominio, activar R2 o cambiar de plan requiere revisión de costos y autorización; no se realizó ninguna de esas acciones.

[Evidencia HTTPS saneada](validation-private-staging-https-2026-11-05.json) · [Verificación previa al despliegue](validation-private-staging-predeploy-2026-11-05.json). Los informes anteriores conservan sus estados históricos locales; el documento actual describe el entorno publicado.

## Solicitud posterior: compartir pruebas

El propietario solicitó una demo por invitación sin credenciales de administrador, con alcance y autorización antes de cualquier cambio de acceso. Se preparó la [propuesta de demo aislada](SHAREABLE_DEMO_PROPOSAL_2026-11-05.md). No se implementó ni desplegó esa apertura; la barrera actual permanece vigente.
