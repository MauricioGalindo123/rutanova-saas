import NotificationBell from './NotificationBell';
import NovaGuide from './NovaGuide';
import './operations.css';
import { useRef, useState } from 'react';
import { useFocusScope, useMobileMenu } from './lib/accessibility';
import { Link, Navigate, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  ClipboardList,
  Truck,
  Tags,
  Download,
  BarChart3,
  Users,
  CreditCard,
  Settings,
  LogOut,
  Menu,
  X,
  ArrowUpRight,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { useAuth } from './context';
import { Logo, Spinner, Notice } from './components';
import { api, json } from './lib/api';
import { subscriptionPlanName } from './lib/subscription-display';
const items = [
  { path: '', label: 'Inicio', icon: LayoutDashboard },
  { path: 'envios', label: 'Envíos', icon: Package },
  { path: 'formularios', label: 'Formularios', icon: ClipboardList },
  { path: 'transportistas', label: 'Transportistas', icon: Truck },
  { path: 'etiquetas', label: 'Etiquetas', icon: Tags },
  { path: 'exportaciones', label: 'Exportaciones', icon: Download },
  { path: 'estadisticas', label: 'Estadísticas', icon: BarChart3 },
  { path: 'usuarios', label: 'Usuarios', icon: Users },
  { path: 'suscripcion', label: 'Mi plan', icon: CreditCard },
  { path: 'configuracion', label: 'Configuración', icon: Settings },
  { path: 'privacidad', label: 'Privacidad', icon: ShieldCheck },
];
export default function DashboardLayout() {
  const { session, loading, setSession } = useAuth();
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const sidebar = useRef<HTMLElement>(null);
  const mobile = useMobileMenu();
  useFocusScope(sidebar, mobile && menu, () => setMenu(false));
  if (loading) return <Spinner fullscreen />;
  if (!session)
    return (
      <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search }} />
    );
  const { tenant, user, subscription, membership } = session;
  async function logout() {
    try {
      await api('/api/auth/sign-out', { method: 'POST', body: json({}) });
      setSession(null);
      navigate('/login');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="app-layout">
      <button
        className={'sidebar-shade ' + (menu ? 'show' : '')}
        onClick={() => setMenu(false)}
        aria-label="Cerrar menú"
        tabIndex={-1}
        data-focus-dismiss
      />
      <aside
        id="business-navigation"
        ref={sidebar}
        inert={mobile && !menu}
        aria-hidden={mobile && !menu ? true : undefined}
        role={mobile ? 'dialog' : undefined}
        aria-modal={mobile && menu ? true : undefined}
        tabIndex={-1}
        aria-label="Navegación del negocio"
        className={'app-sidebar ' + (menu ? 'is-open' : '')}
      >
        <div className="sidebar-brand">
          <Logo light />
          <button
            className="icon-button sidebar-close"
            aria-label="Cerrar menú"
            onClick={() => setMenu(false)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="workspace-box">
          <span className="workspace-avatar">{tenant.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{tenant.name}</strong>
            <small>Espacio de tu negocio</small>
          </div>
        </div>
        <span className="nav-section-label">TU ESPACIO DE TRABAJO</span>
        <nav aria-label="Panel del negocio">
          {items
            .filter(
              (i) =>
                membership.role === 'admin' ||
                !['usuarios', 'configuracion', 'privacidad'].includes(i.path),
            )
            .map((i) => (
              <NavLink
                key={i.path}
                data-tour={'nav-' + (i.path || 'inicio')}
                to={'/app' + (i.path ? '/' + i.path : '')}
                end={i.path === ''}
                onClick={() => setMenu(false)}
              >
                <i.icon size={19} />
                {i.label}
                {i.path === 'envios' && <span className="nav-dot" />}
              </NavLink>
            ))}
          {user.role === 'superadmin' && (
            <NavLink to="/app/admin" onClick={() => setMenu(false)}>
              <ShieldCheck size={19} />
              Plataforma
            </NavLink>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="plan-meter" data-tour="plan-meter">
            <div>
              <span>Plan {subscriptionPlanName(subscription.plan, subscription.name)}</span>
              <strong>
                {subscription.monthlyLimit === null
                  ? `${subscription.used} pedidos este mes · sin límite mensual`
                  : `${subscription.used} / ${subscription.monthlyLimit}`}
              </strong>
            </div>
            {subscription.monthlyLimit !== null && (
              <progress max={subscription.monthlyLimit} value={subscription.used} />
            )}
            <Link to="/app/suscripcion">
              Conoce tu plan <ArrowUpRight size={15} />
            </Link>
          </div>
          <button className="logout-button" onClick={logout}>
            <LogOut size={17} /> Cerrar sesión
          </button>
        </div>
      </aside>
      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              onClick={() => setMenu(true)}
              aria-label="Abrir menú"
              aria-expanded={menu}
              aria-controls="business-navigation"
              aria-haspopup="dialog"
            >
              <Menu size={21} />
            </button>
            <span className="topbar-title">
              Espacio de trabajo <span>/</span> <strong>{tenant.name}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            <Link className="topbar-search" to="/app/envios">
              <Search size={17} />
              Buscar un envío
            </Link>
            {membership.permissions.includes('shipments:read') && <NotificationBell />}
            <span className="topbar-divider" />
            <div className="user-avatar">{user.name.slice(0, 1).toUpperCase()}</div>
            <div className="topbar-user">
              <strong>{user.name.split(' ')[0]}</strong>
              <small>{membership.role === 'admin' ? 'Administrador' : 'Colaborador'}</small>
            </div>
          </div>
        </header>
        <main className="app-content">
          {error && <Notice kind="error">{error}</Notice>}
          <div className="page-enter" key={location.pathname}>
            <Outlet />
          </div>
        </main>
        <footer className="app-footer">
          <span>RutaNova · Tu negocio, en movimiento.</span>
          <Link to="/legal/privacidad">Privacidad y datos</Link>
        </footer>
      </div>
      <NovaGuide
        userId={user.id}
        userName={user.name.split(' ')[0]}
        isAdmin={membership.role === 'admin'}
      />
    </div>
  );
}
