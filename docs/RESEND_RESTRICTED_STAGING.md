# Resend: ensayo restringido sin dominio propio

> Estado vigente: staging privado ya desplegado, ocho migraciones aplicadas, secretos configurados y pruebas HTTPS registradas. Ver [despliegue y requisitos actuales](PRIVATE_STAGING_DEPLOYMENT_2026-11-05.md). Las instrucciones de preparación que siguen son históricas; no volver a crear recursos ni repetir migraciones.

Estado 05/11/2026: el propietario creó Resend Free y recibió una prueba en el Gmail de su cuenta. Autoriza usar `onboarding@resend.dev` exclusivamente con ese destinatario, sin comprar dominio ni desactivar activación. El Worker de RutaNova todavía no está publicado.

## Configuración privada

En `C:\BD\RutaNova-SaaS\rutanova-saas\.dev.vars.staging`, mantener activas (sin `#` inicial) estas variables. Reemplazar los marcadores personalmente, nunca en el chat:

```dotenv
EMAIL_API_URL=https://api.resend.com/emails
EMAIL_API_TOKEN=TU_API_KEY_PRIVADA
EMAIL_FROM=onboarding@resend.dev
STAGING_ALLOWED_EMAIL=EL_GMAIL_EXACTO_DE_TU_CUENTA_RESEND
```

`STAGING_ALLOWED_EMAIL` acepta un solo correo exacto, sin alias ni direcciones adicionales. Se guardará como Secret de staging para evitar incluirlo en código público. El archivo local no se carga automáticamente con el desarrollo habitual ni se sube por sí solo. No modificar `.dev.vars` ni recursos de M&M.

La cuenta Resend debe permanecer en Free. Se publican 3000 correos/mes y máximo 100/día; cada prueba cuenta para esos límites. No contratar extras, pago por uso ni un dominio. [Precios oficiales](https://resend.com/pricing).

## Comprobaciones seguras

```powershell
npm run staging:secrets:check
npm run staging:email:check
```

Ambos comandos, sin argumentos adicionales, son locales: no imprimen valores ni destinatarios, no envían correo y no despliegan. El segundo comprueba exclusión de Git, restricción activa, destinatario configurado, endpoint oficial y remitente de prueba. Si no detecta variables, revisar la carpeta, quitar `#` de las líneas y guardar el archivo.

El ensayo de envío explícito es:

```powershell
npm run staging:email:check -- --send-test
```

Envía **un correo al único destinatario configurado**, utilizando el adaptador backend de RutaNova y la API de Resend. El asunto advierte que el enlace es sintético y no tiene validez; no crea una cuenta ni un token de activación. No ejecutar repetidamente: cada ejecución explícita puede enviar otra prueba y consumir cuota. El script se detiene antes de hacer red si la configuración está incompleta.

`providerAccepted=true` solo confirma aceptación por la API, no entrega en Gmail ni flujo completo de activación. Confirmar recepción en Gmail y estado Delivered en Resend → Emails/Logs. No compartir el contenido de claves ni URLs reales de activación/recuperación. No hace falta ampliar los permisos de una API Key de envío para consultar el dashboard personalmente.

## Ensayo completo realizado desde el backend

La configuración privada pasó las comprobaciones. Las tres variables EMAIL estaban comentadas aun con valores guardados; se activaron sin imprimirlos.

Resultado del 05/11/2026: **dos mensajes aceptados por Resend real, únicamente al correo autorizado**, desde una instancia workerd/D1/R2 completamente local y aislada. El backend generó los enlaces reales de esa instancia. El transporte de prueba observó esos enlaces exclusivamente en memoria, reenvió los mensajes a Resend y después los usó para comprobar:

- alta sin sesión y login rechazado antes de activar;
- activación con token generado por Better Auth y posterior acceso;
- solicitud de recuperación y cambio de contraseña;
- token de recuperación reutilizado rechazado;
- sesión anterior revocada, contraseña anterior rechazada y nueva contraseña aceptada;
- ningún fallback al buzón de desarrollo ni correo enviado a terceros.

La instancia local ya fue cerrada. Los enlaces recibidos son del ensayo local y ya fueron usados automáticamente; no acreditan un sitio publicado. La aceptación HTTP 200 por Resend no prueba por sí sola la entrega a Gmail. El propietario confirmó la recepción de ambos mensajes en Gmail, sin compartir enlaces. La entrega del ensayo queda confirmada.

Regresión: **88/88 pruebas**, compilación staging dry-run correcta. Evidencia sin valores privados: [validation-resend-2026-11-05.json](validation-resend-2026-11-05.json).

El comando de repetición, solo cuando se decida enviar otros dos mensajes, es:

```powershell
npm run staging:email:auth-test -- --send-auth-test
```

Requiere primero `npm run build:staging` para utilizar el código compilado actual. Sin ese flag no envía. La variante `--dry-auth-test` verifica el mismo flujo con transporte simulado y cero envíos. Nunca carga datos reales de empresas ni usa D1/R2 remotos; no necesita ampliar permisos de lectura de la API Key. Los tokens y contraseñas temporales no se imprimen ni se guardan en el informe.

## Restricciones preparadas en el backend

`wrangler.staging.json` fija `STAGING_RESTRICTED=true`; sin un `STAGING_ALLOWED_EMAIL` válido la configuración falla y no habilita acceso. La restricción aplica al registro, login, reenvío de activación, recuperación, perfiles/sesiones existentes y alta de colaboradores. También se comprueba el destinatario justo antes de enviar correo o escribir el buzón de desarrollo.

Las rutas del formulario (configuración, challenge, agencias y POST de envíos, incluidos reintentos) requieren la sesión verificada del operador y el slug de su propia empresa. Los tokens de activación/recuperación de terceros se rechazan; Better Auth conserva su validación criptográfica, vencimiento y un solo uso.

La verificación de correo sigue obligatoria. El flag está limitado a staging: los entornos habituales que no lo configuran conservan sus funciones. No se alteró el diseño ni el RUC opcional.

## Qué se podrá probar después en workers.dev

No es necesario comprar dominio para un ensayo privado del sitio en `rutanova-staging.tiendamm.workers.dev` y envío solo al Gmail de la cuenta Resend. `onboarding@resend.dev` no permite enviar a terceros; se verificará un dominio remitente antes de abrir registros de otros usuarios. [Restricción oficial](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

El siguiente despliegue requiere autorización específica y revisión de bindings, migraciones y acceso restringido. `workers_dev=false`, `preview_urls=false`, rutas y cron siguen vacíos. No se ha creado Worker ni R2. La D1 exclusiva sigue sin migraciones remotas.

Para validar el flujo real en el futuro se usarán exclusivamente el correo autorizado y datos sintéticos: crear cuenta, comprobar rechazo de login sin activar, recibir/abrir activación, iniciar sesión, solicitar recuperación, cambiar contraseña y comprobar que el token usado y las sesiones previas dejan de servir. Probar el widget real en su hostname autorizado y rechazos anónimos directos. No confundir la prueba aislada de entrega con ese ensayo completo.

## Cuando exista un dominio remitente definitivo

Verificarlo en Resend, crear una clave de envío específica con el dominio restringido, cambiar `EMAIL_FROM` y rotar/configurar el Secret correspondiente tras autorización. Mantener el modo restringido hasta una decisión expresa de apertura. Comprar el dominio, activar R2 o subir de plan necesitan revisión previa de costos.

Próxima revisión: [requisitos antes del ensayo remoto](STAGING_READINESS_REVIEW.md). No se autorizó el despliegue.
