import { Notice } from './components';
import { formatDate } from './lib/api';

export interface ProductionPilot {
  starts_at: string;
  ends_at: string;
  active: number | boolean;
  effective: boolean;
  trial_plan_id?: 'pro' | null;
}
export interface ProductionStatus {
  beta: boolean;
  paymentsEnabled?: boolean;
  supportEmail?: string;
  pilotDays?: number;
}
export interface ProductionBillingState extends ProductionStatus {
  pilot: ProductionPilot | null;
}

export const PRODUCTION_SUPPORT_EMAIL = 'rutanovasaas@gmail.com';
export const PRODUCTION_PILOT_WHATSAPP =
  'https://wa.me/51924868826?text=' +
  encodeURIComponent('Hola, quiero consultar sobre mi piloto gratuito de RutaNova.');

export default function ProductionPilotNotice({
  pilot,
  supportEmail = PRODUCTION_SUPPORT_EMAIL,
  commercial = false,
}: {
  pilot?: ProductionPilot | null;
  supportEmail?: string;
  commercial?: boolean;
}) {
  const hasDates =
    pilot &&
    Number.isFinite(Date.parse(pilot.starts_at)) &&
    Number.isFinite(Date.parse(pilot.ends_at));
  return (
    <div className="form-stack">
      <Notice>
        <strong>{commercial ? 'Piloto Pro gratuito.' : 'Beta gratuita de RutaNova.'}</strong> No
        tienes que realizar pagos ni enviar comprobantes. Las funciones del piloto están disponibles
        durante la vigencia habilitada.
      </Notice>
      {pilot ? (
        <p>
          Estado del piloto:{' '}
          <strong>
            {pilot.effective ? 'Vigente' : !pilot.active ? 'Suspendido' : 'No habilitado'}
          </strong>
          .
          {hasDates && (
            <>
              {' '}
              Desde {formatDate(pilot.starts_at)} hasta {formatDate(pilot.ends_at)}.
            </>
          )}
          {!pilot.effective &&
            ' Consulta a RutaNova para revisar o renovar tu acceso; tus registros se conservan.'}
        </p>
      ) : (
        <p>
          Tu piloto necesita una vigencia habilitada. Consulta a RutaNova para revisar tu acceso.
        </p>
      )}
      <div className="form-actions">
        <a
          className="button secondary"
          href={PRODUCTION_PILOT_WHATSAPP}
          target="_blank"
          rel="noopener noreferrer"
        >
          Consultar por WhatsApp
        </a>
        <a className="text-link" href={'mailto:' + supportEmail}>
          {supportEmail}
        </a>
      </div>
      <p className="footnote">El enlace abre WhatsApp para que tú revises y envíes la consulta.</p>
    </div>
  );
}
