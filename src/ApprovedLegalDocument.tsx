import { useState, type ReactNode } from 'react';
import { Notice, Spinner, useLoad } from './components';
import { api, json } from './lib/api';

export interface LegalPacket {
  version: string;
  effectiveAt: string;
  digest: string;
  documents: { id: string; title: string; markdown: string; sha256: string }[];
  operator: { name: string; address: string; ruc?: string; email: string };
}
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^\s)]+\))/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**'))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    const link = part.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/);
    return link ? (
      <a key={index} href={link[2]} target="_blank" rel="noopener noreferrer">
        {link[1]}
      </a>
    ) : (
      part
    );
  });
}
export function LegalMarkdown({ text }: { text: string }) {
  const lines = text.split('\n'),
    elements: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('# ')) continue;
    if (line.startsWith('## ')) {
      elements.push(<h2 key={i}>{inline(line.slice(3))}</h2>);
      continue;
    }
    if (line.startsWith('### ')) {
      elements.push(<h3 key={i}>{inline(line.slice(4))}</h3>);
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      const key = i;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i]
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((v) => v.trim());
        if (!cells.every((v) => /^:?-+:?$/.test(v))) rows.push(cells);
        i++;
      }
      i--;
      elements.push(
        <div key={key} style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <table>
            <thead>
              <tr>
                {rows[0]?.map((v, j) => (
                  <th key={j} scope="col">
                    {inline(v)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(1).map((row, r) => (
                <tr key={r}>
                  {row.map((v, j) => (
                    <td key={j}>{inline(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const parts = [line],
      key = i;
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(?:#|\|)/.test(lines[i + 1]))
      parts.push(lines[++i]);
    elements.push(<p key={key}>{inline(parts.join('\n'))}</p>);
  }
  return <>{elements}</>;
}
export function ApprovedLegalDocument({ name }: { name?: string }) {
  const packet = useLoad<LegalPacket>('/api/legal/documents');
  if (packet.loading) return <Spinner />;
  if (packet.error || !packet.data)
    return (
      <Notice kind="error">
        No se pudieron cargar los documentos legales. Intenta nuevamente antes de registrarte.
      </Notice>
    );
  const data = packet.data,
    doc = data.documents.find((d) => d.id === name);
  if (!doc) return <Notice kind="error">Documento no disponible.</Notice>;
  return (
    <article>
      <span className="eyebrow orange-text">RUTANOVA · INFORMACIÓN LEGAL</span>
      <h1>{doc.title}</h1>
      <section className="legal-contact">
        <h2>Operador y canal de atención</h2>
        <p>{data.operator.name}</p>
        <p>{data.operator.address}</p>
        {data.operator.ruc && <p>RUC: {data.operator.ruc}</p>}
        <p>
          <a href={'mailto:' + data.operator.email}>{data.operator.email}</a>
        </p>
        <p>Versión: {data.version}</p>
        <p>
          Entrada en vigor:{' '}
          <time dateTime={data.effectiveAt}>
            {new Date(data.effectiveAt).toLocaleDateString('es-PE', { timeZone: 'America/Lima' })}
          </time>{' '}
          (Perú)
        </p>
        <p>
          Huella del documento: <code style={{ overflowWrap: 'anywhere' }}>{doc.sha256}</code>
        </p>
      </section>
      <div className="legal-text">
        <LegalMarkdown text={doc.markdown} />
      </div>
    </article>
  );
}

export function LegalAcceptancePanel() {
  const packet = useLoad<LegalPacket>('/api/legal/documents');
  const acceptance = useLoad<{
    version: string;
    required: boolean;
    acceptance: { acceptedAt: string } | null;
  }>('/api/legal/acceptance');
  const [accepted, setAccepted] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <section className="panel">
      <h2>Acuerdos del negocio</h2>
      {packet.loading || acceptance.loading ? (
        <Spinner />
      ) : packet.error || acceptance.error || !packet.data ? (
        <Notice kind="error">
          No se pudo comprobar la versión aceptada. Reintenta antes de aceptar.
        </Notice>
      ) : (
        <>
          <p>
            Versión: {packet.data.version}.{' '}
            <a href="/legal/terminos" target="_blank" rel="noopener noreferrer">
              Términos
            </a>
            ,{' '}
            <a href="/legal/privacidad" target="_blank" rel="noopener noreferrer">
              privacidad
            </a>{' '}
            y{' '}
            <a href="/legal/tratamiento" target="_blank" rel="noopener noreferrer">
              acuerdo de tratamiento
            </a>
            .
          </p>
          {acceptance.data?.required ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!packet.data || !accepted) return;
                setBusy(true);
                setError('');
                try {
                  await api('/api/legal/acceptance', {
                    method: 'POST',
                    body: json({
                      termsAccepted: true,
                      dpaAccepted: true,
                      authorityConfirmed: true,
                      legalVersion: packet.data.version,
                      legalDigest: packet.data.digest,
                    }),
                  });
                  acceptance.reload();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  required
                />
                <span>
                  Represento al negocio y acepto los términos y, específicamente, el acuerdo de
                  tratamiento de esta versión.
                </span>
              </label>
              <button type="submit" className="button" disabled={busy || !accepted}>
                {busy ? 'Guardando…' : 'Registrar aceptación'}
              </button>
            </form>
          ) : (
            <Notice kind="success">
              Aceptación registrada el{' '}
              {acceptance.data?.acceptance?.acceptedAt
                ? new Date(acceptance.data.acceptance.acceptedAt).toLocaleString('es-PE')
                : ''}
              .
            </Notice>
          )}
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
