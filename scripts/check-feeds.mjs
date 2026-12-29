// Ask every live feed once and say what came back: npm run check
import * as feeds from '../src/feeds.mjs';
import { KINDS } from '../src/aircraft.mjs';
import { Routes } from '../src/routes.mjs';

let bad = 0;
const ask = async (name, f) => { try { console.log(`ok    ${name}: ${await f()}`); } catch (err) { bad++; console.log(`FAIL  ${name}: ${err.message}`); } };
const source = feeds.sourceSettings(process.env);
let list = [];
await ask(`Aircraft, ${source.name}`, async () => { list = await feeds.aircraft(source); return `${list.length} near Britain. ${KINDS.map((k) => `${k} ${list.filter((p) => p.kind === k).length}`).join(', ')}`; });
await ask('Wind, Open-Meteo', async () => { const w = await feeds.wind(); return `${w.points.length} points, up to ${Math.round(Math.max(...w.points.map((p) => p.speed)) * 2.237)} mph`; });
await ask('Postcode areas, postcodes.io', async () => (await feeds.area('BS1')).name);
await ask('Routes, adsbdb', async () => {
  const routes = new Routes({ gap: 1000 }), some = list.filter((p) => p.kind === 'airline' && p.flight).slice(0, 5), found = [];
  for (const p of some) { const r = await routes.ask(p.flight, Date.now()); if (r) found.push(`${p.flight} ${r.from.name} to ${r.to.name}`); }
  return found.length ? found.join('; ') : 'answered, but knew none of the flights tried';
});
process.exitCode = bad ? 1 : 0;
