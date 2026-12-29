// The long view: how many aircraft were flying every five minutes, and a
// summary of each day. Saved to one small file.
import { existsSync, readFileSync } from 'node:fs';
import { save } from './files.mjs';
import { KINDS, airlineCode } from './aircraft.mjs';
import { clock, hour, london } from './time.mjs';

const MIN = 60_000, DAY = 86_400_000, STEP = 5 * MIN;
const KEEP = 366, SERIES = 32 * DAY;
const add = (o, k, n = 1) => { if (k) o[k] = (o[k] ?? 0) + n; };
const blank = () => ({ aircraft: 0, kinds: {}, airlines: {}, types: {}, airports: {}, hours: Array(24).fill(0), peak: null, high: null, fast: null });

export class History {
  constructor({ file, log = console } = {}) {
    Object.assign(this, { file, log });
    this.series = []; this.days = {}; this.today = null; this.seen = { hex: new Set(), flight: new Set() };
    if (file && existsSync(file)) {
      try {
        const h = JSON.parse(readFileSync(file));
        this.series = h.series ?? []; this.days = h.days ?? {}; this.today = h.today ?? null;
        this.seen = { hex: new Set(h.seen?.hex), flight: new Set(h.seen?.flight) };
        this.movements = h.movements ?? [];
      } catch (err) { log.warn(`[history] starting afresh: ${err.message}`); }
    }
  }

  day(now) {
    const date = london(now);
    if (this.today !== date) {
      this.today = date; this.seen = { hex: new Set(), flight: new Set() };
      for (const d of Object.keys(this.days).sort().slice(0, -KEEP)) delete this.days[d];
    }
    return this.days[date] ??= blank();
  }

  /** planes: everything in view now. Each has `count`, the number of updates it has been seen in. */
  record(planes, now) {
    const d = this.day(now), up = planes.filter((p) => !p.ground), counts = KINDS.map((k) => up.filter((p) => p.kind === k).length);
    for (const p of planes) {
      if (p.count < 3) continue; // a single stray reading is often wrong
      if (!this.seen.hex.has(p.hex)) { this.seen.hex.add(p.hex); d.aircraft++; add(d.kinds, p.kind); if (p.type && ['airline', 'cargo'].includes(p.kind)) add(d.types, p.type); }
      const code = ['airline', 'cargo'].includes(p.kind) && airlineCode(p.flight);
      if (code && !this.seen.flight.has(p.flight)) { this.seen.flight.add(p.flight); add(d.airlines, code); }
      const about = { hex: p.hex, flight: p.flight, type: p.type, kind: p.kind, t: now };
      if (!p.ground && p.alt < 60_000 && p.alt > (d.high?.value ?? 0)) d.high = { value: p.alt, ...about };
      // Faster than this and it is nearly always a wrong reading.
      if (!p.ground && p.speed < 760 && p.speed > (d.fast?.value ?? 0)) d.fast = { value: Math.round(p.speed), ...about };
    }
    if (up.length > (d.peak?.value ?? 0)) d.peak = { value: up.length, t: now };
    const slot = Math.floor(now / STEP) * STEP, last = this.series.at(-1);
    if (last?.[0] === slot) this.series[this.series.length - 1] = [slot, ...counts]; else this.series.push([slot, ...counts]);
    const old = this.series.findIndex((r) => r[0] > now - SERIES);
    if (old > 0) this.series.splice(0, old);
  }

  movement(m, now) {
    const d = this.days[london(m.t)] ?? this.day(now), a = d.airports[m.icao] ??= [0, 0];
    a[m.way === 'arr' ? 0 : 1]++; d.hours[hour(m.t)]++;
  }

  /** The best of every finished day, and how many there are. */
  best(now) {
    const done = Object.entries(this.days).filter(([d]) => d !== london(now)), top = (f) => done.reduce((m, [, d]) => (f(d) && f(d).value > (m?.value ?? 0) ? f(d) : m), null);
    return { days: done.length, peak: top((d) => d.peak), high: top((d) => d.high), fast: top((d) => d.fast) };
  }

  async save(movements = []) {
    if (!this.file) return;
    try { await save(this.file, JSON.stringify({ series: this.series, days: this.days, today: this.today, seen: { hex: [...this.seen.hex], flight: [...this.seen.flight] }, movements })); }
    catch (err) { this.log.warn(`[history] could not save: ${err.message}`); }
  }

  /** The last month as [day, [48 half-hour averages]]. */
  heat(now) {
    const out = new Map();
    for (const [t, ...v] of this.series) {
      if (t < now - 31 * DAY) continue;
      const d = london(t), c = clock(t), k = Number(c.slice(0, 2)) * 2 + (Number(c.slice(3)) >= 30 ? 1 : 0), row = out.get(d) ?? Array.from({ length: 48 }, () => []);
      row[k].push(v.reduce((a, b) => a + b, 0)); out.set(d, row);
    }
    return [...out].map(([d, row]) => [d, row.map((x) => (x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : null))]);
  }
}
