import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Layers3,
  MapPin,
  Package,
  Route,
  ShieldCheck,
  Truck,
  Zap,
  Menu,
  X,
  Link2,
  LayoutDashboard,
  BarChart3,
  Settings2,
} from 'lucide-react';
import { useState } from 'react';
import { Logo } from './components';
import { brand } from './lib/brand';
export default function Landing() {
  const [menu, setMenu] = useState(false);
  return (
    <div className="landing">
      <header className="marketing-nav wrap">
        <Logo light />
        <nav className={menu ? 'open' : ''} aria-label="Navegación principal">
          <a href="#como-funciona" onClick={() => setMenu(false)}>
            Cómo funciona
          </a>
          <a href="#funciones" onClick={() => setMenu(false)}>
            Funcionalidades
          </a>
          <a href="#planes" onClick={() => setMenu(false)}>
            Planes
          </a>
        </nav>
        <div className="nav-actions">
          <Link className="login-link" to="/login">
            Iniciar sesión <ArrowUpRight size={15} />
          </Link>
          <Link className="button small" to="/registro">
            Comenzar gratis <ArrowRight size={16} />
          </Link>
          <button
            className="menu-toggle"
            aria-label="Abrir navegación"
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <section className="hero wrap">
        <div className="hero-copy">
          <div className="hero-tag">
            <span /> EL SIGUIENTE PASO DE TU NEGOCIO <ArrowUpRight size={13} />
          </div>
          <h1>
            Menos desorden.
            <br />
            Más envíos.
            <br />
            <span>Todo en movimiento.</span>
          </h1>
          <p>
            Organiza todos tus envíos en un solo lugar. Recibe los datos de tus clientes y prepara
            tus despachos con una plataforma hecha para negocios peruanos.
          </p>
          <div className="hero-actions">
            <Link className="button large" to="/registro">
              Empieza con tu negocio <ArrowRight size={19} />
            </Link>
            <a className="button ghost large" href="#como-funciona">
              Ver cómo funciona <Route size={18} />
            </a>
          </div>
          <div className="hero-reassurance">
            <span>
              <Check size={15} /> Gratis para comenzar
            </span>
            <span>
              <Check size={15} /> Sin tarjeta de crédito
            </span>
          </div>
          <div className="hero-bottom">
            <span className="small-route">
              <Route size={24} />
            </span>
            <div>
              De tu negocio a todo el Perú.
              <br />
              <strong>Con orden, desde el primer pedido.</strong>
            </div>
          </div>
        </div>
        <div
          className="hero-visual"
          aria-label="Vista ilustrativa del producto con datos demostrativos"
        >
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="floating-label">
            <span className="icon-disc">
              <CircleCheck size={19} />
            </span>
            <div>
              Todo bajo control<strong>Tu próximo despacho, listo.</strong>
            </div>
            <span className="live-dot" />
          </div>
          <div className="product-preview">
            <div className="preview-top">
              <span className="preview-dots">
                <i />
                <i />
                <i />
              </span>
              <span>rutanova · tu espacio de trabajo</span>
              <ShieldCheck size={13} />
            </div>
            <div className="preview-body">
              <aside className="preview-sidebar">
                <Logo compact />
                <span className="mini-nav active">
                  <LayoutDashboard size={16} />
                </span>
                <span className="mini-nav">
                  <Package size={16} />
                </span>
                <span className="mini-nav">
                  <ClipboardList size={16} />
                </span>
                <span className="mini-nav">
                  <Truck size={16} />
                </span>
                <span className="mini-nav bottom">
                  <Settings2 size={16} />
                </span>
              </aside>
              <div className="preview-content">
                <div className="preview-kicker">TU OPERACIÓN, EN UN VISTAZO</div>
                <div className="preview-heading">
                  <h3>Un buen día para enviar.</h3>
                  <span className="preview-avatar">N</span>
                </div>
                <div className="preview-stats">
                  <div>
                    <span>Recibidos</span>
                    <strong>
                      24 <Package size={16} />
                    </strong>
                    <small>Datos de demostración</small>
                  </div>
                  <div>
                    <span>En preparación</span>
                    <strong>
                      08 <Layers3 size={16} />
                    </strong>
                    <small>Listos para avanzar</small>
                  </div>
                  <div className="orange-stat">
                    <span>Despachados</span>
                    <strong>
                      16 <Truck size={16} />
                    </strong>
                    <small>Todo en movimiento</small>
                  </div>
                </div>
                <div className="preview-table">
                  <div className="preview-table-heading">
                    <strong>Últimos registros</strong>
                    <span>
                      Ver todos <ArrowUpRight size={12} />
                    </span>
                  </div>
                  <div className="preview-row muted">
                    <span>DESTINATARIO</span>
                    <span>TRANSPORTISTA</span>
                    <span>ESTADO</span>
                  </div>
                  {[
                    ['Cliente de ejemplo 01', 'Shalom', 'Empaquetado'],
                    ['Cliente de ejemplo 02', 'Marvisur', 'Recibido'],
                    ['Cliente de ejemplo 03', 'Olva Courier', 'En preparación'],
                  ].map((r, i) => (
                    <div className="preview-row" key={r[0]}>
                      <span>
                        <i className="preview-client">{i + 1}</i>
                        {r[0]}
                      </span>
                      <span>{r[1]}</span>
                      <b className={'mini-badge color-' + i}>{r[2]}</b>
                    </div>
                  ))}
                </div>
                <div className="preview-foot">
                  <span className="live-dot" /> Información organizada. Decisiones más simples.
                </div>
              </div>
            </div>
          </div>
          <div className="route-card">
            <div className="route-card-top">
              <div className="icon-disc orange">
                <Route size={23} />
              </div>
              <div>
                <small>UN FORMULARIO. MUCHAS POSIBILIDADES.</small>
                <strong>Tu negocio, conectado.</strong>
              </div>
              <ArrowUpRight size={20} />
            </div>
            <div className="route-line">
              <span />
              <i />
              <i />
              <i />
              <span>
                <MapPin size={16} />
              </span>
            </div>
            <div className="route-card-bottom">
              <span>Tus clientes</span>
              <span>Tu próximo destino</span>
            </div>
          </div>
          <span className="preview-note">Vista ilustrativa · datos de demostración</span>
        </div>
      </section>
      <section className="carriers-strip">
        <div className="wrap">
          <span>
            PENSADO PARA TUS
            <br />
            <strong>despachos de cada día</strong>
          </span>
          <div>
            SHALOM<small>Selección de agencias</small>
          </div>
          <div>
            MARVISUR<small>Selección de agencias</small>
          </div>
          <div>
            Olva <b>Courier</b>
            <small>Selección de agencias</small>
          </div>
          <p>
            Elige transportista y agencia.
            <br />
            Sin integración directa ni guías oficiales.
          </p>
        </div>
      </section>
      <section id="como-funciona" className="marketing-section wrap">
        <div className="section-intro">
          <div>
            <span className="eyebrow orange-text">SIMPLE DESDE EL PRIMER DÍA</span>
            <h2>
              De un enlace a un envío.
              <br />
              Así de claro.
            </h2>
          </div>
          <p>
            Menos mensajes sueltos, menos datos repetidos.
            <br />
            Un proceso que tu equipo y tus clientes entienden.
          </p>
        </div>
        <div className="steps">
          {[
            {
              n: '01',
              icon: Link2,
              title: 'Comparte tu formulario',
              text: 'Crea el espacio de tu negocio y comparte tu enlace personalizado con tus clientes.',
            },
            {
              n: '02',
              icon: ClipboardList,
              title: 'Recibe los datos completos',
              text: 'Tu cliente elige transportista y agencia, y registra la información para su envío.',
            },
            {
              n: '03',
              icon: Truck,
              title: 'Prepara tu siguiente despacho',
              text: 'Revisa tus pedidos, organiza la preparación y mantén sus estados internos al día.',
            },
          ].map((s) => (
            <article key={s.n}>
              <div className="step-top">
                <s.icon size={26} />
                <span>{s.n}</span>
              </div>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="funciones" className="features-section">
        <div className="wrap">
          <div className="section-intro">
            <div>
              <span className="eyebrow orange-text">UN ESPACIO PARA AVANZAR</span>
              <h2>
                Tu operación merece
                <br />
                estar en orden.
              </h2>
            </div>
            <Link className="text-link" to="/registro">
              Conoce tu nuevo espacio <ArrowUpRight size={18} />
            </Link>
          </div>
          <div className="feature-grid">
            <article className="feature-main">
              <div className="feature-icon">
                <LayoutDashboard />
              </div>
              <h3>
                Todo tu equipo. <br />
                Una sola dirección.
              </h3>
              <p>
                Pedidos, datos de clientes y estados internos reunidos en un panel claro. Cada
                empresa tiene su propio espacio y permisos.
              </p>
              <div className="feature-flow">
                <span>
                  <ClipboardList />
                  Recibido
                </span>
                <ArrowRight />
                <span>
                  <Package />
                  Preparando
                </span>
                <ArrowRight />
                <span>
                  <Truck />
                  Despachado
                </span>
              </div>
            </article>
            {[
              {
                icon: ShieldCheck,
                title: 'Cada negocio, su espacio',
                text: 'Acceso por empresa y permisos de colaboradores para trabajar con control.',
              },
              {
                icon: Route,
                title: 'Tu marca en cada formulario',
                text: 'Tu nombre, tu logo y un enlace propio para recibir la información de tus clientes.',
              },
              {
                icon: BarChart3,
                title: 'Una mirada más clara',
                text: 'Consulta tu actividad, organiza por transportista y exporta datos según tu plan.',
              },
              {
                icon: Zap,
                title: 'Menos pasos repetidos',
                text: 'Evita duplicados por reintentos y prepara etiquetas internas desde tus registros.',
              },
            ].map((f) => (
              <article key={f.title}>
                <div className="feature-icon">
                  <f.icon />
                </div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section id="planes" className="marketing-section wrap">
        <div className="center-intro">
          <span className="eyebrow orange-text">CRECE A TU RITMO</span>
          <h2>Un plan para cada etapa.</h2>
          <p>Empieza gratis. Encuentra más capacidad cuando tu negocio la necesite.</p>
        </div>
        <div className="plans-grid">
          {brand.plans.map((p, i) => (
            <article key={p.id} className={'plan ' + (i === 1 ? 'recommended' : '')}>
              {i === 1 && <div className="recommended-tag">PARA NEGOCIOS EN MOVIMIENTO</div>}
              <h3>{p.name}</h3>
              <p>{p.description}</p>
              <div className="plan-price">
                <small>S/</small>
                {p.price}
                <span>/ mes</span>
              </div>
              <Link to="/registro" className={'button ' + (i === 1 ? '' : 'secondary')}>
                {i === 0 ? 'Comenzar gratis' : 'Crear cuenta gratis'}
                <ArrowUpRight size={16} />
              </Link>
              <ul>
                {p.features.map((f) => (
                  <li key={f}>
                    <Check size={16} />
                    {f}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <p className="plans-note">
          Precios provisionales. No se realizan cobros. Los planes de pago requieren habilitación
          del administrador de RutaNova.
        </p>
      </section>
      <section className="faq-section wrap">
        <div>
          <span className="eyebrow orange-text">RESOLVAMOS TUS DUDAS</span>
          <h2>
            Claro desde
            <br />
            el comienzo.
          </h2>
          <p>
            Más orden para tu negocio,
            <br />
            sin complicar tus envíos.
          </p>
        </div>
        <div className="faq-list">
          {[
            [
              '¿RutaNova crea guías oficiales de transporte?',
              'Por ahora, RutaNova organiza datos y estados internos. La selección de agencias y las etiquetas internas no crean una guía ni ofrecen seguimiento oficial.',
            ],
            [
              '¿Mis clientes necesitan una cuenta?',
              'No. Solo abren el enlace público de tu negocio y completan sus datos de envío.',
            ],
            [
              '¿Puedo usar el logo de mi negocio?',
              'Sí. Puedes configurar tu nombre comercial, logo, datos del remitente y transportistas habilitados.',
            ],
            [
              '¿Puedo empezar sin pagar?',
              'Sí. El plan Gratis permite 30 registros mensuales y un administrador. No solicitamos tarjeta ni procesamos pagos.',
            ],
            [
              '¿Las agencias del catálogo están verificadas?',
              'El catálogo inicial contiene agencias ficticias identificadas como DEMO. El operador debe cargar un directorio autorizado y actualizado antes del uso comercial.',
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="cta-section wrap">
        <div>
          <span className="eyebrow">EL PRÓXIMO PASO EMPIEZA AQUÍ</span>
          <h2>
            Tu negocio no se detiene.
            <br />
            Tus envíos tampoco.
          </h2>
          <p>{brand.slogan}</p>
        </div>
        <Link to="/registro" className="button dark large">
          Crea tu cuenta gratis <ArrowUpRight size={20} />
        </Link>
      </section>
      <footer className="marketing-footer wrap">
        <div>
          <Logo light />
          <p>Hecho para negocios que siguen avanzando.</p>
        </div>
        <div>
          <Link to="/legal/privacidad">Privacidad</Link>
          <Link to="/legal/terminos">Términos</Link>
          <Link to="/legal/tratamiento">Tratamiento de datos</Link>
          <span>© {new Date().getFullYear()} RutaNova</span>
        </div>
      </footer>
    </div>
  );
}
