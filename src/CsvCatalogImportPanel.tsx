import { useRef, useState } from 'react';
import { api, json } from './lib/api';
import { Field, Notice, useLoad } from './components';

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
  quarantine?: boolean;
  workbookSummary?: {
    published: number;
    unpublished: number;
    suggested: number;
    requiresReview: number;
    candidateDestinations: number;
    guideFormulaCells: number;
    byCarrier: {
      carrierId: string;
      records: number;
      published: number;
      unpublished: number;
      suggested: number;
      requiresReview: number;
      candidateDestinations: number;
    }[];
  };
  changes: { inserted: number; updated: number; unchanged: number; absentKept: number };
  issues: { row: number; code: string; message: string }[];
}
export default function CsvCatalogImportPanel() {
  const [csv, setCsv] = useState('');
  const [workbook, setWorkbook] = useState<File | null>(null);
  const fileVersion = useRef(0);
  const [isDemo, setIsDemo] = useState(true);
  const [quarantine, setQuarantine] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const quarantineStatus = useLoad<{ quarantineAvailable: boolean }>('/api/admin/logistics/csv');
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const quarantineAvailable = localHost && quarantineStatus.data?.quarantineAvailable === true;
  const format = workbook ? 'Excel' : 'CSV';
  function resetPreview() {
    setPreview(null);
    setConfirmed(false);
    setError('');
    setMessage('');
  }
  async function load(file: File | undefined) {
    const version = ++fileVersion.current;
    setCsv('');
    setWorkbook(null);
    setQuarantine(false);
    resetPreview();
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      if (!file.size || file.size > 2 * 1024 * 1024) {
        setError('Selecciona un Excel .xlsx de hasta 2 MiB.');
        return;
      }
      setWorkbook(file);
      setIsDemo(false);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.csv') || !file.size || file.size > 1024 * 1024) {
      setError('Selecciona un CSV UTF-8 de hasta 1 MiB o un Excel .xlsx de hasta 2 MiB.');
      return;
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (version === fileVersion.current) setCsv(text);
    } catch {
      if (version === fileVersion.current)
        setError('El archivo CSV debe estar codificado en UTF-8.');
    }
  }
  async function process(apply: boolean) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      let result: Preview;
      if (workbook) {
        const body = new FormData();
        body.set('file', workbook);
        body.set('isDemo', String(isDemo));
        body.set('dryRun', String(!apply));
        body.set('quarantine', String(quarantineAvailable && quarantine));
        if (apply && preview) {
          body.set('confirm', String(confirmed));
          body.set('revision', String(preview.revision));
          body.set('expectedDigest', preview.digest);
        }
        result = await api<Preview>('/api/admin/logistics/import-workbook', {
          method: 'POST',
          body,
        });
      } else {
        result = await api<Preview>('/api/admin/logistics/import-csv', {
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
      }
      setPreview(result);
      setConfirmed(false);
      if (result.applied || result.alreadyImported)
        setMessage(
          result.alreadyImported
            ? 'Este archivo ya fue importado; no se duplicaron agencias.'
            : result.quarantine
              ? 'Catálogo Excel guardado en cuarentena local. Ninguna agencia se publicó.'
              : 'Catálogo ' + format + ' actualizado. Las agencias ausentes se conservaron.',
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel-form form-stack">
      <h3>Catálogo de agencias por {format}</h3>
      <p>
        Importa CSV o el libro Excel de RutaNova, sin API Key. La validación previa no guarda
        agencias. Los IDs se conservan al actualizar. Se admiten hasta 1000 registros por archivo.
      </p>
      <Field
        label={workbook ? 'Archivo de catálogo Excel (.xlsx)' : 'Archivo de catálogo CSV (UTF-8)'}
      >
        <input
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          onChange={(event) => {
            void load(event.target.files?.[0]);
          }}
        />
      </Field>
      <p className="muted">
        CSV UTF-8: hasta 1 MiB. Excel: hasta 2 MiB, con Agencias, No_publicadas y Guia.
      </p>
      <label className="check-label">
        <input
          type="checkbox"
          checked={isDemo}
          disabled={busy}
          onChange={(event) => {
            setIsDemo(event.target.checked);
            if (event.target.checked) setQuarantine(false);
            resetPreview();
          }}
        />
        Datos sintéticos DEMO (fuente example.test o example.invalid)
      </label>
      {workbook && quarantineAvailable && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={quarantine}
            disabled={busy}
            onChange={(event) => {
              setQuarantine(event.target.checked);
              if (event.target.checked) setIsDemo(false);
              resetPreview();
            }}
          />
          Ensayo local en cuarentena: guardar todas las agencias inactivas, sin publicarlas.
        </label>
      )}
      <Notice>
        Para agencias reales se requiere autorización documental por transportista, configurada por
        el operador. Una casilla de confirmación no sustituye ese permiso.
        {quarantine &&
          ' La cuarentena local conserva los datos para revisión y no habilita destinos públicos.'}
      </Notice>
      <div className="button-row">
        <button
          type="button"
          className="button secondary small"
          disabled={busy || (!csv && !workbook)}
          onClick={() => {
            void process(false);
          }}
        >
          Validar catálogo {format}
        </button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      {preview && (
        <div className="form-stack">
          <p role="status">
            {preview.uniqueRecords} agencias únicas · {preview.duplicatesRemoved} duplicados
            idénticos omitidos ·{' '}
            {preview.workbookSummary?.candidateDestinations ?? preview.activeRecords} candidatas
            según los datos.
          </p>
          <p>
            {preview.quarantine || !preview.canImport ? 0 : preview.activeRecords}{' '}
            {preview.applied ? 'habilitadas por esta importación' : 'se habilitarían al confirmar'}{' '}
            · {preview.pendingRecords} no habilitadas.
          </p>
          {preview.quarantine && (
            <Notice>
              0 agencias publicadas. Este ensayo mantiene todo el catálogo en cuarentena local.
            </Notice>
          )}
          {preview.workbookSummary && (
            <>
              <p>
                {preview.workbookSummary.published} publicadas en la fuente ·{' '}
                {preview.workbookSummary.unpublished} no publicadas ·{' '}
                {preview.workbookSummary.suggested} sugeridas para recojo ·{' '}
                {preview.workbookSummary.requiresReview} con revisión pendiente, incluidas las no
                publicadas.
              </p>
              <ul>
                {preview.workbookSummary.byCarrier.map((carrier) => (
                  <li key={carrier.carrierId}>
                    {carrier.carrierId === 'shalom' ? 'Shalom' : 'Marvisur'}: {carrier.records}{' '}
                    registros, {carrier.candidateDestinations} candidatos sin alertas de revisión.
                  </li>
                ))}
              </ul>
            </>
          )}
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
                {preview.quarantine
                  ? 'Guardar catálogo Excel en cuarentena'
                  : 'Importar catálogo ' + format + ' validado'}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
