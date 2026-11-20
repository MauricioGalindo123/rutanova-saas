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
        '30 registros por mes',
        '1 administrador',
        'Formulario personalizado',
        'Gestión de estados',
      ],
    },
    {
      id: 'pro',
      name: 'Pro',
      price: 45,
      description: 'Más herramientas para tu día a día.',
      features: [
        'Mayor capacidad de registros',
        'Etiquetas internas PDF',
        'Exportación CSV',
        'Estadísticas de tus envíos',
      ],
    },
    {
      id: 'empresa',
      name: 'Empresa',
      price: 79,
      description: 'Tu equipo, conectado y organizado.',
      features: [
        'Múltiples usuarios',
        'Permisos de colaboradores',
        'Mayor capacidad',
        'Estadísticas avanzadas previstas',
      ],
    },
  ],
} as const;
