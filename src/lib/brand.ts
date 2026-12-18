import { PRO_COMMERCIAL_PRICE } from '../../shared/plan-pricing';

export const brand = {
  name: 'RutaNova',
  slogan: 'Tus envíos, en orden. Tu negocio, en movimiento.',
  colors: {
    graphite: '#111827',
    orange: '#F97316',
    amber: '#FBBF24',
    gray: '#E5E7EB',
    white: '#FFFFFF',
  },
  plans: [
    {
      id: 'gratis',
      name: 'Gratis',
      price: 0,
      description: 'El primer paso para organizar tu negocio.',
      features: [
        '30 pedidos válidos por mes',
        '1 administrador',
        'Formulario personalizado',
        'Gestión de estados',
      ],
    },
    {
      id: 'pro',
      name: 'Pro',
      ...PRO_COMMERCIAL_PRICE,
      description: 'Pedidos ilimitados y tu equipo conectado.',
      features: [
        'Pedidos ilimitados',
        'Etiquetas internas PDF',
        'Exportación CSV y Excel',
        'Estadísticas de tus envíos',
        'Hasta 10 usuarios',
        'Permisos de colaboradores',
      ],
    },
  ],
} as const;
