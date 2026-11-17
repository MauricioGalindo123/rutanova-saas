import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

// Offline geographic extraction only. Never executes formulas, VBA or external relationships.
const args = process.argv.slice(2);
assert.equal(args.length, 2, 'USE_FILE_ARGUMENT_ONLY');
assert.equal(args[0], '--file');
const bytes = readFileSync(resolve(args[1]));
const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(
  sourceSha256,
  '9ebf248eb8950bcbe6a11e95f01af8998cef3d644d5ac32f539af45f1d0564bc',
  'OFFICIAL_SOURCE_SNAPSHOT_CHANGED',
);
assert.ok(bytes.length < 2 * 1024 * 1024);
let expanded = 0;
const files = unzipSync(bytes, {
  filter: (file) => {
    if (!['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'].includes(file.name)) return false;
    expanded += file.originalSize;
    assert.ok(
      file.originalSize <= 8 * 1024 * 1024 && expanded <= 16 * 1024 * 1024,
      'SOURCE_XML_TOO_LARGE',
    );
    return true;
  },
});
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
});
const array = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);
function text(value) {
  if (value == null) return '';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return value.map(text).join('');
  return text(value.t ?? value.r ?? value['#text']);
}
function xml(path) {
  assert.ok(files[path]);
  const content = Buffer.from(files[path]).toString('utf8');
  assert.ok(!/<!DOCTYPE|<!ENTITY/i.test(content));
  assert.equal(XMLValidator.validate(content), true);
  return parser.parse(content);
}
const strings = array(xml('xl/sharedStrings.xml').sst?.si).map(text);
const rows = array(xml('xl/worksheets/sheet1.xml').worksheet?.sheetData?.row);
const normalized = (value) =>
  value
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/\s+\d+\/$/u, '')
    .toLocaleUpperCase('es-PE');
function geography(row) {
  const result = ['', '', '', ''];
  for (const cell of array(row.c)) {
    const match = /^([A-D])\d+$/.exec(String(cell['@_r']));
    if (!match) continue;
    assert.ok(!('f' in cell), 'GEOGRAPHIC_FORMULA_REJECTED');
    let value;
    if (cell['@_t'] === 's') {
      const index = Number(text(cell.v));
      assert.ok(Number.isInteger(index) && index >= 0 && index < strings.length);
      value = strings[index];
    } else if (cell['@_t'] === 'inlineStr') value = text(cell.is);
    else value = text(cell.v);
    result[match[1].charCodeAt(0) - 65] = normalized(value);
  }
  return result;
}
assert.ok(
  rows.some(
    (row) =>
      JSON.stringify(geography(row)) ===
      JSON.stringify(['UBIGEO', 'DEPARTAMENTO', 'PROVINCIA', 'DISTRITO']),
  ),
  'OFFICIAL_HEADERS_CHANGED',
);
const departments = new Map(),
  provinces = new Map(),
  districts = new Map();
function unique(map, code, value) {
  const previous = map.get(code);
  if (previous) assert.deepEqual(previous, value, 'CONFLICTING_OFFICIAL_CODE');
  else map.set(code, value);
}
for (const row of rows) {
  const [code, department, province, name] = geography(row);
  if (!/^\d{6}$/.test(code)) continue;
  assert.ok(department && province && name && code.slice(0, 2) >= '01' && code.slice(0, 2) <= '25');
  assert.ok(!districts.has(code), 'DUPLICATE_OFFICIAL_DISTRICT');
  unique(departments, code.slice(0, 2), { code: code.slice(0, 2), name: department });
  unique(provinces, code.slice(0, 4), {
    code: code.slice(0, 4),
    departmentCode: code.slice(0, 2),
    name: province,
  });
  districts.set(code, { code, provinceCode: code.slice(0, 4), name });
}
const sorted = (map) => [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
assert.equal(departments.size, 25);
assert.equal(provinces.size, 196);
assert.ok(districts.size >= 1892 && districts.size <= 2000);
assert.equal([...districts.keys()].filter((code) => code.startsWith('1501')).length, 43);
assert.equal([...districts.keys()].filter((code) => code.startsWith('0701')).length, 7);
const result = {
  source: {
    publisher: 'Instituto Nacional de Estadística e Informática (INEI)',
    version: '2026-11-04',
    consultedOn: '2026-11-16',
    pageUrl:
      'https://www.gob.pe/institucion/inei/informes-publicaciones/3908763-directorio-nacional-de-municipalidades-provinciales-y-distritales-marzo-2026',
    downloadUrl:
      'https://cdn.www.gob.pe/uploads/document/file/4147047/3908763-directorio-nacional-de-municipalidades-provinciales-y-distritales-noviembre-2026.xlsx?v=1793999197',
    sourceSha256,
    scope:
      'Only official ubigeo and geographic names; no authority names, contact details or addresses',
  },
  departments: sorted(departments),
  provinces: sorted(provinces),
  districts: sorted(districts),
};
const output = resolve(import.meta.dirname, '../shared/peru-ubigeo-data.json');
writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    output,
    departments: departments.size,
    provinces: provinces.size,
    districts: districts.size,
    lima43: true,
    callao7: true,
    sourceSha256,
    geographicDataOnly: true,
    externalRequests: 0,
  }),
);
