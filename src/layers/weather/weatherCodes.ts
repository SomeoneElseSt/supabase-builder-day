// WMO 4677 weather interpretation codes, as returned by Open-Meteo's
// `weather_code`. Grouped into the short labels the pin sublabel shows.

export type Condition = {
  /** Short human text, e.g. "Rain". */
  text: string
  /** 0 = calm, 3 = severe. Used to rank features when capping. */
  severity: number
  /** Unicode symbol drawn on the globe; renders in Helvetica on macOS. */
  glyph: string
}

const CODE_CONDITIONS: Record<number, Condition> = {
  0: { text: 'Clear', severity: 0, glyph: '☀' },
  1: { text: 'Mainly clear', severity: 0, glyph: '☀' },
  2: { text: 'Partly cloudy', severity: 0, glyph: '☁' },
  3: { text: 'Overcast', severity: 0, glyph: '☁' },
  45: { text: 'Fog', severity: 1, glyph: '≋' },
  48: { text: 'Rime fog', severity: 1, glyph: '≋' },
  51: { text: 'Light drizzle', severity: 1, glyph: '☂' },
  53: { text: 'Drizzle', severity: 1, glyph: '☂' },
  55: { text: 'Dense drizzle', severity: 1, glyph: '☂' },
  56: { text: 'Freezing drizzle', severity: 2, glyph: '☂' },
  57: { text: 'Freezing drizzle', severity: 2, glyph: '☂' },
  61: { text: 'Light rain', severity: 1, glyph: '☂' },
  63: { text: 'Rain', severity: 2, glyph: '☂' },
  65: { text: 'Heavy rain', severity: 2, glyph: '☂' },
  66: { text: 'Freezing rain', severity: 2, glyph: '☂' },
  67: { text: 'Freezing rain', severity: 2, glyph: '☂' },
  71: { text: 'Light snow', severity: 1, glyph: '❄' },
  73: { text: 'Snow', severity: 2, glyph: '❄' },
  75: { text: 'Heavy snow', severity: 2, glyph: '❄' },
  77: { text: 'Snow grains', severity: 1, glyph: '❄' },
  80: { text: 'Light showers', severity: 1, glyph: '☂' },
  81: { text: 'Showers', severity: 2, glyph: '☂' },
  82: { text: 'Violent showers', severity: 3, glyph: '☂' },
  85: { text: 'Snow showers', severity: 2, glyph: '❄' },
  86: { text: 'Heavy snow showers', severity: 2, glyph: '❄' },
  95: { text: 'Thunderstorm', severity: 3, glyph: '⚡' },
  96: { text: 'Storm with hail', severity: 3, glyph: '⚡' },
  99: { text: 'Storm with hail', severity: 3, glyph: '⚡' },
}

const UNKNOWN_CONDITION: Condition = { text: 'Unknown', severity: 0, glyph: '·' }

export function conditionForCode(code: number): Condition {
  return CODE_CONDITIONS[code] ?? UNKNOWN_CONDITION
}
