# Catálogo Excel para pruebas privadas de staging

El propietario autorizó el 16/11/2026 importar su Excel existente a la D1 exclusiva de RutaNova y habilitar las candidatas estructurales únicamente en el staging privado. No se utiliza Tracking Perú ni se presume autorización comercial del catálogo.

El importador XLSX conserva IDs estables, los 47 campos de origen y las exclusiones del archivo. La excepción exige el SHA-256 exacto del Excel autorizado. El catálogo tiene 760 registros: 565 Shalom y 195 Marvisur. Cumplen los filtros estructurales 499 y 177 respectivamente; los otros 66 y 18 se conservan deshabilitados. Una candidatura estructural no acredita operación actual, retiro disponible ni permiso comercial.

El modo requiere conjuntamente `STAGING_EXCEL_CATALOG=true`, entorno productivo, origen exacto del staging, `STAGING_RESTRICTED=true`, gate HTTP activo y credenciales privadas válidamente configuradas. Las rutas conservan además la sesión del operador, el tenant correcto y los transportistas habilitados por cada empresa. El selector muestra un aviso de catálogo de prueba. La búsqueda D1 existente abarca nombre, dirección, departamento, provincia, distrito y localidad antes de paginar.

Los registros son reales (`is_demo=0`), con verificación pendiente, operación desconocida y licencia `NULL`. La procedencia JSON guarda el hash y el alcance privado; no se crea una licencia ficticia. La excepción de listado y validación es común: al faltar cualquiera de las guardas, los registros vuelven a quedar fuera de las selecciones. El CSV genérico no admite este modo y las reglas de importación comercial permanecen vigentes. No se habilita el modo nuevo en la interfaz genérica de importación.

No hay migración adicional. El procedimiento operativo genera respaldo remoto nuevo, restaura localmente, verifica integridad, ensaya el lote y la reimportación, liga el ensayo a hashes de código y aplica el mismo importador con una transacción. Después compara esquema y datos previos y comprueba los recursos/versiones HTTPS. Los respaldos, datos reales, autorizaciones y evidencias operativas se guardan fuera de Git con ACL privada; no forman parte de los assets.

Las pruebas añadidas cubren guardas, hash real, cierre fuera de staging, 676/84, conservación de metadatos, listado y validación de selección, transportistas por negocio y rechazo de propiedades extra de CSV. La suite completa de esta revisión contiene 304 pruebas Node aprobadas. El navegador verifica aviso ausente/false/true y su exclusión del delivery; no cambia mapa, calendario ni diseño.

Este documento describe el alcance del código. La versión remota, conteos posteriores y resultado HTTPS se registran separadamente en el expediente privado de ejecución. La puesta en uso comercial, futuros Excel distintos del hash autorizado o la apertura de formularios requieren una decisión independiente.
