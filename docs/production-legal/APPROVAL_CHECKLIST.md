# Revisión previa a la beta de producción

Estado: **borrador interno; no aprobado ni publicado**. Estos archivos no se importan a la interfaz. No autorizan un despliegue, una transferencia de datos ni el uso comercial de catálogos de terceros.

## Información que debe proporcionar el operador

- Nombre legal y domicilio o dirección de atención que corresponda. No utilizar nombres ni direcciones de prueba.
- Correo de atención: `rutanovasaas@gmail.com`. Confirmar el procedimiento y la persona responsable de responder.
- RUC, únicamente si el operador dispone de él y corresponde comunicarlo; no inventarlo ni hacerlo obligatorio en el registro de negocios.
- Versión aprobada del aviso y fecha de entrada en vigor. La versión no puede contener `draft`, `borrador` o `pendiente`.

## Decisiones que requieren revisión

1. Determinar las responsabilidades del operador y de cada negocio respecto de los datos de cuentas y destinatarios; aprobar las instrucciones de tratamiento.
2. Inventariar las categorías de datos, finalidades, base jurídica o consentimiento aplicable y los avisos de cada formulario. El envío de una solicitud no debe autorizar publicidad por defecto.
3. Confirmar el proveedor de correo efectivo (Resend o Brevo), sus condiciones, remitente autorizado, subencargados y transferencias aplicables. No afirmar que Gmail ya es un remitente comercial verificado de otro proveedor.
4. Revisar Cloudflare, Turnstile y cualquier otro proveedor realmente utilizado, ubicaciones de tratamiento, transferencias y medidas acordadas. Turnstile no debe desactivarse para completar esta revisión.
5. Definir y probar la recepción, verificación proporcional de identidad, plazos, respuesta y trazabilidad de solicitudes de derechos. No pedir credenciales ni documentos completos en la consulta inicial.
6. Aprobar conservación, exportaciones, respaldos, cierre de cuenta e incidentes. Actualmente `RETENTION_MODE=dry-run`: no prometer eliminación automática por vencimiento del piloto o por recibir una solicitud.
7. Revisar los requisitos aplicables de información, seguridad y registro de bancos de datos personales con un profesional responsable. Este checklist no acredita su cumplimiento.
8. Autorizar por separado los datos y condiciones de cada catálogo logístico. La preparación técnica o la aparición en un Excel no prueban una licencia de publicación.

## Controles técnicos antes de abrir el acceso

- Mantener `PRODUCTION_RELEASE_MODE=locked` hasta completar las aprobaciones y la autorización de despliegue.
- Publicar el aviso efectivo sólo con `configured=true`, operador completo, versión aprobada y proveedor de correo conocido. La interfaz de producción no reutiliza los Markdown históricos de MVP ni estos borradores.
- Conservar pagos desactivados y los precios existentes sin modificarlos. Los pilotos gratuitos se registran separadamente, con vigencia y motivo; no crear pagos ficticios.
- Comprobar recuperación, verificación de correo, aislamiento multiempresa, privacidad, Turnstile y canal de soporte con datos sintéticos antes de aceptar datos de clientes.
- Conservar intactos la landing, la demo y el staging anteriores. Sus avisos no se convierten automáticamente en los avisos aprobados de esta nueva aplicación.

La habilitación exige una decisión expresa sobre el contenido efectivo, además de las comprobaciones técnicas. Ninguna casilla de este documento constituye esa aprobación.

## Fuentes oficiales consultadas el 18 de noviembre de 2026

La ANPD indica que los titulares naturales, privados y públicos de bancos de datos deben inscribirlos. El trámite es gratuito, virtual y de aprobación automática con fiscalización posterior. Antes de tratar datos reales, el operador deberá definir e inscribir los bancos que le correspondan, sin copiar registros de otra empresa. [Trámite oficial RNPD](https://www.gob.pe/8060-inscribir-banco-de-datos-en-el-registro-nacional-de-proteccion-de-datos-personales).

El marco revisado incluye la Ley 29733 y su reglamento DS 016-2024-JUS. La revisión de roles, avisos, transferencias, derechos, seguridad e incidentes debe corresponder a la operación efectiva; estos borradores no sustituyen esa evaluación. [Reglamento publicado por ANPD](https://www.gob.pe/institucion/anpd/normas-legales/6554453-16-2024-jus).

La Ley 32495 incorpora expresamente a plataformas de comercio electrónico en la obligación de contar con Libro de Reclamaciones y enlace visible. Se debe determinar y atender su aplicación al servicio ofrecido, sin presumir una exención sólo porque la beta es gratuita. El correo de soporte no se presenta como sustituto de un Libro reglamentario. [Ley publicada en El Peruano](https://busquedas.elperuano.pe/dispositivo/NL/2457203-1), [guía oficial de Indecopi](https://consumidor.gob.pe/libro-de-reclamaciones/).

La herramienta oficial Tu Libro permite preparar formatos sin costo; no implica que RutaNova ya disponga de un Libro operativo ni que Indecopi lo haya certificado. [Herramienta e instrucciones de Indecopi](https://www.gob.pe/institucion/indecopi/noticias/1296574-los-emprendedores-ya-pueden-generar-su-libro-de-reclamaciones-de-manera-rapida-y-sencilla-sin-costo-alguno).
