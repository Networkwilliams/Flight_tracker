import * as maplibregl from '/vendor/maplibre-gl.mjs';
import { setupAlerts } from '/alerts.js';
import { clock, esc } from '/charts.js';
import { googleMaps, setupDetail } from '/detail.js';
import { icon } from '/icons.js';
import { createFleet } from '/planes.js';
import { gradient } from '/ramp.js';
import { setupReplay } from '/replay.js';
import { setupArea, setupSheet } from '/sheet.js';
import { CORNERS, skyImage } from '/sky.js';
import { createWind } from '/wind.js';
import { COLOUR, KINDS, ONE, feet, mph, n0, titleOf, trend, typeName } from '/words.js';

const $ = (id) => document.getElementById(id);
const css = getComputedStyle(document.documentElement);
const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };
const features = (list) => ({ type: 'FeatureCollection', features: list });
// /stream is the wall made safe to broadcast: nothing on it can show where you live.
const stream = location.pathname.startsWith('/stream'), wall = stream || location.pathname.startsWith('/wall');
let snap = null, fleet = null, detail = null, home = null;

/* ---------- map ---------- */
const small = matchMedia('(max-width: 760px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
const zoom = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
const map = new maplibregl.Map({
  container: 'map',
  hash: 'view', // links look like #view=zoom/lat/lng
  center: small.matches ? [-3, 54.6] : [-3.4, 54.7], zoom: small.matches ? 4.3 : 5.15, minZoom: 3.8, maxZoom: 16, dragRotate: false,
  attributionControl: false,
  style: {
    version: 8,
    sources: {
      land: { type: 'geojson', data: '/data/land.json' },
      water: { type: 'geojson', data: '/data/sea.json', attribution: 'Natural Earth' },
      sky: { type: 'image', url: skyImage(Date.now()), coordinates: CORNERS },
      airports: { type: 'geojson', data: features([]), attribution: 'Airports: OurAirports' },
      runways: { type: 'geojson', data: features([]) },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': css.getPropertyValue('--sea').trim() } },
      // Shallow water lightens towards the coast; beyond the shelf, real depth darkens it.
      { id: 'shelf', type: 'fill', source: 'water', filter: ['has', 'band'], paint: { 'fill-antialias': false, 'fill-color': '#2b7f9c', 'fill-opacity': ['interpolate', ['linear'], ['get', 'band'], 1, 0.045, 8, 0.085] } },
      { id: 'deep', type: 'fill', source: 'water', filter: ['has', 'depth'], paint: { 'fill-antialias': false, 'fill-color': ['match', ['get', 'depth'], 200, '#06101c', 1000, '#050c17', 2000, '#040912', '#03070e'], 'fill-opacity': 0.82 } },
      { id: 'depth-lines', type: 'line', source: 'water', filter: ['has', 'depth'], paint: { 'line-color': '#2f6580', 'line-width': 0.7, 'line-opacity': 0.42 } },
      { id: 'surf', type: 'line', source: 'land', paint: { 'line-color': '#4fb4cf', 'line-width': zoom(5, 5, 9, 14), 'line-blur': zoom(5, 5, 9, 14), 'line-opacity': 0.34 } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': ['match', ['get', 'iso'], ['GBR', 'IRL', 'IMN'], '#131d29', '#0e161f'] } },
      { id: 'sky', type: 'raster', source: 'sky', paint: { 'raster-fade-duration': 0, 'raster-opacity': 0.9 } },
      { id: 'coast', type: 'line', source: 'land', paint: { 'line-color': ['match', ['get', 'iso'], ['GBR', 'IRL', 'IMN'], '#5f93ab', '#33566a'], 'line-width': zoom(5, 0.7, 10, 1.4) } },
      { id: 'runways', type: 'line', source: 'runways', minzoom: 7, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#dbe9f2', 'line-width': zoom(7, 1.2, 10, 3, 14, 10), 'line-opacity': zoom(7, 0, 7.6, 0.75, 13, 0.25) } },
      { id: 'airport-dots', type: 'circle', source: 'airports', filter: ['any', ['get', 'airline'], ['>=', ['zoom'], 7]], paint: { 'circle-color': '#07131f', 'circle-stroke-color': ['case', ['get', 'big'], '#cfe3ee', '#7d9aad'], 'circle-stroke-width': ['case', ['get', 'big'], 1.6, 1], 'circle-radius': zoom(5, ['case', ['get', 'big'], 3, 1.6], 9, ['case', ['get', 'big'], 6, 4]), 'circle-opacity': 0.9, 'circle-stroke-opacity': zoom(9, 0.9, 11, 0.4) } },
      { id: 'airport-hit', type: 'circle', source: 'airports', filter: ['any', ['get', 'airline'], ['>=', ['zoom'], 7]], paint: { 'circle-radius': 11, 'circle-opacity': 0 } },
    ],
  },
});
// The panel floats over the map, so centre the view on what it leaves uncovered.
const pad = () => wall || map.setPadding(small.matches ? { left: 0, bottom: innerHeight * 0.44 } : { left: 372, bottom: document.body.classList.contains('replaying') ? 120 : 0 });
pad();
small.addEventListener('change', pad);
map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
const outside = Object.assign(document.createElement('a'), { target: '_blank', rel: 'noopener', className: 'outside', textContent: 'Satellite', title: 'Open this view in Google Maps' });
outside.setAttribute('aria-label', 'Open this view in Google Maps satellite');
// Google counts zoom from tiles half the size, so it is one step further on.
const aim = () => { const c = map.getCenter(); outside.href = googleMaps(c.lat, c.lng, map.getZoom() + 1); };
map.on('moveend', aim); aim();
map.addControl({ onAdd: () => { const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group'; d.append(outside); return d; }, onRemove() {} }, 'top-right');
map.addControl(new maplibregl.AttributionControl({ compact: true }));
const near = () => document.body.classList.toggle('near', map.getZoom() >= 7.2);
map.on('zoom', near); near();

/* ---------- pointing and choosing ---------- */
const popup = new maplibregl.Popup({ closeButton: false, maxWidth: '300px', offset: 14 });
let pointer = null;
function inspect() {
  if (!pointer || !fleet) return;
  const p = fleet.at(pointer.x, pointer.y), a = !p && map.getLayer('airport-hit') && shown('airports') && map.queryRenderedFeatures([pointer.x, pointer.y], { layers: ['airport-hit'] })[0];
  map.getCanvas().style.cursor = p || a ? 'pointer' : '';
  if (p) {
    popup.setLngLat(fleet.spot(p)).setHTML(`<b>${esc(titleOf(p))}</b><p style="--c:${COLOUR[p.kind]}">${icon(p.kind)}${esc(p.type ? typeName(p.type) : ONE[p.kind])}</p><p class="quiet">${p.alt === null ? 'On the ground' : `${feet(p.alt)}, ${trend(p.climb ?? 0)}, ${mph(p.speed ?? 0)}`}</p>${p.squawk ? `<p class="bad">Sending emergency code ${esc(p.squawk)}</p>` : ''}`).addTo(map);
  } else if (a) {
    const today = snap?.airports.find((x) => x.icao === a.properties.icao);
    popup.setLngLat(a.geometry.coordinates).setHTML(`<b>${esc(a.properties.name)}</b><p class="quiet">${today ? `${n0(today.arr + today.dep)} landings and take-offs today` : 'Click for more'}</p>`).addTo(map);
  } else popup.remove();
}
map.on('mousemove', (e) => { pointer = e.point; inspect(); });
map.on('mouseout', () => { pointer = null; popup.remove(); });
setInterval(inspect, 400);
map.on('click', (e) => {
  if (wall || !fleet) return;
  const p = fleet.at(e.point.x, e.point.y, 24), a = !p && shown('airports') && map.queryRenderedFeatures(e.point, { layers: ['airport-hit'] })[0];
  popup.remove(); pointer = null;
  if (p) sheet.plane(p); else if (a) sheet.airport(a.properties.icao, a.properties.name); else sheet.close();
});
function choose(hex) {
  const p = fleet?.get(hex);
  if (!p) return false;
  map.flyTo({ center: fleet.spot(p), zoom: Math.max(7.5, map.getZoom()), duration: 1800 });
  sheet.plane(p);
  return true;
}
const sheet = setupSheet({ fleet: () => fleet, map });
const areaPanel = setupArea({
  fleet: () => fleet, choose,
  fly: (center, z) => map.flyTo({ center, zoom: z, duration: 2500 }),
  mark: (a) => {
    home?.remove(); home = null;
    if (!a || stream) return;
    const el = document.createElement('div'); el.className = 'home';
    home = new maplibregl.Marker({ element: el }).setLngLat([a.lon, a.lat]).addTo(map);
  },
});
$('find-form').onsubmit = (e) => {
  e.preventDefault();
  const want = $('find-input').value.toUpperCase().replace(/[^A-Z0-9]/g, ''), clean = (s) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const all = fleet?.all() ?? [], p = want && (all.find((x) => [x.flight, x.reg, x.hex].some((v) => clean(v) === want)) ?? all.find((x) => clean(x.flight).startsWith(want) || clean(x.reg).startsWith(want)));
  $('find-note').textContent = p ? '' : 'Nothing on the map matches that. Try the callsign, such as BAW123 for BA123, or the registration.';
  if (p) choose(p.hex);
};

/* ---------- layer switches ---------- */
const shown = (name) => document.querySelector(`[data-layer="${name}"]`).checked;
const setLayer = (name, on) => { const box = document.querySelector(`[data-layer="${name}"]`); if (box.checked !== on) { box.checked = on; box.dispatchEvent(new Event('change', { bubbles: true })); } };
$('layers').addEventListener('change', (e) => {
  const { layer } = e.target.dataset, on = e.target.checked;
  if (layer === 'detail') detail?.set(on);
  if (layer === 'trails') fleet.trails = on;
  if (layer === 'height') { fleet.byHeight = on; $('height-key').hidden = !on || wall; }
  if (layer === 'airports') document.body.classList.toggle('no-airports', !on);
  for (const id of { sky: ['sky'], airports: ['airport-dots', 'runways'] }[layer] ?? []) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
});
document.querySelector('#height-key i').style.background = gradient;
$('mix').onclick = (e) => {
  const kind = e.target.closest('[data-kind]')?.dataset.kind;
  if (!kind) return;
  if (!fleet.hidden.delete(kind)) fleet.hidden.add(kind);
  drawnMix = ''; mixTable(lastKinds);
};

/* ---------- drawing ---------- */
const canvas = $('flow'), ctx = canvas.getContext('2d'), wind = createWind(map);
let lastFrame = 0;
function resize() {
  const r = map.getContainer().getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  canvas.width = r.width * d; canvas.height = r.height * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
function frame(ms) {
  requestAnimationFrame(frame);
  // Thirty pictures a second is smooth for things this far away, and once a second for people who prefer stillness.
  if (ms - lastFrame < (still.matches && !map.isMoving() ? 1000 : map.isMoving() ? 0 : 30)) return;
  lastFrame = ms;
  replay.tick(ms); sheet.tick();
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  if (shown('wind') && wind.ready && !replay.active) wind.draw(ctx, w, h, ms, still.matches);
  fleet.draw(ctx, w, h);
}
map.on('move', () => wind.clear());
map.on('resize', resize);

/* ---------- panel ---------- */
let lastKinds = null, drawnMix = '';
function mixTable(kinds) {
  lastKinds = kinds;
  const rows = Object.entries(kinds).filter(([k, v]) => v > 0 || fleet.hidden.has(k)).sort((a, b) => b[1] - a[1]), max = rows[0]?.[1] || 1, total = rows.reduce((s, r) => s + r[1], 0) || 1;
  const html = rows.map(([k, v]) => `<tr class="${fleet.hidden.has(k) ? 'off' : ''}" style="--c:${COLOUR[k]}"><th scope="row"><button type="button" data-kind="${k}" aria-pressed="${!fleet.hidden.has(k)}">${icon(k)}${KINDS[k]}</button></th><td class="bar"><i style="width:${(v / max) * 100}%"></i></td><td>${n0(v)}</td><td style="padding-left:12px">${v / total < 0.005 ? '<1' : Math.round((v / total) * 100)}%</td></tr>`).join('');
  if (html === drawnMix) return;
  // Keep the keyboard where it was when the table is redrawn.
  const held = document.activeElement?.dataset?.kind;
  drawnMix = html; $('mix').tBodies[0].innerHTML = html;
  if (held) $('mix').querySelector(`[data-kind="${held}"]`)?.focus();
}
const headline = (n) => { $('headline').textContent = `${n0(n)} aircraft ${n === 1 ? 'is' : 'are'} in the sky around Britain and Ireland.`; };
const extreme = (id, p, text) => { $(id).textContent = p ? text : '–'; $(id).dataset.hex = p?.hex ?? ''; $(id).title = p ? titleOf(p) : ''; };
for (const id of ['highest', 'fastest']) $(id).onclick = () => { if (!choose($(id).dataset.hex)) $('find-note').textContent = ''; };
function render() {
  const n = snap.now;
  $('sample').hidden = !snap.sample;
  for (const el of document.querySelectorAll('.credit')) el.innerHTML = `${snap.source.link ? `<a href="${esc(snap.source.link)}" target="_blank" rel="noopener">${esc(snap.source.name)}</a>` : esc(snap.source.name)} (${esc(snap.source.terms)})`;
  if (!n) { $('headline').textContent = 'Waiting for the first aircraft…'; return; }
  headline(n.flying); mixTable(n.kinds);
  const late = snap.time - snap.updated > Math.max(120, snap.every * 3) * 1000;
  $('asof').textContent = `Updated at ${clock(snap.updated)}, UK time`;
  $('notice').hidden = !late;
  if (late) $('notice').textContent = `${snap.source.name} has stopped answering. These positions are from ${clock(snap.updated)}.`;
  $('climbing').textContent = n0(n.climbing); $('descending').textContent = n0(n.descending);
  extreme('highest', n.highest, feet(n.highest?.alt)); extreme('fastest', n.fastest, mph(n.fastest?.speed ?? 0));
  const top = snap.airports.slice(0, 8);
  $('airports').innerHTML = top.length ? `<thead><tr><th scope="col">Airport</th><th scope="col">Landed</th><th scope="col">Took off</th></tr></thead><tbody>${top.map((a) => `<tr><th scope="row"><button type="button" class="link" data-icao="${esc(a.icao)}">${esc(a.name)}</button></th><td>${n0(a.arr)}</td><td>${n0(a.dep)}</td></tr>`).join('')}</tbody>` : '';
  $('airports-note').textContent = top.length ? 'Estimated from height near each airport.' : 'Landings and take-offs will show here as they happen.';
  if (snap.wind) wind.read(snap.wind.points);
  areaPanel.render(); sheet.refresh();
}
$('airports').onclick = (e) => { const b = e.target.closest('[data-icao]'), a = b && snap.places?.get(b.dataset.icao); if (a) { map.flyTo({ center: [a.lon, a.lat], zoom: 9.2, duration: 2200 }); sheet.airport(a.icao, a.name); } };
let lit = Date.now();
const renderSky = (t) => { if (Math.abs(t - lit) < 240_000) return; lit = t; map.getSource('sky').updateImage({ url: skyImage(t) }); };
function renderPast(t, list) {
  const up = list.filter((p) => p.alt !== null), kinds = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0]));
  for (const p of up) kinds[p.kind]++;
  $('headline').textContent = `${n0(up.length)} aircraft were in the sky around Britain and Ireland.`;
  $('asof').textContent = `Replaying ${new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/London' })}, ${clock(t)}`;
  mixTable(kinds); renderSky(t); sheet.refresh();
  $('climbing').textContent = n0(up.filter((p) => p.climb > 500).length); $('descending').textContent = n0(up.filter((p) => p.climb < -500).length);
  const top = (f) => up.reduce((a, b) => (f(b) > (a ? f(a) : 0) ? b : a), null), hi = top((p) => p.alt), quick = top((p) => (p.speed < 760 ? p.speed : 0));
  extreme('highest', hi, feet(Math.round((hi?.alt ?? 0) / 100) * 100)); extreme('fastest', quick, mph(quick?.speed ?? 0));
}
function renderStatus({ feeds }) {
  const bad = feeds.filter((f) => ['late', 'down'].includes(f.status)).length, age = (s) => (s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);
  $('health').textContent = bad ? `${bad} not updating` : feeds.some((f) => f.status === 'starting') ? 'starting up' : 'all working';
  $('feeds').tBodies[0].innerHTML = feeds.map((f) => `<tr><th scope="row">${esc(f.label)}<small>${esc(f.source)}</small></th><td>${f.status === 'ok' ? `${age(f.ageSeconds)} old` : f.status === 'starting' ? 'Starting' : `<span class="bad" title="${esc(f.error)}">${f.status === 'late' ? 'Late' : 'Down'}</span>`}</td></tr>`).join('');
}

/* ---------- replay, alerts and the live feed ---------- */
const renderAlerts = setupAlerts({ open: choose });
const replay = setupReplay({
  fleet: () => fleet, show: renderPast,
  live: () => { if (snap) { render(); renderSky(Date.now()); } },
  layout: () => { const c = map.getCenter(); pad(); map.setCenter(c); },
  changed: () => { sheet.close(); popup.remove(); },
});
let places = null;
async function refresh() {
  try {
    const s = await getJson('/api/snapshot'), first = !fleet.size;
    s.places = places; snap = s; fleet.update(s);
    if (first && s.planes.length) getJson('/api/trails').then(fleet.backfill, () => {});
    renderAlerts(s.alerts);
    if (!replay.active) { render(); renderSky(Date.now()); }
    getJson('/api/status').then(renderStatus, () => {});
  } catch (err) {
    console.error(err);
    $('health').textContent = 'cannot reach the server';
    $('asof').textContent = 'Cannot reach the server. Retrying.';
  }
  setTimeout(refresh, snap?.now ? Math.min(30_000, Math.max(5000, snap.every * 1000)) : 3000);
}
map.on('load', async () => {
  // Between the map and its buttons, so aircraft never cover a control.
  map.getCanvasContainer().after(canvas);
  resize();
  const list = await getJson('/data/airports.json');
  places = new Map(list.map((a) => [a.icao, a]));
  map.getSource('airports').setData(features(list.map((a) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [a.lon, a.lat] }, properties: { icao: a.icao, name: a.name, big: a.big, airline: a.airline } }))));
  map.getSource('runways').setData(features(list.flatMap((a) => a.runways.map(([a1, b1, a2, b2]) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[a1, b1], [a2, b2]] } })))));
  const MAIN = new Set(['EGLL', 'EGCC', 'EGPH', 'EGPF', 'EGGD', 'EGAA', 'EIDW', 'EGPD', 'EGNT', 'EGBB', 'EGPE', 'EINN', 'EICK', 'EGHQ', 'EGSH']);
  for (const a of list.filter((x) => x.airline || x.runways.length)) {
    const el = document.createElement('div');
    el.className = `airport${MAIN.has(a.icao) ? '' : ' minor'}`; el.textContent = a.name;
    new maplibregl.Marker({ element: el, anchor: 'left', offset: [9, 0] }).setLngLat([a.lon, a.lat]).addTo(map);
  }
  for (const [name, at] of [['North\nSea', [1.9, 56.1]], ['Irish Sea', [-4.95, 53.75]], ['English Channel', [-2.6, 50.05]], ['Celtic Sea', [-7.2, 50.6]], ['Atlantic\nOcean', [-10.6, 55.6]], ['Norwegian\nSea', [1.5, 61.6]]]) {
    const el = document.createElement('div');
    el.className = 'sea-name'; el.textContent = name;
    new maplibregl.Marker({ element: el }).setLngLat(at).addTo(map);
  }
  detail = setupDetail(map);
  fleet = await createFleet(map);
  requestAnimationFrame(frame);
  await refresh();
  if (wall) { const { startWall } = await import('/wall.js'); startWall({ map, fleet, snap: () => snap, area: () => (stream ? null : areaPanel.area), stream, layer: setLayer }); return; }
  // A link such as /?plane=400a1b or /?replay=2026-12-28 opens that.
  const ask = new URLSearchParams(location.search);
  if (ask.get('plane')) choose(ask.get('plane').toLowerCase());
  if (ask.get('replay')) replay.open(ask.get('replay'));
});
