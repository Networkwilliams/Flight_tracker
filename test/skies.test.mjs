import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kindOf, km, normalise } from '../src/aircraft.mjs';
import { Alerts, alertSettings, ntfy } from '../src/alerts.mjs';
import { Movements, airport, nearest } from '../src/airports.mjs';
import * as demo from '../src/demo.mjs';
import { aircraft, area, sourceSettings, wind } from '../src/feeds.mjs';
import { History } from '../src/history.mjs';
import { getJson } from '../src/http.mjs';
import { metrics } from '../src/metrics.mjs';
import { Recorder } from '../src/replay.mjs';
import { Routes, fits } from '../src/routes.mjs';
import { createApp } from '../src/server.mjs';
import { FIELDS, Store } from '../src/store.mjs';
import { hour, london } from '../src/time.mjs';

const T = (s) => Date.parse(s), NOW = T('2026-12-29T12:00:00Z'), MIN = 60_000, DAY = 86_400_000;
const hush = { warn() {}, info() {} };
const raw = (o = {}) => ({ hex: '400a1b', flight: 'BAW123  ', r: 'G-EUUU', t: 'A320', category: 'A3', lat: 52, lon: -1, alt_baro: 35000, gs: 450, track: 270, baro_rate: 0, squawk: '2000', seen_pos: 1.5, ...o });
const plane = (o) => normalise(raw(o), NOW);

test('a raw report becomes a tidy one', () => {
  const p = plane({ alt_geom: 35460 });
  assert.deepEqual([p.flight, p.reg, p.alt, p.true, p.kind, p.t], ['BAW123', 'G-EUUU', 35000, 35300, 'airline', NOW - 1500]);
  const g = plane({ alt_baro: 'ground' });
  assert.deepEqual([g.ground, g.alt], [true, 0]);
});

test('reports that cannot be used are dropped', () => {
  for (const bad of [{ lat: undefined }, { lat: 40 }, { lon: 9 }, { seen_pos: 90 }, { category: 'C2' }, { hex: '<script>' }, { alt_baro: undefined }, { lat: '52' }]) assert.equal(plane(bad), null, JSON.stringify(bad));
  assert.equal(plane({ flight: '<b>x</b>' }).flight, 'BXB', 'no markup survives');
});

test('kinds are worked out from callsign, type and category', () => {
  const k = (flight, type, category, military = false) => kindOf({ flight, type, category, military });
  assert.equal(k('EZY12AB', 'A20N', 'A3'), 'airline');
  assert.equal(k('DHK4PW', 'B752', 'A4'), 'cargo');
  assert.equal(k('NJE123', 'C68A', 'A2'), 'jet');
  assert.equal(k('GABCD', 'C172', 'A1'), 'light');
  assert.equal(k('UKP251', 'EC35', 'A7'), 'heli');
  assert.equal(k('RRR9921', 'A400', 'A5'), 'military');
  assert.equal(k(null, 'EUFI', 'A6', true), 'military');
  assert.equal(k('GCKLM', 'GLID', 'B1'), 'glider');
  assert.equal(k('XYZ123', 'B738', 'A3'), 'airline', 'an airline we do not know');
  assert.equal(k(null, null, null), 'other');
});

test('the source can be chosen, and a wrong one is explained', () => {
  assert.equal(sourceSettings({}).name, 'adsb.fi');
  const lol = sourceSettings({ SOURCE: 'adsb.lol', ADSBLOL_KEY: 'k' });
  assert.deepEqual([lol.headers['x-api-key'], lol.every], ['k', 180]);
  assert.ok((86_400 / sourceSettings({ SOURCE: 'adsb.lol' }).every) * 2 <= 500, 'inside the daily limit');
  assert.ok((86_400 / lol.every) * 2 <= 1000);
  const own = sourceSettings({ SOURCE: 'http://192.168.1.30/data/Aircraft.json', POLL_SECONDS: '2' });
  assert.deepEqual([own.url(), own.every, own.circles.length], ['http://192.168.1.30/data/Aircraft.json', 2, 1]);
  assert.throws(() => sourceSettings({ SOURCE: 'constructor' }), /SOURCE/);
  assert.throws(() => sourceSettings({ POLL_SECONDS: '1' }), /POLL_SECONDS/);
});

test('two circles join up, keeping the newest report of each aircraft', async () => {
  const replies = [{ ac: [raw({ seen_pos: 9, lat: 55 }), raw({ hex: 'aaaaaa' })] }, { aircraft: [raw({ seen_pos: 1, lat: 55.1 })] }], urls = [];
  const list = await aircraft(sourceSettings({}), { gap: 0, clock: () => NOW, get: async (url) => { urls.push(url); return replies.shift(); } });
  assert.deepEqual([list.length, list.find((p) => p.hex === '400a1b').lat], [2, 55.1]);
  assert.match(urls[0], /^https:\/\/opendata\.adsb\.fi\/api\/v3\/lat\/52\.1\/lon\/-3\.4\/dist\/250$/);
  await assert.rejects(aircraft(sourceSettings({}), { gap: 0, get: async () => ({ msg: 'x' }) }), /no list/);
});

test('the circles reach every airport', () => {
  const { circles } = sourceSettings({});
  for (const code of ['EGPB', 'EGHC', 'EGJJ', 'EINN', 'EGSH', 'EGPO', 'EICK']) assert.ok(circles.some(([lat, lon]) => km({ lat, lon }, airport(code)) < 440), code);
});

test('wind and postcode areas are read, and gaps are refused', async () => {
  const w = await wind(async (url) => url.match(/latitude=([^&]+)/)[1].split(',').map(() => ({ hourly: { time: [NOW / 1000], wind_speed_250hPa: [40], wind_direction_250hPa: [270] } })));
  assert.deepEqual([w.at, w.points[0].speed, w.points[0].from], [NOW, 40, 270]);
  await assert.rejects(wind(async () => []), /incomplete/);
  assert.deepEqual(await area('BS1', async () => ({ result: { latitude: 51.45, longitude: -2.59, admin_district: ['Bristol, City of'] } })), { outcode: 'BS1', name: 'Bristol', lat: 51.45, lon: -2.59 });
});

test('an error carries how long to wait', async () => {
  const fetchImpl = async () => ({ ok: false, status: 429, headers: new Headers({ 'retry-after': '120' }) });
  await assert.rejects(getJson('https://x.example/', { fetchImpl, retries: 3 }), (e) => e.status === 429 && e.wait === 120_000);
});

/** Fly one aircraft through a list of [height, climb] at Heathrow, ten seconds apart. */
function fly(steps, far = false) {
  const m = new Movements(), s = {}, a = airport('EGLL');
  let p;
  steps.forEach(([alt, climb], i) => { p = plane({ lat: a.lat, lon: a.lon + (far ? 1 : 0), alt_baro: alt, baro_rate: climb }); m.watch(p, s, NOW + i * 10_000); });
  return { m, s, p, ways: () => m.list.map((x) => `${x.way} ${x.icao}`) };
}
test('landings, take-offs and missed landings are told apart', () => {
  assert.deepEqual(fly([[3000, -800], [1200, -700], [500, -700], ['ground', 0], ['ground', 0]]).ways(), ['arr EGLL']);
  assert.deepEqual(fly([['ground', 0], [900, 2200], [2900, 2200], [5000, 2000]]).ways(), ['dep EGLL']);
  assert.deepEqual(fly([[3000, -800], [800, -700], [1500, 2000], [3200, 2000]]).ways(), [], 'a missed landing');
  const lost = fly([[3000, -800], [600, -700]]);
  lost.m.lost(lost.p, lost.s);
  assert.deepEqual(lost.ways(), ['arr EGLL'], 'out of sight near the runway');
  assert.deepEqual(fly([[3000, -800], [600, -700], ['ground', 0]], true).ways(), [], 'nowhere near an airport');
  assert.equal(nearest({ lat: 51.15, lon: -0.18 }).icao, 'EGKK');
});

test('a route is shown only when it fits, and asked for once', async () => {
  const at = (code, name, lat, lon) => ({ icao_code: code, iata_code: code.slice(1), municipality: name, name, country_name: 'x', latitude: lat, longitude: lon });
  let asked = 0;
  const routes = new Routes({ gap: 0, get: async () => { asked++; return { response: { flightroute: { origin: at('EGPH', 'Edinburgh', 55.95, -3.37), destination: at('EGLL', 'London', 51.47, -0.46) } } }; } });
  const r = await routes.find(plane({ lat: 54 }), NOW);
  assert.deepEqual([r.from.name, r.to.name], ['Edinburgh', 'London']);
  assert.equal(await routes.find(plane({ lat: 50, lon: -10 }), NOW), null, 'nowhere near that route');
  assert.equal(asked, 1);
  assert.equal(await routes.find(plane({ flight: 'GABCD' }), NOW), null);
  assert.ok(fits(r, { lat: 53.5, lon: -2 }));
  const none = new Routes({ gap: 0, get: async () => { throw Object.assign(new Error('x'), { status: 404 }); } });
  assert.equal(await none.find(plane(), NOW), null);
  const busy = new Routes({ gap: 0, get: async () => { throw Object.assign(new Error('x'), { status: 429, wait: 60_000 }); } });
  assert.equal(await busy.find(plane(), NOW), null);
  assert.equal(busy.hold, NOW + 60_000);
});

test('history counts each aircraft once a day, survives a restart, and turns over at midnight in London', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'skies-')); t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, 'history.json'), h = new History({ file, log: hush }), p = { ...plane(), count: 3 };
  h.record([p, { ...plane({ hex: 'bbbbbb', gs: 2000 }), count: 1 }], NOW); h.record([p], NOW + 5 * MIN);
  assert.deepEqual([h.days['2026-12-29'].aircraft, h.days['2026-12-29'].airlines.BAW, h.series.length], [1, 1, 2]);
  assert.equal(h.days['2026-12-29'].fast.value, 450, 'a stray reading is not a record');
  await h.save([]);
  const again = new History({ file, log: hush });
  again.record([p], NOW + 10 * MIN);
  assert.equal(again.days['2026-12-29'].aircraft, 1);
  again.record([p], NOW + DAY);
  assert.equal(again.days['2026-12-30'].aircraft, 1);
  assert.equal(again.best(NOW + DAY).peak.value, 2);
  assert.equal(london(T('2026-07-01T23:30:00Z')), '2026-07-02');
  assert.equal(hour(T('2026-07-01T23:30:00Z')), 0);
});

test('replay keeps a picture a minute, reads it back, and refuses odd names', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'skies-')); t.after(() => rm(dir, { recursive: true }));
  const r = new Recorder({ dir, days: 1, log: hush }), p = plane();
  await r.record([p], NOW); await r.record([p], NOW + 5000); await r.record([p], NOW + MIN);
  assert.equal(r.now.frames.length, 2);
  await r.flush();
  const back = new Recorder({ dir, days: 1, log: hush });
  await back.record([p], NOW + 2 * MIN);
  assert.equal(back.now.frames.length, 3, 'carries on after a restart');
  await back.record([p], NOW + 60 * MIN);
  assert.deepEqual(back.hours(), ['2026-12-29T12', '2026-12-29T13']);
  assert.deepEqual((await back.hour('2026-12-29T12')).frames[0][1], [0, 52000, -1000, 350, 450, 270]);
  for (const bad of ['../../etc/passwd', '2026-12-29T25', '']) assert.equal(await back.hour(bad), null);
  await back.record([p], NOW + 3 * DAY); await back.tidy(NOW + 3 * DAY);
  assert.deepEqual(back.hours(), ['2027-01-01T12'], 'old hours are cleared away');
});

test('an emergency code needs two readings, and is raised once', async () => {
  const store = new Store({ log: hush, feeds: demo });
  const at = async (i, squawk = '7700') => store.take([normalise(raw({ squawk }), NOW + i * 10_000)], NOW + i * 10_000);
  await at(0); assert.equal(store.alerts.list.length, 0);
  await at(1); await at(2);
  assert.equal(store.alerts.list.length, 1);
  assert.match(store.alerts.list[0].title, /7700: British Airways BAW123/);
  await at(3, '2000'); await at(4, '7600'); await at(5, '2000');
  assert.equal(store.alerts.list.length, 1, 'a code passed through is not an alert');
});

test('alerts about your area go to the phone and never to the page', async () => {
  const sent = [], a = new Alerts({ log: hush, area: 'BS1', send: async (x) => sent.push(x) });
  const store = { history: new History({ log: hush }), area: async () => ({ lat: 52, lon: -1.05 }) };
  await a.check(store, [{ ...plane({ flight: 'RRR1234', dbFlags: 1 }), codeCount: 0 }], NOW);
  assert.match(sent[0].title, /Military aircraft near BS1/);
  assert.ok(!JSON.stringify(a.view()).includes('BS1'));
});

test('phone messages retry, respect the chosen kinds and never leak the address', async () => {
  const calls = [], send = ntfy('https://ntfy.sh/my-topic', { site: 'https://skies.example.com', fetchImpl: async (url, o) => { calls.push([url, JSON.parse(o.body)]); return { ok: calls.length > 1, status: 503 }; } });
  const a = new Alerts({ log: hush, send, push: ['emergency'] }), store = { history: new History({ log: hush }) };
  a.raise({ id: 'r', kind: 'record', title: 'R', text: '' }, NOW);
  a.raise({ id: 'e', kind: 'emergency', level: 'serious', hex: '400a1b', title: 'E', text: 'x' }, NOW);
  for (const i of [0, 1, 2]) await a.check(store, [], NOW + i * MIN);
  assert.equal(calls.length, 2, 'failed once, then sent once');
  assert.deepEqual(calls[1], ['https://ntfy.sh/', { topic: 'my-topic', title: 'E', message: 'x', tags: ['rotating_light'], priority: 4, click: 'https://skies.example.com/?plane=400a1b' }]);
  assert.ok(!JSON.stringify(a.view()).includes('my-topic'));
  assert.throws(() => ntfy('https://ntfy.sh/'));
  assert.equal(alertSettings({ ALERT_AREA: 'bs32 8aa' }, hush).area, 'BS32');
  assert.deepEqual(alertSettings({ ALERTS: 'record, nonsense' }, hush).push, ['record']);
});

test('a busier sky than any day before is a record, after a week', async () => {
  const a = new Alerts({ log: hush }), history = new History({ log: hush });
  for (let i = 8; i > 0; i--) { history.day(NOW - i * DAY).peak = { value: 100 + i, t: NOW - i * DAY }; }
  history.day(NOW).peak = { value: 120, t: NOW };
  await a.check({ history }, [], NOW);
  assert.match(a.list[0].title, /120/); assert.match(a.list[0].text, /108/);
});

test('a refused request slows the asking down, and old positions leave the map', async () => {
  let clock = NOW;
  const feeds = { ...demo, aircraft: async () => { throw Object.assign(new Error('HTTP 429'), { wait: 90_000 }); } }, store = new Store({ log: hush, feeds, clock: () => clock });
  await store.take([plane()], NOW);
  await store.pollAircraft();
  assert.deepEqual([store.fails, store.status().feeds[0].status], [1, 'down']);
  assert.equal(store.view().length, 1);
  clock += 2 * MIN;
  assert.equal(store.view().length, 0);
  await store.take([], NOW + 6 * MIN);
  assert.equal(store.planes.size, 0);
});

async function filled() { const s = new Store({ log: hush, feeds: demo }); await demo.prepare(s); await s.pollAircraft(); await s.pollWind(); return s; }
test('the server answers, and does not serve files outside its folders', async (t) => {
  const store = await filled(), app = createApp(store).listen(0);
  t.after(() => app.close());
  const url = `http://127.0.0.1:${app.address().port}`, json = async (p) => (await fetch(url + p)).json();
  const s = await json('/api/snapshot');
  assert.deepEqual(s.fields, FIELDS);
  assert.ok(s.planes.length > 100 && s.wind.points.length > 10 && s.airports[0].icao === 'EGLL');
  assert.equal(Object.values(s.now.kinds).reduce((a, b) => a + b, 0), s.now.flying);
  const d = await json('/api/dash');
  assert.ok(d.day.length > 100 && d.days.length > 28 && d.heat.length > 28 && d.records.peak.value > 0);
  const hex = s.planes[0][0], p = await json(`/api/plane/${hex}`);
  assert.ok(p.path.length > 1 && 'route' in p);
  assert.ok((await json('/api/trails')).trails);
  assert.equal((await json('/api/airport/egll')).name, 'Heathrow');
  const { hours } = await json('/api/replay');
  assert.ok((await json(`/api/replay/${hours[0]}`)).frames.length > 50);
  assert.match(await (await fetch(`${url}/metrics`)).text(), /ukskies_aircraft_flying\{kind="airline"\} \d+/);
  for (const [path, code] of [['/', 200], ['/wall', 200], ['/stream', 200], ['/dash', 200], ['/vendor/maplibre-gl.mjs', 200], ['/data/airports.json', 200], ['/data/..%2fpackage.json', 404], ['/api/plane/zzzzzz', 404], ['/api/airport/XXXX', 404], ['/api/replay/..%2f..%2fx', 404], ['/api/area/!!', 400], ['/api/area/BS1', 200], ['/%zz', 404], ['/healthz', 200]]) assert.equal((await fetch(url + path)).status, code, path);
  assert.equal((await fetch(`${url}/`, { method: 'POST' })).status, 405);
  assert.ok(metrics(store.snapshot(), store.status()).endsWith('\n'));
});

test('HTTPS settings are checked before anything starts', async () => {
  const { tlsSettings, siteUrl } = await import('../src/cert.mjs');
  assert.equal(tlsSettings({}, 'd'), null);
  const s = tlsSettings({ TLS_DOMAIN: ' Skies.Example.com ', CLOUDFLARE_API_TOKEN: 't', TLS_PORT: '443' }, 'd');
  assert.equal(siteUrl(s), 'https://skies.example.com');
  assert.equal(siteUrl({ ...s, port: 8444 }), 'https://skies.example.com:8444');
  assert.throws(() => tlsSettings({ TLS_DOMAIN: 'skies.example.com' }, 'd'), /CLOUDFLARE_API_TOKEN/);
  assert.throws(() => tlsSettings({ TLS_DOMAIN: 'https://skies.example.com', CLOUDFLARE_API_TOKEN: 't' }, 'd'), /just a name/);
  assert.throws(() => tlsSettings({ TLS_CERT: 'a' }, 'd'), /both/);
});

test('the Cloudflare helper finds the right zone and explains a refusal', async () => {
  const { cloudflare } = await import('../src/cert.mjs');
  const seen = [];
  const dns = cloudflare('tok', { fetchImpl: async (url, o) => {
    seen.push([o.method, url.replace(/.*v4/, ''), o.headers.authorization]);
    return { ok: true, json: async () => ({ success: true, result: url.includes('name=') ? (url.endsWith('=example.co.uk') ? [{ id: 'z', name: 'example.co.uk' }] : []) : { id: 'r1' } }) };
  } });
  const zone = await dns.zone('skies.example.co.uk');
  assert.deepEqual([zone.id, await dns.add(zone, '_acme-challenge.skies.example.co.uk', 'abc')], ['z', 'r1']);
  await dns.remove(zone, 'r1');
  assert.deepEqual(seen.at(-1), ['DELETE', '/zones/z/dns_records/r1', 'Bearer tok']);
  await assert.rejects(dns.zone('skies.other.org'), /Zone Read and DNS Edit/);
  const bad = cloudflare('tok', { fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ success: false, errors: [{ message: 'Invalid API Token' }] }) }) });
  await assert.rejects(bad.zone('skies.example.co.uk'), /Invalid API Token/);
});

test('plain HTTP sends other computers to HTTPS, but not this one, health checks or Prometheus', async (t) => {
  const { request } = await import('node:http');
  const secure = {}, app = createApp(new Store({ log: hush, feeds: demo }), secure).listen(0);
  t.after(() => app.close());
  await new Promise((r) => app.once('listening', r));
  const ask = (path, host) => new Promise((ok) => request({ port: app.address().port, path, headers: { host }, agent: false }, (r) => { r.resume(); ok([r.statusCode, r.headers.location]); }).end());
  assert.deepEqual(await ask('/healthz', 'mac.local:8060'), [200, undefined]);
  assert.equal((await ask('/dash', 'mac.local:8060'))[0], 200, 'no redirect until there is a certificate');
  secure.url = 'https://skies.example.com';
  assert.deepEqual(await ask('/?replay=2026-12-01', 'mac.local:8060'), [307, 'https://skies.example.com/?replay=2026-12-01']);
  assert.deepEqual(await ask('//evil.example/x', 'mac.local'), [307, 'https://skies.example.com//evil.example/x']);
  assert.equal((await ask('/dash', 'localhost:8060'))[0], 200);
  assert.equal((await ask('/metrics', 'mac.local:8060'))[0], 200);
});
