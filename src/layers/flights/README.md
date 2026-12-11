# Flights layer

Live aircraft positions from the community ADS-B network [adsb.lol](https://adsb.lol).

`src/layers/flights/index.ts` exports `flightsLayer: LayerDefinition`.

## Endpoints

```
GET https://api.adsb.lol/v2/point/<lat>/<lon>/<radiusNm>
```

- No API key. The API caps `radiusNm` at **250** (500 nm returns `403`).
- We fan out **8 point queries in parallel** over the busiest airspace and merge
  them, deduplicated by `hex`:

  | region | lat | lon |
  | --- | --- | --- |
  | New York | 40.7 | -74.0 |
  | Chicago | 41.9 | -87.6 |
  | Los Angeles | 34.0 | -118.2 |
  | London | 51.5 | -0.5 |
  | Frankfurt | 50.0 | 8.5 |
  | Dubai | 25.2 | 55.3 |
  | Tokyo | 35.7 | 139.7 |
  | Shanghai | 31.2 | 121.5 |

- Each response is `{ ac: Aircraft[], msg, now, total, ctime, ptime }`; `now` is
  epoch **ms**, `ac` is the aircraft list.
- Requests are staggered by 300 ms to avoid arriving as one 8-request burst
  (see Rate limit).

Rejected alternatives, tested from this machine:

- `https://api.airplanes.live/v2/point/...` - sends `access-control-allow-origin: *`
  but now answers `403 {"message":"Missing or invalid API key"}`.
- `https://opensky-network.org/api/states/all` - one global request works
  (971 KB, thousands of aircraft), but it only sends
  `Access-Control-Allow-Origin: https://opensky-network.org`, and anonymous
  accounts are heavily rate limited, so it cannot sustain a 15 s cadence.
- `https://api.adsb.lol/v2/all` - does not exist (`400`, empty body).

## CORS status: NOT available

```
$ curl -sI -H 'Origin: http://localhost:5173' 'https://api.adsb.lol/v2/point/51.5/-0.5/250'
HTTP/2 200
content-type: application/json
cache-control: no-store
# no access-control-* headers at all
$ curl -s -X OPTIONS -H 'Origin: http://localhost:5173' \
    -H 'Access-Control-Request-Method: GET' 'https://api.adsb.lol/v2/point/51.5/-0.5/250'
HTTP/2 405        # preflight unsupported
```

A browser `fetch` from the Vite dev origin (`http://localhost:5173`) will be
blocked by CORS. The layer is implemented with the native `fetch` anyway and
needs a **proxy** in front of adsb.lol - a Supabase Edge Function that forwards
to `https://api.adsb.lol/v2/point/...` and returns the JSON with
`Access-Control-Allow-Origin` - or the data will never reach the browser.
No data is ever faked: if the upstream is unreachable, `fetchSnapshot` throws
a real error.

## Fields mapped

`Aircraft` -> `LayerFeature`:

| upstream | feature | notes |
| --- | --- | --- |
| `hex` | `id` | ICAO hex, lowercase; also the dedupe key |
| `lat`, `lon` | `lat`, `lng` | required |
| `flight` | `label` | trimmed callsign; empty or all-zero (`"00000000"`) rejected |
| `r` | `label` fallback, `meta.registration` | registration when there is no callsign |
| `alt_baro` / `alt_geom` | `value`, `meta.altitude` | feet; `alt_baro: "ground"` -> `value: 0`, `meta.altitude: null` |
| `alt_baro` | `sublabel` | e.g. `"37,000 ft"`, `"on ground"`, `"altitude unknown"` |
| `gs` | `meta.groundSpeed` | knots, rounded |
| `track` | `meta.heading` | degrees, rounded |
| `t` | `meta.type` | ICAO aircraft type, e.g. `B38M` |
| `squawk` | `meta.squawk` | transponder code |
| `alt_baro === "ground"` | `meta.onGround` | `"yes"` / `"no"` |
| `seen_pos` | - | position age in seconds; drops stale entries and picks the freshest copy when an aircraft is seen from several discs |

`meta` keys are always present: `callsign`, `altitude`, `groundSpeed`,
`heading`, `onGround`, `type`, `registration`, `squawk`.

No `imageUrl` and no `url` are produced.

## Selection and cap

After merging, aircraft without a finite position or with `seen_pos > 45 s` are
dropped. The rest are sorted by a deterministic interest score
(callsign +4, altitude +2, ground speed +1, heading +1), then by freshness, then
by hex, and capped at **400** features. In a real fetch: 400 features, all
unique, all with a callsign.

## Refresh cadence

`cadenceMs = 15_000` (15 s), as specified. ADS-B positions update several times
per second, so 15 s keeps traffic visibly moving while staying well inside the
API's request budget: 8 requests every 15 s was verified sustainable over
multiple consecutive polls.

## Rate limit (observed)

The API uses a burst bucket: a double burst of 16 requests within 2 s returned
`429` for ~30-35 s afterwards. 8 requests every 15 s (staggered) returned `200`
across all regions in repeated tests. The layer tolerates partial failures (it
merges whatever regions answered) and throws only when no region returns data.

## Real sample

From `curl 'https://api.adsb.lol/v2/point/51.5/-0.5/250'` (trimmed):

```json
{
  "hex": "ab4c1d",
  "flight": "DAL82   ",
  "r": "N827NW",
  "t": "A333",
  "alt_baro": 38000,
  "alt_geom": 38550,
  "gs": 531.2,
  "track": 112.7,
  "squawk": "6306",
  "category": "A5",
  "lat": 52.923248,
  "lon": -6.811447,
  "seen_pos": 0.513
}
```

Becomes:

```json
{
  "id": "ab4c1d",
  "lat": 52.923248,
  "lng": -6.811447,
  "label": "DAL82",
  "sublabel": "38,000 ft",
  "value": 38000,
  "meta": {
    "callsign": "DAL82",
    "altitude": 38000,
    "groundSpeed": 531,
    "heading": 113,
    "onGround": "no",
    "type": "A333",
    "registration": "N827NW",
    "squawk": "6306"
  }
}
```

## Notes for the app shell

- `id: "flights"`, `name: "Flights"`, color `#38bdf8`, `cadenceMs: 15000`.
- A CORS proxy is required for the browser; the upstream URL lives in
  `ENDPOINT` in `index.ts` and would be the only thing to repoint.
- A poll takes ~1.3-2.5 s for all 8 regions.
