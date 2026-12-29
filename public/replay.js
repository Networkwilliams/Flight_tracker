// Replay: plays back the pictures the server kept, one a minute, and fills in
// the movement between them.
import { mercX, mercY } from '/planes.js';

const $ = (id) => document.getElementById(id), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const say = (t, o) => new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/London', ...o });
const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const name = (t) => new Date(t).toISOString().slice(0, 13);
/** Midnight in London on a date, in ms. */
export function midnight(date) { const noon = Date.parse(`${date}T12:00Z`), h = Number(say(noon, { hour: '2-digit', hourCycle: 'h23' })); return noon - h * HOUR; }

export function setupReplay({ fleet, show, live, layout, changed }) {
  const slider = $('replay-slider'), input = $('replay-date'), cache = new Map();
  let hours = new Set(), start = 0, at = 0, playing = false, last = 0, drawn = 0, active = false;

  /** One hour of frames: [time, Map of hex to reading], fetched once. */
  function hour(t) {
    const key = name(t);
    if (!hours.has(key)) return null;
    if (!cache.has(key)) {
      const entry = { frames: null };
      cache.set(key, entry);
      if (cache.size > 6) cache.delete(cache.keys().next().value);
      fetch(`/api/replay/${key}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((d) => {
        entry.frames = d.frames.map(([time, f]) => {
          const m = new Map();
          for (let i = 0; i < f.length; i += 6) { const [hex, flight, type, reg, kind] = d.who[f[i]], lat = f[i + 1] / 1000, lon = f[i + 2] / 1000; m.set(hex, { hex, flight, type, reg, kind, lat, lon, x: mercX(lon), y: mercY(lat), alt: f[i + 3] < 0 ? null : f[i + 3] * 100, speed: f[i + 4], track: f[i + 5] }); }
          return [time, m];
        });
      }).catch(() => { entry.frames = []; });
    }
    return cache.get(key).frames;
  }
  const frame = (t) => { const list = hour(t); return list === null ? null : list.find((f) => f[0] === t)?.[1]; };
  const waiting = (t) => hours.has(name(t)) && hour(t) === null;

  function draw() {
    const m = Math.floor(at / MIN) * MIN, u = (at - m) / MIN;
    slider.value = (at - start) / MIN;
    $('replay-clock').textContent = say(at, { hour: '2-digit', minute: '2-digit' });
    slider.setAttribute('aria-valuetext', $('replay-clock').textContent);
    if (waiting(m) || waiting(m + MIN)) { $('replay-note').textContent = 'Loading…'; return false; }
    hour(at + 25 * MIN); // have the next hour ready
    const a = frame(m) ?? new Map(), b = frame(m + MIN) ?? new Map(), before = [5, 4, 3, 2, 1].map((k) => frame(m - k * MIN));
    const out = [];
    for (const hex of new Set([...a.keys(), ...b.keys()])) {
      const p = a.get(hex), q = b.get(hex);
      if (!p || !q) { if ((p && u < 0.5) || (q && u >= 0.5)) out.push({ ...(p ?? q), climb: 0, trail: [] }); continue; }
      const mix = (k) => p[k] + (q[k] - p[k]) * u, trail = [];
      for (const f of before) { const r = f?.get(hex); if (r && r.alt !== null) trail.push(0, r.x, r.y); }
      trail.push(0, p.x, p.y);
      let turn = q.track - p.track; if (turn > 180) turn -= 360; if (turn < -180) turn += 360;
      out.push({ ...q, flight: q.flight ?? p.flight, x: mix('x'), y: mix('y'), lat: mix('lat'), lon: mix('lon'), alt: p.alt === null || q.alt === null ? (u < 0.5 ? p.alt : q.alt) : mix('alt'), speed: mix('speed'), track: (p.track + turn * u + 360) % 360, climb: p.alt === null || q.alt === null ? 0 : q.alt - p.alt, trail });
    }
    fleet().past = out;
    $('replay-note').textContent = out.length ? '' : 'Nothing was recorded at this time.';
    if (Math.abs(performance.now() - drawn) > 300) { drawn = performance.now(); show(at, out); }
    return true;
  }
  /** Called on every frame of the map. */
  function tick(ms) {
    if (!active) return;
    const dt = Math.min(250, ms - last); last = ms;
    if (playing && draw()) { at += dt * +$('replay-speed').value; if (at >= Math.min(start + DAY - MIN, Date.now() - 2 * MIN)) play(false); } else if (!playing) draw();
  }
  function play(on) { playing = on; $('replay-play').textContent = on ? 'Pause' : 'Play'; }
  async function open(date = null, minute = null) {
    const list = await fetch('/api/replay').then((r) => r.json(), () => ({ hours: [] }));
    hours = new Set(list.hours); active = true;
    document.body.classList.add('replaying'); $('replay').hidden = false; $('replay-open').hidden = true; layout();
    if (!list.hours.length) { $('replay-note').textContent = 'Nothing has been recorded yet. Come back in a few minutes.'; return; }
    const first = Date.parse(`${list.hours[0]}:00Z`), final = Date.parse(`${list.hours.at(-1)}:00Z`) + HOUR;
    input.min = day(first); input.max = day(final - HOUR);
    const want = date && date >= input.min && date <= input.max ? date : null;
    input.value = want ?? day(Math.max(first, Date.now() - 2 * HOUR)); start = midnight(input.value);
    // Begin two hours ago, or at the first hour kept from the chosen day.
    at = minute !== null ? start + minute * MIN : want ? Math.max(first, start) : Math.max(first, Date.now() - 2 * HOUR);
    changed(); play(true); last = performance.now();
  }
  function close() { play(false); active = false; fleet().past = null; $('replay').hidden = true; $('replay-open').hidden = false; document.body.classList.remove('replaying'); layout(); changed(); live(); }
  $('replay-open').onclick = () => open();
  $('replay-close').onclick = close;
  $('replay-play').onclick = () => play(!playing);
  input.onchange = () => { if (input.value) open(input.value); };
  slider.oninput = () => { play(false); at = start + +slider.value * MIN; };
  return { tick, open, close, get active() { return active; } };
}
