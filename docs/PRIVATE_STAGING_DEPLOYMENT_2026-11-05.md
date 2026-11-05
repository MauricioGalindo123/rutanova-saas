# Despliegue privado RutaNova — 05/11/2026

## Alcance autorizado

El propietario autorizó migrar solamente D1 `rutanova-staging-db` (`6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`) y desplegar el Worker exclusivo `rutanova-staging` cuando el acceso esté restringido y las verificaciones completas. Autorizó publicar los cambios seguros en GitHub develop sin force push. No autoriza planes de pago, R2 ni recursos de M&M.

Workers Free fue confirmado nuevamente por el propietario. La API billing devuelve403 y no se amplió el alcance OAuth; se mantuvo la confirmación del dashboard del propietario. El límite Free de100000 solicitudes/día es de la cuenta y se comparte con sus Workers; los ensayos son acotados, sin carga. El límite CPU publicado es10ms por invocación: el ensayo HTTPS deberá comprobar autenticación real sin debilitar el hash ni contratar un plan.

## Protección

La URL prevista es `https://rutanova-staging.tiendamm.workers.dev`. Preparada con `run_worker_first=true`, `STAGING_HTTP_GATE=true` y `STAGING_RESTRICTED=true`. Todo documento, imagen, asset y API pasa por la misma barrera Basic sobre HTTPS, con contraseña aleatoria de alta entropía. Producción restringida sin configuración completa responde503 sin contenido privado. Credenciales incorrectas o ausentes reciben401; respuestas autorizadas no se guardan en caché pública.

Las credenciales no se imprimen: usuario = valor privado STAGING_ALLOWED_EMAIL; contraseña de la barrera = STAGING_HTTP_PASSWORD en el archivo local ignorado. No es la contraseña de Gmail ni de Cloudflare. Después de atravesar esa barrera, la cuenta SaaS sigue requiriendo su activación por correo. Solo el Gmail autorizado puede registrarse, iniciar sesión, recibir activación/recuperación y usar su formulario con sesión verificada. Previews, rutas personalizadas y cron deshabilitados.

## Sin R2 ni API logística

Se eliminó el binding R2 solo de staging. Los logos conservan rutas, validación y máximo2MiB mediante almacenamiento D1 por fragmentos128KiB, con escritura transaccional y respaldo/restauración incluidos. Sin el flag de staging se mantiene R2 normal. No se contrató ni activó R2.

Tracking Perú permanece sin clave/licencia, aprobaciónfalse y sin sincronización. Las agencias DEMO de migración están marcadas is_demo=1 y producción las excluye; no se presentan como reales.

## Verificaciones previas

- Cuenta, subdominio y nombres exclusivos comprobados por metadatos.
- D1 remota reporta vacía; el ejecutor vuelve a comprobar esquema y UUID antes de aplicar.
- Ocho migraciones revisadas, incluida reconstrucción de shipments que conserva columnas; ver revisión específica.
- Widget Turnstile consultado por API: Managed, hostname y Secret Key coincidentes. La respuesta pública del informe contiene solo booleanos; validación de token real pendiente del ensayo HTTPS.
- API Key anterior de Resend revocada por el propietario tras exposición en el título de una nota; nueva clave Sending access guardada localmente. Una prueba técnica al único Gmail autorizado fue aceptada por Resend. No se imprimió la clave nueva.
- Mapa/estilos/diseño aprobados sin cambios; SHA del mapa4369c90428ca3f3d6f1ce4ad1cb1addfd9a78d1c691d39597d09c045e86308da. RUC opcional.

Este documento describe la preparación. El resultado efectivo de migraciones, GitHub, despliegue y pruebas HTTPS se registrará al completarse; una dirección prevista no acredita un Worker ya desplegado.

## Resultado previo al despliegue

Ocho migraciones aplicadas a la D1 exclusiva; quick_check=ok, cero violaciones FK, cero usuarios/empresas/pedidos iniciales. 102/102 pruebas y las tres suites de navegador aprobadas, incluidas escritorio/móvil. Ambas compilaciones correctas. Gate probado con el bundle completo y assets; logos de 2MiB verificados en workerd/D1 local real. Repositorio GitHub confirmado privado y sin cambios remotos ajenos. Evidencia sin secretos en validation-private-staging-predeploy-2026-11-05.json.
