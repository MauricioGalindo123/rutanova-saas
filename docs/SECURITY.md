# Seguridad y recuperación

Este MVP requiere revisión operativa y legal antes del uso comercial. Las pruebas de integración ejecutan el Worker real y bases locales aisladas; no equivalen a una auditoría externa.

## Controles implementados

Sesiones Better Auth de siete días con comprobación en base, cookies HttpOnly y SameSite=Lax; Secure en ENVIRONMENT=production. Producción exige secreto de al menos 32 caracteres y URL/origen HTTPS. La recuperación vence en 30 minutos, usa tokens de un solo uso y revoca sesiones. En producción sin correo configurado devuelve 503. Los errores de autenticación no muestran credenciales. El middleware verifica Origin y Sec-Fetch-Site, y CORS usa una lista explícita.

Aislamiento por tenant, roles y permisos revisados en servidor; lotes con recursos ajenos fallan completos. Zod rechaza campos no permitidos. Se limita tamaño de solicitudes y subidas. Rate limiting en D1 comparte contador entre procesos. Los formularios tienen honeypot, consentimiento versionado e idempotencia. R2 solo publica logos validados; no existe endpoint para obtener una clave arbitraria. Las exportaciones CSV escapan celdas que podrían interpretarse como fórmulas.

Las acciones de administración, etiquetas, exportación y eliminación quedan auditadas. Los logs de error tienen identificador de solicitud y plantilla de ruta, sin DNI, teléfonos, contraseñas ni tokens de recuperación. No activar captura de cuerpos o cookies en servicios de observabilidad. El rol de superadministrador se eleva por un operador autorizado, nunca por registro público.

## Desarrollo

No publicar .dev.vars, .env, .wrangler, test-results ni bases temporales. npm run setup genera el secreto local. Nunca usar variables VITE_* para claves. La bandeja GET /api/dev/mail se habilita únicamente con ENVIRONMENT=development y hostname local; no tiene autenticación para facilitar pruebas, y contiene enlaces de recuperación sintéticos. No exponer el servidor de desarrollo mediante túneles o proxy público. Usar cuentas sintéticas en pruebas de navegador.

La prueba de navegador escribe empresas sintéticas en D1 de desarrollo; la suite API usa un almacenamiento temporal separado. Conserva los resultados de prueba únicamente durante el diagnóstico. Revisa npm audit y las actualizaciones. El override de esbuild en package.json corrige un aviso transitivo de drizzle-kit; el generador fue ejecutado con la nueva versión.

## Retención y solicitudes

El negocio configura 30–1825 días como límites técnicos, no como plazo legal universal. La programación horaria está preparada y usa simulación por defecto. Solo elimina con RETENTION_MODE=delete y aprobación expresa de la política del tenant; la migración no habilita a empresas existentes. Revalida autorización y vencimiento en cada lote, mantiene lease por hora y reintenta de forma acotada. La vista previa nunca elimina. Ver docs/OPERATIONS.md. Auditorías, expedientes y copias requieren políticas separadas. La devolución integral y cierre de una empresa requieren procedimiento adicional.

Antes de producción, completar responsable legal y canal para solicitudes de titulares, procedimientos de identidad, plazos, incidentes y transferencias/subencargados. El canal técnico de solicitudes guarda recepción y revisión por tenant; requiere verificar identidad para tramitar/completar y no entrega ni elimina pedidos automáticamente. Revisar los borradores legal/PRIVACY.md, TERMS.md y DPA.md conforme a Ley 29733 y DS 016-2024-JUS. Fuente ANPD: https://www.gob.pe/institucion/anpd/normas-legales/6554453-16-2024-jus . No se declara cumplimiento definitivo.

## Copias y restauración

No hay un respaldo remoto periódico contratado o activado por el proyecto. Se agregaron herramientas locales de respaldo/verificación/restauración y utilidades de exportación R2 con metadatos; ver docs/RECOVERY.md. Su ensayo automatizado usa datos sintéticos y no demuestra recuperación productiva. Para una exportación SQL local complementaria, detener el Worker, crear una carpeta protegida fuera de Git y ejecutar desde la raíz:

    npx wrangler d1 export rutanova-db --local --output <ruta-protegida>/rutanova.sql

La copia incluye cuentas y hashes de contraseña, por lo que debe cifrarse, restringirse y retenerse con una política definida. Para ensayar la restauración, usar una base nueva y una configuración de prueba; importar con d1 execute <base-de-prueba> --local --file <copia>. No importar sobre la base operativa sin revisar conflictos y plan de reversión. Comprobar conteos, autenticación, aislamiento y muestras con datos sintéticos. Los logos R2 requieren respaldo separado de objetos y correspondencia de claves; el export SQL no los incluye.

Para D1 contratado, documentar y probar la recuperación Time Travel/retención disponible en la cuenta según la documentación oficial vigente de Cloudflare. Definir RPO/RTO y procedimiento de recuperación de R2. Estos procedimientos remotos no fueron ejecutados; no se han creado ni modificado recursos de producción.

## WhatsApp y configuración por empresa

WhatsApp funciona con una URL wa.me validada. No hay secretos de Meta, automatización de WhatsApp Web, entrega silenciosa ni confirmación de lectura. El mensaje se prepara después del commit en D1. No incluye DNI, domicilio, observaciones, contraseñas ni enlaces que permitan consultar información privada. El usuario puede revisar y enviar manualmente el texto. No registrar URLs wa.me completas en logs: la query contiene el resumen y datos de coordinación.

La opción de copiar y la confirmación pueden permanecer visibles en el navegador del comprador; evitar dispositivos compartidos sin cerrar la pantalla. La retención en D1 no controla copias, portapapeles ni conversaciones de WhatsApp. El negocio debe revisar su aviso, base jurídica y políticas de conversación con asesoría legal. Abrir un enlace no permite verificar que el mensaje se envió ni que el número tiene una cuenta activa.

La configuración de métodos, horarios, excepciones y zonas está vinculada al tenant. No basta con ocultar un método en el frontend: el servidor valida el método habilitado, fecha civil de Lima, zona y asociación del catálogo. La importación Excel es exclusiva del superadministrador y tiene límites de archivo y contenido; no ejecuta fórmulas ni macros.

## Endurecimiento del formulario y operaciones masivas

Cada intento nuevo requiere un ticket HMAC ligado a empresa e IP, válido 30 minutos, con espera mínima de un segundo y nonce de un solo uso protegido por índice único D1. El ticket no sustituye una prueba contra bots: en producción se exige configurar Turnstile y se valida en servidor su hostname y action shipment. Los fallos del proveedor cierran el alta de pedidos sin consumir cuota; el contenido válido se conserva en la interfaz. Los reintentos idempotentes de pedidos guardados no vuelven a consumir cuota ni requieren una nueva comprobación. No publicar ni registrar los tokens.

Los límites persistentes por cliente/empresa son 3/minuto y 6/hora en Gratis, 6/minuto y 20/hora en Pro, y 15/minuto y 60/hora en Empresa. Son controles técnicos iniciales para revisar con tráfico legítimo; la protección distribuida no elimina todo abuso. No se bloquea globalmente la empresa por actividad de una sola IP. Se audita el límite sin almacenar el cuerpo de la solicitud ni la IP en claro.

La recuperación de cupo por spam requiere administrador activo, confirmación y motivo de 10–300 caracteres. Solo admite pedidos Recibidos de los últimos siete días del mes actual, una devolución por pedido y ledger atómico. Como freno técnico conservador, el cupo directo mensual es el 10 % del límite del plan (mínimo uno); superar ese freno requiere revisión del operador. Esta política operativa debe ser revisada por el propietario antes de producción. El pedido queda Cancelado y marcado; no se borra, no inicia cobros y no altera los límites contratados. Borrar, cancelar o ejecutar retención fuera de este procedimiento no devuelve cupo.

Los lotes y etiquetas aceptan como máximo 100 IDs, deduplican y usan json_each con un único parámetro JSON además del tenant. La comprobación de propiedad y las modificaciones son atómicas; un ID ajeno o ausente rechaza el lote completo. Los snapshots nuevos conservan catálogo al crear o reasignar una agencia. Los pedidos anteriores se rellenan con el catálogo disponible al migrar: no se pueden reconstruir nombres históricos que ya se hubieran sobrescrito.

## Directorio logístico preparado

La sincronización está separada del selector público y requiere superadministrador, clave backend y autorización documentada. Su ritmo y leases se conservan en D1; prepara páginas y publica solo un conjunto completo validado. Nunca envía datos del comprador al proveedor ni expone la clave. Producción no usa DEMO como fallback; un corte del origen conserva la copia permitida anterior y no impide consultar pedidos históricos. Ver LOGISTICS.md y el procedimiento de incidentes INCIDENT_RESPONSE.md. Ningún documento o contacto comercial sustituye la identidad/canal legal pendiente del operador.
