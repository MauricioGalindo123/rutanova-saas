/** Recipient information only; the merchant remains responsible for sender documentation. */
export const recipientDocumentRules = {
  DNI: { label: 'DNI', pattern: '[0-9]{8}', maxLength: 8, inputMode: 'numeric' },
  CE: { label: 'Carné de extranjería', pattern: '[0-9]{9}', maxLength: 9, inputMode: 'numeric' },
  PASAPORTE: { label: 'Pasaporte', pattern: '[A-Za-z0-9]{6,12}', maxLength: 12, inputMode: 'text' },
} as const;
export type RecipientDocument = keyof typeof recipientDocumentRules;
export function allowedRecipientDocuments(carrier: string): RecipientDocument[] {
  // Shalom's public withdrawal instructions explicitly identify DNI. Do not infer other types.
  // Marvisur's official directory lists DNI, passport and foreign resident card.
  return carrier === 'shalom' ? ['DNI'] : carrier === 'marvisur' ? ['DNI', 'CE', 'PASAPORTE'] : [];
}
export function validBuyerWhatsApp(value: string): boolean {
  return /^9\d{8}$/.test(value);
}
export function validRecipientName(value: string): boolean {
  return value.trim().length >= 3 && value.trim().length <= 140 && /\p{L}/u.test(value);
}
export function recipientDocumentError(
  carrier: string,
  type?: string | null,
  number?: string | null,
): string | null {
  const allowed = allowedRecipientDocuments(carrier);
  if (!allowed.length) return null;
  if (!type || !number) return 'Completa el documento de identidad del destinatario.';
  if (!allowed.includes(type as RecipientDocument))
    return 'El documento no está habilitado para esta transportista.';
  const rule = recipientDocumentRules[type as RecipientDocument];
  return new RegExp('^(?:' + rule.pattern + ')$').test(number)
    ? null
    : type === 'DNI'
      ? 'El DNI debe tener exactamente 8 dígitos.'
      : type === 'CE'
        ? 'El carné de extranjería debe tener 9 dígitos.'
        : 'El pasaporte debe tener entre 6 y 12 letras o números.';
}
