// Where a flight is usually going, from adsbdb. It knows the usual route for a
// flight number, not today's plan, so anything that does not fit the aircraft's
// position is left out.
import { getJson } from './http.mjs';
import { airlineCode, km } from './aircraft.mjs';

const DAY = 86_400_000;
const place = (a) => ({ icao: a.icao_code, iata: a.iata_code, name: a.municipality || a.name, airport: a.name, country: a.country_name, lat: a.latitude, lon: a.longitude });

/** True when the aircraft is somewhere it could be on the way from one place to the other. */
export const fits = (route, p) => km(route.from, p) + km(p, route.to) <= km(route.from, route.to) * 1.2 + 120;

export class Routes {
  constructor({ get = getJson, gap = 1000, max = 5000 } = {}) { Object.assign(this, { get, gap, max }); this.known = new Map(); this.busy = Promise.resolve(); this.waiting = 0; this.hold = 0; }

  async ask(flight, now) {
    if (now < this.hold) return null;
    try {
      const r = (await this.get(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(flight)}`)).response?.flightroute;
      return r?.origin && r.destination ? { from: place(r.origin), to: place(r.destination) } : null;
    } catch (err) {
      if (err.status === 404) return null;
      this.hold = now + (err.wait ?? 5 * 60_000);
      throw err;
    }
  }

  /** { from, to } or null. Asks for one flight at a time, and never twice in a day. */
  async find(p, now = Date.now()) {
    if (!airlineCode(p.flight)) return null;
    let hit = this.known.get(p.flight);
    if (!hit || now - hit.at > DAY) {
      if (this.waiting > 20) return null;
      this.waiting++;
      const job = this.busy.then(() => this.ask(p.flight, now));
      hit = { at: now, route: job.catch(() => { this.known.delete(p.flight); return null; }) };
      this.known.set(p.flight, hit);
      this.busy = job.catch(() => {}).then(() => new Promise((r) => { setTimeout(r, this.gap).unref?.(); })).then(() => { this.waiting--; });
      if (this.known.size > this.max) this.known.delete(this.known.keys().next().value);
    }
    const route = await hit.route;
    return route && fits(route, p) ? route : null;
  }
}
