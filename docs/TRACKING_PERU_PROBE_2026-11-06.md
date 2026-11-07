# Tracking Perú — prueba autenticada y preparación de staging

Fecha de revisión: 06/11/2026, America/Lima. Estado: credencial y consultas pequeñas verificadas; sincronización y publicación comercial pendientes.

## Resultado real

Se reutilizó TrackingPeruClient. Se hicieron exactamente tres GET autenticados contra https://api.tracking-peru.com: /v1/carriers y la primera página de /v1/agencies para cada transportista, con per_page=5. Las tres respuestas fueron HTTP 200; no hubo reintentos, descarga de otras páginas, guías, pagos ni consultas de envíos.

| Transportista    | Habilitado por el API | Total reportado por pagination.total | Muestra consultada |
| ---------------- | --------------------- | -----------------------------------: | -----------------: |
| Shalom           | Sí                    |                                  566 |                  5 |
| Expreso Marvisur | Sí                    |                                  195 |                  5 |

Los totales son metadatos reportados por el proveedor, no un recuento conciliado mediante descarga completa ni certificación de oficinas vigentes.

| Campo de la muestra              | Shalom | Marvisur |
| -------------------------------- | -----: | -------: |
| Nombre presente                  |    5/5 |      5/5 |
| Departamento presente            |    5/5 |      5/5 |
| Provincia presente               |    5/5 |      5/5 |
| Distrito presente                |    0/5 |      5/5 |
| Dirección presente               |    5/5 |      5/5 |
| Localidad presente               |    5/5 |      5/5 |
| Coordenadas presentes            |    5/5 |      5/5 |
| Recojo declarado habilitado      |    0/5 |      5/5 |
| Recojo desconocido               |    5/5 |      0/5 |
| Fecha de sincronización presente |    5/5 |      5/5 |

Ausente incluye valor vacío o null; no se inventaron distritos ni capacidad de recojo. La comprobación evaluó presencia de fechas, no su antigüedad. Cinco filas de la primera página no permiten extrapolar porcentajes al resto del catálogo ni comprobar ubicación física, cierres o exactitud postal. No se conservaron nombres, IDs o direcciones de la muestra; el informe contiene solo estadísticas.

## Credenciales y consumo

La clave estaba en .dev.vars.staging. Se preparó únicamente TRACKING_PERU_API_KEY también en .dev.vars para el desarrollo habitual. Ambos archivos están ignorados y sin seguimiento de Git. No se modificaron Turnstile, Resend ni flags de autorización. No hay alias VITE de la clave y el navegador no la recibe.

Se consumieron tres respuestas exitosas. Según la [documentación oficial](https://tracking-peru.com/docs#errors), solo las respuestas 2xx descuentan cuota: el consumo atribuible a este ensayo es tres consultas. No se consultó el saldo mensual de la cuenta, ni se asume que queden 997. Los headers rate-limit informan límites por ventana y difieren entre endpoints; no acreditan saldo mensual ni contratación de otro plan.

El plan Gratuito publicado ofrece hasta 1.000 consultas al mes y 30 solicitudes por minuto. No se activaron pagos. La herramienta npm run logistics:probe sin argumentos solo verifica configuración local; --live habilita como máximo tres GET sin reintentos. No repetirla por rutina: cada ejecución real consume cuota.

## Condiciones vigentes y permiso pendiente

Se revisaron los [términos](https://tracking-peru.com/terms), en vigor desde el 17/09/2026, la [documentación](https://tracking-peru.com/docs) y el [OpenAPI oficial](https://tracking-peru.com/openapi.json).

Los términos permiten usar la API en la operación o producto del cliente, prohíben evadir cuotas, consultar envíos ajenos sin relación legítima y revender o redistribuir el catálogo presentándolo como propio. El servicio es independiente de los couriers; sus condiciones también aplican. Su catálogo es una copia sincronizada y puede estar desactualizado.

Interpretación para RutaNova: ese permiso general permite evaluar la integración, pero no confirma expresamente una copia persistente completa en D1, respaldos, redistribución mediante formularios de varias empresas o retención histórica. No se interpreta esa ambigüedad como licencia de almacenamiento. LOGISTICS_CATALOG_CACHE_APPROVED permanece false y LOGISTICS_LICENSE_REFERENCE permanece vacío, tanto en el archivo privado consultado como en la configuración de staging. No se envió ningún mensaje al proveedor.

Solicitar confirmación escrita a hola@tracking-peru.com sobre:

1. Uso comercial en SaaS multiempresa y selección de agencias por compradores.
2. Copia completa o parcial en D1 y respaldos, TTL, frecuencia de actualización, retirada y atribución.
3. Exhibición de nombres/direcciones y retención de los datos de la agencia seleccionada en pedidos históricos.
4. Límites compartidos entre empresas y si el plan gratuito admite estas pruebas comerciales.
5. Si no autorizan copia persistente, consulta directa desde backend, filtros admitidos y eventual caché transitoria.

No habilitar el flag ni inventar una referencia documental hasta recibir esa respuesta.

## Alternativa sin copia persistente

Es técnicamente posible que el backend consulte páginas pequeñas del proveedor y entregue solo los campos necesarios, conservando la API Key en servidor. No se implementó ni activó un proxy público. Antes de hacerlo deben confirmarse el permiso de exhibición y la retención mínima en pedidos, filtros documentados suficientes, límites por IP/empresa y un presupuesto global de consultas. Con 1.000 consultas mensuales, búsquedas por muchos visitantes pueden agotar rápidamente el cupo; no hay fallback automático a un plan de pago. Los campos desconocidos y la capacidad de recojo deben conservarse como desconocidos.

## Staging privado y Worker Secret

La consulta remota de solo lectura confirmó el Worker exclusivo rutanova-staging, versión a36b2546-ccf2-4401-8d2c-ab5c12f95ac4. /login y /api/admin/logistics anónimos responden 401; /login con el gate privado responde 200 y el endpoint administrativo sigue exigiendo sesión de aplicación (401 sin ella). Todas esas respuestas llevan no-store. La comprobación no sustituye un ensayo de inicio de sesión/Turnstile completo.

El inventario remoto confirma que TRACKING_PERU_API_KEY aún no está cargado. Turnstile y Resend siguen presentes. No se subió ni cambió ningún secreto, no se desplegó Worker, no se aplicó SQL y no se importaron agencias.

Destino preparado: Worker rutanova-staging, cuenta 55dfd9d16af8272ce9a973331b648c83 y D1 rutanova-staging-db (6d0ef446-60bf-4528-b14e-8b6d16dbcfd1). No hay R2 en staging y no se tocaron recursos de M&M.

Cuando el propietario autorice una actualización remota, el secreto debe guardarse en Workers & Pages → rutanova-staging → Settings → Variables and Secrets → Add → Secret, nombre TRACKING_PERU_API_KEY. Copiar el valor desde el archivo privado; no introducirlo en vars públicas, código, argumentos de terminal ni capturas. Guardar/desplegar será una acción remota posterior expresamente autorizada.

Nota actualizada: para preparar el secreto sin publicación usar versions secret put; el siguiente comando convencional se conserva como advertencia y NO debe ejecutarse sin autorización de despliegue:

    node --use-system-ca node_modules/wrangler/bin/wrangler.js secret put TRACKING_PERU_API_KEY --config wrangler.staging.json

Wrangler solicita el valor interactivamente y actualiza la configuración remota; ese comando puede generar una nueva versión/despliegue e incluso crear un Worker ausente. No ejecutarlo como una simple verificación. Antes deben volver a comprobarse cuenta, Worker y alcance.

## Para habilitar agencias en formularios

1. Obtener el permiso descrito y confirmar restricciones de uso/atribución.
2. Confirmar recojo y calidad: especialmente distrito y servicios desconocidos de Shalom. No promover localidades a distritos ni asumir recojo.
3. Elegir copia autorizada o consulta directa; mantener el aislamiento y los transportistas habilitados por negocio.
4. Revisar las diferencias pendientes del código respecto del Worker desplegado y las migraciones correspondientes. No ejecutar el bootstrap de una base vacía sobre la D1 existente.
5. Obtener autorización de actualización privada, subir el Worker Secret y solo entonces configurar un permiso real y ensayar un lote limitado, con conciliación de totales y consumo.
6. Probar selección, fecha/corte y registro sintético desde HTTPS, sin abrir registros empresariales públicos. Mantener gate, Turnstile, correo permitido y rate limiting.

El diseño, mapa, RUC opcional, calendario y delivery sin importes públicos no se modificaron en esta fase.

## Validación final

122/122 pruebas aprobadas, cero fallos y cinco casos nuevos sobre página pequeña, paginación incoherente, límite de tres consultas, errores sin reintento y protección de respuestas/credenciales. TypeScript y compilaciones normal/staging en dry-run correctos. Escaneo de ocho valores privados, incluida la API Key de Tracking Perú, sin coincidencias en archivos versionables o paquetes generados. Historial Git sin secretos detectados. No se hicieron más consultas autenticadas tras las tres del ensayo ni cambios remotos. Evidencia estructurada: [validation-tracking-probe-2026-11-06.json](validation-tracking-probe-2026-11-06.json).

Preparación posterior sin despliegue: [TRACKING_DIRECT_STAGING_PLAN_2026-11-06.md](TRACKING_DIRECT_STAGING_PLAN_2026-11-06.md).

Actualización posterior: el propietario autorizó y se completó la carga en una versión NO desplegada, sin cambiar el tráfico activo. El inventario anterior describe el estado previo a esa operación. Resultado: [validation-tracking-secret-upload-2026-11-06.json](validation-tracking-secret-upload-2026-11-06.json).
