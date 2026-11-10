# RutaNova

**Tus envíos, en orden. Tu negocio, en movimiento.** MVP SaaS multiempresa independiente para comercios peruanos. Código original con React, TypeScript, Vite, Tailwind, React Router, Lucide, Hono, Cloudflare Workers, D1, Drizzle y R2. Better Auth administra contraseñas y sesiones; Inter se sirve localmente.

## Inicio desde Visual Studio Code

Requisito: Node.js **24 o posterior** y npm. Abrir exclusivamente esta carpeta `rutanova-saas` en VS Code. En una terminal integrada ejecutar:

```powershell
npm install
npm run setup
npm run dev
```

`setup` crea `.dev.vars` con un secreto aleatorio cuando no existe y aplica migraciones D1 **locales**. No necesita credenciales Cloudflare ni despliega servicios. Abrir [RutaNova local](http://localhost:5180). API: `http://127.0.0.1:8787`. Se eligió 5180 porque 5173 puede estar ocupado por otros proyectos. Detener ambos procesos con Ctrl+C. También están disponibles las tareas de VS Code y la configuración F5 del frontend.

Registrar una empresa nueva desde la landing, verificar el enlace recibido por correo y después iniciar sesión y configurar sus datos y abrir la URL pública `/form/<slug>` en otra ventana. Un envío válido aparecerá en la cuenta del comercio. No hay cuentas con contraseña predefinida. Las agencias iniciales se identifican como **DEMO**, no son sucursales verificadas.

## Comandos

| Comando                               | Resultado                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run setup`                       | Preparar secreto local y aplicar migraciones locales                          |
| `npm run dev`                         | Frontend 5180 y Worker 8787 en paralelo                                       |
| `npm run dev:web` / `npm run dev:api` | Iniciar cada servicio por separado                                            |
| `npm run db:migrate`                  | Aplicar SQL versionado a D1 local                                             |
| `npm run db:generate`                 | Generar migraciones Drizzle; revisar SQL antes de aplicar                     |
| `npm run typecheck`                   | Comprobar TypeScript de frontend, API y configuración                         |
| `npm run build`                       | Compilar frontend y empaquetar Worker con `--dry-run`; no publicar            |
| `npm test`                            | API con Worker/D1/R2 aislados, reglas de fechas y conservación de migraciones |
| `npm run check`                       | Compilación y pruebas API                                                     |
| `npm run test:browser`                | Verificación de navegador; requiere Playwright y app local según script       |

No ejecutar migraciones con `--remote` durante el desarrollo local. El estado de desarrollo está en `.wrangler/`; las pruebas usan estado aislado. No versionar bases locales ni `.dev.vars`.

## Configuración

`.env.example` describe las variables públicas; Vite redirige `/api` al Worker. Nunca usar variables `VITE_*` para secretos. `.dev.vars.example` documenta el entorno privado:

| Variable                                         | Uso                                                        |
| ------------------------------------------------ | ---------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                             | Secreto aleatorio de al menos 32 caracteres; no compartir  |
| `BETTER_AUTH_URL`                                | `http://localhost:8787` local; URL HTTPS real al desplegar |
| `APP_ORIGIN`                                     | `http://localhost:5180` local; origen autorizado exacto    |
| `ENVIRONMENT`                                    | `development` local; `production` en servicio público      |
| `EMAIL_API_URL`, `EMAIL_API_TOKEN`, `EMAIL_FROM` | Adaptador HTTP de correo opcional; ver seguridad           |

El correo real necesita un endpoint HTTPS autorizado que acepte `POST {from,to,subject,text}` con `Authorization: Bearer <token>`. No hay proveedor contratado. En desarrollo, `/api/dev/mail` permite revisar enlaces de verificación y recuperación recientes en el host local; nunca habilitarlo en producción. Sin correo configurado, producción rechaza altas, reenvíos y recuperaciones que no podrían entregar un mensaje real. Los enlaces de verificación vencen en una hora y no inician sesión automáticamente.

## Arquitectura y carpetas

El navegador se comunica con `/api`. Hono valida con Zod; Better Auth obtiene la sesión; la membresía resuelve empresa y permisos. D1 persiste datos y R2 almacena logos. El servidor vuelve a verificar autorización y tenant en cada operación privada, sin confiar en el identificador enviado por el cliente.

```text
src/                 Interfaz, rutas, marca y componentes React
public/              Recursos públicos originales
server/              API, autenticación, autorización y gestión
server/db/           Esquema Drizzle
migrations/          SQL versionado y catálogo DEMO
scripts/             Preparación y verificación local
tests/               Pruebas HTTP de integración
.vscode/             Tareas y depuración frontend
docs/                Arquitectura, seguridad, operación y borradores legales
wrangler.jsonc       Worker, bindings DB/FILES y valores locales
```

## Funcionalidad disponible

- Registro de responsable y empresa con verificación de correo, inicio/cierre de sesión y recuperación de contraseña con adaptador de correo o bandeja local de desarrollo.
- Membresías y permisos, aislamiento por empresa, configuración del negocio y logo validado en R2.
- Formulario público por slug, validación, consentimiento, catálogo permitido, protección de abuso e idempotencia de reintentos.
- Recepción real en D1, listado, filtros, detalle y cambios de estados internos.
- Roles de administrador y colaborador; gestión de colaboradores sujeta al plan y permisos.
- Catálogo global administrable y carga CSV o Excel `.xlsx` autorizada; agencias DEMO claramente identificadas.
- Planes Gratis, Pro y Empresa, límites mensuales atómicos de 30/500/3000 registros y capacidades según plan, sin pagos.
- Endpoints de exportación CSV y datos para etiquetas internas, sujetos al plan; la interfaz permite las operaciones expuestas por cada pantalla.
- Auditoría sin DNI ni teléfonos, solicitudes de privacidad por empresa y retención con cron horario en modo simulación; eliminar exige aprobación expresa de entorno y empresa.
- Etiquetas con búsqueda/paginación y selección entre páginas de hasta 100 pedidos; snapshots conservan nombres y direcciones de catálogo históricos.

Los planes y precios se consultan desde D1, igual que sus límites y funciones; los valores iniciales siguen siendo provisionales. Los cupos usan mes de Lima (UTC-5) y no se reembolsan al borrar un pedido. Existe recuperación de cupo por spam reciente, exclusiva de administradores y auditada; ver docs/SECURITY.md. Listado: página predeterminada de hasta 1000 registros y metadatos de paginación. CSV: máximo 10000 registros por exportación.

## Superadministrador local

No existe autoasignación pública de superadministrador. Para probar el panel, registrar primero una cuenta propia y, exclusivamente en la base local, elevar ese correo mediante la consola del operador:

```powershell
npx wrangler d1 execute rutanova-db --local --command "UPDATE user SET role='superadmin' WHERE email='operador@example.invalid';"
```

Sustituir el correo por el de la cuenta creada y volver a iniciar sesión. Este rol gestiona catálogo, empresas, planes y suscripciones; no concede acceso general a destinatarios de otras empresas. No usar este comando sobre producción sin un procedimiento autorizado.

## Pruebas y límites

La suite HTTP cubre autenticación, permisos, separación de empresas, formularios, registro, duplicados por reintentos, cupos concurrentes, catálogo, colaboradores, logos y recursos privados. Ver los resultados de la ejecución en el informe final; una lista de pruebas no certifica por sí sola seguridad de producción.

Pendientes: integración oficial con transportistas y seguimiento; guías oficiales; pagos; directorios reales autorizados; soporte excepcional con autorización y auditoría; revisión de recuperación, despliegue, accesibilidad y seguridad en un entorno contratado. Las etiquetas son documentos internos y los estados no representan seguimiento logístico oficial. El cron de retención permanece en simulación mientras el operador no habilite delete y la empresa no apruebe expresamente su período; ver docs/OPERATIONS.md.

No se ha comprado un dominio ni desplegado en producción. El respaldo GitHub es independiente del despliegue. Antes de operar revisar [arquitectura](docs/ARCHITECTURE.md), [seguridad y recuperación](docs/SECURITY.md), [despliegue manual](docs/DEPLOYMENT.md) y los tres borradores legales de `docs/legal/`. La privacidad, términos y acuerdo de tratamiento están **pendientes de revisión legal**, sin declaración definitiva de cumplimiento.

## WhatsApp, calendarios y delivery

En **Configuración**, cada empresa elige sus transportistas, activa delivery y guarda sus propias reglas. Se conserva la interfaz existente. WhatsApp usa exclusivamente enlaces oficiales `https://wa.me/NUMERO?text=...`; no requiere Meta API, tokens, bots ni servicio de mensajería contratado.

1. En Datos del negocio, activar WhatsApp, elegir país (Perú `51` por defecto), escribir el número y guardar. Se aceptan celulares peruanos de nueve dígitos que comienzan en 9 o fijos nacionales de ocho dígitos. El número puede incluir espacios y guiones; si se escribe con `+`, el país debe coincidir. La prueba de enlace permite comprobar manualmente la cuenta. RutaNova no detecta si el número tiene WhatsApp, ni su tipo de cuenta.
2. En programación, elegir días semanales, hora límite de Lima, anticipación mínima en días calendario, plazo máximo, permisos del mismo día, bloqueos, vacaciones y excepciones. La hora límite se aplica desde ese minuto. Una excepción habilita un día semanal, bloqueo o vacaciones, pero nunca permite fechas pasadas, fuera de plazo o posteriores a la hora límite del mismo día.
3. Para delivery, activar la modalidad y agregar al menos una zona con departamento, provincia y distrito. La tarifa es opcional: vacía significa **sin tarifa configurada**, y cero significa una tarifa de S/ 0 definida por el negocio. No se generan precios. Delivery tiene calendario independiente. Pueden desactivarse todos los transportistas y ofrecer únicamente delivery.
4. Abrir el formulario público. Solo muestra métodos habilitados y zonas de cobertura. El calendario desactiva fechas según la modalidad. La fecha de agencia indica entrega del paquete a la transportista; la fecha de delivery es entrega programada por el negocio, sujeta a confirmación.
5. Al registrar, el backend valida y guarda en D1 primero. Devuelve el código guardado y genera el resumen a partir del registro persistido. La confirmación conserva el código, muestra la opción de WhatsApp y permite copiar el resumen. Si el navegador bloquea la apertura, usar **Enviar resumen por WhatsApp**. El comprador confirma manualmente el envío dentro de WhatsApp.

Cerrar WhatsApp sin enviar no elimina el registro. Regresar o actualizar la confirmación no crea uno nuevo. Los reintentos con la misma clave y contenido devuelven el registro existente; cambiar el contenido con esa clave produce conflicto. WhatsApp no registra estados de envío o entrega. El resumen excluye documento, domicilio, observaciones y enlaces privados; contiene los datos mínimos de coordinación mostrados en la confirmación. El negocio puede volver a abrir el resumen desde el detalle autenticado.

El dashboard y listado conservan estados internos: Recibido, En preparación, Empaquetado, Despachado y Cancelado. Los registros incluyen modalidad, agencia o zona y fecha programada; se pueden filtrar por modalidad, transportista, estado y cliente. La acción explícita «Ir a la próxima fecha disponible» muestra y enfoca el primer día habilitado, sin seleccionarlo. En Tus envíos, un único calendario independiente ordena todos los resultados por la fecha programada: primero el día elegido, después todas las fechas posteriores de menor a mayor, luego las anteriores de mayor a menor y al final los envíos sin fecha. El orden se aplica antes de paginar; Limpiar fecha restaura el orden habitual elegido. Los registros anteriores a esta mejora siguen disponibles y figuran sin fecha programada cuando no la tenían.

## Catálogo CSV y Excel

El superadministrador administra el catálogo centralizado. Las empresas solo habilitan transportistas existentes. Para importar un directorio, proporcionar fuente y autorización; usar los encabezados `id,carrierId,name,department,province,district,address` en CSV o en la primera hoja de un `.xlsx`. No se aceptan archivos `.xls`, macros ni fórmulas. La importación valida el conjunto antes de escribir; una fila inválida no debe dejar inserciones parciales. Usar únicamente directorios verificados y autorizados; el repositorio incluye datos DEMO identificados para pruebas.

## Verificación local

`npm test` conserva los casos del MVP y añade WhatsApp, aislamiento de configuraciones, modalidades, cobertura, tarifas, activación de métodos, fechas, filtros e importación Excel. La suite HTTP ejecuta el Worker, Better Auth, D1 y R2 reales en almacenamiento temporal, sin reutilizar la base de desarrollo. Las pruebas de calendario usan reloj explícito y zona Lima. Otra prueba aplica las migraciones originales, crea filas sintéticas y aplica las nuevas para comprobar conservación de datos, referencias, cuotas y triggers.

Para repetir el flujo de navegador, mantener `npm run dev` en otra terminal y ejecutar `npm run test:browser`. Usa Edge o Chrome instalado, solo permite host local y crea una empresa sintética en la base de desarrollo. Intercepta `wa.me` en la prueba: no envía mensajes reales. Las capturas quedan en `test-results/`, excluido de Git. El resultado de cada ejecución debe leerse en la salida del comando; la existencia de pruebas no certifica seguridad de producción.

`npm run build` comprueba TypeScript, compila el frontend y empaqueta el Worker con `--dry-run`, sin despliegue. Las etiquetas se imprimen o guardan como PDF desde el navegador; no constituyen guías oficiales de transportista. Las estadísticas avanzadas y el cierre integral de empresa siguen pendientes. Los precios visibles son provisionales; el servidor aplica cupos y permisos según el plan configurado.

## Respaldo en GitHub

Repositorio privado: [MauricioGalindo123/rutanova-saas](https://github.com/MauricioGalindo123/rutanova-saas). Rama de desarrollo: [develop](https://github.com/MauricioGalindo123/rutanova-saas/tree/develop). El historial inicial y las mejoras se conservan sin force push. La publicación se verificó comparando el commit remoto con el local.

El repositorio debe ser privado y conservar su historial. No publicar `.env`, `.dev.vars`, credenciales, estados de Wrangler, bases locales ni capturas con datos. `.env.example` y `.dev.vars.example` contienen únicamente nombres y ejemplos seguros. Antes de publicar, revisar tanto archivos actuales como historial. No usar `--force`. La publicación en GitHub no crea recursos Cloudflare ni constituye un despliegue.

Si npm devuelve `UNABLE_TO_VERIFY_LEAF_SIGNATURE` en una red con certificados corporativos, usar Node 24 con certificados del sistema (`node --use-system-ca` al ejecutar npm) o configurar la CA corporativa autorizada. No desactivar `strict-ssl` ni TLS. Los scripts de preparación y pruebas habilitan certificados del sistema para sus procesos locales.

## Resultado de verificación de las mejoras

La suite completa pasó: **35 pruebas** (28 de API con Worker/D1/R2 locales y 7 de calendario, WhatsApp y migraciones). Se verificaron conservación de datos existentes, aislamiento por empresa, restricciones de modalidad/fecha/cobertura, cuotas, codificación wa.me y exclusión de DNI, reintentos, importación transaccional CSV y Excel y rechazo de fórmulas. También se verificaron proximidad global entre páginas de 25 registros, fechas anteriores y posteriores, registros sin fecha, limpieza conservando el orden elegido, filtros combinados, exportación CSV y búsquedas literales largas con caracteres especiales.

La prueba de navegador pasó en escritorio y móvil: configuración de WhatsApp, métodos y calendarios, envío por agencia y delivery, persistencia anterior a abrir WhatsApp, ventana emergente bloqueada con botón alternativo, cierre sin enviar, recarga sin duplicados, fechas bloqueadas, filtros y navegación. El calendario único de Tus envíos y Limpiar fecha se comprobaron a 1440 px y 390 px, conservando los demás filtros. No hubo errores JavaScript ni desbordamientos horizontales. Las conversaciones de prueba se interceptan y no envían mensajes reales.

TypeScript y la compilación con empaquetado Worker --dry-run pasaron. La instalación reportó cero vulnerabilidades. La migración 0004 se aplicó a D1 local, con copia previa en .local-backups/ (excluida de Git). Los datos anteriores conservan sus fechas históricas; una fecha programada ausente permanece vacía.

`npm run check:history` revisa el historial sin imprimir valores de credenciales. La revisión incluye nombres de archivos privados, bases, estado local y patrones de tokens/claves. Las copias, estados de prueba, capturas, .env y .dev.vars permanecen excluidos. El formateo del proyecto se ejecuta con npm run format.

## Directorio logístico y preparación de staging

La integración con Tracking Perú está preparada, sin activar hasta obtener clave y autorización de caché/uso SaaS. No se presentan las agencias DEMO como un directorio real. Los filtros de agencia permiten ubicación incompleta sin inventar distrito y las búsquedas incluyen localidad. La sincronización completa se controla desde el panel de plataforma y conserva IDs e historial. Ver [LOGISTICS.md](docs/LOGISTICS.md).

El formulario avisa la hora de corte de Lima y actualiza su calendario al cambiar el minuto; una fecha que deja de ser válida se limpia con un aviso y exige nueva confirmación. El pie comercial usa únicamente el WhatsApp central del operador y no envía datos del comprador ni reemplaza el número de cada empresa. El RUC de registro sigue siendo opcional.

`npm run test:browser:logistics` valida estas interacciones con fixtures explícitos; no prueba un directorio real autorizado. `npm run build:staging` solo empaqueta con dry-run. `npm run staging:check` informa requisitos pendientes y no aprueba despliegues. La cuenta y los recursos exclusivos, correo, Turnstile, costos y pasos personales están en [STAGING_SETUP.md](docs/STAGING_SETUP.md). No se publican registros reales mientras falten controles ni se activan planes o facturación.

## Preparación actual de Cloudflare — 10/11/2026

La landing aislada se prepara únicamente para la cuenta `43eac60afc061c365125e19982232791`, Worker `rutanova-public`, origen previsto `https://rutanova-public.rutanova-saas.workers.dev`. La configuración falla ante otra cuenta/origen; el build rechaza referencias al destino anterior. Es una URL prevista, no una publicación autorizada. La autorización actual de Wrangler aún no verifica esta cuenta.

El staging administrativo antiguo conserva su cuenta, origen y D1. La landing no tiene D1, R2, autenticación, formularios ni cron. La demo permanece deshabilitada y sin destino asignado. No ejecutar los comandos de bootstrap de staging para actualizar una base existente.

El formulario simplificado ya está en `develop`; las 760 agencias locales siguen en cuarentena y las 676 candidatas estructurales no equivalen a agencias autorizadas/verificadas. El plan de migraciones, activación selectiva del catálogo, pruebas y autorizaciones pendientes está en el [reporte final](docs/CLOUDFLARE_FINAL_PREPARATION_2026-11-10.md).
