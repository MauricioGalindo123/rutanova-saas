import type { Env } from './types';

export type AuthMailTransportConfig = Pick<
  Env,
  'EMAIL_PROVIDER' | 'EMAIL_API_URL' | 'EMAIL_API_TOKEN' | 'EMAIL_FROM'
>;

export async function sendAuthMailTransport(
  env: AuthMailTransportConfig,
  recipient: string,
  url: string,
  subject: string,
  fetcher: typeof fetch = fetch,
) {
  try {
    const brevo = env.EMAIL_PROVIDER === 'brevo';
    if (
      !env.EMAIL_API_URL ||
      !env.EMAIL_API_TOKEN ||
      !env.EMAIL_FROM ||
      (brevo && env.EMAIL_API_URL !== 'https://api.brevo.com/v3/smtp/email')
    )
      throw new Error('EMAIL_DELIVERY_FAILED');
    const text = `${subject}. Este enlace es personal y vence: ${url}`;
    const response = await fetcher(env.EMAIL_API_URL, {
      method: 'POST',
      headers: {
        ...(brevo
          ? { 'api-key': env.EMAIL_API_TOKEN }
          : { Authorization: `Bearer ${env.EMAIL_API_TOKEN}` }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        brevo
          ? {
              sender: { name: 'RutaNova', email: env.EMAIL_FROM },
              to: [{ email: recipient }],
              subject,
              textContent: text,
              replyTo: { email: 'rutanovasaas@gmail.com', name: 'RutaNova' },
            }
          : { from: env.EMAIL_FROM, to: recipient, subject, text },
      ),
      // Never forward provider credentials to a redirect target.
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
  } catch {
    // Provider bodies, network diagnostics and credentials must not escape this boundary.
    throw new Error('EMAIL_DELIVERY_FAILED');
  }
}
