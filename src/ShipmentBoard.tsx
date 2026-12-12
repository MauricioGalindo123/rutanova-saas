import { useState, useRef, type RefObject } from 'react';
import { GripVertical } from 'lucide-react';
import { Badge, Empty, Notice, Spinner, useLoad } from './components';
import { formatScheduledDate, type Shipment, type Status, statusLabels } from './lib/api';
import type { ShipmentList } from './ShipmentsPage';
import { useAuth } from './context';
import { urgency } from '../shared/operations';
import { useMobileMenu } from './lib/accessibility';
const columns: { status: Status; title: string }[] = [
  { status: 'recibido', title: 'Pendientes' },
  { status: 'preparacion', title: 'En preparación' },
  { status: 'empaquetado', title: 'Listos para enviar' },
  { status: 'despachado', title: 'Enviados' },
  { status: 'cancelado', title: 'Cancelados' },
];
interface Props {
  dragging?: RefObject<Shipment | null>;
  query: string;
  version: number;
  selected: string[];
  canSelect: boolean;
  canWrite: boolean;
  busy: boolean;
  touchMode?: boolean;
  onSelect: (id: string, checked: boolean) => void;
  onOpen: (s: Shipment) => void;
  onStatus: (s: Shipment, status: Status) => Promise<void>;
}
function Column({
  state,
  title,
  counts,
  ...props
}: Props & { state: Status; title: string; counts?: number }) {
  const [page, setPage] = useState(1),
    [over, setOver] = useState(false);
  const { session } = useAuth();
  const params = new URLSearchParams(props.query);
  params.set('status', state);
  params.set('page', String(page));
  const { data, error, loading } = useLoad<ShipmentList>('/api/shipments?' + params);
  return (
    <section
      className={'rn-board-column' + (over ? ' is-drag-over' : '')}
      aria-label={title}
      onDragOver={(e) => {
        if (props.canWrite) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setOver(false);
        if (!props.canWrite || props.busy) return;
        const id = e.dataTransfer.getData('text/rutanova-shipment');
        if (!id) return;
        const row = props.dragging?.current;
        if (row && row.id === id && row.status !== state) await props.onStatus(row, state);
      }}
    >
      <h2>
        {title}
        <span>{counts ?? '…'}</span>
      </h2>
      {loading ? (
        <Spinner />
      ) : error ? (
        <Notice kind="error">{error}</Notice>
      ) : (
        <>
          {data?.shipments.map((s) => {
            const urgent = urgency(session!.tenant.fulfillment, s, Date.now());
            return (
              <article
                className="rn-shipment-card"
                key={s.id}
                draggable={props.canWrite && !props.busy && !props.touchMode}
                data-shipment-id={s.id}
                onDragEnd={() => {
                  if (props.dragging) props.dragging.current = null;
                }}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/rutanova-shipment', s.id);
                  e.dataTransfer.effectAllowed = 'move';
                  if (props.dragging) props.dragging.current = s;
                }}
              >
                <div className="rn-card-top">
                  {props.canWrite && !props.touchMode && (
                    <button
                      className="icon-button rn-drag-handle"
                      aria-label={'Arrastrar ' + s.reference}
                      title="Arrastrar a otro estado"
                      draggable={!props.busy}
                      disabled={props.busy}
                    >
                      <GripVertical size={17} />
                    </button>
                  )}
                  {props.canSelect && (
                    <input
                      type="checkbox"
                      aria-label={'Seleccionar ' + s.reference}
                      checked={props.selected.includes(s.id)}
                      onChange={(e) => props.onSelect(s.id, e.target.checked)}
                    />
                  )}
                  <button className="row-button" onClick={() => props.onOpen(s)}>
                    <strong>{s.recipientName}</strong>
                    <small>{s.reference}</small>
                  </button>
                </div>
                <p>
                  {s.district} · {s.department}
                </p>
                <p>
                  {s.deliveryMethod === 'delivery'
                    ? 'Delivery'
                    : s.carrierName + ' · ' + s.agencyName}
                </p>
                <small>{formatScheduledDate(s.scheduledDate)}</small>
                <Badge status={s.status} />
                {urgent && <span className="rn-urgency">{urgent}</span>}
                <button className="text-link" onClick={() => props.onOpen(s)}>
                  Ver detalles
                </button>
                {props.canWrite && (
                  <select
                    aria-label={'Cambiar estado de ' + s.reference}
                    value={s.status}
                    disabled={props.busy}
                    onChange={(e) => void props.onStatus(s, e.target.value as Status)}
                  >
                    {Object.entries(statusLabels).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </article>
            );
          })}
          {!data?.shipments.length && <p className="muted">Sin pedidos</p>}
          <div className="rn-column-pages">
            <button
              className="text-link"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Anterior
            </button>
            <span>{page}</span>
            <button
              className="text-link"
              disabled={!data || page * 25 >= data.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Siguiente
            </button>
          </div>
        </>
      )}
    </section>
  );
}
export default function ShipmentBoard(props: Props) {
  const dragging = useRef<Shipment | null>(null);
  const mobile = useMobileMenu();
  const [mobileColumn, setMobileColumn] = useState('recibido');
  const counts = useLoad<{ counts: Record<string, number> }>(
    '/api/shipments/counts?' + props.query,
  );
  const status = new URLSearchParams(props.query).get('status');
  const visibleStatus = status || (mobile ? mobileColumn : '');
  if (counts.data && Object.values(counts.data.counts).every((count) => count === 0))
    return (
      <Empty
        title="No hay registros con estos filtros"
        description="Prueba otra fecha, estado o búsqueda."
      />
    );
  return (
    <>
      {counts.error && <Notice kind="error">{counts.error}</Notice>}
      <p className="footnote">
        Puedes mover tarjetas en computadora o usar «Cambiar estado» desde cualquier dispositivo.
      </p>
      {mobile && !status && (
        <label className="rn-board-mobile-filter">
          Ver estado
          <select
            aria-label="Estado del tablero"
            value={mobileColumn}
            onChange={(event) => setMobileColumn(event.target.value)}
          >
            {columns.map((column) => (
              <option key={column.status} value={column.status}>
                {column.title} ({counts.data?.counts[column.status] || 0})
              </option>
            ))}
            <option value="">Todas las columnas</option>
          </select>
        </label>
      )}
      <div className="rn-board">
        {columns
          .filter((c) => !visibleStatus || c.status === visibleStatus)
          .map((c) => (
            <Column
              key={c.status + props.query + props.version}
              {...props}
              dragging={dragging}
              touchMode={mobile}
              state={c.status}
              title={c.title}
              counts={counts.data?.counts[c.status] || 0}
            />
          ))}
      </div>
    </>
  );
}
