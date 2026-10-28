import { useEffect } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import Landing from './Landing';
import { AuthPage } from './AuthPages';
import PublicForm from './PublicForm';
import DashboardLayout from './DashboardLayout';
import DashboardHome from './DashboardHome';
import ShipmentsPage from './ShipmentsPage';
import SettingsPage from './SettingsPage';
import { FormsPage, CarriersPage } from './FormCatalogPages';
import { LabelsPage, ExportsPage, StatisticsPage, SubscriptionPage } from './OperationsPages';
import UsersPage from './UsersPage';
import AdminPage from './AdminPage';
import LegalPage from './LegalPage';
export default function App() {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/registro" element={<AuthPage mode="register" />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/recuperar" element={<AuthPage mode="forgot" />} />
      <Route path="/restablecer" element={<AuthPage mode="reset" />} />
      <Route path="/form/:slug" element={<PublicForm />} />
      <Route path="/legal/:document" element={<LegalPage />} />
      <Route path="/app" element={<DashboardLayout />}>
        <Route index element={<DashboardHome />} />
        <Route path="envios" element={<ShipmentsPage />} />
        <Route path="formularios" element={<FormsPage />} />
        <Route path="transportistas" element={<CarriersPage />} />
        <Route path="etiquetas" element={<LabelsPage />} />
        <Route path="exportaciones" element={<ExportsPage />} />
        <Route path="estadisticas" element={<StatisticsPage />} />
        <Route path="usuarios" element={<UsersPage />} />
        <Route path="suscripcion" element={<SubscriptionPage />} />
        <Route path="configuracion" element={<SettingsPage />} />
        <Route path="admin" element={<AdminPage />} />
      </Route>
      <Route
        path="*"
        element={
          <main className="not-found">
            <h1>Esta ruta aún no tiene destino.</h1>
            <p>La página que buscas no está disponible.</p>
            <Link className="button" to="/">
              Volver al inicio
            </Link>
          </main>
        }
      />
    </Routes>
  );
}
