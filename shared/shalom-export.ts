import { z } from 'zod';

export const shalomColumns = [
  ['documentNumber', 'DESTINATARIO (DOC)', 25],
  ['phone', 'TELF. DESTINATARIO', 24],
  ['contactDocument', 'CONTACTO (DOC)', 23],
  ['contactPhone', 'TELF. CONTACTO', 23],
  ['grr', 'NRO GRR', 22],
  ['origin', 'ORIGEN', 28],
  ['destination', 'DESTINO', 28],
  ['goods', 'MERCADERIA', 30],
  ['height', 'ALTO', 12],
  ['width', 'ANCHO', 12],
  ['length', 'LARGO', 12],
  ['weight', 'PESO', 12],
  ['quantity', 'CANTIDAD', 14],
  ['declaration', 'DECLARACION JURADA', 25],
] as const;

const value = z.string().trim().max(160);
export const shalomDefaultsSchema = z
  .object({
    contactDocument: value,
    contactPhone: value,
    origin: value,
    goods: value,
    height: value,
    width: value,
    length: value,
    weight: value,
    quantity: value,
    declaration: value,
  })
  .partial()
  .strict();
export const shalomInputSchema = shalomDefaultsSchema
  .extend({ grr: value, destination: value })
  .partial()
  .strict();
export type ShalomDefaults = z.infer<typeof shalomDefaultsSchema>;
export type ShalomInput = z.infer<typeof shalomInputSchema>;

export function resolveShalomRow(
  row: Record<string, unknown>,
  defaults: ShalomDefaults,
  changes: ShalomInput,
) {
  const document = row.documentNumber;
  const phone = String(row.phone || '');
  const values: Record<string, unknown> = {
    destination: row.agencyName,
    ...defaults,
    ...changes,
    documentNumber: document,
    phone,
  };
  const required = new Set([
    'documentNumber',
    'phone',
    'destination',
    'height',
    'width',
    'length',
    'weight',
    'quantity',
  ]);
  const missing: string[] = [];
  for (const [key, heading] of shalomColumns) {
    const raw = values[key];
    if (typeof raw !== 'string' || !raw.trim()) {
      if (required.has(key)) missing.push(heading);
    } else if ((key === 'phone' || key === 'contactPhone') && !/^(?:\+?51)?9\d{8}$/.test(raw)) {
      missing.push(heading);
    } else if (['height', 'width', 'length', 'weight', 'quantity'].includes(key)) {
      const number = Number(raw.replace(',', '.'));
      if (
        !/^\d+(?:[.,]\d+)?$/.test(raw) ||
        !Number.isFinite(number) ||
        number <= 0 ||
        (key === 'quantity' && !Number.isSafeInteger(number))
      ) {
        missing.push(heading);
      } else {
        values[key] = key === 'quantity' ? String(number) : number;
      }
    }
  }
  return { values, missing };
}
