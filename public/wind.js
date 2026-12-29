// Streaks that drift with the wind at cruising height, about 34,000 ft.
const TRAIL = 16;
export function createWind(map) {
  let field = null, streaks = [], last = 0;
  function read(points) {
    const lats = [...new Set(points.map((p) => p.lat))].sort((a, b) => a - b), lons = [...new Set(points.map((p) => p.lon))].sort((a, b) => a - b);
    field = { lats, lons, points, at: new Map(points.map((p) => { const a = ((p.from + 180) * Math.PI) / 180; return [`${p.lat},${p.lon}`, [Math.sin(a) * p.speed, Math.cos(a) * p.speed]]; })) };
  }
  /** Wind [east, north] in m/s between the four nearest forecast points. */
  function at(lon, lat) {
    const { lats, lons } = field, cell = (list, v) => { const k = Math.min(list.length - 2, Math.max(0, list.findIndex((x) => x > v) - 1)); return [k, Math.min(1, Math.max(0, (v - list[k]) / (list[k + 1] - list[k])))]; };
    const [i, u] = cell(lats, lat), [j, v] = cell(lons, lon), g = (a, b) => field.at.get(`${lats[a]},${lons[b]}`) ?? [0, 0], [p, q, r, s] = [g(i, j), g(i, j + 1), g(i + 1, j), g(i + 1, j + 1)];
    return [0, 1].map((k) => (p[k] * (1 - v) + q[k] * v) * (1 - u) + (r[k] * (1 - v) + s[k] * v) * u);
  }
  function draw(ctx, w, h, ms, still) {
    if (!field) return;
    if (still) return arrows(ctx);
    const want = Math.min(420, Math.round((w * h) / 3400)), dt = Math.min(0.06, (ms - last) / 1000); last = ms;
    while (streaks.length < want) streaks.push({ life: 0 });
    streaks.length = want;
    ctx.lineCap = 'round'; ctx.lineWidth = 1.1; ctx.strokeStyle = '#a9d8ea';
    const ink = [new Path2D(), new Path2D(), new Path2D()];
    for (const s of streaks) {
      if (s.life <= 0) {
        const p = [Math.random() * w, Math.random() * h], g = map.unproject(p);
        Object.assign(s, { trail: [p], life: 1.5 + Math.random() * 3, inside: g.lng > -14 && g.lng < 6 && g.lat > 47.5 && g.lat < 62.5 });
        if (s.inside) s.v = at(g.lng, g.lat);
      }
      s.life -= dt || 0.016;
      if (!s.inside) continue;
      const [x, y] = s.trail.at(-1);
      s.trail.push([x + s.v[0] * 1.1 * dt, y - s.v[1] * 1.1 * dt]);
      if (s.trail.length > TRAIL) s.trail.shift();
      for (let k = 1; k < s.trail.length; k++) { const path = ink[Math.floor(((k - 1) / TRAIL) * 3)]; path.moveTo(...s.trail[k - 1]); path.lineTo(...s.trail[k]); }
    }
    ink.forEach((path, k) => { ctx.globalAlpha = [0.1, 0.22, 0.42][k]; ctx.stroke(path); });
    ctx.globalAlpha = 1;
  }
  /** For people who prefer no motion: one still arrow per forecast point. */
  function arrows(ctx) {
    ctx.strokeStyle = '#9fc4d8'; ctx.lineWidth = 1.3; ctx.globalAlpha = 0.5;
    for (const q of field.points) {
      const p = map.project([q.lon, q.lat]), a = ((q.from + 180) * Math.PI) / 180, l = 5 + q.speed * 0.4, [dx, dy] = [Math.sin(a), -Math.cos(a)], [x, y] = [p.x + dx * l, p.y + dy * l];
      ctx.beginPath(); ctx.moveTo(p.x - dx * l, p.y - dy * l); ctx.lineTo(x, y);
      ctx.moveTo(x - dx * 7 - dy * 4, y - dy * 7 + dx * 4); ctx.lineTo(x, y); ctx.lineTo(x - dx * 7 + dy * 4, y - dy * 7 - dx * 4); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  return { read, draw, clear() { streaks = []; }, get ready() { return Boolean(field); } };
}
