import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardList,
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
  AlertTriangle,
  CheckCircle2,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Logo, useLoad, useReveal } from './components';
import { planFeatures, type CommercialPlan } from './lib/plans';
import { brand } from './lib/brand';
import BillingCyclePicker from './BillingCyclePicker';
import { useSmoothScroll } from './lib/smooth-scroll';
import { annualSavingCents, type BillingCycle } from '../shared/plan-pricing';
function AccessLink({
  publicMode,
  to,
  className,
  children,
  enabled,
}: {
  publicMode: boolean;
  to: '/login' | '/registro';
  enabled: boolean;
  className?: string;
  children: ReactNode;
}) {
  if (publicMode && !enabled)
    return (
      <span
        className={className}
        role="link"
        aria-disabled="true"
        title="Disponible cuando se abra la aplicación"
      >
        {children}
      </span>
    );
  return publicMode ? (
    <a className={className} href={'https://app.rutanova.org.pe' + to}>
      {children}
    </a>
  ) : (
    <Link className={className} to={to}>
      {children}
    </Link>
  );
}
export default function Landing({ publicMode = false }: { publicMode?: boolean } = {}) {
  const [menu, setMenu] = useState(false);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const plans = useLoad<{ plans: CommercialPlan[] }>('/api/plans');
  const site = useLoad<{ appAccessEnabled: boolean; loginAccessEnabled?: boolean }>(
    publicMode ? '/api/site-config' : null,
  );
  const accessEnabled = !publicMode || site.data?.appAccessEnabled === true;
  const loginEnabled = accessEnabled || site.data?.loginAccessEnabled === true;
  useReveal(plans.data);
  const scrolled = useSmoothScroll();
  const delay = (d: number) => ({ '--d': d }) as CSSProperties;
  return (
    <div className="landing">
      <div className="rn-scroll-progress" aria-hidden="true" />
      <header className={'marketing-nav wrap' + (scrolled ? ' is-scrolled' : '')}>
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
          <AccessLink
            publicMode={publicMode}
            enabled={loginEnabled}
            className="login-link"
            to="/login"
          >
            Iniciar sesión <ArrowUpRight size={15} />
          </AccessLink>
          <AccessLink
            publicMode={publicMode}
            enabled={accessEnabled}
            className="button small"
            to="/registro"
          >
            {publicMode ? 'Registrarse' : 'Comenzar gratis'} <ArrowRight size={16} />
          </AccessLink>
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
        <div className="rn-aurora" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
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
            <AccessLink
              publicMode={publicMode}
              enabled={accessEnabled}
              className="button large"
              to="/registro"
            >
              {publicMode ? 'Comenzar ahora' : 'Empieza con tu negocio'} <ArrowRight size={19} />
            </AccessLink>
            <a className="button ghost large" href="#como-funciona">
              Ver cómo funciona <Route size={18} />
            </a>
          </div>
          {publicMode && !accessEnabled && (
            <small role="status">
              {loginEnabled
                ? 'Si ya tienes cuenta, inicia sesión.'
                : 'El registro y el acceso se habilitarán al abrir la aplicación.'}
            </small>
          )}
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

        <div className="hero-visual hero-visual-map">
          <LiveToasts />
          <img
            data-parallax="-0.06"
            src="/rutanova-mapa-integrado.webp"
            alt="Mapa de rutas de envíos de RutaNova en Perú"
            className="hero-map-image"
            width={1672}
            height={941}
            loading="eager"
            decoding="async"
          />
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
      <div className="rn-marquee" aria-label="Despacha a todo el Perú">
        <div className="rn-marquee-track">
          {[0, 1].map((copy) => (
            <div key={copy} aria-hidden={copy === 1 ? true : undefined}>
              {cities.map((city) => (
                <span key={city}>
                  <i /> {city}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <section className="marketing-section wrap rn-compare" aria-labelledby="antes-despues">
        <div className="center-intro" data-reveal>
          <span className="eyebrow orange-text">EL CAMBIO SE NOTA DESDE EL PRIMER PEDIDO</span>
          <h2 id="antes-despues">Del chat desordenado a un pedido listo para despachar.</h2>
          <p>Lo mismo que hoy te toma diez mensajes, tu cliente lo completa en un solo enlace.</p>
        </div>
        <div className="rn-compare-grid">
          <article className="rn-compare-card is-before" data-reveal="left">
            <small>
              <MessageCircle size={14} /> Así se pide hoy
            </small>
            <h3>Datos sueltos en el chat</h3>
            <div className="rn-chat">
              {[
                ['me', '¿Me pasas tu DNI y a qué agencia te lo mando?'],
                ['', 'shalom de arequipa creo 😅'],
                ['me', '¿Cuál sede? Hay varias…'],
                ['', 'la del centro, el dni te lo paso en la noche'],
                ['me', '¿Y quién recoge? ¿Tu número sigue siendo el mismo?'],
              ].map(([who, text], i) => (
                <div
                  key={text}
                  className={'rn-bubble ' + who}
                  style={{ '--b': i } as CSSProperties}
                >
                  {text}
                  <em>{['10:02', '10:41', '10:43', '13:15', '18:20'][i]}</em>
                </div>
              ))}
            </div>
            <div className="rn-chat-alert">
              <AlertTriangle size={16} /> Faltan datos y el paquete no sale hoy.
            </div>
          </article>
          <div className="rn-compare-arrow" aria-hidden="true">
            <span>
              <ArrowRight size={26} />
            </span>
          </div>
          <article className="rn-compare-card is-after" data-reveal="right">
            <small>
              <Sparkles size={14} /> Con RutaNova
            </small>
            <h3>Un pedido completo, en orden</h3>
            <div className="rn-order">
              <div className="rn-order-head">
                <strong>Pedido de ejemplo</strong>
                <span className="badge recibido">
                  <i />
                  Recibido
                </span>
              </div>
              <dl>
                {[
                  ['Destinatario', 'Cliente de ejemplo'],
                  ['Documento', 'DNI verificado'],
                  ['Transportista', 'Shalom'],
                  ['Agencia', 'Arequipa · sede Centro'],
                  ['Despacho', 'Según tu calendario'],
                ].map(([k, v], i) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt>{k}</dt>
                    <dd style={{ '--b': i } as CSSProperties}>{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="rn-order-steps" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <i key={i} style={{ '--b': i } as CSSProperties} />
                ))}
              </div>
            </div>
            <ul className="rn-after-points">
              <li>
                <CheckCircle2 size={16} /> Tu cliente llena todo desde su celular, sin cuenta.
              </li>
              <li>
                <CheckCircle2 size={16} /> Sabes qué preparar, qué empacar y qué ya salió.
              </li>
            </ul>
          </article>
        </div>
      </section>
      <section id="como-funciona" className="marketing-section wrap">
        <div className="section-intro" data-reveal>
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
        <HowItWorks />
      </section>
      <section id="funciones" className="features-section">
        <div className="wrap">
          <div className="section-intro" data-reveal>
            <div>
              <span className="eyebrow orange-text">UN ESPACIO PARA AVANZAR</span>
              <h2>
                Tu operación merece
                <br />
                estar en orden.
              </h2>
            </div>
            <AccessLink
              publicMode={publicMode}
              enabled={accessEnabled}
              className="text-link"
              to="/registro"
            >
              Conoce tu nuevo espacio <ArrowUpRight size={18} />
            </AccessLink>
          </div>
          <div className="feature-grid" onMouseMove={spotlight}>
            <article className="feature-main" data-reveal="zoom">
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
            ].map((f, i) => (
              <article key={f.title} data-reveal style={delay(i + 1)}>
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
        <div className="center-intro" data-reveal>
          <span className="eyebrow orange-text">CRECE A TU RITMO</span>
          <h2>Un plan para cada etapa.</h2>
          <p>Empieza con 30 pedidos válidos al mes. Con Pro, gestiona pedidos ilimitados.</p>
          <BillingCyclePicker
            value={billingCycle}
            onChange={setBillingCycle}
            annualAvailable={
              plans.data?.plans.some((p) => p.id !== 'gratis' && p.annualPriceCents != null) ??
              false
            }
          />
        </div>
        {plans.error && (
          <p role="status">Los planes no están disponibles temporalmente. Inténtalo más tarde.</p>
        )}
        <div className="plans-grid">
          {plans.data?.plans.map((p, i) => (
            <article
              key={p.id}
              className={'plan ' + (p.id === 'pro' ? 'recommended' : '')}
              data-reveal
              style={delay(i)}
            >
              {p.id === 'pro' && <div className="recommended-tag">PARA NEGOCIOS EN MOVIMIENTO</div>}
              <h3>{p.name}</h3>
              <p>{brand.plans.find((plan) => plan.id === p.id)?.description}</p>
              <div className="plan-price">
                <small>S/</small>
                {billingCycle === 'annual'
                  ? p.annualPriceCents == null
                    ? '—'
                    : p.annualPriceCents / 100
                  : p.price}
                <span>{billingCycle === 'annual' ? '/ año' : '/ mes'}</span>
              </div>
              {billingCycle === 'annual' && p.id !== 'gratis' && p.annualPriceCents != null && (
                <p>
                  <strong>2 meses gratis.</strong> Ahorra S/ {annualSavingCents(p) / 100} con un
                  pago único por 12 meses.
                </p>
              )}
              {p.id === 'gratis' ? (
                <AccessLink
                  publicMode={publicMode}
                  enabled={accessEnabled}
                  to="/registro"
                  className="button secondary"
                >
                  {publicMode ? 'Crear cuenta gratis' : 'Comenzar gratis'}
                  <ArrowUpRight size={16} />
                </AccessLink>
              ) : (
                <a
                  className={'button ' + (p.id === 'pro' ? '' : 'secondary')}
                  target="_blank"
                  rel="noopener noreferrer"
                  href={
                    'https://wa.me/51924868826?text=' +
                    encodeURIComponent(
                      `Hola, quiero solicitar el plan ${p.name} ${billingCycle === 'annual' ? 'anual' : 'mensual'} de RutaNova por S/ ${billingCycle === 'annual' ? (p.annualPriceCents ?? p.price * 100) / 100 : p.price}. Quisiera coordinar el pago y la activación.`,
                    )
                  }
                >
                  Consultar por WhatsApp <ArrowUpRight size={16} />
                </a>
              )}
              <ul>
                {planFeatures(p).map((f) => (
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
          Planes de pago: contratación por WhatsApp. Yape, Plin o transferencia según las
          instrucciones del operador. El plan se activa sólo tras verificar el pago y aprobarlo
          manualmente. No hay cobro automático. Pro conserva las protecciones técnicas contra abuso
          aunque no tenga un límite mensual comercial.
        </p>
      </section>
      <section className="faq-section wrap">
        <div data-reveal="left">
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
        <div className="faq-list" data-reveal="right">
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
      <section className="cta-section wrap" data-reveal="zoom">
        <div>
          <span className="eyebrow">EL PRÓXIMO PASO EMPIEZA AQUÍ</span>
          <h2>
            Tu negocio no se detiene.
            <br />
            Tus envíos tampoco.
          </h2>
          <p>{brand.slogan}</p>
        </div>
        <AccessLink
          publicMode={publicMode}
          enabled={accessEnabled}
          to="/registro"
          className="button dark large"
        >
          {publicMode ? 'Comenzar ahora' : 'Crea tu cuenta gratis'} <ArrowUpRight size={20} />
        </AccessLink>
      </section>
      <footer className="marketing-footer wrap">
        <div>
          <Logo light />
          <p>Hecho para negocios que siguen avanzando.</p>
        </div>
        <div>
          {publicMode ? (
            <>
              <a href="/legal/privacidad">Privacidad</a>
              <a href="/legal/terminos">Términos</a>
              <a href="/legal/tratamiento">Tratamiento de datos</a>
            </>
          ) : (
            <>
              <Link to="/legal/privacidad">Privacidad</Link>
              <Link to="/legal/terminos">Términos</Link>
              <Link to="/legal/tratamiento">Tratamiento de datos</Link>
            </>
          )}
          <span>© {new Date().getFullYear()} RutaNova</span>
        </div>
      </footer>
    </div>
  );
}

const cities = [
  'Lima',
  'Arequipa',
  'Trujillo',
  'Cusco',
  'Piura',
  'Chiclayo',
  'Huancayo',
  'Iquitos',
  'Pucallpa',
  'Tacna',
  'Puno',
  'Cajamarca',
  'Ica',
  'Tarapoto',
  'Ayacucho',
  'Huaraz',
];

/** Brillo que sigue al mouse dentro de cada tarjeta de funcionalidades. */
function spotlight(event: MouseEvent<HTMLDivElement>) {
  const card = (event.target as HTMLElement).closest('article');
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty('--mx', event.clientX - box.left + 'px');
  card.style.setProperty('--my', event.clientY - box.top + 'px');
}

const toastEvents = [
  {
    icon: ClipboardList,
    title: 'Nuevo pedido recibido',
    text: 'Arequipa · Shalom',
    tone: 'orange',
  },
  { icon: Check, title: 'Datos completos', text: 'DNI, celular y agencia', tone: 'green' },
  { icon: Package, title: 'Pedido empaquetado', text: 'Trujillo · Olva Courier', tone: 'amber' },
  { icon: Truck, title: 'Despachado hoy', text: 'Cusco · Marvisur', tone: 'ink' },
];

/** Avisos de ejemplo que aparecen sobre el mapa, uno tras otro. */
function LiveToasts() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % toastEvents.length), 2600);
    return () => window.clearInterval(timer);
  }, []);
  const event = toastEvents[index];
  return (
    <div className="rn-live" aria-hidden="true">
      <div className={'rn-live-toast tone-' + event.tone} key={index}>
        <span className="rn-live-icon">
          <event.icon size={18} />
        </span>
        <div>
          <strong>{event.title}</strong>
          <small>{event.text}</small>
        </div>
        <em>ahora</em>
      </div>
      <div className="rn-live-dots">
        {toastEvents.map((e, i) => (
          <i key={e.title} className={i === index ? 'on' : ''} />
        ))}
      </div>
    </div>
  );
}

const storySteps = [
  {
    n: '01',
    icon: Link2,
    title: 'Comparte tu formulario',
    text: 'Crea el espacio de tu negocio y comparte tu enlace personalizado por WhatsApp, Instagram o donde vendas.',
  },
  {
    n: '02',
    icon: ClipboardList,
    title: 'Recibe los datos completos',
    text: 'Tu cliente elige transportista y agencia, y registra la información para su envío desde su celular, sin crear cuenta.',
  },
  {
    n: '03',
    icon: Truck,
    title: 'Prepara tu siguiente despacho',
    text: 'Revisa tus pedidos, organiza la preparación, imprime etiquetas y mantén sus estados internos al día.',
  },
];

/** "Cómo funciona": los pasos avanzan con el scroll y el celular cambia de pantalla. */
function HowItWorks() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.step));
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    refs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return (
    <div className="rn-story">
      <div className="rn-story-steps">
        {storySteps.map((step, i) => (
          <article
            key={step.n}
            data-step={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            className={i === active ? 'is-active' : ''}
          >
            <div className="step-top">
              <step.icon size={26} />
              <span>{step.n}</span>
            </div>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </article>
        ))}
      </div>
      <div className="rn-story-stage" aria-hidden="true">
        <div className="rn-phone">
          <div className="rn-phone-notch" />
          <div className={'rn-screen' + (active === 0 ? ' on' : '')}>
            <div className="rn-screen-bar">
              <b>Tu negocio</b>
              <small>en línea</small>
            </div>
            <div className="rn-wa">
              <p className="me">¡Hola! Para enviarte tu pedido llena tus datos aquí 👇</p>
              <div className="rn-wa-link">
                <span>
                  <Link2 size={16} />
                </span>
                <div>
                  <strong>Formulario de envío</strong>
                  <small>rutanova.org.pe/form/tu-negocio</small>
                </div>
              </div>
              <p>¡Perfecto, ya lo lleno! 🙌</p>
            </div>
          </div>
          <div className={'rn-screen' + (active === 1 ? ' on' : '')}>
            <div className="rn-screen-bar light">
              <b>Datos de envío</b>
              <small>Paso 2 de 3</small>
            </div>
            <div className="rn-form">
              {['Nombre completo', 'DNI', 'Celular'].map((label) => (
                <label key={label}>
                  <small>{label}</small>
                  <span>
                    <Check size={13} /> Completo
                  </span>
                </label>
              ))}
              <small>Transportista</small>
              <div className="rn-chips">
                <span className="on">Shalom</span>
                <span>Olva</span>
                <span>Marvisur</span>
              </div>
              <label>
                <small>Agencia de destino</small>
                <span>Arequipa · Centro</span>
              </label>
              <button type="button" tabIndex={-1}>
                Enviar mis datos
              </button>
            </div>
          </div>
          <div className={'rn-screen' + (active === 2 ? ' on' : '')}>
            <div className="rn-screen-bar light">
              <b>Tus envíos</b>
              <small>Hoy</small>
            </div>
            <div className="rn-list">
              {[
                ['Cliente A', 'Arequipa · Shalom', 'recibido', 'Recibido'],
                ['Cliente B', 'Trujillo · Olva', 'preparacion', 'En preparación'],
                ['Cliente C', 'Cusco · Marvisur', 'despachado', 'Despachado'],
              ].map(([name, place, status, label]) => (
                <div key={name}>
                  <span className="rn-avatar">{name.slice(-1)}</span>
                  <div>
                    <strong>{name}</strong>
                    <small>{place}</small>
                  </div>
                  <span className={'badge ' + status}>
                    <i />
                    {label}
                  </span>
                </div>
              ))}
              <div className="rn-label">
                <Package size={18} />
                <div>
                  <strong>Etiqueta lista</strong>
                  <small>PDF térmico · QR</small>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="rn-story-dots">
          {storySteps.map((step, i) => (
            <i key={step.n} className={i === active ? 'on' : ''} />
          ))}
        </div>
      </div>
    </div>
  );
}
