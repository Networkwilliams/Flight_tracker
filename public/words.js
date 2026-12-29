// Names and units shared by every page.
export const KINDS = { airline: 'Airliners', cargo: 'Cargo', jet: 'Private jets', light: 'Light aircraft', heli: 'Helicopters', military: 'Military', glider: 'Gliders', other: 'Not known' };
export const ONE = { airline: 'Airliner', cargo: 'Cargo aircraft', jet: 'Private jet', light: 'Light aircraft', heli: 'Helicopter', military: 'Military aircraft', glider: 'Glider or balloon', other: 'Kind not known' };
export const TYPES = { A318: 'Airbus A318', A319: 'Airbus A319', A320: 'Airbus A320', A321: 'Airbus A321', A19N: 'Airbus A319neo', A20N: 'Airbus A320neo', A21N: 'Airbus A321neo', A332: 'Airbus A330-200', A333: 'Airbus A330-300', A339: 'Airbus A330-900neo', A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380', A306: 'Airbus A300', BCS1: 'Airbus A220-100', BCS3: 'Airbus A220-300', B734: 'Boeing 737-400', B737: 'Boeing 737-700', B738: 'Boeing 737-800', B739: 'Boeing 737-900', B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9', B744: 'Boeing 747-400', B748: 'Boeing 747-8', B752: 'Boeing 757-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400', B772: 'Boeing 777-200', B77W: 'Boeing 777-300ER', B77L: 'Boeing 777F', B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10', E170: 'Embraer 170', E75L: 'Embraer 175', E75S: 'Embraer 175', E190: 'Embraer 190', E195: 'Embraer 195', E290: 'Embraer 190-E2', E295: 'Embraer 195-E2', E145: 'Embraer 145', AT45: 'ATR 42', AT46: 'ATR 42', AT75: 'ATR 72', AT76: 'ATR 72', DH8D: 'Dash 8 Q400', CRJ9: 'Bombardier CRJ900', SF34: 'Saab 340', RJ85: 'Avro RJ85' };
const css = getComputedStyle(document.documentElement);
export const COLOUR = Object.fromEntries(Object.keys(KINDS).map((k) => [k, css.getPropertyValue(`--${k}`).trim()]));
export const n0 = (v) => Math.round(v).toLocaleString('en-GB');
export const mph = (knots) => `${n0(knots * 1.15078)} mph`;
export const feet = (ft) => (ft === null || ft === undefined ? 'On the ground' : `${n0(ft)} ft`);
export const typeName = (code, model) => TYPES[code] ?? model ?? code ?? 'Type not known';
export const compass = (deg) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((deg % 360) + 360) % 360) / 45) % 8];
export const trend = (climb) => (climb > 400 ? 'climbing' : climb < -400 ? 'coming down' : 'level');
export const titleOf = (p) => p.flight ?? p.reg ?? 'No callsign';
const R = Math.PI / 180;
export const km = (a, b) => { const h = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
export const bearing = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * R), b.lat - a.lat) / R + 360) % 360;
