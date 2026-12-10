import PublicAgencyPicker from './PublicAgencyPicker';
import PublicDeliveryPicker from './PublicDeliveryPicker';
import CustomerMemoryControls, { CustomerMemoryPrivacyControls } from './CustomerMemoryControls';
import type { CustomerMemorySuggestion } from '../shared/customer-memory';
import { isAgencyCarrier } from '../shared/carriers';
import {
  allowedRecipientDocuments,
  recipientDocumentRules,
  recipientDocumentError,
  validBuyerWhatsApp,
  validRecipientName,
  type RecipientDocument,
} from '../shared/shipment-input';
import './public-form.css';
import {
  nationalWhatsAppInput,
  displayPublicWhatsApp,
  publicShipmentReceipt,
  type PublicShipmentReceipt,
} from '../shared/public-form';
import { DEMO_PROFILES } from '../shared/demo';
import './operations.css';
import RutaNovaPromotion from './RutaNovaPromotion';
import { useEffect, useRef, useState, useId, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  ShieldCheck,
  MessageCircle,
  Copy,
  Truck,
  Bike,
  Clock3,
} from 'lucide-react';
import { Field, Logo, Notice, Spinner, useLoad, useDebouncedValue } from './components';
import { api, json, ApiError, type Agency, type Carrier, type WhatsAppSummary } from './lib/api';
import {
  buildWhatsAppUrl,
  availability,
  defaultFulfillment,
  publicDeliveryZones,
  DELIVERY_COST_NOTICE,
  deliveryCostLabel,
  deliveryHoursLabel,
  type PublicFulfillmentSettings,
  formatScheduledDate,
  deliveryZoneEnabled,
  enabledDeliveryZones,
} from '../shared/fulfillment';
import FulfillmentCalendar from './FulfillmentCalendar';
import DeliveryInformation from './DeliveryInformation';
import { TurnstileChallenge } from './TurnstileChallenge';
import { Confetti, FormProgress } from './PublicFormExtras';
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
  customerMemoryEnabled?: boolean;
  legalNotice?: { version: string; digest: string };
  logisticsMode?: 'direct-synthetic' | 'direct-live';
  catalogTestOnly?: boolean;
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
const emptyAgencyFilters = { department: '', province: '', district: '' };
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
  const formId = useId();
  const invalidFocusScheduled = useRef(false);
  const memoryTouched = useRef({ name: false, address: false, reference: false, location: false });
  const latestPhone = useRef('');
  const [phone, setPhone] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryReference, setDeliveryReference] = useState('');
  const [memoryProfile, setMemoryProfile] = useState<CustomerMemorySuggestion | null>(null);
  const [rememberCustomer, setRememberCustomer] = useState(false);
  const [memoryResetKey, setMemoryResetKey] = useState(0);
  const [memorySaved, setMemorySaved] = useState<boolean | null>(null);
  const [receipt, setReceipt] = useState<PublicShipmentReceipt | null>(null);
  const [agencyFilters, setAgencyFilters] = useState({ ...emptyAgencyFilters });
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
    setReceipt(null);
    latestPhone.current = '';
    setPhone('');
    setRecipientName('');
    setDeliveryAddress('');
    setDeliveryReference('');
    setMemoryProfile(null);
    setRememberCustomer(false);
    setMemorySaved(null);
    setDocumentType('');
    setAgencyFilters({ ...emptyAgencyFilters });
    setTurnstileToken('');
    setSelectedAgency(null);
    setAgencySearch('');
    setAgencyPage(1);
    setDateNotice('');
    setFieldErrors({});
    setSubmitError('');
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
    memoryTouched.current = { name: false, address: false, reference: false, location: false };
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
  const defaults = defaultFulfillment();
  const fulfillment: PublicFulfillmentSettings = data?.tenant.fulfillment ?? {
    ...defaults,
    delivery: { ...defaults.delivery, zones: publicDeliveryZones(defaults.delivery.zones) },
  };
  const isDelivery = method === 'delivery';
  const phoneReady = demoMode || validBuyerWhatsApp(phone);
  const methodsReady = phoneReady && (demoMode || validRecipientName(recipientName));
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
          department: agencyFilters.department,
          province: agencyFilters.province,
          district: agencyFilters.district,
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
    setAgencyFilters({ ...emptyAgencyFilters });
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
      deliveryZoneEnabled(item) &&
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
    if (!methodsReady) {
      rejectSubmission('Completa tu WhatsApp y nombre para continuar.', {
        [phoneReady ? 'recipientName' : 'phone']: phoneReady
          ? 'Completa tu nombre.'
          : 'Usa 9 dígitos, empezando en 9.',
      });
      return;
    }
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
    if (!isDelivery) {
      const error = recipientDocumentError(
        method,
        String(fields.documentType || ''),
        String(fields.documentNumber || ''),
      );
      if (error) {
        busyRef.current = false;
        setBusy(false);
        rejectSubmission(error, { documentNumber: error });
        return;
      }
    }
    const body = {
      ...fields,
      ...(demoMode ? { demoProfileId: demoProfile.id } : {}),
      ...location,
      deliveryMethod: isDelivery ? 'delivery' : 'agency',
      ...(isDelivery
        ? {
            carrierId: undefined,
            agencyId: undefined,
            deliveryZoneId: zone!.id,
            ...(!demoMode && (fulfillment.delivery.presentation || zone?.publicFeeCents != null)
              ? { deliveryQuotedFeeCents: zone?.publicFeeCents ?? null }
              : {}),
            documentType: undefined,
            documentNumber: undefined,
          }
        : {}),
      ...(isDirectMode && !isDelivery
        ? { agencySelectionToken: selectedAgency!.selectionToken }
        : {}),
      scheduledDate,
      privacyAccepted: fields.privacyAccepted === 'on',
      ...(!demoMode && data?.customerMemoryEnabled && rememberCustomer
        ? { rememberCustomer: true }
        : {}),
      ...(data?.legalNotice
        ? {
            privacyLegalVersion: data.legalNotice.version,
            privacyLegalDigest: data.legalNotice.digest,
          }
        : {}),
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
      const result = await api<{
        shipment: PublicShipmentReceipt;
        whatsapp?: WhatsAppSummary;
        customerRemembered?: boolean;
      }>('/api/public/' + encodeURIComponent(slug || '') + '/shipments', {
        method: 'POST',
        headers: { 'Idempotency-Key': retry.current.key },
        body: json({
          ...body,
          formToken: ticket.formToken,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });
      const savedReceipt = publicShipmentReceipt(
        demoMode
          ? {
              ...result.shipment,
              recipientName: demoProfile.recipientName,
              phone: demoProfile.phone,
              deliveryMethod: 'delivery',
              scheduledDate: result.shipment.scheduledDate || scheduledDate,
              department: location.department,
              province: location.province,
              district: location.district,
              deliveryAddress: demoProfile.deliveryAddress,
              deliveryReference: demoProfile.deliveryReference,
            }
          : result.shipment,
      );
      protection.current = null;
      setReceipt(savedReceipt);
      setConfirmation(savedReceipt.reference);
      setConfirmationDelivery(body.deliveryMethod === 'delivery');
      setSummary(result.whatsapp || null);
      setMemorySaved(rememberCustomer ? result.customerRemembered === true : null);
      if (demoMode) onDemoRegistered?.();
      try {
        sessionStorage.setItem(storageKey + ':reference', result.shipment.reference);
        sessionStorage.setItem(storageKey + ':deliveryMethod', body.deliveryMethod);
      } catch {
        /* The saved record remains valid without browser storage. */
      }
    } catch (error) {
      const errors: Record<string, string> = {};
      if (error instanceof ApiError) {
        for (const issue of error.issues)
          if (typeof issue.path[0] === 'string') errors[issue.path[0]] = issue.message;
        if (error.code === 'DATE_UNAVAILABLE') errors.scheduledDate = error.message;
        if (error.code === 'RECIPIENT_DOCUMENT_INVALID') errors.documentNumber = error.message;
        if (error.code === 'BUYER_PHONE_INVALID') errors.phone = error.message;
        if (error.code === 'DELIVERY_QUOTE_CHANGED') {
          protection.current = null;
          setTurnstileToken('');
          setChallengeAttempt((value) => value + 1);
          reload();
        }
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
  function chooseMethod(next: string) {
    if (!methodsReady) return;
    clearNearby();
    setAgencyPage(1);
    setAgencySearch('');
    setSelectedAgency(null);
    setMethod(next);
    setDocumentType(allowedRecipientDocuments(next)[0] || '');
    const document = form.current?.elements.namedItem('documentNumber');
    if (document instanceof HTMLInputElement) document.value = '';
    setLocation({ ...emptyLocation, carrierId: next === 'delivery' ? '' : next });
    const nextSchedule =
      next === 'delivery' ? fulfillment.delivery.schedule : fulfillment.dispatchSchedule;
    if (
      scheduledDate &&
      !availability(nextSchedule, scheduledDate, new Date(Date.now() + offset.current)).available
    ) {
      setScheduledDate('');
      setDateNotice('Elige una fecha disponible para esta modalidad.');
    } else setDateNotice('');
    setFieldErrors((current) => {
      const nextErrors = { ...current };
      for (const field of [
        'deliveryMethod',
        'carrierId',
        'agencyId',
        'department',
        'province',
        'district',
        'scheduledDate',
        'deliveryAddress',
        'deliveryReference',
      ])
        delete nextErrors[field];
      return nextErrors;
    });
    if (memoryProfile && memoryProfile.common.phone === nationalWhatsAppInput(phone))
      applyRememberedMethod(next, memoryProfile);
  }
  function applyRememberedMethod(
    next: string,
    profile: CustomerMemorySuggestion,
    preserveSelection = false,
  ) {
    if (preserveSelection && memoryTouched.current.location) return;
    if (next === 'delivery' && profile.delivery) {
      const saved = profile.delivery;
      if (
        preserveSelection &&
        location.district &&
        [location.department, location.province, location.district].join('/') !==
          [saved.department, saved.province, saved.district].join('/')
      )
        return;
      setLocation({
        ...emptyLocation,
        department: saved.department,
        province: saved.province,
        district: saved.district,
      });
      if (!memoryTouched.current.address)
        setDeliveryAddress((current) => current || saved.deliveryAddress);
      if (!memoryTouched.current.reference)
        setDeliveryReference((current) => current || saved.deliveryReference);
    } else if (isAgencyCarrier(next)) {
      const saved = profile.agencies[next];
      if (saved && (!preserveSelection || !selectedAgency)) chooseAgency(saved);
    }
  }
  function useRememberedProfile(profile: CustomerMemorySuggestion, automatic = false) {
    if (profile.common.phone !== latestPhone.current) return;
    setMemoryProfile(profile);
    if (!memoryTouched.current.name)
      setRecipientName((current) =>
        automatic && current ? current : profile.common.recipientName,
      );
    const rememberedMethod = !method && profile.lastMethod ? profile.lastMethod : method;
    if (!method && rememberedMethod) {
      setMethod(rememberedMethod);
      setDocumentType(allowedRecipientDocuments(rememberedMethod)[0] || '');
    }
    applyRememberedMethod(rememberedMethod, profile, automatic);
  }
  function clearRememberedFields() {
    if (!memoryProfile) return;
    const touched = memoryTouched.current;
    const { common, delivery, agencies } = memoryProfile;
    if (!touched.name) setRecipientName((value) => (value === common.recipientName ? '' : value));
    if (delivery) {
      if (!touched.address)
        setDeliveryAddress((value) => (value === delivery.deliveryAddress ? '' : value));
      if (!touched.reference)
        setDeliveryReference((value) => (value === delivery.deliveryReference ? '' : value));
      if (
        method === 'delivery' &&
        !touched.location &&
        location.department === delivery.department &&
        location.province === delivery.province &&
        location.district === delivery.district
      )
        setLocation(emptyLocation);
    }
    if (
      !touched.location &&
      isAgencyCarrier(method) &&
      selectedAgency &&
      agencies[method]?.id === selectedAgency.id
    ) {
      setSelectedAgency(null);
      setLocation({ ...emptyLocation, carrierId: method });
    }
  }
  function changePhone(value: string) {
    const next = nationalWhatsAppInput(value);
    if (next === latestPhone.current) return;
    latestPhone.current = next;
    clearRememberedFields();
    const document = form.current?.elements.namedItem('documentNumber');
    if (document instanceof HTMLInputElement) document.value = '';
    setScheduledDate('');
    setDateNotice('');
    setPhone(next);
    setMemoryProfile(null);
    setRememberCustomer(false);
  }
  function chooseAgency(agency: Agency) {
    geolocationAttempt.current++;
    setGeolocationPending(false);
    setSelectedAgency(agency);
    setLocation({
      department: agency.department,
      province: agency.province,
      district: agency.district,
      carrierId: agency.carrierId,
      agencyId: agency.id,
    });
    setNeedsAgencyRefresh(false);
    setFieldErrors((current) => {
      const next = { ...current };
      for (const field of ['agencyId', 'department', 'province', 'district']) delete next[field];
      return next;
    });
  }
  function restart() {
    latestPhone.current = '';
    memoryTouched.current = { name: false, address: false, reference: false, location: false };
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
    setReceipt(null);
    setPhone('');
    setRecipientName('');
    setDeliveryAddress('');
    setDeliveryReference('');
    setMemoryProfile(null);
    setRememberCustomer(false);
    setMemorySaved(null);
    setAgencyFilters({ ...emptyAgencyFilters });
    setSelectedAgency(null);
    setAgencyPage(1);
    setCopyStatus('');
    setTurnstileToken('');
    setChallengeAttempt((value) => value + 1);
    setDateNotice('');
    setAgencySearch('');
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
      agency.carrierId === method &&
      agency.active &&
      (!isDirectMode || (agency.services?.pickup === true && Boolean(agency.selectionToken))),
  );
  const directValues = (field: 'department' | 'province' | 'district', candidates: Agency[]) =>
    [...new Set(candidates.map((agency) => agency[field]).filter(Boolean))].sort();
  const directProvinces = pageAgencies.filter(
    (agency) => agency.department === agencyFilters.department,
  );
  const directDistricts = directProvinces.filter(
    (agency) => agency.province === agencyFilters.province,
  );
  const withSelectedLocation = (values: string[], current: string) =>
    nearbyActive && current && !values.includes(current) ? [current, ...values] : values;
  const directoryDepartments = withSelectedLocation(
    isDirectMode ? directValues('department', pageAgencies) : directory.data?.departments || [],
    agencyFilters.department,
  );
  const directoryProvinces = withSelectedLocation(
    isDirectMode ? directValues('province', directProvinces) : directory.data?.provinces || [],
    agencyFilters.province,
  );
  const directoryDistricts = withSelectedLocation(
    isDirectMode ? directValues('district', directDistricts) : directory.data?.districts || [],
    agencyFilters.district,
  );
  const search = agencySearch.trim().toLocaleLowerCase('es-PE');
  const agencies = isDirectMode
    ? pageAgencies.filter(
        (agency) =>
          (!agencyFilters.department || agency.department === agencyFilters.department) &&
          (!agencyFilters.province || agency.province === agencyFilters.province) &&
          (!agencyFilters.district || agency.district === agencyFilters.district) &&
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
  const rows = enabledDeliveryZones(fulfillment.delivery.zones);
  return (
    <main className="public-page rn-public-form">
      <div className="public-card">
        <header className="pf-business">
          {data.tenant.logoUrl ? (
            <img src={data.tenant.logoUrl} alt={'Logo de ' + data.tenant.name} />
          ) : (
            <div className="business-placeholder" aria-hidden="true">
              {data.tenant.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <strong className="pf-business-name">{data.tenant.name}</strong>
            <span className="pf-business-caption">
              <ShieldCheck size={13} aria-hidden="true" />
              Formulario del negocio
            </span>
          </div>
        </header>
        {!confirmation && <FormProgress />}
        {confirmation ? (
          <section className="confirmation" aria-live="polite">
            <Confetti />
            <div className="success-icon">
              <CircleCheck size={36} aria-hidden="true" />
            </div>
            <h1>¡Envío registrado!</h1>
            <p>El negocio recibió los datos para preparar tu envío.</p>
            {memorySaved === true && (
              <p>Recordamos tus preferencias para este negocio en este dispositivo.</p>
            )}
            {memorySaved === false && (
              <Notice>
                Tu envío está registrado. No pudimos guardar las preferencias; podrás completar tus
                datos normalmente en tu próxima visita.
              </Notice>
            )}
            <div className="reference-box">
              <small>TU CÓDIGO DE REGISTRO</small>
              <strong>{confirmation}</strong>
            </div>
            {receipt?.recipientName && (
              <dl className="pf-receipt" aria-label="Resumen del envío registrado">
                <div>
                  <dt>Destinatario</dt>
                  <dd>{receipt.recipientName}</dd>
                </div>
                {receipt.phone && (
                  <div>
                    <dt>WhatsApp</dt>
                    <dd>{displayPublicWhatsApp(receipt.phone)}</dd>
                  </div>
                )}
                <div>
                  <dt>{confirmationDelivery ? 'Fecha de entrega' : 'Fecha de despacho'}</dt>
                  <dd>{formatScheduledDate(receipt.scheduledDate)}</dd>
                </div>
                <div>
                  <dt>Método de entrega</dt>
                  <dd>
                    {confirmationDelivery ? 'Delivery' : receipt.carrierName || 'Agencia'}
                  </dd>
                </div>
                {!confirmationDelivery && receipt.agencyName && (
                  <div>
                    <dt>Agencia de destino</dt>
                    <dd>
                      {receipt.agencyName}
                      {receipt.agencyAddress && (
                        <>
                          <br />
                          {receipt.agencyAddress}
                        </>
                      )}
                    </dd>
                  </div>
                )}
                {confirmationDelivery && receipt.deliveryPublicHours && (
                  <div>
                    <dt>Horario aproximado de entrega</dt>
                    <dd>{deliveryHoursLabel(receipt.deliveryPublicHours)}</dd>
                  </div>
                )}
                {confirmationDelivery && receipt.deliveryAddress && (
                  <div>
                    <dt>Dirección de entrega</dt>
                    <dd>
                      {receipt.deliveryAddress}
                      {receipt.deliveryReference && (
                        <>
                          <br />
                          Referencia: {receipt.deliveryReference}
                        </>
                      )}
                    </dd>
                  </div>
                )}
                {[receipt.department, receipt.province, receipt.district].some(Boolean) && (
                  <div>
                    <dt>Ubicación</dt>
                    <dd>
                      {[receipt.department, receipt.province, receipt.district]
                        .filter(Boolean)
                        .join(' · ')}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {confirmationDelivery && <p>{deliveryCostLabel(receipt?.deliveryPublicFeeCents)}</p>}
            {summary?.enabled && summary.url && (
              <>
                <a
                  className="button full v2-whatsapp-button"
                  href={summary.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={18} aria-hidden="true" />
                  Enviar resumen por WhatsApp
                </a>
                <p>
                  Abre WhatsApp, revisa el resumen y confirma el envío del mensaje. Tu registro ya
                  está guardado.
                </p>
              </>
            )}
            {summary?.message && (
              <>
                <button type="button" className="button secondary" onClick={copySummary}>
                  <Copy size={16} aria-hidden="true" />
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
                Tu envío sigue registrado. Conserva este código; el negocio tiene el detalle. El
                resumen personal no se conserva al recargar esta página.
              </Notice>
            )}
            <p className="public-disclaimer">
              Esta solicitud no genera una guía oficial de transporte.
            </p>
            <button type="button" className="button secondary" onClick={restart}>
              Registrar otro envío
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </section>
        ) : (
          <>
            <div className="pf-intro">
              <h1>Agenda tu envío</h1>
              <p>Completa tus datos, elige cómo recibirlo y una fecha disponible.</p>
            </div>
            {((data.agencies || []).some((agency) => agency.isDemo) ||
              agencies.some((agency) => agency.isDemo) ||
              data.logisticsMode === 'direct-synthetic') && (
              <Notice>
                Catálogo de demostración: las agencias DEMO son ficticias. No se realizan envíos
                reales.
              </Notice>
            )}
            {submitError && (
              <div className="form-error-summary" ref={errorSummary} tabIndex={-1} role="alert">
                <strong>Revisa tu información</strong>
                <p>{submitError}</p>
              </div>
            )}
            {needsAgencyRefresh && (
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setSelectedAgency(null);
                  setLocation({ ...location, agencyId: '' });
                  directory.reload();
                }}
              >
                Actualizar agencias
              </button>
            )}
            {!data.carriers.length && !fulfillment.delivery.enabled ? (
              <Notice>
                Este negocio no tiene métodos de entrega disponibles. Contacta al negocio para
                consultar.
              </Notice>
            ) : (
              <form
                key={storageKey}
                ref={form}
                onSubmit={submit}
                className="form-stack pf-form"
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
                    !(
                      target instanceof HTMLInputElement ||
                      target instanceof HTMLSelectElement ||
                      target instanceof HTMLTextAreaElement
                    ) ||
                    !target.name
                  )
                    return;
                  event.preventDefault();
                  const messages: Record<string, string> = {
                    recipientName: 'Escribe el nombre completo.',
                    phone: 'Revisa tu número de WhatsApp.',
                    documentNumber: 'Completa un documento válido para el tipo elegido.',
                    privacyAccepted: 'Acepta la información de privacidad para continuar.',
                    deliveryMethod: 'Elige cómo recibirás tu envío.',
                  };
                  setFieldErrors((current) => ({
                    ...current,
                    [target.name]: messages[target.name] || target.validationMessage,
                  }));
                  if (!invalidFocusScheduled.current) {
                    invalidFocusScheduled.current = true;
                    requestAnimationFrame(() => {
                      target.focus();
                      invalidFocusScheduled.current = false;
                    });
                  }
                }}
              >
                <small>
                  Datos sin enviar. Todavía no hay un pedido registrado ni consumo de cupo.
                </small>
                <fieldset className="pf-section">
                  <legend>Tus datos</legend>
                  {demoMode && (
                    <>
                      <Notice>
                        Elige una ficha ficticia. No introduzcas datos personales reales.
                      </Notice>
                      <Field label="Ficha sintética">
                        <select
                          value={profileId}
                          onChange={(event) => setProfileId(event.target.value)}
                        >
                          {DEMO_PROFILES.map((profile) => (
                            <option key={profile.id} value={profile.id}>
                              {profile.recipientName}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </>
                  )}
                  <label className="field" htmlFor={formId + '-phone'}>
                    <span>WhatsApp</span>
                    <div className="pf-phone">
                      <span aria-hidden="true">+51</span>
                      <input
                        id={formId + '-phone'}
                        name="phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        required
                        pattern="9[0-9]{8}"
                        maxLength={24}
                        value={demoMode ? demoProfile.phone : phone}
                        readOnly={demoMode || busy}
                        onChange={(event) => changePhone(event.target.value)}
                        placeholder="999 123 456"
                        aria-describedby={[
                          formId + '-phone-hint',
                          fieldErrors.phone ? formId + '-phone-error' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        aria-invalid={fieldErrors.phone ? true : undefined}
                      />
                    </div>
                    <small id={formId + '-phone-hint'}>
                      El prefijo +51 ya está incluido. Escribe 9 dígitos, empezando en 9.
                    </small>
                    {fieldErrors.phone && (
                      <small id={formId + '-phone-error'} className="v2-field-error">
                        {fieldErrors.phone}
                      </small>
                    )}
                  </label>
                  {!demoMode && data.customerMemoryEnabled && (
                    <CustomerMemoryControls
                      slug={slug || ''}
                      phone={phone}
                      disabled={busy}
                      resetKey={memoryResetKey}
                      onRecovered={useRememberedProfile}
                    />
                  )}
                  <div hidden={!phoneReady}>
                    <Field label="Nombre completo" error={fieldErrors.recipientName}>
                      <input
                        value={demoMode ? demoProfile.recipientName : recipientName}
                        onChange={(event) => {
                          memoryTouched.current.name = true;
                          setRecipientName(event.target.value);
                        }}
                        disabled={!phoneReady}
                        readOnly={demoMode || busy}
                        name="recipientName"
                        autoComplete="name"
                        required
                        minLength={3}
                        maxLength={140}
                        placeholder="Nombres y apellidos"
                      />
                    </Field>
                  </div>
                </fieldset>
                <fieldset
                  className="pf-section"
                  hidden={!methodsReady}
                  disabled={!methodsReady || busy}
                  data-field="deliveryMethod"
                  tabIndex={-1}
                  aria-describedby={
                    fieldErrors.deliveryMethod ? formId + '-method-error' : undefined
                  }
                >
                  <legend>¿Cómo recibirás tu pedido?</legend>
                  <div
                    className={
                      'pf-method-grid' +
                      (data.carriers.length + Number(fulfillment.delivery.enabled) > 3
                        ? ' pf-many-methods'
                        : '')
                    }
                  >
                    {data.carriers.map((carrier) => (
                      <label
                        key={carrier.id}
                        className={
                          'pf-method' +
                          (method === carrier.id ? ' is-selected' : '') +
                          (busy ? ' is-disabled' : '')
                        }
                      >
                        <input
                          type="radio"
                          name="deliveryMethod"
                          value={carrier.id}
                          checked={method === carrier.id}
                          required
                          disabled={busy}
                          onChange={() => chooseMethod(carrier.id)}
                        />
                        <Truck size={23} aria-hidden="true" />
                        <span>{carrier.id === 'marvisur' ? 'Expreso Marvisur' : carrier.name}</span>
                      </label>
                    ))}
                    {fulfillment.delivery.enabled && (
                      <label
                        className={
                          'pf-method' +
                          (isDelivery ? ' is-selected' : '') +
                          (busy ? ' is-disabled' : '')
                        }
                      >
                        <input
                          type="radio"
                          name="deliveryMethod"
                          value="delivery"
                          checked={isDelivery}
                          required
                          disabled={busy}
                          onChange={() => chooseMethod('delivery')}
                        />
                        <Bike size={23} aria-hidden="true" />
                        <span>
                          Delivery
                          {fulfillment.delivery.presentation?.coverageName && (
                            <small className="pf-delivery-coverage">
                              {fulfillment.delivery.presentation.coverageName}
                            </small>
                          )}
                        </span>
                      </label>
                    )}
                  </div>
                  {fieldErrors.deliveryMethod && (
                    <p className="v2-field-error" id={formId + '-method-error'}>
                      {fieldErrors.deliveryMethod}
                    </p>
                  )}
                </fieldset>
                <div className="pf-progressive-fields" hidden={!methodsReady}>
                  {method && (
                    <>
                      {isDelivery ? (
                        <fieldset className="pf-section">
                          <legend>¿Dónde lo recibirás?</legend>
                          <PublicDeliveryPicker
                            zones={rows}
                            selected={zone}
                            disabled={busy || !methodsReady}
                            error={fieldErrors.district}
                            onChange={(next) => {
                              memoryTouched.current.location = true;
                              setLocation({
                                ...emptyLocation,
                                department: next.department,
                                province: next.province,
                                district: next.district,
                              });
                              setScheduledDate('');
                            }}
                          />
                          <Field label="Dirección de entrega" error={fieldErrors.deliveryAddress}>
                            <input
                              key={demoMode ? demoProfile.id : undefined}
                              value={demoMode ? demoProfile.deliveryAddress : deliveryAddress}
                              onChange={(event) => {
                                memoryTouched.current.address = true;
                                setDeliveryAddress(event.target.value);
                              }}
                              readOnly={demoMode || busy}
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
                              value={demoMode ? demoProfile.deliveryReference : deliveryReference}
                              onChange={(event) => {
                                memoryTouched.current.reference = true;
                                setDeliveryReference(event.target.value);
                              }}
                              readOnly={demoMode || busy}
                              name="deliveryReference"
                              maxLength={300}
                              placeholder="Un punto de referencia"
                            />
                          </Field>
                          {zone ? (
                            <DeliveryInformation
                              fee={zone.publicFeeCents}
                              presentation={fulfillment.delivery.presentation}
                            />
                          ) : !fulfillment.delivery.zones.some(
                              (district) => district.publicFeeCents != null,
                            ) && !fulfillment.delivery.presentation?.message ? (
                            <Notice>{DELIVERY_COST_NOTICE}</Notice>
                          ) : null}
                          {!rows.length && (
                            <Notice>
                              Este negocio aún no tiene zonas de delivery disponibles. Consulta con
                              el negocio.
                            </Notice>
                          )}
                        </fieldset>
                      ) : (
                        <fieldset className="pf-section">
                          <legend>Elige tu agencia</legend>
                          {data.catalogTestOnly === true && (
                            <Notice>
                              Catálogo de prueba del Excel. Operación actual y disponibilidad de
                              recojo pendientes de verificación.
                            </Notice>
                          )}
                          {allowedRecipientDocuments(method).length > 0 && (
                            <>
                              <Field
                                label="Documento del destinatario"
                                error={fieldErrors.documentType}
                              >
                                <select
                                  name="documentType"
                                  value={documentType}
                                  required
                                  disabled={busy}
                                  onChange={(event) => {
                                    setDocumentType(event.target.value);
                                    const input =
                                      form.current?.elements.namedItem('documentNumber');
                                    if (input instanceof HTMLInputElement) input.value = '';
                                  }}
                                >
                                  {allowedRecipientDocuments(method).map((type) => (
                                    <option key={type} value={type}>
                                      {recipientDocumentRules[type].label}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <Field label="Número de documento" error={fieldErrors.documentNumber}>
                                <input
                                  key={method}
                                  name="documentNumber"
                                  required
                                  readOnly={busy}
                                  inputMode={
                                    recipientDocumentRules[documentType as RecipientDocument]
                                      ?.inputMode || 'numeric'
                                  }
                                  pattern={
                                    recipientDocumentRules[documentType as RecipientDocument]
                                      ?.pattern || '[0-9]{8}'
                                  }
                                  maxLength={
                                    recipientDocumentRules[documentType as RecipientDocument]
                                      ?.maxLength || 8
                                  }
                                  autoComplete="off"
                                />
                              </Field>
                              <small>
                                Identifica al destinatario. El negocio debe completar sus propios
                                documentos de remitente y los requisitos de la transportista. Este
                                registro no genera una guía.
                              </small>
                            </>
                          )}

                          <PublicAgencyPicker
                            key={method}
                            agencies={agencies}
                            selectedAgency={selectedAgency}
                            search={agencySearch}
                            onSearchChange={(value) => {
                              setAgencySearch(value);
                              setSelectedAgency(null);
                              setLocation({ ...emptyLocation, carrierId: method });
                              if (!isDirectMode) setAgencyPage(1);
                            }}
                            onSelect={(agency) => {
                              memoryTouched.current.location = true;
                              chooseAgency(agency);
                            }}
                            onClear={() => {
                              memoryTouched.current.location = true;
                              setSelectedAgency(null);
                              setLocation({ ...emptyLocation, carrierId: method });
                              setAgencyFilters({ ...emptyAgencyFilters });
                              setAgencySearch('');
                              if (!isDirectMode) setAgencyPage(1);
                            }}
                            loading={directoryLoading}
                            error={directory.error}
                            onRetry={directory.reload}
                            fieldError={fieldErrors.agencyId}
                            page={agencyPage}
                            total={directoryTotal}
                            pageSize={directoryPageSize}
                            onPageChange={setAgencyPage}
                            filterScope={isDirectMode ? 'page' : 'catalog'}
                            filters={agencyFilters}
                            departments={directoryDepartments}
                            provinces={directoryProvinces}
                            districts={directoryDistricts}
                            onFilterChange={(field, value) => {
                              setAgencyFilters((current) => ({
                                ...current,
                                [field]: value,
                                ...(field === 'department'
                                  ? { province: '', district: '' }
                                  : field === 'province'
                                    ? { district: '' }
                                    : {}),
                              }));
                              setSelectedAgency(null);
                              setLocation({ ...emptyLocation, carrierId: method });
                              if (!isDirectMode) setAgencyPage(1);
                            }}
                            nearby={
                              canUseNearby
                                ? {
                                    active: !!nearbyActive,
                                    pending: geolocationPending,
                                    error: geolocationError,
                                    onLocate: locateNearby,
                                    onClear: clearNearby,
                                  }
                                : undefined
                            }
                            lastSyncedAt={directory.data?.catalog?.lastSyncedAt}
                            disabled={busy}
                          />
                        </fieldset>
                      )}
                      <fieldset
                        className="pf-section"
                        disabled={!methodsReady}
                        hidden={isDelivery ? !zone : !selectedAgency}
                      >
                        <legend>
                          {isDelivery ? 'Programa tu entrega' : 'Programa tu despacho'}
                        </legend>
                        <div className="pf-cutoff">
                          <Clock3 size={17} aria-hidden="true" />
                          <span>
                            Hora de corte: <strong>{schedule.cutoffTime}</strong>
                            {schedule.allowSameDay
                              ? '. El mismo día, sólo antes de esta hora.'
                              : '. Elige una fecha con anticipación.'}{' '}
                            <small>{schedule.timeZone || 'America/Lima'}</small>
                          </span>
                        </div>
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
                      </fieldset>
                    </>
                  )}
                  <details className="pf-optional">
                    <summary>Agregar una nota (opcional)</summary>
                    <div className="pf-optional-body">
                      <Field label="Observaciones (opcional)" error={fieldErrors.notes}>
                        <textarea
                          defaultValue={demoMode ? '' : undefined}
                          readOnly={demoMode || busy}
                          name="notes"
                          maxLength={1000}
                          rows={2}
                          placeholder="Algo más que el negocio deba saber"
                        />
                      </Field>
                    </div>
                  </details>
                  <div className="honeypot" aria-hidden="true">
                    <label>
                      Sitio web
                      <input name="website" autoComplete="off" tabIndex={-1} />
                    </label>
                  </div>
                  {!demoMode &&
                    data.customerMemoryEnabled &&
                    memoryProfile?.common.phone !== nationalWhatsAppInput(phone) && (
                      <details className="public-help">
                        <summary>Facilitar mi próximo pedido (opcional)</summary>
                        <label className="check-label">
                          <input
                            type="checkbox"
                            checked={rememberCustomer}
                            disabled={busy}
                            onChange={(event) => setRememberCustomer(event.target.checked)}
                          />
                          <span>
                            Guardar mis datos por 30 días para mi próximo pedido en este dispositivo
                            (opcional).
                          </span>
                        </label>
                      </details>
                    )}
                  <label className="check-label">
                    <input name="privacyAccepted" type="checkbox" required disabled={busy} />
                    <span>
                      Autorizo a {data.tenant.name} a tratar mis datos para coordinar este envío. He
                      leído la{' '}
                      <Link to="/legal/privacidad" target="_blank" rel="noopener noreferrer">
                        información de privacidad
                      </Link>{' '}
                      {data.legalNotice
                        ? '(versión ' + data.legalNotice.version + ').'
                        : '(borrador).'}
                    </span>
                  </label>
                  {fieldErrors.privacyAccepted && (
                    <p className="v2-field-error">{fieldErrors.privacyAccepted}</p>
                  )}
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
                  {submitError && <p className="v2-field-error">{submitError}</p>}
                  <button
                    className="button full pf-submit"
                    disabled={busy || !method || !methodsReady}
                    type="submit"
                  >
                    {busy ? 'Agendando…' : 'Agendar y ver resumen'}
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                  <small className="pf-submit-caption">
                    Se registra una solicitud. No genera una guía oficial.
                  </small>
                </div>
              </form>
            )}
          </>
        )}
        {!demoMode && data.customerMemoryEnabled && (
          <CustomerMemoryPrivacyControls
            key={slug}
            slug={slug || ''}
            disabled={busy}
            onForgot={() => {
              clearRememberedFields();
              setMemoryProfile(null);
              setRememberCustomer(false);
              setMemoryResetKey((value) => value + 1);
            }}
          />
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
