import { ShalomExportPanel } from './ShalomExportPanel';
import './operations-workflow.css';
import ShipmentBoard from './ShipmentBoard';
import TrackingPanel from './TrackingPanel';
import './operations.css';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { publicFormUrl } from '../shared/production-domains';
import {
  ArrowUpRight,
  Search,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Save,
  Trash2,
  RefreshCw,
  MessageCircle,
  Copy,
} from 'lucide-react';
import {
  Badge,
  Empty,
  Field,
  Modal,
  Notice,
  PageTitle,
  Spinner,
  useLoad,
  useDebouncedValue,
} from './components';
import { useAuth } from './context';
import {
  api,
  json,
  statusLabels,
  formatDate,
  formatScheduledDate,
  type WhatsAppSummary,
  type Carrier,
  type Shipment,
  type Status,
} from './lib/api';
import { generalReportFilename } from '../shared/calendar-date';
import { buyerWhatsAppUrl, deliveryCostLabel } from '../shared/fulfillment';
export interface ShipmentList {
  shipments: Shipment[];
  total: number;
  page: number;
  pageSize: number;
}
function ShipmentDetail({
  initial,
  onClose,
  onSaved,
}: {
  initial: Shipment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { session } = useAuth();
  const { data, error, loading } = useLoad<{ shipment: Shipment }>('/api/shipments/' + initial.id);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const whatsapp = useLoad<WhatsAppSummary>('/api/shipments/' + initial.id + '/whatsapp');
  const [busy, setBusy] = useState(false);
  const canWrite = session!.membership.permissions.includes('shipments:write');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (
      fields.status !== data?.shipment.status &&
      ['despachado', 'cancelado'].includes(String(fields.status)) &&
      !window.confirm('¿Cambiar este pedido a ' + statusLabels[fields.status as Status] + '?')
    )
      return;
    setBusy(true);
    setErr('');
    try {
      await api('/api/shipments/' + initial.id, {
        method: 'PATCH',
        body: json(fields),
      });
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reportSpam() {
    const reason = window.prompt(
      'Explica por qué este registro es spam (mínimo 10 caracteres). No incluyas datos personales.',
    );
    if (reason === null) return;
    if (reason.trim().length < 10 || reason.trim().length > 300) {
      setErr('Escribe un motivo de entre 10 y 300 caracteres.');
      return;
    }
    if (
      !window.confirm(
        '¿Cancelar este registro como spam y solicitar la recuperación de su cupo? El servidor comprobará que sea elegible y que no se haya recuperado antes.',
      )
    )
      return;
    setBusy(true);
    setErr('');
    try {
      await api('/api/shipments/' + initial.id + '/spam', {
        method: 'POST',
        body: json({ confirm: true, reason: reason.trim() }),
      });
      onSaved();
      onClose();
    } catch (error) {
      setErr((error as Error).message);
      setBusy(false);
    }
  }
  async function remove() {
    if (
      !window.confirm(
        '¿Eliminar este registro y sus datos personales? Esta acción no se puede deshacer.',
      )
    )
      return;
    setBusy(true);
    try {
      await api('/api/shipments/' + initial.id, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={'Envío ' + initial.reference} onClose={onClose}>
      {loading ? (
        <Spinner />
      ) : error || !data ? (
        <Notice kind="error">{error}</Notice>
      ) : (
        <>
          <div className="detail-meta">
            <Badge status={data.shipment.status} />
            <span>{formatDate(data.shipment.createdAt)}</span>
          </div>
          {err && <Notice kind="error">{err}</Notice>}
          {whatsapp.error && (
            <Notice kind="error">No se pudo preparar el resumen: {whatsapp.error}</Notice>
          )}
          {whatsapp.data && (
            <>
              <div className="v2-detail-actions">
                {whatsapp.data.enabled && whatsapp.data.url && (
                  <a
                    className="button secondary"
                    href={whatsapp.data.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={16} />
                    Abrir resumen por WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  className="button secondary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(whatsapp.data!.message);
                      setCopied('Resumen copiado');
                    } catch {
                      setCopied('Selecciona y copia el resumen debajo.');
                    }
                  }}
                >
                  <Copy size={16} />
                  {copied || 'Copiar resumen'}
                </button>
              </div>
              <details>
                <summary>Resumen del registro guardado</summary>
                <pre className="v2-summary-preview">{whatsapp.data.message}</pre>
              </details>
              <p className="footnote">
                El enlace abre el WhatsApp del negocio. La persona confirma el envío del mensaje en
                WhatsApp; no se registra un estado de entrega.
              </p>
            </>
          )}
          <TrackingPanel shipment={data.shipment} canWrite={canWrite} />
          <form className="form-stack" onSubmit={submit}>
            <Field label="Destinatario">
              <input
                name="recipientName"
                required
                minLength={3}
                maxLength={140}
                defaultValue={data.shipment.recipientName}
                disabled={!canWrite}
              />
            </Field>
            <Field label="Teléfono">
              <input
                name="phone"
                required
                pattern="[+0-9 ()-]{7,20}"
                defaultValue={data.shipment.phone}
                disabled={!canWrite}
              />
            </Field>
            <div className="detail-destination">
              <strong>
                {data.shipment.deliveryMethod === 'delivery'
                  ? 'Delivery'
                  : data.shipment.carrierName}
              </strong>
              <span>
                {data.shipment.deliveryMethod === 'delivery'
                  ? 'Zona de delivery: ' + data.shipment.district
                  : data.shipment.agencyName}
              </span>
              <span>
                {data.shipment.deliveryMethod === 'delivery'
                  ? 'Entrega programada: '
                  : 'Despacho a transportista: '}
                {formatScheduledDate(data.shipment.scheduledDate)}
              </span>
              {data.shipment.deliveryAddress && (
                <span>Dirección: {data.shipment.deliveryAddress}</span>
              )}
              {data.shipment.deliveryReference && (
                <span>Referencia: {data.shipment.deliveryReference}</span>
              )}
              {data.shipment.deliveryMethod === 'delivery' && (
                <span>{deliveryCostLabel(data.shipment.deliveryPublicFeeCents)}</span>
              )}
              {data.shipment.deliveryPublicFeeCents == null &&
                data.shipment.deliveryFeeCents != null && (
                  <span>
                    Tarifa interna registrada: S/{' '}
                    {(data.shipment.deliveryFeeCents / 100).toFixed(2)}
                  </span>
                )}
              <span>
                {data.shipment.department} / {data.shipment.province} / {data.shipment.district}
              </span>
              {data.shipment.documentType && (
                <span>
                  {data.shipment.documentType}: {data.shipment.documentNumber}
                </span>
              )}
            </div>
            <Field label="Estado interno">
              <select name="status" defaultValue={data.shipment.status} disabled={!canWrite}>
                {Object.entries(statusLabels).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Observaciones">
              <textarea
                name="notes"
                maxLength={1000}
                rows={3}
                defaultValue={data.shipment.notes}
                disabled={!canWrite}
              />
            </Field>
            {canWrite && (
              <button className="button" disabled={busy}>
                <Save size={16} />
                {busy ? 'Guardando…' : 'Guardar cambios'}
              </button>
            )}
            {session!.membership.role === 'admin' && (
              <button type="button" className="button danger" onClick={remove} disabled={busy}>
                <Trash2 size={16} />
                Eliminar registro
              </button>
            )}
          </form>
          {session!.membership.role === 'admin' && (
            <button type="button" className="button secondary" disabled={busy} onClick={reportSpam}>
              Cancelar como spam y recuperar cupo
            </button>
          )}
        </>
      )}
    </Modal>
  );
}
export default function ShipmentsPage() {
  const [params, setParams] = useSearchParams();
  const { session } = useAuth();
  const [q, setQ] = useState(params.get('buscar') || '');
  const search = useDebouncedValue(q);
  const [agency, setAgency] = useState('');
  const [destination, setDestination] = useState('');
  const [view, setView] = useState<'table' | 'board'>('table');
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState('');
  const [carrier, setCarrier] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState('');
  const [dateMode, setDateMode] = useState('day');
  const [scheduledFrom, setScheduledFrom] = useState('');
  const [scheduledTo, setScheduledTo] = useState('');
  const [sort, setSort] = useState('createdAt');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<Status>('preparacion');
  const [detail, setDetail] = useState<Shipment | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [deleteSelection, setDeleteSelection] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [shalomExport, setShalomExport] = useState<{ query: string; ids?: string[] } | null>(null);
  const invalidRange =
    dateMode === 'range' && Boolean(scheduledFrom && scheduledTo && scheduledFrom > scheduledTo);
  const filtersActive = Boolean(
    q ||
    status ||
    carrier ||
    deliveryMethod ||
    agency ||
    destination ||
    scheduledFrom ||
    scheduledTo,
  );
  const query = new URLSearchParams({
    q: search,
    agency,
    destination,
    status,
    carrierId: carrier,
    deliveryMethod,
    scheduledFrom,
    scheduledTo: dateMode === 'day' ? scheduledFrom : scheduledTo,
    sort,
    direction: 'desc',
    page: String(page),
    pageSize: '25',
  }).toString();
  const list = useLoad<ShipmentList>(
    q === search && !invalidRange ? '/api/shipments?' + query : null,
  );
  const { data, error, reload } = list;
  const loading = list.loading || q !== search;
  const catalog = useLoad<{ carriers: Carrier[] }>('/api/catalog/carriers?scope=history');
  const canWrite = session!.membership.permissions.includes('shipments:write');
  const canExport =
    session!.membership.permissions.includes('exports:read') &&
    session!.subscription.active &&
    session!.subscription.features.includes('exports');
  const canPrint =
    session!.subscription.active &&
    session!.subscription.features.includes('labels') &&
    session!.membership.permissions.includes('labels:print');
  const canSelect = canWrite || canExport || canPrint;
  const canDelete =
    canWrite && session!.membership.role === 'admin' && session!.subscription.active;
  const linkedId = params.get('pedido');
  const linked = useLoad<{ shipment: Shipment }>(
    linkedId ? '/api/shipments/' + encodeURIComponent(linkedId) : null,
  );
  function refresh() {
    reload();
    setVersion((v) => v + 1);
  }
  function closeDetail() {
    setDetail(null);
    if (linkedId) {
      const next = new URLSearchParams(params);
      next.delete('pedido');
      setParams(next, { replace: true });
    }
  }
  function select(id: string, checked: boolean) {
    if (checked && selected.length >= 100) {
      setActionError('Selecciona como máximo 100 pedidos.');
      return;
    }
    setSelected(checked ? [...new Set([...selected, id])] : selected.filter((v) => v !== id));
  }
  async function move(s: Shipment, status: Status) {
    if (
      (status === 'despachado' || status === 'cancelado') &&
      !window.confirm('¿Cambiar ' + s.reference + ' a ' + statusLabels[status] + '?')
    )
      return;
    setBusy(true);
    setActionError('');
    try {
      await api('/api/shipments/' + s.id, { method: 'PATCH', body: json({ status }) });
      refresh();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function exportRows(selectedOnly: boolean) {
    setBusy(true);
    setActionError('');
    try {
      const response = await fetch('/api/exports/shipments.xlsx?' + query, {
        method: selectedOnly ? 'POST' : 'GET',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: selectedOnly ? json({ ids: selected }) : undefined,
      });
      if (!response.ok) throw new Error((await response.json()).error || 'No se pudo exportar.');
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = generalReportFilename(response.headers.get('Content-Disposition'));
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function changeFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
    setSelected([]);
  }
  async function removeSelected() {
    if (!deleteSelection.length || busy) return;
    setBusy(true);
    setActionError('');
    setActionNotice('');
    try {
      const result = await api<{ deleted: number }>('/api/shipments/bulk-delete', {
        method: 'POST',
        body: json({ ids: deleteSelection }),
      });
      setSelected([]);
      setDeleteSelection([]);
      setPage(1);
      refresh();
      setActionNotice(
        result.deleted === 1 ? '1 envío eliminado.' : `${result.deleted} envíos eliminados.`,
      );
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function bulk() {
    if (!selected.length) return;
    if (!window.confirm(`¿Cambiar ${selected.length} pedidos a ${statusLabels[bulkStatus]}?`))
      return;
    setBusy(true);
    setActionError('');
    try {
      await api('/api/shipments/bulk-status', {
        method: 'POST',
        body: json({ ids: selected, status: bulkStatus }),
      });
      setSelected([]);
      refresh();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="CADA PEDIDO, EN SU LUGAR"
        title="Tus envíos"
        description="Revisa los datos, prepara cada pedido y mantén tus estados al día."
        action={
          <a
            className="button"
            href={publicFormUrl(window.location.origin, session!.tenant.slug)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Registrar envío <ArrowUpRight size={17} />
          </a>
        }
      />
      <section className="panel">
        <div className="shipment-toolbar">
          <div className="search-input">
            <Search size={18} />
            <input
              aria-label="Buscar envíos"
              value={q}
              onChange={(e) => changeFilter(setQ, e.target.value)}
              placeholder="Buscar por nombre, teléfono, referencia o ID…"
            />
          </div>
          <button className="icon-button" onClick={refresh} aria-label="Actualizar envíos">
            <RefreshCw size={18} />
          </button>
        </div>
        <div className="filters">
          <span>
            <SlidersHorizontal size={16} />
            Filtrar
          </span>
          <select
            aria-label="Filtrar por estado"
            value={status}
            onChange={(e) => changeFilter(setStatus, e.target.value)}
          >
            <option value="">Todos los estados</option>
            {Object.entries(statusLabels).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por transportista"
            value={carrier}
            onChange={(e) => changeFilter(setCarrier, e.target.value)}
          >
            <option value="">Todos los transportistas</option>
            {catalog.data?.carriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por modalidad"
            value={deliveryMethod}
            onChange={(event) => changeFilter(setDeliveryMethod, event.target.value)}
          >
            <option value="">Agencia y Delivery</option>
            <option value="agency">Envío por agencia</option>
            <option value="delivery">Delivery</option>
          </select>
          <input
            aria-label="Filtrar por agencia"
            placeholder="Agencia"
            value={agency}
            onChange={(e) => changeFilter(setAgency, e.target.value)}
          />
          <input
            aria-label="Filtrar por destino"
            placeholder="Destino"
            value={destination}
            onChange={(e) => changeFilter(setDestination, e.target.value)}
          />
          <select
            aria-label="Filtro de fecha programada"
            value={dateMode}
            onChange={(event) => {
              changeFilter(setDateMode, event.target.value);
              setScheduledTo('');
            }}
          >
            <option value="day">Día exacto</option>
            <option value="range">Rango de fechas</option>
          </select>
          <label className="shipment-date-filter">
            {dateMode === 'day' ? 'Fecha programada' : 'Desde'}
            <input
              type="date"
              value={scheduledFrom}
              onChange={(event) => changeFilter(setScheduledFrom, event.target.value)}
              aria-invalid={invalidRange}
            />
          </label>
          {dateMode === 'range' && (
            <label className="shipment-date-filter">
              Hasta
              <input
                type="date"
                value={scheduledTo}
                onChange={(event) => changeFilter(setScheduledTo, event.target.value)}
                aria-invalid={invalidRange}
              />
            </label>
          )}
          {(scheduledFrom || scheduledTo) && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                changeFilter(setScheduledFrom, '');
                setScheduledTo('');
              }}
            >
              Limpiar fechas
            </button>
          )}
          <select
            aria-label="Ordenar registros"
            value={sort}
            onChange={(e) => changeFilter(setSort, e.target.value)}
          >
            <option value="createdAt">Más recientes</option>
            <option value="recipientName">Nombre (Z–A)</option>
          </select>
        </div>
        {invalidRange && (
          <Notice kind="error">La fecha final debe ser igual o posterior a la inicial.</Notice>
        )}
        <div className="rn-view-switch" role="group" aria-label="Vista de envíos">
          <button
            className="button secondary small"
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
          >
            Tabla
          </button>
          <button
            className="button secondary small"
            aria-pressed={view === 'board'}
            onClick={() => setView('board')}
          >
            Tablero
          </button>
          {canExport && (
            <button
              className="button secondary small"
              onClick={() => exportRows(false)}
              disabled={busy || q !== search || invalidRange}
            >
              Exportar reporte general
            </button>
          )}
          {canExport && (
            <button
              className="button secondary small"
              disabled={busy || q !== search || invalidRange}
              onClick={() => setShalomExport({ query })}
            >
              Exportar carga masiva Shalom
            </button>
          )}
        </div>
        {shalomExport && (
          <ShalomExportPanel {...shalomExport} onClose={() => setShalomExport(null)} />
        )}
        {linked.error && <Notice kind="error">{linked.error}</Notice>}
        {actionError && !deleteSelection.length && <Notice kind="error">{actionError}</Notice>}
        {actionNotice && <Notice kind="success">{actionNotice}</Notice>}
        {selected.length > 0 && canSelect && (
          <div className="bulk-bar">
            <strong>{selected.length} seleccionados</strong>
            {canWrite && (
              <>
                <select
                  aria-label="Estado para selección"
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value as Status)}
                >
                  {Object.entries(statusLabels).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
                <button className="button small" onClick={bulk} disabled={busy}>
                  Aplicar estado
                </button>
                {canDelete && (
                  <button
                    type="button"
                    className="button danger small"
                    aria-label="Eliminar envíos seleccionados"
                    title="Eliminar envíos seleccionados"
                    disabled={busy}
                    onClick={() => {
                      setActionError('');
                      setActionNotice('');
                      setDeleteSelection([...selected]);
                    }}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                )}
              </>
            )}
            {canExport && (
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => exportRows(true)}
              >
                Exportar selección · General
              </button>
            )}
            {canExport && (
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => setShalomExport({ query, ids: selected })}
              >
                Exportar selección · Shalom
              </button>
            )}
            {canPrint && (
              <Link
                className="button secondary small"
                to={
                  '/app/etiquetas?' +
                  new URLSearchParams(selected.map((id) => ['pedido', id])).toString()
                }
              >
                Preparar etiquetas
              </Link>
            )}
            <button className="text-link" onClick={() => setSelected([])}>
              Limpiar selección
            </button>
          </div>
        )}
        {invalidRange ? null : view === 'board' && q === search ? (
          <ShipmentBoard
            key={query + version}
            query={query}
            version={version}
            selected={selected}
            canSelect={canSelect}
            canWrite={canWrite}
            busy={busy}
            onSelect={select}
            onOpen={setDetail}
            onStatus={move}
          />
        ) : loading ? (
          <Spinner />
        ) : error ? (
          <Notice kind="error">{error}</Notice>
        ) : data?.shipments.length ? (
          <>
            <div
              className="table-scroll"
              role="region"
              aria-label="Lista de envíos; desplaza para ver todas las columnas"
              tabIndex={0}
            >
              <table className="shipments-table">
                <thead>
                  <tr>
                    {canSelect && (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Seleccionar página"
                          checked={data.shipments.every((s) => selected.includes(s.id))}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [
                                    ...new Set([...selected, ...data.shipments.map((s) => s.id)]),
                                  ].slice(0, 100)
                                : selected.filter((id) => !data.shipments.some((s) => s.id === id)),
                            )
                          }
                        />
                      </th>
                    )}
                    <th>Destinatario / referencia</th>
                    <th>Teléfono</th>
                    <th>Destino</th>
                    <th>Transportista</th>
                    <th>Estado</th>
                    <th>Programado</th>
                    <th>Recibido</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.shipments.map((s) => {
                    const whatsappUrl = buyerWhatsAppUrl(session!.tenant.name, s);
                    return (
                      <tr key={s.id}>
                        {canSelect && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={'Seleccionar ' + s.reference}
                              checked={selected.includes(s.id)}
                              onChange={(e) => select(s.id, e.target.checked)}
                            />
                          </td>
                        )}
                        <td>
                          <button
                            className="recipient-cell row-button"
                            onClick={() => setDetail(s)}
                          >
                            <span className="recipient-avatar">{s.recipientName[0]}</span>
                            <span>
                              <strong>{s.recipientName}</strong>
                              <small>{s.reference}</small>
                            </span>
                          </button>
                        </td>
                        <td>
                          {whatsappUrl ? (
                            <a
                              className="shipment-whatsapp-link"
                              href={whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={'Contactar por WhatsApp a ' + s.recipientName}
                            >
                              <MessageCircle size={16} aria-hidden="true" />
                              <span>{s.phone}</span>
                            </a>
                          ) : (
                            <span>{s.phone}</span>
                          )}
                        </td>
                        <td>
                          <strong className="cell-title">{s.district}</strong>
                          <small className="cell-sub">{s.department}</small>
                        </td>
                        <td>
                          <strong className="cell-title">
                            {s.deliveryMethod === 'delivery' ? 'Delivery' : s.carrierName}
                          </strong>
                          <small className="cell-sub">
                            {s.deliveryMethod === 'delivery' ? s.district : s.agencyName}
                          </small>
                        </td>
                        <td>
                          <Badge status={s.status} />
                        </td>
                        <td className="muted">{formatScheduledDate(s.scheduledDate)}</td>
                        <td className="muted">{formatDate(s.createdAt)}</td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={'Ver envío ' + s.reference}
                            onClick={() => setDetail(s)}
                          >
                            <ArrowUpRight size={18} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>
                {data.total} registro{data.total === 1 ? '' : 's'} · Página {data.page}
              </span>
              <div>
                <button
                  className="icon-button"
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((p) => p - 1);
                    setSelected([]);
                  }}
                  aria-label="Página anterior"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  className="icon-button"
                  disabled={page * 25 >= data.total}
                  onClick={() => {
                    setPage((p) => p + 1);
                    setSelected([]);
                  }}
                  aria-label="Página siguiente"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <Empty
            title={filtersActive ? 'No hay registros con estos filtros' : 'Tu bandeja está lista'}
            description={
              filtersActive
                ? 'Prueba otros filtros o términos de búsqueda.'
                : 'Comparte tu formulario para recibir los datos de tu primer cliente.'
            }
          />
        )}
      </section>
      <p className="footnote">
        Los estados son internos de tu negocio. No representan el seguimiento oficial de las
        transportistas.
      </p>
      {deleteSelection.length > 0 && (
        <Modal
          title="Eliminar envíos seleccionados"
          onClose={() => {
            if (!busy) {
              setDeleteSelection([]);
              setActionError('');
            }
          }}
        >
          <p>
            ¿Eliminar {deleteSelection.length}{' '}
            {deleteSelection.length === 1 ? 'envío seleccionado' : 'envíos seleccionados'}? Esta
            acción no se puede deshacer.
          </p>
          {actionError && <Notice kind="error">{actionError}</Notice>}
          <div className="button-row">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setDeleteSelection([]);
                setActionError('');
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={removeSelected}
            >
              {busy ? 'Eliminando...' : 'Eliminar'}
            </button>
          </div>
        </Modal>
      )}
      {(detail || linked.data?.shipment) && (
        <ShipmentDetail
          key={(detail || linked.data!.shipment).id}
          initial={detail || linked.data!.shipment}
          onClose={closeDetail}
          onSaved={refresh}
        />
      )}
    </>
  );
}
