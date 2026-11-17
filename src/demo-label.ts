/** A fixed fictitious label: never accepts a real order, personal data or a private URL. */
export const DEMO_LABEL_REFERENCE = 'DEMO-RN-001';
export const DEMO_QR_CONTENT = 'RUTANOVA|DEMO|FICTICIO|DEMO-RN-001|SIN_VALIDEZ_LOGISTICA';

export async function createDemoQrPng(): Promise<string> {
  const { default: QRCode } = await import('qrcode');
  return QRCode.toDataURL(DEMO_QR_CONTENT, {
    errorCorrectionLevel: 'M',
    width: 360,
    margin: 4,
    color: { dark: '#111827', light: '#ffffff' },
  });
}

export async function createDemoLabelPdf(): Promise<Uint8Array> {
  const [{ PDFDocument, StandardFonts, rgb }, qrSource] = await Promise.all([
    import('pdf-lib'),
    createDemoQrPng(),
  ]);
  const pdf = await PDFDocument.create();
  pdf.setTitle('RutaNova - etiqueta ficticia de demostración');
  pdf.setAuthor('RutaNova');
  pdf.setSubject('SIMULACIÓN. No es una guía oficial ni acredita un envío.');
  pdf.setCreator('RutaNova - recorrido local');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([283.46, 425.2]); // 100 × 150 mm.
  const ink = rgb(17 / 255, 24 / 255, 39 / 255);
  const orange = rgb(249 / 255, 115 / 255, 22 / 255);
  const text = (value: string, y: number, size = 11, strong = false) =>
    page.drawText(value, { x: 19, y, size, font: strong ? bold : regular, color: ink });
  page.drawRectangle({ x: 0, y: 399, width: 283.46, height: 26.2, color: orange });
  text('RUTANOVA · EJEMPLO FICTICIO', 408, 10, true);
  text(DEMO_LABEL_REFERENCE, 375, 21, true);
  text('Destinatario DEMO', 350, 14, true);
  text('Teléfono ficticio: 000000000', 331);
  text('Método: Delivery propio (ejemplo)', 307);
  text('LIMA / LIMA / MIRAFLORES', 288, 10, true);
  text('DEMO - dirección ficticia 123', 269, 10);
  text('Fecha: por programar en el ejemplo', 250, 10);
  const qr = await pdf.embedPng(qrSource);
  page.drawImage(qr, { x: 86, y: 98, width: 111, height: 111 });
  text('El QR contiene sólo texto de demostración.', 78, 9);
  text('Sin enlace privado, rastreo ni datos reales.', 63, 9);
  text('SIMULACIÓN · SIN VALIDEZ LOGÍSTICA', 35, 10, true);
  text('No genera una guía oficial de transporte.', 20, 9);
  return pdf.save();
}
