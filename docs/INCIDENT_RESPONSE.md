# Procedimiento de incidentes — borrador operativo

Faltan responsables y canales reales aprobados por el operador y cada empresa. No se han inventado identidades, contactos, RUC, plazos contractuales ni obligaciones universales. Revisar con asesoría peruana antes de operar.

1. Registrar detección, fecha/hora de conocimiento, sistemas y empresas potencialmente afectadas, alcance inicial, evidencia mínima y responsable designado. No incluir contraseñas, tokens o documentos completos en tickets o logs.
2. Contener con el menor alcance necesario: suspender la credencial o función afectada, preservar evidencia y evitar modificaciones destructivas. No restaurar sobre producción, borrar registros o rotar credenciales de otros proyectos sin autorización y plan específico.
3. Determinar si afecta datos personales y a qué titulares/empresas; distinguir fallo de catálogo de un incidente sobre pedidos. Los errores seguros del proveedor no acreditan por sí solos una filtración. Registrar hechos confirmados y separar hipótesis.
4. Coordinar operador y empresa conforme a sus roles reales. El negocio valida identidad/alcance y decide actuaciones sobre sus registros; el operador gestiona infraestructura y coopera sin divulgar información de otras empresas. Identificar quién evalúa y realiza comunicaciones legales.
5. Revisar los supuestos y obligaciones del artículo 34 del DS 016-2024-JUS con asesoría, incluyendo el plazo aplicable cuando corresponda. No esperar a que cierre la investigación si existe una obligación de aviso. Consultar el canal oficial vigente y registrar la decisión y su fundamento.
6. Recuperar primero en un entorno aislado con el procedimiento de RECOVERY.md, verificar D1/R2, integridad, permisos y muestras sintéticas; aprobar el retorno a servicio. No abrir público mientras falten controles.
7. Conservar cronología, decisiones, comunicaciones autorizadas y medidas correctivas con una política aprobada. Revisar causa, falsos positivos y controles. No definir automáticamente una retención legal para estos expedientes.

No se enviaron avisos ni se abrió ningún caso real. Registro de incidentes y directorio de contactos quedan a cargo del operador con información real. Referencias: [reglamento oficial, artículo 34](https://www3.congreso.gob.pe/Docs/DGP/DIDP/files/ds_016-2024-jus.pdf) y [orientación oficial PCM/ANPD sobre reporte de incidentes](https://www.gob.pe/institucion/pcm/noticias/1249567-pcm-y-ministerio-de-justicia-presentan-herramienta-digital-para-reportar-incidentes-de-seguridad-y-proteger-datos-personales).
