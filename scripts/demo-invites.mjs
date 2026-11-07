import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { prepareDemoInvitation } from '../server/demo.ts';
// Preparation only: this command has no Cloudflare/network/SQL execution capability.
if (process.argv.some((a) => ['--remote', '--apply', '--deploy', '--create'].includes(a)))
  throw Error('REMOTE_DEMO_OPERATION_NOT_AUTHORIZED');
const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args[i + 1];
};
const unknown = args.filter((a, i) => a.startsWith('--') && !['--origin', '--revoke'].includes(a));
if (unknown.length) throw Error('UNKNOWN_PREPARATION_OPTION');
const folder = resolve('.local-backups', 'demo-invitations');
if (!folder.startsWith(resolve(process.cwd()) + sep)) throw Error('PRIVATE_OUTPUT_REJECTED');
mkdirSync(folder, { recursive: true });
let data;
if (value('--revoke')) {
  const hash = value('--revoke');
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('INVITATION_HASH_REQUIRED');
  data = {
    planOnly: true,
    hash,
    sql: `UPDATE demo_invites SET revoked_at=${Date.now()} WHERE id='${hash}';`,
    remoteExecuted: false,
  };
} else {
  const origin = value('--origin');
  if (!origin) throw Error('Provide --origin after destination review; no invitation was created.');
  const url = new URL(origin);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    !['http:', 'https:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) ||
    (url.protocol === 'https:' && !/^rutanova-demo\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname))
  )
    throw Error('DEMO_ORIGIN_REJECTED');
  const invitation = await prepareDemoInvitation();
  data = {
    planOnly: true,
    ...invitation,
    url: url.origin + '/form/rutanova-demo#invite=' + invitation.token,
    sql: `INSERT INTO demo_invites(id,tenant_id,created_at,expires_at) VALUES('${invitation.hash}','rutanova-demo',${invitation.createdAt},${invitation.expiresAt});`,
    remoteExecuted: false,
  };
}
const path = resolve(
  folder,
  (value('--revoke') ? 'revoke-' : '') + (data.hash || 'plan') + '.json',
);
writeFileSync(path, JSON.stringify(data, null, 2), { flag: 'wx' });
console.log(
  JSON.stringify({
    privateFile: path,
    planOnly: true,
    remoteExecuted: false,
    tokenPrinted: false,
    note: 'Review and authorize the exact demo destination before any SQL or external access.',
  }),
);
