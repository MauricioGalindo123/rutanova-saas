import { lazy, Suspense, useEffect } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import Landing from './Landing';
import { Spinner } from './components';
const AuthPage = lazy(() => import('./AuthPages').then((module) => ({ default: module.AuthPage })));
const EmailVerificationPage = lazy(() =>
  import('./AuthPages').then((module) => ({ default: module.EmailVerificationPage })),
);
const PublicForm = lazy(() => import('./PublicForm'));
const PublicTrackingPage = lazy(() => import('./PublicTrackingPage'));
const DashboardLayout = lazy(() => import('./DashboardLayout'));
const DashboardHome = lazy(() => import('./DashboardHome'));
const ShipmentsPage = lazy(() => import('./ShipmentsPage'));
const SettingsPage = lazy(() => import('./SettingsPage'));
const FormsPage = lazy(() =>
  import('./FormCatalogPages').then((module) => ({ default: module.FormsPage })),
);
const CarriersPage = lazy(() =>
  import('./FormCatalogPages').then((module) => ({ default: module.CarriersPage })),
);
const LabelsPage = lazy(() =>
  import('./OperationsPages').then((module) => ({ default: module.LabelsPage })),
);
const ExportsPage = lazy(() =>
  import('./OperationsPages').then((module) => ({ default: module.ExportsPage })),
);
const StatisticsPage = lazy(() =>
  import('./OperationsPages').then((module) => ({ default: module.StatisticsPage })),
);
const SubscriptionPage = lazy(() =>
  import('./OperationsPages').then((module) => ({ default: module.SubscriptionPage })),
);
const UsersPage = lazy(() => import('./UsersPage'));
const AdminPage = lazy(() => import('./AdminPage'));
const PrivacyPage = lazy(() => import('./PrivacyPage'));
const ManualSubscriptionsPage = lazy(() => import('./ManualSubscriptionsPage'));
const PrivacyRequestPage = lazy(() =>
  import('./PrivacyPage').then((module) => ({ default: module.PrivacyRequestPage })),
);
const LegalPage = lazy(() => import('./LegalPage'));
const AccessCheckPage = lazy(() => import('./AccessCheckPage'));
export default function App() {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return (
    <Suspense fallback={<Spinner fullscreen />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/registro" element={<AuthPage mode="register" />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/recuperar" element={<AuthPage mode="forgot" />} />
        <Route path="/restablecer" element={<AuthPage mode="reset" />} />
        <Route path="/verificar-correo" element={<EmailVerificationPage />} />
        <Route path="/comprobacion" element={<AccessCheckPage />} />
        <Route path="/form/:slug" element={<PublicForm />} />
        <Route path="/seguimiento/:token" element={<PublicTrackingPage />} />
        <Route path="/form/:slug/privacidad" element={<PrivacyRequestPage />} />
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
          <Route path="pagos-manuales" element={<ManualSubscriptionsPage />} />
          <Route path="configuracion" element={<SettingsPage />} />
          <Route path="privacidad" element={<PrivacyPage />} />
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
    </Suspense>
  );
}
