import { legalPacket } from './legal-documents.ts';
import { productionOrigin } from './production-policy.ts';
import type { Env } from './types.ts';
import {
  COMMERCIAL_APP_ORIGIN,
  COMMERCIAL_LANDING_ORIGIN,
  LEGACY_LANDING_ORIGIN,
} from '../shared/production-domains.ts';

const paths = new Map([
  ['/legal/privacidad', 'privacidad'],
  ['/legal/terminos', 'terminos'],
  ['/legal/tratamiento', 'tratamiento'],
]);
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
function inline(value: string): string {
  return value
    .split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^\s)]+\))/g)
    .map((part) => {
      if (part.startsWith('**') && part.endsWith('**'))
        return '<strong>' + escape(part.slice(2, -2)) + '</strong>';
      const link = part.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/);
      return link
        ? '<a href="' +
            escape(link[2]) +
            '" target="_blank" rel="noopener noreferrer">' +
            escape(link[1]) +
            '</a>'
        : escape(part);
    })
    .join('');
}
export function legalMarkdownHtml(markdown: string) {
  const lines = markdown.split('\n'),
    html: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('# ')) continue;
    if (/^#{2,3} /.test(line)) {
      const level = line.startsWith('### ') ? 3 : 2;
      html.push('<h' + level + '>' + inline(line.slice(level + 1)) + '</h' + level + '>');
    } else if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i++]
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((cell) => cell.trim());
        if (!cells.every((cell) => /^:?-+:?$/.test(cell))) rows.push(cells);
      }
      i--;
      html.push(
        '<div class="table-scroll" role="region" aria-label="Tabla de información legal" tabindex="0"><table><thead><tr>' +
          (rows.shift() || []).map((cell) => '<th scope="col">' + inline(cell) + '</th>').join('') +
          '</tr></thead><tbody>' +
          rows
            .map(
              (row) =>
                '<tr>' + row.map((cell) => '<td>' + inline(cell) + '</td>').join('') + '</tr>',
            )
            .join('') +
          '</tbody></table></div>',
      );
    } else {
      const paragraph = [line];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^(?:#|\|)/.test(lines[i + 1]))
        paragraph.push(lines[++i]);
      html.push('<p>' + inline(paragraph.join('\n')) + '</p>');
    }
  }
  return html.join('\n');
}

// Exact read-only exception. Never delegates to the SPA, authentication, assets or D1.
export async function publicLegalResponse(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url),
    documentId = paths.get(url.pathname);
  if (!documentId && url.pathname !== '/api/legal/documents') return null;
  if (
    env.APP_ORIGIN !== productionOrigin(env) ||
    url.origin !== env.APP_ORIGIN ||
    env.ENVIRONMENT !== 'production'
  )
    return null;
  const headers = new Headers({
    'Content-Type': documentId ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Strict-Transport-Security': 'max-age=31536000',
  });
  if (!['GET', 'HEAD'].includes(request.method)) {
    headers.set('Allow', 'GET, HEAD');
    return new Response(null, { status: 405, headers });
  }
  try {
    const packet = await legalPacket(env);
    let content = JSON.stringify(packet);
    if (documentId) {
      const document = packet.documents.find((doc) => doc.id === documentId)!;
      const date = new Intl.DateTimeFormat('es-PE', {
        timeZone: 'America/Lima',
        dateStyle: 'long',
      }).format(new Date(packet.effectiveAt));
      const operator = packet.operator;
      content =
        '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
        escape(document.title) +
        ' · RutaNova</title><style>' +
        'body{margin:0;background:#faf9f6;color:#202622;font:16px/1.7 system-ui,sans-serif}main{max-width:900px;margin:auto;padding:24px}a{color:#21563b;overflow-wrap:anywhere}h1{font-size:clamp(1.8rem,5vw,2.5rem);line-height:1.2}h2{font-size:1.25rem;margin-top:2rem}nav{display:flex;flex-wrap:wrap;gap:16px}section{padding:16px 0;border-bottom:1px solid #d7dcd7}p,td,th{overflow-wrap:anywhere}code{overflow-wrap:anywhere;font-size:.8rem}.table-scroll{max-width:100%;overflow-x:auto}table{border-collapse:collapse;min-width:600px}td,th{border:1px solid #d7dcd7;padding:10px;text-align:left;vertical-align:top}th{background:#f0f2ed}@media print{main{max-width:none;padding:0}nav{display:none}.table-scroll{overflow:visible}table{min-width:0;width:100%;font-size:10px}h2{break-after:avoid}tr{break-inside:avoid}}' +
        '</style></head><body><main><nav aria-label="Documentos legales"><a href="' +
        (env.APP_ORIGIN === COMMERCIAL_APP_ORIGIN ||
        env.CANONICAL_APP_ORIGIN === COMMERCIAL_APP_ORIGIN
          ? COMMERCIAL_LANDING_ORIGIN
          : LEGACY_LANDING_ORIGIN) +
        '">RutaNova · Inicio</a>' +
        [...paths]
          .map(
            ([path, id]) =>
              '<a href="' +
              path +
              '"' +
              (id === documentId ? ' aria-current="page"' : '') +
              '>' +
              escape(packet.documents.find((doc) => doc.id === id)!.title) +
              '</a>',
          )
          .join('') +
        '</nav><article><h1>' +
        escape(document.title) +
        '</h1><section aria-label="Operador y versión"><h2>Operador y canal de atención</h2><p>' +
        escape(operator.name) +
        '</p><p>' +
        escape(operator.address) +
        '</p>' +
        (operator.ruc ? '<p>RUC: ' + escape(operator.ruc) + '</p>' : '') +
        '<p><a href="mailto:' +
        escape(operator.email) +
        '">' +
        escape(operator.email) +
        '</a></p><p>Versión: ' +
        escape(packet.version) +
        '</p><p>Entrada en vigor: <time datetime="' +
        packet.effectiveAt +
        '">' +
        date +
        ' (Perú)</time></p><p>Huella del documento: <code>' +
        document.sha256 +
        '</code></p></section>' +
        legalMarkdownHtml(document.markdown) +
        '</article></main></body></html>';
    }
    return new Response(request.method === 'HEAD' ? null : content, { status: 200, headers });
  } catch {
    const content = documentId
      ? 'Los documentos legales todavía no están publicados.'
      : JSON.stringify({ code: 'LEGAL_DOCUMENTS_UNAVAILABLE' });
    return new Response(request.method === 'HEAD' ? null : content, { status: 503, headers });
  }
}
