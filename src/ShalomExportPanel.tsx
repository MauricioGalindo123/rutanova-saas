import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api, json } from './lib/api';
import { Modal, Notice, Spinner, useLoad } from './components';
import { shalomColumns, type ShalomDefaults, type ShalomInput } from '../shared/shalom-export';

type Review = {
  total: number;
  incomplete: number;
  pages: number;
  rows: { id: string; reference: string; agency: string; location: string; missing: string[] }[];
};
const fields = shalomColumns.filter(([key]) => key !== 'phone' && key !== 'documentNumber');
const individual = new Set(['grr', 'destination']);
const decimals = new Set(['height', 'width', 'length', 'weight']);

export function ShalomExportPanel({
  query,
  ids,
  onClose,
}: {
  query: string;
  ids?: string[];
  onClose: () => void;
}) {
  const info = useLoad<{ defaults: ShalomDefaults; canSave: boolean }>(
    '/api/exports/shalom/defaults',
  );
  return createPortal(
    <div className="shalom-export-dialog">
      <Modal title="Carga masiva Shalom" onClose={onClose}>
        {info.loading ? (
          <Spinner />
        ) : info.error ? (
          <Notice kind="error">{info.error}</Notice>
        ) : (
          info.data && (
            <ShalomReview
              query={query}
              ids={ids}
              initial={info.data.defaults}
              canSave={info.data.canSave}
            />
          )
        )}
      </Modal>
    </div>,
    document.body,
  );
}

function ShalomReview({
  query,
  ids,
  initial,
  canSave,
}: {
  query: string;
  ids?: string[];
  initial: ShalomDefaults;
  canSave: boolean;
}) {
  const [defaults, setDefaults] = useState(initial);
  const [changes, setChanges] = useState<Record<string, ShalomInput>>({});
  const [review, setReview] = useState<Review | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [incomplete, setIncomplete] = useState(false);

  function inputFor(key: string) {
    return decimals.has(key)
      ? 'decimal'
      : ['quantity', 'contactPhone'].includes(key)
        ? 'numeric'
        : 'text';
  }

  async function run(
    action: 'review' | 'save' | 'export',
    targetPage = page,
    onlyIncomplete = incomplete,
  ) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (action === 'save') {
        await api('/api/exports/shalom/defaults', { method: 'PUT', body: json(defaults) });
        setNotice('Predeterminados guardados para tu negocio.');
        return;
      }
      const params = new URLSearchParams(query);
      params.set('reviewPage', String(targetPage));
      params.set('incomplete', onlyIncomplete ? '1' : '0');
      const request = { method: 'POST', body: json({ ids, defaults, changes }) };
      if (action === 'review') {
        const updated = await api<Review>('/api/exports/shalom/preview?' + params, request);
        setPage(targetPage);
        setIncomplete(onlyIncomplete);
        setReview(updated);
        setDirty(false);
        return;
      }
      const response = await fetch('/api/exports/shalom.xlsx?' + params, {
        ...request,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) throw new Error((await response.json()).error || 'No se pudo exportar.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'rutanova-shalom.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shalom-export">
      <p>
        {ids
          ? `Pedidos de Shalom entre los ${ids.length} seleccionados.`
          : 'Todos los pedidos de Shalom que coinciden con los filtros.'}
      </p>
      <p className="muted">
        Revisa el nombre de destino con el portal de Shalom y completa los campos que requiera tu
        operación.
      </p>
      <details>
        <summary>Valores predeterminados</summary>
        <fieldset disabled={busy} className="shalom-export-fields">
          <legend>Para esta exportación</legend>
          {fields
            .filter(([key]) => !individual.has(key))
            .map(([key, heading]) => {
              const field = key as keyof ShalomDefaults;
              return (
                <label key={key}>
                  {heading}
                  <input
                    maxLength={160}
                    inputMode={inputFor(key)}
                    value={defaults[field] ?? ''}
                    onChange={(event) => {
                      setDefaults({ ...defaults, [field]: event.target.value });
                      setDirty(true);
                    }}
                  />
                </label>
              );
            })}
          {canSave && (
            <button
              type="button"
              className="button secondary small"
              onClick={() => void run('save')}
            >
              Guardar para mi negocio
            </button>
          )}
        </fieldset>
      </details>
      <div className="row-actions">
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void run('review', 1)}
        >
          Revisar pedidos
        </button>
        <button
          type="button"
          className="button"
          disabled={busy || dirty || !review?.total || Boolean(review?.incomplete)}
          onClick={() => void run('export')}
        >
          Descargar Excel Shalom
        </button>
      </div>
      {busy && <p role="status">Procesando pedidos…</p>}
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <p role="status">{notice}</p>}
      {review && (
        <>
          <p role="status">
            {review.total
              ? `${review.total} pedidos de Shalom · ${review.incomplete} con datos pendientes.`
              : 'No hay pedidos de Shalom en este alcance.'}
            {dirty && ' Vuelve a revisar los cambios antes de descargar.'}
          </p>
          {review.total > 0 && (
            <label className="check-line">
              <input
                type="checkbox"
                checked={incomplete}
                disabled={busy}
                onChange={(event) => void run('review', 1, event.target.checked)}
              />
              Mostrar sólo pedidos con datos pendientes
            </label>
          )}
          {review.rows.map((row) => (
            <details key={row.id}>
              <summary>
                <strong>{row.reference}</strong>
                {row.agency && ` · ${row.agency}`}
              </summary>
              {row.location && <p>{row.location}</p>}
              <p>
                {row.missing.length
                  ? 'Pendientes o inválidos: ' + row.missing.join(', ')
                  : 'Datos completos.'}
              </p>
              <fieldset disabled={busy} className="shalom-export-fields">
                <legend>Valores del pedido</legend>
                {fields.map(([key, heading]) => (
                  <label key={key}>
                    {heading}
                    <input
                      maxLength={160}
                      inputMode={inputFor(key)}
                      value={
                        changes[row.id]?.[key as keyof ShalomInput] ??
                        (key === 'destination'
                          ? row.agency
                          : defaults[key as keyof ShalomDefaults]) ??
                        ''
                      }
                      onChange={(event) => {
                        const value = event.target.value;
                        setChanges((prior) => ({
                          ...prior,
                          [row.id]: { ...prior[row.id], [key]: value },
                        }));
                        setDirty(true);
                      }}
                    />
                  </label>
                ))}
              </fieldset>
            </details>
          ))}
          {review.pages > 1 && (
            <div className="row-actions" aria-label="Páginas de la revisión">
              <button
                type="button"
                className="button secondary small"
                disabled={busy || page <= 1}
                onClick={() => void run('review', page - 1)}
              >
                Anterior
              </button>
              <span>
                {page} de {review.pages}
              </span>
              <button
                type="button"
                className="button secondary small"
                disabled={busy || page >= review.pages}
                onClick={() => void run('review', page + 1)}
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
