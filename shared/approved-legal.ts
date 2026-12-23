// Commercial launch terms approved by the owner. Historical acceptances remain immutable.
// Publication and effective date require separate authorization. Identity remains runtime-only.
import { PRO_COMMERCIAL_PRICE, annualSavingCents } from './plan-pricing.ts';

export const APPROVED_LEGAL_VERSION = '2026-12-22-commercial-v8';
const monthlyPrice = PRO_COMMERCIAL_PRICE.price;
const annualPrice = PRO_COMMERCIAL_PRICE.annualPriceCents / 100;
const annualSaving = annualSavingCents(PRO_COMMERCIAL_PRICE) / 100;
export const APPROVED_LEGAL_DOCUMENTS = [
  {
    id: 'privacidad',
    title: 'Aviso de privacidad de RutaNova',
    markdown: `# Aviso de privacidad de RutaNova

## 1. Alcance y responsables

Este aviso describe el tratamiento de datos durante el registro y el uso comercial de RutaNova con los planes Gratis y Pro, así como durante los períodos de prueba opcionales. El operador de RutaNova gestiona, como responsable cuando corresponda, las cuentas de acceso, su relación con los negocios, la gestión del plan contratado, el soporte y la seguridad de la plataforma. Cada negocio determina las finalidades, destinatarios e instrucciones de tratamiento de sus pedidos y actúa como responsable de esos datos cuando corresponda. RutaNova los trata para prestar el servicio siguiendo instrucciones autorizadas. Véase TRATAMIENTO.md para delimitar ese encargo y los tratamientos propios del operador.

El negocio debe identificar su propio responsable y contacto ante sus destinatarios. La personalización de un formulario no sustituye esa información. El RUC del negocio continúa siendo opcional en el producto; esto no decide sus obligaciones de formalización ante autoridades.

## 2. Datos solicitados y consecuencias de no proporcionarlos

| Contexto | Datos necesarios según el flujo actual | Datos opcionales o condicionados | Consecuencia de omitir datos necesarios |
| --- | --- | --- | --- |
| Alta del negocio | Nombre del responsable, nombre del negocio, correo válido, contraseña, teléfono y aceptación de condiciones; comprobación Turnstile cuando corresponde | RUC del negocio | El servidor rechaza un registro incompleto. Antes de usar la cuenta se exige verificar el correo; en pruebas/beta se aplica además la admisión autorizada. |
| Acceso y recuperación | Correo y contraseña para login; correo para solicitar recuperación y token válido para completar el cambio | Los datos ajenos a ese proceso no se requieren | Sin credenciales o enlace válido no se concede acceso o no se completa la recuperación. La respuesta de recuperación no confirma a terceros si existe una cuenta. |
| Solicitud de envío | Nombre del destinatario, WhatsApp, modalidad y fecha habilitada; destino que corresponda a la modalidad y configuración del negocio; aceptación del aviso y controles de seguridad | Referencia, notas y otros campos sólo cuando estén habilitados; documento según las reglas de agencia/configuración que valide el servidor | Sin los datos exigidos no se registra correctamente la solicitud. No se deben completar campos desconocidos con datos inventados. |
| Delivery propio | Departamento, provincia y distrito cubiertos y dirección exacta, además de los datos de solicitud anteriores | Referencia de ubicación | La falta de dirección o de un distrito habilitado impide registrar ese delivery. El DNI está deshabilitado para delivery y el backend descarta sus campos de documento. |
| Agencia | Transportista y agencia habilitados, y los identificadores/ubicación disponibles del catálogo | Documento cuando las reglas existentes lo permitan como opcional; no inventar ubicaciones faltantes | Una agencia no válida o no habilitada impide esa selección. El alcance de un catálogo no acredita permisos comerciales ni operación actual de sus agencias. |
| Solicitud de plan de pago y revisión manual | Plan, ciclo, negocio y persona solicitante; al reportar el pago, método, referencia e importe; estado, revisión y períodos habilitados generados por el sistema | Información adicional de aclaración sólo cuando sea pertinente | Sin información suficiente no puede completarse la revisión ni aprobarse la activación del plan de pago. No se deben introducir claves bancarias, datos completos de tarjetas ni información ajena a la revisión. |
| Soporte y derechos | Canal de respuesta, descripción y datos mínimos que permitan ubicar la solicitud; acreditación proporcional de identidad o representación cuando corresponda | Nombre, referencia del pedido y documentos adicionales sólo si son pertinentes | Sin información suficiente podrá requerirse subsanación para atender el caso; el correo oficial sigue disponible aunque el formulario web esté cerrado. |

También se generan identificadores, versiones aceptadas, marcas de tiempo, sesiones y registros técnicos necesarios para la operación y los controles de abuso. Cloudflare Turnstile procesa señales de navegador/red conforme a su propio aviso. No deben introducirse contraseñas en notas, datos sensibles o documentos completos en consultas iniciales de soporte.

## 3. Finalidades, usos limitados y destinatarios

Los datos de cuentas se utilizan para crear y administrar el acceso, verificar el correo, recuperar contraseñas, asignar permisos e identificar al negocio. Los datos de la relación comercial permiten gestionar el plan, las solicitudes de contratación o renovación, la revisión manual de pagos y los períodos habilitados; los pilotos gratuitos, cuando existan, se gestionan separadamente. El soporte utiliza los datos necesarios para atender la consulta y conservar la evidencia de su atención. Los controles de seguridad sirven para prevenir abuso, investigar incidentes y proteger el aislamiento entre empresas. Los registros de aceptación sirven para acreditar los actos que efectivamente se registraron, con las limitaciones indicadas en TERMINOS.md.

Por cuenta del negocio, los datos de pedidos permiten recibir, organizar y actualizar solicitudes, coordinar destinos y fechas, generar resúmenes y herramientas internas y preparar exportaciones autorizadas. Un registro no genera una guía oficial ni confirma transporte, pago o entrega. Las tarifas internas de delivery se mantienen privadas. El formulario puede mostrar el precio de entrega que publique el negocio. Si el precio queda por confirmar, el negocio lo comunica posteriormente.

Si lo eliges expresamente, RutaNova puede recordar para ese negocio tu nombre, teléfono y las últimas preferencias de delivery, Shalom y Marvisur por separado. Para delivery conserva dirección y referencia; para agencias conserva el identificador del destino, cuya disponibilidad se revisa antes de sugerirlo. No incluye DNI ni otros documentos, notas administrativas o una fecha de pedido anterior. Puedes revisar y cambiar cada sugerencia antes de registrar una solicitud.

El reconocimiento utiliza una cookie propia de seguridad, limitada al formulario de ese negocio y al dispositivo, con duración máxima de 30 días. No se habilita por defecto y no debes activarlo en equipos compartidos. Conocer el teléfono no permite recuperar datos: también se requiere el permiso del dispositivo. No existe verificación por SMS ni envío automático por WhatsApp. Desde otro dispositivo se completan los datos nuevamente. El permiso no se comparte entre empresas. La cookie es HttpOnly, Secure y SameSite Strict; no se almacenan datos personales en localStorage. La base conserva huellas del permiso y del teléfono y las preferencias necesarias, que siguen siendo datos personales protegidos por los permisos del sistema.

«Olvidar datos guardados» revoca el permiso y elimina el perfil asociado; los pedidos anteriores y la auditoría siguen sujetos a sus finalidades y reglas propias. Los perfiles vencidos dejan de poder recuperarse. Su eliminación física se realiza con el mantenimiento autorizado o mediante una purga administrativa acotada; mientras no se ejecute, no se afirma que exista una eliminación automática inmediata. El cron permanece desactivado.

Estas finalidades no incluyen una autorización general para publicidad, venta de bases, entrenamiento de modelos o usos ajenos al servicio. La base que legitime cada tratamiento y los consentimientos específicos que correspondan deben revisarse antes de utilizar datos reales. La aceptación conjunta de condiciones del flujo actual no debe presentarse como consentimiento para finalidades adicionales.

## 4. Proveedores, WhatsApp y transferencias internacionales

Cloudflare proporciona la ejecución del Worker, D1 y Turnstile. Para infraestructura se debe revisar el DPA y sus subencargados. Su aviso Turnstile distingue el tratamiento de señales para prestar la protección del sitio del tratamiento propio de Cloudflare para mejorar esa detección; no se atribuye un único rol a todas sus actividades. [Adenda Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/), [DPA Cloudflare](https://www.cloudflare.com/cloudflare-customer-dpa/).

Brevo se utiliza para correos de activación y recuperación: recibe el destinatario y el contenido necesario del mensaje, incluidos los enlaces de seguridad. No es una sincronización del catálogo de agencias ni una exportación automática de pedidos. La entidad contratante, DPA, subencargados y ubicaciones aplicables deben confirmarse con la cuenta y contratos reales. [Ubicación del DPA indicada por Brevo](https://help.brevo.com/hc/es/articles/15403782599570--D%C3%B3nde-puedo-encontrar-el-Acuerdo-de-procesamiento-de-datos-DPA).

El enlace de WhatsApp es opcional y requiere que la persona decida abrirlo y enviar el resumen. No acredita envío automático. El resumen contiene datos necesarios del pedido y, para envíos por agencia, incluye el tipo y número completo del documento registrado al enviarlo manualmente al WhatsApp del negocio. En delivery no incluye documentos. El resumen puede permanecer en dispositivos y servicios de WhatsApp conforme a sus condiciones. El WhatsApp del negocio y el contacto comercial de RutaNova son distintos. El correo oficial de privacidad del operador es rutanovasaas@gmail.com.

Los servicios y sus accesos pueden implicar tratamiento fuera de Perú. No se afirma residencia exclusiva en Perú ni que un DPA extranjero resuelva por sí solo las exigencias peruanas. Antes de datos reales deben completarse las entidades, países/destinos, finalidades, destinatarios y garantías aplicables a cada flujo, y la autorización o información exigible. Estos datos están pendientes de confirmación documental; no se inventan ubicaciones o autorizaciones.

RutaNova consulta el catálogo de agencias de Tracking Perú sin enviar datos del destinatario. Elegir una agencia de Shalom, Expreso Marvisur u Olva Courier no transmite automáticamente el pedido al transportista ni crea una guía. Cualquier entrega posterior de datos por el negocio exige su propia finalidad legítima y medidas de protección.

### Seguimiento logístico y preferencias autorizadas

Cuando se habilite con los permisos efectivos del plan Básico, Tracking Perú recibirá únicamente el transportista, la guía y el segundo factor que requiera el transportista para pedidos propios autorizados. RutaNova conservará los estados e hitos necesarios. No enviará una consulta externa por cada visita del comprador. Los enlaces públicos de seguimiento serán aleatorios y revocables y mostrarán información logística limitada, sin DNI, dirección domiciliaria completa, teléfono del destinatario ni códigos de recojo. El negocio debe compartirlos sólo con personas autorizadas; cualquiera que conserve un enlace vigente podrá consultarlo. No se garantiza actualización en tiempo real.

Las preferencias autorizadas podrán incluir Olva y la última modalidad utilizada. Tras la autorización inicial expresa y no premarcada, un nuevo pedido válido podrá actualizar esos datos únicamente si sigue vigente el permiso del mismo negocio, dispositivo y cliente. La duración máxima se renueva por 30 días; no se inventa una nueva aceptación por cada actualización. Los documentos de identidad siguen excluidos. La eliminación del permiso se gestiona en Privacidad.

## 5. Conservación: criterios y límites reales

| Categoría | Criterio propuesto de conservación y revisión | Estado técnico y decisión pendiente |
| --- | --- | --- |
| Cuenta y relación con el negocio | Mientras sea necesaria para prestar el servicio y gestionar su finalización; después, sólo la información necesaria para obligaciones o controversias concretas, con fundamento y fecha de revisión | No existe cierre integral ni purga automática de cuentas. El operador debe aprobar el plazo numérico por categoría y el procedimiento de restricción/supresión. No se adopta una conservación indefinida. |
| Pedidos y destinatarios | El negocio debe fijar un plazo proporcional a la coordinación y obligaciones de su actividad; la expiración del piloto no fija ese plazo | El ajuste técnico admite 30–1825 días; el valor inicial del esquema es 365 días y el cálculo usa la fecha de creación del pedido. Es un parámetro técnico, no una obligación legal universal ni prueba de borrado a los 365 días. |
| Seguridad, auditoría y expedientes de soporte/derechos | Durante lo necesario para investigar el caso, acreditar la atención o cumplir una obligación identificada, separando datos útiles de datos excesivos y revisando el bloqueo o eliminación | No existe una matriz ni una purga integral automática para estas categorías. Deben definirse responsables, plazos, inicio de cómputo y excepciones justificadas antes de datos reales. |
| Sesiones y enlaces de seguridad | Durante la validez necesaria para autenticar o resolver el enlace, sin equiparar validez con eliminación material | El código configura sesiones de 7 días, enlaces de activación de 1 hora y recuperación de 30 minutos. La caducidad limita su uso; no certifica su borrado físico al vencer. |
| Respaldos y exportaciones | Con calendario propio, acceso limitado y eliminación/rotación documentadas; las restauraciones deben atender las supresiones procedentes | Las copias SQL/SQLite locales no tienen vencimiento automático implementado. La ventana de Time Travel de D1 depende del proveedor y plan: su documentación indica 7 días para Free y 30 para Paid. No es el plazo de los archivos locales ni una garantía de eliminación de toda copia. |

**Actualmente \`RETENTION_MODE=dry-run\`: la retención funciona en simulación y no elimina información por sí sola.** El cron productivo está vacío y esta revisión no habilita el mantenimiento. La eliminación manual de un pedido, cuando esté autorizada, tampoco es el cierre completo de la cuenta ni borra WhatsApp, archivos descargados o todos los respaldos.

El operador y cada negocio deben completar una matriz de conservación antes de recibir datos reales. Las obligaciones y excepciones legales deben evaluarse por categoría; no se selecciona el mayor plazo técnico disponible por defecto. El anexo TRATAMIENTO.md trata la devolución y conservación residual al finalizar el encargo. [Ventanas de recuperación D1](https://developers.cloudflare.com/d1/reference/time-travel/).

## 6. Información, acceso, rectificación, supresión y oposición

Para datos de una cuenta, soporte o seguridad propios de RutaNova, escribe a rutanovasaas@gmail.com. Para pedidos, dirige la solicitud al negocio responsable; si desconoces su canal o el formulario no está disponible, puedes usar ese correo para su recepción y derivación. El ejercicio de derechos no se condiciona a que siga vigente un piloto ni a pagar una suscripción.

Indica el derecho solicitado, un canal de respuesta y la información mínima para localizar el caso. No envíes contraseñas o tokens. Se debe verificar proporcionalmente identidad/representación antes de revelar o modificar información. El módulo existente permite registrar referencia y estado y marcar la verificación realizada por el administrador; esa marca no es una verificación documental automática. Se deben conservar la recepción, actuaciones y evidencia de respuesta sin revelar información de terceros.

Plazos generales verificados: información, **8 días hábiles**; acceso, **20 días hábiles**; rectificación, supresión/cancelación u oposición, **10 días hábiles**, contados desde el día siguiente de presentación. La ampliación de los derechos distintos de información es excepcional, una sola vez y hasta igual plazo, con justificación comunicada dentro del plazo original. Cuando la información sea insuficiente o errónea para atender la solicitud, el requerimiento adicional del artículo 70 debe hacerse dentro de 7 días hábiles; la persona dispone de 10 días hábiles desde el día siguiente de recibirlo para acompañar la información. El cómputo de respuesta se suspende en ese supuesto hasta que se atienda el requerimiento, con las consecuencias legales de no hacerlo; una verificación informal no permite detener arbitrariamente el plazo. [Reglamento, arts. III.8 y 69–71](https://diariooficial.elperuano.pe/Normas/obtenerDocumento?idNorma=23#page=31).

Cuando RutaNova reciba una petición como encargado, el procedimiento debe atender la derivación inmediata del supuesto del artículo 66.5 y el máximo de 3 días hábiles del 66.4 cuando corresponda. No se confunden estos plazos de derivación con los de respuesta al titular. Una negativa debe motivarse e informar la vía de tutela ante la ANPD. El registro informático de un expediente no calcula estos plazos, no envía una respuesta y no ejecuta por sí solo una supresión. Se necesita seguimiento humano y un canal de respuesta verificable; tampoco hay aún bloqueo automático por solicitud de cancelación.

La ruta web de derechos prevista requiere ajustes de acceso en producción; no se presenta aquí como un canal público ya operativo. El correo designado debe contar con una persona responsable y seguimiento de vencimientos antes de atender datos reales.

## 7. Bancos de datos y trámites pendientes

La identificación siguiente es funcional y provisional, **no una denominación registral aprobada ni una inscripción comprobada**:

| Conjunto funcional | Titular/responsable que debe precisarse | Pendiente |
| --- | --- | --- |
| Cuentas y relación con negocios de RutaNova | Operador para sus tratamientos propios | Definir alcance y nombre registral, verificar si existe inscripción y tramitar la que corresponda. |
| Soporte y seguridad propios del operador | Operador, separando los expedientes tratados por cuenta de negocios | Delimitar si integra el anterior u otros bancos y aprobar su inventario/conservación. |
| Pedidos y destinatarios de cada negocio | Cada negocio cuando determine ese tratamiento; RutaNova presta el encargo | Identificar responsable y banco aplicable y documentar instrucciones/registro que corresponda. |

No se dispone en esta revisión de constancias o códigos ANPD y no se afirma que una solicitud haya sido presentada. El operador debe confirmar su situación, preparar inventario y representación y atender la inscripción/modificación que proceda mediante el registro oficial; cada negocio debe revisar sus obligaciones. La creación de una tabla o una D1 no realiza ese trámite. [Inscripción ante la ANPD](https://www.gob.pe/institucion/anpd/pages/8060-inscribir-banco-de-datos-en-el-registro-nacional-de-proteccion-de-datos-personales).

## 8. Seguridad, incidentes y copias externas

Se han comprobado controles de sesión y correo verificado, roles/permisos, filtros por empresa, validaciones, protección antiabuso y auditoría de determinadas acciones. Son controles de aplicación, no una promesa de inaccesibilidad absoluta para administradores de infraestructura, cifrado extremo a extremo, auditoría inalterable o ausencia de riesgos.

Los incidentes se atenderán mediante el procedimiento organizativo propuesto en TRATAMIENTO.md, que debe aprobarse y asignarse a responsables. El código no detecta ni notifica automáticamente todas las brechas a personas o autoridades. Las obligaciones de comunicación se evaluarán en cada caso; un aviso de la interfaz o un recordatorio de pedidos no reemplaza esa evaluación.

Las exportaciones contienen datos personales: CSV y Excel (.xlsx) pueden incluir tipo y número de documento registrados para envíos por agencia, además de dirección, teléfono y notas. El Excel deja ambos campos de documento vacíos para delivery propio y no incluye tarifa interna; el CSV puede incluirla. Las descargas requieren permisos por empresa y su auditoría no guarda documentos completos. Las descargas deben limitarse a personas autorizadas y a la finalidad necesaria. No constituyen una exportación integral de cuenta ni deben remitirse sin depurar para atender el derecho individual de otra persona. La eliminación en RutaNova no elimina copias que el negocio o terceros hayan conservado fuera del sistema.

## 9. Revisión y puesta en vigor

Este texto debe coordinarse con TERMINOS.md y TRATAMIENTO.md, con los contratos y los avisos particulares de cada negocio. Permanecen pendientes la matriz de conservación, las entidades/transferencias, los trámites ANPD que correspondan y los procedimientos humanos de derechos e incidentes. La versión y fecha de entrada en vigor se indican junto al texto publicado. La aprobación del contenido por el propietario no constituye una certificación externa de cumplimiento legal.`,
  },
  {
    id: 'terminos',
    title: 'Condiciones del servicio de RutaNova',
    markdown: `# Condiciones del servicio de RutaNova

## 1. Objeto y alcance del servicio

RutaNova permite a cada negocio organizar solicitudes de envío y utilizar las funciones y capacidades del plan habilitado. Ofrece un plan Gratis y planes de pago sujetos a contratación y activación manual. No es transportista, no genera guías oficiales ni confirma por sí mismo el transporte, pago o entrega de los pedidos.

El registro comercial está disponible para nuevas empresas. La cuenta se habilita después de verificar el correo y aceptar los avisos y condiciones aplicables. Cada empresa nueva comienza con Gratis. La contratación de Pro es voluntaria y se gestiona por separado.

Las pruebas o pilotos gratuitos autorizados se mantienen separados de la contratación comercial. Su vencimiento, la verificación del correo o la continuidad de uso no los convierten automáticamente en planes de pago. El servicio puede presentar incidencias, cambios e interrupciones; esto no elimina los derechos de las personas ni las responsabilidades que resulten exigibles conforme a la normativa aplicable.

## 2. Vigencia, renovación y suspensión

El plan Gratis no requiere pagar una suscripción. Para un plan de pago, la solicitud y el reporte del pago no activan el servicio por sí solos: RutaNova debe verificar el pago y aprobar manualmente el período correspondiente. Las fechas de inicio y fin registradas y comunicadas al negocio identifican su vigencia.

El ciclo mensual comprende un mes y el anual doce meses. Las cuotas de registros y seguimiento que correspondan se mantienen mensuales, también en el ciclo anual. La renovación requiere una nueva solicitud, revisión del pago y aprobación manual; no hay cobro ni renovación automáticos. Si se renueva antes de vencer, el nuevo período comienza al finalizar la vigencia ya pagada. Al vencer Pro sin renovación se aplican las condiciones de Gratis y se conservan los datos e historiales.

Los pilotos gratuitos previamente admitidos conservan la vigencia que se les haya comunicado y no generan una obligación de contratar. El paso a un plan de pago exige una decisión expresa del negocio y la aceptación de las condiciones comerciales aplicables antes del pago. Estas condiciones no modifican por sí solas las aceptaciones o períodos anteriores.

La suspensión puede ser necesaria por riesgos de seguridad, uso indebido, una petición acreditada del responsable o una incidencia que impida prestar el servicio de forma segura. Debe ser proporcional y motivada. Procedimiento propuesto para aprobación: comunicar al contacto verificado la causa, alcance, efectos y canal de revisión con antelación razonable cuando sea posible; ante una urgencia de seguridad, restringir primero lo indispensable y comunicarlo sin demora indebida. La suspensión o el vencimiento no equivalen a eliminar información.

El sistema muestra la vigencia y contiene controles de suspensión; no envía automáticamente correos de vencimiento, renovación o suspensión. El operador debe asignar quién realizará las comunicaciones manuales y conservará su evidencia.

## 3. Planes, precios y revisión manual de pagos

Los planes de referencia son:

| Plan | Precio mensual | Precio anual | Registros mensuales | Usuarios |
| --- | --- | --- | --- | --- |
| Gratis | S/ 0 | S/ 0 | 30 | 1 administrador |
| Pro | S/ ${monthlyPrice} | S/ ${annualPrice} | Sin límite comercial mensual | Hasta 10 usuarios, sujetos a permisos |

Pro anual se paga en un solo importe de S/ ${annualPrice} por doce meses. Ahorra S/ ${annualSaving} frente a doce mensualidades de S/ ${monthlyPrice}, equivalente a dos meses gratis. El cupo de Gratis se aplica cada mes y no constituye una bolsa anual. Pro no tiene un tope comercial mensual de pedidos; conserva los controles de seguridad, frecuencia de solicitudes y prevención del abuso. Las suscripciones, períodos y condiciones previamente contratados se conservan conforme a sus registros y condiciones aplicables. El acceso interno del propietario no constituye una oferta al público. Las demás funciones y permisos corresponden al plan presentado al negocio.

Un pedido válido consume un cupo de Gratis cuando se registra correctamente. Los reintentos técnicos identificados como la misma solicitud y la edición de un pedido existente no consumen otro cupo. Un formulario sin enviar no es un pedido registrado ni se guarda como borrador en el servidor. Anular o eliminar posteriormente un pedido válido no devuelve automáticamente el cupo y no debe emplearse para eludir los límites del plan.

Antes del pago deben confirmarse por el WhatsApp comercial de RutaNova el plan, ciclo, importe total, fechas aplicables e instrucciones del operador. Los pagos se coordinan mediante Yape, Plin o transferencia conforme a esas instrucciones y se verifican manualmente. RutaNova no realiza un cargo automático desde la plataforma. Abrir WhatsApp o comunicar un método, referencia o importe no acredita la recepción del dinero ni activa el plan.

No hay cobros automáticos, renovación automática ni conversión de un piloto gratuito en una contratación pagada por silencio. Cualquier contratación pagada exige la aceptación separada de las condiciones comerciales aplicables.

Los pagos de la suscripción de RutaNova son distintos de los importes que cada negocio acuerde y gestione por sus productos o envíos. RutaNova no confirma que esos cobros hayan ocurrido ni actúa como pasarela de pagos del negocio. El ejercicio de derechos sobre datos personales no depende de contratar, renovar o pagar una suscripción.

Los períodos de prueba Pro son opcionales y pueden concederse por un plazo informado y configurable. Al vencer no se cobran ni se convierten automáticamente en suscripciones pagadas. El seguimiento automático se ofrecerá una vez verificada su activación. Tendrá cuotas mensuales y estará sujeto a la disponibilidad y los permisos efectivos del proveedor. Una fecha de despacho por agencia no garantiza una fecha de entrega.

## 4. Cuenta, permisos y datos del negocio

Debe utilizarse un correo propio verificable, mantener protegidas las credenciales y otorgar sólo los permisos necesarios a colaboradores. La empresa debe informar a los destinatarios sobre su tratamiento y proporcionar datos legítimos y pertinentes. El RUC del negocio es opcional en el registro del producto; los requisitos que imponga una autoridad o una operación concreta se analizan por separado.

El negocio decide la información de sus pedidos y da instrucciones autorizadas dentro del servicio. RutaNova gestiona separadamente sus tratamientos propios de cuentas, soporte y seguridad. El aviso PRIVACIDAD.md describe datos y finalidades; TRATAMIENTO.md delimita el encargo, la confidencialidad y los procedimientos pendientes. La disponibilidad de un panel administrativo no concede autorización para usos ajenos al servicio.

## 5. Solicitudes, transportistas y delivery propio

La importación técnica de un directorio no acredita que sus oficinas estén operativas ni concede derechos de redistribución. Los registros inconsistentes o sin datos esenciales no se ofrecen como destinos confirmados. El negocio puede aportar un catálogo para su propio formulario si declara y documenta que puede almacenarlo y mostrarlo con ese fin; debe mantener su exactitud y comunicar su revocación o vencimiento. La plataforma conserva la procedencia y los permisos declarados, sin presentarlos como una verificación física oficial.

RutaNova **no es una transportista y no genera guías oficiales**. Una solicitud registrada no acredita despacho, recojo, disponibilidad de una agencia o entrega. El formulario ofrece las agencias habilitadas por el negocio con recojo informado por el proveedor. Al habilitar Shalom u Olva Courier, el formulario también puede mostrar agencias cuyo recojo figura como desconocido. El formulario advierte al comprador y el negocio debe confirmar la disponibilidad con la agencia antes de coordinar el envío. La disponibilidad de Shalom, Expreso Marvisur y Olva Courier depende de esos datos. Su aparición no implica representación ni certificación de sus oficinas. Las condiciones de transporte y entrega deben confirmarse con el transportista que corresponda.

Las etiquetas **PDF/QR son herramientas internas del negocio** y no sustituyen documentos oficiales ni garantizan seguimiento del transportista. El negocio debe revisar los datos antes de utilizarlas.

WhatsApp requiere apertura y envío manual por la persona usuaria; el sistema no acredita que el mensaje haya sido enviado automáticamente. Se distingue el número del negocio del contacto comercial de RutaNova.

En delivery propio la dirección exacta es obligatoria, la referencia es opcional y el DNI permanece deshabilitado. El comprador puede ver el precio de entrega que publique el negocio para su distrito, incluido el delivery gratuito. Si el precio queda por confirmar, el negocio lo comunica posteriormente. Un precio desconocido no se presenta como cero. Esta regla no altera los importes que el negocio gestione internamente o acuerde directamente con su comprador.

## 6. Errores, cambios importantes y comunicaciones

El negocio debe comunicar incidencias al correo oficial con la referencia y la información necesaria, sin contraseñas, tokens o datos excesivos. El operador debe registrar el caso, evaluar su alcance y mantener informado al negocio mediante el procedimiento de soporte aprobado. No se ofrece un porcentaje de disponibilidad, tiempo de recuperación garantizado o atención permanente que no estén acordados y respaldados operativamente.

**Regla propuesta para cambios importantes:** identificar qué cambia, sus motivos y fecha prevista; comunicarlo al contacto verificado con anticipación razonable cuando sea posible; distinguir un ajuste técnico de un cambio de finalidad o de las condiciones aceptadas; y recabar la nueva aceptación que corresponda antes de aplicar cambios que la exijan. No se considera que continuar usando el sistema pruebe automáticamente la aceptación de cualquier cambio.

La comunicación y renovación de aceptación todavía no tienen un flujo técnico integral. El operador debe establecer su mecanismo y evidencia antes de utilizar esta regla con negocios reales. Esta cláusula no incorpora una exoneración general por pérdida de información, fallos de seguridad o incumplimiento.

## 7. Exportación, solicitud de cierre y tratamiento posterior

El administrador o colaborador con permiso y función de exportación habilitados puede descargar pedidos por empresa en CSV o Excel, dentro de los límites existentes. Las exportaciones manejan hasta 10.000 registros por operación y sus campos difieren: CSV y Excel (.xlsx) pueden contener tipo y número de documento para envíos por agencia, además de teléfono, dirección y notas. El Excel deja ambas columnas de documento vacías para delivery propio y no incluye tarifa interna; el CSV puede incluirla. Las descargas requieren permisos por empresa y su auditoría no guarda documentos completos. Para volúmenes mayores o necesidades diferentes, se debe coordinar una entrega verificada por etapas; no se promete un botón de exportación integral de todos los datos de cuenta.

El negocio puede solicitar exportación asistida o cierre al correo oficial. **Procedimiento propuesto, de atención manual:** verificar identidad/representación y empresa; aclarar datos y alcance; acordar devolución y un canal seguro; identificar obligaciones justificadas de conservación; revocar accesos cuando proceda; ejecutar únicamente las operaciones autorizadas y dejar constancia de lo entregado, bloqueado, eliminado o pendiente. No debe enviarse una base completa mediante un enlace público.

Si el vencimiento o la suspensión impiden una descarga en el panel, se debe coordinar esa solicitud por el canal verificado de soporte; no se garantiza que la descarga autoservicio siga habilitada después de vencer.

No existe actualmente un cierre integral de cuenta que ejecute por sí solo ese procedimiento. Una desactivación, el vencimiento del piloto o la eliminación de un pedido no acreditan supresión de todos los datos, sesiones, expedientes y copias. Al vencer o suspender pueden limitarse operaciones y formularios; no se afirma que desaparezca inmediatamente todo acceso de lectura del propietario. El cierre debe comprobar las restricciones efectivas y las revocaciones que correspondan.

Los criterios y pendientes de conservación son los de PRIVACIDAD.md, sección 5, y TRATAMIENTO.md, sección 8. **La retención automática está en simulación (\`dry-run\`) y no borra por sí sola.** La finalización del piloto no justifica conservar indefinidamente ni equivale a una autorización para suprimir datos necesarios para obligaciones identificadas. Las copias externas, respaldos y restauraciones necesitan su propio tratamiento documentado. Solicitar derechos no exige una suscripción vigente o pagada.

## 8. Aceptación, versión y límites de la evidencia actual

El registro actual exige marcar la aceptación de condiciones y verifica ese dato en el servidor. Guarda versión y fecha en la empresa y registra un evento de alta con el actor y referencias de términos/privacidad. Los pedidos conservan la versión del aviso y la fecha del registro, con la aceptación exigida en el flujo correspondiente.

El registro comercial exige la versión y huella exactas de los documentos presentados y una aceptación específica del acuerdo de tratamiento por una persona que confirma representar al negocio. El servidor rechaza versiones vacías o distintas y conserva empresa, actor, fecha, versión, huellas y copia de los textos aceptados. El administrador puede revisar y registrar la aceptación aplicable desde Privacidad. Esto no acredita por sí solo las facultades declaradas, la aceptación de todos los colaboradores o la comunicación de todos los cambios posteriores. Verificar el correo no equivale a aceptar ese acuerdo.

**Mecanismo propuesto antes de usar datos reales:** presentar los textos aplicables con su versión; recoger una acción expresa del responsable que acepte el encargo y las instrucciones; registrar empresa, actor, fecha, versiones y huellas del contenido; conservar los documentos aceptados; rechazar o renovar la aceptación si cambió la versión; y gestionar las aceptaciones de colaboradores y modificaciones que correspondan. La propuesta debe aprobarse e implementarse o formalizarse mediante un acuerdo verificable separado; no se declara que ya esté desplegada.

## 9. Estado y alcance de publicación

El correo oficial del operador es rutanovasaas@gmail.com. Permanecen por definir la capacidad de comunicaciones/soporte, el procedimiento de exportación y cierre, la matriz de conservación y la evidencia completa de aceptación, además de los pendientes de los otros dos documentos. La versión y fecha de entrada en vigor se indican junto al texto publicado. La publicación de estas condiciones no activa por sí sola el acceso comercial ni los cobros. La aprobación del contenido por el propietario no constituye una certificación externa de cumplimiento legal.`,
  },
  {
    id: 'tratamiento',
    title: 'Tratamiento de datos por cuenta del negocio',
    markdown: `# Tratamiento de datos por cuenta del negocio

## 1. Partes, objeto y roles diferenciados

Este acuerdo propuesto delimita el tratamiento necesario para organizar pedidos de cada negocio mediante RutaNova. El negocio actúa como responsable de sus pedidos cuando determina sus finalidades, datos y destinatarios; debe identificar a su representante y contacto y contar con legitimación para sus instrucciones. RutaNova presta el tratamiento por cuenta del negocio dentro de las funciones autorizadas. No adquiere por ello la titularidad de esos datos ni autorización para usarlos en finalidades propias ajenas al servicio.

RutaNova puede actuar como responsable de tratamientos propios de cuentas, seguridad, soporte y relación con negocios. Estos tratamientos se separan por finalidad y se describen en PRIVACIDAD.md. Una misma relación de servicio no convierte todos los datos en un único banco ni todas las operaciones en un encargo. La calificación y las bases aplicables deben confirmarse antes de recibir datos reales.

El presente borrador no identifica al negocio con datos inventados ni certifica sus permisos. El RUC opcional en el producto no sustituye la identificación y representación necesarias para formalizar el acuerdo que corresponda.

## 2. Datos, operaciones e instrucciones permitidas

El negocio que habilite las preferencias de clientes frecuentes debe informar de su finalidad y ofrecer la opción voluntaria de recordarlas. RutaNova limita la recuperación a ese negocio y dispositivo, permite su revocación y conserva separadamente las preferencias de delivery, Shalom y Marvisur. No incluye documentos de identidad. El permiso tiene una duración máxima de 30 días; los perfiles vencidos dejan de recuperarse y su eliminación física requiere el mantenimiento autorizado o una purga administrativa acotada. La purga de perfiles vencidos no elimina los pedidos ni sus evidencias. La exportación de pedidos mantiene los permisos y la auditoría existentes; no añade una descarga pública de perfiles.

El negocio puede aportar un catálogo para su propio formulario si declara y documenta que tiene permiso para almacenarlo y mostrarlo con ese fin. Debe mantener su exactitud y comunicar la revocación o el vencimiento de ese permiso. La importación no acredita operación actual ni derechos de redistribución de terceros; los registros inconsistentes o sin datos esenciales no se ofrecen como destinos confirmados. El origen y las autorizaciones declaradas se conservan sin presentarlos como una verificación física oficial.

El encargo comprende, en la medida necesaria y habilitada, recepción y validación de solicitudes, almacenamiento por empresa, consulta, organización de estados, actualización autorizada, preparación de resúmenes, etiquetas PDF/QR y exportaciones y atención asistida de derechos o supresiones que procedan. Los datos y condiciones de obligatoriedad se detallan en PRIVACIDAD.md, sección 2; no deben recogerse datos sensibles o ajenos a esa coordinación.

Los cambios en pedidos y la configuración del negocio expresan instrucciones dentro de sus permisos; no autorizan transferencias o finalidades nuevas. Las actuaciones extraordinarias de soporte, devolución, conservación por excepción o supresión integral deben documentarse mediante instrucciones acreditadas. Si una instrucción es insuficiente, contradice las restricciones del sistema o puede ser incompatible con la normativa, se debe aclarar o limitar la actuación antes de ejecutarla. No se implementó un módulo general de recepción/aprobación de instrucciones fuera de esos flujos.

No se autoriza publicidad, venta de bases, entrenamiento de modelos o combinación de datos entre negocios. RutaNova no es transportista ni genera guías oficiales. La selección de Shalom o Expreso Marvisur no transmite automáticamente datos al transportista; el negocio debe controlar la comunicación posterior que realice y los permisos del catálogo que utilice.

El delivery mantiene dirección exacta obligatoria, referencia opcional y DNI deshabilitado. Las tarifas internas se mantienen privadas. El comprador puede ver el precio de entrega que publique el negocio. Si el precio queda por confirmar, el negocio lo comunica posteriormente. Las etiquetas PDF/QR son herramientas internas. WhatsApp se utiliza mediante un enlace y envío manual; sus mensajes y copias quedan fuera del borrado directo de RutaNova. Estas reglas son coherentes con TERMINOS.md y PRIVACIDAD.md.

## 3. Confidencialidad, acceso y controles comprobados

El acceso de la aplicación exige sesión/correo verificado y membresía/empresa activas según el flujo; se aplican roles y permisos, filtros por empresa y restricciones de base de datos. Hay validaciones de entrada, protección Turnstile en los flujos previstos, límites de abuso y registros de auditoría para determinadas operaciones. Las contraseñas se gestionan mediante el componente de autenticación con hash; las cookies productivas usan atributos de seguridad. La preparación productiva conserva gates de cierre y admite una fase restringida de comprobación antes de beta.

Estas medidas son aislamiento de aplicación y controles concretos del código, no una promesa de bases físicas separadas por negocio, inaccesibilidad para administradores de infraestructura, cifrado extremo a extremo, auditoría inalterable o ausencia de vulnerabilidades. Los registros no acreditan por sí solos un control individual de todos los accesos de soporte.

**Obligación organizativa propuesta:** limitar el acceso humano a personal autorizado y obligado a confidencialidad; asignar el mínimo privilegio; registrar motivo, alcance y resultado de accesos excepcionales; atender incidentes y requerimientos legítimos; y retirar permisos al dejar de ser necesarios. El operador debe aprobar esa organización y sus compromisos. No se afirma que existan contratos de confidencialidad firmados o un sistema de autorización temporal por caso que no han sido comprobados.

El superadministrador accede a funciones de plataforma y metadatos de empresas según permisos del servidor; ese rol no se asigna por una declaración del cliente ni supone autorización para explotar datos de otros negocios. Las exportaciones y la administración de infraestructura también requieren controles humanos y de credenciales.

## 4. Cloudflare, Brevo y subcontratación

Tracking Perú proporciona el catálogo de agencias mediante el plan Básico con el permiso de almacenamiento y exhibición confirmado. Las consultas al catálogo no incluyen datos del destinatario. El flujo de seguimiento automático requiere verificaciones técnicas y permisos efectivos sobre los estados. Cuando se habilite, el negocio instruirá únicamente el seguimiento de pedidos propios o de clientes que lo autoricen. Se comunicarán el transportista, la guía y el segundo factor exigido; no se enviarán datos del destinatario innecesarios. RutaNova conservará estados e hitos mínimos y excluirá datos personales innecesarios de las respuestas originales. Los enlaces aleatorios y revocables no publicarán DNI, dirección completa, teléfonos del destinatario ni códigos de recojo. El origen del catálogo y su capacidad de recojo no equivalen a una verificación física actual de cada oficina. La retención y las atribuciones se ajustarán a los permisos efectivos y a las instrucciones documentadas.

La infraestructura de ejecución/D1 utiliza Cloudflare y los correos de activación/recuperación utilizan Brevo. Deben identificarse las entidades contratantes efectivas, el servicio prestado, los datos accesibles, países/destinos, subencargados y condiciones aplicables. El operador debe conservar la evidencia del DPA y de las autorizaciones que procedan antes de poner datos reales a disposición de un proveedor. La presencia de una API Key o una cuenta Free no acredita que se haya documentado todo ese encargo.

Cloudflare Turnstile tiene funciones como proveedor de protección y tratamientos propios de señales para mejorar la detección; se debe respetar esa distinción y su aviso, conforme se explica en PRIVACIDAD.md. Las actividades propias de un proveedor no deben presentarse automáticamente como instrucciones del negocio. Brevo recibe lo necesario para los mensajes de autenticación; esta integración no sincroniza el catálogo ni envía automáticamente pedidos o DNI por correo.

Los nuevos proveedores o cambios que amplíen el tratamiento requieren la revisión y autorización aplicables y comunicación al negocio. No se concede una autorización ilimitada e irrevocable por este borrador. Las condiciones específicas de subcontratación deben constar en el acuerdo aprobado; las publicaciones generales de Cloudflare o Brevo no prueban que el operador haya firmado o aceptado una versión concreta. Referencias: [DPA Cloudflare](https://www.cloudflare.com/cloudflare-customer-dpa/), [adenda Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/), [localización del DPA Brevo](https://help.brevo.com/hc/es/articles/15403782599570--D%C3%B3nde-puedo-encontrar-el-Acuerdo-de-procesamiento-de-datos-DPA).

## 5. Transferencias internacionales

Puede existir alojamiento o acceso fuera de Perú por los proveedores y sus servicios. No se ha acreditado una localización exclusivamente peruana. Antes de datos reales deben documentarse importadores/destinos, finalidades y las garantías o habilitación aplicables al flujo concreto, así como la información y autorizaciones exigibles. Las cláusulas o certificaciones referidas a otros regímenes no se presentan como aprobación automática bajo normativa peruana.

Las comunicaciones manuales mediante WhatsApp, las descargas y las entregas a transportistas tienen su propio alcance y destinatarios y deben registrarse cuando corresponda. La eliminación en la plataforma no ejecuta la eliminación en esos servicios o dispositivos.

## 6. Derechos de destinatarios e instrucciones de atención

El negocio atiende los derechos relativos a sus pedidos y RutaNova debe cooperar en el ámbito del encargo; para tratamientos propios atiende el operador. La recepción por el encargado debe derivarse y coordinarse conforme a los supuestos del artículo 66 del Reglamento. Los canales, plazos generales y reglas de verificación se establecen en PRIVACIDAD.md, sección 6, y se aplican conjuntamente; no se crea un cómputo distinto en este acuerdo.

**Procedimiento propuesto:** dejar constancia de recepción y fecha; identificar negocio y titular sin revelar datos de terceros; derivar al responsable y comunicar la derivación que corresponda; verificar identidad/representación de forma proporcional; evaluar bloqueo, rectificación, entrega, oposición o supresión y sus excepciones; ejecutar sólo actuaciones autorizadas; y conservar respuesta, evidencia de entrega y resultado. Una marca de «identidad verificada» es una declaración del administrador, no una validación documental automática.

El módulo existente registra y permite revisar expedientes. No calcula plazos, contesta al titular ni realiza automáticamente una rectificación/supresión al marcarlos como completados. Tampoco ofrece bloqueo integral automático al recibir cancelación. Los derechos y su atención no quedan sujetos a que el piloto siga vigente o a un cobro. La ruta web productiva requiere corrección; el canal designado para recepción y coordinación es rutanovasaas@gmail.com y debe contar con seguimiento humano.

## 7. Incidentes: comunicación y actuación

**Procedimiento organizativo propuesto, pendiente de asignación y aprobación operativa:** quien advierta una incidencia informa al contacto designado sin enviar claves o información excesiva; el operador registra fecha de conocimiento, empresa, naturaleza y alcance disponible; limita el acceso o exposición que proceda preservando evidencia; coordina con el negocio y proveedores; documenta decisiones, medidas y comunicaciones y verifica el cierre. La comunicación al negocio debe ser inmediata cuando RutaNova actúe como encargado; no debe esperar a que concluya toda la investigación.

Los artículos 34–36 del Reglamento regulan documentación y comunicaciones: en sus supuestos se prevén avisos dentro de 48 horas a la ANPD y al titular, y al CNSD cuando corresponda. La notificación se evalúa según el incidente y las reglas aplicables; no se declara que todo error de la beta constituya una brecha notificable. [Reglamento vigente, arts. 34–36](https://diariooficial.elperuano.pe/Normas/obtenerDocumento?idNorma=23#page=25).

El código no proporciona detección integral, expediente de incidentes, aviso automático de brecha o envío a autoridades/titulares. Los recordatorios internos de pedidos no cumplen esa función y siguen deshabilitados. Deben definirse responsable, suplente, disponibilidad del contacto y mecanismo de escalamiento antes de datos reales; esa carencia no suspende las obligaciones legales cuando surjan.

## 8. Terminación, devolución, conservación y eliminación

La vigencia del encargo se coordina con el plan Gratis, el período comercial habilitado o el piloto gratuito autorizado, según corresponda, sin equiparar su finalización a un borrado instantáneo. Los ciclos de contratación y su renovación se describen en TERMINOS.md; los pilotos no se convierten automáticamente en planes de pago. La terminación, el vencimiento o la suspensión no sustituyen las instrucciones acreditadas de devolución, conservación o supresión ni condicionan el ejercicio de derechos a pagar o renovar. Los cobros de cada negocio por sus productos o envíos son distintos de la suscripción de RutaNova.

**Procedimiento de finalización propuesto:** recibir una solicitud acreditada o registrar la causa de fin; delimitar empresa/datos e instrucciones; preparar devolución por canal seguro y confirmar su recepción o dejar constancia de las limitaciones; decidir y documentar las retenciones concretas que sean procedentes; revocar accesos según el alcance; ejecutar eliminación/anonimización o bloqueo autorizado; coordinar las copias y dejar constancia de cada actuación y pendiente. No se condiciona el ejercicio de derechos a una renovación pagada.

El sistema permite exportar pedidos, no todos los datos de cuenta: CSV y Excel tienen los campos y límites expuestos en TERMINOS.md. CSV y Excel (.xlsx) pueden incluir tipo y número de documento para envíos por agencia, junto con otros datos personales. El Excel deja ambas columnas de documento vacías para delivery propio y no incluye tarifa interna; el CSV puede incluirla. La descarga requiere permisos por empresa y su auditoría no guarda documentos completos. El negocio debe proteger las copias y limitar destinatarios. Una exportación de empresa requiere depuración antes de atender un acceso individual.

No existe cierre integral o purga completa de un negocio. Las desactivaciones y la eliminación manual de pedidos no certifican eliminación de todos los datos y copias. **La retención automática está en simulación (\`dry-run\`) y no elimina información por sí sola.** El rango técnico de pedidos, 30–1825 días con valor inicial de esquema 365, no sustituye las obligaciones legales ni justifica guardar indefinidamente.

Como límite que debe revisarse para la conservación residual de un encargo, el artículo 31.2 contempla un máximo de 2 años desde el último encargo, con supuestos y excepciones vinculados a la Ley. No se adopta ese máximo como plazo rutinario ni como autorización para conservar todo durante 2 años; se requiere analizar y documentar el caso y la devolución al responsable que corresponda. [Reglamento, art. 31.2](https://diariooficial.elperuano.pe/Normas/obtenerDocumento?idNorma=23#page=24).

## 9. Respaldos, restauraciones y copias fuera del servicio

Hay herramientas de copia/restauración local e integridad; no acreditan cifrado integral de todos los respaldos, un calendario automático, RPO/RTO o recuperación garantizados. Deben identificarse las copias, accesos, responsables, fecha de creación, rotación/eliminación y retenciones justificadas, separando las ventanas del proveedor de los archivos locales.

Las copias no deben reintroducir datos suprimidos a uso ordinario: el procedimiento debe restringir su uso a recuperación autorizada y reaplicar las supresiones/bloqueos que procedan antes de reabrir el servicio. Hoy no hay un mecanismo integral comprobado que lo automatice; la retención/rotación y esa reconciliación quedan pendientes. Las descargas y mensajes que controle el negocio requieren su propio procedimiento. Los límites documentados de D1 no prueban eliminación de todas esas copias.

## 10. Aceptación, instrucciones y versión aplicable

El acuerdo debe aceptarlo una persona con facultades por el negocio mediante una acción expresa verificable, identificando empresa, actor, fecha, versión e instrucciones y conservando una copia o huella del texto aprobado. Los cambios que alteren el encargo requieren la comunicación y aceptación que correspondan. Ese es el mecanismo propuesto para su formalización; no se presume por verificar un correo o abrir un formulario.

La aplicación comercial recoge la aceptación inicial de términos/privacidad y, separadamente, la aceptación específica del acuerdo de tratamiento por quien confirma representar al negocio. Compara la versión y huella presentadas con las del servidor y conserva empresa, actor, fecha y copia de los documentos. La declaración no comprueba automáticamente las facultades de representación ni la aceptación de todos los colaboradores o modificaciones posteriores. Las instrucciones particulares y los cambios del encargo que correspondan deben completarse mediante el acuerdo y evidencia verificables aplicables.

## 11. Pendientes y alcance de publicación

Permanecen pendientes las instrucciones y datos del negocio, el alcance del encargo, inventario/registro ANPD que corresponda, contratos y flujos de proveedores, matriz de conservación, finalización/copia, procedimientos humanos y aceptación específica. El operador debe resolverlos con cada negocio y someter los puntos jurídicos a revisión profesional. La versión y fecha de entrada en vigor se indican junto al texto publicado. Publicar este acuerdo no abre el servicio ni registra su aceptación por ningún negocio. La aprobación del contenido por el propietario no constituye una certificación externa de cumplimiento legal.`,
  },
] as const;
