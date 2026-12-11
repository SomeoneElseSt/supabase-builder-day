// WMO 4677 weather interpretation codes, as returned by Open-Meteo's
// `weather_code`. Grouped into the short labels the pin sublabel shows.

export type Condition = {
  /** Short human text, e.g. "Rain". */
  text: string
  /** 0 = calm, 3 = severe. Used to rank features when capping. */
  severity: number
}

const CODE_CONDITIONS: Record<number, Condition> = {
  0: { text: 'Clear', severity: 0 },
  1: { text: 'Mainly clear', severity: 0 },
  2: { text: 'Partly cloudy', severity: 0 },
  3: { text: 'Overcast', severity: 0 },
  45: { text: 'Fog', severity: 1 },
  48: { text: 'Rime fog', severity: 1 },
  51: { text: 'Light drizzle', severity: 1 },
  53: { text: 'Drizzle', severity: 1 },
  55: { text: 'Dense drizzle', severity: 1 },
  56: { text: 'Freezing drizzle', severity: 2 },
  57: { text: 'Freezing drizzle', severity: 2 },
  61: { text: 'Light rain', severity: 1 },
  63: { text: 'Rain', severity: 2 },
  65: { text: 'Heavy rain', severity: 2 },
  66: { text: 'Freezing rain', severity: 2 },
  67: { text: 'Freezing rain', severity: 2 },
  71: { text: 'Light snow', severity: 1 },
  73: { text: 'Snow', severity: 2 },
  75: { text: 'Heavy snow', severity: 2 },
  77: { text: 'Snow grains', severity: 1 },
  80: { text: 'Light showers', severity: 1 },
  81: { text: 'Showers', severity: 2 },
  82: { text: 'Violent showers', severity: 3 },
  85: { text: 'Snow showers', severity: 2 },
  86: { text: 'Heavy snow showers', severity: 2 },
  95: { text: 'Thunderstorm', severity: 3 },
  96: { text: 'Storm with hail', severity: 3 },
  99: { text: 'Storm with hail', severity: 3 },
}

const UNKNOWN_CONDITION: Condition = { text: 'Unknown', severity: 0 }

export function conditionForCode(code: number): Condition {
  return CODE_CONDITIONS[code] ?? UNKNOWN_CONDITION
}
