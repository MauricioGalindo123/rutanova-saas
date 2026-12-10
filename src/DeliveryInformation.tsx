import {
  DELIVERY_COST_NOTICE,
  deliveryCostLabel,
  deliveryHoursLabel,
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
          <p>Horario aproximado de entrega: {deliveryHoursLabel(presentation.hours)}</p>
        )}
        {presentation?.message && (
          <p className="delivery-information-message">{presentation.message}</p>
        )}
      </div>
    </Notice>
  );
}
