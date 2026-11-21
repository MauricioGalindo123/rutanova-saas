# Landing comercial y apertura coordinada — 21/11/2026

Preparación local. No se han cargado versiones, cambiado tráfico, publicado avisos, abierto registros ni modificado secretos o datos remotos durante esta tarea.

## Corrección concreta

`AccessLink` sustituía todas las acciones de acceso por una consulta de demostración en WhatsApp cuando `publicMode=true`. `PublicSite` utiliza ese modo porque es el build aislado de marketing; no debía desactivar los enlaces comerciales reales.

Ahora, cuando se autorice la apertura:

| Acción                                   | Destino                                |
| ---------------------------------------- | -------------------------------------- |
| Iniciar sesión                           | `https://app.rutanova.org.pe/login`    |
| Registrarse                              | `https://app.rutanova.org.pe/registro` |
| Comenzar ahora, botón principal y cierre | `https://app.rutanova.org.pe/registro` |
| Crear cuenta gratis, plan Gratis         | `https://app.rutanova.org.pe/registro` |

WhatsApp se conserva en Pro y Empresa para consultas y contratación manual de planes pagados. No sustituye el registro. El mapa, archivos de imagen, CSS, colores y precios no cambian. Las reglas responsive existentes permanecen; en móvil la acción visible del hero abre el registro y el encabezado mantiene login.

Para la fase cerrada se muestran los textos definitivos, temporalmente deshabilitados y con un aviso de disponibilidad; no se ofrecen demos ni se envía al visitante a una ruta cerrada. La configuración pública `/api/site-config` no contiene secretos y no se almacena en caché. Un fallo de carga conserva los botones deshabilitados.

`PUBLIC_APP_ACCESS=closed` permanece en las dos configuraciones de landing. Sólo `open` habilita enlaces; el validador exige una opción expresa para preparar ese estado. El Worker público conserva únicamente ASSETS y variables públicas: no se añaden D1, autenticación, service bindings, CORS ni credenciales.

## Preparación del backend

Se encontró un segundo bloqueo real: el alta seguía limitada a `PRODUCTION_BETA_EMAILS` incluso en modo `commercial`. Eliminar sólo el 503 habría dejado un 403 para nuevos negocios.

Se prepara `PRODUCTION_PUBLIC_REGISTRATION`, con valor **false** en ambos archivos productivos. Sólo `commercial` más `true` admite nuevos registros públicos. `locked`, `verification` y `beta` mantienen sus restricciones; un flag público incompatible hace fallar la preparación de acceso. El registro directo `/api/auth/sign-up/email` continúa bloqueado.

El alta comercial utiliza el plan Gratis existente: 30 registros/mes y un usuario, sin piloto Empresa ni períodos de pago. Se mantienen Turnstile, correo verificado, límites, validaciones, aceptación legal exacta y aislamiento por empresa. Login de correo desconocido o contraseña errónea devuelve el mismo fallo sin sesión. Los pagos siguen deshabilitados, incluso al preparar una apertura gratuita.

El validador admite preparar `commercial` sólo como release explícito y exige otra opción para registro público. Continúa rechazando pagos, cron, Tracking Perú, R2 y recursos ajenos. No se cambian migraciones ni roles.

## Documentos legales aprobados

No se ha vuelto a revisar ni modificar su contenido. Las tres huellas coinciden con la aprobación registrada de `2026-11-21-commercial-v1`:

| Documento   | SHA-256 del cuerpo                                                 |
| ----------- | ------------------------------------------------------------------ |
| Privacidad  | `ef03e67f697e802b7bbc34935616ba7442a55b62f15dcf71a86ee7c39117f819` |
| Términos    | `78ce224e19476900f8d8022e1af63639ea77b40f70815e94c422ab793a3a4c39` |
| Tratamiento | `576e832db8eabbeb5c373cae31e33d36ba8d1feaf329b51389961bef55f2ccea` |

La fecha efectiva sigue sin asignarse. Se fijará y registrará con la publicación autorizada, no retroactivamente al preparar el código. No se crean aceptaciones al leer/publicar un aviso ni se convierten las anteriores.

## Estado remoto realmente comprobado

Lectura de Cloudflare y navegación real de Edge del 21/11/2026; no son resultados de fixtures:

| Recurso                                  | Resultado                                                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Cuenta                                   | `43eac60afc061c365125e19982232791`                                                                    |
| `rutanova-public`                        | Activa `0e032ea1-86d9-4f36-aedb-117d6ab4fbfa`, 100 %; todavía muestra el código anterior              |
| `rutanova-app`                           | Activa `c26cf135-5bdc-4755-b895-5666969e8a62`, 100 %, `locked`, legales/correo false                  |
| D1 vinculada                             | `4fac7878-7ac7-4d63-bda7-37118f4188de`; cero versiones/aceptaciones legales archivadas en la consulta |
| Secretos                                 | Nueve nombres verificados, sin leer valores remotos ni recargarlos                                    |
| `https://rutanova.org.pe/`               | 200, HTTPS verificado por Edge, sin Basic Auth                                                        |
| `https://app.rutanova.org.pe/api/health` | 200, HTTPS verificado, sistema cerrado                                                                |
| `/login` y `/registro` del dominio app   | 503, HTTPS verificado; no se presentaron como funcionales en producción                               |

Node y curl/Schannel encontraron errores de confianza de certificados en esta máquina. Edge, con validación HTTPS activa y sin excepciones, completó las lecturas anteriores. No se desactivó TLS ni se modificó el almacén de confianza. El preflight conserva un resultado negativo ante cualquier fallo de transporte; nunca habilita botones por ese fallo.

Evidencias privadas: `.local-backups/production-private/commercial-launch-20261121/CLOUDFLARE_STATE.json` y `HTTPS_BROWSER_READONLY.json`. Ninguna escritura remota se ejecutó.

## Pruebas

- **433 pruebas completas aprobadas**, cero fallos y omitidas. Incluyen el registro comercial de una cuenta sintética fuera de la lista inicial, activación de correo simulada, login, plan Gratis, pagos bloqueados, aislamiento y errores de acceso uniformes.
- Typecheck y cinco compilaciones locales: general, staging, demo, landing y producción.
- Dos configuraciones candidatas privadas con rutas vacías, destinos exactos y dry-run correcto. App `locked`, registro público false, nueve secretos por herencia; landing `closed`, sin D1 o secretos. **Son artefactos locales, no IDs de versiones cargadas en Cloudflare.**
- Navegador local: 12 casos de botones abiertos/cerrados y configuración no disponible, a 360/390/430/1440 px; destinos exactos, formulario de login/registro, RUC opcional y aceptación DPA visibles, sin desbordamiento horizontal. No se enviaron altas desde esos recorridos.
- Navegador local del Worker público: límites HTTP, seis recorridos responsive, sin cookies/Basic Auth, mapa y fuentes locales, redirecciones legales correctas y 30 rutas privadas/alias rechazadas.
- Navegador legal: tres documentos en cuatro anchos; huellas/versiones y enlaces conservados.
- Escaneo de valores privados en código y artefactos sin coincidencias. Originales, respaldos y planes privados excluidos de Git.

Capturas: `test-results/commercial-access/390-open.png`, `390-closed.png`, `1440-open.png`, `1440-closed.png`. Muestran estados sintéticos locales, no una apertura ya realizada.

## Secuencia de publicación y autorizaciones

1. Publicar el nuevo commit seguro en develop con autorización, sin force, y esperar su CI. El CI aprobado anterior de `4b650d4` no se atribuye a este nuevo cambio.
2. Autorizar la carga de candidatas de ambos Workers existentes, sin tráfico. Revalidar cuenta, versiones activas, configuración/artefactos y herencia de nueve secretos; detenerse si cambian o Cloudflare no los hereda. Configuraciones privadas preparadas en `commercial-launch-20261121`, con rutas vacías para no modificar DNS/asociaciones.
3. **Autorización independiente para publicar sólo avisos en app:** conservar `locked`, misma D1 y secretos; activar únicamente aprobación/versión legal y fecha efectiva real; cargar/verificar configuración y activar la versión exacta autorizada. Mostrar sólo los campos de identificación/contacto legal del operador ya revisados. No habilitar correo, login, registro, formularios o pagos. Los GET/HEAD legales deben responder 200; escritura y resto de la app, cerrados.
4. **Autorización independiente para actualizar landing:** publicar los enlaces legales canónicos una vez disponibles, retirando los borradores. Mantener `PUBLIC_APP_ACCESS=closed`; aparecen los botones comerciales definitivos temporalmente deshabilitados, sin WhatsApp como sustituto ni enlaces a 503.
5. **Autorización de pruebas HTTPS restringidas:** habilitar `verification`, aprobar el transporte de correo ya preparado y conservar registro público false y la lista del operador. Respaldar/restaurar antes de crear datos. Autorizar por separado la cuenta sintética, correos reales de activación/recuperación y escrituras D1 necesarias. Completar Turnstile real manualmente y comprobar registro, versión aceptada, activación, login y recuperación. La landing continúa cerrada. No se prometen estas pruebas HTTPS como completadas todavía.
6. **Autorización expresa de apertura gratuita de la app:** `commercial`, `PRODUCTION_PUBLIC_REGISTRATION=true`, pagos false. Comprobar nuevamente los requisitos críticos y las condiciones pendientes antes de datos reales. No activar agencias ni integraciones por abrir cuentas.
7. Ejecutar `npm run commercial:opening:check` en un entorno con confianza TLS válida, o su opción `-- --browser` en Edge. Debe comprobar salud, estado comercial, registro realmente abierto, pagos apagados, los avisos exactos y las dos páginas 200. Un resultado negativo impide habilitar enlaces. Este preflight HTTP no sustituye el recorrido real de cuenta del punto 5 ni concede autorización de apertura.
8. **Autorización coordinada de botones:** después de comprobar la app abierta, cambiar únicamente `PUBLIC_APP_ACCESS=open` y publicar la landing verificada. Nunca activar primero la landing. Confirmar clics HTTPS reales desde móvil y escritorio.

Recuperación: cerrar primero los botones de la landing y verificar su configuración sin caché antes de restringir la app; no modificar D1. Las versiones de recuperación se revalidarán al ejecutar y no se usará force rollback. No se garantiza que pestañas antiguas o una interrupción externa mantengan disponibilidad indefinida.

Costo adicional objetivo: USD 0 dentro de Workers Free, sin recursos nuevos ni upgrades. No se crean Workers, bases, widgets o secretos. M&M, demo y staging remotos, catálogo, Tracking Perú, cron, R2 y pagos reales quedan fuera de las autorizaciones propuestas.
