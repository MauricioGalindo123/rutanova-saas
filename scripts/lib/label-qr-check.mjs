import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import ECLevel from 'qrcode/lib/core/error-correction-level.js';
import EC from 'qrcode/lib/core/error-correction-code.js';
import Format from 'qrcode/lib/core/format-info.js';
import Mask from 'qrcode/lib/core/mask-pattern.js';
import Utils from 'qrcode/lib/core/utils.js';

// Decode an undistorted, cropped QR from the rasterized label. This reader checks
// the rendered modules and does not use the expected URL or another encoded image.
export function readLabelQr(pixels, width) {
  const dark = (x, y) => pixels[(y * width + x) * 4] < 128;
  const quiet = [...Array(width).keys()].find((i) => dark(i, i));
  assert.ok(quiet > 0, 'QR sin margen silencioso o sin módulos');
  const version = Math.round(((4 * width) / quiet - 25) / 4);
  assert.ok(version >= 1 && version <= 40);
  const size = 17 + version * 4;
  const coordinate = (n) => Math.floor(((n + 4.5) * width) / (size + 8));
  const bit = (row, col) => Number(dark(coordinate(col), coordinate(row)));
  let format = 0;
  for (let i = 0; i < 15; i++) {
    const row = i < 6 ? i : i < 8 ? i + 1 : size - 15 + i;
    format |= bit(row, 8) << i;
  }
  const mask = [...Array(8).keys()].find((i) => Format.getEncodedBits(ECLevel.M, i) === format);
  assert.notEqual(mask, undefined, 'Formato QR visible y válido');
  const matrix = QRCode.create('X', {
    version,
    errorCorrectionLevel: 'M',
    maskPattern: mask,
  }).modules;
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++)
      matrix.set(row, col, bit(row, col), matrix.isReserved(row, col));
  Mask.applyMask(mask, matrix);
  const bits = [];
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const row = up ? size - 1 - i : i;
      for (const x of [col, col - 1]) if (!matrix.isReserved(row, x)) bits.push(matrix.get(row, x));
    }
    up = !up;
  }
  const total = Utils.getSymbolTotalCodewords(version);
  const ec = EC.getTotalCodewordsCount(version, ECLevel.M);
  const blocksCount = EC.getBlocksCount(version, ECLevel.M);
  const dataLength = total - ec;
  const shorter = Math.floor(dataLength / blocksCount);
  const blocks = Array.from({ length: blocksCount }, (_, index) =>
    Array(shorter + (index >= blocksCount - (dataLength % blocksCount) ? 1 : 0)).fill(0),
  );
  let codeIndex = 0;
  const ints = (values) => values.reduce((acc, value) => acc * 2 + value, 0);
  for (let i = 0; i <= shorter; i++) {
    for (const block of blocks) {
      if (i >= block.length) continue;
      block[i] = ints(bits.slice(codeIndex * 8, ++codeIndex * 8));
    }
  }
  const data = blocks
    .flat()
    .flatMap((byte) => [...Array(8).keys()].map((b) => (byte >> (7 - b)) & 1));
  assert.equal(ints(data.slice(0, 4)), 4, 'El QR contiene un segmento de URL en bytes');
  const countSize = version < 10 ? 8 : 16;
  const count = ints(data.slice(4, 4 + countSize));
  const decoded = Array.from({ length: count }, (_, i) => {
    const offset = 4 + countSize + i * 8;
    return ints(data.slice(offset, offset + 8));
  });
  return new TextDecoder().decode(Uint8Array.from(decoded));
}
