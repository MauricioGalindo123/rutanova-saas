# Revisión previa de migraciones staging — 05/11/2026

Autorización del propietario: exclusivamente `rutanova-staging-db`, UUID `6d0ef446-60bf-4528-b14e-8b6d16dbcfd1`, cuenta `55dfd9d16af8272ce9a973331b648c83`. M&M no es destino válido.

Wrangler e inventario D1 verificados de nuevo: nombre/UUID coinciden, tamaño12KiB, sin lecturas/escrituras ni tablas reportadas. Antes de migrar se comprobará también sqlite_master en esa misma D1 para rechazar un esquema inesperado. No se inferirá que una base ajena está vacía por metadatos de inventario.

Migraciones0001–0007 originales más0008 aditiva para logos staging en D1. No se modificó ningún archivo histórico:

- 0001 crea esquema y relaciones.
- 0002 inserta catálogos/planes y tres agencias ficticias marcadas `is_demo=1`. Producción las excluye y rechaza como destino de envíos.
- 0003 crea invariantes y límites.
- 0004 reconstruye shipments para modalidades: copia columnas históricas a shipments_v2, DROP de la tabla anterior y renombrado. Contiene una operación DROP real, pero conserva datos con INSERT SELECT; con D1 nueva vacía no hay registros reales que eliminar. Esta condición se verificará antes de aplicarla.
- 0005 añade snapshots, nonce y controles de privacidad/cupo.
- 0006 deja retención desactivada por defecto.
- 0007 prepara integración logística sin habilitar proveedor ni descargar datos.
- 0008 añade únicamente staging_logo_objects y staging_logo_chunks; opt-in STAGING_FILES_MODE=d1, solo con staging restringido. R2 permanece sin activar.

No hay DELETE de datos al migrar ni cambios de base, cuenta o destino. Los ON DELETE CASCADE solo definen relaciones. Se aplicará el orden de Wrangler y se comprobarán registro de migraciones, integridad, claves foráneas, cero usuarios/empresas/pedidos iniciales y agencias DEMO identificadas. La revisión no autoriza migrar otra D1.

El plan Workers Free fue confirmado por el propietario hoy; su API de facturación sigue403 por alcance del OAuth. No se activarán planes ni facturación. El despliegue queda condicionado a validación del plan, rotación preventiva de Resend y barrera privada completa.
