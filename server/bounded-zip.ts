import { Inflate } from 'fflate';

const MAX_INPUT = 2 * 1024 * 1024;
const MAX_ENTRY = 2 * 1024 * 1024;
const MAX_TOTAL = 8 * 1024 * 1024;
const MAX_ENTRIES = 120;
// Even a high-ratio DEFLATE chunk can emit only a small bounded burst before ondata checks.
const COMPRESSED_CHUNK = 64;
interface Entry {
  name: string;
  canonical: string;
  directory: boolean;
  method: number;
  flags: number;
  version: number;
  compressed: number;
  expanded: number;
  crc: number;
  local: number;
  data: number;
  end: number;
  nameBytes: Uint8Array;
}
function invalid(): never {
  throw new Error('BOUNDED_ZIP_INVALID');
}
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let value = n;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  crcTable[n] = value >>> 0;
}
const crcUpdate = (crc: number, data: Uint8Array) => {
  for (let n = 0; n < data.length; n++) crc = crcTable[(crc ^ data[n]) & 255] ^ (crc >>> 8);
  return crc >>> 0;
};

/** Strict classic ZIP container validation plus bounded actual-output extraction.
 * ZIP64/encryption/ambiguous paths are intentionally outside the simple XLSX import contract.
 * Inflate's public API validates decoding and final pushes, but does not expose consumed bits;
 * opaque trailing bytes inside a declared DEFLATE segment cannot be separately identified.
 * They are never interpreted, and the input/actual output/CRC/size limits still apply.
 */
export function readBoundedZip(bytes: Uint8Array): Record<string, Uint8Array> {
  if (!bytes.length || bytes.length > MAX_INPUT) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const within = (offset: number, size: number, end = bytes.length) => {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      offset + size > end
    )
      invalid();
  };
  const u16 = (offset: number) => {
    within(offset, 2);
    return view.getUint16(offset, true);
  };
  const u32 = (offset: number) => {
    within(offset, 4);
    return view.getUint32(offset, true);
  };
  function extras(offset: number, size: number) {
    within(offset, size);
    const end = offset + size;
    while (offset < end) {
      within(offset, 4, end);
      const tag = u16(offset),
        length = u16(offset + 2);
      within(offset + 4, length, end);
      if ([0x0001, 0x7075, 0x0017, 0x9901].includes(tag)) invalid();
      offset += 4 + length;
    }
    if (offset !== end) invalid();
  }
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
    if (u32(offset) === 0x06054b50 && offset + 22 + u16(offset + 20) === bytes.length) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0 || u16(eocd + 4) !== 0 || u16(eocd + 6) !== 0) invalid();
  const count = u16(eocd + 10),
    centralSize = u32(eocd + 12),
    central = u32(eocd + 16);
  if (
    !count ||
    count > MAX_ENTRIES ||
    u16(eocd + 8) !== count ||
    centralSize === 0xffffffff ||
    central === 0xffffffff ||
    central + centralSize !== eocd ||
    centralSize < count * 46
  )
    invalid();
  within(central, centralSize, eocd);
  let cursor = central,
    declaredTotal = 0;
  const names = new Map<string, boolean>(),
    offsets = new Set<number>(),
    entries: Entry[] = [];
  for (let n = 0; n < count; n++) {
    within(cursor, 46, eocd);
    if (u32(cursor) !== 0x02014b50) invalid();
    const version = u16(cursor + 6),
      flags = u16(cursor + 8),
      method = u16(cursor + 10),
      crc = u32(cursor + 16),
      compressed = u32(cursor + 20),
      expanded = u32(cursor + 24),
      nameLength = u16(cursor + 28),
      extraLength = u16(cursor + 30),
      commentLength = u16(cursor + 32),
      local = u32(cursor + 42),
      attributes = u32(cursor + 38);
    if (
      version < 10 ||
      version > 20 ||
      (flags & ~0x080e) !== 0 ||
      ![0, 8].includes(method) ||
      u16(cursor + 34) !== 0 ||
      compressed === 0xffffffff ||
      expanded > MAX_ENTRY ||
      local === 0xffffffff ||
      nameLength < 1 ||
      nameLength > 1024 ||
      (method === 0 && (compressed !== expanded || (flags & 6) !== 0)) ||
      (method === 8 && compressed < 2)
    )
      invalid();
    within(cursor + 46, nameLength + extraLength + commentLength, eocd);
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
    if (nameBytes.some((v) => v < 32 || v > 126)) invalid();
    const name = String.fromCharCode(...nameBytes),
      directory = name.endsWith('/'),
      canonical = (directory ? name.slice(0, -1) : name).toLowerCase();
    if (
      !/^[A-Za-z0-9_\[\]./-]+$/.test(name) ||
      name.includes('..') ||
      name.startsWith('/') ||
      name.includes('//') ||
      name.split('/').some((p) => p === '.') ||
      !canonical ||
      /vbaProject|\.bin$/i.test(name) ||
      names.has(canonical) ||
      offsets.has(local)
    )
      invalid();
    const unixType = (attributes >>> 16) & 0xf000;
    if (
      (unixType !== 0 && unixType !== 0x8000 && unixType !== 0x4000) ||
      (unixType === 0x4000 && !directory) ||
      ((attributes & 16) !== 0 && !directory) ||
      (directory && (expanded !== 0 || compressed !== 0 || method !== 0))
    )
      invalid();
    extras(cursor + 46 + nameLength, extraLength);
    declaredTotal += expanded;
    if (declaredTotal > MAX_TOTAL) invalid();
    names.set(canonical, directory);
    offsets.add(local);
    entries.push({
      name,
      canonical,
      directory,
      method,
      flags,
      version,
      compressed,
      expanded,
      crc,
      local,
      data: 0,
      end: 0,
      nameBytes,
    });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor !== eocd) invalid();
  for (const entry of entries) {
    const segments = entry.canonical.split('/');
    for (let i = 1; i < segments.length; i++) {
      const parent = segments.slice(0, i).join('/');
      if (names.has(parent) && names.get(parent) === false) invalid();
    }
    within(entry.local, 30, central);
    if (
      u32(entry.local) !== 0x04034b50 ||
      u16(entry.local + 4) !== entry.version ||
      u16(entry.local + 6) !== entry.flags ||
      u16(entry.local + 8) !== entry.method
    )
      invalid();
    const crc = u32(entry.local + 14),
      compressed = u32(entry.local + 18),
      expanded = u32(entry.local + 22),
      nameLength = u16(entry.local + 26),
      extraLength = u16(entry.local + 28);
    if (nameLength !== entry.nameBytes.length) invalid();
    within(entry.local + 30, nameLength + extraLength, central);
    const name = bytes.subarray(entry.local + 30, entry.local + 30 + nameLength);
    if (name.some((v, index) => v !== entry.nameBytes[index])) invalid();
    extras(entry.local + 30 + nameLength, extraLength);
    if (entry.flags & 8) {
      if (
        (crc !== 0 && crc !== entry.crc) ||
        (compressed !== 0 && compressed !== entry.compressed) ||
        (expanded !== 0 && expanded !== entry.expanded)
      )
        invalid();
    } else if (crc !== entry.crc || compressed !== entry.compressed || expanded !== entry.expanded)
      invalid();
    entry.data = entry.local + 30 + nameLength + extraLength;
    within(entry.data, entry.compressed, central);
    entry.end = entry.data + entry.compressed;
    if (entry.flags & 8) {
      const start = entry.end;
      let descriptor = 0;
      if (
        start + 16 <= central &&
        u32(start) === 0x08074b50 &&
        u32(start + 4) === entry.crc &&
        u32(start + 8) === entry.compressed &&
        u32(start + 12) === entry.expanded
      )
        descriptor = 16;
      else if (
        start + 12 <= central &&
        u32(start) === entry.crc &&
        u32(start + 4) === entry.compressed &&
        u32(start + 8) === entry.expanded
      )
        descriptor = 12;
      if (!descriptor) invalid();
      entry.end += descriptor;
    }
  }
  let next = 0;
  for (const entry of [...entries].sort((a, b) => a.local - b.local)) {
    if (entry.local !== next) invalid();
    next = entry.end;
  }
  if (next !== central) invalid();
  const files: Record<string, Uint8Array> = Object.create(null);
  let total = 0;
  for (const entry of entries) {
    let actual = 0,
      crc = 0xffffffff,
      finished = false;
    const selected =
        !entry.directory && (entry.name.endsWith('.xml') || entry.name.endsWith('.rels')),
      chunks: Uint8Array[] = [];
    const receive = (data: Uint8Array, final: boolean) => {
      actual += data.length;
      total += data.length;
      if (actual > MAX_ENTRY || actual > entry.expanded || total > MAX_TOTAL) invalid();
      crc = crcUpdate(crc, data);
      if (selected && data.length) chunks.push(data.slice());
      if (final) finished = true;
    };
    if (entry.method === 0) {
      for (let offset = entry.data; offset < entry.end; offset += COMPRESSED_CHUNK) {
        const end = Math.min(offset + COMPRESSED_CHUNK, entry.data + entry.compressed);
        if (end <= offset) break;
        receive(bytes.subarray(offset, end), end === entry.data + entry.compressed);
      }
      if (!entry.compressed) receive(new Uint8Array(), true);
    } else {
      const inflater = new Inflate(receive);
      for (let offset = 0; offset < entry.compressed; offset += COMPRESSED_CHUNK) {
        const end = Math.min(offset + COMPRESSED_CHUNK, entry.compressed);
        inflater.push(
          bytes.subarray(entry.data + offset, entry.data + end),
          end === entry.compressed,
        );
      }
    }
    if (!finished || actual !== entry.expanded || (crc ^ 0xffffffff) >>> 0 !== entry.crc) invalid();
    if (selected) {
      const output = new Uint8Array(actual);
      let offset = 0;
      for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
      }
      files[entry.name] = output;
    }
  }
  return files;
}
