import { useAuth } from './context';
import { useState, useEffect } from 'react';
import { Bell } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Modal, Notice, useLoad } from './components';
import { api, json, formatDate } from './lib/api';
type Notification = {
  id: string;
  kind: string;
  targetAt: string;
  createdAt: string;
  resolvedAt: string | null;
  shipmentId: string;
  reference: string;
  recipientName: string;
  deliveryMethod: 'agency' | 'delivery';
  readAt: string | null;
};
function label(kind: string) {
  return kind === 'pending'
    ? 'Pedido pendiente de preparar'
    : kind === 'cutoff'
      ? 'Se acerca la hora de corte'
      : `Despacho en ${kind.split(':')[1]} horas`;
}
export default function NotificationBell() {
  const { session } = useAuth();
  function notificationZone(n: Notification) {
    const f = session!.tenant.fulfillment;
    return (
      (n.deliveryMethod === 'delivery'
        ? f.delivery.schedule.timeZone
        : f.dispatchSchedule.timeZone) || 'America/Lima'
    );
  }
  const [open, setOpen] = useState(false),
    [history, setHistory] = useState(false),
    [page, setPage] = useState(1),
    [error, setError] = useState('');
  const {
    data,
    reload,
    error: loadError,
  } = useLoad<{ notifications: Notification[]; unread: number }>(
    `/api/notifications?page=${page}&history=${history ? 1 : 0}`,
  );
  const navigate = useNavigate();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);
  async function read(id?: string) {
    try {
      await api('/api/notifications/' + (id ? encodeURIComponent(id) + '/read' : 'read-all'), {
        method: 'POST',
        body: json({}),
      });
      reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  return (
    <>
      <button
        className="icon-button rn-bell"
        aria-label={`Notificaciones${data?.unread ? `: ${data.unread} sin leer` : ''}`}
        onClick={() => {
          setOpen(true);
          reload();
        }}
      >
        <Bell size={20} />
        {!!data?.unread && <span>{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <Modal title="Notificaciones" onClose={() => setOpen(false)}>
          {loadError && <Notice kind="error">{loadError}</Notice>}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="rn-actions">
            <button className="button secondary small" onClick={() => read()}>
              Marcar todas como leídas
            </button>
            <label className="check-label">
              <input
                type="checkbox"
                checked={history}
                onChange={(e) => {
                  setHistory(e.target.checked);
                  setPage(1);
                }}
              />
              Incluir avisos resueltos
            </label>
          </div>
          <div className="rn-notifications">
            {data?.notifications.map((n) => (
              <article key={n.id} className={n.readAt ? '' : 'is-unread'}>
                <strong>{label(n.kind)}</strong>
                <p>
                  {n.reference} · {n.recipientName}
                </p>
                <small>
                  {formatDate(n.targetAt, notificationZone(n))} · {notificationZone(n)}
                  {n.resolvedAt ? ' · Resuelto' : ''}
                  {n.readAt ? ' · Leído' : ''}
                </small>
                <div className="rn-actions">
                  <button
                    className="text-link"
                    onClick={async () => {
                      if (await read(n.id)) {
                        setOpen(false);
                        navigate('/app/envios?pedido=' + encodeURIComponent(n.shipmentId));
                      }
                    }}
                  >
                    Ver pedido
                  </button>
                  {!n.readAt && (
                    <button className="text-link" onClick={() => read(n.id)}>
                      Marcar como leída
                    </button>
                  )}
                </div>
              </article>
            ))}
            {data && !data.notifications.length && <p>No hay avisos para mostrar.</p>}
          </div>
          <div className="rn-actions">
            <button
              className="button secondary small"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Anterior
            </button>
            <span>Página {page}</span>
            <button
              className="button secondary small"
              disabled={(data?.notifications.length || 0) < 20}
              onClick={() => setPage((p) => p + 1)}
            >
              Siguiente
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
