// The side sheet: one aircraft or one airport, and the "your area" section.
import { bars, clock, esc, lines } from '/charts.js';
import { icon } from '/icons.js';
import { COLOUR, ONE, bearing, compass, feet, km, mph, n0, titleOf, trend, typeName } from '/words.js';

const $ = (id) => document.getElementById(id);
const tip = (k, v) => `<span><em style="font-style:normal">${k}</em>${v}</span>`;
const facts = (rows) => { $('sheet-facts').innerHTML = rows.filter(Boolean).map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join(''); };

export function setupSheet({ fleet, map, stream }) {
  let open = null, timer, follow = false;
  const close = () => { open = null; follow = false; clearTimeout(timer); $('sheet').hidden = true; fleet().pick(null); };
  $('sheet-close').onclick = close;
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) close(); });
  const button = $('sheet-follow'), setFollow = (on) => { follow = on; button.textContent = on ? 'Stop following' : 'Follow it'; button.setAttribute('aria-pressed', on); };
  button.onclick = () => { setFollow(!follow); if (follow) map.easeTo({ center: fleet().spot(fleet().get(open.hex)), zoom: Math.max(8, map.getZoom()), duration: 900 }); };
  map.on('dragstart', () => setFollow(false));

  function base(colour, title, sub) {
    $('sheet').hidden = false; $('sheet').style.setProperty('--c', colour);
    $('sheet-name').textContent = title; $('sheet-sub').innerHTML = sub;
    for (const id of ['sheet-route', 'sheet-title', 'sheet-chart', 'sheet-facts', 'sheet-list', 'sheet-note']) $(id).innerHTML = '';
    button.hidden = true;
  }
  const live = (p) => facts([['Height', p.alt === null ? 'On the ground' : `${feet(p.alt)}, ${trend(p.climb ?? 0)}`], p.speed !== null && ['Speed', mph(p.speed)], p.track !== null && p.alt !== null && ['Heading', compass(p.track)], p.reg && ['Registration', p.reg], p.squawk && ['Emergency code', p.squawk], open?.first && ['First seen', clock(open.first)]]);

  async function plane(p) {
    clearTimeout(timer); setFollow(false);
    open = { hex: p.hex }; fleet().pick(p.hex);
    base(COLOUR[p.kind], titleOf(p), `${icon(p.kind)}${ONE[p.kind]}, ${esc(typeName(p.type))}`);
    live(p);
    if (fleet().past) { $('sheet-note').textContent = 'From the recording. Its route and full path are only available live.'; return; }
    button.hidden = false;
    const mine = open;
    const load = async (first) => {
      const d = await fetch(`/api/plane/${p.hex}`).then((r) => (r.ok ? r.json() : null), () => null);
      if (open !== mine) return;
      const q = fleet().get(p.hex);
      if (!d || !q) { $('sheet-note').textContent = 'It has gone out of view.'; button.hidden = true; return; }
      open.first = d.first; fleet().pick(p.hex, d); live(q);
      if (first) $('sheet-sub').innerHTML = `${icon(p.kind)}${esc(d.airline ?? ONE[p.kind])}, ${esc(typeName(p.type, d.model))}`;
      if (d.route) $('sheet-route').innerHTML = `<b>${esc(d.route.from.name)}</b><span>${esc(d.route.from.iata ?? '')}</span><i></i><b>${esc(d.route.to.name)}</b><span>${esc(d.route.to.iata ?? '')}</span>`;
      if (d.path.length > 3) {
        $('sheet-title').textContent = 'Height since we first saw it';
        lines($('sheet-chart'), { h: 160, label: `Height of ${titleOf(p)}`, fmt: (v) => (v ? `${n0(v / 1000)}k` : '0'), series: [{ pts: d.path.map((r) => [r[0], r[3]]), colour: COLOUR[p.kind], fill: true }], lo: 0, read: (t, i) => `<b>${clock(t)}</b>${tip('Height', feet(d.path[i]?.[3] ?? 0))}` });
      }
      $('sheet-note').textContent = d.route ? 'The route is the usual one for this flight number, not today’s flight plan.' : ['airline', 'cargo'].includes(p.kind) ? 'We could not find a route that fits this flight.' : '';
      timer = setTimeout(load, 20_000);
    };
    await load(true);
  }
  async function airport(code, name) {
    clearTimeout(timer); fleet().pick(null);
    const mine = open = { icao: code };
    base('#8fd0e6', name, 'Loading…');
    const a = await fetch(`/api/airport/${code}`).then((r) => (r.ok ? r.json() : null), () => null);
    if (open !== mine) return;
    if (!a) { $('sheet-sub').textContent = 'This airport could not be loaded. Try again in a minute.'; return; }
    $('sheet-sub').textContent = [a.iata, a.icao].filter(Boolean).join(', ');
    facts([['Landings today', n0(a.today[0])], ['Take-offs today', n0(a.today[1])]]);
    if (a.hours.some((h) => h[1] + h[2])) {
      $('sheet-title').textContent = 'Landings and take-offs, last 24 hours';
      bars($('sheet-chart'), { h: 160, label: `Landings and take-offs at ${a.name}`, fmt: n0, items: a.hours.map(([t, x, y], i) => ({ value: x + y, x, y, t, colour: '#8fd0e6', tick: i % 6 === 5 ? clock(t) : '' })), read: (i) => `<b>${clock(i.t)} to ${clock(i.t + 3_600_000)}</b>${tip('Landings', i.x)}${tip('Take-offs', i.y)}` });
    }
    // Only airline flights are named here.
    const list = a.recent.filter((m) => m.flight && ['airline', 'cargo'].includes(m.kind)).slice(0, 7);
    $('sheet-list').innerHTML = list.length ? `<h3>Latest</h3><table><tbody>${list.map((m) => `<tr><td>${clock(m.t)}</td><th scope="row">${esc(m.airline ?? '')} ${esc(m.flight)}</th><td>${m.way === 'arr' ? 'landed' : 'took off'}</td></tr>`).join('')}</tbody></table>` : '';
    $('sheet-note').textContent = 'Estimated from each aircraft’s height near the airport. Some are missed where receivers cannot see the ground.';
  }
  return {
    plane, airport, close, get hex() { return open?.hex; },
    /** Called on every frame. */
    tick() { if (follow && open?.hex) { const p = fleet().get(open.hex); if (p && !map.isEasing?.()) map.jumpTo({ center: fleet().spot(p) }); } },
    refresh() { const p = open?.hex && fleet().get(open.hex); if (p) live(p); },
    stream,
  };
}

/** First half of a UK postcode, or null. The second half never leaves the browser. */
export function outcode(text) {
  const s = text.toUpperCase().replace(/\s+/g, ''), m = s.match(/^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/) ?? s.match(/^([A-Z]{1,2}\d[A-Z\d]?)$/);
  return m?.[1] ?? null;
}
const store = { get: () => { try { return JSON.parse(localStorage.getItem('area')); } catch { return null; } }, set: (v) => { try { if (v) localStorage.setItem('area', JSON.stringify(v)); else localStorage.removeItem('area'); } catch { /* private window */ } } };

export function setupArea({ fleet, fly, mark, choose }) {
  let area = store.get();
  const say = (t) => { $('area-note').textContent = t; };
  function render() {
    $('area-body').hidden = !area; $('area-clear').hidden = !area;
    $('area-summary').textContent = area ? `${area.outcode}, ${area.name}` : '';
    if (!area || !fleet()) return;
    const near = fleet().all().filter((p) => p.alt !== null).map((p) => { const [lon, lat] = fleet().spot(p); return { p, d: km(area, { lat, lon }), look: compass(bearing(area, { lat, lon })) }; }).filter((x) => x.d < 60).sort((a, b) => a.d - b.d).slice(0, 5);
    $('area-body').innerHTML = near.length ? `<table><tbody>${near.map(({ p, d, look }) => `<tr><th scope="row" style="--c:${COLOUR[p.kind]}"><button type="button" class="link" data-hex="${esc(p.hex)}">${icon(p.kind)}${esc(titleOf(p))}</button></th><td>${d < 3 ? 'Overhead' : `${Math.round(d / 1.609)} miles ${look}`}</td><td>${feet(p.alt)}</td></tr>`).join('')}</tbody></table>` : '<p>Nothing within 40 miles just now.</p>';
  }
  $('area-body').onclick = (e) => { const b = e.target.closest('[data-hex]'); if (b) choose(b.dataset.hex); };
  $('area-form').onsubmit = async (e) => {
    e.preventDefault();
    const code = outcode($('area-input').value);
    if (!code) return say('That does not look like a UK postcode.');
    say('Looking…');
    const r = await fetch(`/api/area/${code}`).then((x) => x.json(), () => ({ error: 'Cannot reach the server' }));
    if (r.error) return say(`${r.error}.`);
    area = r; store.set(r); say(''); $('area-input').value = '';
    mark(area); fly([area.lon, area.lat], 8.2); render();
  };
  $('area-clear').onclick = () => { area = null; store.set(null); mark(null); render(); };
  if (area) mark(area);
  return { render, get area() { return area; } };
}
