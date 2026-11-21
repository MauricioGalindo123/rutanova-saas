import { Route, Routes, Link } from 'react-router-dom';
import Landing from './Landing';

/** Isolated marketing build. Account links navigate to the app host after its access gate opens. */
export default function PublicSite() {
  return (
    <Routes>
      <Route path="/" element={<Landing publicMode />} />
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
