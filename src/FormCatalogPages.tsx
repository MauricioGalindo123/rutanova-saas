import { publicAppOrigin } from '../shared/production-domains';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Copy, Link2, ClipboardList, Settings2, Truck, MapPin } from 'lucide-react';
import { Empty, Notice, PageTitle, Spinner, useLoad, useDebouncedValue } from './components';
import { useAuth } from './context';
import { type Agency, type Carrier, formatDate } from './lib/api';
export function FormsPage() {
  const { session } = useAuth();
  const [copied, setCopied] = useState('');
  const url = publicAppOrigin(window.location.origin) + '/form/' + session!.tenant.slug;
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
  const [carrier, setCarrier] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebouncedValue(q);
  const carriers = useLoad<{ carriers: Carrier[] }>('/api/catalog/carriers');
  const query = new URLSearchParams({
    carrierId: carrier,
    q: search,
    page: String(page),
    pageSize: '25',
  });
  const list = useLoad<{
    carriers: Carrier[];
    agencies: Agency[];
    total: number;
    page: number;
    pageSize: number;
  }>(q === search ? '/api/catalog?' + query : null);
  const { data, error } = list;
  const loading = list.loading || q !== search;
  return (
    <>
      <PageTitle
        eyebrow="ELIGE EL SIGUIENTE DESTINO"
        title="Transportistas y agencias"
        description="Consulta el catálogo disponible y sus fuentes de actualización."
      />
      {carriers.error && <Notice kind="error">{carriers.error}</Notice>}
      <div className="carriers-grid">
        {carriers.data?.carriers.map((item) => (
          <button
            key={item.id}
            className={'carrier-card ' + (carrier === item.id ? 'selected' : '')}
            aria-pressed={carrier === item.id}
            onClick={() => {
              setCarrier(carrier === item.id ? '' : item.id);
              setPage(1);
            }}
          >
            <span className="stat-icon orange">
              <Truck size={23} />
            </span>
            <h2>{item.name}</h2>
            <span>Catálogo de agencias</span>
            <small>
              Consultar directorio <ArrowUpRight size={14} />
            </small>
          </button>
        ))}
      </div>
      <section className="panel">
        <div className="section-heading">
          <h2>Directorio de agencias</h2>
          <input
            className="directory-search"
            aria-label="Buscar agencias"
            placeholder="Buscar agencia o distrito…"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
        </div>
        {loading ? (
          <Spinner />
        ) : error ? (
          <Notice kind="error">{error}</Notice>
        ) : (
          data && (
            <>
              {data.agencies.some((agency) => agency.isDemo) && (
                <Notice>
                  Las agencias identificadas como DEMO son ficticias. Se requiere un directorio
                  autorizado y verificado para despachos comerciales. No hay integración directa con
                  transportistas.
                </Notice>
              )}
              <div className="agency-list">
                {data.agencies.map((agency) => (
                  <article key={agency.id}>
                    <div className="agency-icon">
                      <MapPin size={21} />
                    </div>
                    <div>
                      <h3>
                        {agency.name} {agency.isDemo && <span className="demo-tag">DEMO</span>}
                      </h3>
                      <p>{agency.address}</p>
                      <small>
                        {agency.department} / {agency.province} / {agency.district}
                      </small>
                      <small>
                        Fuente: {agency.source} · Actualizado: {formatDate(agency.updatedAt)}
                      </small>
                    </div>
                  </article>
                ))}
              </div>
              {!data.agencies.length && (
                <Empty
                  title="No hay agencias con estos filtros"
                  description="Prueba otra búsqueda o consulta con el administrador del catálogo."
                />
              )}
            </>
          )
        )}
        <div className="pagination">
          <span>{data ? data.total + ' agencias · Página ' + page : 'Cargando directorio…'}</span>
          <div>
            <button
              type="button"
              className="button secondary small"
              disabled={loading || page <= 1}
              onClick={() => setPage((current) => current - 1)}
            >
              Anterior
            </button>
            <button
              type="button"
              className="button secondary small"
              disabled={loading || !data || page * 25 >= data.total}
              onClick={() => setPage((current) => current + 1)}
            >
              Siguiente
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
