# Conexión prevista de rutanova.org.pe

Estado: compra no confirmada. No se ha consultado disponibilidad, cambiado DNS ni asociado dominio alguno. El destino actual sigue en workers.dev. Esta guía no autoriza operaciones remotas.

## Destinos

| Host                         | Recurso existente                                           | Cuenta                           |
| ---------------------------- | ----------------------------------------------------------- | -------------------------------- |
| rutanova.org.pe              | rutanova-public; asociación separada después de autorizar   | 43eac60afc061c365125e19982232791 |
| app.rutanova.org.pe          | rutanova-app; misma D1 4fac7878-7ac7-4d63-bda7-37118f4188de | 43eac60afc061c365125e19982232791 |
| app.rutanova.org.pe/form/... | formularios de rutanova-app, mismo slug                     | misma cuenta y base              |

## Secuencia después de compra y aprobación

1. Confirmar titularidad y gestionar la zona DNS de la cuenta exclusiva. Revisar registros existentes antes de cambios; no sustituir registros de correo ni recursos ajenos. Confirmar tarifas del dominio/registrador antes de contratar.
2. Renovar respaldo D1 privado, comprobar restauración, versión activa y secretos por nombres. No crear otra D1, importar cuentas ni cambiar identificadores. Acordar ventana y reversión.
3. Asociar el hostname de la app al Worker existente mediante Custom Domain y esperar certificado HTTPS válido. Asociar la raíz a la landing mediante una autorización independiente. No usar wildcard ni mezclar la cuenta antigua.
4. Añadir app.rutanova.org.pe al widget Turnstile comercial existente conservando workers.dev mientras dure la transición. No crear un widget duplicado, reutilizar el de demo ni cambiar las claves sin necesidad.
5. En Brevo verificar el dominio de envío y los registros que muestre la cuenta (DKIM/SPF/DMARC según su configuración real). No inventar valores DNS ni sobrescribir SPF existentes. Probar entrega al operador antes de sustituir EMAIL_FROM; la clave existente no se vuelve a cargar por cambiar dominio. Mantener cuotas gratuitas y revisar condiciones/precio antes de cualquier upgrade.
6. Preparar una versión cerrada con APP_ORIGIN y BETTER_AUTH_URL iguales a https://app.rutanova.org.pe. El código admite sólo ese hostname previsto y el workers.dev actual; no admite orígenes arbitrarios. Mantener host-only cookies Secure/HttpOnly/SameSite y el secreto de autenticación existente. Las cookies del host anterior no se migran: los usuarios deberán iniciar sesión nuevamente.
7. Revisar y autorizar por separado esa configuración, su despliegue y el cambio de tráfico. Las nuevas verificaciones y recuperaciones usarán APP_ORIGIN; los formularios se generan con el nuevo origen y conservan sus slugs. El código prepara redirección de GET/HEAD del host anterior al destino fijo, sin reenviar cuerpos POST. Mantener temporalmente el origen anterior en trustedOrigins para enlaces de seguridad ya emitidos; probar un enlace de activación y recuperación anterior dentro de su vigencia.
8. Ensayar por HTTPS ambos hosts, documentos/aceptación, dos empresas, sesiones, Turnstile, correo, formularios, WhatsApp y descargas. No retirar workers.dev hasta comprobar expiración de enlaces previos y actualizar enlaces compartidos.
9. Abrir sólo el alcance autorizado. Una reversión conserva D1 y secretos y restaura la configuración/origen anterior; no revierta el esquema ni vuelva a importar usuarios/pedidos. Si ya se emitieron enlaces con el nuevo origen, su continuidad debe revisarse antes de retirar el dominio.

Los archivos de configuración actuales permanecen con workers.dev y locked. No se necesita mover cuentas, pedidos, suscripciones o catálogos para cambiar de dominio. La autorización del catálogo comercial, los avisos/operación legal y las comprobaciones HTTPS siguen siendo requisitos independientes de comprar el dominio.
