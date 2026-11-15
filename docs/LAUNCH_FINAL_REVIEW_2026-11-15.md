# RutaNova: revisión final técnica y bloqueos comerciales

Revisión del 15/11/2026, America/Lima. Se trabaja sobre `develop`, base `93caf3f`. Esta entrega corrige defectos demostrados y prepara la siguiente actualización. **No abre el SaaS a terceros ni certifica una finalización comercial mientras falten los requisitos indicados.** El archivo de solicitud recibido termina en la sección 5; el propietario confirmó continuar con esos requisitos.

## Estado remoto comprobado por lectura

| Recurso                           | Resultado                                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| Staging                           | `rutanova-staging`, cuenta `55dfd9d16af8272ce9a973331b648c83`                                   |
| URL                               | https://rutanova-staging.tiendamm.workers.dev                                                   |
| Versión activa                    | `268b1364-a0af-4dce-a3c3-992ffc3c0843`, 100 %, etiqueta `93caf3f`                               |
| D1                                | `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`                              |
| Esquema                           | 0001–0013 aplicadas, ninguna pendiente, integridad correcta, cero errores FK                    |
| Datos agregados                   | Un negocio, dos pedidos, un reporte sintético pendiente y cero períodos manuales                |
| Superadministración de plataforma | Cero usuarios con ese rol. No se otorgaron privilegios                                          |
| Protección                        | Login, formulario y `/api/me` sin credenciales: 401 y desafío Basic                             |
| Bindings                          | DB exclusiva y ASSETS; nueve nombres de secretos cifrados, sin leer sus valores                 |
| Automatizaciones                  | Cron vacío; recordatorios programados y Tracking real apagados; retención dry-run               |
| Agencias remotas                  | Cero reales activas de Shalom y Marvisur; los DEMO existentes no se publican en este formulario |

La landing https://rutanova-public.rutanova-saas.workers.dev responde 200 por HTTPS sin Basic Auth. `/api/me` y `/api/admin/logistics` de ese Worker responden 404. Sigue separada del sistema privado y usa la configuración de la cuenta exclusiva `43eac60afc061c365125e19982232791`.

No se modificaron recursos de M&M, la landing, el Worker activo ni D1. Las pruebas reales positivas del formulario/Turnstile y el pedido `RN-06C87505DD6B` corresponden al 14/11 y a esa misma versión; la lectura del 15/11 confirma que continúa activa. No se presenta una captura antigua como una prueba nueva en iPhone.

## Correcciones de esta entrega

1. **Minimización de DNI:** listados, dashboard y payload de etiquetas ya no solicitan ni devuelven tipo/número de documento. El detalle autorizado y las exportaciones conservan su contrato. No se cambian QR, WhatsApp, permisos ni aislamiento. La interfaz del detalle ya carga su endpoint específico.
2. **Edición documental:** PATCH vuelve a exigir los documentos admitidos por el transportista cuando cambia realmente documento, agencia o transportista. No puede vaciar un DNI obligatorio o pasar CE/pasaporte a Shalom. Delivery rechaza introducir un documento nuevo. Se conservan los cambios operativos de históricos sin documento.
3. **Calidad del expediente de agencias:** el clasificador offline exige una fuente HTTPS del transportista correspondiente y una fecha válida que no supere la revisión. Dominios parecidos, fuentes ajenas y fechas futuras no elevan una fila. Este helper no es la puerta de publicación; los controles de licencia/estado del servidor permanecen vigentes.

Los dos defectos de API se reprodujeron primero con regresiones fallidas. No se eliminó ni debilitó una aserción anterior. Se añadieron dos casos de integración y dos de evidencia de agencias. No hay migración nueva ni cambio de esquema para estas correcciones.

No se modificaron componentes, CSS, mapa, calendario, RUC opcional, personalización, Kanban, PDF/QR, Excel, notificaciones o configuración por negocio. El formulario conserva WhatsApp → nombre → método → destino → calendario único → confirmación. Delivery mantiene el costo por confirmar y los documentos continúan identificando al destinatario; el negocio gestiona los requisitos del remitente al despachar.

## Catálogo nacional: evidencia y límites

| Indicador                                                      | Shalom | Marvisur | Total |
| -------------------------------------------------------------- | -----: | -------: | ----: |
| Registros históricos conservados                               |    565 |      195 |   760 |
| Candidatas estructurales, sin autorización implícita           |    499 |      177 |   676 |
| Ubicación informada completa                                   |    563 |      195 |   758 |
| Fichas publicadas cotejadas individualmente el 15/11           |      4 |        4 |     8 |
| Operación física/retiro efectivo confirmados por esta revisión |      0 |        0 |     0 |
| Permiso comercial suficiente acreditado                        |      0 |        0 |     0 |
| Habilitadas o importadas remotamente por esta entrega          |      0 |        0 |     0 |

Las ocho fichas se observaron en la interfaz pública de los [directorios Shalom](https://shalom.com.pe/agencias) y [Marvisur](https://expresomarvisur.com/sucursales), en Opera, sin endpoints internos, API Tracking, CAPTCHA ni scraping masivo. Se cotejaron nombres/direcciones con IDs históricos. No se atribuyeron esos IDs al operador porque no se observaron en pantalla.

Las cuatro observaciones de Marvisur siguen bloqueadas: tres diferencias distritales y un horario que mezcla formato de 24 horas con PM. Se preservaron los campos históricos y se añadió la evidencia aparte. Un filtro o aviso de servicio del directorio se registra literalmente, sin convertirlo automáticamente en confirmación de retiro en destino o recojo domiciliario.

El expediente privado conserva las 760 filas y los mismos estados: 700 pendientes, 56 no publicadas históricamente y cuatro inconsistentes. Se incorporó evidencia individual de publicación a ocho filas; **752 no fueron recotejadas individualmente el 15/11**. No se afirma haber completado la verificación nacional de operación, cierres, nuevas agencias o restricciones. Cero altas/cierres individualmente confirmados no significa que no existan.

El [PDF oficial referenciado de Marvisur](https://expresomarvisur.com/assets/pdf/DIRECTORIO-ACTUALIZADO-AGOSTO.pdf) devolvió HTML (HTTP 200, `text/html`) en la lectura directa normal, no un PDF válido. No se eludió la respuesta ni se inventó un directorio a partir de fragmentos indexados. La interfaz de sucursales sí estuvo accesible en la consulta manual del 15/11; supera esa limitación observada el 13/11 para esta consulta concreta.

El original Excel y el expediente del 13/11 no se sobrescribieron. El nuevo registro privado JSON contiene las 760 filas, fuente, fecha y observaciones separadas; no es un CSV de activación. El original y todos los datos reales continúan fuera de Git, sin importación D1 remota. La evidencia nueva se guarda bajo el directorio privado de revisión con ACL restringida.

Los [términos de Tracking Perú](https://tracking-peru.com/terms) contemplan usar la API en un producto y limitan la redistribución del catálogo. Eso no resuelve por sí solo el alcance concreto de exhibición multiempresa, copia completa en D1, conservación histórica y condiciones de cada operador. Se mantiene la política solicitada: sin referencia de licencia inventada, caché persistente no aprobada y cero consultas autenticadas en esta entrega.

## Verificación y alcance de las pruebas

- Suite completa Node: **298 aprobadas**, cero fallos, omitidas o pendientes. Incluye autenticación, correo, tokens de un solo uso, permisos, aislamiento, Turnstile, idempotencia, fechas, documentos, delivery, cuotas, importación, históricos, suscripciones y carreras de aprobación.
- TypeScript y build de staging en dry-run: aprobados. No hubo despliegue.
- Builds de landing y demo: aprobados localmente, conservando sus configuraciones y puertas de despliegue.
- **Once suites de navegador aprobadas:** nueve de aplicación y las suites independientes de landing y demo. El primer intento de aplicación no alcanzó los casos: expiró la espera de arranque local aunque el Worker respondió posteriormente 200 a health. Se conservó ese resultado y la repetición secuencial pasó sin cambiar esperas ni aserciones.
- Los 47 archivos públicos compilados coinciden exactamente por SHA-256 con el artefacto anterior: sin recursos añadidos, eliminados o modificados. El mapa y el formulario conservan su diseño; los cambios son de backend y revisión offline.
- Safari/WebKit e iPhone físico: no certificados por la emulación Chromium/Edge. No se instalaron navegadores nuevos.
- La contraseña guardada para automatización del staging permanece pendiente por elección anterior del propietario. En esta entrega no se intentó iniciar sesión en la aplicación, restablecer contraseñas ni rotar claves.

## Punto de decisión y operaciones externas

| Requisito pendiente            | Acción concreta necesaria                                                                                                                                                                                                         | Qué continúa bloqueado                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Catálogo operativo completo    | Obtener directorio/exportación oficial autorizado y evidencia por punto, incluyendo retiro en destino, cierres, vigencia y restricciones. Completar el cotejo de las 752 filas restantes y conciliar nuevas/bajas sin inventarlas | Agencias comerciales, importación remota y afirmación de cobertura completa |
| Permiso comercial              | Confirmación escrita suficiente de Shalom/Marvisur y, si se utiliza, Tracking: exhibición SaaS, almacenamiento, actualización y referencia histórica. Las solicitudes ya redactadas no se enviaron por cuenta del usuario         | Activación comercial del catálogo                                           |
| Operador de plataforma         | Identificar la cuenta del operador y autorizar por separado el rol mínimo necesario, con respaldo, auditoría y prueba sintética; no convertir administradores de negocios en superadministradores                                 | Aprobar/suspender planes desde el staging actual                            |
| Correo de clientes reales      | Remitente/dominio autorizado para terceros y ensayo de activación/recuperación en el hostname definitivo. Se conserva Resend de prueba restringido                                                                                | Alta comercial de terceros                                                  |
| Identidad y textos comerciales | Completar datos reales del operador, textos definitivos y condiciones de planes/cobro. El RUC técnico de alta sigue opcional                                                                                                      | Presentar borradores como cumplimiento comercial definitivo                 |
| Contraseña y dispositivos      | El propietario debe recuperar/confirmar su acceso cuando decida retomarlo y ensayar Safari/Chrome en dispositivos físicos                                                                                                         | Declarar ese recorrido físico y de contraseña verificado                    |
| Producción en cuenta exclusiva | Acordar Worker/hostname/D1 propios, revalidar Free/cuotas, secretos y Turnstile de ese hostname; presentar recursos/costos antes de crearlos                                                                                      | Trasladar el SaaS comercial a la cuenta de producción                       |

No se compraron servicios, se activaron cobros, se conectaron pasarelas ni se generaron operaciones de transporte. Un dominio, proveedor o plan nuevo requerirá selección y autorización antes de contratar; no se presupuesta un importe inventado. No se necesita activar R2 para la actualización privada preparada.

## Siguiente actualización segura del staging

1. Publicar únicamente código seguro revisado en `develop`, sin force push, y confirmar CI del SHA final. Distinguir ese SHA del `93caf3f` que sigue activo.
2. Presentar la autorización del nuevo Worker con destino `rutanova-staging`, cuenta `55dfd9d16af8272ce9a973331b648c83`, misma D1 indicada, gate/secretos preservados y costo objetivo dentro del Free existente. **La autorización anterior de `93caf3f` no se reutiliza para desplegar este código nuevo.**
3. Antes de cualquier cambio remoto autorizado, revalidar versión/tráfico/configuración, generar respaldo fresco, ensayar restauración y comprobar que el ledger sigue 0001–0013. Esta entrega requiere **cero migraciones adicionales**.
4. Desplegar sólo tras autorización específica. No tocar landing, M&M, permisos de usuario, catálogo, cron, Tracking, R2 o pagos.
5. Ensayar registro sintético y minimización de documentos bajo la protección existente. Confirmar datos previos y dejar evidencia HTTPS. No aprobar el reporte ficticio como si fuera un pago real.
6. Ante fallo, revisar recuperación exclusiva del Worker a la versión previa verificada `268b1364-a0af-4dce-a3c3-992ffc3c0843`, conservando D1 y sin force rollback. Cualquier restauración de datos o cambio de privilegios tiene autorización separada.

El código preparado y las pruebas no sustituyen los permisos, la evidencia logística pendiente ni la autorización de tráfico. RutaNova permanece en preparación comercial hasta resolver esos puntos.
