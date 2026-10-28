import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Copy, Link2, ClipboardList, Settings2, Truck, MapPin } from 'lucide-react';
import { Empty, Notice, PageTitle, Spinner, useLoad } from './components';
import { useAuth } from './context';
import { type Agency, type Carrier, formatDate } from './lib/api';
export function FormsPage() {
  const { session } = useAuth();
  const [copied, setCopied] = useState('');
  const url = window.location.origin + '/form/' + session!.tenant.slug;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('Enlace copiado. Ya puedes compartirlo con tus clientes.');
    } catch {
      setCopied('Selecciona el enlace y cópialo manualmente.');
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="CONECTA CON TU PRÓXIMO CLIENTE"
        title="Tu formulario"
        description="Un enlace propio para reunir los datos de cada envío."
      />
      <section className="panel form-share">
        <div className="form-share-icon">
          <ClipboardList size={36} />
        </div>
        <span className="badge recibido">
          <i />
          Disponible
        </span>
        <h2>Formulario de {session!.tenant.name}</h2>
        <p>
          Tus clientes completan sus datos y eligen una agencia. Cada registro llega directamente a
          tu bandeja.
        </p>
        <div className="share-link">
          <Link2 size={20} />
          <input
            value={url}
            readOnly
            aria-label="Enlace público del formulario"
            onFocus={(e) => e.target.select()}
          />
          <button className="icon-button" onClick={copy} aria-label="Copiar enlace">
            <Copy size={19} />
          </button>
        </div>
        {copied && <Notice kind="success">{copied}</Notice>}
        <div className="button-row">
          <Link className="button" to={'/form/' + session!.tenant.slug} target="_blank">
            Abrir formulario <ArrowUpRight size={17} />
          </Link>
          {session!.membership.role === 'admin' && (
            <Link className="button secondary" to="/app/configuracion">
              <Settings2 size={17} />
              Personalizar
            </Link>
          )}
        </div>
        <div className="form-process">
          <div>
            <span>01</span>Comparte el enlace
          </div>
          <div>
            <span>02</span>Recibe los datos
          </div>
          <div>
            <span>03</span>Prepara tu pedido
          </div>
        </div>
      </section>
      <Notice>
        La información se recibe como un registro interno. La selección de una agencia no genera una
        guía oficial ni confirma una reserva con el transportista.
      </Notice>
    </>
  );
}
export function CarriersPage() {
  const { data, error, loading } = useLoad<{ carriers: Carrier[]; agencies: Agency[] }>(
    '/api/catalog',
  );
  const [carrier, setCarrier] = useState('');
  const [q, setQ] = useState('');
  return (
    <>
      <PageTitle
        eyebrow="ELIGE EL SIGUIENTE DESTINO"
        title="Transportistas y agencias"
        description="Consulta el catálogo disponible y sus fuentes de actualización."
      />
      {loading ? (
        <Spinner />
      ) : error ? (
        <Notice kind="error">{error}</Notice>
      ) : (
        data && (
          <>
            <div className="carriers-grid">
              {data.carriers.map((c) => (
                <button
                  key={c.id}
                  className={'carrier-card ' + (carrier === c.id ? 'selected' : '')}
                  onClick={() => setCarrier(carrier === c.id ? '' : c.id)}
                >
                  <span className="stat-icon orange">
                    <Truck size={23} />
                  </span>
                  <h2>{c.name}</h2>
                  <span>
                    {data.agencies.filter((a) => a.carrierId === c.id).length} agencias disponibles
                  </span>
                  <small>
                    Consultar directorio <ArrowUpRight size={14} />
                  </small>
                </button>
              ))}
            </div>
            {data.agencies.some((a) => a.isDemo) && (
              <Notice>
                El catálogo inicial contiene datos DEMO ficticios. Se requiere un directorio
                autorizado y verificado para despachos comerciales. No hay integración directa con
                transportistas.
              </Notice>
            )}
            <section className="panel">
              <div className="section-heading">
                <h2>Directorio de agencias</h2>
                <input
                  className="directory-search"
                  aria-label="Buscar agencias"
                  placeholder="Buscar agencia o distrito…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <div className="agency-list">
                {data.agencies
                  .filter(
                    (a) =>
                      (!carrier || a.carrierId === carrier) &&
                      [a.name, a.district, a.department]
                        .join(' ')
                        .toLowerCase()
                        .includes(q.toLowerCase()),
                  )
                  .map((a) => (
                    <article key={a.id}>
                      <div className="agency-icon">
                        <MapPin size={21} />
                      </div>
                      <div>
                        <h3>
                          {a.name} {a.isDemo && <span className="demo-tag">DEMO</span>}
                        </h3>
                        <p>{a.address}</p>
                        <small>
                          {a.department} / {a.province} / {a.district}
                        </small>
                        <small>
                          Fuente: {a.source} · Actualizado: {formatDate(a.updatedAt)}
                        </small>
                      </div>
                    </article>
                  ))}
              </div>
              {!data.agencies.length && (
                <Empty
                  title="No hay agencias activas"
                  description="El administrador de RutaNova puede cargar un directorio autorizado."
                />
              )}
            </section>
          </>
        )
      )}
    </>
  );
}
