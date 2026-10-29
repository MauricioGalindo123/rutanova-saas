import { spawnSync } from 'node:child_process';
const mode = process.argv[2] || 'inspect';
const username = process.argv[3];
if (!username || !['inspect', 'publish'].includes(mode))
  throw new Error('Uso: node --use-system-ca scripts/github-publish.mjs inspect|publish USUARIO');
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
const credentials = spawnSync('git', ['credential', 'fill'], {
  input: `protocol=https\nhost=github.com\nusername=${username}\n\n`,
  encoding: 'utf8',
  env,
});
if (credentials.status !== 0)
  throw new Error(
    'No se encontró una sesión de GitHub. Inicia sesión en VS Code o Git Credential Manager.',
  );
const values = Object.fromEntries(
  credentials.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const split = line.indexOf('=');
      return [line.slice(0, split), line.slice(split + 1)];
    }),
);
if (!values.password) throw new Error('La sesión de GitHub no contiene una credencial utilizable.');
async function github(path, options = {}) {
  const response = await fetch('https://api.github.com' + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${values.password}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 404)
    throw new Error(`GitHub ${response.status}: ${body.message || 'Solicitud rechazada'}`);
  return { status: response.status, body };
}
const user = (await github('/user')).body;
if (user.login.toLowerCase() !== username.toLowerCase())
  throw new Error('La sesión no corresponde al usuario esperado.');
const candidates = [];
for (let page = 1; page <= 10; page++) {
  const result = await github(`/user/repos?affiliation=owner&per_page=100&page=${page}`);
  for (const repo of result.body) {
    if (/ruta[-_]?nova/i.test(repo.name)) candidates.push(repo);
  }
  if (result.body.length < 100) break;
}
let repo = candidates.find((r) => r.name.toLowerCase() === 'rutanova-saas');
if (!repo && candidates.length === 1) repo = candidates[0];
if (!repo && candidates.length > 1)
  throw new Error(
    'Se encontraron varios repositorios RutaNova: ' + candidates.map((r) => r.full_name).join(', '),
  );
if (mode === 'inspect') {
  console.log(
    JSON.stringify(
      {
        login: user.login,
        repository: repo
          ? {
              name: repo.full_name,
              url: repo.html_url,
              private: repo.private,
              defaultBranch: repo.default_branch,
              pushedAt: repo.pushed_at,
            }
          : null,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}
function git(args) {
  const result = spawnSync(
    'git',
    ['-c', `credential.https://github.com.username=${username}`, ...args],
    { stdio: 'inherit', env },
  );
  if (result.status !== 0) throw new Error('Git no completó la operación: ' + args[0]);
}
let created = false;
if (!repo) {
  repo = (
    await github('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: 'rutanova-saas',
        private: true,
        description: 'RutaNova: plataforma SaaS multiempresa para gestión de envíos en Perú.',
        auto_init: false,
      }),
    })
  ).body;
  created = true;
}
if (!repo.private)
  throw new Error(
    'El repositorio existente no es privado. Revisa su visibilidad antes de publicar.',
  );
const origin = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
if (origin.status !== 0) git(['remote', 'add', 'origin', repo.clone_url]);
else if (origin.stdout.trim().toLowerCase() !== repo.clone_url.toLowerCase())
  throw new Error('El remoto origin no coincide con el repositorio revisado.');
const branch = spawnSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).stdout.trim();
if (!branch) throw new Error('No hay una rama de trabajo.');
git(['fetch', 'origin']);
const remoteBranch = spawnSync('git', ['rev-parse', '--verify', `refs/remotes/origin/${branch}`], {
  stdio: 'ignore',
});
if (remoteBranch.status === 0) {
  const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', `origin/${branch}`, 'HEAD'], {
    stdio: 'ignore',
  });
  if (ancestor.status !== 0)
    throw new Error(
      'La rama remota contiene cambios: intégralos antes de publicar. No se realizará force push.',
    );
}
git(['push', '-u', 'origin', branch]);
if (created)
  await github(`/repos/${repo.full_name}`, {
    method: 'PATCH',
    body: JSON.stringify({ default_branch: branch }),
  });
const verification = (
  await github(`/repos/${repo.full_name}/branches/${encodeURIComponent(branch)}`)
).body;
const sha = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
if (verification.commit?.sha !== sha) throw new Error('El commit remoto no coincide con el local.');
const final = (await github(`/repos/${repo.full_name}`)).body;
if (!final.private) throw new Error('No se pudo confirmar que el repositorio es privado.');
console.log(
  JSON.stringify(
    { repository: final.html_url, private: true, branch, commit: sha, uploaded: true },
    null,
    2,
  ),
);
