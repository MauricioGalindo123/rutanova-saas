import { useRef, useState } from 'react';
import { api, json } from './lib/api';
import { Field, Notice } from './components';

interface Preview {
  digest: string;
  revision: number;
  rowsRead: number;
  uniqueRecords: number;
  duplicatesRemoved: number;
  activeRecords: number;
  pendingRecords: number;
  canImport: boolean;
  missingLicenses: string[];
  applied: boolean;
  alreadyImported: boolean;
  changes: { inserted: number; updated: number; unchanged: number; absentKept: number };
  issues: { row: number; code: string; message: string }[];
}
export default function CsvCatalogImportPanel() {
  const [csv, setCsv] = useState('');
  const fileVersion = useRef(0);
  const [isDemo, setIsDemo] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function load(file: File | undefined) {
    const version = ++fileVersion.current;
    setCsv('');
    setPreview(null);
    setConfirmed(false);
    setError('');
    setMessage('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1024 * 1024) {
      setError('Selecciona un CSV UTF-8 de hasta 1 MiB.');
      return;
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (version === fileVersion.current) setCsv(text);
    } catch {
      if (version === fileVersion.current) setError('El archivo debe estar codificado en UTF-8.');
    }
  }
  async function process(apply: boolean) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api<Preview>('/api/admin/logistics/import-csv', {
        method: 'POST',
        body: json({
          csv,
          isDemo,
          dryRun: !apply,
          ...(apply && preview
            ? { confirm: confirmed, revision: preview.revision, expectedDigest: preview.digest }
            : {}),
        }),
      });
      setPreview(result);
      setConfirmed(false);
      if (result.applied || result.alreadyImported)
        setMessage(
          result.alreadyImported
            ? 'Este archivo ya fue importado; no se duplicaron agencias.'
            : 'Catálogo CSV actualizado. Las agencias ausentes se conservaron.',
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel-form form-stack">
      <h3>Catálogo de agencias por CSV</h3>
      <p>
        Importa el formato verificable de RutaNova, sin API Key. La validación previa no guarda
        agencias. Los IDs se conservan al actualizar.
      </p>
      <Field label="Archivo de catálogo CSV (UTF-8)">
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(event) => {
            void load(event.target.files?.[0]);
          }}
        />
      </Field>
      <label className="check-label">
        <input
          type="checkbox"
          checked={isDemo}
          disabled={busy}
          onChange={(event) => {
            setIsDemo(event.target.checked);
            setPreview(null);
            setConfirmed(false);
            setMessage('');
          }}
        />
        Datos sintéticos DEMO (fuente example.test o example.invalid)
      </label>
      <Notice>
        Para agencias reales se requiere autorización documental por transportista, configurada por
        el operador. Una casilla de confirmación no sustituye ese permiso.
      </Notice>
      <div className="button-row">
        <button
          type="button"
          className="button secondary small"
          disabled={busy || !csv}
          onClick={() => {
            void process(false);
          }}
        >
          Validar catálogo CSV
        </button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      {preview && (
        <div className="form-stack">
          <p role="status">
            {preview.uniqueRecords} agencias únicas · {preview.duplicatesRemoved} duplicados
            idénticos omitidos · {preview.activeRecords} aptas para recojo ·{' '}
            {preview.pendingRecords} no habilitadas.
          </p>
          <p>
            {preview.changes.inserted} nuevas · {preview.changes.updated} con cambios ·{' '}
            {preview.changes.absentKept} ausentes conservadas.
          </p>
          {!preview.canImport && (
            <Notice kind="error">
              Importación bloqueada. Falta permiso documental o fuente autorizada para:{' '}
              {preview.missingLicenses.join(', ')}.
            </Notice>
          )}
          {preview.issues.length > 0 && (
            <details>
              <summary>Revisar {preview.issues.length} observaciones</summary>
              <ul>
                {preview.issues.slice(0, 30).map((issue, index) => (
                  <li key={index}>
                    Fila {issue.row}: {issue.message}
                  </li>
                ))}
              </ul>
              {preview.issues.length > 30 && (
                <p>
                  Se muestran las primeras 30 observaciones. Corrige el archivo y vuelve a validar.
                </p>
              )}
            </details>
          )}
          {!preview.applied && !preview.alreadyImported && (
            <>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy || !preview.canImport}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                He revisado la vista previa y confirmo esta importación.
              </label>
              <button
                type="button"
                className="button primary small"
                disabled={busy || !preview.canImport || !confirmed}
                onClick={() => {
                  void process(true);
                }}
              >
                Importar catálogo CSV validado
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
