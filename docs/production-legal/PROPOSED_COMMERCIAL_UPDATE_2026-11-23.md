# Propuesta de cambios legales por nuevos requerimientos

Estado: **diferencias aprobadas expresamente por el propietario el 23/11/2026; integradas localmente, no publicadas**.
Base aprobada y conservada: `2026-11-21-commercial-v1`.
Identificador aprobado para esta revisión, todavía sin fecha de entrada en vigor: `2026-11-23-commercial-v2`.

Este documento delimita diferencias necesarias. No altera los originales de v1, los textos archivados ni las aceptaciones anteriores. Las diferencias ya fueron aprobadas y los tres textos finales con sus huellas están integrados localmente en shared/approved-legal.ts. La publicación exige autorizar por separado la actualización remota. No se crearán aceptaciones retroactivas. La aprobación del propietario no equivale a certificación jurídica externa.

## Términos: dos planes para nuevas contrataciones

Sustituir únicamente la tabla de la sección 3 y el párrafo inmediato sobre límites por:

| Plan   | Precio mensual | Precio anual | Pedidos mensuales            | Usuarios                              |
| ------ | -------------- | ------------ | ---------------------------- | ------------------------------------- |
| Gratis | S/ 0           | S/ 0         | 30 pedidos válidos           | 1 administrador                       |
| Pro    | S/ 45          | S/ 465       | Sin límite comercial mensual | Hasta 10 usuarios, sujetos a permisos |

> El precio anual corresponde a doce meses. El cupo de Gratis se aplica cada mes y no constituye una bolsa anual. Pro no tiene un tope comercial mensual de pedidos; conserva los controles de seguridad, frecuencia de solicitudes y prevención del abuso. Empresa deja de ofrecerse para nuevas contrataciones. Las suscripciones, períodos y condiciones previamente contratados se conservan conforme a sus registros y condiciones aplicables. El acceso interno del propietario no constituye una oferta al público.

Añadir al funcionamiento de solicitudes:

> Un pedido válido consume un cupo de Gratis cuando se registra correctamente. Los reintentos técnicos identificados como la misma solicitud y la edición de un pedido existente no consumen otro cupo. Un formulario sin enviar no es un pedido registrado ni se guarda como borrador en el servidor. Anular o eliminar posteriormente un pedido válido no devuelve automáticamente el cupo y no debe emplearse para eludir los límites del plan.

Permanecen sin cambio la activación y renovación manual, los precios Pro aprobados, la ausencia de cobros automáticos y la separación entre suscripción y costos de transporte. No se habilita la recepción de pagos por aprobar esta propuesta.

## Privacidad: preferencias opcionales en el dispositivo

Añadir a datos/finalidades y cookies:

> Si lo eliges expresamente, RutaNova puede recordar para ese negocio tu nombre, teléfono y las últimas preferencias de delivery, Shalom y Marvisur por separado. Para delivery conserva dirección y referencia; para agencias conserva el identificador del destino, cuya disponibilidad se revisa antes de sugerirlo. No incluye DNI ni otros documentos, notas administrativas o una fecha de pedido anterior. Puedes revisar y cambiar cada sugerencia antes de registrar una solicitud.
>
> El reconocimiento utiliza una cookie propia de seguridad, limitada al formulario de ese negocio y al dispositivo, con duración máxima de 30 días. No se habilita por defecto y no debes activarlo en equipos compartidos. Conocer el teléfono no permite recuperar datos: también se requiere el permiso del dispositivo. No existe verificación por SMS ni envío automático por WhatsApp. Desde otro dispositivo se completan los datos nuevamente. El permiso no se comparte entre empresas.
>
> «Olvidar datos guardados» revoca el permiso y elimina el perfil asociado; los pedidos anteriores y la auditoría siguen sujetos a sus finalidades y reglas propias. Los perfiles vencidos dejan de poder recuperarse. Su eliminación física se realiza con el mantenimiento autorizado o mediante una purga administrativa acotada; mientras no se ejecute, no se debe afirmar que existe una eliminación automática inmediata. El cron permanece desactivado.

La cookie es HttpOnly, Secure, SameSite Strict, sin almacenamiento de datos personales en localStorage. En la base se conservan huellas del permiso y del teléfono, además de las preferencias necesarias protegidas por los permisos del sistema. No describir estas preferencias como datos anónimos: contienen información personal.

## Tratamiento: alcance e instrucciones del negocio

Añadir al encargo y a sus controles:

> El negocio que habilite las preferencias de clientes frecuentes debe informar de su finalidad y ofrecer la opción voluntaria de recordarlas. RutaNova limita la recuperación a ese negocio y dispositivo, permite su revocación y conserva separadamente las preferencias de cada modalidad. La purga de perfiles vencidos no elimina los pedidos ni sus evidencias. La exportación de pedidos mantiene los permisos y la auditoría existentes; no añade una descarga pública de perfiles.

## Catálogos: origen, permisos y disponibilidad

Añadir o precisar, sin sustituir advertencias sobre los catálogos realmente utilizados:

> La importación técnica de un directorio no acredita que sus oficinas estén operativas ni concede derechos de redistribución. Los registros inconsistentes o sin datos esenciales no se ofrecen como destinos confirmados. El negocio puede aportar un catálogo para su propio formulario si declara y documenta que puede almacenarlo y mostrarlo con ese fin; debe mantener su exactitud y comunicar su revocación o vencimiento. La plataforma conserva la procedencia y los permisos declarados, sin presentarlos como una verificación física oficial.

No añadir a Tracking Perú como proveedor activo: continúa desactivado en producción. Si posteriormente se autoriza su uso, se preparará el aviso correspondiente al alcance real. Las consultas de catálogo preparadas utilizan exclusivamente transportista, paginación y destino de agencia; no transmiten teléfonos, documentos, direcciones de compradores ni pedidos. El permiso de conservación y exhibición multiempresa debe aclararse antes de activar la copia persistente.

## Publicación y aceptación

Antes de publicar la revisión:

1. Completado: diferencias aprobadas expresamente por el propietario.
2. Completado: diferencias incorporadas en los tres documentos completos, con la identidad privada bajo el mecanismo existente.
3. Generar versión y huellas nuevas; asignar la fecha efectiva real en el despliegue autorizado.
4. Probar que el servidor exige exactamente la versión y las huellas presentadas, sin modificar aceptaciones antiguas.
5. Autorizar por separado el despliegue y la habilitación de las preferencias. El flag productivo `CUSTOMER_MEMORY_ENABLED` permanece en `false` en la preparación local.

La infraestructura conserva el registro público y los pagos cerrados hasta su autorización correspondiente. Esta propuesta no los abre.
