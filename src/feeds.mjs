// Where the data comes from. Every aircraft feed here speaks the same dialect
// (readsb's), so they share one reader.
import { getJson } from './http.mjs';
import { normalise } from './aircraft.mjs';

const NM = 250; // the widest circle these services allow
// Two overlapping circles cover the British Isles.
export const CIRCLES = [[52.1, -3.4], [57.5, -3.8]];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export const SOURCES = {
  'adsb.fi': { name: 'adsb.fi', link: 'https://adsb.fi/', terms: 'personal, non-commercial use', every: 10, idle: 30, url: ([lat, lon]) => `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${NM}` },
  // 500 requests a day without a key, 1,000 with one, and 7,200 for people who feed it data.
  'adsb.lol': { name: 'adsb.lol', link: 'https://www.adsb.lol/', terms: 'ODbL 1.0', every: 360, idle: 360, url: ([lat, lon]) => `https://api.adsb.lol/v2/point/${lat}/${lon}/${NM}` },
};

/** Which feed to use, from environment variables. */
export function sourceSettings(env) {
  const want = (env.SOURCE ?? 'adsb.fi').trim().toLowerCase();
  let s;
  if (/^https?:\/\//.test(want)) {
    const url = new URL(env.SOURCE.trim());
    s = { name: 'Your own receiver', link: null, terms: 'your own data', every: 5, idle: 5, own: true, url: () => url.href, circles: [[0, 0]] };
  } else {
    if (!Object.hasOwn(SOURCES, want)) throw new Error(`SOURCE should be ${Object.keys(SOURCES).join(', ')}, or the address of your own receiver's aircraft.json`);
    s = { ...SOURCES[want], circles: CIRCLES };
  }
  if (want === 'adsb.lol' && env.ADSBLOL_KEY) Object.assign(s, { headers: { 'x-api-key': env.ADSBLOL_KEY.trim() }, every: 180, idle: 180 });
  if (env.POLL_SECONDS) {
    const n = Number(env.POLL_SECONDS), least = s.own ? 1 : 5;
    if (!(n >= least && n <= 3600)) throw new Error(`POLL_SECONDS should be from ${least} to 3600`);
    s.every = n; s.idle = Math.max(n, s.idle);
    if (want === 'adsb.lol') s.idle = n;
  }
  return s;
}

/** Everything flying near Britain now, one entry per aircraft. */
export async function aircraft(source, { get = getJson, gap = 1500, clock = Date.now } = {}) {
  const found = new Map();
  for (const [i, circle] of source.circles.entries()) {
    if (i) await pause(gap); // these services allow one request a second
    const body = await get(source.url(circle), { headers: source.headers }), list = body?.ac ?? body?.aircraft, now = clock();
    if (!Array.isArray(list)) throw new Error('The reply had no list of aircraft');
    for (const raw of list) {
      const p = normalise(raw, now), old = p && found.get(p.hex);
      if (p && (!old || p.t > old.t)) found.set(p.hex, p);
    }
  }
  return [...found.values()];
}

/* ---------- wind at cruising height ---------- */
const GRID = [];
for (let lat = 49; lat <= 61.5; lat += 2.5) for (let lon = -12; lon <= 4; lon += 2) GRID.push([lat, lon]);
/** Open-Meteo: wind at the 250 hPa level, about 34,000 ft, in metres a second. */
export async function wind(get = getJson) {
  const list = [].concat(await get(`https://api.open-meteo.com/v1/forecast?latitude=${GRID.map((p) => p[0])}&longitude=${GRID.map((p) => p[1])}&hourly=wind_speed_250hPa,wind_direction_250hPa&forecast_hours=1&wind_speed_unit=ms&timeformat=unixtime&timezone=GMT`, { timeout: 30_000, retries: 1 }));
  const points = list.map((r, i) => ({ lat: GRID[i][0], lon: GRID[i][1], speed: r.hourly?.wind_speed_250hPa?.[0], from: r.hourly?.wind_direction_250hPa?.[0] }));
  if (points.length !== GRID.length || points.some((p) => typeof p.speed !== 'number' || typeof p.from !== 'number')) throw new Error('The wind forecast is incomplete');
  return { at: list[0].hourly.time[0] * 1000, points };
}

/** postcodes.io. Only the first half of a postcode is ever sent, which covers thousands of homes. */
export async function area(outcode, get = getJson) {
  const { result: p } = await get(`https://api.postcodes.io/outcodes/${outcode}`);
  if (!p?.latitude) throw new Error('No such postcode area');
  return { outcode, name: (p.admin_district?.[0] ?? outcode).replace(/, (City|County) of$/, ''), lat: p.latitude, lon: p.longitude };
}
