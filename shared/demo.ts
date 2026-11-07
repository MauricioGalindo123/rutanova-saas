import { defaultFulfillment, type PublicFulfillmentSettings } from './fulfillment.ts';
export const DEMO_SLUG = 'rutanova-demo';
export const DEMO_ZONE = {
  id: 'demo-miraflores',
  department: 'LIMA',
  province: 'LIMA',
  district: 'MIRAFLORES',
} as const;
export const DEMO_PROFILES = [
  {
    id: 'demo-a',
    recipientName: 'Destinatario DEMO A',
    phone: '000000000',
    deliveryAddress: 'DEMO — dirección ficticia 123',
    deliveryReference: 'DEMO — referencia ficticia',
  },
  {
    id: 'demo-b',
    recipientName: 'Destinatario DEMO B',
    phone: '000000000',
    deliveryAddress: 'DEMO — dirección ficticia 456',
    deliveryReference: 'DEMO — referencia ficticia',
  },
] as const;
export type DemoProfile = (typeof DEMO_PROFILES)[number];
export function demoFulfillment(): PublicFulfillmentSettings {
  const f = defaultFulfillment();
  return {
    ...f,
    dispatchSchedule: { ...f.dispatchSchedule, timeZone: 'America/Lima' },
    delivery: {
      enabled: true,
      zones: [{ ...DEMO_ZONE }],
      schedule: { ...f.delivery.schedule, timeZone: 'America/Lima' },
    },
  };
}
