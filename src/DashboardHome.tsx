import { publicAppOrigin } from '../shared/production-domains';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  ClipboardList,
  Package,
  PackageCheck,
  Truck,
  Copy,
  Link2,
  Clock3,
} from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { brand } from './lib/brand';
import { Badge, CountUp, Empty, Notice, PageTitle, Spinner, useLoad } from './components';
import { useAuth } from './context';
import { formatDate, formatScheduledDate, type Shipment, type Status } from './lib/api';
export interface DashboardData {
  counts: Record<Status | 'total', number>;
  byCarrier: { name: string; count: number }[];
  recent: Shipment[];
  upcoming?: Shipment[];
}
export default function DashboardHome() {
  const { session } = useAuth();
  const { data, error, loading, reload } = useLoad<DashboardData>('/api/dashboard');
  const [copied, setCopied] = useState('');
  if (loading) return <Spinner />;
  if (error || !data)
    return (
      <>
        <Notice kind="error">{error}</Notice>
        <button className="button secondary" onClick={reload}>
          Reintentar
        </button>
      </>
    );
  const { tenant, user } = session!;
  const url = publicAppOrigin(window.location.origin) + '/form/' + tenant.slug;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('Enlace copiado');
    } catch {
      setCopied('Copia el enlace desde Formularios');
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="CADA ENVÍO CUENTA"
        title={'Hola, ' + user.name.split(' ')[0] + '. Vamos a avanzar.'}
        description="Esta es la actividad de tu negocio. Todo en un mismo lugar."
        action={
          <Link className="button" to={'/form/' + tenant.slug} target="_blank">
            Abrir formulario <ArrowUpRight size={17} />
          </Link>
        }
      />
      <div className="dashboard-banner">
        <div className="banner-icon">
          <Link2 size={26} />
        </div>
        <div>
          <h2>Tu próximo pedido empieza con un enlace.</h2>
          <p>Comparte tu formulario y recibe los datos de tus clientes, sin mensajes dispersos.</p>
        </div>
        <button className="button light" onClick={copy} data-tour="copy-link">
          <Copy size={16} />
          {copied || 'Copiar mi enlace'}
        </button>
      </div>
      <div className="stats-grid" data-tour="stats">
        {[
          { key: 'recibido', label: 'Pedidos recibidos', icon: ClipboardList, color: 'orange' },
          { key: 'preparacion', label: 'En preparación', icon: Package, color: 'amber' },
          { key: 'empaquetado', label: 'Empaquetados', icon: PackageCheck, color: 'purple' },
          { key: 'despachado', label: 'Despachados', icon: Truck, color: 'green' },
        ].map((s, i) => (
          <article className="stat-card" key={s.key} style={{ '--i': i } as CSSProperties}>
            <div>
              <span>{s.label}</span>
              <span className={'stat-icon ' + s.color}>
                <s.icon size={20} />
              </span>
            </div>
            <strong>
              <CountUp value={data.counts[s.key as Status] || 0} pad={2} />
            </strong>
            <small>Estado interno del negocio</small>
          </article>
        ))}
      </div>
      <div className="dashboard-grid">
        <section className="panel recent-panel">
          <div className="section-heading">
            <div>
              <h2>Registros recientes</h2>
              <p>Los últimos datos recibidos de tus clientes.</p>
            </div>
            <Link className="text-link" to="/app/envios">
              Ver todos <ArrowUpRight size={16} />
            </Link>
          </div>
          {data.recent.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Destinatario</th>
                    <th>Transportista</th>
                    <th>Estado</th>
                    <th>Programado</th>
                    <th>Registro</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link
                          to={'/app/envios?buscar=' + encodeURIComponent(s.reference)}
                          className="recipient-cell"
                        >
                          <span className="recipient-avatar">{s.recipientName[0]}</span>
                          <span>
                            <strong>{s.recipientName}</strong>
                            <small>
                              {s.reference} · {s.phone}
                            </small>
                          </span>
                        </Link>
                      </td>
                      <td>
                        <strong className="cell-title">
                          {s.deliveryMethod === 'delivery' ? 'Delivery' : s.carrierName}
                        </strong>
                        <small className="cell-sub">
                          {s.deliveryMethod === 'delivery' ? s.district : s.agencyName}
                        </small>
                      </td>
                      <td>
                        <Badge status={s.status} />
                      </td>
                      <td className="muted">{formatScheduledDate(s.scheduledDate)}</td>
                      <td className="muted">{formatDate(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              action={
                <Link className="button secondary small" to="/app/formularios">
                  Ver mi formulario <ArrowRight size={16} />
                </Link>
              }
            />
          )}
        </section>
        <section className="panel carrier-panel">
          <div className="section-heading">
            <div>
              <h2>Por transportista</h2>
              <p>Distribución de tus registros</p>
            </div>
            <Truck size={20} />
          </div>
          <div className="carrier-total">
            <strong>
              <CountUp value={data.counts.total} />
            </strong>
            <span>registros en tu negocio</span>
          </div>
          {data.byCarrier.length ? (
            <div className="carrier-bars">
              {data.byCarrier.map((c, i) => (
                <div key={c.name}>
                  <div>
                    <span>
                      <i
                        style={{
                          background: [
                            brand.colors.orange,
                            brand.colors.amber,
                            brand.colors.graphite,
                          ][i % 3],
                        }}
                      />
                      {c.name === 'Delivery propio' ? 'Delivery' : c.name}
                    </span>
                    <strong>{c.count}</strong>
                  </div>
                  <div className="bar-track">
                    <span
                      style={{
                        width: (c.count / Math.max(1, data.counts.total)) * 100 + '%',
                        background: [
                          brand.colors.orange,
                          brand.colors.amber,
                          brand.colors.graphite,
                        ][i % 3],
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">Tu distribución aparecerá cuando recibas tu primer registro.</p>
          )}
          <div className="subtle-note">
            <Clock3 size={15} /> Estados internos, sin seguimiento oficial.
          </div>
        </section>
      </div>
      <section className="panel v2-upcoming">
        <div className="section-heading">
          <div>
            <h2>Próximos despachos y entregas</h2>
            <p>Registros pendientes ordenados por su fecha programada.</p>
          </div>
          <Clock3 size={20} />
        </div>
        {data.upcoming?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Fecha programada</th>
                  <th>Destinatario</th>
                  <th>Método / zona</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {data.upcoming.map((shipment) => (
                  <tr key={shipment.id}>
                    <td>{formatScheduledDate(shipment.scheduledDate)}</td>
                    <td>
                      <Link
                        className="text-link"
                        to={'/app/envios?buscar=' + encodeURIComponent(shipment.reference)}
                      >
                        {shipment.recipientName}
                        <ArrowUpRight size={14} />
                      </Link>
                      <small className="cell-sub">
                        {shipment.reference} · {shipment.phone}
                      </small>
                    </td>
                    <td>
                      {shipment.deliveryMethod === 'delivery' ? 'Delivery' : shipment.carrierName}
                      <small className="cell-sub">
                        {shipment.deliveryMethod === 'delivery'
                          ? shipment.district
                          : shipment.agencyName}
                      </small>
                    </td>
                    <td>
                      <Badge status={shipment.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="panel-form muted">
            No hay despachos o entregas pendientes con fecha próxima.
          </p>
        )}
      </section>
      <div className="getting-started">
        <div className="eyebrow">UN BUEN COMIENZO</div>
        <div className="quick-links">
          <Link to="/app/configuracion">
            <span>01</span>
            <div>
              <strong>Dale identidad a tu negocio</strong>
              <small>Configura tu logo y tus datos.</small>
            </div>
            <ArrowUpRight size={19} />
          </Link>
          <Link to="/app/formularios">
            <span>02</span>
            <div>
              <strong>Comparte tu formulario</strong>
              <small>Un enlace para tus clientes.</small>
            </div>
            <ArrowUpRight size={19} />
          </Link>
          <Link to="/app/envios">
            <span>03</span>
            <div>
              <strong>Prepara tus despachos</strong>
              <small>Avanza cada pedido a su siguiente estado.</small>
            </div>
            <ArrowUpRight size={19} />
          </Link>
        </div>
      </div>
    </>
  );
}
