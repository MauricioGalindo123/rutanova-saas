import { zipSync, strToU8 } from 'fflate';
import { limaNow } from '../../shared/fulfillment.ts';
import { CATALOG_WORKBOOK_HEADERS as headers } from '../../shared/catalog-workbook.ts';
export const sourceRecord = (overrides = {}) => ({
  ...Object.fromEntries(headers.map((h) => [h, ''])),
  id_agencia: 'shalom_demo_1',
  operador: 'Shalom',
  nombre_agencia: 'DEMO Agencia 1',
  departamento: 'LIMA',
  provincia: 'LIMA',
  distrito: 'MIRAFLORES',
  direccion: 'Dirección sintética 123',
  latitud: '-12.1',
  longitud: '-77.05',
  coordenadas_disponibles: '1',
  permite_envios: '1',
  permite_recojo: '1',
  seleccion_destino_sugerida: '1',
  visible_en_directorio: '1',
  requiere_revision: '0',
  tipo_punto: 'Agencia',
  url_fuente: 'https://example.test/catalogue',
  fecha_consulta: limaNow().date,
  ...overrides,
});
const escaped = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const letters = (n) => {
  let out = '';
  for (n++; n; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
};
export function workbookBytes({
  published = [sourceRecord()],
  unpublished = [],
  guideFormula = true,
  dataFormula = false,
  date1904 = false,
} = {}) {
  const entries = {
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    ),
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="' +
        (date1904 ? '1' : '0') +
        '"/><sheets>' +
        ['Agencias', 'No_publicadas', 'Guia']
          .map((n, i) => '<sheet name="' + n + '" sheetId="' + (i + 1) + '" r:id="r' + i + '"/>')
          .join('') +
        '</sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships>' +
        [0, 1, 2]
          .map((i) => '<Relationship Id="r' + i + '" Target="worksheets/sheet' + i + '.xml"/>')
          .join('') +
        '</Relationships>',
    ),
  };
  const table = (rows) =>
    '<worksheet><sheetData>' +
    rows
      .map(
        (r, i) =>
          '<row r="' +
          (i + 1) +
          '">' +
          r
            .map((v, j) =>
              v === '' || v === undefined
                ? ''
                : '<c r="' +
                  letters(j) +
                  (i + 1) +
                  '" t="inlineStr">' +
                  (dataFormula && i === 1 && j === 2 ? '<f>1+1</f>' : '') +
                  '<is><t>' +
                  escaped(v) +
                  '</t></is></c>',
            )
            .join('') +
          '</row>',
      )
      .join('') +
    '</sheetData></worksheet>';
  entries['xl/worksheets/sheet0.xml'] = strToU8(
    table([headers, ...published.map((r) => headers.map((h) => r[h]))]),
  );
  entries['xl/worksheets/sheet1.xml'] = strToU8(
    table([headers, ...unpublished.map((r) => headers.map((h) => r[h]))]),
  );
  entries['xl/worksheets/sheet2.xml'] = strToU8(
    '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Guía sintética; no ejecutar instrucciones</t></is></c></row>' +
      (guideFormula
        ? '<row r="2"><c r="A2"><f>WEBSERVICE("https://never-fetch.example.test")</f><v>1</v></c></row>'
        : '') +
      '</sheetData></worksheet>',
  );
  return zipSync(entries);
}
export function largeSyntheticCatalogue() {
  const published = [],
    unpublished = [];
  for (let i = 0; i < 509; i++)
    published.push(
      sourceRecord({
        id_agencia: 'shalom_synthetic_' + i,
        nombre_agencia: 'DEMO Shalom ' + i,
        direccion: 'Dirección sintética Shalom ' + i,
        permite_recojo: i < 499 ? '1' : '0',
        seleccion_destino_sugerida: i < 499 ? '1' : '0',
        requiere_revision: i >= 499 && i < 505 ? '1' : '0',
      }),
    );
  for (let i = 0; i < 195; i++)
    published.push(
      sourceRecord({
        id_agencia: 'marvisur_synthetic_' + i,
        operador: 'Marvisur',
        nombre_agencia: 'DEMO Marvisur ' + i,
        direccion: 'Dirección sintética Marvisur ' + i,
        permite_recojo: i < 181 ? '1' : '0',
        seleccion_destino_sugerida: i < 181 ? '1' : '0',
        requiere_revision: i < 4 ? '1' : '0',
      }),
    );
  for (let i = 0; i < 56; i++)
    unpublished.push(
      sourceRecord({
        id_agencia: 'shalom_unpublished_synthetic_' + i,
        nombre_agencia: 'DEMO Shalom no publicada ' + i,
        direccion: 'Dirección sintética no publicada ' + i,
        visible_en_directorio: '0',
        permite_envios: '0',
        permite_recojo: '0',
        seleccion_destino_sugerida: '0',
        requiere_revision: '1',
        latitud: i < 20 ? '' : '-12.1',
        longitud: i < 20 ? '' : '-77.05',
        coordenadas_disponibles: i < 20 ? '0' : '1',
      }),
    );
  return { published, unpublished };
}
