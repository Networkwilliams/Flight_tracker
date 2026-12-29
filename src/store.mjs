// Asks each feed on its own schedule, follows every aircraft between updates,
// and hands the result to the pages.
import * as live from './feeds.mjs';
import { AIRLINES, KINDS, airlineOf } from './aircraft.mjs';
import { Movements, airport } from './airports.mjs';
import { Alerts, isEmergency } from './alerts.mjs';
import { History } from './history.mjs';
import { Recorder } from './replay.mjs';
import { Routes } from './routes.mjs';

const MIN = 60_000, HOUR = 60 * MIN;
const FRESH = 60_000; // shown on the map for this long after its last position
const GONE = 5 * MIN; // then forgotten
const TRAIL = 30_000, LENGTH = 3 * 120; // a point every 30 s, for three hours
/** Aircraft are sent as plain lists in this order, which is much smaller than named fields. */
export const FIELDS = ['hex', 'flight', 'reg', 'type', 'kind', 'lat', 'lon', 'alt', 'speed', 'track', 'climb', 'squawk', 'age'];
const round = (v, d = 0) => (v === null || v === undefined ? null : +v.toFixed(d));

export class Store {
  constructor({ source = live.sourceSettings({}), feeds = live, historyFile, replayDir, replayDays, alerts = {}, routes, log = console, clock = Date.now } = {}) {
    Object.assign(this, { source, feeds, log, clock });
    this.planes = new Map(); this.memory = new Map();
    this.history = new History({ file: historyFile, log });
    this.movements = new Movements(this.history.movements ?? []);
    this.recorder = new Recorder({ dir: replayDir, days: replayDays, log });
    this.alerts = new Alerts({ log, ...alerts });
    this.routes = routes ?? new Routes();
    this.status_ = { aircraft: { ok: null, error: null }, wind: { ok: null, error: null } };
    this.areas = new Map(); this.watched = 0; this.fails = 0; this.version = 0; this.bodies = new Map();
  }

  start() { this.running = true; this.pollAircraft(); this.pollWind(); this.saver = setInterval(() => this.history.save(this.movements.list), 5 * MIN); }
  async stop() {
    this.running = false;
    for (const t of [this.t1, this.t2]) clearTimeout(t);
    clearInterval(this.saver);
    await Promise.all([this.history.save(this.movements.list), this.recorder.flush()]);
  }

  /** Someone is looking: ask more often. */
  touch() {
    const idle = this.clock() - this.watched > 2 * MIN;
    this.watched = this.clock();
    if (idle && this.running && this.next && this.next - this.watched > this.source.every * 1000) { clearTimeout(this.t1); this.pollAircraft(); }
  }
  get every() { return this.clock() - this.watched < 2 * MIN ? this.source.every : this.source.idle; }

  async pollAircraft() {
    if (this.polling) return;
    this.polling = true; this.next = 0;
    let wait = 0;
    try {
      const list = await this.feeds.aircraft(this.source, { clock: this.clock });
      await this.take(list, this.clock());
      Object.assign(this.status_.aircraft, { ok: this.clock(), error: null }); this.fails = 0;
    } catch (err) {
      this.status_.aircraft.error = err.message; this.fails++;
      // These services block an address that keeps asking after a refusal, so slow right down.
      wait = Math.max(err.wait ?? 0, Math.min(10 * MIN, 15_000 * 2 ** Math.min(6, this.fails)));
      if (this.fails === 1 || this.fails % 10 === 0) this.log.warn(`[aircraft] ${err.message}. Trying again in ${Math.round(wait / 1000)} s`);
    }
    this.polling = false;
    if (!this.running) return;
    const gap = Math.max(wait, this.every * 1000);
    this.next = wait ? 0 : this.clock() + gap;
    this.t1 = setTimeout(() => this.pollAircraft(), gap);
  }

  async pollWind() {
    let gap = HOUR;
    try { this.windNow = await this.feeds.wind(); Object.assign(this.status_.wind, { ok: this.clock(), error: null }); this.fresh(); } catch (err) { this.status_.wind.error = err.message; this.log.warn(`[wind] ${err.message}`); gap = 5 * MIN; }
    if (this.running) this.t2 = setTimeout(() => this.pollWind(), gap);
  }

  /** Take in one full update. */
  async take(list, now) {
    for (const p of list) {
      const old = this.planes.get(p.hex), m = this.memory.get(p.hex) ?? { first: now, count: 0, path: [], sky: {} };
      if (old && p.t <= old.t) continue;
      // Details such as the callsign drop out now and then: keep the last known.
      if (old) for (const k of ['flight', 'reg', 'type', 'model']) p[k] ??= old[k];
      if (old && p.kind === 'other') p.kind = old.kind;
      p.codeCount = isEmergency(p.squawk) ? (old?.squawk === p.squawk ? (old.codeCount ?? 0) + 1 : 1) : 0;
      p.count = ++m.count; p.first = m.first;
      this.planes.set(p.hex, p); this.memory.set(p.hex, m);
      if (!m.path.length || p.t - m.path.at(-4) >= TRAIL) { m.path.push(p.t, round(p.lat, 4), round(p.lon, 4), p.ground ? 0 : p.alt); if (m.path.length > LENGTH * 4) m.path.splice(0, 4); }
      this.follow(() => this.movements.watch(p, m.sky, now), now);
    }
    for (const [hex, p] of this.planes) {
      if (now - p.t < GONE) continue;
      this.follow(() => this.movements.lost(p, this.memory.get(hex).sky), now);
      this.planes.delete(hex); this.memory.delete(hex);
    }
    const view = this.view(now);
    this.movements.prune(now);
    this.history.record(view, now);
    await this.recorder.record(view, now);
    await this.alerts.check(this, view, now);
    this.fresh();
  }
  /** Run something that may add take-offs and landings, and count any that it adds. */
  follow(act, now) { const n = this.movements.list.length; act(); for (const m of this.movements.list.slice(n)) this.history.movement(m, now); }
  fresh() { this.version++; this.bodies.clear(); }

  view(now = this.clock()) { return [...this.planes.values()].filter((p) => now - p.t < Math.max(FRESH, this.source.every * 1500)); }

  counts(now = this.clock()) {
    const all = this.view(now), up = all.filter((p) => !p.ground), kinds = Object.fromEntries(KINDS.map((k) => [k, 0]));
    for (const p of up) kinds[p.kind]++;
    const solid = up.filter((p) => p.count >= 3 && p.alt < 60_000), top = (f, ok = () => true) => solid.filter(ok).reduce((a, b) => (f(b) > (a ? f(a) : 0) ? b : a), null);
    const brief = (p) => p && { hex: p.hex, flight: p.flight, reg: p.reg, type: p.type, kind: p.kind, airline: airlineOf(p.flight), alt: p.alt, speed: round(p.speed), lat: p.lat, lon: p.lon };
    return { flying: up.length, ground: all.length - up.length, climbing: up.filter((p) => p.climb > 500).length, descending: up.filter((p) => p.climb < -500).length, kinds, highest: brief(top((p) => p.alt)), fastest: brief(top((p) => p.speed ?? 0, (p) => p.speed < 760)) };
  }

  airports(now = this.clock()) {
    const hour = new Map(this.movements.since(now - HOUR).map((r) => [r.icao, r])), today = this.history.day(now).airports;
    return Object.entries(today).map(([icao, [arr, dep]]) => ({ icao, name: airport(icao)?.name ?? icao, arr, dep, hour: hour.get(icao) ? hour.get(icao).arr + hour.get(icao).dep : 0 })).sort((a, b) => b.arr + b.dep - a.arr - a.dep);
  }

  credit() { const { name, link, terms } = this.source; return { name, link, terms }; }

  snapshot() {
    const now = this.clock(), ok = this.status_.aircraft.ok;
    return {
      time: now, updated: ok, sample: Boolean(this.sample), every: this.source.every, source: this.credit(), fields: FIELDS,
      planes: ok ? this.view(now).map((p) => [p.hex, p.flight, p.reg, p.type, p.kind, round(p.lat, 5), round(p.lon, 5), p.ground ? null : p.alt, round(p.speed), round(p.track), p.climb, isEmergency(p.squawk) ? p.squawk : null, round((now - p.t) / 1000, 1)]) : [],
      now: ok ? this.counts(now) : null, airports: this.airports(now).slice(0, 40), wind: this.windNow ?? null, alerts: this.alerts.view(),
      history: { hours: this.recorder.hours().length },
    };
  }

  /** The last few minutes of everyone's path, for a page that has just opened. */
  trails(now = this.clock()) {
    const out = {};
    for (const p of this.view(now)) if (!p.ground) { const path = this.memory.get(p.hex).path, pts = []; for (let i = Math.max(0, path.length - 48); i < path.length; i += 4) if (now - path[i] < 6 * MIN) pts.push(path[i], path[i + 1], path[i + 2]); out[p.hex] = pts; }
    return { time: now, trails: out };
  }

  /** Everything known about one aircraft in view. */
  async plane(hex) {
    const p = this.planes.get(hex);
    if (!p) return null;
    const route = await this.routes.find(p, this.clock()).catch(() => null), path = this.memory.get(hex)?.path ?? [], rows = [];
    for (let i = 0; i < path.length; i += 4) rows.push([path[i], path[i + 1], path[i + 2], path[i + 3]]);
    if (path.length && p.t > path.at(-4)) rows.push([p.t, round(p.lat, 4), round(p.lon, 4), p.ground ? 0 : p.alt]);
    return { hex, model: p.model, airline: airlineOf(p.flight), first: p.first, squawk: p.squawk, path: rows, route };
  }

  airportPage(icao) {
    const a = airport(icao), now = this.clock();
    if (!a) return null;
    const list = this.movements.list.filter((m) => m.icao === icao), hours = Array.from({ length: 24 }, (_, i) => { const t = (Math.floor(now / HOUR) - 23 + i) * HOUR, m = list.filter((x) => x.t >= t && x.t < t + HOUR); return [t, m.filter((x) => x.way === 'arr').length, m.filter((x) => x.way === 'dep').length]; });
    return { ...a, runways: undefined, hours, recent: list.sort((x, y) => y.t - x.t).slice(0, 12).map((m) => ({ ...m, airline: airlineOf(m.flight) })), today: this.history.day(now).airports[icao] ?? [0, 0] };
  }

  async area(outcode) {
    if (!this.areas.has(outcode)) { if (this.areas.size > 3500) this.areas.clear(); this.areas.set(outcode, await this.feeds.area(outcode)); }
    return this.areas.get(outcode);
  }

  dash() {
    const now = this.clock(), h = this.history, up = this.view(now).filter((p) => !p.ground), days = Object.entries(h.days).sort(([a], [b]) => a.localeCompare(b)), today = h.day(now);
    const heights = Array.from({ length: 23 }, (_, i) => [i * 2000, 0]);
    for (const p of up) heights[Math.min(22, Math.floor(p.alt / 2000))][1]++;
    const list = (o, n, name = (k) => k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ code: k, name: name(k), value: v })), best = h.best(now);
    const rows = [];
    for (const r of h.series) if (r[0] > now - 24 * HOUR && r[0] % (10 * MIN) === 0) rows.push(r);
    return {
      time: now, sample: Boolean(this.sample), updated: this.status_.aircraft.ok, source: this.credit(), kinds: KINDS, now: this.status_.aircraft.ok ? this.counts(now) : null, alerts: this.alerts.view(),
      day: rows, heights, heat: h.heat(now),
      today: { aircraft: today.aircraft, peak: today.peak, high: today.high, fast: today.fast, movements: today.hours.reduce((a, b) => a + b, 0), airlines: list(today.airlines, 12, (k) => AIRLINES[k] ?? k), types: list(today.types, 12), airports: this.airports(now).slice(0, 15) },
      hours: Array.from({ length: 24 }, (_, i) => { const t = (Math.floor(now / HOUR) - 23 + i) * HOUR, m = this.movements.list.filter((x) => x.t >= t && x.t < t + HOUR); return [t, m.filter((x) => x.way === 'arr').length, m.filter((x) => x.way === 'dep').length]; }),
      days: days.slice(-31).map(([d, x]) => ({ date: d, aircraft: x.aircraft, movements: x.hours.reduce((a, b) => a + b, 0), kinds: KINDS.map((k) => x.kinds[k] ?? 0), peak: x.peak })),
      records: { days: best.days, ...Object.fromEntries(['peak', 'high', 'fast'].map((k) => [k, [best[k], today[k]].filter(Boolean).reduce((a, b) => (!a || b.value > a.value ? b : a), null)])) },
    };
  }

  status() {
    const now = this.clock(), one = (name, label, source, late) => { const s = this.status_[name], age = s.ok && Math.round((now - s.ok) / 1000); return { name, label, source, status: !s.ok ? (s.error ? 'down' : 'starting') : age > late ? 'late' : 'ok', ageSeconds: age ?? null, error: s.error }; };
    return { feeds: [one('aircraft', 'Aircraft', this.source.name, Math.max(120, this.source.idle * 3)), one('wind', 'Wind at 34,000 ft', 'Open-Meteo', 3 * 3600)] };
  }
}
