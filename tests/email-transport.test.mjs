import test from 'node:test';
import assert from 'node:assert/strict';
import { sendAuthMailTransport } from '../server/email-transport.ts';

const brevo = {
  EMAIL_PROVIDER: 'brevo',
  EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
  EMAIL_API_TOKEN: 'synthetic-provider-secret',
  EMAIL_FROM: 'sender@example.test',
};
const recipient = 'owner@example.test';
const url = 'http://127.0.0.1:8793/api/auth/verify-email?token=synthetic-personal-token';
const subject = 'Verifica tu correo de RutaNova';
const text = `${subject}. Este enlace es personal y vence: ${url}`;
const genericFailure = (error) => {
  assert.equal(error.message, 'EMAIL_DELIVERY_FAILED');
  assert.equal(error.cause, undefined);
  for (const privateValue of [brevo.EMAIL_API_TOKEN, recipient, url, 'PRIVATE_PROVIDER_DETAIL'])
    assert.equal(String(error).includes(privateValue), false);
  return true;
};

test('Brevo usa api-key backend, un destinatario, replyTo y el payload existente sin Bearer', async () => {
  let calls = 0;
  const response = Response.json({ messageId: 'synthetic-brevo-id' }, { status: 201 });
  await sendAuthMailTransport(brevo, recipient, url, subject, async (endpoint, options) => {
    calls++;
    assert.equal(endpoint, brevo.EMAIL_API_URL);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['api-key'], brevo.EMAIL_API_TOKEN);
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.redirect, 'manual');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(JSON.parse(options.body), {
      sender: { name: 'RutaNova', email: brevo.EMAIL_FROM },
      to: [{ email: recipient }],
      subject,
      textContent: text,
      replyTo: { email: 'rutanovasaas@gmail.com', name: 'RutaNova' },
    });
    assert.equal(options.body.includes(brevo.EMAIL_API_TOKEN), false);
    return response;
  });
  assert.equal(calls, 1);
  assert.equal(response.bodyUsed, false, 'El transporte no lee ni devuelve el body del proveedor.');
});

test('Brevo exige el endpoint exacto antes de cualquier fetch', async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    throw Error('No debe llamar.');
  };
  for (const endpoint of [
    'https://api.resend.com/emails',
    'https://api.brevo.com/v3/smtp/email/',
    'https://api.brevo.com/v3/smtp/email?token=PRIVATE_PROVIDER_DETAIL',
    'http://api.brevo.com/v3/smtp/email',
    'https://api.brevo.com.evil.example.test/v3/smtp/email',
    'https://private:credentials@api.brevo.com/v3/smtp/email',
    undefined,
  ]) {
    await assert.rejects(
      sendAuthMailTransport(
        { ...brevo, EMAIL_API_URL: endpoint },
        recipient,
        url,
        subject,
        fetcher,
      ),
      genericFailure,
    );
  }
  assert.equal(calls, 0);
});

test('transporte incompleto no intenta red ni expone la configuración', async () => {
  let calls = 0;
  for (const missing of ['EMAIL_API_URL', 'EMAIL_API_TOKEN', 'EMAIL_FROM']) {
    await assert.rejects(
      sendAuthMailTransport(
        { ...brevo, [missing]: undefined },
        recipient,
        url,
        subject,
        async () => {
          calls++;
        },
      ),
      genericFailure,
    );
  }
  assert.equal(calls, 0);
});

for (const status of [302, 401, 403, 429, 500, 503]) {
  test(`HTTP ${status} rechaza con error genérico sin leer el diagnóstico ni reintentar`, async () => {
    let calls = 0;
    const response = new Response('PRIVATE_PROVIDER_DETAIL ' + brevo.EMAIL_API_TOKEN, {
      status,
      headers: { Location: 'https://external.example.test/PRIVATE_PROVIDER_DETAIL' },
    });
    await assert.rejects(
      sendAuthMailTransport(brevo, recipient, url, subject, async () => {
        calls++;
        return response;
      }),
      genericFailure,
    );
    assert.equal(calls, 1);
    assert.equal(response.bodyUsed, false);
  });
}

test('fallo de red no filtra credenciales ni enlaces y no reintenta', async () => {
  let calls = 0;
  await assert.rejects(
    sendAuthMailTransport(brevo, recipient, url, subject, async () => {
      calls++;
      throw new TypeError('PRIVATE_PROVIDER_DETAIL ' + brevo.EMAIL_API_TOKEN + ' ' + url);
    }),
    genericFailure,
  );
  assert.equal(calls, 1);
});

test('timeout conserva diez segundos y sanitiza AbortSignal sin reintentar', async (t) => {
  const signal = AbortSignal.abort(
    new DOMException('PRIVATE_PROVIDER_DETAIL ' + url, 'TimeoutError'),
  );
  let calls = 0;
  t.mock.method(AbortSignal, 'timeout', (milliseconds) => {
    assert.equal(milliseconds, 10000);
    return signal;
  });
  await assert.rejects(
    sendAuthMailTransport(brevo, recipient, url, subject, async (_endpoint, options) => {
      calls++;
      assert.equal(options.signal, signal);
      options.signal.throwIfAborted();
    }),
    genericFailure,
  );
  assert.equal(calls, 1);
});

test('redirección manual se rechaza sin reenviar credenciales ni seguir Location', async () => {
  let calls = 0;
  await assert.rejects(
    sendAuthMailTransport(brevo, recipient, url, subject, async (_endpoint, options) => {
      calls++;
      assert.equal(options.redirect, 'manual');
      return new Response('PRIVATE_PROVIDER_DETAIL', {
        status: 307,
        headers: { Location: 'https://external.example.test/private' },
      });
    }),
    genericFailure,
  );
  assert.equal(calls, 1);
});

for (const provider of [undefined, 'resend']) {
  test(`Resend ${provider ? 'explícito' : 'predeterminado'} conserva Bearer, remitente y payload`, async () => {
    const resend = {
      ...brevo,
      EMAIL_PROVIDER: provider,
      EMAIL_API_URL: 'https://api.resend.com/emails',
      EMAIL_FROM: 'onboarding@resend.dev',
    };
    let calls = 0;
    await sendAuthMailTransport(resend, recipient, url, subject, async (endpoint, options) => {
      calls++;
      assert.equal(endpoint, resend.EMAIL_API_URL);
      assert.equal(options.headers.Authorization, 'Bearer ' + resend.EMAIL_API_TOKEN);
      assert.equal(options.headers['api-key'], undefined);
      assert.equal(options.redirect, 'manual');
      assert.ok(options.signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(options.body), {
        from: resend.EMAIL_FROM,
        to: recipient,
        subject,
        text,
      });
      return Response.json({ id: 'synthetic-resend-id' });
    });
    assert.equal(calls, 1);
  });
}
