import { Route, Routes, Link } from 'react-router-dom';
import Landing from './Landing';
import LegalPage from './LegalPage';

/** No auth provider, application shell, forms or private routes enter this build. */
export default function PublicSite() {
  return (
    <Routes>
      <Route path="/" element={<Landing publicMode />} />
      <Route path="/legal/:document" element={<LegalPage publicMode />} />
      <Route
        path="*"
        element={
          <main className="legal-page">
            <h1>Página no disponible</h1>
            <Link to="/">Volver al inicio</Link>
          </main>
        }
      />
    </Routes>
  );
}
