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

El negocio configura 30–1825 días. El manejador scheduled elimina registros vencidos por lotes de hasta 5000, limpia sesiones, tokens y contadores vencidos, y registra la ejecución. No hay disparador cron configurado. Debe revisarse su frecuencia, probarse con datos sintéticos y activarse por un operador antes de prometer eliminación automática. Definir además retención de auditorías y copias. El administrador puede eliminar pedidos de su empresa y exportar bajo su plan; la devolución integral y cierre de una empresa requieren procedimiento adicional.

Antes de producción, completar responsable legal y canal para solicitudes de titulares, procedimientos de identidad, plazos, incidentes y transferencias/subencargados. Revisar los borradores legal/PRIVACY.md, TERMS.md y DPA.md conforme a Ley 29733 y DS 016-2024-JUS. Fuente ANPD: https://www.gob.pe/institucion/anpd/normas-legales/6554453-16-2024-jus . No se declara cumplimiento definitivo.

## Copias y restauración

No hay backup automático configurado por este proyecto. Para una copia D1 local, detener el Worker, crear una carpeta protegida fuera de Git y ejecutar desde la raíz:

    npx wrangler d1 export rutanova-db --local --output <ruta-protegida>/rutanova.sql

La copia incluye cuentas y hashes de contraseña, por lo que debe cifrarse, restringirse y retenerse con una política definida. Para ensayar la restauración, usar una base nueva y una configuración de prueba; importar con d1 execute <base-de-prueba> --local --file <copia>. No importar sobre la base operativa sin revisar conflictos y plan de reversión. Comprobar conteos, autenticación, aislamiento y muestras con datos sintéticos. Los logos R2 requieren respaldo separado de objetos y correspondencia de claves; el export SQL no los incluye.

Para D1 contratado, documentar y probar la recuperación Time Travel/retención disponible en la cuenta según la documentación oficial vigente de Cloudflare. Definir RPO/RTO y procedimiento de recuperación de R2. Estos procedimientos remotos no fueron ejecutados; no se han creado ni modificado recursos de producción.

## WhatsApp y configuración por empresa

WhatsApp funciona con una URL wa.me validada. No hay secretos de Meta, automatización de WhatsApp Web, entrega silenciosa ni confirmación de lectura. El mensaje se prepara después del commit en D1. No incluye DNI, domicilio, observaciones, contraseñas ni enlaces que permitan consultar información privada. El usuario puede revisar y enviar manualmente el texto. No registrar URLs wa.me completas en logs: la query contiene el resumen y datos de coordinación.

La opción de copiar y la confirmación pueden permanecer visibles en el navegador del comprador; evitar dispositivos compartidos sin cerrar la pantalla. La retención en D1 no controla copias, portapapeles ni conversaciones de WhatsApp. El negocio debe revisar su aviso, base jurídica y políticas de conversación con asesoría legal. Abrir un enlace no permite verificar que el mensaje se envió ni que el número tiene una cuenta activa.

La configuración de métodos, horarios, excepciones y zonas está vinculada al tenant. No basta con ocultar un método en el frontend: el servidor valida el método habilitado, fecha civil de Lima, zona y asociación del catálogo. La importación Excel es exclusiva del superadministrador y tiene límites de archivo y contenido; no ejecuta fórmulas ni macros.
