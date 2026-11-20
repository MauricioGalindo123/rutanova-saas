import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import privacy from '../docs/legal/PRIVACY.md?raw';
import terms from '../docs/legal/TERMS.md?raw';
import dpa from '../docs/legal/DPA.md?raw';
import { Logo, Notice, Spinner, useLoad } from './components';
import type { LegalConfig } from './PrivacyPage';
import { lazy, Suspense } from 'react';
const ApprovedLegalDocument =
  import.meta.env.VITE_PRODUCTION_APP === 'true'
    ? lazy(() =>
        import('./ApprovedLegalDocument').then((module) => ({
          default: module.ApprovedLegalDocument,
        })),
      )
    : null;
export default function LegalPage({ publicMode = false }: { publicMode?: boolean } = {}) {
  const { document } = useParams();
  const productionBuild = import.meta.env.VITE_PRODUCTION_APP === 'true';
  const config = useLoad<LegalConfig>(publicMode ? null : '/api/legal/config');
  const source =
    document === 'privacidad'
      ? privacy
      : document === 'terminos'
        ? terms
        : document === 'tratamiento'
          ? dpa
          : null;
  if (
    !publicMode &&
    (productionBuild || config.loading || !config.data || config.data.production)
  ) {
    return (
      <main className="legal-page">
        <div className="legal-nav">
          <Logo />
          <Link to="/" className="back-link">
            <ArrowLeft size={16} />
            Volver al inicio
          </Link>
        </div>
        {config.loading ? (
          <Spinner />
        ) : config.error || !config.data ? (
          <Notice kind="error">
            No se pudo cargar la información legal aprobada. Intenta nuevamente antes de enviar
            datos personales.
          </Notice>
        ) : ApprovedLegalDocument ? (
          <Suspense fallback={<Spinner />}>
            <ApprovedLegalDocument name={document} />
          </Suspense>
        ) : (
          <Notice>La documentación comercial requiere la compilación de producción.</Notice>
        )}
      </main>
    );
  }
  return (
    <main className="legal-page">
      <div className="legal-nav">
        <Logo />
        <Link to="/" className="back-link">
          <ArrowLeft size={16} />
          Volver al inicio
        </Link>
      </div>
      {source ? (
        <article>
          <span className="eyebrow orange-text">INFORMACIÓN LEGAL · MVP</span>
          <h1>{source.replace(/\r\n?/g, '\n').split('\n')[0].replace(/^# /, '')}</h1>
          <Notice>
            Documento pendiente de revisión legal. Los datos del operador y sus canales deben
            completarse antes del uso comercial.
          </Notice>
          {config.data && (
            <section className="legal-contact">
              <h2>Operador y canal de contacto</h2>
              {config.data.operator.name && <p>{config.data.operator.name}</p>}
              {config.data.operator.ruc && <p>RUC: {config.data.operator.ruc}</p>}
              {config.data.operator.address && <p>{config.data.operator.address}</p>}
              {config.data.operator.contactEmail && (
                <p>
                  <a className="text-link" href={'mailto:' + config.data.operator.contactEmail}>
                    {config.data.operator.contactEmail}
                  </a>
                </p>
              )}
              {config.data.operator.contactUrl && (
                <p>
                  <a
                    className="text-link"
                    href={config.data.operator.contactUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Canal de atención de datos personales
                  </a>
                </p>
              )}
              {!config.data.configured && (
                <Notice>
                  La información del operador todavía debe completarse antes del uso comercial.
                  Consulta al negocio desde su formulario para dirigir una solicitud.
                </Notice>
              )}
              <p>Versión del aviso: {config.data.consentVersion}</p>
            </section>
          )}
          {config.error && (
            <Notice kind="error">No se pudo cargar el canal del operador: {config.error}</Notice>
          )}
          <div className="legal-text">
            {source
              .replace(/\r\n?/g, '\n')
              .split('\n\n')
              .slice(1)
              .map((p, i) =>
                p.length < 100 && !p.includes('BORRADOR') ? (
                  <h2 key={i}>{p.trim()}</h2>
                ) : (
                  <p key={i}>{p.trim()}</p>
                ),
              )}
          </div>
        </article>
      ) : (
        <Notice kind="error">Documento no disponible.</Notice>
      )}
    </main>
  );
}
