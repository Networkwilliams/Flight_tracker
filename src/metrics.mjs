// Prometheus text format, so Grafana can chart the sky over time.
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

export function metrics(snap, status) {
  const out = [];
  const gauge = (name, help, rows) => {
    const good = rows.filter(([, v]) => Number.isFinite(v));
    if (!good.length) return;
    out.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
    for (const [labels, v] of good) {
      const l = Object.entries(labels).map(([k, x]) => `${k}="${esc(x)}"`).join(',');
      out.push(`${name}${l ? `{${l}}` : ''} ${v}`);
    }
  };
  const n = snap.now;
  if (n) {
    gauge('ukskies_aircraft_flying', 'Aircraft in the air now, by kind.', Object.entries(n.kinds).map(([kind, v]) => [{ kind }, v]));
    gauge('ukskies_aircraft_on_ground', 'Aircraft reporting from the ground.', [[{}, n.ground]]);
    gauge('ukskies_highest_feet', 'Height of the highest aircraft.', [[{}, n.highest?.alt]]);
    gauge('ukskies_fastest_knots', 'Ground speed of the fastest aircraft.', [[{}, n.fastest?.speed]]);
  }
  gauge('ukskies_airport_movements_today', 'Estimated landings and take-offs since midnight, UK time.', snap.airports.flatMap((a) => [[{ airport: a.name, icao: a.icao, way: 'landing' }, a.arr], [{ airport: a.name, icao: a.icao, way: 'takeoff' }, a.dep]]));
  gauge('ukskies_feed_age_seconds', 'Time since each feed last answered.', status.feeds.map((f) => [{ feed: f.name }, f.ageSeconds ?? NaN]));
  gauge('ukskies_feed_up', '1 when the feed is fresh.', status.feeds.map((f) => [{ feed: f.name }, f.status === 'ok' ? 1 : 0]));
  return out.join('\n') + '\n';
}
