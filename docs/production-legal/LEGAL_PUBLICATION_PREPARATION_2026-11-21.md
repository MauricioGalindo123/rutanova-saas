# Preparación de publicación legal — 21/11/2026

Estado: cambios locales; **sin despliegue, modificación de secretos, tráfico ni datos remotos**. La aprobación personal del propietario de `2026-11-20-controlled-v2` está confirmada. También aprobó específicamente la ampliación comercial separada `2026-11-21-commercial-v1`, integrada después de esa aprobación. No se solicita otra aprobación general ni se presenta como certificación legal externa.

## Evidencia real de producción

Lectura de Cloudflare del 21/11/2026, cuenta exclusiva `43eac60afc061c365125e19982232791`:

| Recurso                                        | Estado observado                                                                                                                                                                                                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rutanova-public` / `https://rutanova.org.pe`  | Versión `0e032ea1-86d9-4f36-aedb-117d6ab4fbfa`, 100 %. Legales responden 200 como SPA; su JavaScript contiene borradores `2026-11-05-draft-v3`, “Proveedor de catálogo” y Tracking Perú. No sirve todavía los textos v2 aprobados. |
| `rutanova-app` / `https://app.rutanova.org.pe` | Versión `c26cf135-5bdc-4755-b895-5666969e8a62`, 100 %, `locked`. Documentos y API legal responden 503. Código base `d79229c`, preparado con v2 pero sin publicación legal habilitada.                                              |
| Integración inactiva                           | `TRACKING_DIRECT_MODE=off`, `LOGISTICS_CATALOG_CACHE_APPROVED=false`; no existe `TRACKING_PERU_API_KEY` en sus bindings. Cero consultas al proveedor en esta tarea.                                                                |
| D1 productiva                                  | UUID `4fac7878-7ac7-4d63-bda7-37118f4188de`; cero versiones legales archivadas y cero aceptaciones. Consulta SELECT de contadores, sin escritura.                                                                                  |
| Configuración                                  | Los nueve secretos existentes se conservan; gates legales/correo false y pagos false. No se leyeron valores remotos.                                                                                                               |

Evidencia privada, excluida de Git: `.local-backups/production-private/LEGAL_PUBLICATION_REMOTE_READ.json`.

GitHub Actions de `d79229c`: [run 44850995682 aprobado](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/44850995682). Estos cambios nuevos siguen locales y **no tienen todavía un CI remoto propio**.

## Corrección e integración

- Se elimina de privacidad v2 la frase “Tracking Perú permanece fuera de esta preparación”. El apartado antiguo “Proveedor de catálogo” ya no entrará en el recorrido público: la landing deja de importar los tres borradores históricos. Esos archivos se conservan para no alterar otros entornos.
- Se preservan las advertencias de procedencia, permisos comerciales pendientes, ausencia de convenio o garantía operativa y no transmisión automática a transportistas. La documentación interna y los controles de datos hacia proveedores no se eliminan.
- Se conservan íntegros los originales privados aprobados. En la copia de publicación se retiran únicamente las notas editoriales que decían que la corrección no autorizaba publicar; el encabezado muestra versión y vigencia, y aclara que aprobar contenido no certifica cumplimiento externo. No se eliminan pendientes operativos o jurídicos.
- Fuente única aprobada: `shared/approved-legal.ts`. La landing no incorpora identidad, dirección, originales privados ni módulos de la aplicación. Sus tres enlaces hacen navegación HTTP a los documentos canónicos de la app, sin trasladar query strings, cookies o credenciales.
- La app prepara sólo GET/HEAD de `/legal/privacidad`, `/legal/terminos`, `/legal/tratamiento` y `/api/legal/documents`. Son respuestas independientes, sin SPA, scripts, sesiones, D1 ni correo. Login, registro, panel, formularios y resto de APIs continúan cerrados en `locked`.
- Esa excepción exige origen productivo exacto, aprobación legal, versión exacta, identidad mínima, contacto oficial y fecha efectiva válida no futura. En ausencia de esos datos no publica identidad ni textos. No se amplía CORS ni se añaden cookies.

## Versión y fecha

La versión aprobada integrada para publicación es **`2026-11-21-commercial-v1`**. Deriva de v2 y de la ampliación comercial específicamente aprobada por el propietario. Los originales privados y la copia corregida v2 se conservan como antecedentes. El número contiene la fecha de preparación, **no acredita entrada en vigor**.

`PRODUCTION_LEGAL_EFFECTIVE_AT` queda sin configurar en los archivos de despliegue actuales. Se fijará al publicar con autorización y deberá reflejar el momento real, no la fecha del borrador. El texto muestra el día en `America/Lima`; el paquete y su huella incluyen el instante UTC y se conserva también en cada documento archivado al aceptar. `legal_releases.created_at` sigue siendo la primera aceptación, no una fecha de publicación inventada.

No se crean aceptaciones por consultar o publicar. Registro y aceptación del negocio comparan versión/huella exactas, conservan copia de documentos e identidad declarada del operador y rechazan reutilizar una versión archivada con otra huella. La aceptación sigue siendo expresa y por empresa/actor; no acredita automáticamente representación o aceptación de colaboradores.

El formulario de pedidos de producción presenta y envía la versión/huella del aviso que recibió. El servidor rechaza una selección legal obsoleta antes de consumir el desafío o insertar un pedido. Los reintentos de un pedido ya guardado conservan su confirmación idempotente. Otros entornos conservan su comportamiento; no se añaden documentos del destinatario a QR ni WhatsApp.

## Diferencia comercial material y aprobación específica

La v2 aprobada se titula “Condiciones de la beta gratuita” y excluye cobros en esa etapa. La landing publicada informa precios y coordinación de pagos. No se cambia silenciosamente esa obligación.

El propietario autorizó primero preparar una revisión comercial separada y después **aprobó expresamente sólo esos cambios de alcance**, tras recibir los tres textos completos. Se generaron PRIVACIDAD.md, TERMINOS.md y TRATAMIENTO.md, con manifiesto, en la carpeta privada `.local-backups/production-private/legal-commercial-proposal-20261121`. Los archivos de propuesta originales conservan su encabezado histórico de propuesta; la aprobación posterior se registra separadamente en `COMMERCIAL_LEGAL_OWNER_APPROVAL_20261121.json`. El runtime usa los cuerpos aprobados, sin ese encabezado.

Versión **aprobada e integrada localmente, sin vigencia todavía**: `2026-11-21-commercial-v1`. No se han reemplazado archivos o aceptaciones históricas remotas ni se ha publicado este código.

Cambios concretos aprobados:

1. Privacidad §1–3: incluir gestión del plan, solicitudes, referencia/importe de pago reportado, revisión manual y períodos; sin claves bancarias ni tarjetas completas.
2. Términos §1–3: admitir Gratis y planes mensuales/anuales; Pro S/45 o S/465 anual y Empresa S/79 o S/790 anual; cuotas mensuales sin bolsa anual; activación y renovación manual tras revisión; sin cargos automáticos ni conversión silenciosa de pilotos. Ajustar la frase editorial de §9 al alcance comercial.
3. Tratamiento §8: relacionar la vigencia con plan/período o piloto, conservando devolución, protección de datos y derechos independientemente del pago.

Puntos que la propuesta **no inventa**: tratamiento de impuestos/comprobantes y precio total, cancelación anticipada/devoluciones, pagos duplicados o rechazados, cambios de plan/prorrateo, responsables/canales de reclamos y conservación de datos comerciales. Deben resolverse antes de recibir pagos. Tampoco se declaran resueltos los pendientes ya informados sobre conservación, proveedores/transferencias, ANPD y procedimientos humanos.

Fuentes de contraste, sin certificación de cumplimiento: [Código del Consumidor](https://busquedas.elperuano.pe/dispositivo/NL/538113-1), [orientación de Indecopi sobre contratación por Internet](https://www.gob.pe/institucion/indecopi/noticias/505090-el-indecopi-presenta-guia-digital-con-recomendaciones-para-que-los), [Reglamento de datos personales](https://www.gob.pe/institucion/anpd/normas-legales/6554453-16-2024-jus).

## Verificaciones y publicación pendiente

- Suite final sobre `2026-11-21-commercial-v1`: **427/427**, cero fallos y omitidas, incluida la conservación de versiones/aceptaciones anteriores sin conversiones retroactivas. La primera ejecución estuvo limitada por permisos del sandbox; se repitió con los puertos locales habilitados. Un ensayo intermedio encontró un conflicto CAS de una prueba comercial; la repetición aislada y las suites posteriores pasaron sin relajar sus aserciones ni cambiar la lógica de suscripciones.
- Cinco builds locales: general, staging, demo, landing y producción; los comandos Wrangler utilizados son sólo `--dry-run`.
- Navegador local con identidad sintética: tres documentos a 360, 390, 430 y 1440 px; enlaces desde landing y entre avisos, sin desplazamiento horizontal, teclado y sin scripts en páginas legales. No equivale a validación del cambio todavía no publicado.
- Regresiones de aceptación: fecha, contenido y operador forman parte de la huella; versión obsoleta, representación y DPA faltantes se rechazan; no se aceptan términos al verificar un correo; aislamiento y auditoría sin DNI completo conservados.
- Capturas y reporte sintéticos: `test-results/legal-publication/`. Fechas/identidad de estas capturas son fixtures, no una publicación real.

## Autorizaciones pendientes, en orden

1. Aprobación de contenido: **completada para v2 y para la ampliación comercial concreta**. Los puntos sobre impuestos/comprobantes, cancelación/devoluciones y demás decisiones comerciales se mantienen pendientes antes de recibir pagos; no impiden preparar consulta de los avisos con aplicación y pagos cerrados. No se requiere repetir la aprobación general.
2. Publicar el commit seguro en GitHub develop mediante push normal, con autorización, y esperar su CI. No se ejecutará un push ni se afirmará un CI del cambio antes de ello.
3. Autorizar por separado una candidata de `rutanova-app` con código legal revisado, `locked`, correo/pagos false, identidad/secrets existentes heredados y sólo versión/aprobación/fecha legal en variables no secretas. Ninguna nueva D1, migración, cuenta, aceptación ni carga de secretos. Revisar hashes de textos, versión activa, binding y respaldo vigente antes de la operación.
4. Autorizar por separado tráfico de esa candidata para **consulta legal únicamente**, con prueba HTTPS de los cuatro GET/HEAD, denegación de métodos de escritura y confirmación del cierre de registro/panel/formularios. Incluir recuperación del Worker anterior, sin force y sin tocar D1, si fuera necesaria y Cloudflare lo permite.
5. Autorizar candidata y activación de `rutanova-public` para retirar los borradores y enlazar la misma publicación. Mantendrá sólo ASSETS y variables públicas; sin secretos/D1. Activar después de comprobar los avisos canónicos para no introducir enlaces sin destino.

Destino remoto exclusivo: cuenta `43eac60afc061c365125e19982232791`, Workers existentes `rutanova-app` y `rutanova-public`, dominios `app.rutanova.org.pe` y `rutanova.org.pe`. Costo adicional objetivo USD 0 dentro de Free; sin recursos nuevos ni upgrades.

No se autoriza con esta preparación abrir el registro comercial, activar pagos, cron, Tracking Perú, R2, catálogos ni modificar M&M, staging o demo. Ninguna operación remota de escritura se ejecutó durante esta tarea.
