# Catálogo Excel de Shalom y Marvisur — integración local

Cierre: 10/11/2026, Lima. Fuente: `RutaNova_Agencias_Shalom_Marvisur_2026-11-07(1).xlsx`, corte 07/11/2026. SHA256: `d68dd7a2997b1fc9e1949cb534478e5e57744969b2840d55b444551533a2a887`. El archivo original no se modificó. Sus celdas y la hoja `Guia` se trataron como datos, nunca como instrucciones ejecutables.

## Resultado real

Se importaron **760 registros reales en una SQLite de ensayo aislada y privada**, reutilizando el importador CSV. No se importaron a D1 remota ni se publicaron en formularios comerciales. El mismo flujo pasó una prueba adicional de Worker y D1 locales con 760 agencias sintéticas.

| Indicador del Excel | Shalom | Marvisur | Total |
| --- | ---: | ---: | ---: |
| Filas importadas localmente | 565 | 195 | 760 |
| Publicadas por la fuente, hoja `Agencias` | 509 | 195 | 704 |
| No publicadas, hoja `No_publicadas` | 56 | 0 | 56 |
| Sugeridas y con recojo informado | 499 | 181 | 680 |
| Candidatas sin alerta pendiente de la fuente | 499 | 177 | 676 |
| Publicadas sin selección sugerida | 10 | 14 | 24 |
| Flag requiere_revision entre publicadas | 6 | 4 | 10 |
| Flag requiere_revision incluyendo no publicadas | 62 | 4 | 66 |
| Activas reales en la importación de cuarentena | 0 | 0 | 0 |

Las 676 son candidatas estructurales del archivo, no agencias publicadas por RutaNova ni una verificación independiente de vigencia. **Las 760 permanecen inactivas y pendientes de verificación en la cuarentena**, con `is_demo=0` y licencia NULL. Son 84 fuera de esas candidatas:56 no publicadas,24 publicadas sin destino y 4 Marvisur sugeridas pero observadas. No se habilitaron registros reales mediante el modo DEMO.

## Calidad y observaciones

- 760 IDs únicos; cero duplicados en el archivo real. La reimportación no duplica ni reasigna IDs. Se conserva `id_agencia` como `external_id`; la clave interna sigue el algoritmo estable del importador CSV. `id_fuente` y ubigeo se conservan como texto.
- 704 publicadas con departamento/provincia/distrito/dirección/coordenadas completos. Entre las 56 no publicadas faltan 20 pares de coordenadas, una dirección y un horario. Se mantienen desconocidos, sin geocodificar ni rellenar.
- 740 pares de coordenadas válidos numéricamente, sin valores fuera de una envolvente amplia de Perú. Eso no verifica límites distritales, ubicación física ni vigencia operativa.
- Se cotejaron **35.720 campos:47 por cada una de las 760 filas** contra la copia importada. Se conservaron servicios, envío/recojo, tipo de punto, teléfonos, correos, horarios, restricciones, observaciones, URL y fecha. Los vacíos se preservan como desconocidos; coordenadas NULL no se convierten en cero.
- La fecha Excel 46333 se normaliza a 2026-11-07; se admite explícitamente el sistema 1900/1904. No se usa la fecha de importación como fecha de consulta de la fuente.
- `Agencias` y `No_publicadas` no contienen fórmulas. Las seis fórmulas informativas de `Guia` no se evalúan ni se importan como agencias. Se rechazan fórmulas en las hojas de datos, macros, relaciones externas y ZIP/XML inválidos.

Los cuatro Marvisur continúan bloqueados, sin corregir por suposición:

| ID | Motivo conservado |
| --- | --- |
| marvisur_9 | Distrito JESUS NAZARENO frente a dirección que indica AYACUCHO. |
| marvisur_18 | Distrito CHINCHA ALTA frente a dirección que indica SUNAMPE. |
| marvisur_25 | Distrito HUANCAYO frente a dirección que indica CHILCA. |
| marvisur_198 | Horario con formato contradictorio 18:00 PM. |

No se completaron huecos en IDs ni se confundieron contadores con agencias físicas. Los 565 Shalom de este archivo difieren de las 566 reportadas en la prueba previa de Tracking Perú; no se inventó una agencia adicional ni se repitió la consulta para conciliarlo. La fuente de esta importación es exclusivamente el Excel entregado.

## Implementación reutilizada

- Panel de superadministrador existente: admite CSV y XLSX, valida antes de guardar y exige confirmación ligada a digest/revisión. `POST /api/admin/logistics/import-workbook` recibe multipart y comparte el motor transaccional CSV; no crea un catálogo paralelo ni requiere API Key.
- Lector OpenXML acotado:2 MiB de archivo/entrada,8 MiB descomprimidos totales, CRC y contenedor validados. El contrato nuevo admite las tres hojas, hasta 1000 agencias y 64 columnas; el importador Excel legado conserva 500/20. No se truncan libros grandes.
- Normalización y almacenamiento con hasta diez fragmentos JSON acotados dentro del mismo `DB.batch` transaccional. Conflictos de ID o revisión revierten la operación completa. Se conservan agencias ausentes e históricos/snapshots de pedidos.
- Nueva migración aditiva `0012_agency_workbook.sql`: `source_metadata`, `source_published`, `destination_suggested`, `requires_review`. Se conserva el significado de los campos previos. El CSV legado no puede borrar las exclusiones/metadatos de un ID importado desde Excel.
- Cuarentena disponible únicamente con opt-in explícito, superadministrador, entorno development y URL loopback. No está disponible en producción o hostname externo. Un campo extra en llamadas JavaScript al helperCSV tampoco puede activar ese modo: los parámetros permitidos se proyectan explícitamente.
- Listado y POST de pedidos comprueban los indicadores, recojo, estado, licencia, procedencia y transportistas habilitados. Forzaractive=1 o manipular un ID no permite seleccionar filas pendientes o no publicadas.

## Selección y cercanía

Se conservan los filtros por transportista, departamento, provincia y distrito/localidad, la paginación y la búsqueda por nombre/dirección/geografía. La búsqueda tolera diferencias de mayúsculas y tildes. Las opciones incluyen nombre completo y dirección; el detalle muestra el nombre completo incluso si el selector nativo móvil corta la opción.

“Usar mi ubicación” solicita geolocalización sólo al pulsar, con permiso del navegador. Ante rechazo/error se mantiene búsqueda manual; los callbacks y solicitudes obsoletos se cancelan al limpiar o cambiar de formulario/modalidad. La posición sólo vive en memoria y viaja en unPOST al mismo backend, sin aparecer en URL, almacenamiento del navegador, pedido o auditoría.

El backend calcula Haversine para todo el conjunto autorizado antes de paginar; amplía los filtros geográficos para incluir distritos vecinos, conservando transportista y búsqueda. Las filas sin coordenadas van al final; no se inventa distancia. Se informa que son kilómetros aproximados en línea recta, no recorrido por carretera. El límite de 2000 candidatas falla explícitamente, sin devolver un orden parcial.

El modo directo de Tracking Perú no usa esta búsqueda y no se consulta para completar datos. En staging la política del navegador permite ubicación sólo en documentos `/form/<slug>` servidos tras la barrera privada; APIs, administración, landing y demo conservan sus restricciones. Si se llega por navegaciónSPA desde otro documento que bloquea geolocalización, puede requerirse abrir/recargar el enlace directo del formulario; la búsqueda manual permanece disponible.

No se cambiaron landing/mapa/colores, RUC opcional, calendario y corte, delivery sin importes públicos, WhatsApp comerciales/empresariales, Kanban, PDF/QR, Excel, notificaciones, personalización ni autenticación.

## Permisos de reutilización

Las URL de procedencia del libro son [Shalom](https://shalom.com.pe/agencias) y [Marvisur](https://expresomarvisur.com/sucursales). No se volvieron a recopilar sus agencias ni se llamó a Tracking Perú.

No se aportó autorización escrita de almacenamiento/reutilización comercial. La revisión de términos localizados de [Shalom](https://flota.shalom.com.pe/faq/tyc) describe servicios de transporte; la [política de Marvisur](https://www.expresomarvisur.com/assets/pdf/POL%C3%8DTICA-DE-PRIVACIDAD-DATOS-PERSONALES.pdf) trata datos personales. Lo consultado no acredita licencia del catálogo. Algunas aperturas directas devolvieron HTML sin texto legible; no se afirma haber verificado exhaustivamente condiciones vigentes ni una prohibición general.

**Publicación comercial y almacenamiento remoto del catálogo real: pendientes.** `CSV_CATALOG_LICENSES` no fue configurado con referencias inventadas. Solicitar a cada operador permiso suficiente para almacenar el directorio en D1, exhibirlo en un SaaS multiempresa, actualizarlo y conservar la agencia elegida en pedidos históricos, además de aclarar atribución, vigencia y restricciones. No se presume que un directorio público o el Excel concedan ese permiso.

## Pruebas y evidencias

La batería completa ejecutada aprobó **257/257 pruebas Node**, cero fallos/omitidas:240 anteriores+17 nuevas. Incluye 760 sintéticas, conflictos/duplicados, fechas, metadatos, historial, transacciones, permisos, flags, proximidad global y pedidos con ambos transportistas. La prueba real del archivo y sus 35.720 campos es un ensayo separado y privado, no una fixture publicada en Git.

La corrida final del 10/11 aprobó conjuntamente las ocho suites de navegador de la aplicación, incluidas las nuevas pruebas explícitas de interfaz de Excel/geolocalización en escritorio y móvil emulado. Los casos de interfaz interceptados con fixtures no sustituyen las pruebas de Worker/D1 local, que también pasaron. Landing y demo aisladas aprobaron sus recorridos. La corrida final distingue los ajustes de presentación y el ensayo del reloj virtual: se deja margen de latencia a la respuesta de hora del servidor y se comprueba la limpieza de fecha cuatro segundos después del corte virtual; las pruebas unitarias comprueban la frontera exacta. No se modificó el calendario de la aplicación. El primer render del tablero local también espera a sus seis registros, conservando el resto de aserciones, porque el arranque en Windows superó el timeout original. No se considera una medición de rendimiento en Cloudflare. El JSON adjunto registra los resultados finales.

TypeScript, builds de aplicación/staging en dry-run, landing y demo preparados. Teléfono físico, navegador habitual con geolocalización real y Turnstile positivo del hostname remoto siguen pendientes; no se presentan como verificados. No se ejecutaron cargas intensivas ni operaciones logísticas reales.

Evidencias locales, ignoradas por Git: `.local-backups/excel-catalog-20261107/` y `test-results/workbook-*`. El Excel real, sus filas, SQLite/SQL de respaldo y credenciales no se publican. El informe estructurado adjunto contiene únicamente resultados sanitizados. Se escanearon archivos versionables/compilados, el índice Git y 24 commits/422 blobs históricos: sin coincidencias con secretos. Se compararon en memoria nueve valores privados sin imprimirlos; los archivos de variables siguen ignorados y no rastreados. La comprobación de 750 direcciones completas de la fuente no encontró copias en los archivos modificados versionables.

## D1, respaldo y despliegue

Última comprobación remota:07/11/2026, cuenta `55dfd9d16af8272ce9a973331b648c83`, Worker `rutanova-staging`, D1 `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`. Ledger y esquema confirmados en 0001–0008; FK sin errores. Versión activa `a36b2546-ccf2-4401-8d2c-ab5c12f95ac4` al 100%. Se requiere nueva comprobación antes de una operación futura, no se supone que permanezca idéntico indefinidamente.

Se exportó por lectura un respaldo SQL privado de esa D1 y se ensayó su restauración en una SQLite local nueva. Sobre la restauración se aplicó 0009→0012 únicamente localmente, comprobando conservación de todos los campos/tablas anteriores y cero violaciones FK. No se ejecutó restore remoto. El respaldo contiene datos privados y sigue excluido de Git; no es un archivo para compartir. [Comandos oficiales D1](https://developers.cloudflare.com/d1/wrangler-commands/).

Pendientes remotas:0009 CSV,0010 cuota directa,0011 operaciones y 0012 Excel. Ninguna fue aplicada remotamente durante esta tarea. Cron sigue apagado, retención dry-run, acceso privado íntegro y Tracking Perú/sincronización/caché persistente desactivados. M&M y sus recursos no se modificaron.

Plan de actualización, todavía sujeto a autorización específica:

1. Reconfirmar cuenta, UUID, plan Free/cuotas, ledger/esquema y versión activa. Comparar pendientes y hashes con `npm run staging:direct:migration-plan`; detenerse ante cualquier diferencia.
2. Tomar respaldo privado nuevo inmediatamente antes del cambio; el ensayo del 7 de noviembre prueba el procedimiento, pero no reemplaza un respaldo actualizado.
3. Presentar y autorizar las cuatro migraciones. Usar Wrangler migrations apply sólo si su lista pendiente coincide exactamente con 0009–0012 y el ledger concuerda con el esquema; así se registra su aplicación. No reproducir 0001–0008 ni usar `staging:migrate --apply`, destinado al bootstrap vacío. No ejecutar SQL manual sin reconciliar el ledger.
4. Verificar estructura, índices, recuentos/históricos y FK. Revertir Worker conservando esquema aditivo si hace falta; no hay down destructivo automático. Cualquier restauración remota requiere revisión/aprobación propia.
5. Con autorización separada de tráfico, desplegar sólo `rutanova-staging` protegido. Ensayar con datos sintéticos. La cuarentena de desarrollo no se habilita en Cloudflare; la carga real requiere permisos documentados suficientes y confirmación de los cuatro registros observados.
6. Medir un lote pequeño antes de autorizar una importación mayor. Workers Free tiene un límite de CPU reducido: el ensayo local no certifica que procesar 760 filas por HTTP quepa en él. No activar Paid para resolverlo. Evaluar el procedimiento D1 revisado fuera del Worker si fuera necesario, con las mismas validaciones/permisos y autorización específica.

No se contrataron servicios, no se crearon recursos remotos y no se activó R2. No se requiere geoservicio pago para Haversine. Los límites compartidos de la cuenta Cloudflare y los permisos comerciales siguen siendo condiciones del siguiente paso; esta integración local no los elimina.

## Uso local reproducible

Desde la carpeta del proyecto:

```powershell
npm.cmd run catalog:workbook:check -- --file 'C:\Users\hp\Downloads\RutaNova_Agencias_Shalom_Marvisur_2026-11-07(1).xlsx'
```

Para el ensayo explícito de cuarentena, agregar `--quarantine-local`. Crea una SQLite nueva únicamente en la carpeta privada ignorada, prueba preview/confirmación/reimportación y no tiene comandos para acceso remoto. No sustituye una autorización comercial.

El commit y resultado del push seguro a `develop` se comunicarán al cierre, sin force push. El estado de la integración en Cloudflare permanece **sin desplegar**.
