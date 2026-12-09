import {
  DELIVERY_COST_NOTICE,
  deliveryCostLabel,
  deliveryTimeLabel,
  type DeliveryPresentation,
} from '../shared/fulfillment';
import { Notice } from './components';
import './delivery-information.css';

export default function DeliveryInformation({
  fee,
  presentation,
}: {
  fee?: number | null;
  presentation?: DeliveryPresentation;
}) {
  return (
    <Notice>
      <div className="delivery-information">
        <strong>Información de delivery</strong>
        <p>
          {fee != null
            ? deliveryCostLabel(fee)
            : presentation?.message
              ? 'Costo de delivery por confirmar.'
              : DELIVERY_COST_NOTICE}
        </p>
        {presentation?.hours && (
          <p>
            Horario de entrega: {deliveryTimeLabel(presentation.hours.start)} –{' '}
            {deliveryTimeLabel(presentation.hours.end)}
          </p>
        )}
        {presentation?.message && (
          <p className="delivery-information-message">{presentation.message}</p>
        )}
      </div>
    </Notice>
  );
}
