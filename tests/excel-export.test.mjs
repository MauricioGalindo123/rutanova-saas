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
  assert.equal(sheet.dimension['@_ref'], 'A1:N2');
  assert.equal(sheet.autoFilter['@_ref'], 'A1:N2');
  assert.equal(sheet.sheetViews.sheetView.pane['@_state'], 'frozen');
  assert.equal(text('A1'), 'Pedido');
  assert.equal(text('C2'), sample.recipientName);
  assert.equal(text('M2'), 'En preparación');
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
  assert.equal(book.text('H2'), 'Delivery propio');
  assert.equal(book.text('I2'), 'Delivery propio');
  assert.equal(book.text('K2'), 'Dirección ficticia 123');
  assert.equal(book.text('L2'), 'Referencia sintética');
});

test('exportar cero registros genera un libro válido con las cabeceras', () => {
  const book = inspect([]);
  assert.equal(book.sheet.dimension['@_ref'], 'A1:N1');
  assert.equal(book.text('N1'), 'Observaciones');
  assert.equal(book.cells.size, 14);
});
