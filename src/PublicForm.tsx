import { DEMO_PROFILES } from '../shared/demo';
import './operations.css';
import RutaNovaPromotion from './RutaNovaPromotion';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  ShieldCheck,
  PackageCheck,
  MapPin,
  MessageCircle,
  Copy,
} from 'lucide-react';
import { Field, Logo, Notice, Spinner, useLoad, useDebouncedValue } from './components';
import { api, json, ApiError, type Agency, type Carrier, type WhatsAppSummary } from './lib/api';
import {
  buildWhatsAppUrl,
  availability,
  defaultFulfillment,
  DELIVERY_COST_NOTICE,
  DELIVERY_COST_PENDING,
  type PublicFulfillmentSettings,
} from '../shared/fulfillment';
import FulfillmentCalendar from './FulfillmentCalendar';
import { TurnstileChallenge } from './TurnstileChallenge';
interface SubmissionProtection {
  formToken: string;
  expiresAt: string;
  minimumSubmitAt: string;
  turnstileSiteKey: string | null;
}
interface PublicAgencies {
  agencies: Agency[];
  total: number;
  page: number;
  pageSize: number;
  departments: string[];
  provinces: string[];
  districts: string[];
  catalog?: { lastSyncedAt?: string | null; filterScope?: 'page'; providerTotal?: number };
  proximity?: { mode: 'straight-line'; filtersExpanded: boolean; coordinatesMissing: number };
}
interface PublicData {
  logisticsMode?: 'direct-synthetic' | 'direct-live';
  tenant: {
    name: string;
    slug: string;
    phone: string;
    logoUrl?: string;
    publicContact?: {
      email: string | null;
      address: string | null;
      whatsapp: { countryCode: string; number: string } | null;
    };
    fulfillment: PublicFulfillmentSettings;
  };
  serverNow: string;
  carriers: Carrier[];
  agencies: Agency[];
  submissionProtection: SubmissionProtection;
}
interface NearbyPosition {
  latitude: number;
  longitude: number;
  scope: string;
}
function useNearbyAgencyDirectory(path: string | null, position: NearbyPosition | null) {
  const [result, setResult] = useState<{ key: string; data: PublicAgencies } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latitude = position?.latitude;
  const longitude = position?.longitude;
  // The request identity is memory-only; browser coordinates never enter a URL or storage.
  const key =
    path && latitude !== undefined && longitude !== undefined
      ? path + '|' + latitude + '|' + longitude
      : null;
  useEffect(() => {
    if (!path || !key || latitude === undefined || longitude === undefined) {
      setResult(null);
      setFailure(null);
      setSettledKey(null);
      setPending(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setPending(true);
    setFailure(null);
    api<PublicAgencies>(path, {
      method: 'POST',
      body: json({ latitude, longitude }),
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (alive) setResult({ key, data });
      })
      .catch((error: Error) => {
        if (alive && error.name !== 'AbortError') setFailure({ key, message: error.message });
      })
      .finally(() => {
        if (alive) {
          setSettledKey(key);
          setPending(false);
        }
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [path, key, latitude, longitude, attempt]);
  return {
    data: key && result?.key === key ? result.data : null,
    error: key && failure?.key === key ? failure.message : '',
    loading: !!key && (pending || settledKey !== key),
    reload: () => setAttempt((value) => value + 1),
  };
}
const emptyLocation = { department: '', province: '', district: '', carrierId: '', agencyId: '' };
function storedReference(key: string): string {
  try {
    return sessionStorage.getItem(key + ':reference') || '';
  } catch {
    return '';
  }
}
function storedDelivery(key: string): boolean {
  try {
    return sessionStorage.getItem(key + ':deliveryMethod') === 'delivery';
  } catch {
    return false;
  }
}
function storedRetry(key: string): { signature: string; key: string } {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key + ':retry') || 'null');
    if (stored && typeof stored.signature === 'string' && typeof stored.key === 'string')
      return stored;
  } catch {
    /* Private browser storage may be unavailable. */
  }
  return { signature: '', key: crypto.randomUUID() };
}
export default function PublicForm({
  demoMode = false,
  onDemoRegistered,
}: { demoMode?: boolean; onDemoRegistered?: () => void } = {}) {
  const [profileId, setProfileId] = useState<string>(DEMO_PROFILES[0].id);
  const demoProfile = DEMO_PROFILES.find((p) => p.id === profileId) || DEMO_PROFILES[0];
  const { slug } = useParams();
  const storageKey = 'rutanova:public:' + slug;
  const { data, error, loading, reload } = useLoad<PublicData>(
    '/api/public/' + encodeURIComponent(slug || ''),
  );
  const [location, setLocation] = useState(emptyLocation);
  const [method, setMethod] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [dateNotice, setDateNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [submitError, setSubmitError] = useState('');
  const [needsAgencyRefresh, setNeedsAgencyRefresh] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const protection = useRef<SubmissionProtection | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [challengeAttempt, setChallengeAttempt] = useState(0);
  const [agencySearch, setAgencySearch] = useState('');
  const debouncedAgencySearch = useDebouncedValue(agencySearch);
  const [agencyPage, setAgencyPage] = useState(1);
  const [selectedAgency, setSelectedAgency] = useState<Agency | null>(null);
  const [nearbyPosition, setNearbyPosition] = useState<NearbyPosition | null>(null);
  const [geolocationPending, setGeolocationPending] = useState(false);
  const [geolocationError, setGeolocationError] = useState('');
  const geolocationAttempt = useRef(0);
  const geolocationScope = useRef('');
  geolocationScope.current = storageKey + ':' + method;
  useEffect(
    () => () => {
      geolocationAttempt.current++;
    },
    [],
  );
  const [confirmation, setConfirmation] = useState(() => storedReference(storageKey));
  const [confirmationDelivery, setConfirmationDelivery] = useState(() =>
    storedDelivery(storageKey),
  );
  const [summary, setSummary] = useState<WhatsAppSummary | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const retry = useRef(storedRetry(storageKey));
  useEffect(() => {
    setConfirmation(storedReference(storageKey));
    setConfirmationDelivery(storedDelivery(storageKey));
    setSummary(null);
    geolocationAttempt.current++;
    setNearbyPosition(null);
    setGeolocationPending(false);
    setGeolocationError('');
    setLocation(emptyLocation);
    setMethod('');
    setScheduledDate('');
    retry.current = storedRetry(storageKey);
  }, [storageKey]);
  useEffect(() => {
    protection.current = data?.submissionProtection || null;
  }, [data?.submissionProtection]);
  const offset = useRef(0);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    if (data?.serverNow) {
      offset.current = Date.parse(data.serverNow) - Date.now();
      setNow(new Date(Date.now() + offset.current));
    }
  }, [data?.serverNow]);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      const current = Date.now() + offset.current;
      setNow(new Date(current));
      timer = window.setTimeout(tick, 60000 - (current % 60000) + 20);
    };
    const refresh = () => {
      window.clearTimeout(timer);
      tick();
      reload();
    };
    tick();
    const visibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [data?.serverNow]);
  const fulfillment = data?.tenant.fulfillment || defaultFulfillment();
  const isDelivery = method === 'delivery';
  const schedule = isDelivery ? fulfillment.delivery.schedule : fulfillment.dispatchSchedule;
  const isDirectMode =
    ['shalom', 'marvisur'].includes(method) &&
    (data?.logisticsMode === 'direct-synthetic' || data?.logisticsMode === 'direct-live');
  const canUseNearby = !!method && !isDelivery && !isDirectMode && !demoMode;
  const nearbyActive = canUseNearby && nearbyPosition?.scope === geolocationScope.current;
  const requestedPageSize = isDirectMode ? 20 : 50;
  const agencyQuery = new URLSearchParams({
    browse: '1',
    carrierId: method,
    ...(!isDirectMode
      ? {
          department: location.department,
          province: location.province,
          district: location.district,
          q: debouncedAgencySearch,
        }
      : {}),
    page: String(agencyPage),
    pageSize: String(requestedPageSize),
  });
  const manualDirectory = useLoad<PublicAgencies>(
    !nearbyActive &&
      method &&
      !isDelivery &&
      (isDirectMode || agencySearch === debouncedAgencySearch)
      ? '/api/public/' + encodeURIComponent(slug || '') + '/agencies?' + agencyQuery
      : null,
  );
  const nearbyQuery = new URLSearchParams({
    browse: '1',
    carrierId: method,
    q: debouncedAgencySearch,
    page: String(agencyPage),
    pageSize: String(requestedPageSize),
  });
  const nearbyDirectory = useNearbyAgencyDirectory(
    nearbyActive && agencySearch === debouncedAgencySearch
      ? '/api/public/' + encodeURIComponent(slug || '') + '/agencies/nearby?' + nearbyQuery
      : null,
    nearbyActive ? nearbyPosition : null,
  );
  const directory = nearbyActive ? nearbyDirectory : manualDirectory;
  const directoryLoading =
    directory.loading || (!isDirectMode && agencySearch !== debouncedAgencySearch);
  function clearNearby() {
    geolocationAttempt.current++;
    setNearbyPosition(null);
    setGeolocationPending(false);
    setGeolocationError('');
    setAgencyPage(1);
    setSelectedAgency(null);
    setLocation({ ...emptyLocation, carrierId: isDelivery ? '' : method });
  }
  function locateNearby() {
    if (!canUseNearby || geolocationPending) return;
    const currentAttempt = ++geolocationAttempt.current;
    const currentScope = geolocationScope.current;
    setGeolocationError('');
    setNearbyPosition(null);
    if (!navigator.geolocation) {
      setGeolocationError(
        'Tu navegador no ofrece ubicación. Puedes continuar con la búsqueda manual.',
      );
      return;
    }
    setGeolocationPending(true);
    const current = () =>
      geolocationAttempt.current === currentAttempt && geolocationScope.current === currentScope;
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (!current()) return;
          setGeolocationPending(false);
          if (
            !Number.isFinite(coords.latitude) ||
            !Number.isFinite(coords.longitude) ||
            Math.abs(coords.latitude) > 90 ||
            Math.abs(coords.longitude) > 180
          ) {
            setGeolocationError('La ubicación recibida no es válida. Puedes buscar manualmente.');
            return;
          }
          setAgencyPage(1);
          setSelectedAgency(null);
          setLocation({ ...emptyLocation, carrierId: method });
          setNearbyPosition({
            latitude: coords.latitude,
            longitude: coords.longitude,
            scope: currentScope,
          });
        },
        (error) => {
          if (!current()) return;
          setGeolocationPending(false);
          setGeolocationError(
            error.code === 1
              ? 'No autorizaste la ubicación. La búsqueda manual sigue disponible.'
              : error.code === 3
                ? 'La búsqueda de ubicación tardó demasiado. Puedes intentarlo otra vez o buscar manualmente.'
                : 'No pudimos obtener tu ubicación. La búsqueda manual sigue disponible.',
          );
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 },
      );
    } catch {
      if (!current()) return;
      setGeolocationPending(false);
      setGeolocationError(
        'El navegador bloqueó la ubicación. Puedes continuar con la búsqueda manual.',
      );
    }
  }
  function rejectSubmission(message: string, errors: Record<string, string> = {}) {
    setSubmitError(message);
    setFieldErrors(errors);
    requestAnimationFrame(() => {
      const name = Object.keys(errors)[0];
      const target = name
        ? form.current?.querySelector<HTMLElement>(
            '[name="' +
              CSS.escape(name) +
              '"]:not([type="hidden"]),[data-field="' +
              CSS.escape(name) +
              '"]',
          )
        : null;
      const focus = target || errorSummary.current;
      focus?.focus();
      focus?.scrollIntoView({ block: 'center' });
    });
  }
  async function submissionProtection(): Promise<SubmissionProtection> {
    const serverNow = Date.now() + offset.current;
    if (!protection.current || Date.parse(protection.current.expiresAt) <= serverNow + 10000) {
      protection.current = await api<SubmissionProtection>(
        '/api/public/' + encodeURIComponent(slug || '') + '/challenge',
      );
    }
    const wait = Date.parse(protection.current.minimumSubmitAt) - (Date.now() + offset.current);
    if (wait > 0 && wait < 10000)
      await new Promise((resolve) => window.setTimeout(resolve, wait + 30));
    return protection.current;
  }
  useEffect(() => {
    if (!data || !method) return;
    if (
      method === 'delivery'
        ? !fulfillment.delivery.enabled
        : !data.carriers.some((carrier) => carrier.id === method)
    ) {
      setMethod('');
      setLocation(emptyLocation);
      setScheduledDate('');
    }
  }, [data, method, fulfillment.delivery.enabled]);
  const zone = fulfillment.delivery.zones.find(
    (item) =>
      item.department === location.department &&
      item.province === location.province &&
      item.district === location.district,
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || confirmation) return;
    setSubmitError('');
    setNeedsAgencyRefresh(false);
    setFieldErrors({});
    if (
      !method ||
      (isDelivery
        ? !fulfillment.delivery.enabled || !zone
        : !data?.carriers.some((carrier) => carrier.id === method) || !location.agencyId)
    ) {
      rejectSubmission('Selecciona un método y destino disponibles.', {
        [!method ? 'deliveryMethod' : isDelivery ? 'district' : 'agencyId']:
          'Selecciona una opción disponible para este negocio.',
      });
      return;
    }
    if (
      isDirectMode &&
      !isDelivery &&
      (!selectedAgency?.selectionToken ||
        selectedAgency.id !== location.agencyId ||
        selectedAgency.services?.pickup !== true)
    ) {
      rejectSubmission('Selecciona una agencia con recojo confirmado para este negocio.', {
        agencyId: 'Vuelve a seleccionar una agencia disponible.',
      });
      return;
    }
    const rule = availability(schedule, scheduledDate, new Date(Date.now() + offset.current));
    if (!rule.available) {
      const message = scheduledDate
        ? rule.reason
        : 'Selecciona una fecha disponible en el calendario.';
      rejectSubmission(message, { scheduledDate: message });
      return;
    }
    if (data?.submissionProtection?.turnstileSiteKey && !turnstileToken) {
      rejectSubmission('Completa la verificación antes de registrar el envío.', {
        verification: 'Completa la verificación contra registros automatizados.',
      });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = {
      ...fields,
      ...(demoMode ? { demoProfileId: demoProfile.id } : {}),
      ...location,
      deliveryMethod: isDelivery ? 'delivery' : 'agency',
      ...(isDelivery
        ? { carrierId: undefined, agencyId: undefined, deliveryZoneId: zone!.id }
        : {}),
      ...(isDirectMode && !isDelivery
        ? { agencySelectionToken: selectedAgency!.selectionToken }
        : {}),
      scheduledDate,
      privacyAccepted: fields.privacyAccepted === 'on',
    };
    const serialized = json({ ...body, agencySelectionToken: undefined });
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
      const signature = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      if (retry.current.signature !== signature)
        retry.current = { signature, key: crypto.randomUUID() };
      try {
        sessionStorage.setItem(storageKey + ':retry', json(retry.current));
      } catch {
        /* Keep the retry key in memory. */
      }
      const ticket = await submissionProtection();
      const result = await api<{ shipment: { reference: string }; whatsapp: WhatsAppSummary }>(
        '/api/public/' + encodeURIComponent(slug || '') + '/shipments',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': retry.current.key },
          body: json({
            ...body,
            formToken: ticket.formToken,
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        },
      );
      protection.current = null;
      setConfirmation(result.shipment.reference);
      setConfirmationDelivery(body.deliveryMethod === 'delivery');
      setSummary(result.whatsapp);
      if (demoMode) onDemoRegistered?.();
      try {
        sessionStorage.setItem(storageKey + ':reference', result.shipment.reference);
        sessionStorage.setItem(storageKey + ':deliveryMethod', body.deliveryMethod);
      } catch {
        /* The saved record remains valid without browser storage. */
      }
      if (result.whatsapp.enabled && result.whatsapp.url)
        window.open(result.whatsapp.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      const errors: Record<string, string> = {};
      if (error instanceof ApiError) {
        for (const issue of error.issues)
          if (typeof issue.path[0] === 'string') errors[issue.path[0]] = issue.message;
        if (error.code === 'DATE_UNAVAILABLE') errors.scheduledDate = error.message;
        if (
          isDirectMode &&
          (error.code === 'DIRECT_SELECTION_INVALID' || error.code === 'DIRECT_SELECTION_CHANGED')
        ) {
          setNeedsAgencyRefresh(true);
          errors.agencyId = 'Actualiza las agencias y vuelve a seleccionar el destino.';
        }
        if (
          error.code?.includes('TOKEN') ||
          error.code?.includes('PROTECTION') ||
          error.code?.includes('CHALLENGE')
        )
          protection.current = null;
        if (error.code === 'CHALLENGE_REQUIRED' || error.code === 'CHALLENGE_INVALID') {
          errors.verification = error.message;
          setTurnstileToken('');
          setChallengeAttempt((value) => value + 1);
        }
      }
      rejectSubmission((error as Error).message, errors);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function restart() {
    try {
      sessionStorage.removeItem(storageKey + ':reference');
      sessionStorage.removeItem(storageKey + ':deliveryMethod');
      sessionStorage.removeItem(storageKey + ':retry');
    } catch {
      /* Memory state is sufficient to start a new request. */
    }
    protection.current = null;
    setFieldErrors({});
    setSubmitError('');
    setConfirmation('');
    setNeedsAgencyRefresh(false);
    setConfirmationDelivery(false);
    setSummary(null);
    setCopyStatus('');
    clearNearby();
    setDocumentType('');
    setMethod('');
    setLocation(emptyLocation);
    setScheduledDate('');
    retry.current = { signature: '', key: crypto.randomUUID() };
  }
  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary!.message);
      setCopyStatus('Resumen copiado');
    } catch {
      setCopyStatus('Selecciona y copia el resumen que aparece debajo.');
    }
  }
  if (loading && !data) return <Spinner />;
  if (!data)
    return (
      <main className="public-page">
        <Logo />
        <div className="public-card">
          <Notice kind="error">{error || 'Formulario no disponible.'}</Notice>
          <button onClick={reload} className="button secondary">
            Reintentar
          </button>
        </div>
      </main>
    );
  const pageAgencies = (directory.data?.agencies || []).filter(
    (agency) =>
      !isDirectMode ||
      (agency.carrierId === method &&
        agency.active &&
        agency.services?.pickup === true &&
        Boolean(agency.selectionToken)),
  );
  const directValues = (field: 'department' | 'province' | 'district', candidates: Agency[]) =>
    [...new Set(candidates.map((agency) => agency[field]).filter(Boolean))].sort();
  const directProvinces = pageAgencies.filter(
    (agency) => agency.department === location.department,
  );
  const directDistricts = directProvinces.filter((agency) => agency.province === location.province);
  const withSelectedLocation = (values: string[], current: string) =>
    nearbyActive && current && !values.includes(current) ? [current, ...values] : values;
  const directoryDepartments = withSelectedLocation(
    isDirectMode ? directValues('department', pageAgencies) : directory.data?.departments || [],
    location.department,
  );
  const directoryProvinces = withSelectedLocation(
    isDirectMode ? directValues('province', directProvinces) : directory.data?.provinces || [],
    location.province,
  );
  const directoryDistricts = withSelectedLocation(
    isDirectMode ? directValues('district', directDistricts) : directory.data?.districts || [],
    location.district,
  );
  const search = agencySearch.trim().toLocaleLowerCase('es-PE');
  const agencies = isDirectMode
    ? pageAgencies.filter(
        (agency) =>
          (!location.department || agency.department === location.department) &&
          (!location.province || agency.province === location.province) &&
          (!location.district || agency.district === location.district) &&
          (!search ||
            [
              agency.name,
              agency.address,
              agency.department,
              agency.province,
              agency.district,
              agency.locality || '',
            ].some((value) => value.toLocaleLowerCase('es-PE').includes(search))),
      )
    : pageAgencies;
  const directoryTotal = isDirectMode
    ? (directory.data?.catalog?.providerTotal ?? directory.data?.total ?? 0)
    : (directory.data?.total ?? 0);
  const directoryPageSize = directory.data?.pageSize || requestedPageSize;
  const rows = fulfillment.delivery.zones;
  const values = (field: 'department' | 'province' | 'district', list: typeof rows) =>
    [...new Set(list.map((row) => row[field]))].sort();
  const provinces = rows.filter((row) => row.department === location.department);
  const districts = provinces.filter((row) => row.province === location.province);
  const destinations =
    selectedAgency &&
    selectedAgency.id === location.agencyId &&
    !agencies.some((agency) => agency.id === selectedAgency.id) &&
    (!isDirectMode ||
      (selectedAgency.services?.pickup === true && Boolean(selectedAgency.selectionToken)))
      ? [selectedAgency, ...agencies]
      : agencies;
  return (
    <main className="public-page">
      <div className="public-top">
        <strong className="business-top-name">{data.tenant.name}</strong>
        <span>
          <ShieldCheck size={15} />
          Formulario del negocio
        </span>
      </div>
      <div className="public-card">
        <div className="public-business">
          {data.tenant.logoUrl ? (
            <img src={data.tenant.logoUrl} alt={'Logo de ' + data.tenant.name} />
          ) : (
            <div className="business-placeholder">{data.tenant.name.slice(0, 2).toUpperCase()}</div>
          )}
          <div>
            <span className="eyebrow">ENVÍA TUS DATOS A</span>
            <h1>{data.tenant.name}</h1>
          </div>
        </div>
        {confirmation ? (
          <div className="confirmation">
            <div className="success-icon">
              <CircleCheck size={40} />
            </div>
            <h2>¡Envío registrado!</h2>
            <p>El negocio ya tiene la información de tu envío.</p>
            {confirmationDelivery && <p>{DELIVERY_COST_PENDING}</p>}
            <div className="reference-box">
              <small>TU CÓDIGO DE REGISTRO</small>
              <strong>{confirmation}</strong>
            </div>
            <p>
              El registro está guardado aunque cierres WhatsApp sin enviar el mensaje. Esta
              confirmación no genera una guía oficial.
            </p>
            {summary?.enabled && summary.url && (
              <>
                <a
                  className="button full v2-whatsapp-button"
                  href={summary.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={18} />
                  Enviar resumen por WhatsApp
                </a>
                <p>
                  Si WhatsApp no se abrió, usa este botón. Revisa el mensaje y presiona enviar en
                  WhatsApp; RutaNova no puede confirmar su entrega.
                </p>
              </>
            )}
            {summary?.message && (
              <>
                <button type="button" className="button secondary" onClick={copySummary}>
                  <Copy size={16} />
                  {copyStatus || 'Copiar resumen'}
                </button>
                <details className="v2-confirmation-summary">
                  <summary>Ver resumen registrado</summary>
                  <pre className="v2-summary-preview">{summary.message}</pre>
                </details>
              </>
            )}
            {!summary && (
              <Notice>
                Tu código se recuperó en este navegador. Para proteger tus datos, el resumen
                personal no se guarda en el navegador al recargar. El negocio puede consultarlo
                desde su panel.
              </Notice>
            )}
            <button type="button" className="button secondary" onClick={restart}>
              Registrar otro destinatario
              <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <>
            <p className="public-description">
              Completa tus datos para que el negocio pueda preparar tu despacho. No necesitas crear
              una cuenta.
            </p>
            {agencies.some((agency) => agency.isDemo) && (
              <Notice>
                Catálogo de demostración: las agencias identificadas como DEMO son ficticias. Este
                formulario permite probar el registro de datos.
              </Notice>
            )}
            {error && (
              <Notice kind="error">
                No se pudo actualizar la configuración: {error}. El servidor volverá a validar tu
                registro.
              </Notice>
            )}
            {submitError && (
              <div className="form-error-summary" ref={errorSummary} tabIndex={-1}>
                <Notice kind="error">
                  {submitError}
                  {isDirectMode && needsAgencyRefresh && (
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy || directoryLoading}
                      onClick={() => {
                        setSelectedAgency(null);
                        setLocation((current) => ({ ...current, agencyId: '' }));
                        setNeedsAgencyRefresh(false);
                        setSubmitError('');
                        setFieldErrors((current) => {
                          const { agencyId: _agency, ...remaining } = current;
                          return remaining;
                        });
                        directory.reload();
                      }}
                    >
                      Actualizar agencias
                    </button>
                  )}
                </Notice>
              </div>
            )}
            {!data.carriers.length && !fulfillment.delivery.enabled && (
              <Notice>
                Este negocio no tiene métodos de entrega disponibles. Contacta al negocio.
              </Notice>
            )}
            <form
              ref={form}
              onSubmit={submit}
              className="form-stack"
              onChangeCapture={(event) => {
                const target = event.target;
                if (
                  (target instanceof HTMLInputElement ||
                    target instanceof HTMLSelectElement ||
                    target instanceof HTMLTextAreaElement) &&
                  target.name
                )
                  setFieldErrors((current) => {
                    const next = { ...current };
                    delete next[target.name];
                    return next;
                  });
              }}
              onInvalidCapture={(event) => {
                const target = event.target;
                if (
                  (target instanceof HTMLInputElement ||
                    target instanceof HTMLSelectElement ||
                    target instanceof HTMLTextAreaElement) &&
                  target.name
                )
                  setFieldErrors((current) => ({
                    ...current,
                    [target.name]: target.validationMessage,
                  }));
              }}
            >
              <div className="form-section-title">
                <span>01</span>
                <div>
                  <h2>¿Quién recibe el envío?</h2>
                  <p>Datos del destinatario</p>
                </div>
              </div>
              {demoMode && (
                <>
                  <Notice>
                    Demostración con datos ficticios. Elige una ficha; no introduzcas datos
                    personales reales. No se realizan envíos ni mensajes.
                  </Notice>
                  <Field label="Ficha sintética">
                    <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                      {DEMO_PROFILES.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.recipientName}
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
              <Field label="Nombre completo del destinatario" error={fieldErrors.recipientName}>
                <input
                  key={demoMode ? demoProfile.id : undefined}
                  defaultValue={demoMode ? demoProfile.recipientName : undefined}
                  readOnly={demoMode}
                  name="recipientName"
                  autoComplete="name"
                  required
                  minLength={3}
                  maxLength={140}
                  placeholder="Nombres y apellidos"
                />
              </Field>
              <Field label="Número de teléfono" error={fieldErrors.phone}>
                <input
                  key={demoMode ? demoProfile.id : undefined}
                  defaultValue={demoMode ? demoProfile.phone : undefined}
                  readOnly={demoMode}
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  pattern="[+0-9 ()-]{7,20}"
                  placeholder="999 123 456"
                />
              </Field>
              <div className="form-grid">
                <Field label="Tipo de documento (opcional)" error={fieldErrors.documentType}>
                  <select
                    disabled={demoMode}
                    name="documentType"
                    value={documentType}
                    onChange={(event) => setDocumentType(event.target.value)}
                  >
                    <option value="">No requerido</option>
                    <option>DNI</option>
                    <option>CE</option>
                    <option>PASAPORTE</option>
                    <option>RUC</option>
                  </select>
                </Field>
                <Field label="Número de documento" error={fieldErrors.documentNumber}>
                  <input
                    name="documentNumber"
                    disabled={!documentType}
                    required={!!documentType}
                    pattern={
                      documentType === 'DNI'
                        ? '[0-9]{8}'
                        : documentType === 'RUC'
                          ? '[0-9]{11}'
                          : '[A-Za-z0-9-]{1,20}'
                    }
                    maxLength={20}
                  />
                </Field>
              </div>
              <div className="form-section-title">
                <span>02</span>
                <div>
                  <h2>¿Cómo recibirás tu pedido?</h2>
                  <p>Métodos habilitados por este negocio</p>
                </div>
              </div>
              <Field label="Método de entrega" error={fieldErrors.deliveryMethod}>
                <select
                  name="deliveryMethod"
                  required
                  value={method}
                  onChange={(event) => {
                    const next = event.target.value;
                    clearNearby();
                    setAgencyPage(1);
                    setAgencySearch('');
                    setSelectedAgency(null);
                    setMethod(next);
                    setLocation({ ...emptyLocation, carrierId: next === 'delivery' ? '' : next });
                    setScheduledDate('');
                  }}
                >
                  <option value="">Selecciona un método de entrega</option>
                  {data.carriers.map((carrier) => (
                    <option value={carrier.id} key={carrier.id}>
                      {carrier.name}
                    </option>
                  ))}
                  {fulfillment.delivery.enabled && (
                    <option value="delivery">Delivery propio</option>
                  )}
                </select>
              </Field>
              {method && (
                <>
                  <div className="form-section-title">
                    <span>03</span>
                    <div>
                      <h2>¿Cuál es el destino?</h2>
                      <p>
                        {isDelivery
                          ? 'Zona y dirección de entrega'
                          : 'Ubicación y agencia de recepción'}
                      </p>
                    </div>
                  </div>
                  {!isDelivery && (
                    <p className="public-disclaimer">
                      Los filtros de ubicación son opcionales. Si el proveedor no informa un
                      distrito, selecciona la agencia por su nombre y dirección.
                    </p>
                  )}
                  <Field label="Departamento" error={fieldErrors.department}>
                    <select
                      name="department"
                      required={isDelivery}
                      disabled={!isDelivery && (directoryLoading || nearbyActive)}
                      value={location.department}
                      onChange={(event) => {
                        if (!isDirectMode) setAgencyPage(1);
                        setSelectedAgency(null);
                        setLocation({
                          ...location,
                          department: event.target.value,
                          province: '',
                          district: '',
                          agencyId: '',
                        });
                        setScheduledDate('');
                      }}
                    >
                      <option value="">Selecciona un departamento</option>
                      {(isDelivery ? values('department', rows) : directoryDepartments).map(
                        (value) => (
                          <option key={value}>{value}</option>
                        ),
                      )}
                    </select>
                  </Field>
                  <div className="form-grid">
                    <Field label="Provincia" error={fieldErrors.province}>
                      <select
                        name="province"
                        required={isDelivery}
                        disabled={
                          !location.department ||
                          (!isDelivery && (directoryLoading || nearbyActive))
                        }
                        value={location.province}
                        onChange={(event) => {
                          if (!isDirectMode) setAgencyPage(1);
                          setSelectedAgency(null);
                          setLocation({
                            ...location,
                            province: event.target.value,
                            district: '',
                            agencyId: '',
                          });
                        }}
                      >
                        <option value="">Selecciona una provincia</option>
                        {(isDelivery ? values('province', provinces) : directoryProvinces).map(
                          (value) => (
                            <option key={value}>{value}</option>
                          ),
                        )}
                      </select>
                    </Field>
                    <Field label="Distrito" error={fieldErrors.district}>
                      <select
                        name="district"
                        required={isDelivery}
                        disabled={
                          !location.province || (!isDelivery && (directoryLoading || nearbyActive))
                        }
                        value={location.district}
                        onChange={(event) => {
                          if (!isDirectMode) setAgencyPage(1);
                          setSelectedAgency(null);
                          setLocation({ ...location, district: event.target.value, agencyId: '' });
                        }}
                      >
                        <option value="">Selecciona un distrito</option>
                        {(isDelivery ? values('district', districts) : directoryDistricts).map(
                          (value) => (
                            <option key={value}>{value}</option>
                          ),
                        )}
                      </select>
                    </Field>
                  </div>
                  {isDelivery ? (
                    <>
                      <Field label="Dirección de entrega" error={fieldErrors.deliveryAddress}>
                        <input
                          key={demoMode ? demoProfile.id : undefined}
                          defaultValue={demoMode ? demoProfile.deliveryAddress : undefined}
                          readOnly={demoMode}
                          name="deliveryAddress"
                          required
                          minLength={5}
                          maxLength={300}
                          autoComplete="street-address"
                          placeholder="Calle, número, interior o departamento"
                        />
                      </Field>
                      <Field
                        label="Referencia del domicilio (opcional)"
                        error={fieldErrors.deliveryReference}
                      >
                        <input
                          key={demoMode ? demoProfile.id : undefined}
                          defaultValue={demoMode ? demoProfile.deliveryReference : undefined}
                          readOnly={demoMode}
                          name="deliveryReference"
                          maxLength={300}
                          placeholder="Un punto de referencia para encontrar tu domicilio"
                        />
                      </Field>
                      <Notice>{DELIVERY_COST_NOTICE}</Notice>
                    </>
                  ) : (
                    <>
                      {method && (
                        <Field label="Buscar agencia de destino">
                          <input
                            value={agencySearch}
                            onChange={(event) => {
                              setAgencySearch(event.target.value);
                              if (!isDirectMode) setAgencyPage(1);
                            }}
                            placeholder="Nombre, ciudad, provincia o dirección…"
                          />
                        </Field>
                      )}
                      {canUseNearby && (
                        <div className="form-stack">
                          <p className="public-disclaimer">
                            Puedes compartir tu ubicación con RutaNova para ordenar las agencias
                            cercanas. Es opcional y no se guarda con el pedido.
                          </p>
                          <div className="button-row">
                            <button
                              type="button"
                              className="button secondary"
                              style={{ minHeight: 44 }}
                              disabled={geolocationPending || busy}
                              onClick={locateNearby}
                            >
                              {geolocationPending ? 'Buscando ubicación…' : 'Usar mi ubicación'}
                            </button>
                            {(nearbyActive || geolocationPending) && (
                              <button
                                type="button"
                                className="button secondary"
                                style={{ minHeight: 44 }}
                                onClick={clearNearby}
                              >
                                Volver a búsqueda manual
                              </button>
                            )}
                          </div>
                          {geolocationPending && (
                            <p role="status">Esperando autorización o ubicación del navegador…</p>
                          )}
                          {geolocationError && <Notice>{geolocationError}</Notice>}
                          {nearbyActive && (
                            <Notice>
                              Se incluyen distritos vecinos y se ordena todo el catálogo autorizado
                              antes de paginar. La distancia aproximada es en línea recta; no
                              representa el recorrido por carretera. Las agencias sin coordenadas
                              aparecen al final.
                            </Notice>
                          )}
                        </div>
                      )}
                      {isDirectMode && (
                        <Notice>
                          Los filtros se aplican a esta página de agencias. El total del proveedor
                          puede incluir agencias no habilitadas para recojo.
                        </Notice>
                      )}
                      {directory.error && (
                        <Notice kind="error">
                          No se pudo cargar el directorio: {directory.error}.{' '}
                          <button type="button" className="text-link" onClick={directory.reload}>
                            Reintentar
                          </button>
                        </Notice>
                      )}
                      <Field label="Agencia de destino" error={fieldErrors.agencyId}>
                        <select
                          name="agencyId"
                          required
                          disabled={directoryLoading}
                          value={location.agencyId}
                          onChange={(event) => {
                            setSelectedAgency(
                              destinations.find((agency) => agency.id === event.target.value) ||
                                null,
                            );
                            const agency = destinations.find(
                              (item) => item.id === event.target.value,
                            );
                            setLocation(
                              agency
                                ? {
                                    department: agency.department,
                                    province: agency.province,
                                    district: agency.district,
                                    carrierId: agency.carrierId,
                                    agencyId: agency.id,
                                  }
                                : { ...location, agencyId: '' },
                            );
                          }}
                        >
                          <option value="">Selecciona una agencia</option>
                          {destinations.map((agency) => (
                            <option key={agency.id} value={agency.id}>
                              {agency.name}
                              {agency.address ? ' — ' + agency.address : ''}
                              {nearbyActive && typeof agency.distanceKm === 'number'
                                ? ' · ' +
                                  agency.distanceKm.toLocaleString('es-PE', {
                                    maximumFractionDigits: 1,
                                  }) +
                                  ' km aprox. en línea recta'
                                : nearbyActive
                                  ? ' · Distancia no disponible'
                                  : ''}
                            </option>
                          ))}
                        </select>
                      </Field>
                      {directory.data && directoryTotal > directoryPageSize && (
                        <div className="agency-page-controls">
                          <span>
                            {directoryTotal} agencias
                            {isDirectMode ? ' reportadas por el proveedor' : ''} · Página{' '}
                            {agencyPage}
                          </span>
                          <button
                            type="button"
                            className="text-link"
                            disabled={directoryLoading || agencyPage <= 1}
                            onClick={() => setAgencyPage((page) => page - 1)}
                          >
                            Agencias anteriores
                          </button>
                          <button
                            type="button"
                            className="text-link"
                            disabled={
                              directoryLoading || agencyPage * directoryPageSize >= directoryTotal
                            }
                            onClick={() => setAgencyPage((page) => page + 1)}
                          >
                            Más agencias
                          </button>
                        </div>
                      )}
                      {selectedAgency && !selectedAgency.district && (
                        <p className="public-disclaimer">
                          El proveedor no informa un distrito fiable para esta agencia. Revisa su
                          nombre y dirección antes de confirmar.
                        </p>
                      )}
                      {location.agencyId && (
                        <div className="agency-address">
                          <MapPin size={17} />
                          <span>
                            <strong>
                              Agencia:{' '}
                              {selectedAgency?.name ||
                                destinations.find((agency) => agency.id === location.agencyId)
                                  ?.name}
                            </strong>
                            <br />
                            {
                              destinations.find((agency) => agency.id === location.agencyId)
                                ?.address
                            }
                            {nearbyActive && typeof selectedAgency?.distanceKm === 'number' && (
                              <small>
                                {' '}
                                ·{' '}
                                {selectedAgency.distanceKm.toLocaleString('es-PE', {
                                  maximumFractionDigits: 1,
                                })}{' '}
                                km aprox. en línea recta
                              </small>
                            )}
                          </span>
                        </div>
                      )}
                      {selectedAgency?.sourceUrl && (
                        <p className="public-disclaimer">
                          Fuente:{' '}
                          <a
                            href={selectedAgency.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Directorio del transportista
                          </a>
                          {selectedAgency.consultedAt
                            ? ' · Consultado: ' + selectedAgency.consultedAt
                            : ''}
                        </p>
                      )}
                      {directory.data?.catalog?.lastSyncedAt && (
                        <p className="public-disclaimer">
                          Catálogo actualizado:{' '}
                          {new Date(directory.data.catalog.lastSyncedAt).toLocaleString('es-PE', {
                            timeZone: 'America/Lima',
                          })}
                          , Lima. Confirma la atención con la agencia.
                        </p>
                      )}
                      {!destinations.length && method && !directoryLoading && !directory.error && (
                        <Notice>
                          No hay agencias disponibles para estos filtros. Puedes buscar por nombre o
                          localidad y ampliar la ubicación. Consulta con el negocio.
                        </Notice>
                      )}
                    </>
                  )}
                  <div className="form-section-title">
                    <span>04</span>
                    <div>
                      <h2>{isDelivery ? 'Programa tu entrega' : 'Programa tu despacho'}</h2>
                      <p>Fechas disponibles según el negocio</p>
                    </div>
                  </div>
                  <p className="public-disclaimer">
                    Hora de corte: {schedule.cutoffTime}, {schedule.timeZone || 'America/Lima'}.{' '}
                    {schedule.allowSameDay
                      ? 'El mismo día está disponible solo antes del corte.'
                      : 'Este negocio programa con anticipación; no admite el mismo día.'}
                  </p>
                  {dateNotice && <Notice>{dateNotice}</Notice>}
                  <FulfillmentCalendar
                    key={method}
                    schedule={schedule}
                    value={scheduledDate}
                    onChange={(date) => {
                      setScheduledDate(date);
                      if (date) setDateNotice('');
                    }}
                    onUnavailable={(reason) =>
                      setDateNotice(
                        'La fecha seleccionada dejó de estar disponible: ' +
                          reason +
                          ' Elige y confirma una nueva fecha.',
                      )
                    }
                    now={now}
                    delivery={isDelivery}
                    error={fieldErrors.scheduledDate}
                  />
                </>
              )}
              <Field label="Observaciones (opcional)" error={fieldErrors.notes}>
                <textarea
                  defaultValue={demoMode ? '' : undefined}
                  readOnly={demoMode}
                  name="notes"
                  maxLength={1000}
                  rows={3}
                  placeholder="Algún detalle que el negocio deba conocer"
                />
              </Field>
              <div className="honeypot" aria-hidden="true">
                <label>
                  Sitio web
                  <input name="website" autoComplete="off" tabIndex={-1} />
                </label>
              </div>
              <label className="check-label">
                <input name="privacyAccepted" type="checkbox" required />
                <span>
                  Autorizo a {data.tenant.name} a tratar estos datos para preparar y coordinar mi
                  envío. He leído la{' '}
                  <Link to="/legal/privacidad" target="_blank">
                    información de privacidad
                  </Link>{' '}
                  (borrador).
                </span>
              </label>
              {data.submissionProtection?.turnstileSiteKey && (
                <div data-field="verification" tabIndex={-1}>
                  <TurnstileChallenge
                    key={challengeAttempt}
                    siteKey={data.submissionProtection.turnstileSiteKey}
                    onToken={setTurnstileToken}
                  />
                  {fieldErrors.verification && (
                    <p className="v2-field-error">{fieldErrors.verification}</p>
                  )}
                </div>
              )}
              {fieldErrors.privacyAccepted && (
                <p className="v2-field-error">{fieldErrors.privacyAccepted}</p>
              )}
              {submitError && (
                <p className="v2-field-error">
                  Revisa el campo señalado o el aviso del formulario: {submitError}
                </p>
              )}
              <button className="button full" disabled={busy} type="submit">
                {busy ? 'Registrando envío…' : 'Registrar envío'}
                <ArrowRight size={18} />
              </button>
              <small className="public-disclaimer">
                <PackageCheck size={16} />
                Se registra una solicitud interna. No crea una guía oficial.
              </small>
            </form>
          </>
        )}
        <RutaNovaPromotion />
        {!demoMode && (
          <div className="public-help">
            Contacto del negocio:{' '}
            <a href={'tel:' + data.tenant.phone.replace(/[^+0-9]/g, '')}>
              {data.tenant.phone}
              <ArrowUpRight size={13} />
            </a>
            {data.tenant.publicContact?.email && (
              <a href={'mailto:' + data.tenant.publicContact.email}>
                {data.tenant.publicContact.email}
              </a>
            )}
            {data.tenant.publicContact?.whatsapp && (
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={
                  buildWhatsAppUrl(
                    data.tenant.publicContact.whatsapp.countryCode,
                    data.tenant.publicContact.whatsapp.number,
                    'Consulta para ' + data.tenant.name,
                  ) || undefined
                }
              >
                WhatsApp del negocio
              </a>
            )}
            {data.tenant.publicContact?.address && <span>{data.tenant.publicContact.address}</span>}
          </div>
        )}
      </div>
      <div className="public-footer">
        Organizado con <Logo />
        <Link to="/legal/privacidad">Privacidad</Link>
        {!demoMode && (
          <Link to={'/form/' + encodeURIComponent(slug || '') + '/privacidad'}>
            Solicitudes sobre tus datos
          </Link>
        )}
      </div>
    </main>
  );
}
