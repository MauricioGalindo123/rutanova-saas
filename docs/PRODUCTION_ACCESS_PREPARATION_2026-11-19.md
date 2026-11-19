# Preparación de acceso HTTPS autorizado — RutaNova

## Estado remoto comprobado por lectura

Cuenta exclusiva `43eac60afc061c365125e19982232791`; Worker `rutanova-app`; URL https://rutanova-app.rutanova-saas.workers.dev; D1 existente `4fac7878-7ac7-4d63-bda7-37118f4188de`.

La versión `90ffe469-8447-4ce7-8443-bb4e37d1207d` conserva el 100 % del tráfico y `locked`. Health devuelve `closed`. La última candidata sigue siendo `cfdadc12-4cce-4bf2-b71a-2a19cb791b10`, con los tres secretos de correo y sin tráfico. No se ejecutaron escrituras remotas durante esta preparación.

El inventario Turnstile respondió HTTP 200: un widget en esta cuenta y ninguno asociado a `rutanova-app.rutanova-saas.workers.dev`. No se imprimieron ni guardaron claves de otros widgets ni se modificaron. El [plan Turnstile Free](https://developers.cloudflare.com/turnstile/plans/) permite hasta 20 widgets; la propuesta utiliza uno adicional, con costo objetivo USD 0 y sin cambios de plan. Se debe renovar el inventario antes de crearlo.

## Turnstile comercial propuesto

- Nombre: `RutaNova comercial`.
- Cuenta: la exclusiva indicada arriba.
- Único hostname: `rutanova-app.rutanova-saas.workers.dev`, sin protocolo, rutas ni wildcard.
- Modo: Managed. Región: world. Pre-clearance: `no_clearance`.
- Sin funciones Enterprise, sin modificar el widget existente.
- Guardar las dos claves devueltas únicamente en `worker-secrets.json`, dentro de la carpeta privada ignorada y con permisos restringidos.
- Crear el widget NO incluye cargar claves en Workers, desplegar código ni cambiar tráfico.

Propuesta privada: `.local-backups/production-private/TURNSTILE_CREATE_PROPOSAL.json`. [API oficial de creación](https://developers.cloudflare.com/api/resources/turnstile/subresources/widgets/methods/create/). Si la API rechaza el permiso de escritura, detenerse sin ampliar permisos y coordinar la creación manual del mismo widget mediante el [dashboard](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/).

No se ha probado aún un token de ese widget: todavía no existe. La verificación real futura necesitará un desafío manual fresco en el hostname exacto; no se usarán claves de prueba ni excepciones de validación. El backend conserva validación Siteverify de hostname, acción `registration`, éxito booleano y fallo cerrado; ahora rechaza redirecciones del proveedor.

## Autenticación independiente

El `BETTER_AUTH_SECRET` local existe, pasa la comprobación de longitud/diversidad y no coincide con los secretos de los dos entornos locales disponibles comparados dentro del proyecto. No se imprimió ni se regeneró. Esto comprueba esos archivos locales; no pretende inspeccionar credenciales remotas de otros proyectos.

La propuesta carga únicamente `BETTER_AUTH_SECRET` en una nueva versión NO desplegada desde la candidata Brevo actual. Mantiene el Worker activo cerrado, el 100 % del tráfico anterior y los tres secretos de correo de la candidata. El payload se identifica con una huella privada y se enviará por stdin con logs desactivados, después de autorización independiente y revalidación de versiones. No se incluye Turnstile ni la allowlist en esa operación.

Propuesta privada: `.local-backups/production-private/AUTH_SECRET_UPLOAD_PROPOSAL.json`. Una rotación futura puede invalidar sesiones; no se debe regenerar o sustituir el secreto durante un despliegue rutinario.

La lista local contiene sólo el correo operador autorizado. No se añadieron terceros ni se cambió la configuración remota.

## Fase local `verification`, anterior a la beta

El modo beta existente admite colaboradores de pilotos y formularios por slug. Por eso no se utilizará para la primera prueba exclusiva de autenticación.

Se preparó una fase `PRODUCTION_RELEASE_MODE=verification`, sin activarla en la configuración local de Wrangler ni en Cloudflare:

- Requiere origen HTTPS exacto, D1 de finalidad productiva, credenciales, correo y avisos realmente aprobados, igual que el gate de beta.
- Sólo sirve páginas de acceso, avisos legales, assets necesarios y las rutas de registro, sesión, activación, recuperación y logout.
- Formularios, API públicas de pedidos, usuarios/colaboradores, configuración, administración, pagos y demás operaciones siguen bloqueados antes de llegar a la aplicación.
- Admite únicamente los correos de la lista privada, sin ampliarla por pertenencia a un piloto. Una cookie de un correo retirado se rechaza.
- Filtra destinatarios de JWT de verificación y de tokens de recuperación; Better Auth conserva la validación criptográfica, caducidad y uso único. No admite HEAD en callbacks con efectos.
- El login dirige a `/comprobacion`, con estado de sesión, recuperación y logout, sin cargar el panel.
- El registro mantiene Turnstile, consentimiento, límites por cuenta/IP, presupuesto de correo y validaciones. No usa el módulo de invitaciones DEMO ni datos de otros entornos.

Esta fase es código local. La versión activa no la contiene. Al pasar después a beta aumentará la superficie disponible, incluidos formularios de pilotos; ese cambio tendrá revisión y autorización propias.

## Avisos privados para revisión

`production:legal:prepare` genera `PRIVACIDAD.md`, `TERMINOS.md`, `TRATAMIENTO.md`, `LEEME.md` y un manifiesto en `.local-backups/production-private/legal-review-20261119`. Los textos reproducen las secciones del componente productivo existente y seleccionan Brevo. Incluyen los datos reales del archivo operador exclusivamente dentro de la carpeta privada. El generador no ejecuta JSX ni modifica flags de aprobación; rechaza estructuras desconocidas para evitar un aviso parcial.

Versión propuesta: `2026-11-19-controlled-v1`. El RUC sigue opcional. El llenado de identidad y domicilio NO aprueba su publicación ni acredita cumplimiento. Quedan para revisión del propietario los textos exactos, publicación de identidad/domicilio, finalidades, roles, canal de derechos, conservación de cuentas/pedidos/copias, incidentes y las entidades/transferencias de Cloudflare y Brevo. No se promete residencia exclusiva en Perú ni eliminación automática.

La revisión debe considerar el [reglamento vigente informado por la ANPD](https://www.gob.pe/institucion/anpd/campa%C3%B1as/128319-nuevo-reglamento-de-proteccion-de-datos-personales) y su [publicación oficial](https://busquedas.elperuano.pe/dispositivo/SE/2349653-1). Este paquete no certifica cumplimiento ni sustituye el acuerdo aplicable con cada negocio. Los procedimientos y plazos pendientes deben quedar definidos antes de incorporar datos de clientes en una beta.

## Secuencia exacta de autorizaciones futuras

1. **Crear sólo el widget** descrito y guardar sus claves localmente. Mantener aplicación cerrada.
2. **Cargar sólo el secreto de autenticación** en una candidata no desplegada. Conservar tráfico y correo.
3. Tras verificar el widget y sus claves, **autorizar por separado su carga** y la allowlist mínima, especificando exactamente los campos de cada operación.
4. Revisar/aprobar la versión legal y la publicación de los datos del operador. Preparar esa configuración sin abrir acceso; cualquier carga remota requiere su aprobación específica.
5. Publicar el código seguro mediante push aprobado y obtener CI del commit exacto. Después, proponer de forma independiente la subida del código como versión cerrada y revisar bindings/secretos/artefactos.
6. Antes de habilitar `verification`: renovar respaldo D1 y restaurarlo localmente, verificar esquema/integridad, revisar cuota de correo y congelar destinatario, procedimientos y presupuesto de prueba. Proponer separadamente el cambio de configuración/tráfico.
7. La propuesta de prueba real debe identificar que el registro creará una cuenta, empresa y piloto sintéticos en la D1 productiva exclusiva, además de sesiones/tokens/auditoría; máximo inicial propuesto: dos correos al Gmail autorizado, activación y recuperación, sin reintentos automáticos. No crear estos registros hasta aprobar esa fase.
8. Ejecutar manualmente Turnstile, comprobar bandeja, activación, cookies Secure/HttpOnly/SameSite, login y recuperación; verificar revocación y tokens usados, rechazo de cuentas ajenas y bloqueo de formularios/panel. No imprimir enlaces/tokens/contraseñas. Si falla un gate, volver al modo cerrado mediante procedimiento previamente autorizado, conservando D1 y evidencias.
9. La beta gratuita requiere otra aprobación: lista de pilotos, vigencias, formularios disponibles, canales de privacidad y criterios de aceptación. No implica apertura del registro general, pagos ni catálogo real.

No se requieren migraciones para estos cambios de código. No se habilitan cron, Tracking Perú, R2, pagos ni servicios de pago. M&M, staging, landing y demo permanecen fuera del alcance remoto.

## Verificación local y límites

Las regresiones nuevas cubren whitelist de métodos/rutas, HEAD de callbacks, correos ajenos, tokens ajenos, cookie retirada, flujo real del backend con SQLite en memoria y proveedores simulados, recuperación y retorno a locked. Las pruebas de preparación verifican secretos débiles/reutilizados, claves Turnstile de prueba y extracción completa de los tres avisos.

El ensayo de navegador simula todas las APIs y Turnstile, bloquea la red externa y comprueba registro/login/recuperación/logout a 1440 y 390 px sin overflow. Sus capturas locales están en `test-results/access-verification`; no acreditan aún un registro HTTPS real ni validación del widget comercial.

Resultados finales: **381 pruebas aprobadas, cero fallos y cero omitidas**; cinco builds/dry-runs correctos (app, staging, landing, demo y producción). Pasaron el navegador de acceso a 1440/390 px y la regresión de beta existente, incluidos pilotos, errores/permisos y avisos legales. La revisión estática acotada no encontró escapes accionables en las rutas de verification. Se escanearon 352 archivos de código/documentos contra las credenciales privadas presentes sin coincidencias. Los avisos privados conservaron acceso sólo para el usuario Windows, SYSTEM y Administradores y están ignorados por Git.

El primer intento de suite completa dentro del entorno restringido no pudo conectar a puertos locales (`EACCES 127.0.0.1`); se repitió con autorización de ejecución fuera de esa restricción y se obtuvo el resultado de 381/381 anterior. No se cambiaron límites, aserciones o pruebas existentes para resolverlo.

Los logs y capturas locales están excluidos de Git. El CI previamente aprobado corresponde a `127a8e6`; esta preparación necesita su propio push aprobado y CI antes de proponer un despliegue. Ningún build/dry-run publica Cloudflare.
