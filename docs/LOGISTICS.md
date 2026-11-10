# Catálogo logístico: integración preparada

Estado al 5 de noviembre de 2026: preparado y probado con fixtures; sincronización real DESACTIVADA. El propietario confirmó que aún no tiene API key ni permiso confirmado para almacenar el catálogo. No se presenta como una integración terminada.

## Fuente evaluada y evidencia real

Tracking Perú es un proveedor independiente, no una API oficial de Shalom o Marvisur. Se revisaron [documentación](https://tracking-peru.com/docs), [OpenAPI](https://tracking-peru.com/openapi.json), [términos](https://tracking-peru.com/terms) y las webs oficiales indicadas. No se encontró una API oficial pública documentada y autorizada en esas referencias; no se investigaron endpoints privados ni se hizo scraping masivo.

Consulta directa del 05/11/2026, 13:28 Lima (18:28 UTC): `/readyz` respondió 200; `/v1/carriers` sin clave respondió 401. Una consulta documentada `/v1/agencies?carrier=...&page=1&per_page=1` respondió 200 por transportista:

| Fuente   | Total reportado por API | Filas consultadas | Agencias importadas en RutaNova |
| -------- | ----------------------: | ----------------: | ------------------------------: |
| Shalom   |                     566 |                 1 |                               0 |
| Marvisur |                     195 |                 1 |                               0 |

Estos son totales declarados por el proveedor en ese momento; no prueban cobertura completa respecto al directorio oficial. No se recorrió ni copió el catálogo real completo sin licencia. Las muestras se inspeccionaron en una carpeta local ignorada, sin publicar un dataset. La lectura de muestra sin clave no se interpreta como autorización para descargar todo o eludir autenticación; la sincronización preparada exige clave y permiso documentado. El GET de detalle queda para verificación posterior con acceso autorizado.

Shalom no informó distrito en su muestra. Se conserva como desconocido; no se deduce un distrito del nombre, ubigeo o dirección. El buscador admite nombre, departamento, provincia, distrito, localidad y dirección, con filtros opcionales para no ocultar registros incompletos.

## Lo que debes hacer personalmente

1. Abrir [Pedir acceso](https://tracking-peru.com/) y solicitar el plan Gratuito con un correo que controles. Los términos indican S/0, hasta 1000 consultas mensuales y 30 solicitudes/minuto, sin tarjeta. No contratar un plan pagado por iniciativa del agente.
2. Revisar las condiciones y consultar a `hola@tracking-peru.com` el uso dentro de un SaaS multiempresa: exhibición en selectores de clientes, caché D1, actualización, conservación ante caída, atribución, retirada y caducidad. Confirmar también restricciones propias de los transportistas y contabilización de las consultas del directorio. La prohibición de redistribuir un producto de datos no se sustituye por una presunción de permiso de caché.
3. Guardar la respuesta/autorización y sus condiciones; no hace falta publicar correos privados en Git. Mantener el catálogo como función de RutaNova, sin exportación independiente ni reventa del directorio.
4. Guardar `TRACKING_PERU_API_KEY` únicamente en `.dev.vars` para desarrollo y en Worker Secrets para staging. No enviarla por chat, ponerla en VITE_* ni guardarla en Git.
5. Solo tras confirmar el uso, establecer `LOGISTICS_CATALOG_CACHE_APPROVED=true` y `LOGISTICS_LICENSE_REFERENCE` con una referencia real al permiso/contrato. La referencia no debe contener la clave.

Texto sugerido para tu consulta (no se envió ningún mensaje):

> Quiero utilizar el catálogo de Shalom y Marvisur en RutaNova, un SaaS multiempresa peruano. Los compradores elegirían una agencia para coordinar un pedido; no revenderemos el directorio. ¿Autorizan guardar y actualizar una copia en D1, mostrar nombres y direcciones en los formularios y conservarla temporalmente ante caídas? ¿Qué atribución, frecuencia, plazo de caché, retirada, límites y condiciones comerciales debemos cumplir? No enviaremos datos de compradores ni crearemos guías en esta fase.

## Funcionamiento implementado

`server/logistics.ts` normaliza únicamente campos necesarios. Descarta el resto del payload (teléfonos/correos de empleados y grandes arrays auxiliares incluidos). Conserva ID externo, ID interno determinista, procedencia, ubicación disponible, coordenadas opcionales, servicios, estado de catálogo y fechas de origen/sincronización.

El panel de plataforma muestra configuración, trabajos y conteos, nunca claves. Solo el superadministrador inicia o continúa sincronización. Cada paso consulta una página de hasta 100 registros; una barrera persistente separa solicitudes del proveedor por al menos 2,2 segundos entre ambos transportistas. La descarga se prepara en tablas temporales D1. Solo al completar y validar todas las páginas se publica en una transacción. El comprador consulta D1, nunca el proveedor ni su clave.

Con los totales observados, una vuelta inicial requeriría aproximadamente 10 GET: dos descubrimientos y ocho páginas; deben confirmarse consumo de cuota y vigencia con el proveedor. No se programa descarga recurrente automática.

Los cambios del origen actualizan filas con IDs estables. Una agencia ausente en una actualización completa pasa a inactiva, no se borra; se conservan pedidos y snapshots históricos. Un fallo, permiso denegado, catálogo cambiante o descarga incompleta mantiene la última copia publicada. 429/5xx tienen espera y hasta tres reintentos, sin bucles infinitos. Se puede pausar y continuar desde el panel.

Las agencias DEMO siguen disponibles solo para pruebas locales. El catálogo público en modo productivo las excluye y el servidor rechaza su selección. No existe fallback automático a datos ficticios.

## Validaciones y limitaciones

Se probaron más de 100 registros/páginas, ambos transportistas con fixtures explícitos, varias sedes de una zona, ubicación/coordenadas ausentes, duplicados, cambios/bajas, fallos de autenticación/límites/red, permisos y snapshots. Las pruebas no prueban una descarga real autorizada.

Pendiente: obtener permiso/clave, confirmar `/v1/carriers` y detalle autenticados, sincronizar todas las páginas reales y conciliar conteos, revisar Lima y provincias con el propietario y comprobar selección/guardado desde staging seguro. El módulo NO crea guías, reserva transporte, cotiza, cobra ni obtiene seguimiento real.

## Actualización autenticada — 06/11/2026

Clave local verificada con tres consultas reales: Shalom reporta 566 agencias y Marvisur 195. Se consultaron solo cinco filas de cada uno; no se descargó ni almacenó el catálogo. En la muestra Shalom faltan distritos y no se declara recojo. La clave aún no está en Worker Secrets. Almacenamiento y exhibición SaaS pendientes de aclaración documental; la sincronización continúa desactivada. Las condiciones y limitaciones anteriores que indicaban clave pendiente son históricas. Detalle y pasos actuales: [TRACKING_PERU_PROBE_2026-11-06.md](TRACKING_PERU_PROBE_2026-11-06.md).

Carga posterior autorizada 06/11/2026: TRACKING_PERU_API_KEY ya existe cifrada en una versión NO desplegada de rutanova-staging. La versión activa sigue sin cambios; no se habilitaron sincronización ni agencias. Ver [verificación de carga](validation-tracking-secret-upload-2026-11-06.json).

Modo directo local implementado 06/11/2026: [funcionamiento, permisos y actualización segura](TRACKING_DIRECT_IMPLEMENTATION_2026-11-06.md). Verificado con 145 pruebas y 6 suites de navegador; sin consultas reales ni despliegue. El planteamiento anterior que indicaba proxy pendiente describe el estado histórico previo. Ahora el modo existe localmente y sigue apagado para datos reales.


## Excel y proximidad — 10/11/2026

El libro suministrado el 07/11 se valida e importa mediante el mismo motor CSV (IDs/digest/revisión/transacción). Nueva metadata en 0012; cuarentena sólo development+loopback+superadmin, siempre inactiva y sin licencia inventada. El catálogo real permanece local; no habilita automáticamente información comercial. El selector admite ubicación opcional, POST sin coordenadas en URL y orden Haversine antes de paginar, incluyendo distritos vecinos. Fuente, conteos, permisos y actualización segura: [informe Excel](CATALOG_WORKBOOK_IMPLEMENTATION_2026-11-10.md).
