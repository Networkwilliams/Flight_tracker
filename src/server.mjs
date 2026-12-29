import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.mjs';
import { metrics } from './metrics.mjs';
import { sourceSettings } from './feeds.mjs';
import { alertSettings } from './alerts.mjs';
import { Certificate, siteUrl, tlsSettings } from './cert.mjs';

const squeeze = promisify(gzip);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };
const MOUNTS = [['/vendor/', join(ROOT, 'node_modules/maplibre-gl/dist')], ['/data/', join(ROOT, 'data')], ['/', join(ROOT, 'public')]];

// Plain HTTP still serves this computer, health checks and Prometheus.
// eslint-disable-next-line security/detect-unsafe-regex -- anchored, with one short optional group
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i, OPEN = new Set(['/healthz', '/metrics']);

/** secure.url, once set, is where plain HTTP visitors are sent. */
export function createApp(store, secure = {}) {
  const handler = createHandler(store);
  return createServer((req, res) => {
    if (secure.url && !req.socket.encrypted && !LOCAL.test(req.headers.host ?? '') && !OPEN.has(req.url.split('?')[0])) {
      // Take only the path from the request, so it can never point at another site.
      const { pathname, search } = new URL(`http://x${req.url.startsWith('/') ? req.url : '/'}`);
      res.writeHead(307, { location: `${secure.url}${pathname}${search}`, 'cache-control': 'no-store', 'content-length': 0 });
      return res.end();
    }
    return handler(req, res);
  });
}

export function createHandler(store) {
  const files = new Map();
  return async (req, res) => {
    const zip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const reply = (code, type, buf, cache, packed) => {
      res.writeHead(code, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', vary: 'accept-encoding', ...(packed ? { 'content-encoding': 'gzip' } : {}), 'content-length': buf.length });
      res.end(req.method === 'HEAD' ? undefined : buf);
    };
    const send = async (code, type, body, cache = 'no-store') => {
      const buf = Buffer.from(body), packed = zip && buf.length > 1024;
      reply(code, type, packed ? await squeeze(buf) : buf, cache, packed);
    };
    const json = (code, obj) => send(code, 'application/json', JSON.stringify(obj));
    /** Built and compressed once per update, however many people are watching. */
    const shared = async (name, make) => {
      const { bodies } = store;
      if (!bodies.has(name)) bodies.set(name, (async () => { const buf = Buffer.from(JSON.stringify(make())); return { buf, zipped: await squeeze(buf) }; })());
      const { buf, zipped } = await bodies.get(name);
      reply(200, 'application/json', zip ? zipped : buf, 'no-store', zip);
    };
    try {
      if (!['GET', 'HEAD'].includes(req.method)) return await json(405, { error: 'GET only' });
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (/^\/(wall|stream)\/?$/.test(path)) path = '/index.html';
      if (path === '/dash' || path === '/dash/') path = '/dash.html';
      if (path === '/api/snapshot') { store.touch(); return await shared('snapshot', () => store.snapshot()); }
      if (path === '/api/trails') return await shared('trails', () => store.trails());
      if (path === '/api/dash') return await shared('dash', () => store.dash());
      if (path === '/api/status') return await json(200, store.status());
      if (path === '/api/alerts') return await json(200, store.alerts.view());
      if (path === '/api/replay') return await json(200, { hours: store.recorder.hours() });
      if (path.startsWith('/api/replay/')) {
        const hour = await store.recorder.hour(path.slice(12));
        return await (hour ? json(200, hour) : json(404, { error: 'Nothing was recorded for that hour' }));
      }
      if (path.startsWith('/api/plane/')) {
        const page = await store.plane(path.slice(11).toLowerCase());
        return await (page ? json(200, page) : json(404, { error: 'That aircraft is not in view' }));
      }
      if (path.startsWith('/api/airport/')) {
        const page = store.airportPage(path.slice(13).toUpperCase());
        return await (page ? json(200, page) : json(404, { error: 'No such airport' }));
      }
      if (path.startsWith('/api/area/')) {
        const code = path.slice(10).toUpperCase();
        if (!/^[A-Z]{1,2}\d[A-Z\d]?$/.test(code)) return await json(400, { error: 'Use the first half of a postcode, like BS1' });
        try { return await json(200, await store.area(code)); } catch { return await json(404, { error: 'That postcode area was not found' }); }
      }
      if (path === '/metrics') return await send(200, 'text/plain; version=0.0.4', metrics(store.snapshot(), store.status()));
      if (path === '/healthz') return await send(200, 'text/plain', 'ok\n');

      const [prefix, dir] = MOUNTS.find(([p]) => path.startsWith(p));
      const rel = path.slice(prefix.length) || 'index.html';
      const file = normalize(join(dir, rel));
      if (!file.startsWith(dir + sep) || !TYPES[extname(file)]) return await json(404, { error: 'Not found' });
      // The check above keeps this inside the three public folders.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      if (!files.has(file)) files.set(file, await readFile(file));
      return await send(200, TYPES[extname(file)], files.get(file), prefix === '/vendor/' ? 'public, max-age=86400' : 'no-cache');
    } catch (err) {
      if (err.code === 'ENOENT' || err instanceof URIError) return json(404, { error: 'Not found' });
      console.error(err);
      return res.headersSent ? res.end() : json(500, { error: 'Something went wrong' });
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8060);
  const demo = process.argv.includes('--demo');
  const file = (name, path) => (demo ? undefined : process.env[name] ?? join(ROOT, 'cache', path));
  let tls = null, source;
  try { source = sourceSettings(demo ? {} : process.env); } catch (err) { console.error(`[settings] ${err.message}`); process.exit(1); }
  try { tls = demo ? null : tlsSettings(process.env, process.env.TLS_DIR ?? join(ROOT, 'cache/tls')); } catch (err) { console.error(`[https] ${err.message}. Carrying on without HTTPS`); }
  if (tls?.domain) process.env.PUBLIC_URL ||= siteUrl(tls);
  // Sample alerts must never reach a real phone.
  let alerts = {};
  if (!demo) { try { alerts = { file: file('ALERTS_FILE', 'alerts.json'), ...alertSettings(process.env) }; } catch (err) { console.error(`[alerts] ${err.message}. Carrying on without your phone`); } }
  const feeds = demo ? await import('./demo.mjs') : undefined;
  const replayDays = Math.min(60, Math.max(1, Number(process.env.REPLAY_DAYS) || 7));
  const store = new Store({ source, feeds, alerts, replayDays, historyFile: file('HISTORY_FILE', 'history.json'), replayDir: file('REPLAY_DIR', 'replay') });
  if (demo) await feeds.prepare(store);
  const secure = {};
  const app = createApp(store, secure).listen(port, () => console.log(`uk-skies-live on http://localhost:${port}${demo ? ' (SAMPLE DATA)' : `, using ${source.name}`}`));
  store.start();
  let safe = null;
  const certificate = tls && new Certificate(tls);
  certificate?.run(async (pair) => {
    if (safe) return safe.setSecureContext(pair);
    const server = createSecureServer({ ...pair, minVersion: 'TLSv1.2' }, createHandler(store));
    await new Promise((ok, no) => {
      server.once('error', (err) => no(new Error(err.code === 'EADDRINUSE' ? `port ${tls.port} is already in use; choose another TLS_PORT` : err.code === 'EACCES' ? `not allowed to use port ${tls.port}; try TLS_PORT=8444` : err.message)));
      server.listen(tls.port, ok);
    });
    safe = server;
    if (tls.domain) secure.url = siteUrl(tls);
    console.log(`[https] open ${tls.domain ? siteUrl(tls) : `https://localhost:${tls.port}`}`);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { certificate?.stop(); safe?.close(); safe?.closeAllConnections(); app.close(); app.closeAllConnections(); await store.stop(); process.exit(0); });
}
