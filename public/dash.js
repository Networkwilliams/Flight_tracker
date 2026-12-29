import { setupAlerts } from '/alerts.js';
import { bars, clock, columns, dayName, esc, heat, sideways, stacked } from '/charts.js';
import { icon } from '/icons.js';
import { STEPS, busy, step } from '/ramp.js';
import { COLOUR, KINDS, feet, mph, n0, titleOf, typeName } from '/words.js';

const $ = (id) => document.getElementById(id), HOUR = 3_600_000;
const renderAlerts = setupAlerts();
const tipRow = (name, v) => `<span><em style="font-style:normal">${name}</em>${v}</span>`;
const noon = (d) => Date.parse(`${d}T12:00Z`);
const when = (t) => `${clock(t)}, ${dayName(t)}`;
let redraw = [];

/** A card: headline that says what the chart shows, then the chart, then its figures as a table. */
function card(where, { title, sub, legend = '', wide, draw, note, table }) {
  const a = document.createElement('article');
  if (wide) a.className = 'wide';
  a.innerHTML = `<h3>${title}</h3>${sub ? `<p class="sub">${sub}</p>` : ''}${legend}${draw ? '<div class="chart"></div>' : ''}${note ? `<p class="note">${note}</p>` : ''}${table ? '<details class="table"><summary>Show the figures</summary><div></div></details>' : ''}`;
  $(where).append(a);
  if (draw) { const el = a.querySelector('.chart'), go = () => draw(el, a.querySelector('h3').textContent); go(); redraw.push(go); }
  if (table) { const d = a.querySelector('details'); d.ontoggle = () => { if (!d.open) return; const [head, rows] = table(); d.querySelector('div').innerHTML = `<table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }; }
}
const legend = (kinds) => `<ul class="legend">${kinds.map((k) => `<li style="--c:${COLOUR[k]}">${icon(k)}${KINDS[k]}</li>`).join('')}</ul>`;
const sum = (l) => l.reduce((a, b) => a + b, 0);
const best = (l, f) => l.reduce((a, b) => (f(b) > f(a) ? b : a));

function top(d) {
  const n = d.now, t = d.today;
  renderAlerts(d.alerts);
  $('sample').hidden = !d.sample;
  for (const el of document.querySelectorAll('.credit')) el.innerHTML = `${d.source.link ? `<a href="${esc(d.source.link)}" style="color:inherit">${esc(d.source.name)}</a>` : esc(d.source.name)} (${esc(d.source.terms)})`;
  if (!n) { $('headline').textContent = 'Waiting for the first aircraft…'; return; }
  $('headline').innerHTML = `<span style="color:${COLOUR.airline}">${n0(n.flying)}</span> aircraft ${n.flying === 1 ? 'is' : 'are'} in the sky around Britain and Ireland.`;
  $('asof').textContent = `${n0(n.climbing)} are climbing and ${n0(n.descending)} are coming down. Updated at ${clock(d.updated)}.`;
  const late = d.time - d.updated > 300_000 + 1000;
  $('notice').hidden = !late;
  if (late) $('notice').textContent = `${d.source.name} has stopped answering, so these figures are from ${clock(d.updated)}.`;
  const tile = (name, v, unit = '', sub = '') => `<div><span>${name}</span><b>${v}${unit ? ` <small>${unit}</small>` : ''}</b><span>${sub}</span></div>`;
  $('tiles').innerHTML = tile('Seen today', n0(t.aircraft), 'aircraft', t.peak ? `Most at once: ${n0(t.peak.value)} at ${clock(t.peak.t)}` : '')
    + tile('Landings and take-offs', n0(t.movements), 'today', t.airports[0] ? `Busiest: ${esc(t.airports[0].name)}` : 'Estimated')
    + tile('Highest now', n.highest ? n0(n.highest.alt) : '–', 'ft', n.highest ? esc(titleOf(n.highest)) : '')
    + tile('Fastest now', n.fastest ? n0(n.fastest.speed * 1.15078) : '–', 'mph', n.fastest ? esc(titleOf(n.fastest)) : '');
}

function charts(d) {
  for (const id of ['day', 'today', 'month']) $(id).innerHTML = '';
  redraw = [];
  const K = d.kinds, used = K.filter((k, i) => d.day.some((r) => r[i + 1] > 0)), idx = used.map((k) => K.indexOf(k));
  if (d.day.length > 3) {
    const rows = d.day.map((r) => [r[0], ...idx.map((i) => r[i + 1])]), peak = best(rows, (r) => sum(r.slice(1)));
    card('day', { wide: true, title: `The sky was busiest at ${clock(peak[0])}, with ${n0(sum(peak.slice(1)))} aircraft`, sub: 'Aircraft in the air, by kind', legend: legend(used),
      draw: (el, label) => stacked(el, { rows, h: 320, colours: used.map((k) => COLOUR[k]), ends: used.map((k) => KINDS[k]), fmt: n0, label, read: (r) => `<b>${when(r[0])}</b>${used.map((k, i) => [k, r[i + 1]]).reverse().filter((x) => x[1]).map(([k, v]) => `<span style="--c:${COLOUR[k]}"><em style="font-style:normal">${icon(k)}${KINDS[k]}</em>${n0(v)}</span>`).join('')}${tipRow('Total', n0(sum(r.slice(1))))}` }),
      table: () => [['Time', ...used.map((k) => KINDS[k])], rows.filter((_, i) => i % 3 === 0).map((r) => [clock(r[0]), ...r.slice(1).map(n0)])] });
  } else card('day', { wide: true, title: 'This chart starts within half an hour', sub: 'It fills in as the map records.' });
  if (d.hours.some((h) => h[1] + h[2])) {
    const b = best(d.hours, (h) => h[1] + h[2]);
    card('day', { title: `${n0(b[1] + b[2])} landings and take-offs between ${clock(b[0])} and ${clock(b[0] + HOUR)}`, sub: 'All airports, each hour',
      draw: (el, label) => bars(el, { label, fmt: n0, items: d.hours.map(([t, x, y], i) => ({ value: x + y, t, x, y, colour: '#8fd0e6', tick: i % 4 === 3 ? clock(t) : '' })), read: (i) => `<b>${clock(i.t)} to ${clock(i.t + HOUR)}</b>${tipRow('Landings', n0(i.x))}${tipRow('Take-offs', n0(i.y))}` }),
      table: () => [['Hour from', 'Landings', 'Take-offs'], d.hours.map(([t, x, y]) => [clock(t), n0(x), n0(y)])] });
  }
  if (d.now?.flying) {
    const b = best(d.heights, (h) => h[1]);
    card('day', { title: `The most crowded height now is ${n0(b[0])} to ${n0(b[0] + 2000)} ft`, sub: 'Aircraft at each height, right now',
      draw: (el, label) => bars(el, { label, fmt: n0, items: d.heights.map(([ft, v], i) => ({ value: v, ft, colour: STEPS[step(ft)], tick: i % 5 === 0 ? (ft ? `${ft / 1000}k` : '0') : '' })), read: (i) => `<b>${n0(i.ft)} to ${n0(i.ft + 2000)} ft</b>${tipRow('Aircraft', n0(i.value))}` }),
      table: () => [['From', 'Aircraft'], d.heights.map(([ft, v]) => [feet(ft), n0(v)])] });
  }
  const side = (where, list, title, sub, colour, unit, note) => list.length && card(where, { title, sub, note, draw: (el, label) => sideways(el, { label, max: list[0].value, items: list.map((x) => ({ name: x.name, value: x.value, text: n0(x.value), colour })), read: (i) => `<b>${esc(i.name)}</b>${tipRow(unit, i.text)}` }) });
  const t = d.today, ports = t.airports.map((a) => ({ name: a.name, value: a.arr + a.dep }));
  side('today', ports, ports[0] ? `${esc(ports[0].name)} is the busiest airport` : '', 'Landings and take-offs since midnight', '#8fd0e6', 'Landings and take-offs', 'Estimated.');
  side('today', t.airlines, t.airlines[0] ? `${esc(t.airlines[0].name)} has the most flights` : '', 'Flights seen since midnight, including those passing over', COLOUR.airline, 'Flights');
  const types = t.types.map((x) => ({ ...x, name: typeName(x.code) }));
  side('today', types, types[0] ? `The ${esc(types[0].name)} is the most common airliner` : '', 'Airliners and cargo aircraft seen since midnight', COLOUR.jet, 'Aircraft');
  const kinds = K.map((k) => ({ k, value: d.days.at(-1)?.kinds[K.indexOf(k)] ?? 0 })).filter((x) => x.value).sort((a, b) => b.value - a.value);
  if (kinds.length) card('today', { title: `${n0(t.aircraft)} different aircraft so far`, sub: 'Seen since midnight, by kind', draw: (el, label) => sideways(el, { label, row: 30, max: kinds[0].value, items: kinds.map((x) => ({ name: KINDS[x.k], value: x.value, text: n0(x.value), colour: COLOUR[x.k] })), read: (i) => `<b>${i.name}</b>${tipRow('Aircraft', i.text)}` }) });

  const full = d.days.slice(0, -1);
  if (full.length < 2) { card('month', { wide: true, title: 'These charts start after two full days', sub: 'Leave the map running and they will fill in.' }); return; }
  const b = best(full, (x) => x.aircraft);
  card('month', { wide: true, title: `The busiest day was ${dayName(noon(b.date), { weekday: 'long', day: 'numeric', month: 'long' })}, with ${n0(b.aircraft)} aircraft`, sub: 'Different aircraft seen each day, by kind', legend: legend(used),
    draw: (el, label) => columns(el, { label, h: 300, gap: 4, fmt: n0, colours: used.map((k) => COLOUR[k]), ends: used.map((k) => KINDS[k]), rows: full.map((x, i) => [i % 5 === 0 ? dayName(noon(x.date), { day: 'numeric', month: 'short' }) : '', ...idx.map((j) => x.kinds[j])]) }),
    table: () => [['Day', 'Aircraft', 'Landings and take-offs', 'Most at once'], full.map((x) => [dayName(noon(x.date)), n0(x.aircraft), n0(x.movements), x.peak ? `${n0(x.peak.value)} at ${clock(x.peak.t)}` : '–'])] });
  const max = Math.max(1, ...d.heat.flatMap((r) => r[1].map((v) => v ?? 0)));
  card('month', { wide: true, title: 'How full the sky is, hour by hour', sub: `Aircraft in the air every half hour. Brighter is busier, up to ${n0(max)}.`,
    draw: (el, label) => heat(el, { label, h: 250, rows: d.heat, colour: (v) => busy(v / max), read: ([day, line], k) => `<b>${dayName(noon(day))}, ${String(Math.floor(k / 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}</b>${tipRow('In the air', line[k] === null ? 'No reading' : n0(line[k]))}` }) });
}
function records(r) {
  const who = (x) => (x.flight ? `${esc(x.flight)}, ` : '');
  const tile = (name, v, sub) => `<div><span>${name}</span><b>${v}</b><span>${sub}</span></div>`;
  $('records').innerHTML = [r.peak && tile('Most in the air at once', n0(r.peak.value), when(r.peak.t)), r.high && tile('Highest', feet(r.high.value), who(r.high) + when(r.high.t)), r.fast && tile('Fastest over the ground', mph(r.fast.value), who(r.fast) + when(r.fast.t))].filter(Boolean).join('');
}
let built = 0;
async function refresh() {
  try {
    const r = await fetch('/api/dash');
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    top(d); records(d.records);
    // Leave the charts alone while someone is reading one.
    if (!document.querySelector('.cards details[open], .chart:hover, .chart:focus') && Date.now() - built > 55_000) { charts(d); built = Date.now(); }
  } catch { $('asof').textContent = 'Cannot reach the server. Retrying.'; }
  setTimeout(refresh, 20_000);
}
let settle;
addEventListener('resize', () => { clearTimeout(settle); settle = setTimeout(() => redraw.forEach((f) => f()), 200); });
refresh();
