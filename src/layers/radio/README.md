# Radio stations layer

Internet radio stations from the [radio-browser.info](https://api.radio-browser.info/)
community database, pinned where they broadcast. No API key.

## Endpoints

- Server discovery: `https://all.api.radio-browser.info/json/servers`
- Stations:
  `https://de1.api.radio-browser.info/json/stations/search?has_geo_info=true&hidebroken=true&order=votes&reverse=true&limit=500`

`api.ts` asks `/json/servers` for live mirrors and then tries them in order,
followed by the known mirrors `de1`, `fi1` and `at1` as fallbacks. If every
mirror fails, `fetchSnapshot` throws a real `Error` - it never returns
placeholder data.

## Fields mapped

Only stations with a usable `geo_lat`/`geo_long` (finite, in range) and a
non-empty `name` are kept.

| LayerFeature | Source |
| --- | --- |
| `id` | `stationuuid` |
| `lat`, `lng` | `geo_lat`, `geo_long` |
| `label` | `name` (whitespace collapsed, truncated to 56 chars) |
| `sublabel` | `country` + first `tags` entry, e.g. `Germany · jazz` |
| `value` | `bitrate` when > 0, otherwise `votes` |
| `imageUrl` | `favicon` - `https://` kept as-is, `http://` upgraded to `https://` on the same host, anything else dropped |
| `url` | `url_resolved`, else `url`, else `homepage` |
| `meta` | `country`, `countrycode`, `state`, `tags`, `codec`, `bitrate`, `votes`, `language`, `homepage` |

The 500 fetched stations are deduplicated by `stationuuid` and by coordinate
rounded to 3 decimals (the API is sorted by votes, so the most-voted station at
a place wins). The result is capped to **300 features** for rendering; a real
fetch currently yields 387 unique locations, so the cap keeps the 300 most-voted.

## Refresh cadence

`cadenceMs = 5 minutes`. Station metadata changes slowly (votes, favicon,
bitrate), the payload is ~620 KB, and a typical fetch takes ~2 s - so 5 minutes
keeps the layer fresh without hammering a volunteer-run API or stalling the UI.

## CORS

Verified from the shell (2026-12-11):

```
$ curl -s -D - -o /dev/null -H 'Origin: http://localhost:5173' \
  'https://de1.api.radio-browser.info/json/stations/search?...'
HTTP/2 200
access-control-allow-origin: *
access-control-allow-headers: origin, x-requested-with, content-type, User-Agent
access-control-allow-methods: GET,POST
content-type: application/json
```

The API sends `access-control-allow-origin: *`, so the layer works directly from
the browser. No proxy needed. (A `HEAD` request returns 404 on this API, but GET
returns 200 - the browser only ever issues GET here.)

## Sample (real response, trimmed)

```json
{
  "stationuuid": "9617a958-0601-11e8-ae97-52543be04c81",
  "name": "Radio Paradise Main Mix (EU) 320k AAC",
  "url_resolved": "http://stream-uk1.radioparadise.com/aac-320",
  "homepage": "https://radioparadise.com/",
  "favicon": "https://radioparadise.com/apple-touch-icon.png",
  "tags": "california,eclectic,free,internet,non-commercial,paradise,radio",
  "country": "The United States Of America",
  "countrycode": "US",
  "votes": 326308,
  "codec": "AAC",
  "bitrate": 320,
  "geo_lat": 40.785114,
  "geo_long": -124.183922
}
```

becomes

```json
{
  "id": "9617a958-0601-11e8-ae97-52543be04c81",
  "lat": 40.785114,
  "lng": -124.183922,
  "label": "Radio Paradise Main Mix (EU) 320k AAC",
  "sublabel": "The United States Of America · california",
  "value": 320,
  "imageUrl": "https://radioparadise.com/apple-touch-icon.png",
  "url": "http://stream-uk1.radioparadise.com/aac-320"
}
```

## Notes for the app shell

- Favicons are third-party and often broken - render `<img onError>` to hide a
  failed image instead of showing a broken icon.
- `http://` favicons are upgraded to `https://`; some hosts do not serve https,
  in which case the image simply fails to load and is hidden (never mixed
  content).
- `url` may be a raw stream (`http://...:8000/stream`) or a homepage; both open
  fine via the feature's link.
