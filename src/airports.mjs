// Works out take-offs and landings by watching height near each airport. Nobody
// publishes these openly, so they are estimates: receivers can miss aircraft
// close to the ground.
import { readFileSync } from 'node:fs';
import { km } from './aircraft.mjs';

const MIN = 60_000, HOUR = 60 * MIN;
export const AIRPORTS = JSON.parse(readFileSync(new URL('../data/airports.json', import.meta.url)));
const byCode = new Map(AIRPORTS.map((a) => [a.icao, a]));
export const airport = (icao) => byCode.get(icao) ?? null;

/** The closest airport within `reach` km. */
export function nearest(p, reach = 9, list = AIRPORTS) {
  let best = null, far = reach;
  for (const a of list) {
    if (Math.abs(a.lat - p.lat) > reach / 111 || Math.abs(a.lon - p.lon) > reach / 50) continue;
    const d = km(a, p);
    if (d < far) { far = d; best = a; }
  }
  return best;
}

const LANDING = 1300, LEAVING = 2000, HIGH = 2600; // feet above the airport
export class Movements {
  constructor(list = []) { this.list = list; }

  add(p, kind, a, t) { this.list.push({ t, icao: a.icao, way: kind, hex: p.hex, flight: p.flight, type: p.type, kind: p.kind }); }

  /** Call for each aircraft on each update. `s` is that aircraft's own memory between calls. */
  watch(p, s, now) {
    if (p.kind === 'heli' || p.kind === 'glider') return;
    const a = nearest(p), above = p.ground ? 0 : (p.true ?? p.alt) - (a?.ft ?? 0);
    if (!a || above > HIGH) {
      // Up and away: a take-off if it was on or near the ground here, and not just a missed landing.
      if (s.low && !s.down && now - s.low.t < 8 * MIN && (p.climb ?? 0) > 0) this.add(p, 'dep', s.low.a, s.low.t);
      s.low = null; s.down = null; s.high = now;
      return;
    }
    if (p.ground) {
      if (s.down) { this.add(p, 'arr', s.down.a, now); s.down = null; s.high = 0; }
      s.low = { a, t: now };
    } else if (above < LANDING && (p.climb ?? 0) < -150) {
      if (now - (s.high ?? 0) < 25 * MIN) s.down = { a, t: now };
    } else if (above < LEAVING && (p.climb ?? 0) > 250 && !s.down) s.low = { a, t: s.low?.t ?? now };
  }

  /** The aircraft has gone out of sight. If it was coming down at an airport, it landed. */
  lost(p, s) { if (s.down) this.add(p, 'arr', s.down.a, s.down.t); }

  prune(now) { this.list = this.list.filter((m) => m.t > now - 25 * HOUR); }

  /** Take-offs and landings per airport since a time, busiest first. */
  since(t) {
    const out = new Map();
    for (const m of this.list) {
      if (m.t < t) continue;
      const r = out.get(m.icao) ?? { icao: m.icao, arr: 0, dep: 0 };
      r[m.way]++; out.set(m.icao, r);
    }
    return [...out.values()].sort((a, b) => b.arr + b.dep - a.arr - a.dep);
  }
}
