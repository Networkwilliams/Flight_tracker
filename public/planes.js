// Draws every aircraft and its trail on a canvas over the map. Between updates
// each one keeps flying at its last known speed and direction, then eases onto
// its true position when the next report arrives.
import { sprites } from '/icons.js';
import { COLOUR } from '/words.js';
import { STEPS, step } from '/ramp.js';

const R = Math.PI / 180, TRAIL = 5.5 * 60_000;
export const mercX = (lon) => (lon + 180) / 360;
export const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * R) / 2)) / Math.PI) / 2;
const SIZE = { airline: 1, cargo: 1.06, jet: 0.86, light: 0.76, heli: 0.86, military: 1, glider: 0.84, other: 0.66 };

export async function createFleet(map) {
  const fleet = new Map(), hidden = new Set(), palette = [...Object.values(COLOUR), ...STEPS], sprite = await sprites([...new Set(palette)]);
  let byHeight = false, trails = true, every = 10, clockGap = 0, picked = null, extra = null, past = null;
  const now = () => Date.now() + clockGap;

  /** Where an aircraft is thought to be at time t: [lat, lon]. */
  function where(p, t) {
    const dt = Math.min(Math.max(60, every * 1.4), Math.max(0, (t - p.t) / 1000));
    let lat = p.lat, lon = p.lon;
    if (p.speed > 30 && p.track !== null && p.alt !== null) {
      const d = (p.speed * 0.514444 * dt) / 111_320; // degrees of latitude
      lat += Math.cos(p.track * R) * d; lon += (Math.sin(p.track * R) * d) / Math.cos(p.lat * R);
    }
    if (p.slip) { const k = Math.exp(-(t - p.slipAt) / 1400); if (k > 0.01) { lat += p.slip[0] * k; lon += p.slip[1] * k; } else p.slip = null; }
    return [lat, lon];
  }

  /** Take in a new set of positions from the server. */
  function update(snap) {
    const t = snap.time, F = snap.fields;
    clockGap = t - Date.now(); every = snap.every;
    const seen = new Set();
    for (const row of snap.planes) {
      const p = Object.fromEntries(F.map((k, i) => [k, row[i]])), old = fleet.get(p.hex);
      p.t = t - p.age * 1000; seen.add(p.hex);
      p.trail = old?.trail ?? [];
      if (old && p.t <= old.t + 200) continue;
      if (old) {
        const a = where(old, t), b = where(p, t), slip = [a[0] - b[0], a[1] - b[1]];
        if (Math.hypot(...slip) < 0.12) { p.slip = slip; p.slipAt = t; }
      }
      const last = p.trail.length ? p.trail[p.trail.length - 3] : 0;
      if (p.t - last > 8000) p.trail.push(p.t, mercX(p.lon), mercY(p.lat));
      while (p.trail.length && p.trail[0] < t - TRAIL) p.trail.splice(0, 3);
      fleet.set(p.hex, p);
    }
    for (const hex of fleet.keys()) if (!seen.has(hex)) fleet.delete(hex);
  }
  /** Fill in the paths flown before this page was opened. */
  function backfill({ trails: all }) {
    for (const [hex, pts] of Object.entries(all)) {
      const p = fleet.get(hex);
      if (!p) continue;
      const first = p.trail[0] ?? Infinity, add = [];
      for (let i = 0; i < pts.length; i += 3) if (pts[i] < first - 4000) add.push(pts[i], mercX(pts[i + 2]), mercY(pts[i + 1]));
      p.trail.unshift(...add);
    }
  }

  /** Everything to draw at this moment, live or from a past day. */
  function scene() {
    if (past) return past;
    const t = now(), out = [];
    for (const p of fleet.values()) { const [lat, lon] = where(p, t); p.nowLat = lat; p.nowLon = lon; p.x = mercX(lon); p.y = mercY(lat); out.push(p); }
    return out;
  }

  let drawn = [];
  /** Mercator to pixels. The map never turns or tilts, so two points settle it. */
  function lens() {
    const a = map.project([-10, 60]), b = map.project([5, 48]), x0 = mercX(-10), y0 = mercY(60), k = (b.x - a.x) / (mercX(5) - x0);
    return { k, ox: a.x - x0 * k, oy: a.y - y0 * k };
  }
  const tint = (p) => (byHeight ? STEPS[step(p.alt)] : COLOUR[p.kind]);

  function draw(ctx, w, h) {
    const L = lens(), z = map.getZoom(), list = scene().filter((p) => !hidden.has(p.kind) || p.hex === picked);
    const base = Math.min(40, 11.5 + Math.max(0, z - 4.7) * 4.6) * (w > 1700 ? 1.2 : 1);
    drawn = [];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (extra) paths(ctx, L);
    const ink = new Map();
    for (const p of list) {
      p.px = p.x * L.k + L.ox; p.py = p.y * L.k + L.oy;
      const near = p.px > -60 && p.py > -60 && p.px < w + 60 && p.py < h + 60;
      if (near) drawn.push(p);
      if (!trails || !near || p.alt === null || !p.trail?.length) continue;
      // Three strengths, oldest faintest, each colour drawn in one go.
      const colour = tint(p), n = p.trail.length / 3;
      let x = p.trail[1] * L.k + L.ox, y = p.trail[2] * L.k + L.oy;
      for (let i = 1; i <= n; i++) {
        const nx = i < n ? p.trail[i * 3 + 1] * L.k + L.ox : p.px, ny = i < n ? p.trail[i * 3 + 2] * L.k + L.oy : p.py, key = `${colour}|${Math.min(3, Math.floor((i / (n + 0.001)) * 4))}`;
        let path = ink.get(key);
        if (!path) ink.set(key, path = new Path2D());
        path.moveTo(x, y); path.lineTo(nx, ny); x = nx; y = ny;
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    const fat = Math.min(2.6, 1.1 + Math.max(0, z - 5) * 0.3);
    for (const [key, path] of ink) {
      const [colour, age] = key.split('|');
      ctx.strokeStyle = colour; ctx.lineWidth = fat * (0.7 + age * 0.14); ctx.globalAlpha = [0.16, 0.32, 0.55, 0.85][age];
      ctx.stroke(path);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // Higher aircraft are drawn last, so they sit on top as they do in the sky.
    drawn.sort((a, b) => (a.alt ?? -1) - (b.alt ?? -1));
    for (const p of drawn) {
      if (p.alt === null) { if (z > 8.5) { ctx.fillStyle = tint(p); ctx.globalAlpha = 0.75; ctx.beginPath(); ctx.arc(p.px, p.py, 2.6, 0, 7); ctx.fill(); ctx.globalAlpha = 1; } continue; }
      const s = base * SIZE[p.kind] * 1.5;
      ctx.save(); ctx.translate(p.px, p.py);
      if (p.squawk) { const beat = (Date.now() % 1400) / 1400; ctx.strokeStyle = '#ff5a52'; ctx.lineWidth = 2; ctx.globalAlpha = 1 - beat; ctx.beginPath(); ctx.arc(0, 0, 9 + beat * 24, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      if (p.hex === picked) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(0, 0, s * 0.46, 0, 7); ctx.stroke(); }
      ctx.rotate((p.track ?? 0) * R);
      ctx.drawImage(sprite(p.kind, tint(p)), -s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }
  /** The chosen aircraft's whole path, and the straight line on to where it is going. */
  function paths(ctx, L) {
    const p = fleet.get(picked);
    if (!p || past) return;
    const at = ([lat, lon]) => [mercX(lon) * L.k + L.ox, mercY(lat) * L.k + L.oy];
    ctx.strokeStyle = '#e8f4fa'; ctx.lineWidth = 1.8; ctx.globalAlpha = 0.75; ctx.beginPath();
    for (const r of extra.path) ctx.lineTo(...at([r[1], r[2]]));
    if (p.nowLat) ctx.lineTo(...at([p.nowLat, p.nowLon]));
    ctx.stroke();
    if (extra.route && p.nowLat) {
      ctx.setLineDash([3, 7]); ctx.globalAlpha = 0.5; ctx.beginPath();
      for (const q of arc([p.nowLat, p.nowLon], [extra.route.to.lat, extra.route.to.lon])) ctx.lineTo(...at(q));
      ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }
  return {
    update, backfill, draw,
    get size() { return fleet.size; },
    get(hex) { return past ? past.find((p) => p.hex === hex) : fleet.get(hex); },
    all: () => (past ?? [...fleet.values()]),
    /** The aircraft nearest a point on the screen. */
    at(x, y, reach = 17) { let best = null, far = reach; for (const p of drawn) { if (p.alt === null && map.getZoom() <= 8.5) continue; const d = Math.hypot(p.px - x, p.py - y); if (d < far) { far = d; best = p; } } return best; },
    spot: (p) => (past ? [p.lon, p.lat] : (() => { const [lat, lon] = where(p, now()); return [lon, lat]; })()),
    /** Where it should be in `s` seconds. */
    ahead: (p, s) => { const d = ((p.speed ?? 0) * 0.514444 * s) / 111_320, [lat, lon] = where(p, now()); return [lon + (Math.sin((p.track ?? 0) * R) * d) / Math.cos(lat * R), lat + Math.cos((p.track ?? 0) * R) * d]; },
    pick(hex, detail = null) { picked = hex; extra = detail; }, get picked() { return picked; },
    set past(list) { past = list; }, get past() { return past; },
    set byHeight(v) { byHeight = v; }, set trails(v) { trails = v; }, hidden,
  };
}
/** Points along the shortest way round the globe. */
function arc([la, lo], [lb, lp], n = 32) {
  const v = (a, b) => [Math.cos(a * R) * Math.cos(b * R), Math.cos(a * R) * Math.sin(b * R), Math.sin(a * R)], p = v(la, lo), q = v(lb, lp), d = Math.acos(Math.min(1, p.reduce((s, x, i) => s + x * q[i], 0)));
  if (d < 1e-6) return [];
  return Array.from({ length: n + 1 }, (_, i) => { const f = i / n, a = Math.sin((1 - f) * d) / Math.sin(d), b = Math.sin(f * d) / Math.sin(d), [x, y, z] = p.map((c, k) => a * c + b * q[k]); return [Math.atan2(z, Math.hypot(x, y)) / R, Math.atan2(y, x) / R]; });
}
