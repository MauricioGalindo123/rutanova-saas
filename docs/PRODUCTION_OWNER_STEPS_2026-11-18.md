# Preparación privada del propietario

Nada de este documento autoriza recursos remotos ni abre la beta. Cuenta exclusiva: `43eac60afc061c365125e19982232791`; aplicación prevista: `rutanova-app`. El propietario confirmó Workers Free el 18 de noviembre de 2026. La API permite inventario, pero facturación responde 403; no es necesario repetir login.

## Archivos locales

Carpeta privada: `C:\BD\RutaNova-SaaS\rutanova-saas\.local-backups\production-private`. Está excluida de Git y restringida mediante ACL a su propietario Windows, SYSTEM y Administradores; no está cifrada por esta preparación.

- `operator.json`: completar nombre legal y dirección de atención reales. `bootstrapEmail` ya contiene el correo indicado por el propietario. RUC opcional. No escribir contraseñas aquí. La aprobación del texto legal y su versión sigue pendiente.
- `worker-secrets.json`: contiene un secreto de autenticación recién generado; completar únicamente las claves de producción correspondientes. Mantener la sintaxis JSON válida. No enviar el archivo ni sus valores al chat, GitHub o capturas. No reutilizar staging/demo.

Las claves de producción todavía no se han cargado en Cloudflare. La lista inicial de beta se limita al correo operador indicado. Añadir negocios requerirá una decisión explícita antes de actualizar ese secreto.

## Brevo Free sin dominio: pasos personales

1. Crear una cuenta gratuita de Brevo, sin introducir tarjeta, comprar créditos, contratar planes ni complementos. Completar con datos reales los controles que solicite el proveedor.
2. En Configuración → Remitentes, dominios e IP → Remitentes, agregar `RutaNova` y `rutanovasaas@gmail.com`. Introducir el código de verificación únicamente en Brevo. No compartirlo ni facilitar la contraseña de Gmail.
3. Comprobar que Correo transaccional está habilitado para la cuenta. Si el proveedor exige aprobación, completar su procedimiento; no eludirlo ni considerar autorizada una cuenta restringida.
4. En SMTP y API → API Keys, crear una clave nueva exclusiva para RutaNova producción. Guardarla como `EMAIL_API_TOKEN` en `worker-secrets.json`; nunca utilizar la clave SMTP en lugar de la API Key.
5. Guardar `EMAIL_FROM` con el remitente exacto aprobado en Brevo. `EMAIL_API_URL` está preparado como `https://api.brevo.com/v3/smtp/email`; el adaptador backend usa `api-key`, sin enviar la credencial al navegador.
6. Avisar cuando estén listos la cuenta, el remitente y la clave. Antes de abrir registros se enviarán pruebas de verificación y recuperación sólo al correo autorizado, con autorización para esos envíos. Se comprobarán recepción, remitente efectivo, enlaces HTTPS, caducidad y revocación de sesiones.

Brevo Free incluye 300 envíos diarios, compartidos entre los usos de esa cuenta; no se contratará capacidad adicional. Al alcanzar el límite puede haber cola o falta de entrega. [Límites oficiales de Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan).

Para remitentes Gmail, Brevo documenta un reemplazo temporal por su dominio `brevosend.com`; esto no autentica gmail.com ni garantiza aprobación o entrega de esta cuenta. Se comprobará el comportamiento efectivo antes de abrir la beta. [Explicación oficial](https://help.brevo.com/hc/en-us/articles/16045394674066-Troubleshooting-Domain-authentication), [crear y verificar remitente](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email).

La cuenta Resend anterior queda intacta. `onboarding@resend.dev` no se utilizará para clientes externos. Cuando exista un dominio propio, podrá autorizarse su configuración con el proveedor elegido, sin comprarlo automáticamente.

## Turnstile exclusivo

Con autorización para crear este widget, el propietario podrá abrir Turnstile en la cuenta exclusiva, elegir modo Managed y hostname `rutanova-app.rutanova-saas.workers.dev`. No usar el widget de staging/demo. Guardar Site Key y Secret Key en los campos homónimos de `worker-secrets.json`. Site Key es pública; Secret Key sólo se valida en backend. Esta guía no crea el widget.

## Pilotos y autorizaciones pendientes

Se propone una duración inicial de 14 días, configurable antes de la apertura, con funciones existentes de Empresa (3.000 envíos/mes, hasta 10 usuarios) y costo cero para el piloto. No son envíos ilimitados. No se cambia el precio comercial del plan Empresa. Renovación y suspensión exigen superadmin verificado, motivo y auditoría; los pagos siguen bloqueados.

Las aprobaciones remotas se solicitarán por separado: D1 vacía, migraciones sobre su UUID, catálogo histórico bloqueado, secretos propios/Turnstile, despliegue cerrado y apertura posterior. No se copiarán cuentas de otro entorno. Tras registrar y verificar la cuenta real del operador será necesaria una autorización independiente para concederle superadmin; no se marcará un correo como verificado artificialmente.

Objetivo de infraestructura: USD 0 dentro de Workers Free. D1 incluye cuotas de lectura/escritura y almacenamiento; se revisarán antes de cada operación. Alcanzar los límites de Free puede interrumpir consultas, sin contratar automáticamente Paid. [Precio de D1](https://developers.cloudflare.com/d1/platform/pricing/), [límites de Workers](https://developers.cloudflare.com/workers/platform/limits/).

La preparación puede avanzar con la aplicación cerrada. No admite datos reales hasta completar correo, Turnstile, información legal, permisos y pruebas HTTPS de ese mismo despliegue. Las 760 agencias históricas se importarán únicamente con autorización expresa y permanecerán bloqueadas públicamente hasta resolver sus derechos de exhibición comercial.
