/** Host half: serves an authoritative Moscow-time sample to the Client widget. */

const TIME_SOURCE = 'https://www.timeanddate.com/worldclock/russia/moscow';
const TIME_ROUTE = '/plugins/deepseek-tariff-widget/time';
const TIME_TIMEOUT_MS = 8000;

export const inject = ['webServer'];

/**
 * Read the UTC instant from timeanddate.com's HTTP Date header and estimate
 * the middle of the response to avoid relying on the workstation clock.
 * The Date header has one-second precision, so add half a second.
 */
export async function fetchNetworkTime(fetchImpl = globalThis.fetch) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIME_TIMEOUT_MS);
  try {
    const response = await fetchImpl(TIME_SOURCE, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (DeepSeekTariffWidget)' },
      signal: controller.signal,
    });
    const finishedAt = Date.now();
    if (!response || !response.ok) throw new Error(`time source returned HTTP ${response?.status}`);
    const header = response.headers.get('date');
    const serverSecond = Date.parse(header ?? '');
    if (!Number.isFinite(serverSecond)) throw new Error('time source returned no Date header');
    return {
      now: serverSecond + 500 + Math.round((finishedAt - startedAt) / 2),
      source: TIME_SOURCE,
      fetchedAt: finishedAt,
      rttMs: finishedAt - startedAt,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: TIME_ROUTE,
    auth: 'anonymous',
    resource: async () => {
      const headers = {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      };
      try {
        const sample = await fetchNetworkTime();
        return new Response(JSON.stringify({ ok: true, ...sample }), { status: 200, headers });
      } catch (error) {
        console.warn('[deepseek-tariff-widget] time sync failed:', error?.message ?? error);
        return new Response(
          JSON.stringify({ ok: false, error: 'time source unavailable' }),
          { status: 503, headers },
        );
      }
    },
  }), 'deepseek tariff: time route');
}
