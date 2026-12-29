// Turns one raw position report into the shape the rest of the app uses, and
// works out what kind of aircraft it is.
export const BOX = { w: -11.5, e: 3, s: 49.3, n: 61.5 };
export const KINDS = ['airline', 'cargo', 'jet', 'light', 'heli', 'military', 'glider', 'other'];

// ICAO airline codes often seen here. An unknown code still counts as an airline, but shows as letters.
export const AIRLINES = {
  BAW: 'British Airways', SHT: 'British Airways', CFE: 'BA CityFlyer', EFW: 'BA Euroflyer', EZY: 'easyJet', EJU: 'easyJet Europe', EZS: 'easyJet Switzerland', RYR: 'Ryanair', RUK: 'Ryanair UK', RYS: 'Buzz', MAY: 'Malta Air', LDA: 'Lauda Europe',
  EXS: 'Jet2', TOM: 'TUI Airways', LOG: 'Loganair', EIN: 'Aer Lingus', EAI: 'Emerald Airlines', EUK: 'Aer Lingus UK', VIR: 'Virgin Atlantic', WUK: 'Wizz Air UK', WZZ: 'Wizz Air', WMT: 'Wizz Air Malta', AUR: 'Aurigny', BCI: 'Blue Islands', EZE: 'Eastern Airways',
  AFR: 'Air France', KLM: 'KLM', KLC: 'KLM Cityhopper', DLH: 'Lufthansa', CLH: 'Lufthansa CityLine', EWG: 'Eurowings', SWR: 'Swiss', AUA: 'Austrian', BEL: 'Brussels Airlines', IBE: 'Iberia', IBS: 'Iberia Express', VLG: 'Vueling', TAP: 'TAP Air Portugal', ITY: 'ITA Airways',
  SAS: 'SAS', NAX: 'Norwegian', NOZ: 'Norwegian', NSZ: 'Norwegian Sweden', FIN: 'Finnair', ICE: 'Icelandair', LOT: 'LOT Polish', CSA: 'Czech Airlines', THY: 'Turkish Airlines', PGT: 'Pegasus', AEE: 'Aegean', TVF: 'Transavia France', TRA: 'Transavia', LGL: 'Luxair', WIF: 'Widerøe',
  AAL: 'American Airlines', UAL: 'United', DAL: 'Delta', JBU: 'JetBlue', ACA: 'Air Canada', WJA: 'WestJet', TSC: 'Air Transat', UAE: 'Emirates', ETD: 'Etihad', QTR: 'Qatar Airways', SVA: 'Saudia', GFA: 'Gulf Air', KAC: 'Kuwait Airways', ELY: 'El Al', RJA: 'Royal Jordanian', MSR: 'EgyptAir', RAM: 'Royal Air Maroc',
  ETH: 'Ethiopian', KQA: 'Kenya Airways', SIA: 'Singapore Airlines', CPA: 'Cathay Pacific', QFA: 'Qantas', MAS: 'Malaysia Airlines', THA: 'Thai Airways', ANA: 'ANA', JAL: 'Japan Airlines', KAL: 'Korean Air', AAR: 'Asiana', AIC: 'Air India', IGO: 'IndiGo', CCA: 'Air China', CES: 'China Eastern', CSN: 'China Southern', CHH: 'Hainan Airlines', EVA: 'EVA Air', HVN: 'Vietnam Airlines', ANZ: 'Air New Zealand',
  TFL: 'TUI fly', JAF: 'TUI fly Belgium', CFG: 'Condor', SXS: 'SunExpress', BTI: 'airBaltic', AEA: 'Air Europa', VOE: 'Volotea', ASL: 'Air Serbia', AZU: 'Azul',
  FDX: 'FedEx', UPS: 'UPS', DHK: 'DHL Air UK', BCS: 'DHL', DHA: 'DHL', DHX: 'DHL', CLX: 'Cargolux', ICV: 'Cargolux Italia', GEC: 'Lufthansa Cargo', TAY: 'ASL Airlines Belgium', ABR: 'ASL Airlines Ireland', FPO: 'ASL Airlines France', SWN: 'West Atlantic', NPT: 'West Atlantic UK', BOX: 'AeroLogic', SRR: 'Star Air', MPH: 'Martinair', GTI: 'Atlas Air', ABW: 'AirBridgeCargo', CKS: 'Kalitta Air', AZG: 'Silk Way West', SQC: 'Singapore Airlines Cargo', ABD: 'Air Atlanta',
};
const CARGO = new Set(['FDX', 'UPS', 'DHK', 'BCS', 'DHA', 'DHX', 'CLX', 'ICV', 'GEC', 'TAY', 'ABR', 'FPO', 'SWN', 'NPT', 'BOX', 'SRR', 'MPH', 'GTI', 'ABW', 'CKS', 'AZG', 'SQC', 'ABD']);
// Companies that fly private jets under airline-style callsigns.
const PRIVATE = new Set(['NJE', 'NJU', 'EJA', 'VJT', 'VJA', 'LXJ', 'FLJ', 'GMA', 'LNX', 'CLF', 'SVW', 'JME', 'AOJ', 'TJT', 'HYR', 'EDC', 'AXY', 'GAC', 'SIO', 'FYL']);
const FORCES = new Set(['RRR', 'RCH', 'RFR', 'GAF', 'CFC', 'BAF', 'NAF', 'IAM', 'PLF', 'NVY', 'CTM', 'FAF', 'DAF', 'NOH', 'UAF', 'HVK', 'MMF', 'QID']);
const HELI = /^(EC\d\d|AS\d\d|AS3B|A1[0-8]\d|A109|A139|A149|A169|A189|H1[2-7]\d|H47|H60|H64|H500|R22|R44|R66|B06|B06T|B105|B407|B412|B429|B505|S61|S76|S92|MD\d\d|G2CA|EXPL|EH10|LYNX|PUMA|GAZL|ALO\d|UH1|CABR)$/;
const JET = /^(C25[ABCM]|C5\d\d|C5[56][A-Z\d]|C56X|C6[58]0|C68A|C700|C750|CL30|CL35|CL60|GL[567]\w|GLEX|GLF\d|G150|G280|GA[5678]C|E35L|E50P|E54P|E55P|E545|E550|F2TH|F900|FA\d\w|FA\dX|LJ\d\d|H25[ABC]|HA4T|HDJT|PC24|PRM1|SF50|BE40|ASTR|EA50|GALX)$/;
const GLIDER = /^(GLID|DG\w+|AS2\w|ASK\d*|LS\d+|DISC|VENT|DUOD|ARCS|NIMB|BALL|SHIP|ULAC|GYRO|DRON)$/;
const LINER = /^(A3\d\d|A2\dN|A3[0-9][A-Z]|A18N|A19N|A20N|A21N|B7\d\d|B7[0-9][A-Z\d]|B3[789]M|B3XM|BCS[13]|E1[79]\w|E29\d|E75\w|AT[47]\d|DH8\w|CRJ\w|RJ\d\w|SB20|SF34|D328|J328|MD\d\d|MD11|JS41)$/;

export const airlineCode = (flight) => (/^[A-Z]{3}\d/.test(flight ?? '') ? flight.slice(0, 3) : null);
export const airlineOf = (flight) => AIRLINES[airlineCode(flight)] ?? null;

export function kindOf({ flight, type, category, military }) {
  const code = airlineCode(flight);
  if (military || (code && FORCES.has(code))) return 'military';
  if (category === 'A7' || HELI.test(type ?? '')) return 'heli';
  if (/^B[1-6]$/.test(category ?? '') || GLIDER.test(type ?? '')) return 'glider';
  if (code && CARGO.has(code)) return 'cargo';
  if (JET.test(type ?? '') || (code && PRIVATE.has(code))) return 'jet';
  // A real airline name, or an airline-style callsign on something big enough to be one.
  if (code && (AIRLINES[code] || LINER.test(type ?? '') || /^A[2-5]$/.test(category ?? ''))) return 'airline';
  if (LINER.test(type ?? '')) return 'other';
  if (category === 'A1' || (type && /^[A-Z][A-Z\d]{1,3}$/.test(type))) return 'light';
  return 'other';
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v, max) => { const s = typeof v === 'string' ? v.trim().replace(/[^\x20-\x7e]/g, '') : ''; return s ? s.slice(0, max) : null; };

/** One row of a readsb-style feed, or null when it has no usable position here. `now` is ms. */
export function normalise(a, now) {
  const lat = num(a.lat), lon = num(a.lon), seen = num(a.seen_pos) ?? num(a.seen) ?? 0, hex = text(a.hex, 7)?.toLowerCase();
  if (!hex || !/^~?[0-9a-f]{6}$/.test(hex) || lat === null || lon === null || seen > 60) return null;
  if (lat < BOX.s || lat > BOX.n || lon < BOX.w || lon > BOX.e) return null;
  // C0 to C7 are airport vehicles and masts.
  if (/^C/.test(a.category ?? '') || /^(TWR|GND|SERV)$/.test(a.t ?? '')) return null;
  const ground = a.alt_baro === 'ground', baro = num(a.alt_baro), geom = num(a.alt_geom), flight = text(a.flight, 8)?.replace(/[^A-Z0-9]/gi, '').toUpperCase() || null;
  if (!ground && baro === null && geom === null) return null;
  const p = {
    hex, flight, reg: text(a.r, 10), type: text(a.t, 4)?.toUpperCase() ?? null, model: text(a.desc, 48), category: a.category,
    lat, lon, ground, alt: ground ? 0 : Math.max(0, baro ?? geom),
    // Satellite height sits about 160 ft above sea level here. It beats pressure height for judging landings.
    true: ground ? null : geom === null ? baro : geom - 160,
    speed: num(a.gs), track: num(a.track) ?? num(a.true_heading), climb: num(a.baro_rate) ?? num(a.geom_rate), squawk: /^[0-7]{4}$/.test(a.squawk ?? '') ? a.squawk : null,
    military: Boolean((a.dbFlags ?? 0) & 1), t: now - seen * 1000,
  };
  p.kind = kindOf(p);
  return p;
}

const R = Math.PI / 180;
/** Great-circle distance in km. */
export function km(a, b) {
  const h = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
