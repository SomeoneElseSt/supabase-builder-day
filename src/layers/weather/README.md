# Weather layer

Current conditions at ~45 major world cities, one pin per city.

## Upstream

- **Endpoint:** `GET https://api.open-meteo.com/v1/forecast`
- **Key:** none required.
- **One request for every city** (Open-Meteo accepts comma-separated coordinates and answers with one object per coordinate, in request order):

```
https://api.open-meteo.com/v1/forecast
  ?latitude=51.5072,48.8566,...
  &longitude=-0.1276,2.3522,...
  &current=temperature_2m,weather_code,wind_speed_10m,is_day
```

The response is a JSON array (a bare object for a single coordinate). Each entry has
`current: { time, interval, temperature_2m, weather_code, wind_speed_10m, is_day }`
in °C and km/h. Coordinates are snapped by Open-Meteo to its model grid, so the
returned `latitude`/`longitude` differ slightly from the city centre; features use
the real city coordinates from `cities.ts`.

## Fields mapped

| Upstream | Feature |
| --- | --- |
| `city.name` | `label` |
| `<condition> · <temp>°C` | `sublabel` |
| `temperature_2m` | `value` (temperature in °C, for color) |
| `temperature_2m` | `meta.temperatureC` |
| `wind_speed_10m` | `meta.windKph` |
| `weather_code` | `meta.code` (WMO 4677) |
| `is_day` | `meta.isDay` (`1` day / `0` night) |

`weather_code` is mapped to short text in `weatherCodes.ts` (Clear, Partly cloudy,
Overcast, Fog, Drizzle, Rain, Snow, Showers, Thunderstorm, Storm with hail).

Feature ids are `weather:<city-slug>`.

## Refresh cadence

`cadenceMs = 10 minutes` (600 000). Open-Meteo's `current` block updates on a
15-minute model interval (`current.interval: 900`), so 10 minutes keeps the
globe feeling live without hitting the free API more often than the data changes.

## Feature cap

`MAX_FEATURES = 300` in `index.ts`. The city list is only 45, so nothing is
dropped today; if it grows, the cap keeps severe weather first, then the most
extreme temperatures, deterministically, and restores the original city order.

## CORS

Verified from the shell:

```
curl -s -D - -o /dev/null -H 'Origin: http://localhost:5173' \
  'https://api.open-meteo.com/v1/forecast?latitude=51.5072&longitude=-0.1276&current=temperature_2m,weather_code,wind_speed_10m,is_day'
HTTP/1.1 200 OK
access-control-allow-origin: *
access-control-allow-methods: GET, POST, OPTIONS
```

`access-control-allow-origin: *` is present, so the browser can call it directly.
No proxy needed.

## Real sample

From a live fetch of all 45 cities (2026-12-11T03:18Z):

```json
{
  "id": "weather:london", "lat": 51.5072, "lng": -0.1276,
  "label": "London", "sublabel": "Overcast · 7.8°C", "value": 7.8,
  "meta": { "temperatureC": 7.8, "windKph": 10.4, "code": 3, "isDay": 0 }
}
```

Observed temperature range across the 45 cities: -19.0 °C (Ulaanbaatar) to
31.9 °C (Jakarta).

## Failure behaviour

If the request fails, or Open-Meteo answers with a non-2xx status or a shape
that does not match the requested coordinates, `fetchSnapshot` throws an
`Error`. Cities missing a `current` block are skipped (never filled with
placeholder values); if none are valid, it throws. No mock data is ever returned.
