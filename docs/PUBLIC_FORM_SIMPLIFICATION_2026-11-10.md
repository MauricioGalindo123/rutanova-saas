# Formulario público simplificado — 10 de noviembre de 2026

Estado: implementación local; no despliegue ni migraciones remotas.

## Referencia observada

Se abrió https://www.latam5s.com/form?merchant=u_vfmlSJdjD en un navegador real. La pantalla accesible se tituló «Envío - MAE Moda para ti» y mostró el negocio, un aviso de corte, un campo WhatsApp con +51 y el botón «Agendar y ver resumen». No se introdujeron datos, no se registró nada y no se observó un recorrido posterior. Las tarjetas, el buscador y la confirmación de RutaNova responden a los requisitos del propietario; no se atribuyen a la referencia. No se copió código ni identidad visual.

## Antes y después

| Área                 | Experiencia anterior                                               | Experiencia nueva                                                                                                |
| -------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Encabezado           | Nombre del negocio repetido y secciones numeradas                  | Logo/nombre del negocio una vez; título «Agenda tu envío» e instrucción breve                                    |
| Destinatario         | Nombre/teléfono y ambos campos de documento siempre visibles       | Nombre y WhatsApp con +51; documento opcional desplegable                                                        |
| Método               | Selector largo                                                     | Tarjetas de radio con sólo los métodos habilitados; se conserva Olva si está habilitado                          |
| Agencias             | Tres filtros geográficos, búsqueda y selector de agencia separados | Buscador con sugerencias de nombre, localidad y dirección; filtros y cercanía secundarios                        |
| Geografía de agencia | El comprador recorría selectores                                   | Departamento/provincia/distrito e ID se toman exactamente de la agencia elegida; un distrito vacío no se inventa |
| Delivery propio      | Datos de cobertura y dirección                                     | Se mantienen cobertura/dirección/referencia; ningún precio público, incluso si está configurado internamente     |
| Calendario           | Un calendario con reglas por negocio                               | El mismo calendario y acceso a próxima fecha; no cambia la hora de corte ni se selecciona fecha sin confirmación |
| Notas                | Área de texto siempre visible                                      | Nota opcional desplegable                                                                                        |
| Confirmación         | Código/resumen y apertura automática de WhatsApp                   | Código y resumen visible; botón manual de WhatsApp; «Registrar otro envío»                                       |

No se eliminaron datos del contrato del servidor. Se agruparon campos opcionales y se automatizó la geografía de la agencia. El cuerpo continúa enviando el teléfono nacional al contrato actual; pegar +51 o 0051 normaliza el campo y evita duplicar el prefijo.

## Capturas

Directorio local: `test-results/` (excluido de Git).

- Antes, escritorio: `public-form-before-archive-desktop.png`.
- Antes, móvil 390: `public-form-before-archive-mobile390.png`.
- Antes, delivery: `public-form-before-archive-delivery.png`.
- Después: `public-form-after-{360,390,430,1440}-{initial,search,agency,delivery}.png`.
- Confirmación después: `public-form-success.png`; las suites de delivery y logística generan confirmaciones adicionales.

Las capturas anteriores se conservaron de la validación real del commit `bd5983d0859125ad3094c7dbe4f12b4bc9a4db87`, del 10/11/2026 antes de modificar PublicForm. No se presentan como una captura nueva. El manifiesto privado `.local-backups/public-form-20261110/baseline-archive-screenshots.json` conserva fecha original y SHA-256. Los ejemplos de antes y después usan fixtures sintéticos diferentes: la comparación es del flujo y los controles, no una medición de tiempo de usuarios.

## Conservación de funciones y seguridad

- Sin cambios en servidor, esquema D1, migraciones, controles de catálogo/licencia, aislamiento por empresa, límites, idempotencia ni validación de Turnstile.
- Sólo se ofrecen agencias activas del transportista seleccionado. En modo directo se exige además `pickup: true` y token de selección, manteniendo fuera el recojo desconocido de Shalom.
- El catálogo local consulta por texto con debounce y paginación existentes. En modo directo el texto/filtros sólo se aplican a la página cargada; cargar otra página es explícito. No se promete búsqueda global instantánea de Tracking Perú ni se descargan páginas automáticamente.
- No se agregó caché, sincronización persistente ni autorización comercial de datos. No se usaron consultas reales de Tracking Perú.
- Tras un error se conservan valores y clave idempotente. El documento se despliega y enfoca cuando necesita corrección. Un nuevo envío limpia datos y renueva la verificación.
- El recibo sólo guarda campos públicos permitidos en memoria; documentos, tarifas y tokens se excluyen. En sessionStorage permanecen únicamente referencia, modalidad y firma SHA-256/clave de reintento. Tras recargar se recupera el código, sin guardar un recibo con datos personales en el navegador.
- WhatsApp se abre sólo por acción explícita del comprador después del registro. No se afirma que el mensaje haya sido enviado. Los números del negocio y comercial de RutaNova siguen separados.
- Landing, mapa, CSS global, panel operativo, etiquetas PDF/QR, Excel y las cinco mejoras aprobadas no se modifican. La whitelist del build demo sólo añade los módulos públicos necesarios.

## Validación

- **263 pruebas Node aprobadas**: suite existente de 257 + 6 regresiones nuevas del helper (normalización, documentos/recibo, privacidad y respuestas inválidas), sin fallos ni omisiones. Las validaciones de documento en navegador son independientes de esas seis pruebas.
- **9 suites de navegador aprobadas en una corrida completa**: flujo principal con D1 local, logística, Turnstile, tarifas ocultas, CSV, consultas directas sintéticas, formulario nuevo, operaciones y Excel/cercanía.
- **2 suites aisladas adicionales aprobadas**: landing pública y demo privada con invitaciones. No se enviaron mensajes/correos reales.
- Builds finales aprobados de aplicación, staging (ambos `deploy --dry-run`), landing y demo; TypeScript aprobado. No se ejecutó ningún `deploy` remoto.
- Nuevo recorrido a 360/390/430/1440 px: toque/teclado, carga demorada, resultados vacíos, documentos opcionales y RUC, CE/pasaporte alfanuméricos, error 503 sin pérdida de datos, misma clave de reintento, recibo sin campos privados, WhatsApp manual y reinicio.
- Shalom sin distrito conserva `district: ''`; el recojo desconocido y agencias inactivas/de otro transportista quedan fuera. El texto/filtros directos no generan nuevas consultas. La paginación y el reintento se pueden activar con Tab/Enter.
- Delivery comprobado con tarifa interna desconocida, cero y configurada: ningún importe en formulario/confirmación/WhatsApp y distinción interna intacta.
- Registro, activación/recuperación, sesiones, aislamiento, rate limiting, Turnstile del servidor, idempotencia, Kanban, PDF/QR y Excel conservan sus pruebas aprobadas. No se detectaron regresiones en esos recorridos.
- Capturas revisadas visualmente; sin errores JavaScript ni desbordamiento horizontal en los recorridos validados. Mapa de la landing comprobado sin cambios.
- Escaneo de archivos publicables y bundles sin secretos; archivos privados ignorados y no versionados. El índice y el historial se revisan antes del push. Evidencia resumida: `docs/PUBLIC_FORM_VALIDATION_2026-11-10.json`.

## Archivos

- `src/PublicForm.tsx`: experiencia progresiva, campos condicionales y resumen.
- `src/PublicAgencyPicker.tsx`, `src/public-agency-picker.css`: sugerencias, teclado, carga/errores, paginación y filtros secundarios.
- `src/public-form.css`: estilos acotados al formulario, controles táctiles y una columna.
- `shared/public-form.ts`: normalización de WhatsApp y lista permitida del recibo.
- `vite.demo.config.ts`: whitelist del build aislado.
- `package.json`, `scripts/browser-full-check.mjs`: incorporación de la regresión nueva.
- `scripts/lib/public-form-browser.mjs`: selectores comunes que operan controles visibles.
- Scripts existentes `browser-check`, `browser-logistics-check`, `browser-turnstile-check`, `browser-delivery-cost-check`, `browser-direct-logistics-check`, `browser-operations-check`, `browser-workbook-check`, `browser-demo-check`: adaptación de controles y comprobación de WhatsApp manual.
- `scripts/browser-public-form-check.mjs`, `tests/public-form.test.mjs`: regresiones nuevas.

## Límites y siguiente paso

La validación móvil usa emulación con interacción táctil, no teléfonos físicos. Turnstile se verifica con pruebas sintéticas del widget y validación del servidor; falta la comprobación positiva del proveedor desde la URL HTTPS tras autorizar un despliegue. Las licencias y la capacidad de recojo siguen sujetas a las restricciones del catálogo. No se publican agencias no autorizadas para solventar un estado vacío.

Una actualización de staging requiere autorización separada. No hay migraciones nuevas para este cambio. Antes de cualquier despliegue se deben volver a verificar el destino exclusivo, el acceso privado, las claves ya existentes y ejecutar un smoke test HTTPS con datos sintéticos, incluyendo registro, resumen y Turnstile real. No se crean servicios ni gastos en esta entrega.
