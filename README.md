# RutaNova

**Tus envíos, en orden. Tu negocio, en movimiento.** MVP SaaS multiempresa independiente para comercios peruanos. Código original con React, TypeScript, Vite, Tailwind, React Router, Lucide, Hono, Cloudflare Workers, D1, Drizzle y R2. Better Auth administra contraseñas y sesiones; Inter se sirve localmente.

## Inicio desde Visual Studio Code

Requisito: Node.js **22.16 o posterior** y npm. Abrir exclusivamente esta carpeta `rutanova-saas` en VS Code. En una terminal integrada ejecutar:

```powershell
npm install
npm run setup
npm run dev
```

`setup` crea `.dev.vars` con un secreto aleatorio cuando no existe y aplica migraciones D1 **locales**. No necesita credenciales Cloudflare ni despliega servicios. Abrir [RutaNova local](http://localhost:5180). API: `http://127.0.0.1:8787`. Se eligió 5180 porque 5173 puede estar ocupado por otros proyectos. Detener ambos procesos con Ctrl+C. También están disponibles las tareas de VS Code y la configuración F5 del frontend.

Registrar una empresa nueva desde la landing, iniciar sesión, configurar sus datos y abrir la URL pública `/form/<slug>` en otra ventana. Un envío válido aparecerá en la cuenta del comercio. No hay cuentas con contraseña predefinida. Las agencias iniciales se identifican como **DEMO**, no son sucursales verificadas.

## Comandos

| Comando                               | Resultado                                                               |
| ------------------------------------- | ----------------------------------------------------------------------- |
| `npm run setup`                       | Preparar secreto local y aplicar migraciones locales                    |
| `npm run dev`                         | Frontend 5180 y Worker 8787 en paralelo                                 |
| `npm run dev:web` / `npm run dev:api` | Iniciar cada servicio por separado                                      |
| `npm run db:migrate`                  | Aplicar SQL versionado a D1 local                                       |
| `npm run db:generate`                 | Generar migraciones Drizzle; revisar SQL antes de aplicar               |
| `npm run typecheck`                   | Comprobar TypeScript de frontend, API y configuración                   |
| `npm run build`                       | Compilar frontend y empaquetar Worker con `--dry-run`; no publicar      |
| `npm test`                            | Pruebas HTTP con Wrangler, D1 y R2 locales aislados                     |
| `npm run check`                       | Compilación y pruebas API                                               |
| `npm run test:browser`                | Verificación de navegador; requiere Playwright y app local según script |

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

El correo real necesita un endpoint HTTPS autorizado que acepte `POST {from,to,subject,text}` con `Authorization: Bearer <token>`. No hay proveedor contratado. En desarrollo, `/api/dev/mail` permite revisar recuperaciones recientes en el host local; nunca habilitarlo en producción. Sin correo configurado, el restablecimiento no puede entregar un mensaje real y producción rechaza esa operación.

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

- Registro de responsable y empresa, inicio/cierre de sesión y recuperación de contraseña con adaptador de correo o bandeja local de desarrollo.
- Membresías y permisos, aislamiento por empresa, configuración del negocio y logo validado en R2.
- Formulario público por slug, validación, consentimiento, catálogo permitido, protección de abuso e idempotencia de reintentos.
- Recepción real en D1, listado, filtros, detalle y cambios de estados internos.
- Roles de administrador y colaborador; gestión de colaboradores sujeta al plan y permisos.
- Catálogo global administrable y carga CSV autorizada; agencias DEMO claramente identificadas.
- Planes Gratis, Pro y Empresa, límites mensuales atómicos de 30/500/3000 registros y capacidades según plan, sin pagos.
- Endpoints de exportación CSV y datos para etiquetas internas, sujetos al plan; la interfaz permite las operaciones expuestas por cada pantalla.
- Auditoría sin DNI ni teléfonos y retención configurable con manejador preparado; no hay cron activado.

Los precios S/ 0, S/ 39 y S/ 79 son provisionales. Los cupos usan mes de Lima (UTC-5) y no se reembolsan al borrar un pedido. Listado: página predeterminada de hasta 1000 registros y metadatos de paginación. CSV: máximo 10000 registros por exportación.

## Superadministrador local

No existe autoasignación pública de superadministrador. Para probar el panel, registrar primero una cuenta propia y, exclusivamente en la base local, elevar ese correo mediante la consola del operador:

```powershell
npx wrangler d1 execute rutanova-db --local --command "UPDATE user SET role='superadmin' WHERE email='operador@example.invalid';"
```

Sustituir el correo por el de la cuenta creada y volver a iniciar sesión. Este rol gestiona catálogo, empresas, planes y suscripciones; no concede acceso general a destinatarios de otras empresas. No usar este comando sobre producción sin un procedimiento autorizado.

## Pruebas y límites

La suite HTTP cubre autenticación, permisos, separación de empresas, formularios, registro, duplicados por reintentos, cupos concurrentes, catálogo, colaboradores, logos y recursos privados. Ver los resultados de la ejecución en el informe final; una lista de pruebas no certifica por sí sola seguridad de producción.

Pendientes: integración oficial con transportistas y seguimiento; guías oficiales; pagos; importación Excel; directorios reales autorizados; soporte excepcional con autorización y auditoría; revisión de recuperación, despliegue, accesibilidad y seguridad en un entorno contratado. Las etiquetas son documentos internos y los estados no representan seguimiento logístico oficial. La retención no se ejecuta automáticamente mientras no se configure y pruebe un disparador autorizado.

No se ha comprado un dominio, publicado en GitHub ni desplegado en producción. Antes de operar revisar [arquitectura](docs/ARCHITECTURE.md), [seguridad y recuperación](docs/SECURITY.md), [despliegue manual](docs/DEPLOYMENT.md) y los tres borradores legales de `docs/legal/`. La privacidad, términos y acuerdo de tratamiento están **pendientes de revisión legal**, sin declaración definitiva de cumplimiento.

## Verificación de esta entrega

Se ejecutaron las 18 pruebas HTTP con Worker, Better Auth, D1 y R2 locales reales: todas pasaron. Incluyen cuotas concurrentes, separación de empresas, autenticación, recuperación de contraseña, permisos, logos, CSV y auditoría/importación transaccional. También pasó la prueba de navegador en Edge: registro, acceso, formulario público, guardado en D1, edición de estado, persistencia de configuración, navegación, cierre y nuevo inicio de sesión. No hubo errores JavaScript ni desbordamiento horizontal en 1440 px y 390 px. Las capturas se generan en test-results/ y no se versionan.

Para repetir la prueba de navegador, mantener npm run dev en otra terminal y ejecutar npm run test:browser. Usa Edge o Chrome instalado, solo permite host local y crea una empresa sintética en la base de desarrollo. No usa datos de una empresa real. La prueba API usa una base temporal independiente.

TypeScript y npm run build pasaron. El empaquetado usa --dry-run, sin despliegue. La instalación posterior al override reportó cero vulnerabilidades. Se probó la generación Drizzle en una carpeta temporal después del cambio. El SQL aplicado continúa siendo migrations/; revisar y versionar manualmente los cambios generados y conservar sus triggers.

Etiquetas: la interfaz genera la vista imprimible mediante /api/labels y permite Imprimir / Guardar PDF desde el navegador. No hay generador PDF binario en servidor ni plantilla oficial de transportista. Las estadísticas avanzadas y el borrado integral de empresa están pendientes. Los planes visibles en la landing son una propuesta provisional; el servidor aplica el precio, cupo y permisos que configure el superadministrador.

Si npm devuelve UNABLE_TO_VERIFY_LEAF_SIGNATURE en una red con certificados corporativos, usar Node 24 y sus certificados de sistema (node --use-system-ca al ejecutar npm), o configurar la CA corporativa autorizada. No desactivar strict-ssl ni la verificación TLS. Las herramientas de pruebas y preparación habilitan el almacén de certificados del sistema para sus procesos locales.
