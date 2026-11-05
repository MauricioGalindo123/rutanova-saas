# Propuesta: formularios de demostración compartibles

Fecha: 05/11/2026. Estado: propuesta revisable; sin implementación ni despliegue de cambios de acceso.

## Recomendación

Crear una demo exclusiva con Worker `rutanova-demo`, D1 `rutanova-demo-db` y enlaces de invitación temporales. La persona invitada abre el enlace, completa Turnstile y prueba un formulario sintético sin usuario de administrador ni ventana HTTP Basic Auth.

El staging administrativo actual conserva su barrera completa, su correo de prueba y la activación/recuperación. Esta propuesta no autoriza crear recursos ni abrir el acceso por sí sola.

Para cumplir estrictamente la independencia de consumo respecto de M&M, alojar la nueva demo en una cuenta Cloudflare exclusiva de RutaNova. Separar Worker y D1 dentro de la cuenta actual aísla datos y bindings, pero no separa sus cuotas generales. No se necesita mover ni renombrar el staging o los recursos existentes.

## Por qué no basta una excepción para /form

Hechos del código actual:

- `server/index.ts:845` ejecuta la barrera antes de documentos, assets y API.
- `wrangler.staging.json:14` utiliza run_worker_first=true.
- `server/index.ts:96` exige además sesión verificada del propietario para todas las rutas /api/public del negocio.
- `server/config.ts:50` impide desactivar HTTP_GATE conservando la configuración de staging restringido.
- `server/fulfillment.ts:282` monta una ruta privada de WhatsApp además de las públicas. Reutilizar el router completo ampliaría innecesariamente la superficie de la demo.

Habría que coordinar excepciones para HTML, scripts, imágenes y endpoints, además de otra autorización por tenant. Una entrada de Worker independiente permite mantener las barreras actuales y excluir por construcción los routers administrativos.

## Recursos propuestos, todavía no creados

| Componente                | Alcance                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Worker rutanova-demo      | Solo página del formulario, assets propios de demo e intercambio/validación de invitaciones                 |
| D1 rutanova-demo-db       | Negocio y pedidos sintéticos, invitaciones, sesiones de invitación y contadores limitados                   |
| Turnstile Managed de demo | Hostname exclusivo de la nueva demo; validación real backend de hostname, action y token                    |
| Secretos exclusivos       | Firma de sesiones/tickets y Secret Key de Turnstile; sin reutilizar secretos de administrador               |
| Gestión de invitaciones   | Script local autenticado y dirigido al UUID/cuenta demo comprobados; sin endpoint público de administración |

No incluir bindings a la D1 de staging o M&M, service bindings, R2, Resend, Tracking Perú, credenciales de Cloudflare en runtime ni cron. Los logos/recursos gráficos de muestra pueden ser archivos estáticos sintéticos. Mantener un build de frontend limitado al formulario, reutilizando sus componentes y estilos aprobados.

La futura URL tendría la forma `https://rutanova-demo.<subdominio-exclusivo>.workers.dev`. Es un ejemplo de estructura, no una dirección creada ni disponible para compartir ahora.

## Cómo funciona la invitación

1. El operador genera una invitación individual desde el script local. Valor aleatorio criptográfico de 32 bytes; en D1 se guarda únicamente su hash, alcance al negocio sintético, expiración, estado revocable y cupo.
2. El enlace lleva la invitación en un fragmento `#invite=...`, no en el path ni en query. El fragmento no forma parte de la petición HTTP. El frontend lo retira de la barra antes de cargar Turnstile o recursos externos y lo intercambia mediante POST al mismo origen. No incluir enlaces reales en logs, Git o informes.
3. Un intercambio atómico emite una sesión de demo con cookie host-only `Secure`, `HttpOnly`, `SameSite` y caducidad limitada. Una invitación consumida no debe permitir abrir sesiones nuevas. La revocación y los cupos se comprueban en backend en cada operación.
4. La página genérica puede abrir sin Basic Auth. Sin invitación/sesión válida no devuelve configuración del negocio, catálogo ni permite guardar pedidos; muestra un aviso sencillo, sin ventana de credenciales del navegador.
5. Propuesta inicial: 24 horas de vigencia, máximo cinco pedidos por invitación y límite global conservador de veinte pedidos diarios, además de cuotas y rate limiting por IP/invitación. Parámetros revisables antes de desplegar.

La invitación autoriza por posesión del enlace y puede reenviarse antes de consumirse. No acredita la identidad de una persona. Invitación individual, un solo canje, revocación, vencimiento y cupo limitan ese riesgo sin pedir cuenta o correo a los amigos. Si posteriormente se exige identificar al invitado, sería otro alcance.

## Datos sintéticos y controles

- Fijar el tenant demo desde configuración del servidor y la invitación; ignorar/rechazar tenantId, slug o IDs ajenos enviados por el cliente.
- Usar fichas sintéticas predefinidas para destinatario, teléfono y dirección. El backend acepta solo esos valores; no basta un aviso que pida no ingresar datos reales. Documentos, texto libre sensible, geolocalización precisa y cargas quedan fuera de la demo.
- Conservar calendario, modalidad y comportamiento del formulario aprobado. Las restricciones de fichas se limitan a la demo; no cambian el formulario habitual.
- Empezar con delivery propio sintético. Si se añade un catálogo ficticio, identificar todas sus opciones como DEMO y limitarlo a esta D1/Worker. No presentarlo como agencias verificadas ni cambiar el filtro de agencias DEMO del staging.
- Mantener validaciones compartidas, tickets HMAC, idempotencia y Turnstile Siteverify antes de guardar. Comprobar invitación también antes de responder reintentos.
- Contabilizar cupos e invitaciones dentro de operaciones atómicas para impedir dobles consumos o evasión mediante solicitudes concurrentes.
- Conservar rate limiting; almacenar claves derivadas para los contadores y TTL acotado. No guardar cuerpos, tokens, cookies o datos personales en logs.
- Deshabilitar WhatsApp de envíos y correo en la demo. Ninguna ficha sintética debe provocar una conversación, notificación o envío logístico real.
- Sin listar pedidos, exportaciones, etiquetas, cambios de estado, administración, herramientas internas ni registros empresariales. Rutas no incluidas responden404.
- Sesiones y firmas independientes de staging. Referrer-Policy:no-referrer y sin indexación; no usar estas cabeceras como sustituto de autorización.

## Pruebas que deben pasar antes de pedir autorización de publicación

- Invitación válida abre y guarda un pedido sintético sin WWW-Authenticate; enlaces ausentes, manipulados, vencidos, consumidos o revocados no autorizan datos/operaciones.
- Intentos de alcanzar panel, auth empresarial, exportaciones, APIs privadas o tenants ajenos son denegados; los builds/bindings no contienen recursos de otros proyectos.
- Rechazo de datos fuera de las fichas sintéticas y de documentos/cargas; cero correo, WhatsApp o Tracking Perú.
- Turnstile real satisfactorio desde navegador habitual en el hostname demo, y rechazo backend de tokens inválidos/ausentes; pruebas automáticas con dobles explícitos solo para los casos automatizados.
- Idempotencia y límites por invitación/IP/global, incluidos reintentos y concurrencia, respetan los cupos.
- Navegador escritorio/móvil mantiene el diseño aprobado, el calendario y la confirmación.
- Staging administrativo mantiene Basic Auth en páginas/assets/API, registro ajeno bloqueado, verificación obligatoria y rutas de activación/recuperación. Ya existen pruebas HTTPS reales de esos flujos; cualquier cambio a código compartido exige regresión pertinente.
- Revisión de secretos en diff, historial y compilaciones; preflight de cuenta/nombre/UUID antes de cualquier migración.
- Procedimiento de cierre: revocar invitaciones y deshabilitar únicamente el Worker demo. No tocar staging ni M&M.

La validación positiva real de Turnstile del staging actual sigue pendiente: el primer ensayo usó un navegador automatizado y falló el desafío. No se considera aprobada por haber superado las pruebas locales.

## Costos y decisión de alojamiento

Workers Free dispone de 100000 peticiones diarias por cuenta; D1 Free incluye diez bases, 5GB totales, cinco millones de filas leídas y100000 escritas por día. Al alcanzar los límites Free las operaciones pueden fallar; no se debe activar Paid para resolverlo sin autorización. Turnstile tiene plan gratuito. Verificar de nuevo plan, capacidad y cuenta antes de crear recursos.

- [Límites oficiales de Workers](https://developers.cloudflare.com/workers/platform/limits/#daily-requests).
- [Precios y límites de D1](https://developers.cloudflare.com/d1/platform/pricing/).
- [Plan gratuito de Turnstile](https://developers.cloudflare.com/turnstile/plans/).

Una cuenta compartida mantendría riesgo de agotar cuotas generales que usa M&M, incluso aunque la demo tenga límites internos: rechazar una solicitud también consume una invocación. Por eso, bajo el requisito de consumo independiente, se propone una cuenta exclusiva para la nueva demo. El propietario debe autorizar y preparar ese destino; no se creará ni moverá una cuenta por iniciativa del agente.

No se requiere comprar dominio, activar R2 o contratar correo/planes. Esto describe el diseño dentro de las franquicias gratuitas, no una garantía ilimitada de servicio ni autorización de gasto.

## Alcance de la siguiente fase

Preparar implementación local, configuración demo sin IDs inventados, migraciones exclusivas y pruebas. Presentar diff, resultados y destino exacto. Solicitar aprobación explícita antes de crear recursos remotos o desplegar la demo compartible. No abrir registros empresariales ni modificar la barrera de staging para adelantar esa fase.
