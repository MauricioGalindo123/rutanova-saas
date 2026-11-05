import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateEnvironment, mailAvailable, sendAuthMail } from '../server/config.ts';

const development = {
  ENVIRONMENT: 'development',
  APP_ORIGIN: 'http://127.0.0.1:5180',
  BETTER_AUTH_URL: 'http://127.0.0.1:8787',
  BETTER_AUTH_SECRET: 'synthetic-test-secret-with-at-least-32-characters',
};
const production = {
  ...development,
  ENVIRONMENT: 'production',
  APP_ORIGIN: 'https://rutanova.example.test',
  BETTER_AUTH_URL: 'https://rutanova.example.test/',
};
test('configuración acepta únicamente desarrollo loopback y producción HTTPS del mismo origen', () => {
  assert.doesNotThrow(() => validateEnvironment(development, 'http://127.0.0.1:8787/api/health'));
  assert.doesNotThrow(() =>
    validateEnvironment(production, 'https://rutanova.example.test/api/health'),
  );
  for (const patch of [
    { ENVIRONMENT: undefined },
    { BETTER_AUTH_SECRET: '' },
    { BETTER_AUTH_SECRET: ' '.repeat(64) },
    { APP_ORIGIN: 'https://external.example.test' },
    { APP_ORIGIN: 'http://localhost:5180/path' },
    { APP_ORIGIN: 'http://user:password@localhost:5180' },
    { BETTER_AUTH_URL: 'http://localhost:8787?query=1' },
    { BETTER_AUTH_URL: 'http://localhost:8787#fragment' },
    { TURNSTILE_SITE_KEY: 'synthetic-site' },
    { TURNSTILE_SECRET_KEY: 'synthetic-secret' },
    { EMAIL_API_URL: 'http://email.example.test/send' },
  ])
    assert.throws(() => validateEnvironment({ ...development, ...patch }));
  assert.throws(() => validateEnvironment(development, 'https://external.example.test/api/health'));
  for (const patch of [
    { APP_ORIGIN: undefined },
    { BETTER_AUTH_URL: undefined },
    { APP_ORIGIN: 'http://rutanova.example.test' },
    { BETTER_AUTH_URL: 'https://auth.example.test' },
    { APP_ORIGIN: 'https://localhost', BETTER_AUTH_URL: 'https://localhost' },
  ])
    assert.throws(() => validateEnvironment({ ...production, ...patch }));
  assert.doesNotThrow(() =>
    validateEnvironment({
      ...production,
      TURNSTILE_SITE_KEY: 'site',
      TURNSTILE_SECRET_KEY: 'secret',
    }),
  );
});
test('correo de desarrollo no escribe enlaces en producción ni ante una petición externa', async () => {
  const messages = [];
  const DB = {
    prepare() {
      return {
        bind(...values) {
          messages.push(values);
          return this;
        },
        async run() {},
      };
    },
  };
  assert.equal(mailAvailable(production), false);
  assert.equal(mailAvailable(development), true);
  assert.equal(
    mailAvailable({
      ...production,
      EMAIL_API_URL: 'https://email.example.test/send',
      EMAIL_API_TOKEN: 'synthetic',
      EMAIL_FROM: 'noreply@example.test',
    }),
    true,
  );
  await assert.rejects(
    sendAuthMail({ ...production, DB }, 'qa@example.test', 'https://example.test/token', 'Prueba'),
    /EMAIL_NOT_CONFIGURED/,
  );
  await assert.rejects(
    sendAuthMail(
      { ...development, DB },
      'qa@example.test',
      'http://localhost/token',
      'Prueba',
      new Request('https://external.example.test/api'),
    ),
    /EMAIL_NOT_CONFIGURED/,
  );
  assert.equal(messages.length, 0);
  await sendAuthMail({ ...development, DB }, 'qa@example.test', 'http://localhost/token', 'Prueba');
  assert.equal(messages.length, 1);
  assert.equal(messages[0][1], 'qa@example.test');
});
