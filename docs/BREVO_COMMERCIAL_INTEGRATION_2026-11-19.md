# Correo transaccional de RutaNova — 19/11/2026

## Verificación realizada

La API Key del archivo privado se utilizó exclusivamente desde el backend de un ensayo local aislado. Brevo aceptó **dos solicitudes transaccionales reales con HTTP 201**, y el propietario confirmó que recibió ambos correos en `rutanovasaas@gmail.com`.

Los mensajes fueron «Verifica tu correo de RutaNova» y «Restablece tu contraseña de RutaNova». Sus enlaces eran locales, se utilizaron automáticamente y ya no se necesitan. No se imprimieron claves, contraseñas, sesiones ni tokens, ni se guardaron enlaces en los reportes. No se enviaron mensajes a terceros.

El archivo privado existe, está excluido de Git y conserva permisos restringidos. `EMAIL_FROM` corresponde al remitente indicado por el propietario; `EMAIL_API_URL` ya estaba configurado como `https://api.brevo.com/v3/smtp/email` y no necesitó corrección. La API Key quedó validada como credencial REST por las dos operaciones de envío aceptadas, además de la confirmación de recepción.

## Permisos de la clave

Brevo denegó la lectura de `account` y `senders` con HTTP 403 y `permission_denied`: esta clave no tiene esos permisos. Se respetó esa restricción; no se solicitó acceso más amplio ni se cambiaron sus permisos. La denegación de lectura no impedía enviar con el endpoint transaccional autorizado.

El remitente verificado se confirmó inicialmente mediante el panel del propietario, y su uso se probó con los envíos. El plan y saldo no fueron visibles para esta clave. Se mantuvo el presupuesto de **dos intentos reales**, sin reintentos ni compra de créditos, dentro de la opción Free elegida por el propietario. No se declara haber verificado por API un saldo o suscripción que la clave no permite consultar.

La configuración de Gmail como remitente no demuestra autenticación de dominio propio. Se conserva la distinción entre remitente configurado, aceptación de la API y recepción en la bandeja. No se prometen entregas futuras ni se habilitan destinatarios de terceros a partir de este ensayo.

## Registro, activación y recuperación

Se ejecutó el backend real del proyecto, compilado desde el código local, con una base SQLite nueva en memoria y esquema productivo. El modo del ensayo fue explícitamente desarrollo/loopback, con restricción al único Gmail autorizado. No se falsearon aprobaciones legales o de producción ni se abrió el Worker comercial.

Resultados aprobados:

- Registro con verificación obligatoria y sin sesión previa.
- Rechazo de destinatario ajeno antes de cualquier envío.
- Registro duplicado con la misma respuesta, una sola cuenta/empresa y sin segundo correo.
- Login rechazado antes de verificar.
- Activación mediante el token realmente generado por Better Auth y login posterior.
- Correo real de recuperación y cambio de contraseña.
- Revocación de la sesión anterior y rechazo del token de recuperación reutilizado.
- Contraseña anterior rechazada y contraseña nueva admitida.
- Sin fallback al buzón de desarrollo; sin agencias, pilotos o pagos ficticios añadidos por el ensayo.

La base local se descartó al terminar. **No se crearon cuentas en Cloudflare.** Esto comprueba el flujo común y la entrega real mediante Brevo; aún no acredita el recorrido de registro HTTPS en el Worker comercial, que sigue cerrado.

## Cambios de código

El transporte existente se extrajo a `server/email-transport.ts`, conservando los gates y fallback de `server/config.ts`. Brevo exige el endpoint exacto, cabecera `api-key`, un destinatario, `sender`, `textContent` y `replyTo`. Tanto Brevo como Resend mantienen timeout de diez segundos; las redirecciones se bloquean y los fallos se convierten en un error genérico sin cuerpo del proveedor ni credenciales.

Se agregaron catorce pruebas del transporte y una regresión completa del flujo de autenticación. **Suite completa: 375 aprobadas, cero fallos y cero omitidas.** Los cinco builds/dry-runs locales también aprobaron. No se repitieron envíos reales durante esas pruebas.

Comandos locales seguros:

```text
npm run production:secrets:check
npm run production:brevo:check
npm run production:brevo:auth-dry
```

El primero sólo inspecciona presencia y estado local; el segundo realiza consultas autenticadas de lectura a Brevo y distingue restricciones de permisos; el tercero simula al proveedor. El ensayo real ya se realizó y su CLI rechaza repetirlo accidentalmente sin nueva autorización.

## Cloudflare: preparación sin carga

Se comprobó por lectura el destino exclusivo:

| Elemento                       | Valor                                   |
| ------------------------------ | --------------------------------------- |
| Cuenta                         | `43eac60afc061c365125e19982232791`      |
| Worker                         | `rutanova-app`                          |
| D1                             | `4fac7878-7ac7-4d63-bda7-37118f4188de`  |
| Versión activa y última subida | `90ffe469-8447-4ce7-8443-bb4e37d1207d`  |
| Tráfico activo                 | 100% a la versión existente             |
| Estado                         | `locked`; salud HTTPS devuelve `closed` |
| Secretos existentes            | 0                                       |

La propuesta selecciona exclusivamente `EMAIL_API_URL`, `EMAIL_API_TOKEN` y `EMAIL_FROM`. Los valores se tomarán en memoria desde el archivo privado y se pasarán por stdin, sin argumentos con credenciales ni copia del archivo completo. No se incluyen el secreto de autenticación, Turnstile, listas de acceso ni otros datos.

`wrangler versions secret bulk` crea una versión **no desplegada** desde la última subida. Antes de ejecutarlo se deberán revalidar versión activa/última, bindings y la configuración exacta que pasó el ensayo. Después se comprobará que sólo se añadieron esos tres secretos y que el tráfico continúa intacto. El comando no carga el nuevo código local; un despliegue de código necesitará autorización independiente.

La carga requiere aprobación expresa del propietario. **No se modificaron secretos, versiones, tráfico ni datos en Cloudflare durante esta preparación.** M&M, staging, landing y demo permanecen fuera de la operación.

## Pendientes para producción

1. Autorizar la carga de esos tres secretos en una candidata no desplegada.
2. Publicar el código seguro y esperar el CI correspondiente antes de proponer su actualización en Cloudflare.
3. Configurar y comprobar Turnstile exclusivo, completar la revisión y aprobación de los avisos legales y preparar las demás credenciales propias.
4. Autorizar después la fase técnica controlada por HTTPS, manteniendo una lista limitada de cuentas de prueba. No abrir registros públicos de negocios hasta aprobar todos los controles.

La beta, pagos, Tracking, R2 y cron siguen cerrados o desactivados. No se ha interpretado el éxito del correo como autorización para abrir el servicio.

Fuentes oficiales consultadas: [envío transaccional](https://developers.brevo.com/reference/send-transac-email), [autenticación con API Key](https://developers.brevo.com/docs/api-key-authentication), [gestión y consulta de remitentes](https://developers.brevo.com/docs/sender-creation-and-management). No se instaló un SDK ni otro servicio.
