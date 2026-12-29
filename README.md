# UK Skies Live

A self-hosted live map of the aircraft over Britain and Ireland: what each one is, how high and how fast it is flying, and where its flight number usually goes. You can replay the past week, look up the sky over your own area, and open any aircraft or airport. A dashboard at `/dash` has the charts, `/wall` is a display for a spare screen, and `/stream` is the same thing for broadcasting.

![The map with sample data: coloured aircraft and their trails across Britain and Ireland](docs/screenshot.png)

*The map, with sample data.*

## Run it

Needs Node 22.9 or newer. No API keys or accounts.

```bash
npm ci
npm run check     # ask every feed once and print what came back
npm start         # http://localhost:8060
```

Or with Docker, building from this folder:

```bash
docker compose up -d --build
```

Once GitHub Actions has published an image from `main`, use `docker compose pull && docker compose up -d` instead.

Aircraft appear within a few seconds. The charts, the airport counts and the replay fill in from the moment you start it, because nobody gives away past data.

| Command | What it does |
| --- | --- |
| `npm run demo` | Runs with made-up aircraft, labelled as sample data |
| `npm test` | Runs the tests, no network needed |
| `npm run test-alert` | Sends one test message to your phone |

## Where the positions come from

Aircraft send out their position by radio, volunteers' receivers pick it up, and community services share it. Set `SOURCE` to choose one.

| `SOURCE` | Updates | Terms |
| --- | --- | --- |
| `adsb.fi` (default) | Every 10 seconds, or 30 when nobody is watching | Personal, non-commercial use |
| `adsb.lol` | Every 6 minutes, or 3 with `ADSBLOL_KEY` | Open data (ODbL) |
| `http://…/aircraft.json` | Every 5 seconds | Your own receiver's data |

**Before you broadcast or open this to the public, read the terms.** adsb.fi allows personal, non-commercial use only. If a stream could earn money, or you are not sure it counts as personal, ask adsb.fi first, or use adsb.lol or your own receiver.

adsb.lol allows 500 requests a day without a key and 1,000 with one, which is why it is slow here. People who feed it data from a receiver get 7,200 a day: then `POLL_SECONDS=25` fits.

The server does all the asking, so a hundred open browsers cost the same as one. If a service refuses, the server waits longer each time.

## What the map does

- **Movement between updates.** Each aircraft keeps its last speed and direction, then eases onto its true position when the next report arrives.
- **Kinds.** Airliners, cargo, private jets, light aircraft, helicopters, military and gliders, each with a shape and colour. Press a kind in the side panel to hide it.
- **Aircraft pages.** Click one for its height, speed, usual route and path so far. Press Follow it to keep it in view. A link such as `/?plane=400a1b` opens one directly.
- **Airport pages.** Click an airport for its landings and take-offs.
- **Colour by height, wind at 34,000 ft, day and night, streets.** Switches along the top.
- **Your area.** Type a postcode, or just its first half, for the nearest aircraft and which way to look. Only the first half ever leaves your browser.
- **Replay.** The server keeps a picture a minute for the past week. A link such as `/?replay=2026-12-28` opens a day.
- **Wall display** at `/wall`. A slow tour of the map with large readings and charts. The arrow keys change the view, and Esc leaves.
- **Live stream** at `/stream`. The same display, which never shows your area and never picks out a private aircraft by name. In OBS, add a Browser source with this address at 1920 × 1080, or 1080 × 1920 for a vertical stream. Keep the credits at the bottom in view.

![The stream page, with sample data](docs/stream.png)

## Alerts

| Alert | When |
| --- | --- |
| Emergency | An aircraft in the air sends code 7700, 7600 or 7500 in two updates running. Codes are sometimes set by mistake |
| Record | More aircraft are in the air at once than on any day so far. Starts after a week |
| Near you | A military aircraft within 15 km, or a helicopter below 1,500 ft within 4 km, of `ALERT_AREA`. **Phone only**, so visitors never see your area |

**On your computer:** press "Notify me here". It works while the page is open, and only at `localhost` or over HTTPS.

**On your phone:** this uses [ntfy](https://ntfy.sh), a free app that needs no account. Subscribe to a topic with a long name nobody would guess, copy `.env.example` to `.env`, put the same name in `NTFY_URL`, run `npm run test-alert`, then restart the server. With Docker, run `docker compose up -d` again after changing `.env`.

These alerts are for interest: do not rely on them for safety.

## Checks and deployment

GitHub Actions runs these on every branch and pull request:

| Check | What it looks at |
| --- | --- |
| Lint | ESLint and Ruff, both with security rules |
| Unit tests | On Node 22 and 24, with a minimum of 75% coverage |
| Checkov | The Dockerfile, the workflows, and any passwords or keys left in files |
| Secure code | CodeQL, on the app and the workflows. High or critical findings stop the run |
| Dependencies | Known vulnerabilities in npm packages |
| Image | Builds it, starts it locked down, opens each page, and scans it for vulnerabilities |

Only a merge to `main` deploys, and only when every check has passed. Deploying means publishing a signed image to `ghcr.io/networkwilliams/flight_tracker`, for Intel and ARM. It does not restart your copy.

## Opening it to others

Behind a Cloudflare tunnel, point the tunnel at `http://localhost:8060` and nothing else is needed. Without a tunnel, the server can get its own Let's Encrypt certificate: see `TLS_DOMAIN` in `.env.example`.

There is no login. Anyone with the address can open every page, including `/metrics`.

## Settings

Put these in a `.env` file, or set them as environment variables: `PORT` (8060), `SOURCE`, `ADSBLOL_KEY`, `POLL_SECONDS`, `REPLAY_DAYS` (7), `HISTORY_FILE` (`cache/history.json`), `REPLAY_DIR` (`cache/replay`), `ALERTS_FILE` (`cache/alerts.json`), `NTFY_URL`, `NTFY_TOKEN`, `ALERTS`, `ALERT_AREA`, `PUBLIC_URL`, `TLS_DOMAIN`, `TLS_PORT` (8444), `TLS_EMAIL`, `TLS_CERT`, `TLS_KEY`, `TLS_DIR` (`cache/tls`), `CLOUDFLARE_API_TOKEN`, `ACME_DIRECTORY`.

## How it works

```
adsb.fi, adsb.lol or a receiver  →  feeds.mjs      two overlapping circles, one reader
                                    aircraft.mjs   tidies each report and works out its kind
                                    store.mjs      follows every aircraft between updates
                                    airports.mjs   spots landings and take-offs
                                    routes.mjs     usual route for a flight number, when asked
                                    history.mjs    five-minute counts and daily totals
                                    replay.mjs     one picture a minute, an hour to a file
                                    alerts.mjs     emergency codes, records, your area
                                 →  /api/snapshot  →  the map
                                 →  /api/dash      →  the dashboard
```

**Landings and take-offs** are estimates. An aircraft coming down through 1,300 ft near an airport that then stops, or drops out of sight, counts as a landing. One climbing away from below 2,000 ft counts as a take-off. Coverage near the ground varies, so small airports are undercounted.

**Routes** are where a flight number usually goes, not today's flight plan. Any that do not fit the aircraft's position are left out.

**Missing aircraft.** Some light and military aircraft do not send their position.

## API

- `GET /api/snapshot`: every aircraft, the counts and the busiest airports
- `GET /api/trails`: the last few minutes of each path
- `GET /api/plane/400a1b`: one aircraft, its path and route
- `GET /api/airport/EGLL`: one airport's last 24 hours
- `GET /api/replay`: hours that can be replayed, in UTC; `GET /api/replay/2026-12-28T17`: one of them
- `GET /api/dash`, `/api/status`, `/api/alerts`, `/api/area/BS1`, `/healthz`
- `GET /metrics`: Prometheus format, for Grafana

```yaml
- job_name: uk-skies
  scrape_interval: 60s
  static_configs: [{ targets: ["localhost:8060"] }]
```

Try `ukskies_aircraft_flying{kind="airline"}`.

To refresh the airport list, see the top of `scripts/build_airports.py`.

## Licence

Code: [MIT](LICENSE). Data keeps its own licences: see [NOTICE.md](NOTICE.md). Not for navigation.
