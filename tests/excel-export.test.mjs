import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { generalReportFilename } from '../shared/calendar-date.ts';
import { shipmentWorkbook } from '../server/excel-export.ts';

function inspect(rows) {
  const bytes = shipmentWorkbook(rows);
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(String.fromCharCode(...bytes.slice(0, 2)), 'PK');
  const entries = unzipSync(bytes);
  const xml = Object.fromEntries(
    Object.entries(entries).map(([name, value]) => [name, strFromU8(value)]),
  );
  for (const [name, value] of Object.entries(xml))
    assert.equal(XMLValidator.validate(value), true, 'XML inválido: ' + name);
  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
  });
  const sheet = parser.parse(xml['xl/worksheets/sheet1.xml']).worksheet;
  const rowsList = [sheet.sheetData.row].flat();
  const cells = new Map(rowsList.flatMap((row) => [row.c].flat().map((c) => [c['@_r'], c])));
  const text = (ref) => {
    const value = cells.get(ref)?.is?.t;
    return typeof value === 'object' ? value['#text'] || '' : value || '';
  };
  return { xml, sheet, cells, text };
}
const sample = {
  reference: 'RN-SINTÉTICO-0001',
  createdAt: '2026-11-10T05:15:30Z',
  recipientName: 'Prueba & revisión <sintética>',
  phone: '00999111222',
  department: 'LIMA',
  province: 'LIMA',
  district: 'MIRAFLORES',
  carrierName: 'Agencia de pruebas',
  agencyName: 'Punto sintético',
  scheduledDate: '2026-11-11',
  deliveryMethod: 'agency',
  documentType: 'DNI',
  documentNumber: '00123456',
  status: 'preparacion',
  notes: 'Nota de prueba',
};

test('XLSX es un paquete válido con hoja, estilos, filtros y cabecera fija', () => {
  const { xml, sheet, text, cells } = inspect([sample]);
  assert.deepEqual(
    Object.keys(xml).sort(),
    [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ].sort(),
  );
  assert.equal(sheet.dimension['@_ref'], 'A1:I2');
  assert.equal(sheet.autoFilter['@_ref'], 'A1:I2');
  assert.equal(sheet.sheetViews.sheetView.pane['@_state'], 'frozen');
  assert.match(xml['xl/workbook.xml'], /sheet name="Reporte"/);
  assert.deepEqual(
    [...Array(9)].map((_, i) => text(String.fromCharCode(65 + i) + '1')),
    [
      'Fecha de Creación',
      'Fecha Envío',
      'Courier',
      'Cliente',
      'Teléfono',
      'Agencia / Distrito',
      'Dirección / Ref',
      'DNI',
      'Estado',
    ],
  );
  assert.equal(text('D2'), sample.recipientName);
  assert.equal(text('I2'), 'En preparación');
  assert.ok(
    [...Array(9)].every((_, i) => cells.get(String.fromCharCode(65 + i) + '1')['@_s'] === '1'),
  );
});

test('documentos de agencias conservan ceros y contenido completo como texto', () => {
  const records = [
    { carrierName: 'Shalom', documentType: 'DNI', documentNumber: '00123456' },
    { carrierName: 'Expreso Marvisur', documentType: 'CE', documentNumber: '000123456' },
    { carrierName: 'Shalom', documentType: 'PASAPORTE', documentNumber: 'AB0001234567890123456' },
    { carrierName: 'Expreso Marvisur', documentType: 'RUC', documentNumber: '00123456789' },
    { carrierName: 'Olva Courier', documentType: 'DNI', documentNumber: '00123456' },
  ];
  const book = inspect(records.map((record) => ({ ...sample, ...record })));
  for (const [index, record] of records.entries()) {
    assert.equal(book.text('C' + (index + 2)), record.carrierName);
    assert.equal(book.text('H' + (index + 2)), record.documentNumber);
    for (const column of ['H']) {
      const cell = book.cells.get(column + (index + 2));
      assert.equal(cell['@_t'], 'inlineStr');
      assert.equal(cell['@_s'], '0');
      assert.equal(cell.v, undefined);
      assert.equal(cell.f, undefined);
    }
  }
  const styles = new XMLParser({ ignoreAttributes: false }).parse(book.xml['xl/styles.xml']);
  assert.equal(styles.styleSheet.cellXfs.xf[0]['@_numFmtId'], '49');
});

test('documentos ausentes quedan vacíos sin sustituirlos por cero', () => {
  const book = inspect(
    [null, undefined, ''].map((value) => ({
      ...sample,
      documentType: value,
      documentNumber: value,
    })),
  );
  for (let row = 2; row <= 4; row++) {
    assert.equal(book.text('H' + row), '');
  }
});

test('documentos con metacaracteres o apariencia de fórmula se exportan literalmente', () => {
  const values = ['=1+2', '+SUM(1,2)', '-1+2', '@SUM(A1:A2)', '00<&"001', ' 00123456 '];
  const book = inspect(
    values.map((value) => ({ ...sample, documentType: value, documentNumber: value })),
  );
  for (const [index, value] of values.entries())
    for (const column of ['H']) {
      assert.equal(book.text(column + (index + 2)), value);
      assert.equal(book.cells.get(column + (index + 2))['@_t'], 'inlineStr');
    }
  assert.doesNotMatch(book.xml['xl/worksheets/sheet1.xml'], /<f(?:\s|>)/);
  assert.doesNotMatch(book.xml['xl/_rels/workbook.xml.rels'], /external|TargetMode/i);
});

test('impresión incluye todas las columnas y repite la cabecera sin reducir el texto', () => {
  const book = inspect([sample, sample]);
  const workbook = new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(
    book.xml['xl/workbook.xml'],
  ).workbook;
  assert.deepEqual(
    workbook.definedNames.definedName.map((name) => [name['@_name'], name['#text']]),
    [
      ['_xlnm.Print_Area', "'Reporte'!$A$1:$I$3"],
      ['_xlnm.Print_Titles', "'Reporte'!$1:$1,'Reporte'!$A:$A"],
    ],
  );
  assert.equal(book.sheet.pageSetup['@_orientation'], 'landscape');
  assert.equal(book.sheet.pageSetup['@_paperSize'], '9');
  assert.equal(book.sheet.pageSetup['@_scale'], undefined);
  assert.equal(book.sheet.pageSetup['@_fitToWidth'], undefined);
});

test('fechas preservan el calendario de Lima y la fecha programada', () => {
  const book = inspect([sample, { ...sample, createdAt: '2026-11-10T04:59:59Z' }]);
  const excel = (utc) => Date.parse(utc) / 86400000 + 25569;
  assert.equal(book.cells.get('A2')['@_s'], '2');
  assert.equal(book.cells.get('A2')['@_t'], undefined);
  assert.ok(Math.abs(Number(book.cells.get('A2').v) - excel('2026-11-10T00:15:30Z')) < 1e-9);
  assert.ok(Math.abs(Number(book.cells.get('A3').v) - excel('2026-11-09T23:59:59Z')) < 1e-9);
  assert.equal(Number(book.cells.get('B2').v), excel('2026-11-11T00:00:00Z'));
  assert.equal(book.cells.get('B2')['@_s'], '3');
});

test('teléfonos, ceros iniciales y valores que parecen fórmulas siguen siendo texto', () => {
  const dangerous = [
    '=HYPERLINK("https://example.test","prueba")',
    '+SUM(1,2)',
    '-1+2',
    '@SUM(A1:A2)',
  ];
  const book = inspect(
    dangerous.map((value) => ({ ...sample, recipientName: value, agencyAddress: value })),
  );
  for (let index = 0; index < dangerous.length; index++) {
    const ref = 'D' + (index + 2);
    assert.equal(book.text(ref), dangerous[index]);
    assert.equal(book.cells.get(ref)['@_t'], 'inlineStr');
    assert.equal(book.cells.get(ref)['@_s'], '0');
  }
  assert.equal(book.text('E2'), '00999111222');
  assert.equal(book.cells.get('E2')['@_t'], 'inlineStr');
  assert.doesNotMatch(book.xml['xl/worksheets/sheet1.xml'], /<f(?:\s|>)/);
  assert.doesNotMatch(book.xml['xl/_rels/workbook.xml.rels'], /external|TargetMode/i);
});

test('fechas ausentes o inválidas quedan vacías o como texto, sin números falsos', () => {
  const book = inspect([
    { ...sample, createdAt: null, scheduledDate: null },
    { ...sample, createdAt: 'fecha inválida', scheduledDate: 'fecha inválida' },
  ]);
  assert.equal(book.text('A2'), '');
  assert.equal(book.text('B2'), '');
  assert.equal(book.text('A3'), 'fecha inválida');
  assert.equal(book.text('B3'), 'fecha inválida');
  assert.equal(book.cells.get('A3')['@_t'], 'inlineStr');
});

test('delivery propio conserva dirección y referencia y no se confunde con una agencia', () => {
  const book = inspect([
    {
      ...sample,
      deliveryMethod: 'delivery',
      carrierName: 'Delivery propio',
      agencyName: null,
      deliveryAddress: 'Dirección ficticia 123',
      deliveryReference: 'Referencia sintética',
      deliveryFeeCents: null,
    },
  ]);
  assert.equal(book.text('C2'), 'Delivery');
  assert.equal(book.text('F2'), 'MIRAFLORES');
  assert.equal(book.text('G2'), 'Dirección ficticia 123 · Ref: Referencia sintética');
  assert.equal(book.text('H2'), '');
  assert.doesNotMatch(book.xml['xl/worksheets/sheet1.xml'], /00123456/);
});

test('exportar cero registros genera un libro válido con las nueve cabeceras', () => {
  const book = inspect([]);
  assert.equal(book.sheet.dimension['@_ref'], 'A1:I1');
  assert.equal(book.text('H1'), 'DNI');
  assert.equal(book.cells.size, 9);
});

test('reporte omite tarifa y guía sin mutar el pedido; agencia conserva dirección registrada', () => {
  const row = {
    ...sample,
    agencyAddress: 'Dirección sintética',
    deliveryPublicFeeCents: 0,
    trackingNumber: '00001234',
  };
  const original = { ...row };
  const book = inspect([row]);
  assert.equal(book.text('F2'), sample.agencyName);
  assert.equal(book.text('G2'), row.agencyAddress);
  assert.doesNotMatch(
    book.xml['xl/worksheets/sheet1.xml'],
    /00001234|Tarifa de delivery|Número de guía/,
  );
  assert.deepEqual(row, original);
});

test('nombre del reporte corresponde al día de Lima durante el cambio de día UTC', () => {
  assert.equal(
    generalReportFilename(null, new Date('2026-12-18T04:59:59Z')),
    'ReporteGeneral_2026-12-17.xlsx',
  );
  assert.equal(
    generalReportFilename(null, new Date('2026-12-18T05:00:00Z')),
    'ReporteGeneral_2026-12-18.xlsx',
  );
  assert.equal(
    generalReportFilename('attachment; filename="ReporteGeneral_2026-12-17.xlsx"'),
    'ReporteGeneral_2026-12-17.xlsx',
  );
});
