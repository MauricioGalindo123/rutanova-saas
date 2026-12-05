import { useRef, useState, type FormEvent } from 'react';
import { Field, Notice, Spinner, useLoad } from './components';
import { api, json } from './lib/api';
import { carrierDisplayName } from '../shared/carriers';

interface CatalogState {
  total: number;
  selectable: number;
  agencies: {
    id: string;
    carrierId: string;
    externalId: string;
    name: string;
    department: string;
    province: string;
    district: string;
    selectable: boolean;
  }[];
  grants: {
    id: string;
    permissionReference: string;
    active: boolean;
    createdAt: string;
    expiresOn: string | null;
  }[];
}
interface ImportPreview {
  digest: string;
  revision: number;
  uniqueRecords: number;
  activeRecords: number;
  pendingRecords: number;
  duplicatesRemoved: number;
  applied: boolean;
  alreadyImported: boolean;
  issues: { row: number; code: string; message: string }[];
  changes: { inserted: number; updated: number; unchanged: number; absentKept: number };
}
interface ImportPayload {
  csv: string;
  authorization: {
    permissionReference: string;
    storageApproved: true;
    publicDisplayApproved: true;
    expiresOn?: string;
  };
}
export default function TenantCatalogPanel({ onChange }: { onChange: () => void }) {
  const state = useLoad<CatalogState>('/api/tenant/catalog');
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState('');
  const [storage, setStorage] = useState(false);
  const [display, setDisplay] = useState(false);
  const [expiresOn, setExpiresOn] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [prepared, setPrepared] = useState<ImportPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const version = useRef(0);
  function reset() {
    version.current++;
    setPreview(null);
    setPrepared(null);
    setError('');
    setMessage('');
  }
  async function validate(event: FormEvent) {
    event.preventDefault();
    if (!file || !storage || !display || reference.trim().length < 10) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1024 * 1024) {
      setError('Selecciona un CSV UTF-8 de hasta 1 MiB.');
      return;
    }
    const current = ++version.current;
    setBusy(true);
    setError('');
    setMessage('');
    setPreview(null);
    setPrepared(null);
    try {
      const payload: ImportPayload = {
        csv: await file.text(),
        authorization: {
          permissionReference: reference.trim(),
          storageApproved: true,
          publicDisplayApproved: true,
          ...(expiresOn ? { expiresOn } : {}),
        },
      };
      const result = await api<ImportPreview>('/api/tenant/catalog/import', {
        method: 'POST',
        body: json({ ...payload, dryRun: true }),
      });
      if (current !== version.current) return;
      setPrepared(payload);
      setPreview(result);
    } catch (error) {
      if (current === version.current) setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!prepared || !preview || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<ImportPreview>('/api/tenant/catalog/import', {
        method: 'POST',
        body: json({
          ...prepared,
          dryRun: false,
          confirm: true,
          revision: preview.revision,
          expectedDigest: preview.digest,
        }),
      });
      setMessage(
        result.alreadyImported
          ? 'Este archivo y autorización ya se habían importado. No se reactivan permisos revocados.'
          : 'Catálogo guardado para este negocio. Los registros no aptos se conservan sin publicar.',
      );
      setPreview(null);
      setPrepared(null);
      state.reload();
      onChange();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/api/tenant/catalog/grants/' + encodeURIComponent(id) + '/revoke', {
        method: 'POST',
      });
      reset();
      setMessage(
        'Publicación revocada. Los datos históricos y los pedidos anteriores se conservan.',
      );
      state.reload();
      onChange();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" aria-labelledby="tenant-catalog-title">
      <div className="panel-form form-stack">
        <h2 id="tenant-catalog-title">Catálogo de agencias de tu negocio</h2>
        <p>
          Aporta un directorio que tu negocio tenga permiso de almacenar y mostrar. Se usará sólo en
          tus formularios, separado del catálogo histórico de RutaNova.
        </p>
        <p className="footnote">
          La declaración de uso no confirma la operación física de una agencia. Sólo se ofrecen
          destinos con datos completos, recojo afirmado y estado activo en la fuente aportada.
        </p>
        {(error || state.error) && <Notice kind="error">{error || state.error}</Notice>}
        {message && <Notice kind="success">{message}</Notice>}
        {state.loading && <Spinner />}
        {state.data && (
          <p>
            <strong>{state.data.total}</strong> registros propios ·{' '}
            <strong>{state.data.selectable}</strong> seleccionables según tus transportistas
            habilitados.
          </p>
        )}
        <a className="button secondary" href="/api/tenant/catalog/template.csv" download>
          Descargar plantilla CSV
        </a>
        <form className="form-stack" onSubmit={validate}>
          <Field
            label="Archivo CSV"
            hint="UTF-8, hasta 1000 agencias y 1 MiB. Conserva sus identificadores al actualizar."
          >
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              required
              onChange={(event) => {
                reset();
                setFile(event.target.files?.[0] || null);
              }}
            />
          </Field>
          <Field
            label="Referencia del permiso de uso"
            hint="Identifica el documento o acuerdo que autoriza almacenar y mostrar este directorio. No incluyas contraseñas ni datos de compradores."
          >
            <input
              value={reference}
              onChange={(event) => {
                reset();
                setReference(event.target.value);
              }}
              minLength={10}
              maxLength={500}
              required
              disabled={busy}
            />
          </Field>
          <Field label="Vigencia del permiso (opcional)">
            <input
              type="date"
              value={expiresOn}
              onChange={(event) => {
                reset();
                setExpiresOn(event.target.value);
              }}
              disabled={busy}
            />
          </Field>
          <label className="check-label">
            <input
              type="checkbox"
              checked={storage}
              required
              disabled={busy}
              onChange={(event) => {
                reset();
                setStorage(event.target.checked);
              }}
            />
            <span>Mi negocio tiene permiso para almacenar los datos de este directorio.</span>
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={display}
              required
              disabled={busy}
              onChange={(event) => {
                reset();
                setDisplay(event.target.checked);
              }}
            />
            <span>Mi negocio tiene permiso para mostrarlos en sus formularios de RutaNova.</span>
          </label>
          <button
            className="button secondary"
            disabled={busy || !file || !storage || !display || reference.trim().length < 10}
          >
            {busy ? 'Validando…' : 'Revisar archivo sin importar'}
          </button>
        </form>
        {preview && (
          <div className="form-stack" role="status">
            <p>
              {preview.uniqueRecords} agencias · {preview.activeRecords} candidatas seleccionables ·{' '}
              {preview.pendingRecords} sin publicar · {preview.duplicatesRemoved} duplicados
              idénticos omitidos.
            </p>
            <p>
              {preview.changes.inserted} nuevas · {preview.changes.updated} actualizaciones ·{' '}
              {preview.changes.absentKept} anteriores conservadas.
            </p>
            {preview.issues.length > 0 && (
              <details>
                <summary>Observaciones ({preview.issues.length})</summary>
                <ul>
                  {preview.issues.slice(0, 30).map((issue, index) => (
                    <li key={index}>
                      Fila {issue.row}: {issue.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <button className="button" disabled={busy || !prepared} onClick={apply}>
              {busy ? 'Importando…' : 'Confirmar importación para mi negocio'}
            </button>
          </div>
        )}
        {!!state.data?.agencies.length && (
          <details>
            <summary>Ver agencias propias</summary>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Transportista</th>
                    <th>Agencia</th>
                    <th>Ubicación</th>
                    <th>Disponibilidad</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data.agencies.map((agency) => (
                    <tr key={agency.id}>
                      <td>{carrierDisplayName(agency.carrierId)}</td>
                      <td>
                        {agency.name}
                        <small className="cell-sub">{agency.externalId}</small>
                      </td>
                      <td>
                        {[agency.department, agency.province, agency.district]
                          .filter(Boolean)
                          .join(' / ')}
                      </td>
                      <td>{agency.selectable ? 'Seleccionable' : 'Sin publicar'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        {!!state.data?.grants.length && (
          <details>
            <summary>Permisos declarados</summary>
            <div className="form-stack">
              {state.data.grants.map((grant) => (
                <article className="panel-note" key={grant.id}>
                  <p>{grant.permissionReference}</p>
                  <p>
                    {grant.active ? 'Activo' : 'Revocado'}
                    {grant.expiresOn ? ' · Hasta ' + grant.expiresOn : ''}
                  </p>
                  {grant.active && (
                    <button
                      className="button secondary small"
                      disabled={busy}
                      onClick={() => revoke(grant.id)}
                    >
                      Revocar publicación de este permiso
                    </button>
                  )}
                </article>
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
