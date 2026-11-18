# Aislamiento de clientes ficticios en las pruebas API

La ejecución [44187975717](https://github.com/MauricioGalindo123/rutanova-saas/actions/runs/44187975717), del commit `5814699`, aprobó las cuatro compilaciones. En la suite API, dos pruebas de compatibilidad de delivery fallaron con `RATE_LIMITED` durante la verificación del correo: se acumulaban verificaciones de fixtures distintos bajo la IP compartida del cliente local. El runner Linux alcanzaba ese límite antes que la ejecución local más lenta. Resultado remoto: 320 pruebas aprobadas y dos fallos.

El helper `register` ya admitía una IP sintética por cuenta, pero sólo la utilizaba en el alta. La corrección conserva esa misma IP en el login previo, la verificación y el login posterior. `verifyEmail` acepta los encabezados de ese fixture; cuando no se suministran, mantiene su comportamiento anterior.

Sólo cambian el helper de `tests/api.test.mjs` y este informe. No se modifica código de aplicación, límites, servidor, configuración de despliegue, aserciones, nombres o cantidad de pruebas. No se introducen reintentos ni esperas para eludir el límite. Las pruebas específicas de limitación siguen exigiendo `429` y `Retry-After`.

Validación local posterior: **322 pruebas aprobadas, cero fallos y cero omitidas**. La revisión estática confirmó el aislamiento de los fixtures y la conservación de los controles. El artefacto de aplicación es el mismo que en `5814699`, cuyas cuatro compilaciones ya pasaron también en GitHub Actions.

No se desplegó ningún Worker al fallar CI. El despliegue continúa condicionado a la aprobación de esta corrección y al resultado satisfactorio de su nueva ejecución remota.
