import { TrackingPeruClient, LogisticsError } from '../../server/logistics.ts';

// Read-only evaluation: exactly one discovery and at most one five-row page per carrier.
// No database, sync functions, retries or catalogue files are used here.
export async function probeTrackingPeru(key, request = fetch) {
  const calls = [];
  const report = {
    checkedAt: new Date().toISOString(),
    authenticated: false,
    requests: calls,
    successfulResponses: 0,
    estimatedQuotaConsumed: 0,
    carriers: [],
    catalogStored: false,
    syncActivated: false,
  };
  const boundedRequest = async (url, options) => {
    const u = new URL(url);
    if (
      u.origin !== 'https://api.tracking-peru.com' ||
      !['/v1/carriers', '/v1/agencies'].includes(u.pathname) ||
      calls.length >= 3 ||
      (options.method && options.method !== 'GET')
    )
      throw new LogisticsError('PROBE_REQUEST_BLOCKED');
    const call = { path: u.pathname + u.search, status: null };
    calls.push(call);
    const response = await request(url, options);
    call.status = response.status;
    if (response.ok) report.successfulResponses++;
    const quota = {};
    for (const [name, value] of response.headers) {
      if (
        /^(?:x-)?(?:ratelimit|rate-limit|quota|usage)[a-z0-9-]*$/i.test(name) &&
        /^\d{1,15}$/.test(value)
      )
        quota[name] = Number(value);
    }
    if (Object.keys(quota).length) call.quotaHeaders = quota;
    return response;
  };
  try {
    const client = new TrackingPeruClient(key, boundedRequest);
    const carriers = await client.carriers();
    report.authenticated = true;
    for (const id of ['shalom', 'marvisur']) {
      const found = carriers.find((c) => c.id === id);
      const carrier = { id, listed: Boolean(found), enabled: found?.enabled ?? null };
      report.carriers.push(carrier);
      if (!found || found.enabled === false) continue;
      const page = await client.page(id, 1, 5);
      const rows = page.agencies;
      const fields = ['name', 'department', 'province', 'district', 'address', 'locality'];
      carrier.totalReported = page.pagination.total;
      carrier.sampleSize = rows.length;
      carrier.missingInSample = Object.fromEntries(
        fields.map((field) => [field, rows.filter((row) => !row[field]?.trim()).length]),
      );
      carrier.completeLocationInSample = rows.filter(
        (row) => row.department && row.province && row.district && row.address,
      ).length;
      carrier.coordinatesMissingInSample = rows.filter(
        (row) => row.latitude === null || row.longitude === null,
      ).length;
      carrier.pickup = {
        confirmed: rows.filter((row) => row.services.pickup === true).length,
        denied: rows.filter((row) => row.services.pickup === false).length,
        unknown: rows.filter((row) => row.services.pickup === undefined).length,
      };
      carrier.sourceTimestampPresentInSample = rows.filter(
        (row) => row.upstreamSyncedAt !== null,
      ).length;
      carrier.qualityScope =
        'First page only; not a complete catalogue audit or verification against physical offices.';
    }
  } catch (error) {
    report.error = error instanceof LogisticsError ? error.code : 'PROBE_FAILED';
  }
  report.estimatedQuotaConsumed = report.successfulResponses;
  report.quotaBasis =
    'Provider documentation: only 2xx responses consume monthly quota; remaining monthly balance was not queried.';
  return report;
}
