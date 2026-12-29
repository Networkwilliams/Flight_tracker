const UA = 'uk-skies-live (self-hosted; open-source flight map)';

/** GET JSON with a timeout. Errors carry `status`, and `wait` in ms when the server says how long to hold off. */
export async function getJson(url, { timeout = 15_000, retries = 0, fetchImpl = fetch, headers = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
      if (res.ok) return await res.json();
      const err = new Error(`HTTP ${res.status} from ${new URL(url).host}`), after = Number(res.headers?.get?.('retry-after'));
      err.status = res.status;
      if (after > 0) err.wait = after * 1000;
      throw err;
    } catch (err) {
      if (attempt >= retries || (err.status && err.status < 500)) throw err;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
}
