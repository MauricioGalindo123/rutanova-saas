# Antes del ensayo remoto exclusivo de RutaNova

> Estado vigente: staging privado ya desplegado, ocho migraciones aplicadas, secretos configurados y pruebas HTTPS registradas. Ver [despliegue y requisitos actuales](PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Las instrucciones de preparación que siguen son históricas; no volver a crear recursos ni repetir migraciones.

**Autorización posterior vigente:** migraciones exclusivas de staging y Worker protegido permitidos tras verificaciones; sin R2 ni pagos. El modo privado usa logos en D1 y barrera para todas las solicitudes. Ver [estado actual del despliegue privado](PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Los estados previos que siguen abajo son históricos.

Estado 05/11/2026: correo personal de prueba completado. Resend aceptó dos mensajes de activación/recuperación y el propietario confirmó ambos en Gmail. No se compró dominio ni se desplegó RutaNova.

## Comprobado

- Claves privadas guardadas localmente, ignoradas por Git; búsqueda de ambas claves reales en 158 archivos versionables/compilados sin coincidencias.
- 88/88 pruebas de regresión; compilación staging dry-run.
- Flujo backend local con Resend real: activación obligatoria, recuperación de un solo uso, revocación de sesión y contraseña nueva.
- STAGING_RESTRICTED=true y correo exacto del operador como único permitido; formularios requieren su sesión verificada y su propio negocio.
- D1 exclusiva ya existe. No se ejecutaron migraciones remotas.
- Workers.dev, previews, rutas y cron permanecen deshabilitados. M&M intacto.

## Decisiones y pasos pendientes

1. **Autorizar el ensayo remoto privado.** Preparar únicamente el Worker rutanova-staging en la cuenta fijada. Confirmar nombres/UUID otra vez antes de cualquier operación. Crear un Worker, cargar Secrets o aplicar migraciones no queda autorizado por este documento.
2. **Migraciones y secretos.** Aplicar las siete migraciones solo a rutanova-staging-db cuando se autorice. Generar un BETTER_AUTH_SECRET exclusivo; cargar claves privadas y STAGING_ALLOWED_EMAIL como Secrets, sin publicarlos ni reutilizar los de M&M.
3. **Archivos.** El binding FILES reserva rutanova-staging-files, pero R2 no existe y no está autorizado. Resolver ese binding antes de un despliegue; no asumir que compilar crea el bucket. Cualquier activación/suscripción R2 necesita revisión de costos y autorización previa. No sustituirlo por recursos de M&M.
4. **Turnstile real.** Una vez disponible el hostname autorizado con acceso restringido, comprobar desafío real y rechazos de tokens ausentes, vencidos/manipulados/repetidos. Los ensayos actuales de Turnstile utilizan dobles explícitos y no acreditan la pareja real.
5. **Correo en el entorno remoto.** Repetir solo para el correo permitido, con HTTPS y cookies del hostname workers.dev. El resultado local no acredita los permisos o límites CPU de Workers Free; no debilitar contraseñas ni subir de plan por iniciativa del agente.
6. **Logística.** Tracking Perú sigue sin API Key ni permiso confirmado de uso/caché multiempresa. No inventar agencias ni presentar una API simulada como operativa. Resolverlo para validar el catálogo y los envíos por agencia reales; conservar datos sintéticos claramente identificados en cualquier ensayo autorizado.
7. **Apertura posterior.** Mantener bloqueados terceros. Antes de recibir clientes reales, verificar dominio remitente, identidad/canal legal y restantes controles; cambiar restricciones solo con autorización explícita. El dominio propio puede esperar durante la prueba personal con onboarding@resend.dev.

El siguiente ensayo puede utilizar workers.dev sin comprar dominio. El remitente de prueba limita los correos al titular de Resend; no permite abrir registros de terceros. No activar servicios de pago ni modificar recursos ajenos para resolver estos pasos.
