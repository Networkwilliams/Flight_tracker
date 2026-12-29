// Raises an alert when something unusual happens: an emergency code, a record,
// or a low or military aircraft near one chosen place. Alerts are kept on disk
// and can go to a phone.
import { existsSync, readFileSync } from 'node:fs';
import { save } from './files.mjs';
import { airlineOf, km } from './aircraft.mjs';
import { clock } from './time.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const ALERTS = ['emergency', 'record', 'area'];
const CODES = {
  7700: ['Emergency code 7700', 'is sending the general emergency code'],
  7600: ['Radio failure code 7600', 'is sending the code for a failed radio'],
  7500: ['Code 7500', 'is sending the code for unlawful interference'],
};
export const isEmergency = (code) => Object.hasOwn(CODES, code ?? '');
const ENOUGH = 7; // days of history before a record means anything
export const nameOf = (p) => [airlineOf(p.flight), p.flight ?? p.reg ?? 'An aircraft with no callsign'].filter(Boolean).join(' ');

export class Alerts {
  /** send(alert) pushes to a phone; area is an outcode such as BS1; push limits which kinds are sent. */
  constructor({ file, send = null, area = null, push = ALERTS, log = console } = {}) {
    Object.assign(this, { file, send, area, push, log });
    this.list = []; this.seen = {};
    if (file && existsSync(file)) {
      try { const s = JSON.parse(readFileSync(file)); this.list = s.list ?? []; this.seen = s.seen ?? {}; } catch (err) { log.warn(`[alerts] starting afresh: ${err.message}`); }
    }
  }

  raise(alert, now) {
    const i = this.list.findIndex((a) => a.id === alert.id), old = this.list[i];
    if (old) this.list[i] = { ...old, ...alert, issued: old.issued };
    else this.list.unshift({ level: 'info', at: now, ...alert, issued: now, sent: !this.send || !this.push.includes(alert.kind) });
    this.changed = true;
  }
  /** True unless this key came up within `gap`. */
  first(key, now, gap) { const old = this.seen[key]; this.seen[key] = now; return old === undefined || now - old > gap; }

  emergencies(planes, now) {
    for (const p of planes) {
      // Codes are dialled by hand and pass through others on the way, so wait for a second reading.
      if (!isEmergency(p.squawk) || p.ground || (p.codeCount ?? 0) < 2 || !this.first(`code-${p.hex}-${p.squawk}`, now, 6 * HOUR)) continue;
      const [title, what] = CODES[p.squawk];
      this.raise({ id: `code-${p.hex}-${now}`, kind: 'emergency', level: 'serious', hex: p.hex, title: `${title}: ${nameOf(p)}`, text: `${nameOf(p)}${p.model ? `, a ${p.model},` : ''} ${what}, at ${p.alt.toLocaleString('en-GB')} ft at ${clock(now)}. Codes are sometimes set by mistake, so this may not be a real emergency.` }, now);
    }
  }

  records(history, now) {
    const best = history.best(now), today = history.day(now);
    if (best.days < ENOUGH) return;
    if (best.peak && today.peak?.value > best.peak.value) {
      const id = `record-peak-${history.today}`, title = `Busiest sky so far: ${today.peak.value.toLocaleString('en-GB')} aircraft`;
      if (this.list.find((a) => a.id === id)?.title !== title) this.raise({ id, kind: 'record', at: today.peak.t, title, text: `At ${clock(today.peak.t)}, the most in the air at once since this map began recording ${best.days} days ago. The last best was ${best.peak.value.toLocaleString('en-GB')}.` }, now);
    }
  }

  async nearby(store, planes, now) {
    if (!this.area) return;
    try { this.home ??= await store.area(this.area); } catch (err) { if (!this.warned) this.log.warn(`[alerts] cannot find ALERT_AREA ${this.area}: ${err.message}`); this.warned = true; return; }
    for (const p of planes) {
      if (p.ground) continue;
      const far = km(this.home, p), military = p.kind === 'military' && far < 15, heli = p.kind === 'heli' && far < 4 && p.alt < 1500;
      if ((!military && !heli) || !this.first(`near-${p.hex}`, now, 3 * HOUR)) continue;
      this.raise({ id: `near-${p.hex}-${now}`, kind: 'area', level: 'info', hex: p.hex, title: `${military ? 'Military aircraft' : 'Low helicopter'} near ${this.area}`, text: `${nameOf(p)}${p.model ? `, a ${p.model}` : ''}, about ${Math.max(1, Math.round(far))} km away at ${p.alt.toLocaleString('en-GB')} ft.` }, now);
    }
  }

  async check(store, planes, now = Date.now()) {
    this.changed = false;
    for (const part of [() => this.emergencies(planes, now), () => this.records(store.history, now), () => this.nearby(store, planes, now)]) {
      try { await part(); } catch (err) { this.log.warn(`[alerts] ${err.message}`); }
    }
    for (const a of this.list.filter((x) => !x.sent)) {
      // Give up after half an hour: by then the aircraft has gone.
      if (now - a.issued > 30 * MIN) { a.sent = true; this.changed = true; continue; }
      try { await this.send(a); a.sent = true; this.changed = true; } catch (err) { this.log.warn(`[alerts] could not reach your phone: ${err.message}`); break; }
    }
    if (!this.changed) return;
    this.list = this.list.slice(0, 100);
    for (const [k, t] of Object.entries(this.seen)) if (t < now - 2 * DAY) delete this.seen[k];
    if (this.file) await save(this.file, JSON.stringify({ list: this.list, seen: this.seen })).catch((err) => this.log.warn(`[alerts] could not save: ${err.message}`));
  }

  /** What the pages need. Alerts about your area go to your phone only, because anyone may be looking at the page. */
  view() { return { list: this.list.filter((a) => a.kind !== 'area').slice(0, 20).map(({ sent, ...a }) => a) }; }
}

/** Sends alerts to a phone through ntfy (ntfy.sh or your own server). */
export function ntfy(address, { token, site, fetchImpl = fetch } = {}) {
  const url = new URL(address), topic = url.pathname.replace(/^\/+|\/+$/g, '');
  if (!/^[\w-]{1,64}$/.test(topic)) throw new Error('NTFY_URL should look like https://ntfy.sh/your-topic-name');
  return async (a) => {
    const click = site && (a.hex ? `${site}/?plane=${a.hex}` : site);
    const res = await fetchImpl(`${url.origin}/`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ topic, title: a.title, message: a.text, tags: [{ emergency: 'rotating_light', record: 'trophy', area: 'eyes' }[a.kind] ?? 'airplane'], priority: { info: 2, serious: 4 }[a.level] ?? 3, ...(click ? { click } : {}) }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url.host}`);
  };
}

/** Settings from environment variables. */
export function alertSettings(env, log = console) {
  const out = { log };
  if (env.NTFY_URL) out.send = ntfy(env.NTFY_URL, { token: env.NTFY_TOKEN, site: env.PUBLIC_URL?.replace(/\/+$/, '') });
  if (env.ALERT_AREA) {
    const code = env.ALERT_AREA.trim().toUpperCase().replace(/\s*\d[A-Z]{2}$/, '');
    if (/^[A-Z]{1,2}\d[A-Z\d]?$/.test(code)) out.area = code; else log.warn('[alerts] ALERT_AREA should be the first half of a postcode, like BS1');
  }
  if (env.ALERTS) {
    const want = env.ALERTS.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), odd = want.filter((x) => !ALERTS.includes(x));
    if (odd.length) log.warn(`[alerts] unknown in ALERTS: ${odd.join(', ')}. Choose from ${ALERTS.join(', ')}`);
    out.push = want.filter((x) => ALERTS.includes(x));
  }
  return out;
}
