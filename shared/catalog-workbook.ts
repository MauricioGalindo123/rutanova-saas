import {
  analyzeCatalogCsv,
  catalogCsvText,
  CATALOG_CSV_HEADERS,
  CatalogCsvError,
  CSV_CARRIERS,
} from './catalog-csv.ts';
import type { CsvAgency } from './catalog-csv.ts';
import { validDate } from './fulfillment.ts';
export const CATALOG_WORKBOOK_HEADERS = [
  'id_agencia',
  'operador',
  'nombre_agencia',
  'departamento',
  'provincia',
  'distrito',
  'direccion',
  'referencia',
  'latitud',
  'longitud',
  'coordenadas_disponibles',
  'permite_envios',
  'permite_recojo',
  'seleccion_destino_sugerida',
  'telefono',
  'telefono_secundario',
  'correo',
  'horario_atencion',
  'tipo_punto',
  'id_fuente',
  'ubigeo_fuente',
  'distrito_fuente',
  'departamento_fuente',
  'provincia_fuente',
  'servicios_fuente',
  'cobertura_o_restricciones',
  'categoria_paquetes',
  'limite_envio',
  'limite_recepcion',
  'servicio_aereo',
  'reparto_habilitado',
  'visible_en_directorio',
  'horario_lun_vie_inicio',
  'horario_lun_vie_fin',
  'horario_sab_inicio',
  'horario_sab_fin',
  'horario_dom_inicio',
  'horario_dom_fin',
  'horario_entrega',
  'horario_entrega_dom',
  'observaciones',
  'requiere_revision',
  'url_mapa',
  'url_fuente',
  'fecha_consulta',
  'abreviatura_fuente',
  'ciudad_o_zona_fuente',
] as const;
export type WorkbookHeader = (typeof CATALOG_WORKBOOK_HEADERS)[number];
export interface CatalogWorkbook {
  date1904: boolean;
  tables: { name: string; rows: string[][]; formulaCells: number }[];
}
export interface WorkbookSourceMetadata {
  version: 1;
  sourceSheet: 'Agencias' | 'No_publicadas';
  dateSystem: '1900' | '1904';
  fields: Record<WorkbookHeader, string | null>;
}
export interface WorkbookAgency extends CsvAgency {
  sourceMetadata: WorkbookSourceMetadata;
  sourcePublished: 0 | 1 | null;
  destinationSuggested: 0 | 1 | null;
  requiresReview: 0 | 1 | null;
}
const bit = (value: string, field: string, row: number): 0 | 1 | null => {
  if (value === '') return null;
  if (value !== '0' && value !== '1')
    throw new CatalogCsvError('WORKBOOK_FLAG', 'Usa 0, 1 o vacío en ' + field + '.', row);
  return Number(value) as 0 | 1;
};
export function workbookDate(value: string, date1904: boolean): string {
  if (validDate(value)) return value;
  if (!/^\d+$/.test(value))
    throw new CatalogCsvError(
      'WORKBOOK_DATE',
      'fecha_consulta debe ser una fecha Excel o ISO válida.',
    );
  const serial = Number(value);
  if (!Number.isSafeInteger(serial) || serial < (date1904 ? 0 : 61) || serial > 100000)
    throw new CatalogCsvError('WORKBOOK_DATE', 'Fecha Excel fuera de rango.');
  return new Date(
    Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + serial * 86400000,
  )
    .toISOString()
    .slice(0, 10);
}
/** A source flag is evidence supplied in the workbook, not a license or independent verification. */
export function analyzeCatalogWorkbook(book: CatalogWorkbook, today: string) {
  const names = book.tables.map((t) => t.name);
  if (
    names.length !== 3 ||
    new Set(names).size !== 3 ||
    !['Agencias', 'No_publicadas', 'Guia'].every((n) => names.includes(n))
  )
    throw new CatalogCsvError('WORKBOOK_SHEETS', 'Se requieren Agencias, No_publicadas y Guia.');
  const metadata = new Map<
    string,
    {
      sourceMetadata: WorkbookSourceMetadata;
      sourcePublished: 0 | 1 | null;
      destinationSuggested: 0 | 1 | null;
      requiresReview: 0 | 1 | null;
    }
  >();
  const canonical: Record<string, string>[] = [];
  const sourceIssues: { row: number; code: string; message: string }[] = [];
  let line = 1;
  for (const sheetName of ['Agencias', 'No_publicadas'] as const) {
    const table = book.tables.find((t) => t.name === sheetName)!;
    if (table.formulaCells)
      throw new CatalogCsvError(
        'WORKBOOK_FORMULA',
        'No se admiten fórmulas en las hojas de agencias.',
      );
    const headers = table.rows[0]?.map((v) => v.trim()) || [];
    if (
      headers.length !== CATALOG_WORKBOOK_HEADERS.length ||
      new Set(headers).size !== headers.length ||
      CATALOG_WORKBOOK_HEADERS.some((h) => !headers.includes(h))
    )
      throw new CatalogCsvError(
        'WORKBOOK_HEADERS',
        'La hoja ' + sheetName + ' requiere las 47 columnas del catálogo.',
      );
    for (const cells of table.rows.slice(1)) {
      line++;
      if (canonical.length >= 1000)
        throw new CatalogCsvError('WORKBOOK_ROW_LIMIT', 'Importa hasta 1000 agencias por libro.');
      if (cells.length > headers.length)
        throw new CatalogCsvError('WORKBOOK_COLUMNS', 'Columnas fuera del catálogo.', line);
      const raw = Object.fromEntries(headers.map((h, i) => [h, (cells[i] || '').trim()])) as Record<
        WorkbookHeader,
        string
      >;
      for (const [field, value] of Object.entries(raw)) {
        if (value.length > 2000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/.test(value))
          throw new CatalogCsvError(
            'WORKBOOK_TEXT',
            'Texto inválido o demasiado largo en ' + field + '.',
            line,
          );
        // Typed source strings (e.g. a phone +51 or a dash-prefixed restriction) stay data.
        // Actual OpenXML formula nodes are rejected in both agency sheets by the reader.
      }
      const carrier =
        raw.operador.toLowerCase() === 'expreso marvisur' ? 'marvisur' : raw.operador.toLowerCase();
      if (!CSV_CARRIERS.includes(carrier as (typeof CSV_CARRIERS)[number]))
        throw new CatalogCsvError('WORKBOOK_CARRIER', 'Operador no admitido.', line);
      if (sheetName === 'No_publicadas' && carrier !== 'shalom')
        throw new CatalogCsvError(
          'WORKBOOK_UNPUBLISHED',
          'No_publicadas sólo admite Shalom.',
          line,
        );
      const flags = Object.fromEntries(
        [
          'coordenadas_disponibles',
          'permite_envios',
          'permite_recojo',
          'seleccion_destino_sugerida',
          'servicio_aereo',
          'reparto_habilitado',
          'visible_en_directorio',
          'requiere_revision',
        ].map((h) => [h, bit(raw[h as WorkbookHeader], h, line)]),
      );
      const sourcePublished = sheetName === 'No_publicadas' ? 0 : flags.visible_en_directorio;
      const destinationSuggested =
        sheetName === 'No_publicadas' ? 0 : flags.seleccion_destino_sugerida;
      const requiresReview = sheetName === 'No_publicadas' ? 1 : flags.requiere_revision;
      if (flags.coordenadas_disponibles === 1 && (!raw.latitud || !raw.longitud))
        throw new CatalogCsvError(
          'WORKBOOK_COORDINATES',
          'Coordenadas declaradas disponibles pero ausentes.',
          line,
        );
      if (flags.coordenadas_disponibles === 0 && (raw.latitud || raw.longitud))
        throw new CatalogCsvError(
          'WORKBOOK_COORDINATES',
          'El indicador contradice las coordenadas.',
          line,
        );
      const pickup = flags.permite_recojo,
        dropOff = flags.permite_envios;
      const service =
        pickup === 1 && dropOff === 1
          ? 'envio_y_recojo'
          : pickup === 1 && dropOff === 0
            ? 'recojo'
            : pickup === 0 && dropOff === 1
              ? 'envio'
              : 'desconocido';
      const row = {
        transportista: carrier,
        id_agencia: raw.id_agencia,
        origen_identificador: 'local_rutanova',
        nombre_agencia: raw.nombre_agencia,
        departamento: raw.departamento,
        provincia: raw.provincia,
        distrito: raw.distrito,
        localidad: raw.ciudad_o_zona_fuente,
        direccion: raw.direccion,
        referencia: raw.referencia,
        latitud: raw.latitud,
        longitud: raw.longitud,
        tipo_servicio: service,
        permite_envio: dropOff === null ? 'desconocido' : dropOff === 1 ? 'si' : 'no',
        permite_recojo: pickup === null ? 'desconocido' : pickup === 1 ? 'si' : 'no',
        estado_agencia: sourcePublished === 1 ? 'activa' : 'desconocido',
        estado_verificacion:
          sourcePublished === 1 && requiresReview === 0 ? 'verificada' : 'pendiente',
        url_fuente: raw.url_fuente,
        fecha_consulta: workbookDate(raw.fecha_consulta, book.date1904),
        observaciones: raw.observaciones,
      };
      const details = {
        sourceMetadata: {
          version: 1 as const,
          sourceSheet: sheetName,
          dateSystem: book.date1904 ? ('1904' as const) : ('1900' as const),
          fields: Object.fromEntries(
            CATALOG_WORKBOOK_HEADERS.map((h) => [h, raw[h] || null]),
          ) as Record<WorkbookHeader, string | null>,
        },
        sourcePublished,
        destinationSuggested,
        requiresReview,
      };
      const key = carrier + '\0' + raw.id_agencia;
      const previous = metadata.get(key);
      if (previous && JSON.stringify(previous) !== JSON.stringify(details))
        throw new CatalogCsvError(
          'WORKBOOK_CONFLICT',
          'ID repetido con información de fuente contradictoria.',
          line,
        );
      metadata.set(key, details);
      canonical.push(row);
      if (requiresReview !== 0)
        sourceIssues.push({
          row: line,
          code: 'SOURCE_REVIEW_REQUIRED',
          message: raw.observaciones || 'La fuente requiere revisión; no se habilita.',
        });
      if (sourcePublished !== 1)
        sourceIssues.push({
          row: line,
          code: 'SOURCE_UNPUBLISHED',
          message: 'No publicada por el directorio; permanece inactiva.',
        });
      if (destinationSuggested !== 1)
        sourceIssues.push({
          row: line,
          code: 'DESTINATION_NOT_SUGGESTED',
          message: 'No sugerida como destino de recojo.',
        });
    }
  }
  const csv = catalogCsvText([
    [...CATALOG_CSV_HEADERS],
    ...canonical.map((r) => CATALOG_CSV_HEADERS.map((h) => r[h])),
  ]);
  const analysis = analyzeCatalogCsv(csv, today);
  const records: WorkbookAgency[] = analysis.records.map((r) => ({
    ...r,
    ...metadata.get(r.carrierId + '\0' + r.externalId)!,
  }));
  const candidate = (r: WorkbookAgency) =>
    r.sourcePublished === 1 &&
    r.destinationSuggested === 1 &&
    r.requiresReview === 0 &&
    r.services.pickup === true &&
    !!r.department &&
    !!r.province &&
    r.address.length >= 5;
  const workbookSummary = {
    published: records.filter((r) => r.sourcePublished === 1).length,
    unpublished: records.filter((r) => r.sourcePublished !== 1).length,
    suggested: records.filter((r) => r.destinationSuggested === 1 && r.services.pickup === true)
      .length,
    requiresReview: records.filter((r) => r.requiresReview !== 0).length,
    candidateDestinations: records.filter(candidate).length,
    guideFormulaCells: book.tables.find((t) => t.name === 'Guia')!.formulaCells,
    byCarrier: CSV_CARRIERS.map((carrierId) => {
      const rs = records.filter((r) => r.carrierId === carrierId);
      return {
        carrierId,
        records: rs.length,
        published: rs.filter((r) => r.sourcePublished === 1).length,
        unpublished: rs.filter((r) => r.sourcePublished !== 1).length,
        suggested: rs.filter((r) => r.destinationSuggested === 1 && r.services.pickup === true)
          .length,
        requiresReview: rs.filter((r) => r.requiresReview !== 0).length,
        candidateDestinations: rs.filter(candidate).length,
      };
    }),
  };
  return {
    ...analysis,
    records,
    issues: [...analysis.issues, ...sourceIssues],
    csv,
    workbookSummary,
  };
}
