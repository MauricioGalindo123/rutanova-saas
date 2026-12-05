# Tracking Perú Plus — preparación local para lanzamiento

Base `develop` 15935c5. Rama de preparación: `feature/tracking-plus-launch-preparation`. No desplegar ni fusionar automáticamente. Producción, cuentas, DNS y datos remotos no se consultaron ni modificaron para esta implementación. Sólo se leyó GitHub y documentación pública; ninguna llamada al API logístico.

## Alcance preparado

Se reutilizan Workers/D1, permisos, catálogo paginado, importación con staging de datos y promoción del último catálogo válido, presupuesto anterior, cliente HTTP y administración existentes. Olva conserva el identificador `olva`; no se mezclan CSV/Excel históricos. La migración 0022 sólo agrega la referencia ausente sin sobrescribirla. Olva permanece oculto y no admite nuevas selecciones mientras su flag esté apagado, aunque aparezca en referencias históricas.

La migración 0023 añade guías vinculadas al pedido y a la empresa, versiones de guía, tokens aleatorios de 32 bytes almacenados únicamente por su hash, movimientos canónicos, suscripciones, cuotas atómicas, recibos de webhooks y alertas. Las guías se registran en el panel después del despacho; no se piden al comprador. El código adicional de Shalom es transitorio y no se persiste. Corregir una guía revoca su enlace e impide mezclar movimientos de versiones distintas. Una guía con cupo remoto reservado exige reconciliación antes de poder reemplazarse.

Los estados internos del Kanban no se modifican. Las visitas a `/seguimiento/{token}` sólo leen D1; no consultan al proveedor. El enlace vence a los 30 días y puede revocarse/regenerarse. La página muestra el negocio, pedido, estado e historial paginado, el contacto público configurado y un sitio oficial sin códigos en la URL. No expone guía, DNI, datos del destinatario, dirección completa, notas, código Shalom ni respuestas originales. Las actualizaciones manuales se identifican como del negocio; no se atribuyen al transportista. El sitio señala cuando no hay actualización automática y aplica noindex/no-referrer.

El webhook valida bytes crudos, firma HMAC con WebCrypto, fecha reciente, tipo e ID dentro del cuerpo firmado y pertenencia a una suscripción. Los eventos duplicados y antiguos no regresan el estado actual. Los movimientos históricos válidos pueden completar el historial. Las entregas y expiraciones se distinguen. Desactivar localmente no finge cancelar una suscripción remota ni libera su cupo sin evidencia terminal/vencimiento. Los fallos inciertos conservan una reserva para evitar exceder capacidad.

## Contrato consultado y límites de la evidencia

Fuentes: [OpenAPI](https://tracking-peru.com/openapi.json), [referencia](https://tracking-peru.com/docs), [términos](https://tracking-peru.com/terms), [privacidad](https://tracking-peru.com/privacy), [estado](https://tracking-peru.com/status). Los términos consultados indican vigencia desde 2026-12-02. El catálogo es sincronizado y la evidencia Olva figura `contract_only`; esto no acredita una prueba real de RutaNova. La página de estado no garantiza disponibilidad.

Se preparan exclusivamente los métodos documentados: GET de transportistas, agencias y seguimiento; POST de webhooks y suscripciones. No se implementan guías oficiales, cotizaciones ni rutas inventadas de cancelación/listado de suscripciones. Las consultas facturables del proveedor son respuestas 2xx; las suscripciones se contabilizan por activos. Nuestro ledger reserva intentos de forma conservadora y no debe confundirse con consumo facturado. Catálogo y consultas manuales comparten esas reservas; las visitas públicas y delivery no consumen API.

**Pendientes contractuales:** confirmar por escrito uso SaaS multiempresa con una key, almacenamiento y exhibición de agencias/estados, atribución y retención. No se utiliza la prohibición de revender el catálogo como propio para inventar una concesión específica. Falta confirmar cómo cancelar/listar/reconciliar cupos y cómo aprovisionar el secreto de firma antes del challenge inicial. El ejemplo local de ping usa `challenge` en el cuerpo; su forma exacta y el proceso de registro deben comprobarse en la prueba autorizada. Nada se considera verificado por usar respuestas sintéticas.

## Cuotas y presupuesto heredado

Límites internos iniciales: 20.000 intentos mensuales, 60/minuto, 240 activos globales, 80 Shalom, 10 por Pro (3 Shalom incluidos), 30 activaciones mensuales por Pro. Son límites de RutaNova. Los triggers SQL los comprueban atómicamente; las disminuciones se auditan y los aumentos necesitan aprobación y versión esperada. Alertas al 50/75/90 %. La página y las funciones nuevas son de Pro; no se concede automáticamente ese beneficio a Gratis ni se alteran las condiciones históricas Empresa. Gratis mantiene sus operaciones y el enlace oficial externo.

**No se amplió el presupuesto anterior:** siguen vigentes 50 intentos y 20/minuto donde ese ledger resulta más restrictivo. Contratar Plus no lo reinicia ni lo convierte automáticamente en 20.000. Antes de la activación comercial hace falta preparar y aprobar una transición del ledger que conserve sus cargos/identidad y permita el presupuesto contratado. El código actual rechaza la operación antes del HTTP si no hay saldo reciente/aprobación o si se agotó el ledger. Esta transición es un punto de continuación explícito, no una capacidad ya habilitada.

La aprobación de ejecución exige referencia real y las confirmaciones `contractVerified`, `planVerified`, `lifecycleApproved`, `approved`, plan `plus`, y saldo documentado con ID, fecha y referencia. La sincronización exige además `storageApproved`, `publicDisplayApproved` y referencia documental. No copiar objetos de prueba como autorizaciones reales.

El contrato publica para Marvisur serie `V` y tres dígitos distintos de `000`, guion y siete dígitos. Se comprueba antes de consumir cuota o llamar al proveedor. No se dedujeron formatos de Shalom/Olva a partir de ejemplos: quedan la validación de tamaño/caracteres y el código adicional Shalom; sus formatos definitivos deben cotejarse con el descubrimiento autorizado del proveedor antes de habilitar consultas reales generales.

## Configuración, administración y conservación

Flags y nombres exactos en `tracking-plus.env.example`, todos apagados. Secretos adicionales futuros: `TRACKING_PERU_API_KEY` y `TRACKING_WEBHOOK_SECRET`, exclusivos de `rutanova-app`. Los nueve secretos existentes se conservan. No se ponen claves en JSON públicos, frontend, logs, capturas o Git.

La pestaña Integraciones del superadmin muestra configuración sin valores secretos, reservas, límites, activos por empresa/transportista, alertas y errores seguros. Reutiliza el control de catálogo existente para sincronización manual. Habilitar/deshabilitar el proveedor exige una candidata con configuración revisada y aprobación de tráfico; no hay un botón que salte ese control. La administración de límites no cambia flags, saldo ni contratación.

La preparación semanal utiliza `minimumIntervalHours` del permiso de sincronización (168 por defecto). El handler nuevo avanza un paso por transportista; un futuro cron autorizado podría ejecutar ticks cada pocos minutos para terminar los lotes, iniciando una actualización sólo cuando esté vencido el intervalo. Requiere `TRACKING_CATALOG_WEEKLY_ENABLED` y un `TRACKING_SYNC_OPERATOR_ID` que corresponda a un superadmin verificado. **Todos los crons existentes siguen vacíos**. Las aprobaciones de saldo caducan; sin mecanismo documentado y autorizado para renovarlas el proceso se detiene, no se inventa un saldo.

`TRACKING_HISTORY_RETENTION_DAYS` permite 30–365 días (90 por defecto). El informe administrativo es sólo simulación: no elimina historias ni recibos anti-replay. Debe aprobarse la retención real y preparar su depuración por lotes antes de activarla; no retirar recibos de idempotencia mientras puedan recibirse reenvíos válidos.

## Costos y capacidad

No se contrata nada. [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) tiene un mínimo de USD 5/mes y consumo adicional posible; D1 continúa en la misma arquitectura y [factura según uso](https://developers.cloudflare.com/d1/platform/pricing/). Plus publicado: S/89/mes. No son límites de gasto totales garantizados: revisar límites de gasto/CPU y alertas en la cuenta antes de contratar. No se precisa una segunda D1 o servidor para este código.

Ensayo acotado local: 100 empresas y 10.000 pedidos sintéticos, paginación por empresa usando índice. Asignación observada aproximada 698 bytes/pedido y cuatro cambios de fila SQL por pedido, **sin contar facturación de índices D1, historial logístico ni respuestas HTTP**. Proyección lineal de asignación para 100.000 pedidos: unos 70 MB, no prueba de ese escenario ni garantía de capacidad. El informe `test-results/tracking-capacity.json` es local y no debe usarse como benchmark Workers. No hubo carga en producción.

## Activación posterior — orden obligatorio

1. Resolver permisos y los pendientes del contrato; confirmar Plus contratado, saldo/cuotas y los tres transportistas con lecturas reales autorizadas. Confirmar precio Pro mensual y anualidad; hasta entonces siguen S/45 y S/465. Revisar los tres borradores legales sin cambiar aceptaciones históricas.
2. Preparar la transición aprobada del ledger y el aprovisionamiento del webhook. Sin esos pasos no habilitar seguimiento automático masivo. Registrar una guía real sólo después de documentar que pertenece al negocio; vincularla a un pedido no demuestra por sí solo su propiedad ante el courier.
3. Aprobar la rama/CI y contratar los servicios personalmente. Revalidar cuenta exclusiva `43eac60afc061c365125e19982232791`, Worker `rutanova-app` y D1 `4fac7878-7ac7-4d63-bda7-37118f4188de`, plan y cuotas, sin tocar otros proyectos.
4. Exportar respaldo fresco a carpeta privada excluida de Git; restaurar únicamente en local y comprobar integridad, FK, ledger, usuarios, empresas, pedidos, suscripciones y referencias. Registrar versión activa recuperable. No restaurar sobre producción sin autorización distinta.
5. Autorizar y aplicar sólo 0022–0023 tras cotejar sus hashes en `migrations-production/SOURCE_MANIFEST.json`. La 0022 no altera filas existentes; 0023 añade tablas/índices/triggers sin reiniciar ledgers ni importar agencias. Verificar conservación e integridad.
6. Autorizar carga cifrada de los dos nuevos secretos en candidata sin tráfico y conservación del conjunto existente. Configurar aprobaciones reales del proveedor/presupuesto, permisos de catálogo y avisos aprobados; conservar registro público, pagos y cron apagados.
7. Construir candidata de app con los flags nuevos apagados; verificar bindings, D1, secretos heredados y `assets.html_handling=none`. Activar únicamente con autorización. En la recuperación usar un Worker compatible cerrado, sin force; conservar D1 y auditoría. No desplegar los ejemplos cerrados sobre la configuración activa sin cotejar todos sus valores.
8. Autorizar pruebas HTTPS con empresas/guías propias, Olva incluido. Validar challenge y webhook, entrega/expiración, cuotas y separación; sincronizar sólo catálogos permitidos, revisar capacidad de recojo y no presentar Olva como verificado hasta esas pruebas. Activar flags separadamente con configuración registrada y auditada. No habilitar cron semanal, pagos ni registro general por implicación.
9. La landing, precios y avisos comerciales necesitan una publicación coordinada posterior aprobada; esta rama no cambia la landing ni sus precios. No fusionar ni desplegar automáticamente.

## Dominio futuro — parametrizado, sin asumir disponibilidad

Al comprar un dominio, registrar `ROOT_ORIGIN=https://<dominio-adquirido>` y `APP_ORIGIN=https://app.<dominio-adquirido>` en la propuesta de cambio. Reutilizar los dos Workers y la misma D1. Con aprobación, incorporar la zona Free sólo si no existe, asociar Custom Domains, esperar TLS y agregar hostname al widget Turnstile existente. Conservar el dominio anterior durante la transición.

Antes de cambiar tráfico: actualizar los orígenes explícitos de `production-policy.ts`, Better Auth/allowedOrigins, cookies host-only, CORS, configuración de builds, legal/contactos aprobados, URLs de correo y enlaces del formulario/seguimiento. No usar un origen enviado por el navegador. Preservar secreto y hashes de tokens para que los enlaces anteriores sigan siendo identificables. Preparar redirecciones GET/HEAD al mismo path; no redirigir POST, códigos de seguridad ni tokens de autenticación sin una prueba específica. Las sesiones host-only requieren nuevo inicio de sesión; no ampliar Domain de las cookies para compartirlas.

El webhook nuevo debe verificarse antes de sustituir el anterior; no inventar una API de modificación si no está documentada. Probar registro/correo/recuperación, tracking, WhatsApp y cookies en el dominio comprado antes de autorizar el corte. No se cambió DNS ni se verificó disponibilidad de ningún .com.
