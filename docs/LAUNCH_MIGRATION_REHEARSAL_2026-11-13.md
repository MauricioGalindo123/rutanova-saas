# Ensayo local final de migración 0013 — 13/11/2026

Resultado: **APROBADO EN COPIA LOCAL**, sin conexión a Cloudflare, Wrangler ni Tracking Perú. No equivale a migración remota o aprobación del despliegue.

## Origen y protección

Se utilizó únicamente la SQLite privada restaurada del respaldo de RutaNova staging con esquema 0001–0012, dentro de la carpeta protegida de revisión del 12/11. La fuente no se abrió como base escribible: solo se leyó para copiar y calcular su hash. La copia nueva reside en `.local-backups/staging-final-review-20261112/launch-rehearsal-20261113-001/`, excluida de Git. El script rechaza enlaces, rutas fuera del workspace, sobrescrituras y argumentos distintos de `--local`, incluido `--remote`.

Se verificaron ACL de la fuente, su directorio y los archivos derivados: acceso permitido únicamente al usuario actual de Windows, SYSTEM y Administradores, sin ampliar permisos ni modificarlos. No se leyeron archivos de entorno. No se imprimieron filas, correos, teléfonos, credenciales, tokens, contenido de sesiones o imágenes.

| Comprobación                                                      | SHA-256                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| SQLite fuente antes                                               | 48e3a30bb72f6f8b6197edbb83294a70bc044d85167bbf8cf26b6cf0e917550f |
| SQLite fuente después                                             | 48e3a30bb72f6f8b6197edbb83294a70bc044d85167bbf8cf26b6cf0e917550f |
| Migración 0013 final                                              | f4061d15c003c1a3ac62c960346051070da78d4f8c47563cefa03706aa142173 |
| SQLite derivada después                                           | c15f0b7a655f16e4a7075ee4395338531f04278893f5befae1d7e67049e40135 |
| SQL del respaldo previo, referencia suministrada por el principal | 4d1a070588342ff0aeca05d000725fadc37d2fae0bd28a3a0423429be9725bed |

El hash del SQL es una referencia de una verificación anterior; este ensayo no leyó ni volvió a verificar ese SQL. La igualdad de hashes de la SQLite fuente antes/después confirma que su contenido no cambió durante este ensayo.

## Verificaciones del esquema y datos

- `integrity_check`: ok antes y después.
- `foreign_key_check`: 0 incidencias antes y después.
- 36 tablas originales conservan exactamente contenido, conteo y definición; también se conservaron todos los índices y triggers originales.
- Nuevas tablas `manual_plan_requests` y `manual_subscription_periods`: 0 registros cada una. Ningún pago, período o plan fue activado.
- Precios, suscripciones anteriores, empresas, usuarios, sesiones, pedidos, agencias, cuarentena, archivos/logos y demás tablas existentes conservan sus hashes. Una tabla vacía se conserva vacía; el ensayo no inventa datos para rellenarla.
- La aplicación del SQL ocurrió en una transacción exclusivamente en la copia SQLite. El ledger de esa copia se mantuvo deliberadamente en 0001–0012: el ensayo ejecuta el SQL de 0013 sin simular una escritura del ledger de Wrangler. La futura ejecución autorizada mediante el procedimiento D1 deberá registrar 0013 y verificar su ledger real.

La comparación detallada verificada, con conteos y hashes por tabla, se conserva exclusivamente en la evidencia privada protegida del ensayo dentro de `.local-backups/`. Este informe publicable no incluye conteos ni fingerprints de contenido de tablas individuales, incluidas cuentas, usuarios, sesiones y pedidos.

## Alcance de 0013

La migración es aditiva: dos tablas de cobros manuales, índices propios y guards de transiciones, snapshot, períodos, superadministración y renovación futura. No modifica las cuotas o triggers de envíos existentes. La primera vigencia futura sobre un plan anterior se rechaza; una renovación futura exige un período manual vigente del mismo plan. No importa agencias ni habilita Tracking Perú, cron, R2 o pagos automáticos.

## Siguientes autorizaciones independientes

1. Presentar este hash final, la suite final y un respaldo actualizado antes de solicitar autorización para aplicar exclusivamente 0013 a `rutanova-staging-db`, cuenta `55dfd9d16af8272ce9a973331b648c83`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`. Revalidar destino y ledger antes de cualquier escritura remota.
2. Después de verificar D1, solicitar una autorización distinta para desplegar el Worker privado `rutanova-staging`, indicando commit, versión activa previa y recuperación. Mantener Basic Auth y restricciones del operador.

Este ensayo no modifica M&M Barber Supply, la landing pública ni el staging activo. El runbook completo está en [LAUNCH_RUNBOOK_2026-11-13.md](LAUNCH_RUNBOOK_2026-11-13.md).
