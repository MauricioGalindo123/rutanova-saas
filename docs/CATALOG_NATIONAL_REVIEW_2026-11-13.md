# Revisión nacional del catálogo de RutaNova

Revisión del 13 de noviembre de 2026. Se analizaron **todas las 760 filas históricas**, no sólo las 676 candidatas. El resultado es una revisión estructural reproducible y un expediente de verificación pendiente. **No se pudo confirmar individualmente la operación actual de las agencias ni obtener una autorización comercial suficiente. Ninguna se habilitó.**

## Resultado por transportista

| Resultado                                                | Shalom | Marvisur | Total |
| -------------------------------------------------------- | -----: | -------: | ----: |
| Registros históricos analizados                          |    565 |      195 |   760 |
| Candidatas estructurales históricas                      |    499 |      177 |   676 |
| Departamento, provincia, distrito y dirección informados |    563 |      195 |   758 |
| Coordenadas numéricas presentes                          |    545 |      195 |   740 |
| Verificada y habilitable por evidencia actual            |      0 |        0 |     0 |
| Operativa con restricciones confirmadas                  |      0 |        0 |     0 |
| Pendiente de confirmación                                |    509 |      191 |   700 |
| Inactiva o cerrada confirmada                            |      0 |        0 |     0 |
| No publicada en el archivo histórico                     |     56 |        0 |    56 |
| Bloqueada por inconsistencias                            |      0 |        4 |     4 |
| Nuevas agencias individualmente confirmadas              |      0 |        0 |     0 |
| Operación actual / retiro en destino confirmados         |      0 |        0 |     0 |
| Habilitable comercialmente con permiso acreditado        |      0 |        0 |     0 |

No publicada significa que la hoja histórica `No_publicadas` la excluía, no que haya cerrado. Cero cierres confirmados significa ausencia de evidencia, no que todas operen. Ubicación completa significa campos presentes; no certifica que la dirección o distrito sean correctos. Las coordenadas no fueron comprobadas físicamente. Candidata estructural no equivale a permiso, verificación actual o disponibilidad para seleccionar.

El importador detectó 0 duplicados exactos; la comprobación independiente por transportista, nombre y dirección normalizados también encontró 0. No se fusionaron puntos diferentes dentro de una ciudad ni se alteraron identificadores estables.

Persisten los cuatro bloqueos documentados: `marvisur_9` (Jesús Nazareno frente a Ayacucho), `marvisur_18` (Chincha Alta frente a Sunampe), `marvisur_25` (Huancayo frente a Chilca) y `marvisur_198` (horario `18:00 PM`). Los seis puntos Shalom publicados con indicadores de origen y destino deshabilitados permanecen pendientes; ese indicador histórico no demuestra cierre.

## Fuentes comprobadas y límites

- [Directorio oficial Shalom](https://shalom.com.pe/agencias): la extracción web inicial obtuvo HTML sin filas legibles. **En una comprobación posterior en navegador, el agente principal buscó Huancayo y observó 12 fichas con nombre, localidad y dirección.** No se resolvieron captchas, consultaron endpoints internos ni eludieron protecciones. Las fichas visibles no se cotejaron individualmente contra las filas del Excel y no certifican operación actual, retiro en destino ni permiso comercial. Por ello no cambian los estados ni los conteos del maestro.
- [Sucursales oficiales Marvisur](https://expresomarvisur.com/sucursales) y [directorio PDF](https://expresomarvisur.com/assets/pdf/DIRECTORIO-ACTUALIZADO-AGOSTO.pdf): la apertura web directa no expuso el directorio completo. En la comprobación posterior del agente principal, el navegador abrió la página con título Expreso Marvisur, sin un listado accesible después de la carga. El buscador devolvió fragmentos indexados, incluido un documento titulado 2026-I y un aviso de documentos. No se trató ese índice como confirmación contemporánea de cada agencia. Tampoco se interpretaron puntos de despacho de Lima como destinos habilitados para retiro.
- [Página pública de Tracking sobre Shalom](https://tracking-peru.com/couriers/shalom): declara 566 puntos y sincronización de 10/11/2026. Es una declaración del proveedor, distinta de las 565 filas del Excel.
- [Página pública de Tracking sobre Marvisur](https://tracking-peru.com/couriers/marvisur): declara 193 puntos y sincronización de 22/10/2026. Difiere de las 195 filas históricas y de las 195 reportadas en la prueba autenticada anterior. No es posible identificar altas/bajas por esa diferencia agregada.
- Una comprobación HTTP adicional quedó esperando aprobación de red y fue cancelada. No se tomó esa tentativa como consulta exitosa. Se cerró la investigación abierta para entregar el expediente sin eludir limitaciones.

Se realizaron **0 consultas autenticadas a Tracking Perú**, 0 operaciones Cloudflare y 0 envíos de solicitudes de permiso. Las cifras de páginas públicas no consumieron la cuota de la API del usuario. No se descargó ni publicó un catálogo actual completo de terceros. **No se declara cobertura nacional operativa completa.**

Los nombres de las 12 fichas observadas fueron: Huancayo Jr Ica, Terminal Los Andes, San Carlos Huancayo, Chilca Huancayo, Chilca Co Leoncio Prado, Av Mariscal Castilla Parq Industrial, Pio Pata, Av Circunvalación Cruce Con Mariategui, Ciudad Universitaria, Pilcomayo, San Agustin De Cajas y Sapallanga. Se conservan como observación general de la interfaz oficial, sin añadir agencias nuevas ni atribuirles verificación operativa individual.

## Distribución histórica

El JSON de revisión y la pestaña Resumen del maestro contienen los 25 ámbitos geográficos informados, incluyendo Callao como ámbito separado. La distribución suma exactamente 565 Shalom y 195 Marvisur. No mide cobertura operativa vigente.

## Documentos y significado de servicios

La [FAQ oficial Shalom](https://shalom.com.pe/faq/envios_preguntas) exige para retiro de personas naturales DNI original y clave de seguridad. Para representación empresarial hay condiciones adicionales de contactos y autorización. No se encontró en esa fuente una regla inequívoca que permita habilitar pasaporte o CE para este formulario Shalom.

El [directorio oficial Marvisur](https://expresomarvisur.com/assets/pdf/DIRECTORIO-ACTUALIZADO-AGOSTO.pdf) enumera DNI, pasaporte y carné de extranjería para enviar y recoger. Por tanto, la identidad del destinatario no sustituye los documentos del remitente ni las obligaciones del negocio al despachar. El formulario de RutaNova solicita datos; no crea una guía del operador.

La [guía oficial de SBS para población refugiada y migrante](https://www.sbs.gob.pe/Portals/3/GuiaPracticaPoblacionRefugiada.pdf) describe el CE actual con nueve dígitos. [SUNAT, parámetro de documentos](https://www2.sunat.gob.pe/pdt/pdtModulos/independientes/p695/TipoDoc.htm) usa hasta doce caracteres alfanuméricos para pasaporte en ese sistema. Son referencias técnicas de formato, no una validación de identidad ni una especificación propia del transportista para todos los documentos extranjeros.

**Retirar un paquete en el destino, recibir un despacho y recoger mercadería en el domicilio son capacidades distintas.** El maestro conserva los indicadores históricos ambiguos y deja sus equivalentes confirmados en desconocido. El helper nuevo no deduce una capacidad a partir de otra.

## Permisos comerciales

| Fuente        | Consulta pública                                                             | Exhibición SaaS / formularios terceros                                                                             | Copia persistente D1 / actualizaciones                                                       | Referencia histórica de pedidos                                |
| ------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Shalom        | Directorio accesible públicamente, sin permiso de reutilización identificado | Pendiente de autorización suficiente                                                                               | Pendiente de autorización suficiente                                                         | Pendiente de condiciones y conservación                        |
| Marvisur      | Directorio y PDF publicados, con límites de extracción observados            | Pendiente de autorización suficiente                                                                               | Pendiente de autorización suficiente                                                         | Pendiente de condiciones y conservación                        |
| Tracking Perú | API requiere clave; la consulta en producto está contemplada en términos     | Debe aclararse que el selector multinegocio no constituye redistribución prohibida y respetar condiciones couriers | No hay permiso específico acreditado para copia completa, caché D1 y actualización periódica | Deben acordarse campos mínimos, plazo y conservación tras baja |

Los [términos de Tracking Perú](https://tracking-peru.com/terms), vigentes desde 17/09/2026 en la página consultada, permiten usar la API en la operación o producto y prohíben revender o redistribuir el catálogo como propio. Remiten además a las condiciones de los couriers. No se infiere de esa cláusula una licencia irrestricta de almacenamiento y redistribución multiempresa. El catálogo sincronizado puede estar desactualizado. Se mantiene `LOGISTICS_CATALOG_CACHE_APPROVED=false`, sin referencia de licencia inventada y sin modo real habilitado.

### Solicitudes preparadas, no enviadas

Dirigir por separado a los canales oficiales de **Shalom**, **Marvisur** y **Tracking Perú**, verificando el destinatario antes de enviar:

> Somos el operador de RutaNova, software peruano multiempresa de gestión de solicitudes de envío. Solicitamos confirmación escrita del permiso para: (1) consultar su catálogo oficial con límites acordados; (2) mostrar nombre, localidad y dirección de agencias autorizadas en formularios de negocios clientes, identificando siempre la fuente; (3) almacenar esos campos e identificadores estables en Cloudflare D1; (4) actualizar incrementalmente el catálogo sin scraping masivo ni elusión; (5) usar el selector dentro de un SaaS comercial, sin vender el catálogo por separado; (6) conservar una referencia mínima de la agencia elegida en envíos históricos tras actualizar o dar de baja un punto. Indiquen campos permitidos, atribución, frecuencia, límites, plazo, revocación, costos si existen, restricciones y contactos de actualización. Necesitamos distinguir despacho, retiro en destino y recojo domiciliario por punto. No se activará la utilización comercial antes de resolver estas condiciones.

Para Tracking añadir: confirmar si se autoriza únicamente consulta directa del backend o también caché temporal/persistente, período máximo, exhibición de resultados a clientes de empresas contratantes, bloqueo de redistribución y conservación de snapshots mínimos por pedido. Para los couriers pedir un directorio exportable autorizado y reglas para detectar cierres/cambios.

## Archivos y reproducción

El original no se sobrescribió. SHA-256: `d68dd7a2997b1fc9e1949cb534478e5e57744969b2840d55b444551533a2a887`.

```powershell
node scripts/catalog-verification.mjs --file 'C:\Users\hp\Downloads\RutaNova_Agencias_Shalom_Marvisur_2026-11-07(1).xlsx'
node --test tests/catalog-verification.test.mjs
```

Los CSV UTF-8 con BOM, JSON maestro y Excel se guardan en `.local-backups/catalog-national-20261113/outputs/national-review/`, excluido de Git. El código y el reporte agregado son versionables; el catálogo real sigue privado y no se incorpora al repositorio ni a D1 remota. El maestro es un expediente de revisión y **no** es un CSV de activación.

El importador D1 ya existente sigue proporcionando IDs estables, revisión previa, digest, importación incremental, permisos de superadministrador y conservación histórica. No se reconstruyó ni se cambió su puerta comercial. `shared/catalog-verification.ts` añade seis estados y capacidades independientes para próximas revisiones; no altera filas, flags existentes ni permisos remotos. Para activar una agencia serán necesarios evidencia vigente, capacidad de retiro en destino acreditada, datos coherentes, permiso comercial suficiente y autorización separada de la operación remota. Una importación nueva deberá ensayarse en copia local y mantener fuera de selección las filas restantes.
