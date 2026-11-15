# Suscripciones y cobros manuales — preparación local

Este módulo permite solicitar y renovar los planes existentes, reportar pagos por Yape, Plin o transferencia, y revisarlos mediante un superadministrador de la plataforma. No conecta medios de pago, no realiza cobros, no verifica movimientos bancarios automáticamente y no inventa cuentas de cobro. El operador debe proporcionar por un canal confiable las instrucciones reales antes de aceptar pagos.

## Integración

En `server/index.ts`, una vez registrados los middleware existentes:

```ts
import { registerManualSubscriptions } from './manual-subscriptions.ts';
registerManualSubscriptions(app, { authorize, superadmin, body, rateLimit });
```

En la construcción del principal, conservar todos los controles anteriores y calcular el estado efectivo:

```ts
import { effectiveManualSubscription } from './manual-subscriptions.ts';
const manualActive = await effectiveManualSubscription(c.env.DB, row.id);
const subscriptionActive = Number(Boolean(row.subscription_active) && manualActive !== false);
```

Usar ese estado para colaboradores y `subscription.active`, de modo que los permisos por plan ya existentes lo respeten. El administrador del negocio debe conservar acceso a la página de renovación, historial y sus registros. El módulo no borra ni oculta pedidos históricos.

El alta pública de pedidos no siempre usa un principal. En su validación de suscripción, antes de registrar el envío, comprobar también `effectiveManualSubscription(DB, tenantId) === false` y devolver `SUBSCRIPTION_INACTIVE`. Mantener los triggers de cuota y el cómputo de uso mensual existentes. Sin esta conexión explícita no se debe desplegar el módulo.

`null` significa que el negocio todavía no posee ningún período manual: mantiene el comportamiento anterior. `true` exige un período no suspendido, con inicio incluido y fin excluido, compatible con el plan actual y la suscripción activa. `false` impide las operaciones que requieren un plan vigente. No hay job, cron, correo automático ni actualización destructiva al vencer: el estado se calcula en cada acceso.

La ruta protegida `/app/pagos-manuales` ya muestra `src/ManualSubscriptionsPage.tsx` al administrador del negocio, desde Suscripción. `src/ManualSubscriptionsAdminPanel.tsx` ya está integrado en el panel exclusivo del superadministrador. Ambos reutilizan los componentes y estilos actuales. Los guards del backend siguen siendo la autoridad; integrar la interfaz no concede ese rol a ningún usuario.

## API

| Método/ruta                                   | Permiso                         | Acción                                                                  |
| --------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------- |
| GET `/api/billing`                            | Administrador del negocio       | Planes, hasta 50 solicitudes y períodos recientes, aviso de vencimiento |
| POST `/api/billing/requests`                  | Administrador del negocio       | Solicitud con `planId`, `months` y cabecera `Idempotency-Key`           |
| POST `/api/billing/requests/:id/payment`      | Administrador del mismo negocio | Reporte con `method`, `reference`, `amountCents`; nunca activa          |
| GET `/api/admin/billing/requests?page=1`      | Superadministrador              | Revisión paginada, 20 por página                                        |
| POST `/api/admin/billing/requests/:id/review` | Superadministrador              | Rechazo con nota o aprobación explícita                                 |
| POST `/api/admin/billing/periods/:id/suspend` | Superadministrador              | Suspensión con motivo, preservando el historial                         |

Las aprobaciones requieren `decision: 'approve'`, `confirmedExternally: true`, `startsAt`, `endsAt` en ISO con zona y nota visible al negocio. El importe reportado debe coincidir con el snapshot de la solicitud. El superadministrador comprueba el ingreso real fuera de RutaNova: una referencia, captura o declaración del comprador no basta. No existe activación al enviar un comprobante.

Las mutaciones están limitadas por usuario autenticado (20/hora), además de las defensas globales de origen, Basic Auth de staging, tamaño de cuerpo y autenticación existentes. Los eventos se insertan en `audit_events` dentro del mismo lote transaccional y registran el negocio objetivo, el actor y la acción. La referencia de pago no se copia al log de auditoría.

## Migración 0013 y compatibilidad

`0013_manual_subscriptions.sql` agrega dos tablas, índices de estado/negocio, bloqueo de una solicitud pendiente por negocio, referencia de pago única por medio (sin distinguir mayúsculas ASCII) mientras no haya sido rechazada y guards de revisión y períodos. No inserta pagos, no cambia precios, no modifica registros existentes, cuotas, pedidos, membresías ni la D1 remota.

Los precios del catálogo actual están expresados en soles enteros: la solicitud conserva el nombre, precio unitario en céntimos, cantidad de meses, total y moneda PEN. No admite importes suministrados por el comprador para definir el precio. No hay descuentos, impuestos calculados ni cambios tarifarios en este módulo; cualquier política comercial adicional requiere definición previa.

El lote de aprobación actualiza la solicitud, crea el período, habilita la suscripción existente e inserta la auditoría de forma atómica. Los períodos de un mismo negocio no se solapan. Una renovación futura conserva el mismo plan y comienza al finalizar el período anterior. Un cambio de plan empieza inmediatamente; un intervalo inválido se rechaza. Se conserva el rango de 28–31 días por mes solicitado, con tolerancia de un día para registrar períodos explícitos del operador.

La primera activación manual de una suscripción anterior debe comenzar en el momento de su aprobación. Una vigencia futura exige un período manual actualmente vigente del mismo plan, tanto en la validación del servicio como dentro de la transacción SQL; así no se interrumpe por anticipado un plan anterior sin períodos manuales. Los guards validan el estado vivo al actualizar, abortan ante una revisión, reporte o suspensión concurrentes y revierten todo el lote. La auditoría se inserta solo si el UPDATE inmediatamente anterior modificó el registro y la respuesta exige una fila devuelta por `RETURNING`; no se declara exitosa una acción que perdió una carrera o cuyo registro desapareció.

La ruta previa `/api/admin/tenants/:id/subscription` continúa siendo una herramienta de superadministrador, no una confirmación de pago. Para nuevas activaciones comerciales debe usarse el flujo de revisión manual con vigencia y auditoría. Si se desea retirar esa herramienta, requiere un cambio puntual en el módulo de gestión, no un cambio silencioso en este módulo.

## Verificación y actualización segura

1. Ejecutar `node --test tests/manual-subscriptions.test.mjs`, typecheck y suite completa después del wiring.
2. Ensayar 0013 sobre la copia privada restaurada de D1; comparar cantidades originales y comprobar claves foráneas e integridad. Las pruebas aisladas también ensayan 0013 directamente sobre 0001/0002.
3. Revisar los puntos de control de vigencia en principal y registro público. Probar que un negocio sin períodos conserva su comportamiento, y que el vencido mantiene acceso a renovación/historial sin poder registrar nuevos envíos.
4. Solicitar autorización específica para migrar únicamente la D1 de RutaNova staging. No utilizar bases de M&M, landing pública ni catálogos reales.
5. Solicitar autorización independiente para cambiar el Worker activo. No crear recursos adicionales, secretos, cron, R2 o servicios de pago.
6. Probar con datos completamente sintéticos en el staging protegido; no aceptar dinero real durante este ensayo.

Recuperación: devolver solamente el Worker a la versión previa si falla la comprobación. La migración es aditiva y las nuevas tablas vacías no alteran el Worker anterior. No borrar tablas ni solicitudes para deshacer un pago; la rectificación administrativa debe conservar la auditoría. Si ya existen períodos manuales reales, el Worker de recuperación debe conservar las comprobaciones de vigencia o deberá suspenderse el alta de nuevos pedidos hasta recuperar el servicio.

## Alcance y límites

La vista del negocio muestra los 50 registros más recientes; todo el historial se conserva en D1. El panel de revisión está paginado. Los avisos de próximo vencimiento (7 días), expiración, período futuro o suspensión se muestran al abrir Mi plan. No se envían recordatorios externos. No hay archivos adjuntos ni almacenamiento de comprobantes bancarios sensibles. Los datos de cobro, política de devoluciones y condiciones comerciales definitivas deben aprobarse antes del lanzamiento.

El catálogo real de agencias, Tracking Perú, la landing, datos de M&M, correo y Turnstile no son modificados por este módulo.
