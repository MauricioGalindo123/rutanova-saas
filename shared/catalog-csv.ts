import { validDate } from './fulfillment.ts';

export const CATALOG_CSV_HEADERS = [
  'transportista',
  'id_agencia',
  'origen_identificador',
  'nombre_agencia',
  'departamento',
  'provincia',
  'distrito',
  'localidad',
  'direccion',
  'referencia',
  'latitud',
  'longitud',
  'tipo_servicio',
  'permite_envio',
  'permite_recojo',
  'estado_agencia',
  'estado_verificacion',
  'url_fuente',
  'fecha_consulta',
  'observaciones',
] as const;
export const CSV_CARRIERS = ['shalom', 'marvisur'] as const;
export type CsvCarrier = (typeof CSV_CARRIERS)[number];
export class CatalogCsvError extends Error {
  code: string;
  row?: number;
  constructor(code: string, message: string, row?: number) {
    super(message);
    this.code = code;
    this.row = row;
  }
}
export interface CsvAgency {
  carrierId: CsvCarrier;
  externalId: string;
  identifierOrigin: 'oficial' | 'local_rutanova';
  name: string;
  department: string;
  province: string;
  district: string;
  locality: string;
  address: string;
  reference: string;
  latitude: number | null;
  longitude: number | null;
  serviceType: string;
  services: { pickup?: boolean; dropOff?: boolean };
  operationalStatus: 'activa' | 'cerrada' | 'desconocido';
  verificationStatus: 'verificada' | 'pendiente' | 'descartada';
  sourceUrl: string;
  consultedAt: string;
  notes: string;
  row: number;
}
export interface CsvIssue {
  row: number;
  code: string;
  message: string;
}
export const csvIdentity = (value: string) =>
  value.normalize('NFKC').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();
export function physicalIdentity(row: Pick<CsvAgency, 'carrierId' | 'name' | 'address'>) {
  return [row.carrierId, csvIdentity(row.name), csvIdentity(row.address)].join('\0');
}
export function csvGeoCompatible(
  a: Partial<Pick<CsvAgency, 'department' | 'province' | 'district'>>,
  b: Partial<Pick<CsvAgency, 'department' | 'province' | 'district'>>,
) {
  return (['department', 'province', 'district'] as const).every(
    (key) => !a[key] || !b[key] || csvIdentity(a[key]!) === csvIdentity(b[key]!),
  );
}
export function parseCatalogCsv(text: string): string[][] {
  if (new TextEncoder().encode(text).length > 1024 * 1024)
    throw new CatalogCsvError('CSV_TOO_LARGE', 'El CSV admite hasta 1 MiB.');
  if (text.includes('\uFFFD') || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text))
    throw new CatalogCsvError('CSV_ENCODING', 'Usa UTF-8 válido, sin caracteres de control.');
  const input = text.replace(/^\uFEFF/, '');
  const header = input.split(/\r?\n/, 1)[0];
  const delimiter = header.includes(';') && !header.includes(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    state = 'start';
  function cell() {
    row.push(value);
    value = '';
    state = 'start';
  }
  function line() {
    cell();
    if (row.some((v) => v.trim())) rows.push(row);
    row = [];
    if (rows.length > 1001)
      throw new CatalogCsvError('CSV_ROW_LIMIT', 'Importa hasta 1000 agencias por archivo.');
  }
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (state === 'quoted') {
      if (c === '"') {
        if (input[i + 1] === '"') {
          value += '"';
          i++;
        } else state = 'closed';
      } else value += c;
    } else if (c === delimiter) cell();
    else if (c === '\r' || c === '\n') {
      line();
      if (c === '\r' && input[i + 1] === '\n') i++;
    } else if (c === '"' && state === 'start') state = 'quoted';
    else if (c === '"' || state === 'closed')
      throw new CatalogCsvError('CSV_QUOTES', 'Comillas CSV inválidas.', rows.length + 1);
    else {
      value += c;
      state = 'plain';
    }
  }
  if (state === 'quoted')
    throw new CatalogCsvError('CSV_QUOTES', 'Falta cerrar una celda entre comillas.');
  if (value || row.length || state === 'closed') line();
  if (rows.length < 2)
    throw new CatalogCsvError('CSV_EMPTY', 'El CSV requiere cabecera y al menos una agencia.');
  return rows;
}
function enumeration<T extends string>(
  value: string,
  allowed: readonly T[],
  field: string,
  row: number,
): T {
  const clean = value.toLocaleLowerCase('es');
  if (!allowed.includes(clean as T))
    throw new CatalogCsvError('CSV_VALUE', 'Valor inválido en ' + field + '.', row);
  return clean as T;
}
export function analyzeCatalogCsv(csv: string, today: string) {
  const table = parseCatalogCsv(csv);
  const headers = table[0].map((v) => v.trim());
  if (
    headers.length !== CATALOG_CSV_HEADERS.length ||
    new Set(headers).size !== headers.length ||
    CATALOG_CSV_HEADERS.some((h) => !headers.includes(h)) ||
    headers.some((h) => !(CATALOG_CSV_HEADERS as readonly string[]).includes(h))
  )
    throw new CatalogCsvError(
      'CSV_HEADERS',
      'Usa todas las columnas de la plantilla, sin columnas repetidas o adicionales.',
    );
  const records: CsvAgency[] = [],
    issues: CsvIssue[] = [];
  const keys = new Map<string, string>(),
    physical = new Map<string, CsvAgency[]>();
  let duplicatesRemoved = 0;
  for (const [i, cells] of table.slice(1).entries()) {
    const line = i + 2;
    if (cells.length !== headers.length)
      throw new CatalogCsvError('CSV_COLUMNS', 'Número de columnas incorrecto.', line);
    const raw = Object.fromEntries(headers.map((h, j) => [h, cells[j].trim()]));
    for (const [field, value] of Object.entries(raw)) {
      if (value.length > (field === 'observaciones' ? 1000 : 500))
        throw new CatalogCsvError('CSV_LENGTH', 'Texto demasiado largo en ' + field + '.', line);
      if (!['latitud', 'longitud'].includes(field) && /^\s*[=+\-@]/u.test(value))
        throw new CatalogCsvError(
          'CSV_FORMULA',
          'No se admiten fórmulas de Excel en ' + field + '.',
          line,
        );
    }
    const carrierName = csvIdentity(raw.transportista);
    const carrierId = carrierName === 'expreso marvisur' ? 'marvisur' : carrierName;
    if (!CSV_CARRIERS.includes(carrierId as CsvCarrier))
      throw new CatalogCsvError('CSV_CARRIER', 'Transportista no admitido.', line);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$/.test(raw.id_agencia))
      throw new CatalogCsvError(
        'CSV_ID',
        'id_agencia debe ser estable, no vacío y tener hasta 100 caracteres.',
        line,
      );
    if (raw.nombre_agencia.length < 3 || raw.nombre_agencia.length > 160)
      throw new CatalogCsvError('CSV_NAME', 'Nombre de agencia inválido.', line);
    for (const field of ['departamento', 'provincia', 'distrito', 'localidad'])
      if (raw[field].length > 100)
        throw new CatalogCsvError('CSV_LENGTH', field + ' supera 100 caracteres.', line);
    if (raw.direccion.length > 300 || raw.referencia.length > 300)
      throw new CatalogCsvError(
        'CSV_LENGTH',
        'Dirección o referencia supera 300 caracteres.',
        line,
      );
    let url: URL;
    try {
      url = new URL(raw.url_fuente);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) throw Error('url');
    } catch {
      throw new CatalogCsvError(
        'CSV_SOURCE',
        'La fuente debe ser una URL HTTPS pública válida.',
        line,
      );
    }
    if (!validDate(raw.fecha_consulta) || raw.fecha_consulta > today)
      throw new CatalogCsvError(
        'CSV_DATE',
        'fecha_consulta debe ser una fecha real, sin fechas futuras.',
        line,
      );
    const coordinate = (field: string, limit: number) => {
      if (!raw[field]) return null;
      if (!/^-?(?:\d+|\d*\.\d+)$/.test(raw[field]))
        throw new CatalogCsvError(
          'CSV_COORDINATES',
          'Usa coordenadas decimales con punto o deja ambas vacías.',
          line,
        );
      const n = Number(raw[field]);
      if (!Number.isFinite(n) || Math.abs(n) > limit)
        throw new CatalogCsvError('CSV_COORDINATES', 'Coordenada fuera de rango.', line);
      return n;
    };
    const latitude = coordinate('latitud', 90),
      longitude = coordinate('longitud', 180);
    if ((latitude === null) !== (longitude === null))
      throw new CatalogCsvError(
        'CSV_COORDINATES',
        'Completa ambas coordenadas o deja ambas vacías.',
        line,
      );
    const pickup = enumeration(
      raw.permite_recojo,
      ['si', 'no', 'desconocido'],
      'permite_recojo',
      line,
    );
    const dropOff = enumeration(
      raw.permite_envio,
      ['si', 'no', 'desconocido'],
      'permite_envio',
      line,
    );
    const serviceType = enumeration(
      raw.tipo_servicio,
      ['envio', 'recojo', 'envio_y_recojo', 'acopio', 'oficina_principal', 'desconocido'],
      'tipo_servicio',
      line,
    );
    if (
      (serviceType === 'envio' && pickup === 'si') ||
      (serviceType === 'recojo' && dropOff === 'si') ||
      (serviceType === 'envio_y_recojo' && (pickup === 'no' || dropOff === 'no'))
    )
      throw new CatalogCsvError(
        'CSV_SERVICES',
        'El servicio contradice las capacidades declaradas.',
        line,
      );
    const record: CsvAgency = {
      carrierId: carrierId as CsvCarrier,
      externalId: raw.id_agencia,
      identifierOrigin: enumeration(
        raw.origen_identificador,
        ['oficial', 'local_rutanova'],
        'origen_identificador',
        line,
      ),
      name: raw.nombre_agencia,
      department: raw.departamento,
      province: raw.provincia,
      district: raw.distrito,
      locality: raw.localidad,
      address: raw.direccion,
      reference: raw.referencia,
      latitude,
      longitude,
      serviceType,
      services: {
        ...(pickup === 'desconocido' ? {} : { pickup: pickup === 'si' }),
        ...(dropOff === 'desconocido' ? {} : { dropOff: dropOff === 'si' }),
      },
      operationalStatus: enumeration(
        raw.estado_agencia,
        ['activa', 'cerrada', 'desconocido'],
        'estado_agencia',
        line,
      ),
      verificationStatus: enumeration(
        raw.estado_verificacion,
        ['verificada', 'pendiente', 'descartada'],
        'estado_verificacion',
        line,
      ),
      sourceUrl: url.href,
      consultedAt: raw.fecha_consulta,
      notes: raw.observaciones,
      row: line,
    };
    const key = record.carrierId + '\0' + record.externalId;
    const content = JSON.stringify({ ...record, row: 0 });
    if (keys.has(key)) {
      if (keys.get(key) !== content)
        throw new CatalogCsvError(
          'CSV_CONFLICT',
          'Un identificador tiene datos contradictorios.',
          line,
        );
      duplicatesRemoved++;
      continue;
    }
    const physicalKey = physicalIdentity(record);
    const variants = physical.get(physicalKey) || [];
    if (
      record.address &&
      variants.some(
        (previous) =>
          previous.externalId !== record.externalId && csvGeoCompatible(previous, record),
      )
    )
      throw new CatalogCsvError(
        'CSV_PHYSICAL_DUPLICATE',
        'La misma agencia y dirección tiene IDs diferentes; resuelve el duplicado o confirma su ubicación.',
        line,
      );
    keys.set(key, content);
    variants.push(record);
    physical.set(physicalKey, variants);
    records.push(record);
    const warn = (code: string, message: string) => issues.push({ row: line, code, message });
    if (!record.department || !record.province)
      warn('GEOGRAPHY_INCOMPLETE', 'Departamento o provincia desconocidos.');
    if (!record.district)
      warn('DISTRICT_UNKNOWN', 'Distrito desconocido; no se ha completado por suposición.');
    if (record.address.length < 5) warn('ADDRESS_INCOMPLETE', 'Dirección incompleta.');
    if (record.services.pickup === undefined)
      warn('PICKUP_UNKNOWN', 'Capacidad de recojo no confirmada.');
    if (record.services.pickup === false)
      warn('DISPATCH_ONLY', 'No habilitada para recojo de paquetes.');
    if (record.operationalStatus !== 'activa')
      warn(
        record.operationalStatus === 'cerrada' ? 'CLOSED' : 'OPERATION_UNKNOWN',
        'Estado operativo no apto para publicar.',
      );
    if (record.verificationStatus !== 'verificada')
      warn('VERIFICATION_PENDING', 'Requiere verificación del curador.');
  }
  const byCarrier = CSV_CARRIERS.map((carrierId) => {
    const rows = records.filter((r) => r.carrierId === carrierId);
    return {
      carrierId,
      records: rows.length,
      verified: rows.filter((r) => r.verificationStatus === 'verificada').length,
      completeLocation: rows.filter(
        (r) => r.department && r.province && r.district && r.address.length >= 5,
      ).length,
      pendingReview: rows.filter((r) => issues.some((issue) => issue.row === r.row)).length,
      closed: rows.filter((r) => r.operationalStatus === 'cerrada').length,
      unknownDistrict: rows.filter((r) => !r.district).length,
    };
  });
  return { records, issues, duplicatesRemoved, rowsRead: table.length - 1, byCarrier };
}
export function catalogCsvText(rows: (string | number | null)[][]): string {
  const cell = (value: string | number | null) => {
    const text = value === null ? '' : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
