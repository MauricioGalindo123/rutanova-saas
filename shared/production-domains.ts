export const LEGACY_APP_ORIGIN = 'https://app.rutanova.org.pe';
export const LEGACY_LANDING_ORIGIN = 'https://rutanova.org.pe';
export const COMMERCIAL_APP_ORIGIN = 'https://app.rutanovasaas.com';
export const COMMERCIAL_LANDING_ORIGIN = 'https://rutanovasaas.com';

// New shared links use the commercial hostname. Local, demo and staging URLs stay isolated.
export function publicAppOrigin(origin: string) {
  return origin === LEGACY_APP_ORIGIN ? COMMERCIAL_APP_ORIGIN : origin;
}

export function publicFormUrl(origin: string, slug: string) {
  const productionOrigin = [
    LEGACY_APP_ORIGIN,
    LEGACY_LANDING_ORIGIN,
    COMMERCIAL_APP_ORIGIN,
    COMMERCIAL_LANDING_ORIGIN,
    'https://rutanova-app.rutanova-saas.workers.dev',
    'https://rutanova-public.rutanova-saas.workers.dev',
  ].includes(origin);
  return new URL(
    '/form/' + encodeURIComponent(slug),
    productionOrigin ? COMMERCIAL_APP_ORIGIN : origin,
  ).href;
}

export function landingAppOrigin(origin: string) {
  return origin === COMMERCIAL_LANDING_ORIGIN ? COMMERCIAL_APP_ORIGIN : LEGACY_APP_ORIGIN;
}
