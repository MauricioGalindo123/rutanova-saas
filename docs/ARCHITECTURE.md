# Arquitectura RutaNova

RutaNova es una aplicación independiente dentro de esta carpeta. No comparte archivos, bases o servicios de otros proyectos. El repositorio usa la rama develop.

## Flujo de datos

React (Vite, React Router, Inter local, Lucide y Tailwind) usa rutas relativas /api. En desarrollo Vite escucha 5180 y redirige la API al Worker local 8787. Al compilar, los archivos de dist se sirven mediante Workers Static Assets y la API mediante Hono. Los colores de marca están en src/lib/brand.ts y se exponen como variables CSS desde main.tsx.

Hono valida los cuerpos con Zod. Better Auth usa el adaptador Drizzle D1 para cuentas, contraseñas y sesiones. Las consultas de negocio usan SQL parametrizado D1 y un esquema Drizzle paralelo. Los SQL en migrations son la fuente aplicada e incluyen restricciones y triggers adicionales; drizzle-generated es material de revisión, no sustituye esas migraciones.

## Modelo

user, session, account, verification: autenticación. tenants, memberships: empresa y permisos. plans, subscriptions, monthly_usage: capacidades y uso. carriers, agencies, locations: catálogo con fuente, fecha y DEMO. shipments: datos y estados internos. audit_events: eventos sensibles sin datos de destinatarios. maintenance_runs: control de concurrencia, intentos y resultado de mantenimiento. privacy_requests: solicitudes de titulares restringidas al administrador del tenant. rate_limits: control compartido entre instancias. dev_mail: solo pruebas locales de recuperación.

Una persona tiene una membresía de empresa en este MVP. Una empresa tiene administrador y colaboradores. El superadministrador es un rol de plataforma leído desde la base; no se acepta desde el cliente ni concede acceso transversal a destinatarios.

Cada operación privada obtiene una sesión vigente y resuelve su empresa en servidor. Los filtros tenant_id son obligatorios en las consultas de registros. Un identificador ajeno responde 404. No se permite tenant_id ni roles en cuerpos estrictos. R2 recibe logos con claves generadas por el servidor, tipo binario validado y tamaño máximo 2 MB; solo los logos del negocio son públicos.

## Consistencia

El alta de empresa usa Better Auth y luego un batch D1 para empresa, suscripción y membresía; si falla el aprovisionamiento elimina la cuenta recién creada como compensación. Un fallo de infraestructura justo entre ambos pasos puede requerir reconciliar cuentas huérfanas antes de producción.

Los registros públicos requieren Idempotency-Key y hash del contenido. Un reintento igual devuelve el registro guardado; un contenido diferente con la misma clave responde 409. La cuota se valida e incrementa por trigger en la misma escritura, evitando excederla con solicitudes concurrentes. El mes usa UTC-5, correspondiente a Lima. Borrar no devuelve cupo.

La selección de agencias requiere coincidencia del transportista, estado activo y ubicación. La carga CSV exige fuente y declaración de autorización; todas las filas se aplican en un batch transaccional. Las APIs oficiales futuras deberán implementar un adaptador explícito y nunca usar credenciales o endpoints privados sin autorización.

## Límites del MVP

Catálogo inicial DEMO. No pagos, seguimiento oficial, guías ni APIs oficiales de transportistas. Las etiquetas se preparan con autorización del servidor y se imprimen o guardan como PDF mediante el navegador. La importación admite CSV y un subconjunto seguro de Excel .xlsx sin fórmulas ni macros; no se genera XLSX. No hay impersonación de soporte. La retención tiene programación horaria preparada, con simulación por defecto y doble autorización para eliminar (entorno y política expresa del tenant). Las solicitudes de titulares tienen recepción y seguimiento por tenant con verificación manual, sin divulgación ni borrado automático. No se han implementado borrado integral de empresa ni estadísticas avanzadas. Los enlaces legales son borradores.

## Reglas de entrega y WhatsApp

`shared/fulfillment.ts` es la fuente común de esquemas y reglas de disponibilidad para cliente y servidor. La configuración JSON de cada tenant contiene WhatsApp, programación de agencias y delivery con zonas, tarifas opcionales en céntimos y calendario propio. Los días usan ISO 1–7; las fechas civiles se almacenan como AAAA-MM-DD y se evalúan con America/Lima, independiente de la zona del navegador. El servidor repite la validación justo antes de insertar.

Los envíos distinguen `agency` y `delivery`. Agencia requiere asociación válida del catálogo y transportista habilitado. Delivery requiere zona del tenant, dirección y calendario correspondiente; no admite campos de agencia. La tarifa y zona se guardan con el registro para preservar lo pactado aunque el negocio cambie su configuración. La migración versionada conserva pedidos previos, sin inventar fechas, y restaura las restricciones y triggers de cuota.

El POST público devuelve una confirmación limitada y un resumen construido desde la fila persistida. La URL wa.me se genera con número internacional validado y encodeURIComponent. La apertura ocurre tras guardar; el envío del mensaje exige una acción del comprador en WhatsApp. El resumen privado de un pedido existente exige sesión y permiso de lectura del mismo tenant. No hay callback de entrega ni estado de WhatsApp.

## Carga y consultas

Las rutas privadas y el formulario público se cargan con React.lazy/Suspense; la landing conserva su composición y mapa aprobado. Las búsquedas usan debounce, AbortController y protección contra respuestas obsoletas. Las agencias se filtran en SQL por transportista/ubicación, se paginan y el formulario carga facetas progresivas. Los planes públicos, límites y permisos se derivan de D1; no se deducen las funciones por el nombre del plan.

El dashboard agrupa cuatro lecturas independientes en un batch D1. El orden de proximidad de Tus envíos se aplica en SQL antes de LIMIT/OFFSET: fecha elegida, posteriores ascendentes, anteriores descendentes y sin fecha al final. Limpiar la referencia conserva los demás filtros y restaura el orden habitual.
