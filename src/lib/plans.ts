export interface CommercialPlan {
  id: string;
  name: string;
  price: number;
  annualPriceCents?: number | null;
  monthlyLimit: number;
  maxUsers: number;
  features: string[];
}
const featureNames: Record<string, string> = {
  labels: 'Etiquetas internas PDF',
  exports: 'Exportación CSV y Excel',
  statistics: 'Estadísticas de tus envíos',
  collaborators: 'Permisos de colaboradores',
};
export function planFeatures(plan: CommercialPlan): string[] {
  return [
    plan.monthlyLimit + ' registros por mes',
    plan.maxUsers === 1 ? '1 usuario' : 'Hasta ' + plan.maxUsers + ' usuarios',
    'Formulario personalizado',
    'Gestión de estados',
    ...plan.features.map((feature) => featureNames[feature] || feature),
  ];
}
