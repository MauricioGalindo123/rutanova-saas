import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Search,
} from 'lucide-react';
import type { Agency } from './lib/api';
import type { AgencyPickupStatus } from '../shared/fulfillment';
import './public-agency-picker.css';

function agencyPickupStatus(agency: Agency): AgencyPickupStatus | null {
  if (agency.pickupStatus) return agency.pickupStatus;
  if (agency.externalProvider !== 'tracking-peru') return null;
  return agency.services?.pickup === true
    ? 'confirmed'
    : agency.services?.pickup === false
      ? 'unavailable'
      : 'unknown';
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
  nearby?: {
    active: boolean;
    pending: boolean;
    error: string;
    onLocate: () => void;
    onClear: () => void;
  };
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
  nearby,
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

            {locationLabel(selectedAgency) && <span>{locationLabel(selectedAgency)}</span>}
            {selectedAgency.address && <p>{selectedAgency.address}</p>}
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
                  No encontramos agencias disponibles. Prueba otro nombre, ciudad o dirección.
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
        <small className="rn-agency-hint" id={pickupWarningId}>
          Confirma el recojo con la agencia.
        </small>
      )}
      {!selectedAgency && nearby && (
        <div className="rn-agency-nearby">
          <p className="rn-agency-hint">
            Usaremos tu ubicación sólo para ordenar agencias cercanas.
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
  );
}
