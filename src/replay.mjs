// Keeps one picture a minute so that past days can be played back. Each hour,
// counted in UTC, is one small compressed file.
import { existsSync, readdirSync } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { save } from './files.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NAME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3])$/;
export const hourName = (t) => new Date(t).toISOString().slice(0, 13);
const blank = (name) => ({ hour: name, who: [], frames: [] });

export class Recorder {
  constructor({ dir, days = 7, log = console } = {}) { Object.assign(this, { dir, days, log }); this.now = null; this.index = new Map(); }

  async open(name) {
    this.now = await this.read(name) ?? blank(name);
    this.index = new Map(this.now.who.map((w, i) => [w.join('|'), i]));
  }

  async read(name) {
    if (!this.dir) return null;
    try { return JSON.parse(gunzipSync(await readFile(join(this.dir, `${name}.json.gz`)))); } catch { return null; }
  }

  /** Add this moment, at most once a minute. */
  async record(planes, now) {
    const name = hourName(now), minute = Math.floor(now / MIN) * MIN;
    if (this.now?.hour !== name) { await this.flush(); await this.open(name); this.tidy(now); }
    if (this.now.frames.at(-1)?.[0] >= minute) return;
    const flat = [];
    for (const p of planes) {
      const who = [p.hex, p.flight, p.type, p.reg, p.kind], key = who.join('|');
      let i = this.index.get(key);
      if (i === undefined) { i = this.now.who.push(who) - 1; this.index.set(key, i); }
      // Position to about 100 m, height to 100 ft.
      flat.push(i, Math.round(p.lat * 1000), Math.round(p.lon * 1000), p.ground ? -1 : Math.round(p.alt / 100), Math.round(p.speed ?? 0), Math.round(p.track ?? 0));
    }
    this.now.frames.push([minute, flat]);
    if (this.now.frames.length % 5 === 0) await this.flush();
  }

  async flush() {
    if (!this.dir || !this.now?.frames.length) return;
    try { await save(join(this.dir, `${this.now.hour}.json.gz`), gzipSync(JSON.stringify(this.now))); } catch (err) { this.log.warn(`[replay] could not save: ${err.message}`); }
  }

  async tidy(now) {
    if (!this.dir || !existsSync(this.dir)) return;
    const oldest = hourName(now - this.days * DAY);
    for (const f of readdirSync(this.dir)) if (NAME.test(f.slice(0, 13)) && f.slice(0, 13) < oldest) await unlink(join(this.dir, f)).catch(() => {});
  }

  /** Hours that can be played, oldest first. */
  hours() {
    const kept = this.dir && existsSync(this.dir) ? readdirSync(this.dir).filter((f) => f.endsWith('.json.gz')).map((f) => f.slice(0, 13)).filter((f) => NAME.test(f)) : [];
    return [...new Set([...kept, ...(this.now?.frames.length ? [this.now.hour] : [])])].sort();
  }

  /** One hour, or null. The name is checked here because it comes from a visitor. */
  async hour(name) {
    if (!NAME.test(name)) return null;
    return this.now?.hour === name ? this.now : this.read(name);
  }
}
