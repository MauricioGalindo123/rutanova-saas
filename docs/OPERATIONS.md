# Operación segura: retención y solicitudes de titulares

## Estado y límites

La programación horaria de Workers ejecuta `runMaintenance`. El valor predeterminado es `RETENTION_MODE=dry-run`: registra conteos y no elimina pedidos, sesiones ni tokens. `maintenance_runs` conserva estado, contador de intentos y lease por hora para evitar ejecuciones superpuestas. Los errores técnicos se registran con un código fijo, sin nombres, teléfonos, documentos, cuerpos ni tokens.

La eliminación de pedidos requiere simultáneamente:

1. El operador configura `RETENTION_MODE=delete` en el entorno autorizado.
2. El administrador de cada empresa habilita su política mediante `/api/privacy/retention`, define un plazo entre los límites técnicos ya existentes de 30–1825 días y envía `acknowledgement: "CONFIRMAR RETENCION"`.

Estos límites son operativos del producto, no plazos legales. Los tenants existentes quedan deshabilitados para eliminación tras la migración. Cambiar el plazo desde la configuración general debe invalidar la aprobación anterior. Deshabilitar una política evita futuras eliminaciones; no recupera registros eliminados.

## Ejecución y verificación

Cada sentencia de borrado vuelve a comprobar la autorización vigente del tenant y el vencimiento. El trabajo se limita por defecto a tres lotes de 500 registros; una ejecución posterior continúa el remanente. Las operaciones fallidas se reintentan como máximo tres veces, con espera corta. Las credenciales y contadores ya vencidos solo se depuran cuando el entorno está en modo `delete`.

`GET /api/privacy/retention` devuelve el plazo, aprobación, modo del entorno y si la eliminación automática está activa. `POST /api/privacy/retention/preview` devuelve los pedidos que vencerían con la política actual, incluso cuando todavía no está habilitada; siempre responde `deleted: 0`. La vista previa requiere administrador de la empresa y no modifica pedidos. Los cron siguen la zona UTC; los vencimientos son duraciones sobre la fecha de creación almacenada, sin reinterpretar la fecha programada de Lima.

Antes de habilitar `delete`: respaldar, comprobar restauración, revisar el plazo con el responsable de tratamiento y ensayar en staging con registros sintéticos vencidos y vigentes, otra empresa sin aprobación y más de un lote. Comprobar `maintenance_runs` y el evento `maintenance.retention`. No activar por defecto como parte de un despliegue.

## Solicitudes de titulares

El formulario `POST /api/public/:slug/privacy-requests` admite acceso, rectificación, supresión, oposición e información. Solicita contacto y descripción limitada; no requiere adjuntos ni documento de identidad. Registra aceptación, versión y fecha y aplica límites persistentes y honeypot. Devuelve solo una referencia de recepción. No permite consultar pedidos por referencia, no exporta datos y no elimina nada automáticamente.

Solo administradores del mismo tenant acceden a `GET /api/privacy/requests` y `PATCH /api/privacy/requests/:id`. El estado `in_progress` o `completed` exige registrar verificación de identidad. El sistema registra la revisión; marcar una solicitud completada no ejecuta por sí mismo una entrega, corrección o eliminación. El responsable debe realizar la actuación autorizada, documentarla y responder por un canal verificado. No marcar completada por el mero envío de un mensaje.

La identidad se verifica por medios proporcionales y fuera del formulario público; no solicitar más información de la necesaria ni adjuntar DNI completo en las notas. Definir responsable, plazos aplicables, escalamiento, canal seguro y conservación del expediente con asesoría. Los datos de solicitudes y auditorías no se eliminan con la retención de pedidos: su política separada está pendiente de aprobación.

## Datos legales externos

`GET /api/legal/config` publica exclusivamente las variables permitidas `LEGAL_OPERATOR_NAME`, `LEGAL_OPERATOR_RUC`, `LEGAL_OPERATOR_ADDRESS`, `LEGAL_CONTACT_EMAIL` y `LEGAL_CONTACT_URL`. Nunca devuelve secretos de correo o autenticación. `configured` indica que los campos mínimos están presentes y tienen formato básico; no verifica una entidad ni certifica legalidad. La URL de contacto debe ser HTTPS. Si faltan datos, se muestran como pendientes: no inventarlos.

`CONSENT_VERSION` y `TERMS_VERSION` en `server/privacy.ts` identifican la versión técnica del aviso. La recepción de un envío guarda `privacy_version`; el alta del negocio registra términos/versiones y aceptación. Una revisión sustancial del aviso requiere nueva versión y revisión del flujo de información y aceptación según su finalidad. La aceptación del envío no autoriza marketing.

## Validación realizada

`node --test tests/operations.test.mjs` usa SQLite temporal y objetos sintéticos. Cubre simulación, aprobación por empresa, lease, reintento, respaldo/restauración, integridad de relaciones y objetos, corrupción y rechazo de sobreescritura. Las pruebas HTTP de los permisos y contratos se integran con la suite general. Ningún resultado local acredita que cron, correo, R2 o procesos legales estén operativos en producción.
