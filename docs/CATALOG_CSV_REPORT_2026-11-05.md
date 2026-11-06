# Catálogo CSV de agencias — 05/11/2026

## Resultado y alcance

Importador preparado y probado localmente, independiente de Tracking Perú. No se desplegó código, no se aplicaron migraciones remotas ni se importó el catálogo a Cloudflare. Los registros reales de investigación permanecen en catalogs/review, excluido de Git.

| Transportista | Filas de investigación | Ubicación completa explícita | Vigentes verificadas | Pendientes |
| ------------- | ---------------------: | ---------------------------: | -------------------: | ---------: |
| Shalom        |                      0 |                            0 |                    0 |          0 |
| Marvisur      |                     31 |                           14 |                    0 |         31 |

“Completa” significa departamento, provincia, distrito y dirección presentes en la fuente; no significa vigencia operativa o licencia confirmadas. Shalom tiene una plantilla de cero filas: no se afirma que carezca de agencias. Marvisur es una selección parcial de oficinas con domicilio, no un directorio nacional completo.

## Fuentes y autorización

- [Shalom — agencias](https://shalom.com.pe/agencias): HTTP 200 con HTML de aplicación, sin filas de agencias. Se abrió el buscador normal y se consultó Lima; no aparecieron registros visibles. La página distingue Agencias y Puntos PRO. No se inspeccionaron ni invocaron APIs internas ni se eludieron protecciones. El aviso reCAPTCHA visible no demuestra por sí solo la causa del resultado vacío.
- [Marvisur — directorio indicado](https://expresomarvisur.com/assets/pdf/DIRECTORIO-ACTUALIZADO-AGOSTO.pdf): HTTP 200 devolvió text/html, no bytes PDF. El buscador conserva una copia indexada titulada Directorio 2026-I(Revisado)(comp), rastreada hace nueve meses según la herramienta consultada. Las 31 filas se transcribieron de esa copia, no de una descarga vigente.
- [Robots Shalom](https://shalom.com.pe/robots.txt): Allow:/ para User-agent:*.
- [Robots Marvisur](https://expresomarvisur.com/robots.txt): Allow:/ y exclusiones /backend/, /macug/ y /api. No se accedió a esas rutas.
- Los términos de transporte de Shalom y la política de privacidad encontrada de Marvisur no aportaron una licencia explícita de reproducción del directorio. Un robots Allow tampoco la concede.

**Reutilización comercial: pendiente para ambos.** No se encontró autorización expresa suficiente; tampoco se afirma que esté prohibida en todos los casos. Solicitar permiso escrito y un archivo oficial actual antes de usar datos reales dentro del SaaS. No hay permiso ni clave de Tracking Perú y el módulo sigue desactivado.

## Calidad de la selección Marvisur

- 31 registros únicos entregados; cero duplicados exactos en el CSV.
- 14 con ubicación completa explícita; 16 sin departamento o provincia completos y cinco con distrito desconocido. No se completaron por geocodificación ni por suposición.
- 31 sin coordenadas y 31 sin estado operativo actual confirmado. Cero cierres confirmados no significa que ninguna agencia haya cerrado.
- Cinco puntos tienen recojo documentado en la copia indexada; en 26 queda desconocido. Esto no acredita que los cinco sigan habilitados hoy.
- Se incluyeron una sola vez las oficinas de Lima reiteradas en las listas del PDF. Los destinos de “Envíos a:” y los mapas no generaron agencias.
- Las dos oficinas de Juliaca tienen direcciones distintas y se conservaron separadas. Un nombre de localidad compartido no implica duplicado.
- Los nombres La Oroya y Huancayo coexisten con distritos postales distintos en las direcciones; se conservaron ambos datos explícitos.
- Los IDs rn-marvisur-* son identificadores locales de RutaNova, marcados local_rutanova. No se presentaron como códigos oficiales. Deben conservarse al editar futuras versiones.
- No es posible comparar esta selección contra un PDF actual completo que no se pudo descargar. No se afirma cobertura nacional completa.

[Informe de calidad estructurado](CATALOG_CSV_QUALITY_2026-11-05.json).

## Archivos

En catalogs/review, solo locales y excluidos de Git:

- shalom_agencias.csv: cabecera UTF-8 con BOM, cero registros.
- marvisur_agencias.csv: 31 candidatas, todas pendientes, estado operativo desconocido.
- agencias_rutanova.csv: consolidado de esas mismas 31 candidatas; no añade filas ficticias de Shalom.

Versionables y separados de los datos reales:

- catalogs/templates/agencias_plantilla.csv: formato vacío.
- catalogs/examples/agencias_sinteticas.csv: dos registros DEMO explícitos para pruebas.
- scripts/catalog-csv-check.mjs: validación local sin red ni base de datos.

Los CSV usan UTF-8 con BOM, comas y CRLF. En Excel se pueden abrir o importar con Datos → Desde texto/CSV, eligiendo UTF-8 y coma si la configuración regional no detecta el separador.

## Integración y seguridad

El panel de superadministrador incorpora validación previa, confirmación y carga del formato verificable. POST /api/admin/logistics/import-csv exige superadministrador, límites de tamaño/filas, revisión de versión y confirmación de la huella del archivo y del contexto de permisos. No necesita API Key.

El permiso real se configura por transportista mediante CSV_CATALOG_LICENSES, exclusivamente en servidor, con referencia documental y concesiones expresas de almacenamiento, uso comercial y consulta pública. Por defecto es {} y bloquea datos reales. Una casilla del importador no activa ese permiso.

La guarda pública comprueba estado, verificación, recojo, fecha de consulta de hasta 90 días y autorización vigente, tanto en listados como al registrar directamente una agencia por ID. Revocar el permiso deja de publicar esas filas. Una nueva referencia de permiso permite reimportar el archivo sin crear otros IDs.

Se reutilizan agencies, locations, services y los identificadores externos. La migración 0009 es aditiva. Importaciones transaccionales, duplicados idénticos omitidos, conflictos rechazados, control optimista de revisión y reintentos idempotentes. No se borran agencias ausentes ni relacionadas con pedidos; los snapshots históricos se conservan. Los formatos CSV/Excel legados quedan limitados a DEMO para que no eludan la autorización nueva. Las altas y ediciones JSON genéricas tampoco pueden publicar agencias reales de Shalom/Marvisur: deben pasar por el importador verificable; se permite mantenerlas inactivas.

La búsqueda existente mantiene transportista, departamento, provincia, localidad, nombre y dirección, con los transportistas habilitados por cada negocio. Se añaden fuente y fecha de consulta al detalle de la agencia seleccionada con estilos existentes. El diseño general, mapa, calendario, RUC opcional y la corrección de delivery sin importes se conservan.

## Antes de habilitar staging

1. Obtener CSV/directorio actual y permisos escritos de cada proveedor. Confirmar si permiten recopilar automáticamente o si deben entregar actualizaciones manuales.
2. Revisar todas las candidatas: oficina física, ubicación, vigencia, recojo y fuente/fecha. Mantener faltantes como desconocidos.
3. Configurar únicamente las autorizaciones efectivamente concedidas en el servidor privado; no reutilizar permisos de Tracking Perú.
4. Confirmar el rol superadministrador del operador. Una cuenta administradora de negocio no basta.
5. Con autorización expresa posterior, verificar cuenta y UUID 6d0ef446-60bf-4528-b14e-8b6d16dbcfd1, obtener respaldo y revisar la aplicación exclusiva de 0009. La D1 ya tiene ocho migraciones: no reutilizar el bootstrap de base vacía. staging:migrate se detiene si detecta una migración adicional no revisada.
6. Tras aprobar destino y cambios, probar el Worker privado y un lote acotado en su plan actual. El ensayo local no certifica el límite CPU remoto para archivos de 500 filas. No activar Paid para resolver un fallo.
7. Importar primero un lote autorizado y revisar fuente/fecha, búsquedas, permisos y mantenimiento de históricos. El catálogo completo requiere la correspondiente autorización de uso e importación. No abrir registros empresariales ni retirar Basic Auth.

La configuración actual de Cloudflare, R2, M&M Barber Supply y el subdominio compartido permanecen intactos.

## Cierre de validación — 06/11/2026

117/117 pruebas completas, cero fallos y cero omitidas. Cinco suites de navegador aprobadas: las cuatro anteriores se ejecutaron completas y el caso nuevo CSV se verificó separadamente en escritorio/móvil tras corregir un selector de prueba. Importación, permisos, concurrencia y D1 reales locales cubiertos en API; los casos UI usan fixtures explícitos. Dos compilaciones/dry-runs y TypeScript correctos; sin despliegue. Evidencia en [validation-catalog-csv-2026-11-06.json](validation-catalog-csv-2026-11-06.json).
