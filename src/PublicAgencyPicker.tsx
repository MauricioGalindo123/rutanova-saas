import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { Agency } from './lib/api';
import type { AgencyPickupStatus } from '../shared/fulfillment';
import './public-agency-picker.css';

type GeographyField = 'department' | 'province' | 'district';
const pickupLabels: Record<AgencyPickupStatus, string> = {
  confirmed: 'Recojo confirmado',
  unavailable: 'Recojo no permitido',
  unknown: 'Recojo por confirmar',
};
function agencyPickupStatus(agency: Agency): AgencyPickupStatus | null {
  if (agency.pickupStatus) return agency.pickupStatus;
  if (agency.externalProvider !== 'tracking-peru') return null;
  return agency.services?.pickup === true
    ? 'confirmed'
    : agency.services?.pickup === false
      ? 'unavailable'
      : 'unknown';
}
function PickupBadge({ status }: { status: AgencyPickupStatus | null }) {
  return status ? (
    <small className="rn-agency-pickup-badge" data-pickup-status={status}>
      {pickupLabels[status]}
    </small>
  ) : null;
}
export interface PublicAgencyPickerProps {
  agencies: Agency[];
  selectedAgency: Agency | null;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (agency: Agency) => void;
  onClear: () => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
  fieldError?: string;
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  filterScope: 'catalog' | 'page';
  filters: Record<GeographyField, string>;
  departments: string[];
  provinces: string[];
  districts: string[];
  onFilterChange: (field: GeographyField, value: string) => void;
  nearby?: {
    active: boolean;
    pending: boolean;
    error: string;
    onLocate: () => void;
    onClear: () => void;
  };
  lastSyncedAt?: string | null;
  disabled?: boolean;
}

function locationLabel(agency: Agency): string {
  return [
    ...new Set(
      [agency.locality, agency.district, agency.province, agency.department].filter(Boolean),
    ),
  ].join(' · ');
}
function distanceLabel(agency: Agency): string | null {
  return typeof agency.distanceKm === 'number' &&
    Number.isFinite(agency.distanceKm) &&
    agency.distanceKm >= 0
    ? agency.distanceKm.toLocaleString('es-PE', { maximumFractionDigits: 1 }) +
        ' km aprox. en línea recta'
    : null;
}
function sourceLink(value?: string | null): string | null {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
function updateLabel(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('es-PE', { timeZone: 'America/Lima' })
    : null;
}

export default function PublicAgencyPicker({
  agencies,
  selectedAgency,
  search,
  onSearchChange,
  onSelect,
  onClear,
  loading,
  error,
  onRetry,
  fieldError,
  page,
  total,
  pageSize,
  onPageChange,
  filterScope,
  filters,
  departments,
  provinces,
  districts,
  onFilterChange,
  nearby,
  lastSyncedAt,
  disabled = false,
}: PublicAgencyPickerProps) {
  const id = useId();
  const inputId = id + '-search';
  const listId = id + '-options';
  const hintId = id + '-hint';
  const errorId = id + '-error';
  const pickupWarningId = id + '-pickup-warning';
  const [open, setOpen] = useState(false);
  const [activeOption, setActiveOption] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const resultsOpen = open && !selectedAgency;
  const hasOptions = resultsOpen && !loading && !error && agencies.length > 0;
  const activeIndex = activeOption >= 0 ? Math.min(activeOption, agencies.length - 1) : -1;
  const canGoBack = page > 1;
  const canGoForward = page * Math.max(1, pageSize) < total;
  const source = sourceLink(selectedAgency?.sourceUrl);
  const updated = updateLabel(lastSyncedAt);
  const selectedPickupStatus = selectedAgency ? agencyPickupStatus(selectedAgency) : null;

  useEffect(() => setActiveOption(-1), [search, page, loading]);
  useEffect(() => {
    if (hasOptions && activeIndex >= 0)
      listRef.current
        ?.querySelector<HTMLElement>('[data-active="true"]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, hasOptions]);

  function choose(agency: Agency) {
    if (disabled || loading) return;
    setOpen(false);
    setActiveOption(-1);
    onSelect(agency);
    requestAnimationFrame(() => changeRef.current?.focus());
  }
  function clearSelection() {
    onClear();
    setOpen(true);
    setActiveOption(-1);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      setActiveOption(-1);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (!loading && !error && agencies.length) {
        const next =
          event.key === 'ArrowDown'
            ? activeIndex < 0
              ? 0
              : (activeIndex + 1) % agencies.length
            : activeIndex < 0
              ? agencies.length - 1
              : (activeIndex - 1 + agencies.length) % agencies.length;
        setActiveOption(next);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (hasOptions && activeIndex >= 0) choose(agencies[activeIndex]);
      else setOpen(true);
    }
  }
  function changePage(next: number) {
    if (disabled || loading) return;
    onPageChange(next);
    setOpen(true);
    setActiveOption(-1);
    inputRef.current?.focus();
  }

  return (
    <div
      className="rn-agency-picker"
      data-field="agencyId"
      tabIndex={-1}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      role="group"
      aria-label="Agencia de destino"
      aria-describedby={fieldError ? errorId : undefined}
    >
      <input type="hidden" name="agencyId" value={selectedAgency?.id || ''} />
      {selectedAgency ? (
        <div className="rn-agency-selected" aria-label="Agencia seleccionada">
          <span className="rn-agency-selected-mark" aria-hidden="true">
            <Check size={18} />
          </span>
          <div className="rn-agency-selected-info">
            <strong>{selectedAgency.name}</strong>
            <PickupBadge status={selectedPickupStatus} />
            {locationLabel(selectedAgency) && <span>{locationLabel(selectedAgency)}</span>}
            {selectedAgency.address && <p>{selectedAgency.address}</p>}
            {(selectedAgency.verificationStatus === 'pendiente' ||
              selectedAgency.operationalStatus === 'desconocido') && (
              <small>Datos de directorio. Confirma la disponibilidad actual con la agencia.</small>
            )}
            {selectedAgency.reference && (
              <p className="rn-agency-reference">Referencia: {selectedAgency.reference}</p>
            )}
            {distanceLabel(selectedAgency) && <small>{distanceLabel(selectedAgency)}</small>}
          </div>
          <button
            type="button"
            className="rn-agency-change"
            ref={changeRef}
            onClick={clearSelection}
            disabled={disabled}
            aria-describedby={selectedPickupStatus === 'unknown' ? pickupWarningId : undefined}
          >
            Cambiar agencia
          </button>
        </div>
      ) : (
        <div className="rn-agency-search-field">
          <label htmlFor={inputId}>Busca tu ciudad o agencia</label>
          <div className="rn-agency-search-control">
            <Search size={19} aria-hidden="true" />
            <input
              ref={inputRef}
              id={inputId}
              type="search"
              role="combobox"
              autoComplete="off"
              autoCapitalize="words"
              spellCheck={false}
              value={search}
              placeholder="Huancayo, Chiclayo, Los Olivos…"
              disabled={disabled}
              aria-autocomplete="list"
              aria-expanded={hasOptions}
              aria-controls={hasOptions ? listId : undefined}
              aria-activedescendant={
                hasOptions && activeIndex >= 0 ? listId + '-' + activeIndex : undefined
              }
              aria-describedby={[hintId, fieldError ? errorId : ''].filter(Boolean).join(' ')}
              aria-invalid={fieldError ? true : undefined}
              onFocus={() => setOpen(true)}

              onKeyDown={keyboard}
              onChange={(event) => {
                setOpen(true);
                setActiveOption(-1);
                onSearchChange(event.target.value);
              }}
            />
          </div>
          <p className="rn-agency-hint" id={hintId}>
            {filterScope === 'page'
              ? 'Busca en esta página. Puedes cargar otra si no encuentras tu agencia.'
              : 'Busca por ciudad, distrito, nombre o dirección. Elige una sugerencia.'}
          </p>
          {resultsOpen && (
            <div className="rn-agency-results" aria-busy={loading}>
              {loading ? (
                <p className="rn-agency-status" role="status">
                  <LoaderCircle size={18} className="rn-agency-spin" aria-hidden="true" />
                  Buscando agencias…
                </p>
              ) : error ? (
                <div className="rn-agency-status rn-agency-load-error" role="alert">
                  <p>No pudimos cargar las agencias. {error}</p>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={onRetry}
                    disabled={disabled}
                  >
                    Reintentar
                  </button>
                </div>
              ) : agencies.length ? (
                <>
                  <p className="rn-agency-results-label" role="status">
                    Elige tu agencia de destino
                  </p>
                  <div
                    id={listId}
                    role="listbox"
                    aria-label="Agencias disponibles"
                    ref={listRef}
                    className="rn-agency-options"
                  >
                    {agencies.map((agency, index) => (
                      <div
                        id={listId + '-' + index}
                        key={agency.id}
                        role="option"
                        data-agency-id={agency.id}
                        aria-selected={activeIndex === index}
                        data-active={activeIndex === index ? 'true' : undefined}
                        className="rn-agency-option"
                        onMouseDown={(event) => event.preventDefault()}
                        onPointerMove={() => setActiveOption(index)}
                        onClick={() => choose(agency)}
                      >
                        <MapPin size={17} aria-hidden="true" />
                        <div>
                          <strong>{agency.name}</strong>
                          <PickupBadge status={agencyPickupStatus(agency)} />
                          {locationLabel(agency) && <span>{locationLabel(agency)}</span>}
                          {agency.address && <p>{agency.address}</p>}
                          {distanceLabel(agency) && <small>{distanceLabel(agency)}</small>}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="rn-agency-status" role="status">
                  No encontramos agencias disponibles. Prueba otra ciudad o revisa los filtros.
                </p>
              )}
              {!loading && !error && (canGoBack || canGoForward) && (
                <div className="rn-agency-pages">
                  <button
                    type="button"
                    disabled={disabled || !canGoBack}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => changePage(page - 1)}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                    Anteriores
                  </button>
                  <span>Página {page}</span>
                  <button
                    type="button"
                    disabled={disabled || !canGoForward}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => changePage(page + 1)}
                  >
                    Ver más agencias
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {fieldError && (
        <p id={errorId} className="rn-agency-field-error" role="alert">
          {fieldError}
        </p>
      )}
      {selectedPickupStatus === 'unknown' && (
        <p className="rn-agency-pickup-warning" id={pickupWarningId} role="status">
          Esta agencia no informa disponibilidad de recojo. El negocio debe confirmarla con la
          agencia antes de coordinar el envío.
        </p>
      )}
      {selectedAgency && !selectedAgency.district && (
        <p className="rn-agency-hint">
          Este punto no informa un distrito. Revisa su nombre y dirección antes de confirmar.
        </p>
      )}
      <details className="rn-agency-advanced">
        <summary>
          <SlidersHorizontal size={16} aria-hidden="true" />
          Filtros avanzados
        </summary>
        <div className="rn-agency-advanced-body">
          <p className="rn-agency-hint">
            La ubicación es opcional. Úsala para reducir los resultados.
          </p>
          {(
            [
              ['department', 'Departamento', departments, false],
              ['province', 'Provincia', provinces, !filters.department],
              ['district', 'Distrito o localidad', districts, !filters.province],
            ] as const
          ).map(([field, label, options, unavailable]) => (
            <label className="rn-agency-filter" key={field}>
              <span>{label}</span>
              <select
                aria-label={label}
                value={filters[field]}
                disabled={disabled || loading || unavailable || nearby?.active}
                onChange={(event) => {
                  setOpen(true);
                  onFilterChange(field, event.target.value);
                }}
              >
                <option value="">Todos</option>
                {options.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {nearby && (
            <div className="rn-agency-nearby">
              <p className="rn-agency-hint">
                Si quieres, comparte tu ubicación con RutaNova sólo para ordenar las agencias
                cercanas. No se guarda con el pedido.
              </p>
              <div className="rn-agency-nearby-actions">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(true);
                    nearby.onLocate();
                  }}
                  disabled={disabled || nearby.pending}
                >
                  {nearby.pending ? (
                    <LoaderCircle size={17} className="rn-agency-spin" aria-hidden="true" />
                  ) : (
                    <LocateFixed size={17} aria-hidden="true" />
                  )}
                  {nearby.pending ? 'Buscando ubicación…' : 'Buscar cerca de mí'}
                </button>
                {(nearby.active || nearby.pending) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(true);
                      nearby.onClear();
                    }}
                    disabled={disabled}
                  >
                    Volver a búsqueda manual
                  </button>
                )}
              </div>
              {nearby.pending && (
                <p className="rn-agency-hint" role="status">
                  Esperando el permiso de ubicación del navegador…
                </p>
              )}
              {nearby.error && (
                <p className="rn-agency-hint" role="status">
                  {nearby.error}
                </p>
              )}
              {nearby.active && (
                <p className="rn-agency-hint" role="status">
                  Incluimos distritos vecinos. La distancia es aproximada y en línea recta, no por
                  carretera.
                </p>
              )}
            </div>
          )}
        </div>
      </details>
      {(source || selectedAgency?.consultedAt || updated) && (
        <p className="rn-agency-source">
          {source && (
            <a href={source} target="_blank" rel="noopener noreferrer">
              Fuente del transportista
            </a>
          )}
          {selectedAgency?.consultedAt && <span>Consulta: {selectedAgency.consultedAt}</span>}
          {updated && <span>Catálogo actualizado: {updated}</span>}
        </p>
      )}
    </div>
  );
}
