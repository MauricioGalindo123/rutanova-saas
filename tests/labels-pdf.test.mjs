import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { PDFDocument, PDFName } from 'pdf-lib';
import QRCode from 'qrcode';

// Node executes the browser module's pure PDF functions. The date helper's Vite
// extensionless import is resolved here without changing browser configuration.
const source = await readFile(new URL('../src/lib/label-pdf.ts', import.meta.url), 'utf8');
const executable = stripTypeScriptTypes(source)
  .replace(
    "from '../../shared/fulfillment'",
    `from '${new URL('../shared/fulfillment.ts', import.meta.url).href}'`,
  )
  .replace("import('pdf-lib')", `import('${import.meta.resolve('pdf-lib')}')`);
const { shipmentLabelUrl, labelPdfLayout, createLabelsPdf, LABEL_PIXELS } = await import(
  'data:text/javascript;base64,' + Buffer.from(executable).toString('base64')
);

const path = '/seguimiento/' + 'a'.repeat(64);
test('QR enlaza al seguimiento del pedido mediante el token opaco solamente', () => {
  const result = new URL(
    shipmentLabelUrl('https://rutanova.example/form/demo?token=private', path),
  );
  assert.equal(result.origin, 'https://rutanova.example');
  assert.equal(result.pathname, path);
  assert.equal(result.search, '');
  assert.equal(result.hash, '');
  for (const unsafe of ['', 'id', path + '?phone=999222333', '//external.test' + path])
    assert.equal(shipmentLabelUrl('https://example.test', unsafe), null);
  assert.equal(shipmentLabelUrl('javascript:alert(1)', path), null);
  assert.equal(shipmentLabelUrl('https://user:password@example.test', path), null);
});

test('térmico y A4 contienen las etiquetas completas en el tamaño solicitado', () => {
  const mm = (points) => (points * 25.4) / 72;
  assert.deepEqual(LABEL_PIXELS, { width: 1181, height: 1772 });
  for (const format of ['thermal', 'landscape', 'a4']) {
    const page = labelPdfLayout(format);
    assert.ok(
      Math.abs(mm(page.width) - (format === 'thermal' ? 100 : format === 'landscape' ? 150 : 210)) <
        0.0001,
    );
    assert.ok(
      Math.abs(
        mm(page.height) - (format === 'thermal' ? 150 : format === 'landscape' ? 100 : 297),
      ) < 0.0001,
    );
    assert.equal(page.slots.length, format === 'a4' ? 4 : 1);
    for (const slot of page.slots) {
      assert.ok(slot.x >= 0 && slot.y >= 0);
      assert.ok(slot.x + slot.width <= page.width + 0.0001);
      assert.ok(slot.y + slot.height <= page.height + 0.0001);
      assert.ok(
        Math.abs(
          mm(slot.width) - (format === 'thermal' ? 100 : format === 'landscape' ? 150 : 90),
        ) < 0.0001,
      );
      assert.ok(
        Math.abs(
          mm(slot.height) - (format === 'thermal' ? 150 : format === 'landscape' ? 100 : 135),
        ) < 0.0001,
      );
    }
    for (let left = 0; left < page.slots.length; left++) {
      for (let right = left + 1; right < page.slots.length; right++) {
        const a = page.slots[left],
          b = page.slots[right];
        assert.ok(
          a.x + a.width <= b.x + 0.0001 ||
            b.x + b.width <= a.x + 0.0001 ||
            a.y + a.height <= b.y + 0.0001 ||
            b.y + b.height <= a.y + 0.0001,
        );
      }
    }
  }
  assert.throws(() => labelPdfLayout('unknown'));
});

test('PDF real pagina selecciones de 1, 4 y 5 pedidos sin perder etiquetas', async () => {
  const png = await QRCode.toDataURL(shipmentLabelUrl('https://rutanova.example', path), {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 300,
  });
  for (const count of [1, 4, 5]) {
    for (const format of ['thermal', 'landscape', 'a4']) {
      const labels = Array.from({ length: count }, (_, index) => ({
        id: 'synthetic-' + index,
        png,
        truncated: false,
      }));
      const bytes = await createLabelsPdf(labels, format);
      assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
      const pdf = await PDFDocument.load(bytes);
      assert.equal(pdf.getPageCount(), Math.ceil(count / (format === 'a4' ? 4 : 1)));
      let images = 0;
      for (const page of pdf.getPages()) {
        const layout = labelPdfLayout(format);
        assert.ok(Math.abs(page.getWidth() - layout.width) < 0.0001);
        assert.ok(Math.abs(page.getHeight() - layout.height) < 0.0001);
        images += page.node.Resources().lookup(PDFName.of('XObject')).keys().length;
      }
      assert.equal(images, count);
      assert.match(pdf.getSubject(), /No es una guía oficial/);
    }
  }
  await assert.rejects(createLabelsPdf([], 'a4'));
  await assert.rejects(
    createLabelsPdf(
      Array.from({ length: 101 }, () => ({ png })),
      'a4',
    ),
  );
});

test('etiquetas no leen importes y el logo se limita al endpoint autenticado del negocio', async () => {
  const component = await readFile(new URL('../src/LabelOutput.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source + component, /deliveryFeeCents|S\/\s*\{|Tarifa:/);
  assert.match(source, /fetch\('\/api\/logos\/' \+ encodeURIComponent\(tenant\.id\)/);
  assert.match(source, /credentials: 'include'/);
  assert.match(source, /redirect: 'error'/);
  assert.doesNotMatch(source, /fetch\(tenant\.logoUrl/);
});
