# Formato CSV verificable de RutaNova

Utilizar catalogs/templates/agencias_plantilla.csv. Todas las cabeceras deben estar presentes; los valores desconocidos se dejan vacíos donde se permite. No incluir columnas adicionales. UTF-8 con BOM, coma o punto y coma; hasta 500 filas y 1 MiB. El importador rechaza UTF-8 inválido, fórmulas de Excel, comillas incorrectas y filas con distinto número de columnas.

## Campos

- transportista: shalom o marvisur; también se reconoce Expreso Marvisur.
- id_agencia: identificador estable obligatorio, hasta 100 caracteres. Usar el código oficial cuando exista. Si el curador asigna uno local, conservarlo al cambiar nombre/dirección; no recalcularlo.
- origen_identificador: oficial o local_rutanova.
- nombre_agencia: nombre de la oficina física, nunca una ciudad de una lista de destinos sin domicilio de agencia.
- departamento, provincia, distrito, localidad: valores explícitos; vacíos si la fuente no informa. No convertir barrios en distritos ni completar divisiones administrativas por suposición.
- direccion, referencia: domicilio y referencia física del punto.
- latitud, longitud: decimales con punto o ambas vacías; rangos legales, sin geocodificación inventada. Vacío no es cero.
- tipo_servicio: envio, recojo, envio_y_recojo, acopio, oficina_principal o desconocido. Un rótulo acopio no prueba capacidad de recojo.
- permite_envio, permite_recojo: si, no o desconocido. Desconocido no se guarda como false.
- estado_agencia: activa, cerrada o desconocido.
- estado_verificacion: verificada, pendiente o descartada. Verificada exige comprobación real del curador, no solo haber encontrado una dirección en un índice.
- url_fuente: URL pública HTTPS. En modo real se limita a los dominios oficiales del transportista con permiso documentado.
- fecha_consulta: AAAA-MM-DD, fecha real no futura. No confundir fecha de consulta de una copia indexada con la vigencia del directorio.
- observaciones: límites, discrepancias, evidencia de revisión o procedencia de una copia antigua, hasta 1000 caracteres.

## Autorización

CSV_CATALOG_LICENSES={} por defecto. El operador solo registra una concesión cuando tiene evidencia real, identificada mediante reference, y confirmación de commercialUse, storage y publicDisplay. La configuración puede incluir expiresOn y falla cerrada si es inválida, incompleta o vencida. Nunca copiar una autorización ficticia de los tests a staging.

El permiso vive en configuración privada del servidor; no se toma del CSV ni de una casilla de cliente. Sigue siendo independiente de LOGISTICS_CATALOG_CACHE_APPROVED y de TRACKING_PERU_API_KEY.

Los ejemplos DEMO usan nombres que comienzan con DEMO y fuentes example.test o example.invalid. En producción siguen marcados is_demo=1 y no aparecen como agencias reales.

## Actualizaciones

La clave es transportista+id_agencia bajo un namespace CSV. Una edición conserva el ID D1 y las referencias históricas. No cambiar IDs para corregir direcciones. IDs iguales con versiones contradictorias rechazan el archivo. Agencias equivalentes con IDs distintos requieren revisión; no se fusionan automáticamente agencias de una misma localidad. Las filas ausentes se conservan.

Cada vista previa incluye una revisión y una huella del archivo/contexto de permiso. Si otro lote cambió el catálogo, hay que volver a validar. Una importación simultánea del mismo archivo no duplica agencias. Ante fallo SQL se revierte todo el lote.

Para revisar un archivo local, sin API ni D1:

    npm run catalog:csv:check -- catalogs/review/agencias_rutanova.csv

Luego, en Panel de la plataforma → agencias → Catálogo de agencias por CSV, seleccionar el archivo, validar y revisar todas las observaciones antes de confirmar. Una licencia pendiente bloquea la importación real. Los registros cerrados, no verificados o sin recojo confirmado no se habilitan para compradores aunque existan en el catálogo privado.

Al importar en Excel, conservar id_agencia y fecha_consulta como texto para evitar que se pierdan ceros iniciales o que se transforme el formato ISO de fecha. El CSV no puede imponer tipos de celda a Excel.
