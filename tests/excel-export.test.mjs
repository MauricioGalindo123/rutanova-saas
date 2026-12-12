import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { shipmentWorkbook } from '../server/excel-export.ts';

function inspect(rows, zone) {
  const bytes = shipmentWorkbook(rows, zone);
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
  const { xml, sheet, text } = inspect([sample]);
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
  assert.equal(sheet.dimension['@_ref'], 'A1:R2');
  assert.equal(sheet.autoFilter['@_ref'], 'A1:R2');
  assert.equal(sheet.sheetViews.sheetView.pane['@_state'], 'frozen');
  assert.equal(text('A1'), 'Pedido');
  assert.equal(text('C2'), sample.recipientName);
  assert.equal(text('M2'), 'En preparación');
  assert.equal(text('N1'), 'Observaciones');
  assert.equal(text('O1'), 'Tipo de documento');
  assert.equal(text('P1'), 'Número de documento');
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
    assert.equal(book.text('H' + (index + 2)), record.carrierName);
    assert.equal(book.text('O' + (index + 2)), record.documentType);
    assert.equal(book.text('P' + (index + 2)), record.documentNumber);
    for (const column of ['O', 'P']) {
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
    assert.equal(book.text('O' + row), '');
    assert.equal(book.text('P' + row), '');
  }
});

test('documentos con metacaracteres o apariencia de fórmula se exportan literalmente', () => {
  const values = ['=1+2', '+SUM(1,2)', '-1+2', '@SUM(A1:A2)', '00<&"001', ' 00123456 '];
  const book = inspect(
    values.map((value) => ({ ...sample, documentType: value, documentNumber: value })),
  );
  for (const [index, value] of values.entries())
    for (const column of ['O', 'P']) {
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
      ['_xlnm.Print_Area', "'Envíos'!$A$1:$R$3"],
      ['_xlnm.Print_Titles', "'Envíos'!$1:$1,'Envíos'!$A:$A"],
    ],
  );
  assert.equal(book.sheet.pageSetup['@_orientation'], 'landscape');
  assert.equal(book.sheet.pageSetup['@_paperSize'], '9');
  assert.equal(book.sheet.pageSetup['@_scale'], undefined);
  assert.equal(book.sheet.pageSetup['@_fitToWidth'], undefined);
});

test('fechas son valores numéricos de Excel; registro respeta zona y programada conserva su día', () => {
  const lima = inspect([sample], 'America/Lima');
  const madrid = inspect([sample], 'Europe/Madrid');
  const excel = (utc) => Date.parse(utc) / 86400000 + 25569;
  assert.equal(lima.cells.get('B2')['@_s'], '2');
  assert.equal(lima.cells.get('B2')['@_t'], undefined);
  assert.ok(Math.abs(Number(lima.cells.get('B2').v) - excel('2026-11-10T00:15:30Z')) < 1e-9);
  assert.ok(Math.abs(Number(madrid.cells.get('B2').v) - excel('2026-11-10T06:15:30Z')) < 1e-9);
  assert.equal(Number(lima.cells.get('J2').v), excel('2026-11-11T00:00:00Z'));
  assert.equal(madrid.cells.get('J2').v, lima.cells.get('J2').v);
  assert.equal(lima.cells.get('J2')['@_s'], '3');
});

test('teléfonos, ceros iniciales y valores que parecen fórmulas siguen siendo texto', () => {
  const dangerous = [
    '=HYPERLINK("https://example.test","prueba")',
    '+SUM(1,2)',
    '-1+2',
    '@SUM(A1:A2)',
  ];
  const book = inspect(dangerous.map((value) => ({ ...sample, reference: value, notes: value })));
  for (let index = 0; index < dangerous.length; index++) {
    const ref = 'A' + (index + 2);
    assert.equal(book.text(ref), dangerous[index]);
    assert.equal(book.cells.get(ref)['@_t'], 'inlineStr');
    assert.equal(book.cells.get(ref)['@_s'], '0');
  }
  assert.equal(book.text('D2'), '00999111222');
  assert.equal(book.cells.get('D2')['@_t'], 'inlineStr');
  assert.doesNotMatch(book.xml['xl/worksheets/sheet1.xml'], /<f(?:\s|>)/);
  assert.doesNotMatch(book.xml['xl/_rels/workbook.xml.rels'], /external|TargetMode/i);
});

test('fechas ausentes o inválidas quedan vacías o como texto, sin números falsos', () => {
  const book = inspect([
    { ...sample, createdAt: null, scheduledDate: null },
    { ...sample, createdAt: 'fecha inválida', scheduledDate: 'fecha inválida' },
  ]);
  assert.equal(book.text('B2'), '');
  assert.equal(book.text('J2'), '');
  assert.equal(book.text('B3'), 'fecha inválida');
  assert.equal(book.text('J3'), 'fecha inválida');
  assert.equal(book.cells.get('B3')['@_t'], 'inlineStr');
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
  assert.equal(book.text('H2'), 'Delivery');
  assert.equal(book.text('I2'), 'Delivery');
  assert.equal(book.text('K2'), 'Dirección ficticia 123');
  assert.equal(book.text('L2'), 'Referencia sintética');
  assert.equal(book.text('O2'), '');
  assert.equal(book.text('P2'), '');
  assert.doesNotMatch(book.xml['xl/worksheets/sheet1.xml'], /00123456/);
});

test('exportar cero registros genera un libro válido con las cabeceras', () => {
  const book = inspect([]);
  assert.equal(book.sheet.dimension['@_ref'], 'A1:R1');
  assert.equal(book.text('N1'), 'Observaciones');
  assert.equal(book.text('P1'), 'Número de documento');
  assert.equal(book.cells.size, 18);
});

test('informe conserva tarifa pública gratuita, tarifa pendiente y número de guía textual', () => {
  const book = inspect([
    { ...sample, deliveryMethod: 'delivery', deliveryPublicFeeCents: 0, deliveryFeeCents: 1300 },
    { ...sample, deliveryMethod: 'delivery', deliveryPublicFeeCents: null, deliveryFeeCents: 1300 },
    { ...sample, trackingNumber: '00001234' },
  ]);
  assert.equal(book.cells.get('Q2').v, '0');
  assert.equal(book.text('Q3'), 'Por confirmar');
  assert.equal(book.text('Q4'), '');
  assert.equal(book.text('R4'), '00001234');
  assert.equal(book.cells.get('R4')['@_t'], 'inlineStr');
});
