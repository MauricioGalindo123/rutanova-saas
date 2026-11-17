import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bike, Download, RotateCcw, Truck } from 'lucide-react';
import { Field, Logo, Notice } from './components';
import FulfillmentCalendar from './FulfillmentCalendar';
import { defaultSchedule, DELIVERY_COST_NOTICE, formatScheduledDate } from '../shared/fulfillment';
import { DEMO_SLUG } from '../shared/demo';
import {
  findUbigeo,
  ubigeoDepartments,
  ubigeoDistricts,
  ubigeoProvinces,
} from '../shared/peru-ubigeo';
import './demo-showcase.css';

type ExampleMethod = 'shalom' | 'marvisur' | 'delivery';
type ExampleStatus = 'recibido' | 'preparando' | 'listo';
interface ExampleAgency {
  id: string;
  method: Exclude<ExampleMethod, 'delivery'>;
  name: string;
  address: string;
  ubigeo: string;
}
interface ExampleCard {
  reference: string;
  method: ExampleMethod;
  destination: string;
  date: string;
  status: ExampleStatus;
}
const agencies: readonly ExampleAgency[] = [
  {
    id: 'ficticio-shalom-huancayo',
    method: 'shalom',
    name: 'DEMO Shalom · punto ficticio Huancayo',
    address: 'DEMO — dirección ficticia 100',
    ubigeo: '120101',
  },
  {
    id: 'ficticio-shalom-chiclayo',
    method: 'shalom',
    name: 'DEMO Shalom · punto ficticio Chiclayo',
    address: 'DEMO — dirección ficticia 200',
    ubigeo: '140101',
  },
  {
    id: 'ficticio-marvisur-arequipa',
    method: 'marvisur',
    name: 'DEMO Marvisur · punto ficticio Arequipa',
    address: 'DEMO — dirección ficticia 300',
    ubigeo: '040101',
  },
  {
    id: 'ficticio-marvisur-lima',
    method: 'marvisur',
    name: 'DEMO Marvisur · punto ficticio Lima',
    address: 'DEMO — dirección ficticia 400',
    ubigeo: '150101',
  },
];
const methodLabels: Record<ExampleMethod, string> = {
  shalom: 'Shalom',
  marvisur: 'Expreso Marvisur',
  delivery: 'Delivery propio',
};
const stages: readonly {
  id: ExampleStatus;
  name: string;
  next: ExampleStatus;
  nextName: string;
}[] = [
  { id: 'recibido', name: 'Recibidos', next: 'preparando', nextName: 'Preparando' },
  { id: 'preparando', name: 'Preparando', next: 'listo', nextName: 'Listos' },
  { id: 'listo', name: 'Listos', next: 'recibido', nextName: 'Recibidos' },
];
const initialCards = (): ExampleCard[] => [
  {
    reference: 'DEMO-RN-001',
    method: 'delivery',
    destination: 'MIRAFLORES · Dirección ficticia 123',
    date: '',
    status: 'recibido',
  },
  {
    reference: 'DEMO-RN-002',
    method: 'shalom',
    destination: 'Punto ficticio de Huancayo',
    date: '',
    status: 'preparando',
  },
  {
    reference: 'DEMO-RN-003',
    method: 'marvisur',
    destination: 'Punto ficticio de Arequipa',
    date: '',
    status: 'listo',
  },
];
const initialCoverage = ['150122', '150104'];
const demoSchedule = {
  ...defaultSchedule(),
  cutoffTime: '18:00',
  maxAdvanceDays: 30,
  timeZone: 'America/Lima',
};

function destinationLabel(code: string) {
  const district = findUbigeo(code);
  return district ? [district.department, district.province, district.district].join(' · ') : '';
}
function downloadBlob(bytes: Uint8Array, filename: string, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DemoShowcase() {
  const [company, setCompany] = useState('Tienda DEMO Centro');
  const [method, setMethod] = useState<ExampleMethod>('shalom');
  const [agencyId, setAgencyId] = useState(agencies[0].id);
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [cards, setCards] = useState(initialCards);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [coverage, setCoverage] = useState(initialCoverage);
  const [departmentCode, setDepartmentCode] = useState('15');
  const [provinceCode, setProvinceCode] = useState('1501');
  const [districtCode, setDistrictCode] = useState('150122');
  const [deliveryCode, setDeliveryCode] = useState('150122');
  const [flatRate, setFlatRate] = useState(false);
  const [fee, setFee] = useState('20.00');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [qr, setQr] = useState('');
  const nextReference = useRef(4);
  const example = useRef<HTMLElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const eligibleAgencies = agencies.filter((agency) => agency.method === method);
  const query = search.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-PE').trim();
  const visibleAgencies = eligibleAgencies.filter((agency) =>
    [agency.name, agency.address, destinationLabel(agency.ubigeo)]
      .join(' ')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase('es-PE')
      .includes(query),
  );
  const selectedAgency = eligibleAgencies.find((agency) => agency.id === agencyId);
  const selectedDeliveryCode = coverage.includes(deliveryCode) ? deliveryCode : coverage[0] || '';
  const destination =
    method === 'delivery'
      ? destinationLabel(selectedDeliveryCode)
      : selectedAgency
        ? destinationLabel(selectedAgency.ubigeo)
        : '';

  function chooseMethod(next: ExampleMethod) {
    setMethod(next);
    setAgencyId(agencies.find((agency) => agency.method === next)?.id || '');
    setSearch('');
    setError('');
    setFeedback('');
  }
  function createCard() {
    setFeedback('');
    if (!date || !destination) {
      setError(
        !date
          ? 'Elige una fecha en el calendario de ejemplo.'
          : 'Elige un destino ficticio para continuar.',
      );
      requestAnimationFrame(() =>
        example.current
          ?.querySelector<HTMLElement>(!date ? '[data-field="scheduledDate"]' : 'select')
          ?.focus(),
      );
      return;
    }
    if (cards.length >= 8) return;
    const reference = 'DEMO-RN-' + String(nextReference.current++).padStart(3, '0');
    setCards((current) => [
      ...current,
      {
        reference,
        method,
        destination:
          method === 'delivery' ? destination + ' · Dirección ficticia 123' : selectedAgency!.name,
        date,
        status: 'recibido',
      },
    ]);
    setError('');
    setFeedback(
      reference + ' se añadió al tablero de ejemplo. No se registró ni se envió un pedido real.',
    );
  }
  function moveCard(reference: string, status: ExampleStatus, label: string) {
    setCards((current) =>
      current.map((card) => (card.reference === reference ? { ...card, status } : card)),
    );
    setFeedback(reference + ' pasó a ' + label.toLowerCase() + ' en esta simulación.');
    requestAnimationFrame(() =>
      board.current
        ?.querySelector<HTMLButtonElement>('[data-demo-card="' + reference + '"] [data-demo-move]')
        ?.focus(),
    );
  }
  function reset() {
    setCompany('Tienda DEMO Centro');
    setMethod('shalom');
    setAgencyId(agencies[0].id);
    setSearch('');
    setDate('');
    setNow(new Date());
    setCards(initialCards());
    setError('');
    setCoverage(initialCoverage);
    setDepartmentCode('15');
    setProvinceCode('1501');
    setDistrictCode('150122');
    setDeliveryCode('150122');
    setFlatRate(false);
    setFee('20.00');
    setQr('');
    setExportError('');
    nextReference.current = 4;
    setFeedback('Ejemplo reiniciado. Los cambios de este recorrido sólo viven en esta página.');
  }
  async function download(kind: 'pdf' | 'qr') {
    if (exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const labels = await import('./demo-label');
      if (kind === 'pdf')
        downloadBlob(await labels.createDemoLabelPdf(), 'RutaNova-etiqueta-DEMO.pdf');
      else {
        const source = await labels.createDemoQrPng();
        setQr(source);
        const encoded = source.slice(source.indexOf(',') + 1);
        const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
        downloadBlob(bytes, 'RutaNova-QR-DEMO.png', 'image/png');
      }
    } catch {
      setExportError('No pudimos preparar el archivo de ejemplo. Inténtalo otra vez.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="demo-showcase">
      <header className="ds-header">
        <Logo />
        <span className="ds-demo-tag">Recorrido DEMO</span>
        <button
          className="button secondary small"
          type="button"
          onClick={reset}
          disabled={exporting}
        >
          <RotateCcw size={16} aria-hidden="true" />
          Reiniciar ejemplo
        </button>
      </header>
      <main className="ds-main">
        <section className="ds-intro" aria-labelledby="ds-title">
          <p className="ds-eyebrow">Tus envíos, en orden</p>
          <h1 id="ds-title">Del formulario al pedido organizado.</h1>
          <p>
            RutaNova ayuda a tu negocio a recibir solicitudes, preparar entregas y mantener cada
            envío a la vista. Explora el proceso con datos ficticios.
          </p>
          <Notice>
            Simulación interactiva: no crea pedidos reales, no consulta transportistas y no guarda
            tus cambios al salir de esta página.
          </Notice>
          <div className="ds-intro-actions">
            <a className="button" href="#demo-formulario">
              Explorar el ejemplo
              <ArrowRight size={17} aria-hidden="true" />
            </a>
            <Link className="button secondary" to={'/form/' + DEMO_SLUG}>
              Probar formulario con invitación
            </Link>
          </div>
          <small>
            El formulario de prueba es un recorrido separado con invitación, verificación de
            seguridad y cupo limitado.
          </small>
        </section>
        <nav className="ds-step-nav" aria-label="Secciones del recorrido">
          <a href="#demo-formulario">1. Formulario</a>
          <a href="#demo-tablero">2. Tablero</a>
          <a href="#demo-configuracion">3. Tu negocio</a>
          <a href="#demo-etiqueta">4. Etiqueta y QR</a>
        </nav>
        <section
          className="ds-section"
          id="demo-formulario"
          aria-labelledby="ds-form-title"
          ref={example}
        >
          <div className="ds-section-heading">
            <span className="ds-step">01</span>
            <div>
              <h2 id="ds-form-title">Tu cliente agenda su envío</h2>
              <p>
                Prueba los métodos y una fecha. Todos los puntos de este ejemplo son inventados.
              </p>
            </div>
          </div>
          <div className="ds-form-preview" data-demo-public-preview>
            <header>
              <span className="ds-business-icon" aria-hidden="true">
                DEMO
              </span>
              <div>
                <strong>{company}</strong>
                <span>Agenda tu envío · ejemplo ficticio</span>
              </div>
            </header>
            <div className="ds-example-person">
              <strong>Destinatario DEMO</strong>
              <span>WhatsApp ficticio: +51 000000000</span>
              <small>Usamos una ficha fija para que no introduzcas datos personales.</small>
            </div>
            <fieldset className="ds-methods">
              <legend>Elige un método de ejemplo</legend>
              <div>
                {(['shalom', 'marvisur', 'delivery'] as const).map((item) => (
                  <label key={item} className={method === item ? 'is-selected' : undefined}>
                    <input
                      type="radio"
                      name="demo-method"
                      value={item}
                      checked={method === item}
                      onChange={() => chooseMethod(item)}
                    />
                    {item === 'delivery' ? (
                      <Bike size={20} aria-hidden="true" />
                    ) : (
                      <Truck size={20} aria-hidden="true" />
                    )}
                    <span>{methodLabels[item]}</span>
                    <small>Ejemplo</small>
                  </label>
                ))}
              </div>
            </fieldset>
            {method === 'delivery' ? (
              <div className="ds-destination">
                <Field label="Distrito de entrega (ejemplo)">
                  <select
                    value={selectedDeliveryCode}
                    onChange={(event) => setDeliveryCode(event.target.value)}
                  >
                    <option value="">Selecciona un distrito de ejemplo</option>
                    {coverage.map((code) => (
                      <option value={code} key={code}>
                        {destinationLabel(code)}
                      </option>
                    ))}
                  </select>
                </Field>
                <p>DEMO — dirección ficticia 123</p>
                <Notice>{DELIVERY_COST_NOTICE}</Notice>
                {!coverage.length && (
                  <p role="status">
                    Agrega un distrito en la configuración de ejemplo para probar delivery.
                  </p>
                )}
              </div>
            ) : (
              <div className="ds-destination">
                <Field label="Busca una ciudad o agencia ficticia">
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setAgencyId('');
                      setError('');
                    }}
                    placeholder="Huancayo, Chiclayo, Arequipa…"
                  />
                </Field>
                <Field label="Agencia de demostración">
                  <select
                    value={visibleAgencies.some((agency) => agency.id === agencyId) ? agencyId : ''}
                    onChange={(event) => {
                      setAgencyId(event.target.value);
                      setError('');
                    }}
                  >
                    <option value="">Selecciona un punto ficticio</option>
                    {visibleAgencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {!visibleAgencies.length && (
                  <p role="status">
                    No hay coincidencias en estos pocos ejemplos. Prueba otra ciudad.
                  </p>
                )}
                {selectedAgency && (
                  <div className="ds-fictitious-point">
                    <strong>{selectedAgency.name}</strong>
                    <p>{destination}</p>
                    <p>{selectedAgency.address}</p>
                    <small>
                      Agencia inventada para esta simulación. No acredita cobertura, operación ni
                      recojo de {methodLabels[method]}.
                    </small>
                  </div>
                )}
              </div>
            )}
            <FulfillmentCalendar
              key={method + ':' + now.getTime()}
              schedule={demoSchedule}
              value={date}
              onChange={(value) => {
                setDate(value);
                setError('');
              }}
              now={now}
              delivery={method === 'delivery'}
            />
            <small className="ds-calendar-caption">
              Calendario de ejemplo: hora de corte 18:00, zona America/Lima. No reserva una entrega.
            </small>
            {error && <Notice kind="error">{error}</Notice>}
            <button
              className="button"
              type="button"
              onClick={createCard}
              disabled={cards.length >= 8}
            >
              Crear tarjeta de ejemplo
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            <small>
              {cards.length >= 8
                ? 'Llegaste a ocho tarjetas ficticias. Reinicia el ejemplo para continuar.'
                : 'Sólo modifica el tablero de esta página; no registra una solicitud.'}
            </small>
          </div>
        </section>
        <section className="ds-section" id="demo-tablero" aria-labelledby="ds-board-title">
          <div className="ds-section-heading">
            <span className="ds-step">02</span>
            <div>
              <h2 id="ds-board-title">Organiza la preparación</h2>
              <p>
                Mueve una tarjeta para ver cómo cambia de etapa. Este tablero es una simulación en
                memoria.
              </p>
            </div>
          </div>
          <div className="ds-live-feedback" role="status" aria-live="polite">
            {feedback}
          </div>
          <div className="ds-board" ref={board}>
            {stages.map((stage) => (
              <section
                className="ds-column"
                key={stage.id}
                aria-label={'Etapa de ejemplo: ' + stage.name}
              >
                <h3>
                  {stage.name}
                  <span>{cards.filter((card) => card.status === stage.id).length}</span>
                </h3>
                {cards
                  .filter((card) => card.status === stage.id)
                  .map((card) => (
                    <article
                      className="ds-order-card"
                      key={card.reference}
                      data-demo-card={card.reference}
                    >
                      <div>
                        <strong>{card.reference}</strong>
                        <span className="ds-fictitious-tag">Ficticio</span>
                      </div>
                      <h4>Destinatario DEMO</h4>
                      <p>{methodLabels[card.method]}</p>
                      <p>{card.destination}</p>
                      <small>
                        {card.date
                          ? formatScheduledDate(card.date)
                          : 'Fecha por elegir en el ejemplo'}
                      </small>
                      <button
                        className="button secondary small"
                        type="button"
                        data-demo-move
                        aria-label={'Mover ' + card.reference + ' a ' + stage.nextName}
                        onClick={() => moveCard(card.reference, stage.next, stage.nextName)}
                      >
                        Mover a {stage.nextName.toLowerCase()}
                        <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </article>
                  ))}
                {!cards.some((card) => card.status === stage.id) && (
                  <p className="ds-empty">Sin tarjetas de ejemplo en esta etapa.</p>
                )}
              </section>
            ))}
          </div>
        </section>
        <section
          className="ds-section"
          id="demo-configuracion"
          aria-labelledby="ds-config-title"
          data-demo-settings
        >
          <div className="ds-section-heading">
            <span className="ds-step">03</span>
            <div>
              <h2 id="ds-config-title">Adáptalo a tu negocio</h2>
              <p>Vista administrativa simulada. Los cambios sólo afectan este recorrido.</p>
            </div>
          </div>
          <div className="ds-config-grid">
            <div className="ds-config-panel">
              <Field label="Nombre del negocio de ejemplo">
                <select value={company} onChange={(event) => setCompany(event.target.value)}>
                  <option>Tienda DEMO Centro</option>
                  <option>Negocio DEMO Norte</option>
                </select>
              </Field>
              <strong>Cobertura de delivery de ejemplo</strong>
              <p>
                Las ubicaciones son oficiales; la cobertura seleccionada es ficticia. Elige hasta
                cinco distritos.
              </p>
              <div className="ds-geography">
                <Field label="Departamento del ejemplo">
                  <select
                    value={departmentCode}
                    onChange={(event) => {
                      setDepartmentCode(event.target.value);
                      setProvinceCode('');
                      setDistrictCode('');
                    }}
                  >
                    <option value="">Selecciona un departamento</option>
                    {ubigeoDepartments().map((item) => (
                      <option value={item.code} key={item.code}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Provincia del ejemplo">
                  <select
                    value={provinceCode}
                    disabled={!departmentCode}
                    onChange={(event) => {
                      setProvinceCode(event.target.value);
                      setDistrictCode('');
                    }}
                  >
                    <option value="">Selecciona una provincia</option>
                    {ubigeoProvinces(departmentCode).map((item) => (
                      <option value={item.code} key={item.code}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Distrito del ejemplo">
                <select
                  value={districtCode}
                  disabled={!provinceCode}
                  onChange={(event) => setDistrictCode(event.target.value)}
                >
                  <option value="">Selecciona un distrito</option>
                  {ubigeoDistricts(provinceCode).map((item) => (
                    <option value={item.code} key={item.code}>
                      {item.district}
                    </option>
                  ))}
                </select>
              </Field>
              <button
                className="button secondary small"
                type="button"
                disabled={!districtCode || coverage.includes(districtCode) || coverage.length >= 5}
                onClick={() => setCoverage((current) => [...current, districtCode])}
              >
                Agregar distrito al ejemplo
              </button>
              <ul className="ds-coverage-list">
                {coverage.map((code) => (
                  <li key={code}>
                    <span>{destinationLabel(code)}</span>
                    <button
                      type="button"
                      aria-label={'Quitar ' + destinationLabel(code) + ' del ejemplo'}
                      onClick={() =>
                        setCoverage((current) => current.filter((item) => item !== code))
                      }
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="ds-config-panel ds-internal-fee">
              <strong>Tarifa plana interna · ejemplo</strong>
              <p>
                Esta opción pertenece a la administración del negocio. El comprador sólo ve “Costo
                de delivery por confirmar”.
              </p>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={flatRate}
                  onChange={(event) => setFlatRate(event.target.checked)}
                />
                <span>Mostrar tarifa interna simulada</span>
              </label>
              {flatRate && (
                <Field label="Tarifa plana interna del ejemplo (S/)">
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step="0.01"
                    inputMode="decimal"
                    value={fee}
                    onChange={(event) => setFee(event.target.value)}
                  />
                </Field>
              )}
              <small>
                No se guarda ni se aplica a pedidos reales. Nunca se publica en el formulario de
                ejemplo.
              </small>
            </div>
          </div>
        </section>
        <section className="ds-section" id="demo-etiqueta" aria-labelledby="ds-label-title">
          <div className="ds-section-heading">
            <span className="ds-step">04</span>
            <div>
              <h2 id="ds-label-title">Prepara una etiqueta interna</h2>
              <p>
                Descarga un PDF o QR real con contenido fijo y ficticio. No es una guía de
                transporte ni permite rastrear un envío.
              </p>
            </div>
          </div>
          <div className="ds-label-panel">
            <div>
              <strong>DEMO-RN-001 · Destinatario DEMO</strong>
              <p>
                El QR contiene texto de demostración. No incluye un enlace privado, credenciales ni
                información personal.
              </p>
              <div className="ds-download-actions">
                <button
                  className="button"
                  type="button"
                  disabled={exporting}
                  onClick={() => void download('pdf')}
                >
                  <Download size={17} aria-hidden="true" />
                  {exporting ? 'Preparando archivo…' : 'Descargar etiqueta PDF'}
                </button>
                <button
                  className="button secondary"
                  type="button"
                  disabled={exporting}
                  onClick={() => void download('qr')}
                >
                  Descargar QR de ejemplo
                </button>
              </div>
              {exportError && <Notice kind="error">{exportError}</Notice>}
            </div>
            {qr && (
              <img
                src={qr}
                width={180}
                height={180}
                alt="QR ficticio de RutaNova; contiene sólo texto DEMO sin enlace"
              />
            )}
          </div>
        </section>
        <aside className="ds-contact" aria-label="Conoce RutaNova">
          <div>
            <h2>Prueba el siguiente paso</h2>
            <p>
              Para ensayar un registro protegido, solicita una invitación individual al formulario
              de prueba.
            </p>
          </div>
          <div className="ds-intro-actions">
            <Link className="button" to={'/form/' + DEMO_SLUG}>
              Abrir formulario con invitación
            </Link>
            <a
              className="button secondary"
              href="https://wa.me/51924868826"
              target="_blank"
              rel="noopener noreferrer"
            >
              Consultar por RutaNova
            </a>
          </div>
        </aside>
      </main>
      <footer className="ds-footer">
        <span>RutaNova · Demostración con datos ficticios</span>
        <Link to="/legal/privacidad">Privacidad</Link>
        <Link to="/legal/terminos">Términos</Link>
      </footer>
    </div>
  );
}
