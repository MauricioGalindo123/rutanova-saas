import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import { zipSync, strToU8, strFromU8 } from 'fflate';
import { readBoundedZip } from '../server/bounded-zip.ts';
import { readAgencyWorkbook } from '../server/excel-import.ts';
const MiB = 1024 * 1024;
const generic = /Excel inválido o demasiado grande al descomprimir/;
function archive(entries) {
  const local = [],
    central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name),
      data = Buffer.from(e.data ?? 'data'),
      method = e.method ?? 8,
      flags = e.flags ?? 0;
    const compressed = e.compressed ?? (method === 0 ? data : deflateRawSync(data));
    const checksum = e.crc ?? crc32(data),
      expanded = e.expanded ?? data.length;
    const extra = Buffer.from(e.extra ?? []),
      localExtra = Buffer.from(e.localExtra ?? extra),
      comment = Buffer.from(e.comment ?? []);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(e.version ?? 20, 4);
    header.writeUInt16LE(flags, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(e.localCrc ?? (flags & 8 ? 0 : checksum), 14);
    header.writeUInt32LE(e.localCompressed ?? (flags & 8 ? 0 : compressed.length), 18);
    header.writeUInt32LE(e.localExpanded ?? (flags & 8 ? 0 : expanded), 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(localExtra.length, 28);
    let descriptor = Buffer.alloc(0);
    if (flags & 8) {
      descriptor = Buffer.alloc(e.unsignedDescriptor ? 12 : 16);
      let p = 0;
      if (!e.unsignedDescriptor) {
        descriptor.writeUInt32LE(0x08074b50);
        p = 4;
      }
      descriptor.writeUInt32LE(checksum, p);
      descriptor.writeUInt32LE(compressed.length, p + 4);
      descriptor.writeUInt32LE(expanded, p + 8);
    }
    local.push(header, name, localExtra, compressed, descriptor);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(e.version ?? 20, 6);
    c.writeUInt16LE(flags, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(checksum, 16);
    c.writeUInt32LE(compressed.length, 20);
    c.writeUInt32LE(expanded, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30);
    c.writeUInt16LE(comment.length, 32);
    c.writeUInt32LE(e.attributes ?? 0, 38);
    c.writeUInt32LE(e.offset ?? offset, 42);
    central.push(c, name, extra, comment);
    offset +=
      header.length + name.length + localExtra.length + compressed.length + descriptor.length;
  }
  const cd = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, cd, end]));
}
function centralOffsets(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.length),
    e = data.length - 22,
    positions = [];
  let p = view.getUint32(e + 16, true);
  for (let i = 0; i < view.getUint16(e + 10, true); i++) {
    positions.push(p);
    p +=
      46 +
      view.getUint16(p + 28, true) +
      view.getUint16(p + 30, true) +
      view.getUint16(p + 32, true);
  }
  return positions;
}
function files({
  formula = false,
  doctype = false,
  external = false,
  macro = false,
  shared = false,
} = {}) {
  const workbook =
    '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Directorio" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const sheet = `${doctype ? '<!DOCTYPE worksheet [<!ENTITY blocked "bad">]>' : ''}<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>id</t></is></c><c r="B1" t="inlineStr"><is><t>name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>demo-id</t></is></c>${formula ? '<c r="B2"><f>HYPERLINK("https://example.invalid")</f><v>1</v></c>' : shared ? '<c r="B2" t="s"><v>0</v></c>' : '<c r="B2" t="inlineStr"><is><t>Agencia sintética Ñ &amp; Perú</t></is></c>'}</row></sheetData></worksheet>`;
  return {
    '[Content_Types].xml': `<Types>${macro ? 'macroEnabled' : ''}</Types>`,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"${external ? ' TargetMode="External"' : ''}/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheet,
    ...(shared
      ? { 'xl/sharedStrings.xml': '<sst><si><t>Agencia sintética Ñ &amp; Perú</t></si></sst>' }
      : {}),
  };
}
function workbook(opts = {}, method = 8) {
  return archive(Object.entries(files(opts)).map(([name, data]) => ({ name, data, method })));
}
function denied(data) {
  assert.throws(() => readAgencyWorkbook(data), generic);
}

test('XLSX clásico legítimo STORE/DEFLATE y UTF8 mantiene la importación síncrona', () => {
  for (const method of [0, 8])
    assert.deepEqual(readAgencyWorkbook(workbook({}, method)), [
      ['id', 'name'],
      ['demo-id', 'Agencia sintética Ñ & Perú'],
    ]);
  const actual = zipSync(
    Object.fromEntries(Object.entries(files({ shared: true })).map(([n, v]) => [n, strToU8(v)])),
  );
  assert.deepEqual(readAgencyWorkbook(actual), [
    ['id', 'name'],
    ['demo-id', 'Agencia sintética Ñ & Perú'],
  ]);
});
test('descriptores de datos ZIP clásicos con y sin firma se validan contra el central', () => {
  for (const unsignedDescriptor of [false, true]) {
    const bytes = archive(
      Object.entries(files()).map(([name, data]) => ({ name, data, flags: 8, unsignedDescriptor })),
    );
    assert.deepEqual(readAgencyWorkbook(bytes), [
      ['id', 'name'],
      ['demo-id', 'Agencia sintética Ñ & Perú'],
    ]);
  }
});
test('STORE no puede mentir sobre tamaño aunque las dos cabeceras coincidan', () => {
  denied(
    archive([
      { name: 'xl/workbook.xml', data: '123456789', method: 0, expanded: 0, localExpanded: 0 },
    ]),
  );
});
test('offset reutilizado y rangos locales superpuestos se rechazan antes de extraer', () => {
  denied(
    archive([
      { name: 'one.xml', data: 'one', method: 0 },
      { name: 'two.xml', data: 'two', method: 0, offset: 0 },
    ]),
  );
  const overlap = archive([
    { name: 'one.xml', data: '01234567890123456789', method: 0 },
    { name: 'two.xml', data: 'two', method: 0 },
  ]);
  const view = new DataView(overlap.buffer);
  const positions = centralOffsets(overlap);
  view.setUint32(positions[1] + 42, 35, true);
  denied(overlap);
});
test('CRC real se comprueba también cuando local y central anuncian el mismo CRC falso', () => {
  for (const method of [0, 8])
    denied(
      archive([
        { name: 'xl/workbook.xml', data: 'bytes distintos del CRC', method, crc: 0, localCrc: 0 },
      ]),
    );
});
test('tamaños DEFLATE falsos bajos se detienen por bytes realmente emitidos', () => {
  for (const expanded of [0, 1, 5])
    denied(
      archive([
        {
          name: 'xl/workbook.xml',
          data: 'salida real mayor que la declarada',
          expanded,
          localExpanded: expanded,
        },
      ]),
    );
});
test('salida real superior a2MiB se rechaza con archivo comprimido pequeño sin usar originalSize como asignación', () => {
  const raw = Buffer.alloc(2 * MiB + 1, 65);
  const compressed = archive([
    { name: 'xl/workbook.xml', data: raw, expanded: 2 * MiB, localExpanded: 2 * MiB },
  ]);
  assert.ok(compressed.length < 5000);
  denied(compressed);
});
test('límites de120 entradas y8MiB globales se validan antes de cualquier XML', () => {
  denied(archive(Array.from({ length: 121 }, (_, i) => ({ name: `part${i}.xml`, data: 'x' }))));
  denied(
    archive(
      Array.from({ length: 5 }, (_, i) => ({
        name: `part${i}.xml`,
        data: 'x',
        expanded: i < 4 ? 2 * MiB : 1,
        localExpanded: i < 4 ? 2 * MiB : 1,
      })),
    ),
  );
});
test('nombres duplicados, aliases de mayúsculas, rutas, prefijos archivo-directorio y enlaces no se admiten', () => {
  for (const names of [
    ['a.xml', 'a.xml'],
    ['xl/workbook.xml', 'XL/WORKBOOK.XML'],
    ['../a.xml'],
    ['xl/../a.xml'],
    ['xl//a.xml'],
    ['/a.xml'],
    ['xl\\a.xml'],
    ['xl/%2e%2e/a.xml'],
    ['xl', 'xl/workbook.xml'],
    ['xl/./a.xml'],
  ])
    denied(archive(names.map((name) => ({ name, data: 'x', method: 0 }))));
  denied(archive([{ name: 'link.xml', data: 'target', attributes: 0xa1ff0000 }]));
});
test('cabeceras local/central deben coincidir en método, flags, CRC, nombre y tamaño', () => {
  for (const change of ['method', 'flags', 'crc', 'size', 'name']) {
    const bytes = archive([{ name: 'entry.xml', data: 'test', method: 0 }]);
    const view = new DataView(bytes.buffer);
    if (change === 'method') view.setUint16(8, 8, true);
    if (change === 'flags') view.setUint16(6, 8, true);
    if (change === 'crc') view.setUint32(14, 0, true);
    if (change === 'size') view.setUint32(22, 3, true);
    if (change === 'name') bytes[30] = 88;
    denied(bytes);
  }
});
test('ZIP64, encriptación, multidisco, extras ambiguos y truncamientos no se admiten', () => {
  for (const entry of [
    { flags: 1 },
    { flags: 64 },
    { method: 99 },
    { version: 45 },
    { extra: [1, 0, 0, 0] },
    { extra: [0x75, 0x70, 0, 0] },
    { extra: [0x01, 0x99, 0, 0] },
  ])
    denied(archive([{ name: 'entry.xml', data: 'test', ...entry }]));
  const split = archive([{ name: 'entry.xml', data: 'test' }]);
  new DataView(split.buffer).setUint16(split.length - 18, 1, true);
  denied(split);
  const bytes = workbook();
  denied(bytes.subarray(0, bytes.length - 1));
  const stream = deflateRawSync(Buffer.from('abcdefghijklmnop'.repeat(40)));
  denied(
    archive([
      {
        name: 'entry.xml',
        data: 'abcdefghijklmnop'.repeat(40),
        compressed: stream.subarray(0, stream.length - 4),
      },
    ]),
  );
});
test('archivo completo se verifica antes de analizar fórmulas o XML de partes seleccionadas', () => {
  const entries = Object.entries(files({ formula: true })).map(([name, data]) => ({ name, data }));
  entries.push({ name: 'ignored.txt', data: 'CRC incorrecto', crc: 0, localCrc: 0 });
  denied(archive(entries));
});
test('macros, DOCTYPE, entidades, fórmulas y relaciones externas conservan rechazos anteriores', () => {
  assert.throws(() => readAgencyWorkbook(workbook({ formula: true })), /No se admiten fórmulas/);
  assert.throws(() => readAgencyWorkbook(workbook({ doctype: true })), /No se admiten entidades/);
  assert.throws(
    () => readAgencyWorkbook(workbook({ external: true })),
    /No se admiten relaciones externas/,
  );
  assert.throws(() => readAgencyWorkbook(workbook({ macro: true })), /No se admiten macros/);
  denied(archive([{ name: 'xl/vbaProject.bin', data: 'not executable', method: 0 }]));
});
test('entradas no XML se verifican sin exponerlas al parser ni devolverlas como archivos', () => {
  const entries = Object.entries(files()).map(([name, data]) => ({ name, data }));
  entries.push({ name: 'docProps/thumbnail.jpg', data: 'fictitious image' });
  const extracted = readBoundedZip(archive(entries));
  assert.equal(extracted['docProps/thumbnail.jpg'], undefined);
  assert.equal(strFromU8(extracted['xl/workbook.xml']), files()['xl/workbook.xml']);
});
