import { shalomColumns } from '../shared/shalom-export.ts';
import { zipSync, strToU8 } from 'fflate';
const xml = (v: unknown) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const letter = (n: number) => {
  let s = '';
  for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const states: Record<string, string> = {
  recibido: 'Recibido',
  preparacion: 'En preparación',
  empaquetado: 'Empaquetado',
  despachado: 'Despachado',
  cancelado: 'Cancelado',
};
export function shipmentWorkbook(rows: Record<string, unknown>[], timeZone = 'America/Lima') {
  const columns = [
    ['reference', 'Pedido', 24],
    ['createdAt', 'Fecha de registro', 23],
    ['recipientName', 'Destinatario', 30],
    ['phone', 'Teléfono', 20],
    ['department', 'Departamento', 20],
    ['province', 'Provincia', 20],
    ['district', 'Distrito', 22],
    ['carrierName', 'Transportista / modalidad', 26],
    ['agencyName', 'Agencia', 35],
    ['scheduledDate', 'Fecha programada', 20],
    ['deliveryAddress', 'Dirección de delivery', 40],
    ['deliveryReference', 'Referencia de dirección', 35],
    ['status', 'Estado', 22],
    ['notes', 'Observaciones', 50],
    ['documentType', 'Tipo de documento', 22],
    ['documentNumber', 'Número de documento', 25],
    ['deliveryPrice', 'Tarifa de delivery (S/)', 28],
    ['trackingNumber', 'Número de guía', 28],
  ] as const;
  const dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const dateNumber = (value: unknown, scheduled = false) => {
    const text = String(value || '');
    if (!text) return null;
    if (scheduled) {
      const n = Date.parse(text + 'T00:00:00Z');
      return Number.isFinite(n) ? n / 86400000 + 25569 : null;
    }
    const d = new Date(text);
    if (!Number.isFinite(d.getTime())) return null;
    const p = dateFormatter.formatToParts(d);
    const get = (k: string) => Number(p.find((v) => v.type === k)?.value);
    return (
      Date.UTC(
        get('year'),
        get('month') - 1,
        get('day'),
        get('hour'),
        get('minute'),
        get('second'),
      ) /
        86400000 +
      25569
    );
  };
  return workbook('Envíos', columns, rows, (row, key, ref) => {
    let value = row[key];
    if (key === 'status') value = states[String(value)] || value;
    if ((key === 'agencyName' || key === 'carrierName') && row.deliveryMethod === 'delivery')
      value = 'Delivery';
    if (row.deliveryMethod === 'delivery') {
      if (key === 'documentType' || key === 'documentNumber') value = '';
      if (key === 'deliveryPrice') {
        return typeof row.deliveryPublicFeeCents === 'number'
          ? numberCell(row.deliveryPublicFeeCents / 100, ref)
          : textCell('Por confirmar', ref);
      }
    }
    if (key === 'createdAt' || key === 'scheduledDate') {
      const n = dateNumber(value, key === 'scheduledDate');
      if (n !== null) return numberCell(n, ref, key === 'createdAt' ? 2 : 3);
    }
    return textCell(value, ref);
  });
}

type Column = readonly [string, string, number];
const textCell = (value: unknown, ref: string, style = 0) =>
  `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
const numberCell = (value: number, ref: string, style?: number) =>
  `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${value}</v></c>`;

export function workbook(
  name: string,
  columns: readonly Column[],
  rows: Record<string, unknown>[],
  writeCell: (row: Record<string, unknown>, key: string, ref: string) => string,
  template = false,
) {
  const lastColumn = letter(columns.length - 1);
  const lastRow = rows.length + 1;
  const header =
    (template ? '<row r="1">' : '<row r="1" ht="30" customHeight="1">') +
    columns
      .map(([key, title], i) =>
        template
          ? writeCell({ [key]: title }, key, letter(i) + '1')
          : textCell(title, letter(i) + '1', 1),
      )
      .join('') +
    '</row>';
  const data = rows
    .map((row, index) => {
      const r = index + 2;
      return `<row r="${r}">${columns.map(([key], i) => writeCell(row, key, letter(i) + r)).join('')}</row>`;
    })
    .join('');
  const entries: Record<string, string> = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(name)}" sheetId="1" r:id="rId1"/></sheets>${template ? '' : `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${xml(name)}'!$A$1:$${lastColumn}$${lastRow}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">'${xml(name)}'!$1:$1,'${xml(name)}'!$A:$A</definedName></definedNames>`}</workbook>`,
    'xl/_rels/workbook.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF111827"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" quotePrefix="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"><alignment vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${lastColumn}${lastRow}"/>${template ? '<sheetViews><sheetView workbookViewId="0"/></sheetViews>' : `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[2]}" customWidth="1"/>`).join('')}</cols>`}<sheetData>${header}${data}</sheetData>${template ? '' : `<autoFilter ref="A1:${lastColumn}${lastRow}"/><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape"/>`}</worksheet>`,
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, value]) => [
        name,
        strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value),
      ]),
    ),
    { level: 1 },
  );
}

export function shalomWorkbook(rows: Record<string, unknown>[]) {
  return workbook(
    'Hoja1',
    shalomColumns,
    rows,
    (row, key, ref) => {
      const value = row[key];
      if (typeof value === 'number') return numberCell(value, ref);
      if (!value) return '';
      return `<c r="${ref}" t="str"><v>${xml(value)}</v></c>`;
    },
    true,
  );
}
