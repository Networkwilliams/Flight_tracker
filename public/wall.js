// Wall display and live stream: the map in the middle, a slow tour of readings
// and charts on the left, and today's figures always in view.
import { bars, clock, columns, dayName, esc, heat, sideways, stacked } from '/charts.js';
import { icon } from '/icons.js';
import { STEPS, busy, step as level } from '/ramp.js';
import { COLOUR, KINDS, compass, feet, mph, n0, typeName } from '/words.js';

const $ = (id) => document.getElementById(id);
const SCENE = 16_000, HOUR = 3_600_000;
const pct = (x) => `${Math.round(x * 100)}%`;
const noon = (d) => Date.parse(`${d}T12:00Z`);
const sum = (l) => l.reduce((a, b) => a + b, 0);
const ISLES = [[-9.6, 50.2], [1.6, 58.9]];

export function startWall({ map, fleet, snap, area, stream, layer }) {
  document.body.classList.add('wall');
  $('wall').hidden = false;
  $('wall').style.setProperty('--scene', `${SCENE}ms`);
  layer('detail', false);
  const upright = () => innerHeight > innerWidth;
  let u = 1, dash = null, step = -1, timer, turn = 0, facts = '', star = null;
  const starred = [];

  function measure() {
    u = upright() ? Math.min(innerWidth / 1080, innerHeight / 1920) : Math.min(innerWidth / 1920, innerHeight / 1080);
    $('wall').style.setProperty('--u', `${u}px`);
    map.setPadding(upright() ? { left: 0, right: 0, top: 210 * u, bottom: innerHeight - 1000 * u } : { left: 730 * u, right: 480 * u, top: 110 * u, bottom: 118 * u });
  }

  /* ---------- pieces a scene can use ---------- */
  const say = (kicker, title) => { $('wall-kicker').textContent = kicker; $('wall-title').textContent = title; };
  const big = (colour, v, sub) => { $('wall-card').innerHTML = `<p class="wall-big${v.length > 5 ? ' long' : ''}" style="color:${colour}">${esc(v)}</p><p>${esc(sub)}</p>`; };
  /** Charts are drawn small and enlarged, so their text can be read from across a room or on a phone. */
  function plot(h, draw, under = '') {
    $('wall-card').innerHTML = `<div class="plot"><div class="chart"></div></div>${under ? `<p class="under">${esc(under)}</p>` : ''}`;
    const box = $('wall-card').firstChild, el = box.firstChild, k = u * (upright() ? 1.72 : 1.55), room = box.clientWidth - 36 * u;
    el.style.width = `${room / k}px`;
    draw(el, h);
    el.style.transform = `scale(${k})`;
    box.style.height = `${h * k + 34 * u}px`;
  }
  const tiles = (list) => { $('wall-card').innerHTML = `<div class="wall-tiles">${list.filter(Boolean).map(([name, v, sub, colour, kind]) => `<div style="--c:${colour ?? 'var(--accent)'}"><span>${kind ? icon(kind) : ''}${esc(name)}</span><b>${esc(v)}</b><span>${esc(sub ?? '')}</span></div>`).join('')}</div>`; };
  /** Every scene starts from the plain map: all kinds, no wind, nothing picked out. */
  const plain = ({ height = false, wind = false, only = null } = {}) => { layer('height', height); layer('wind', wind); fleet.pick(null); fleet.hidden.clear(); if (only) for (const k of Object.keys(KINDS)) if (!only.includes(k)) fleet.hidden.add(k); };
  const isles = (o) => { plain(o); map.fitBounds(ISLES, { duration: 6000, essential: true }); };
  const go = (center, zoom, o) => { plain(o); map.flyTo({ center, zoom: zoom + 0.15 + Math.log2(Math.max(0.35, u)), duration: 7000, essential: true }); };
  const flat = { read: () => '' };

  /* ---------- one flight at a time ---------- */
  /** Look up an airliner whose route is known, ready for the next time its scene comes round. */
  async function findStar() {
    const inside = (p) => p.lat > 50.4 && p.lat < 58 && p.lon > -7 && p.lon < 1.2, list = fleet.all().filter((p) => p.kind === 'airline' && p.alt > 12_000 && p.flight && inside(p) && !starred.includes(p.hex)).sort(() => Math.random() - 0.5).slice(0, 4);
    for (const p of list) {
      const d = await fetch(`/api/plane/${p.hex}`).then((r) => (r.ok ? r.json() : null), () => null);
      if (d?.route) { star = { hex: p.hex, d }; return; }
    }
  }
  function flight() {
    const p = star && fleet.get(star.hex), { d } = star ?? {};
    star = null; setTimeout(findStar, 20_000);
    if (!p || p.alt === null) return false;
    starred.push(p.hex); if (starred.length > 40) starred.shift();
    go(fleet.ahead(p, 12), 7.1); fleet.pick(p.hex, d);
    say(`${d.airline ?? 'Airliner'} ${p.flight}`, `${d.route.from.name} to ${d.route.to.name}`);
    tiles([['Height', feet(p.alt), p.climb > 400 ? 'Climbing' : p.climb < -400 ? 'Coming down' : 'Level', COLOUR.airline], ['Speed', mph(p.speed), `Heading ${compass(p.track)}`, COLOUR.airline]]);
    $('wall-card').insertAdjacentHTML('beforeend', `<p class="under">${esc(typeName(p.type, d.model))}. The route is the usual one for this flight number.</p>`);
    return true;
  }
  function airport(icao, zoom) {
    const a = snap().airports.find((x) => x.icao === icao), at = snap().places?.get(icao);
    if (!a || !at || a.arr + a.dep < 5) return false;
    go([at.lon, at.lat], zoom); say('Today so far', `${a.name} has handled`);
    big('#8fd0e6', n0(a.arr + a.dep), `landings and take-offs, ${n0(a.hour)} of them in the last hour`);
    return true;
  }

  /* ---------- the tour ---------- */
  // Each scene moves the map, then says one thing. A scene with nothing to say is skipped.
  const scenes = [
    (s) => { isles(); say('Right now', 'In the sky around Britain and Ireland'); big(COLOUR.airline, n0(s.now.flying), `aircraft. ${n0(s.now.climbing)} are climbing and ${n0(s.now.descending)} are coming down`); return true; },
    (s) => { const a = s.alerts?.list.find((x) => Date.now() - x.issued < HOUR); if (!a) return false; isles(); say('Alert', a.title); $('wall-card').innerHTML = `<p>${esc(a.text)}</p>`; return true; },
    flight,
    () => airport('EGLL', 8.6),
    () => { if (!(dash?.day.length > 20)) return false; const K = dash.kinds.filter((k, i) => dash.day.some((r) => r[i + 1] > 4)), ix = K.map((k) => dash.kinds.indexOf(k)), rows = dash.day.map((r) => [r[0], ...ix.map((i) => r[i + 1])]), top = rows.reduce((a, b) => (sum(b.slice(1)) > sum(a.slice(1)) ? b : a)); isles(); say('Last 24 hours', `The sky was busiest at ${clock(top[0])}`); plot(262, (el, h) => stacked(el, { ...flat, rows, h, colours: K.map((k) => COLOUR[k]), ends: K.map((k) => KINDS[k]), fmt: n0, label: 'Last 24 hours' }), `${n0(sum(top.slice(1)))} aircraft were in the air at once.`); return true; },
    (s) => { if (!s.wind) return false; const w = s.wind.points.filter((p) => p.lat > 49 && p.lat < 60).reduce((a, b) => (b.speed > a.speed ? b : a)); isles({ wind: true }); say('Right now', 'The wind at 34,000 ft reaches'); big('#a9d8ea', `${n0(w.speed * 2.23694)} mph`, `from the ${compass(w.from)}. Flights with it behind them arrive early`); return true; },
    () => { const l = dash?.today.airports.slice(0, 8); if (!(l?.length > 3)) return false; isles(); say('Today so far', `${l[0].name} is the busiest airport`); plot(l.length * 28 + 6, (el) => sideways(el, { ...flat, row: 28, max: l[0].arr + l[0].dep, items: l.map((a) => ({ name: a.name, value: a.arr + a.dep, text: n0(a.arr + a.dep), colour: '#8fd0e6' })), label: 'Busiest airports' }), 'Landings and take-offs since midnight, estimated.'); return true; },
    flight,
    () => { const l = fleet.all().filter((p) => p.alt > 28_000 && p.lon < -5 && p.track !== null), west = l.filter((p) => p.track > 225 && p.track < 335).length, east = l.filter((p) => p.track > 45 && p.track < 150).length; if (west + east < 8) return false; go([-8.6, 53.6], 5.9, { only: ['airline', 'cargo', 'jet', 'military'] }); say('Right now', 'Crossing to and from the Atlantic'); tiles([['Heading west', n0(west), 'towards America', COLOUR.airline, 'airline'], ['Heading east', n0(east), 'towards Europe', COLOUR.airline, 'airline']]); return true; },
    () => { const l = dash?.today.airlines.slice(0, 8); if (!(l?.length > 3)) return false; isles({ only: ['airline', 'cargo'] }); say('Today so far', `${l[0].name} has the most flights`); plot(l.length * 28 + 6, (el) => sideways(el, { ...flat, row: 28, max: l[0].value, items: l.map((a) => ({ ...a, text: n0(a.value), colour: COLOUR.airline })), label: 'Airlines' }), 'Flights seen since midnight, including those passing over.'); return true; },
    () => { if (!dash?.now?.flying) return false; const top = dash.heights.reduce((a, b) => (b[1] > a[1] ? b : a)); isles({ height: true }); say('Right now', `Most are flying near ${n0(top[0] + 1000)} ft`); plot(240, (el, h) => bars(el, { ...flat, h, fmt: n0, items: dash.heights.map(([ft, v], i) => ({ value: v, colour: STEPS[level(ft)], tick: i % 5 === 0 ? (ft ? `${ft / 1000}k` : '0') : '' })), label: 'Heights' }), 'Aircraft at each height, in thousands of feet. The map uses the same colours.'); return true; },
    () => airport('EGCC', 8.5),
    (s) => { if (s.now.kinds.heli < 3) return false; go([-2.4, 53], 6, { only: ['heli'] }); say('Right now', 'Helicopters in the air'); big(COLOUR.heli, n0(s.now.kinds.heli), 'on rescue, police, offshore and private flights'); return true; },
    flight,
    () => { const l = dash?.today.types.slice(0, 8).map((x) => ({ ...x, name: typeName(x.code) })); if (!(l?.length > 3)) return false; isles({ only: ['airline', 'cargo'] }); say('Today so far', `The ${l[0].name} is the most common airliner`); plot(l.length * 28 + 6, (el) => sideways(el, { ...flat, row: 28, max: l[0].value, items: l.map((a) => ({ ...a, text: n0(a.value), colour: COLOUR.jet })), label: 'Types' })); return true; },
    () => airport('EIDW', 8.4),
    () => { const w = dash?.days.slice(0, -1).slice(-7); if (!(w?.length === 7)) return false; const K = dash.kinds, top = w.reduce((a, b) => (b.aircraft > a.aircraft ? b : a)); isles(); say('Last 7 days', `${dayName(noon(top.date), { weekday: 'long' })} was the busiest, with ${n0(top.aircraft)} aircraft`); plot(262, (el, h) => columns(el, { h, gap: 8, fmt: n0, colours: K.map((k) => COLOUR[k]), ends: K.map((k) => KINDS[k]), rows: w.map((x) => [dayName(noon(x.date), { weekday: 'short' }), ...x.kinds]), label: 'Last 7 days' }), 'Different aircraft seen each day.'); return true; },
    (s) => { if (s.now.kinds.cargo < 3) return false; isles({ only: ['cargo'] }); say('Right now', 'Cargo flights in the air'); big(COLOUR.cargo, n0(s.now.kinds.cargo), 'carrying parcels and freight, most of them overnight'); return true; },
    () => { const h = dash?.heat; if (!(h?.length > 6)) return false; const max = Math.max(1, ...h.flatMap((r) => r[1].map((v) => v ?? 0))); isles(); say(`Last ${h.length > 29 ? 'month' : `${h.length} days`}`, 'How full the sky is, hour by hour'); plot(250, (el, hh) => heat(el, { ...flat, h: hh, rows: h, colour: (v) => busy(v / max), label: 'A month of half hours' }), 'One column a day, midnight at the top. Brighter is busier.'); return true; },
    () => airport('EGPH', 8.3),
    () => { const a = area(); if (!a || stream) return false; const n = fleet.all().filter((p) => p.alt !== null && Math.hypot((p.lon - a.lon) * 0.62, p.lat - a.lat) < 0.45).length; go([a.lon, a.lat], 8); say('Over your area', a.name); big(COLOUR.airline, n0(n), `aircraft within 30 miles`); return true; },
  ];
  function show(by) {
    const s = snap();
    if (!s?.now) return false;
    for (let k = 0; k < scenes.length; k++) { step = (step + by + scenes.length) % scenes.length; if (scenes[step](s)) return true; by ||= 1; }
    return false;
  }
  const restart = (el, name) => { el.classList.remove(name); void el.offsetWidth; el.classList.add(name); };
  function next(by = 1) {
    clearTimeout(timer);
    const shown = show(by);
    if (shown) { restart($('wall-scene'), 'in'); restart($('wall-time'), 'run'); period(turn++ % 4 < 2); }
    timer = setTimeout(next, shown ? SCENE : 2000);
  }

  /* ---------- always in view ---------- */
  function bar() {
    const s = snap(), t = Date.now(), cell = (k, v) => (v ? `<div><span>${k}</span><b>${v}</b></div>` : '');
    $('wall-clock').innerHTML = `<b>${clock(t)}</b><span>${dayName(t, { weekday: 'long', day: 'numeric', month: 'long' })}</span>`;
    if (!s) return;
    // Never claim to be live when positions have stopped arriving.
    const late = !s.now || t - s.updated > Math.max(150, s.every * 3) * 1000, live = $('wall-live');
    live.textContent = s.sample ? 'Sample data' : late ? 'Delayed' : 'Live'; live.classList.toggle('late', late || Boolean(s.sample));
    if (!s.now) return;
    // Only airline flights are picked out here, never private ones.
    const l = fleet.all().filter((p) => ['airline', 'cargo'].includes(p.kind) && p.alt !== null && p.alt < 50_000 && p.speed < 760), top = (f) => l.reduce((a, b) => (f(b) > (a ? f(a) : 0) ? b : a), null), hi = top((p) => p.alt), quick = top((p) => p.speed);
    $('wall-now').innerHTML = cell('In the air', n0(s.now.flying)) + cell('Highest airliner', hi && feet(hi.alt)) + cell('Fastest airliner', quick && mph(quick.speed)) + cell('Seen today', dash && n0(dash.today.aircraft));
  }
  function mix() {
    const s = snap();
    if (!s?.now) return;
    const r = Object.entries(s.now.kinds).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]), t = sum(r.map((x) => x[1])) || 1;
    $('wall-mix').innerHTML = `<h3>In the air now <span>${clock(s.updated)}</span></h3><ul>${r.map(([k, v]) => `<li style="--c:${COLOUR[k]};--w:${(v / r[0][1]) * 92}%"><span>${icon(k)}${KINDS[k]}</span><i></i><b>${n0(v)}</b><em>${v / t < 0.005 ? '<1%' : pct(v / t)}</em></li>`).join('')}</ul>`;
  }
  /** Turns between today's totals and the busiest airports. */
  function period(totals) {
    const t = dash?.today, line = (k, v) => (v ? `<li><span>${esc(k)}</span><b>${v}</b></li>` : '');
    $('wall-period').hidden = !t;
    if (!t) return;
    $('wall-period').innerHTML = totals || t.airports.length < 4
      ? `<h3>Today so far <span>since midnight</span></h3><ul>${line('Aircraft seen', n0(t.aircraft))}${line('Landings and take-offs', n0(t.movements))}${t.peak ? line(`Most at once, ${clock(t.peak.t)}`, n0(t.peak.value)) : ''}${line('Busiest airport', t.airports[0] && esc(t.airports[0].name))}${line('Most flights', t.airlines[0] && esc(t.airlines[0].name))}</ul><p>Landings and take-offs are estimates.</p>`
      : `<h3>Busiest airports <span>last hour</span></h3><ul>${[...snap().airports].sort((a, b) => b.hour - a.hour).slice(0, 5).map((a) => line(a.name, n0(a.hour))).join('')}</ul><p>Landings and take-offs, estimated.</p>`;
    restart($('wall-period'), 'in');
  }
  /** A line of facts along the bottom. Changed only when the words change, so it does not jump. */
  function ticker() {
    const s = snap(), out = [], t = dash?.today, r = dash?.records, add = (k, v) => out.push(`<span><b>${esc(k)}</b>${esc(v)}</span>`);
    for (const a of (s?.alerts?.list ?? []).filter((x) => Date.now() - x.issued < 6 * HOUR).slice(0, 2)) add('Alert', `${a.title}. ${a.text}`);
    if (t) {
      if (t.peak) add('Today', `Most aircraft in the air at once: ${n0(t.peak.value)} at ${clock(t.peak.t)}`);
      for (const a of t.airports.slice(0, 5)) add(a.name, `${n0(Math.floor((a.arr + a.dep) / 10) * 10)} or more landings and take-offs today`);
      if (t.types[0]) add('Today', `The most common airliner is the ${typeName(t.types[0].code)}`);
    }
    const y = dash?.days.at(-2);
    if (y) add('Yesterday', `${n0(y.aircraft)} aircraft passed through, with ${n0(y.movements)} landings and take-offs`);
    if (r?.days > 1 && r.peak) add('Record', `${n0(r.peak.value)} aircraft at once, at ${clock(r.peak.t)} on ${dayName(r.peak.t, { day: 'numeric', month: 'long' })}`);
    const html = out.join('');
    if (!html || html === facts) return;
    facts = html;
    const p = $('wall-ticker').firstElementChild;
    p.innerHTML = html + html; // twice over, so it can loop without a gap
    $('wall-ticker').style.setProperty('--ticker', `${Math.max(30, p.scrollWidth / 2 / (75 * u))}s`);
  }
  const get = async () => {
    try { const r = await fetch('/api/dash'); if (r.ok) dash = await r.json(); } catch { /* keep the last one */ }
    mix(); ticker();
    setTimeout(get, dash?.now ? 60_000 : 8000);
  };

  // Keep the screen awake, where the browser allows it.
  const awake = () => navigator.wakeLock?.request('screen').catch(() => {});
  awake(); document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });
  $('wall-full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
  let idle, settle;
  const stir = () => { document.body.classList.add('stirred'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.remove('stirred'), 3000); };
  addEventListener('pointermove', stir);
  addEventListener('keydown', (e) => { stir(); if (e.key === 'ArrowRight') next(1); if (e.key === 'ArrowLeft') next(-1); if (e.key === 'Escape' && !document.fullscreenElement) location.href = '/'; });
  addEventListener('resize', () => { clearTimeout(settle); settle = setTimeout(() => { measure(); facts = ''; ticker(); if (step >= 0) next(0); }, 250); });
  measure(); bar(); setInterval(bar, 1000); setInterval(mix, 10_000);
  findStar();
  get().then(() => next());
}
