# Preparación de despliegue (manual y pendiente)

No se ha desplegado RutaNova ni contratado un dominio o proveedor. El respaldo privado en GitHub es independiente del despliegue. npm run build ejecuta wrangler deploy --dry-run: solo empaqueta y no publica.

1. Obtener autorización de despliegue y confirmar cuenta, entorno y dominio. Crear recursos exclusivos de RutaNova; nunca reutilizar los de otro proyecto.
2. Crear D1 y R2 en la cuenta autorizada; reemplazar el database_id de ceros y bucket_name de wrangler.jsonc. El identificador de ceros solo permite preparación local. No aplicar --remote antes de verificar el destino.
3. Configurar ENVIRONMENT=production, BETTER_AUTH_URL y APP_ORIGIN con el mismo origen público HTTPS cuando se sirva todo en un Worker. Guardar BETTER_AUTH_SECRET como Worker Secret; .dev.vars no se despliega. No usar el secreto local ni dejar origins de desarrollo.
4. Configurar y verificar el adaptador de correo HTTPS (POST {from,to,subject,text}, Authorization Bearer), su contrato, entrega y recuperación. No se ha elegido ni contratado proveedor. Validar entrega, dominio remitente, verificación, expiración y recuperación con ese proveedor antes de operación pública. Configurar TURNSTILE_SITE_KEY y TURNSTILE_SECRET_KEY de un widget autorizado y probar hostname y action shipment: el formulario productivo falla cerrado si faltan.
5. Revisar migraciones en una base staging aislada, ejecutar build, las pruebas y el ensayo de recuperación. Importar únicamente agencias reales autorizadas, con fuente y fecha, sustituyendo DEMO.
6. Completar identidad legal, contratos, aviso de privacidad, canal de derechos, gestión de incidentes, transferencias y políticas de retención y backup. La programación se entrega con RETENTION_MODE=dry-run. Cambiar a delete requiere prueba revisada, respaldo/restauración, política aprobada por cada tenant y autorización operativa; la presencia del cron no autoriza borrar. Completar las variables LEGAL_* con información real del propietario. Ver docs/OPERATIONS.md y docs/RECOVERY.md.
7. Aplicar migraciones y publicar únicamente tras aprobación explícita del usuario y verificación final de recursos, límites y costes. Este archivo no constituye autorización para ejecutar esos pasos.

Los planes no cobran. No hay integración de pagos ni guías oficiales. El panel de plataforma permite gestionar planes, suscripciones y catálogo, y audita acciones; el rol inicial requiere alta y elevación por el operador autorizado. El soporte con acceso excepcional a datos de otra empresa no está implementado.
