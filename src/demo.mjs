// Made-up aircraft on plausible routes, in the same shape the real feed uses.
// For trying the app and for tests: npm run demo
import { normalise, km, KINDS } from './aircraft.mjs';
import { airport, nearest } from './airports.mjs';
import { hourName } from './replay.mjs';
import { london } from './time.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, R = Math.PI / 180;
/** Repeatable random numbers. */
function dice(seed) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const AWAY = { AMS: [52.31, 4.76], CDG: [49.01, 2.55], BRU: [50.9, 4.48], FRA: [50.03, 8.57], MAD: [40.47, -3.56], BCN: [41.3, 2.08], AGP: [36.67, -4.5], PMI: [39.55, 2.74], FCO: [41.8, 12.25], GVA: [46.24, 6.11], CPH: [55.62, 12.66], OSL: [60.19, 11.1], KEF: [63.98, -22.6], IST: [41.26, 28.74], DXB: [25.25, 55.36], JFK: [40.64, -73.78], BOS: [42.36, -71.01], YYZ: [43.68, -79.63], ORD: [41.98, -87.9], LIS: [38.77, -9.13], TFS: [28.04, -16.57], ARN: [59.65, 17.92], MUC: [48.35, 11.79], ZRH: [47.46, 8.55], DEL: [28.57, 77.1], WAW: [52.17, 20.97], CGN: [50.87, 7.14], LEJ: [51.42, 12.24], SDF: [38.17, -85.74] };
const FAR = ['JFK', 'BOS', 'YYZ', 'ORD', 'DXB', 'DEL', 'KEF', 'IST'], NEAR = Object.keys(AWAY).filter((k) => !FAR.includes(k) && !['CGN', 'LEJ', 'SDF'].includes(k));
const HOME = [['EGLL', 28], ['EGKK', 16], ['EGCC', 14], ['EGSS', 13], ['EGGW', 10], ['EIDW', 14], ['EGPH', 9], ['EGBB', 8], ['EGPF', 6], ['EGGD', 7], ['EGAA', 5], ['EGNX', 4], ['EGNT', 4], ['EGGP', 4], ['EGNM', 3], ['EGLC', 4], ['EICK', 3], ['EGPD', 3], ['EGHI', 2], ['EGFF', 2]];
const LINES = { EGLL: ['BAW', 'BAW', 'BAW', 'VIR', 'UAL', 'AAL', 'DLH', 'UAE'], EGKK: ['EZY', 'EZY', 'BAW', 'TOM', 'WUK', 'VLG'], EGSS: ['RYR', 'RYR', 'RYR', 'EXS'], EGGW: ['EZY', 'WZZ', 'WUK', 'RYR'], EIDW: ['EIN', 'EIN', 'RYR', 'RYR'], EGCC: ['EZY', 'EXS', 'RYR', 'TOM', 'EIN'], EGLC: ['CFE', 'CFE', 'KLC'] };
const MODELS = { A320: 'AIRBUS A-320', A20N: 'AIRBUS A-320neo', A319: 'AIRBUS A-319', A21N: 'AIRBUS A-321neo', B738: 'BOEING 737-800', B38M: 'BOEING 737 MAX 8', B77W: 'BOEING 777-300ER', B789: 'BOEING 787-9 Dreamliner', A359: 'AIRBUS A-350-900', A388: 'AIRBUS A-380-800', E190: 'EMBRAER ERJ-190', AT76: 'ATR-72-600', B763: 'BOEING 767-300', B752: 'BOEING 757-200', C172: 'CESSNA 172 Skyhawk', P28A: 'PIPER PA-28 Cherokee', SR22: 'CIRRUS SR-22', EC35: 'AIRBUS HELICOPTERS H-135', EC45: 'AIRBUS HELICOPTERS H-145', A139: 'LEONARDO AW-139', GLF6: 'GULFSTREAM G650', C68A: 'CESSNA 680A Latitude', PC24: 'PILATUS PC-24', A400: 'AIRBUS A-400M Atlas', C17: 'BOEING C-17 Globemaster 3', EUFI: 'EUROFIGHTER Typhoon', GLID: 'Glider' };

const rad = ([lat, lon]) => [lat * R, lon * R];
/** A point part of the way along a great circle. */
function along(a, b, f) {
  const [p, l] = rad(a), [q, m] = rad(b), d = 2 * Math.asin(Math.sqrt(Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((m - l) / 2) ** 2)) || 1e-9;
  const u = Math.sin((1 - f) * d) / Math.sin(d), v = Math.sin(f * d) / Math.sin(d);
  const x = u * Math.cos(p) * Math.cos(l) + v * Math.cos(q) * Math.cos(m), y = u * Math.cos(p) * Math.sin(l) + v * Math.cos(q) * Math.sin(m), z = u * Math.sin(p) + v * Math.sin(q);
  return [Math.atan2(z, Math.hypot(x, y)) / R, Math.atan2(y, x) / R];
}
const heading = ([a, b], [c, d]) => (Math.atan2((d - b) * Math.cos(a * R), c - a) / R + 360) % 360;
const dist = (a, b) => km({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] });

function fleet() {
  const r = dice(41), pick = (l) => l[Math.floor(r() * l.length)], total = HOME.reduce((s, h) => s + h[1], 0), out = [];
  const home = () => { let u = r() * total; for (const [k, w] of HOME) if ((u -= w) < 0) return k; return 'EGLL'; };
  const spot = (k) => { const a = airport(k); return [a.lat, a.lon]; };
  const letters = () => String.fromCharCode(65 + r() * 26);
  const reg = () => `G-${letters()}${letters()}${letters()}${letters()}`, tail = () => `${Math.floor(r() * 90 + 10)}${pick(['', letters(), letters() + letters()])}`;
  const push = (o) => out.push({ hex: (0x400000 + out.length * 397).toString(16), reg: reg(), start: r() * 6 * HOUR, ...o });
  for (let i = 0; i < 1000; i++) {
    const h = home(), far = ['EGLL', 'EIDW', 'EGCC', 'EGKK'].includes(h) && r() < 0.4, inland = r() < 0.16;
    let other = inland ? home() : pick(far ? FAR : NEAR);
    if (other === h) other = 'AMS';
    const line = pick(inland ? ['BAW', 'EZY', 'LOG'] : LINES[h] ?? ['EZY', 'RYR', 'EXS', 'LOG', 'KLM']), ends = [spot(h), AWAY[other] ?? spot(other)];
    push({ kind: 'line', path: r() < 0.5 ? ends : ends.reverse(), codes: AWAY[other] ? [h, other] : [h, other], flight: `${line}${tail()}`, type: far ? pick(['B77W', 'B789', 'A359', 'A388']) : line === 'RYR' ? pick(['B738', 'B738', 'B38M']) : line === 'EXS' ? 'B738' : line === 'LOG' ? 'AT76' : line === 'CFE' || line === 'KLC' ? 'E190' : pick(['A320', 'A20N', 'A319', 'A21N']), top: far ? 35_000 + Math.floor(r() * 4) * 1000 : inland ? 22_000 : 33_000 + Math.floor(r() * 5) * 1000, knots: far ? 485 : inland ? 380 : 445 });
  }
  // Traffic between Europe and North America that never lands here.
  for (let i = 0; i < 420; i++) { const ends = [AWAY[pick(['FRA', 'CDG', 'AMS', 'MUC', 'ZRH', 'BRU', 'CPH', 'IST', 'FCO'])], AWAY[pick(['JFK', 'BOS', 'YYZ', 'ORD'])]]; push({ kind: 'line', path: r() < 0.55 ? ends : ends.reverse(), flight: `${pick(['DLH', 'AFR', 'KLM', 'SWR', 'UAL', 'DAL', 'AAL', 'ACA', 'THY'])}${tail()}`, type: pick(['A359', 'B789', 'B77W', 'B763']), top: 34_000 + Math.floor(r() * 6) * 1000, knots: 490 }); }
  for (let i = 0; i < 46; i++) push({ kind: 'line', path: [spot(pick(['EGNX', 'EGSS', 'EGNX', 'EGPH'])), AWAY[pick(['CGN', 'LEJ', 'CDG', 'SDF'])]], flight: `${pick(['DHK', 'UPS', 'FDX', 'BCS'])}${tail()}`, type: pick(['B752', 'B763', 'B77W']), top: 33_000, knots: 455 });
  for (let i = 0; i < 40; i++) { const a = spot(pick(['EGLF', 'EGKB', 'EGGW', 'EGTK', 'EGLF'])); push({ kind: 'line', path: r() < 0.5 ? [a, AWAY[pick(NEAR)]] : [AWAY[pick(NEAR)], a], flight: `${pick(['NJE', 'VJT', 'LXJ'])}${tail()}`, type: pick(['GLF6', 'C68A', 'PC24']), top: 41_000 + Math.floor(r() * 3) * 2000, knots: 460 }); }
  const local = (n, types, low, high, knots, reach, extra = () => ({})) => { for (let i = 0; i < n; i++) { const type = pick(types); push({ kind: 'local', at: [50.6 + r() ** 1.4 * 6.5, -4.4 + r() * 5], reach: reach * (0.5 + r()), type, alt: Math.round((low + r() * (high - low)) / 100) * 100, knots: knots * (0.85 + r() * 0.3), ...extra(type) }); } };
  local(74, ['C172', 'P28A', 'SR22'], 1200, 4500, 105, 16, () => ({ category: 'A1' }));
  local(30, ['EC35', 'EC45', 'A139'], 700, 2200, 125, 12, () => ({ category: 'A7' }));
  local(9, ['GLID'], 1500, 4200, 50, 6, () => ({ category: 'B1' }));
  local(18, ['A400', 'C17', 'EUFI'], 9000, 26_000, 330, 60, () => ({ dbFlags: 1, flight: `RRR${tail()}` }));
  return out;
}
const FLEET = fleet();

const TOWNS = { AMS: 'Amsterdam', CDG: 'Paris', BRU: 'Brussels', FRA: 'Frankfurt', MAD: 'Madrid', BCN: 'Barcelona', AGP: 'Málaga', PMI: 'Palma', FCO: 'Rome', GVA: 'Geneva', CPH: 'Copenhagen', OSL: 'Oslo', KEF: 'Reykjavik', IST: 'Istanbul', DXB: 'Dubai', JFK: 'New York', BOS: 'Boston', YYZ: 'Toronto', ORD: 'Chicago', LIS: 'Lisbon', TFS: 'Tenerife', ARN: 'Stockholm', MUC: 'Munich', ZRH: 'Zurich', DEL: 'Delhi', WAW: 'Warsaw' };
function placeOf([lat, lon]) {
  const away = Object.entries(AWAY).find(([, q]) => q[0] === lat && q[1] === lon);
  if (away) return { iata: away[0], name: TOWNS[away[0]] ?? away[0], lat, lon };
  const a = nearest({ lat, lon }, 2);
  return { iata: a.iata, name: a.name, lat, lon };
}

/** Fewer aircraft fly at night. */
const busy = (t) => { const h = (t / HOUR) % 24; return 0.16 + 0.84 * Math.max(0, Math.min(1, h < 12 ? (h - 4.2) / 3 : (23.2 - h) / 3.4)); };

function reading(p, t) {
  if (p.kind === 'local') {
    const w = (p.knots * 1.852) / p.reach / HOUR, a = (t + p.start) * w, lat = p.at[0] + (Math.sin(a) * p.reach) / 111, lon = p.at[1] + (Math.cos(a) * p.reach * 1.4) / (111 * Math.cos(p.at[0] * R));
    return { lat, lon, alt_baro: p.alt, gs: p.knots, track: (Math.atan2(-Math.sin(a) * 1.4, Math.cos(a)) / R + 360) % 360, baro_rate: 0 };
  }
  p.km ??= dist(...p.path); p.time ??= (p.km / (p.knots * 1.852)) * HOUR + 14 * MIN;
  const cycle = Math.max(p.time * 1.5, 2.2 * HOUR), at = (t + p.start * 3) % cycle;
  if (at > p.time) return null;
  const f = Math.min(1, at / p.time), smooth = f - Math.sin(2 * Math.PI * f) * (7 * MIN / p.time) / 2, spot = along(...p.path, Math.min(1, Math.max(0, smooth))), ahead = along(...p.path, Math.min(1, Math.max(0, smooth) + 0.0005));
  const gone = smooth * p.km, left = (1 - smooth) * p.km, alt = Math.max(0, Math.min(p.top, gone * 230, left * 172)), climb = alt >= p.top ? 0 : gone * 230 < left * 172 ? 2100 : -1500;
  const slow = Math.min(1, 0.32 + alt / 30_000), e = p.path[gone < left ? 0 : 1];
  if (alt < 60) return { lat: e[0], lon: e[1], alt_baro: 'ground', gs: 12, track: 90 };
  return { lat: spot[0], lon: spot[1], alt_baro: Math.round(alt / 25) * 25, alt_geom: Math.round(alt / 25) * 25 + 460, gs: p.knots * slow, track: smooth < 0.999 ? heading(spot, ahead) : heading(...p.path), baro_rate: climb };
}

/** Raw rows, as a feed would send them. */
export function rows(t) {
  const share = busy(t), out = [];
  FLEET.forEach((p, i) => {
    if (((i * 0.618034) % 1) > share) return;
    const r = reading(p, t);
    if (r) out.push({ hex: p.hex, flight: p.flight ? `${p.flight}  ` : undefined, r: p.reg, t: p.type, desc: MODELS[p.type], category: p.category ?? 'A3', dbFlags: p.dbFlags, squawk: '2000', seen_pos: (i % 10) / 10, ...r });
  });
  return out;
}

export const aircraft = async (_source, { clock = Date.now } = {}) => { const now = clock(); return rows(now).map((a) => normalise(a, now)).filter(Boolean); };
export async function wind() {
  const points = [];
  for (let lat = 49; lat <= 61.5; lat += 2.5) for (let lon = -12; lon <= 4; lon += 2) points.push({ lat, lon, speed: 26 + 34 * Math.exp(-(((lat - 55 - lon * 0.15) / 3) ** 2)), from: 262 + (lat - 55) * 3 });
  return { at: Date.now(), points };
}
export const area = async (outcode) => ({ outcode, name: 'Sample town', lat: 51.45, lon: -2.59 });

/** A made-up past, so that every chart has something to show. */
export async function prepare(store, now = Date.now()) {
  store.sample = true;
  store.source = { ...store.source, name: 'Sample data', link: null, terms: 'made up' };
  const known = new Map(FLEET.filter((p) => p.codes).map((p) => [p.hex, p]));
  store.routes = { find: async ({ hex }) => { const p = known.get(hex); if (!p) return null; const ends = p.path.map(placeOf); return { from: ends[0], to: ends[1] }; } };
  const h = store.history, r = dice(9), mean = [0.62, 0.05, 0.05, 0.1, 0.05, 0.03, 0.02, 0.08], names = [['BAW', 610], ['EZY', 540], ['RYR', 525], ['EIN', 160], ['EXS', 140], ['VIR', 62], ['WZZ', 105], ['UAL', 80], ['DLH', 115], ['LOG', 98], ['AFR', 88], ['KLM', 86], ['TOM', 70], ['AAL', 74]];
  for (let t = Math.ceil((now - 31 * DAY) / (5 * MIN)) * 5 * MIN; t < now; t += 5 * MIN) { const n = 900 * busy(t) * (0.93 + r() * 0.05) * ([0, 6].includes(new Date(t).getUTCDay()) ? 0.9 : 1); h.series.push([t, ...KINDS.map((_, k) => Math.round(n * mean[k]))]); }
  for (let i = 31; i >= 0; i--) {
    const t = now - i * DAY, k = (i ? 1 : Math.min(1, ((now / HOUR) % 24) / 22)) * (0.92 + r() * 0.12), who = { type: 'A20N', flight: 'VIR25K', kind: 'airline', t: t - 2 * HOUR };
    h.days[london(t)] = { aircraft: Math.round(4300 * k), kinds: Object.fromEntries(KINDS.map((x, j) => [x, Math.round(4300 * k * mean[j])])), airlines: Object.fromEntries(names.map(([c, n]) => [c, Math.round(n * k)])), types: Object.fromEntries([['A320', 620], ['B738', 560], ['A20N', 430], ['A319', 260], ['A21N', 250], ['B789', 190], ['B38M', 180], ['B77W', 165], ['E190', 120], ['AT76', 110], ['A359', 105], ['B763', 70]].map(([c, n]) => [c, Math.round(n * k)])), airports: Object.fromEntries(HOME.map(([c, n]) => [c, [Math.round(n * 21 * k), Math.round(n * 21 * k)]])), hours: Array.from({ length: 24 }, (_, x) => (i || x <= new Date(now).getUTCHours() ? Math.round(260 * busy(x * HOUR + HOUR / 2) * k) : 0)), peak: { value: Math.round(830 + r() * 70), t: t - 5 * HOUR }, high: { value: 45_000 + Math.floor(r() * 3) * 2000, ...who }, fast: { value: Math.round(590 + r() * 90), ...who } };
  }
  // Take-offs and landings over the last day, and a few hours to replay.
  for (const [c, n] of HOME) for (let j = 0; j < n * 42; j++) { const t = now - r() * DAY; if (r() < busy(t)) store.movements.list.push({ t, icao: c, way: r() < 0.5 ? 'arr' : 'dep', hex: '4000aa', flight: `${(LINES[c] ?? ['EZY'])[0]}${10 + Math.floor(r() * 89)}`, type: 'A320', kind: 'airline' }); }
  const past = new Map(), first = Math.floor(now / HOUR) * HOUR, real = store.recorder;
  for (let k = 3; k >= 1; k--) { const { Recorder } = await import('./replay.mjs'), rec = new Recorder(); for (let m = 0; m < 60; m += 1) { const t = first - k * HOUR + m * MIN; await rec.record(rows(t).map((a) => normalise(a, t)).filter(Boolean), t); } past.set(hourName(first - k * HOUR), rec.now); }
  const hours = real.hours.bind(real), hour = real.hour.bind(real);
  real.hours = () => [...new Set([...past.keys(), ...hours()])].sort();
  real.hour = async (name) => past.get(name) ?? hour(name);
  // Two minutes of movement, so trails are there from the start.
  const clock = store.clock;
  for (let t = now - 5 * MIN; t < now - 15_000; t += 15_000) { store.clock = () => t; await store.take(await aircraft(null, { clock: () => t }), t); }
  store.clock = clock;
}
