# Respaldo y recuperación de RutaNova

## Alcance verificado y condiciones

Hay dos herramientas complementarias, sin endpoints públicos de respaldo:

- `scripts/recovery.mjs`: copia consistente de una base SQLite local, inventario lógico de objetos, hashes SHA-256, conteos, relaciones y restauración exclusivamente a una carpeta nueva. Requiere `--local` y rechaza opciones remotas, sobreescritura, rutas que escapen de la copia, enlaces simbólicos y destinos públicos dentro del proyecto.
- `server/recovery.ts`: exportación paginada desde un binding R2 con bytes, clave, hash, metadatos HTTP y metadatos propios; restauración a un binding aislado, con validación previa, rechazo de claves existentes y escritura condicional. No tiene rutas HTTP ni se ejecuta automáticamente. El límite por objeto predeterminado es 20 MB, superior al máximo actual de 2 MB para logos; una política distinta necesita revisión.

La suite usa únicamente una base y objetos sintéticos. No se ha realizado una copia de datos reales ni se ha restaurado producción. No se ha configurado una cuenta Cloudflare ni se ha comprobado su recuperación remota. Los hashes detectan corrupción accidental; no sustituyen firma, cifrado ni protección del manifiesto.

## Preparar una copia local

1. Detener el Worker local y cualquier proceso que escriba D1/R2. Confirmar el proyecto y el entorno. No copiar archivos WAL por separado ni asumir consistencia con un Worker activo.
2. Identificar expresamente el archivo SQLite D1 del estado local. No seleccionar por coincidencia de nombre sobre otros proyectos. La copia incluye cuentas, hashes y datos de clientes: almacenarla cifrada, con acceso restringido, fuera de `public`, Git y directorios sincronizados no autorizados.
3. Exportar los objetos R2 a un directorio lógico donde cada ruta relativa represente su clave, por ejemplo `objects/logos/<tenant>/<id>.png`. No entregar al script la carpeta interna de blobs de Miniflare: sus nombres no son las claves del bucket.
4. Guardar metadatos en un archivo JSON por clave. Ejemplo sintético:

```json
{
  "logos/empresa-sintetica/logo.png": {
    "httpMetadata": { "contentType": "image/png" },
    "customMetadata": {}
  }
}
```

La exportación a través del binding de `exportR2Objects` aporta esos metadatos sin inferirlos. Para el caso local de logos también se puede usar `wrangler r2 object get <bucket>/<clave> --local --persist-to <estado-local> --file <archivo>` y registrar los metadatos reales. Las rutas entre ángulos son valores que el operador debe resolver, no comandos listos para copiar. No se omiten objetos referenciados por D1: la verificación falla si falta un logo. Incluir todos los demás objetos del inventario, aunque no estén referenciados, y acordar su conservación.

Desde la raíz de RutaNova, con rutas absolutas explícitas y una carpeta de destino todavía inexistente:

```text
node scripts/recovery.mjs backup --local --database "RUTA_ABSOLUTA_BASE_LOCAL" --objects "RUTA_ABSOLUTA_EXPORT_R2" --metadata "RUTA_ABSOLUTA_METADATOS_JSON" --output "RUTA_ABSOLUTA_NUEVA_COPIA" --acknowledge-stopped
node scripts/recovery.mjs verify --local --input "RUTA_ABSOLUTA_NUEVA_COPIA"
```

Dentro del repositorio solo se permiten destinos en `.local-backups/`, que está excluida de Git. El script crea `database.sqlite`, `objects/` y `manifest.json`; una interrupción antes de escribir el manifiesto deja una copia incompleta, que no debe promoverse. No imprime el contenido de la base ni valores de objetos. No cifra automáticamente: el almacenamiento protegido es un requisito operativo.

## Ensayo de restauración

```text
node scripts/recovery.mjs restore --local --input "RUTA_ABSOLUTA_COPIA_VERIFICADA" --target "RUTA_ABSOLUTA_NUEVA_CARPETA_AISLADA" --confirmation "RESTAURAR EN ENTORNO AISLADO"
```

El destino debe ser nuevo: no se reemplaza una base existente. Se crea `ISOLATED-RECOVERY.txt`, se comprueban hashes, conteos y claves foráneas, y se conserva la correspondencia de logos. La herramienta no cambia la configuración de la aplicación ni conecta esa copia a un Worker.

Para levantar el entorno recuperado: crear una configuración de staging/local exclusiva, importar la copia en una base nueva y restaurar los objetos y sus metadatos en un bucket vacío de ese entorno. `restoreR2Objects` valida toda la entrada y que las claves no existan antes del primer PUT; R2 no ofrece una transacción de todos los objetos, por lo que una interrupción puede dejar un destino parcial. Mantenerlo desconectado de usuarios, verificarlo y reconstruir el destino aislado si el ensayo se interrumpe. Nunca borrar un bucket operativo para repetir un ensayo.

Comprobar además, con cuentas sintéticas: autenticación, empresa correcta, permisos, catálogo, pedidos, estados, referencias, cuotas, snapshots históricos y carga de logos. Comparar muestras y conteos con el manifiesto. La integridad SQLite no acredita por sí sola corrección funcional.

## Producción: pendientes que no se ejecutan automáticamente

El propietario debe aprobar recursos, ventanas, retención, responsables, cifrado, objetivos de punto y tiempo de recuperación y procedimientos de acceso. Verificar los mecanismos de Time Travel de D1 y de conservación/exportación de R2 disponibles en la cuenta contratada. D1 y R2 requieren coordinación: restaurar solo SQL no recupera imágenes.

Antes de una recuperación real: preservar el incidente, impedir escrituras según el plan, verificar el respaldo, ensayar una restauración aislada y solicitar autorización específica para el destino productivo. Un cambio de DNS, bindings o recursos productivos no forma parte de estas herramientas ni queda autorizado por este documento. Probar disponibilidad y aislamiento antes de devolver tráfico.
