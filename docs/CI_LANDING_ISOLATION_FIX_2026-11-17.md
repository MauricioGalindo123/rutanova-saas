# Corrección del aislamiento de compilación pública

El push autorizado de `f45a002` y `74e70aa` a `develop` se completó sin force push. La ejecución [44185035487](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/44185035487) compiló la aplicación y staging, pero detuvo `build:landing` con `PRIVATE_MODULE_IN_PUBLIC_BUILD: shared/peru-ubigeo-data.json`. Los pasos posteriores de demo y pruebas no llegaron a ejecutarse en ese CI.

La nueva cobertura nacional añadió dependencias geográficas a `shared/fulfillment.ts`. La reexportación de `formatScheduledDate` en `src/lib/api.ts`, utilizado por componentes públicos, hacía que el empaquetador examinara también esos módulos al compilar la landing. La barrera de aislamiento detectó esta dependencia indirecta correctamente. No se desplegó la demo al fallar CI.

La corrección local extrae `TIME_ZONE`, `validDate` y `formatScheduledDate` a `shared/calendar-date.ts`, sin cambiar su implementación. `fulfillment.ts` mantiene sus exports históricos y las mismas funciones para sus consumidores. `src/lib/api.ts` reexporta ahora el módulo ligero, sin acceder a esquemas, cobertura ni datos geográficos.

La allowlist de landing sustituye `fulfillment.ts` por `calendar-date.ts`; no se permite el catálogo geográfico ni se desactiva `PRIVATE_MODULE_IN_PUBLIC_BUILD`. La demo permite únicamente el módulo ligero adicional. No cambian diseño, textos, mapa, endpoints, fechas disponibles, validaciones, D1 ni configuración remota.

Se añade una regresión de fechas reales, años bisiestos, entradas inválidas, formato y compatibilidad de exports. Se mantienen las pruebas existentes.

Validación local final:

- Suite completa: **322 aprobadas, cero fallos y cero omitidas**.
- Compilaciones principal, staging (dry-run), landing y demo: aprobadas.
- Inspección de landing: módulos seguros y mapa sin cambios.
- Demo en navegador: invitación, calendario, registro ficticio y recorrido a 360/390/430/1440 px aprobados, incluidas descargas PDF/QR.
- Paquete de release de demo: dry-run aprobado, sin autoconfiguración ni cambios remotos.
- Revisión de fuentes: sin valores privados detectados; las funciones extraídas son idénticas a las anteriores.

Las operaciones de publicación deben quedar en el acta privada de release: esta corrección aún necesita autorización de su nuevo commit, porque la aprobación anterior fijó explícitamente `74e70aa`. El Worker publicado permanece sin modificaciones mientras CI no esté aprobado.
