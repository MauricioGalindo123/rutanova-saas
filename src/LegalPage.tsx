import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import privacy from '../docs/legal/PRIVACY.md?raw';
import terms from '../docs/legal/TERMS.md?raw';
import dpa from '../docs/legal/DPA.md?raw';
import { Logo, Notice } from './components';
export default function LegalPage() {
  const { document } = useParams();
  const source =
    document === 'privacidad'
      ? privacy
      : document === 'terminos'
        ? terms
        : document === 'tratamiento'
          ? dpa
          : null;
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
          <h1>{source.split('\n')[0].replace(/^# /, '')}</h1>
          <Notice>
            Documento pendiente de revisión legal. Los datos del operador y sus canales deben
            completarse antes del uso comercial.
          </Notice>
          <div className="legal-text">
            {source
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
