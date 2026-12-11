// Open-Meteo current-conditions client.
// Docs: https://open-meteo.com/en/docs
// No API key, CORS enabled, one request can carry many coordinates.

import type { City } from './cities'

export const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast'
export const CURRENT_FIELDS = ['temperature_2m', 'weather_code', 'wind_speed_10m', 'is_day'] as const

export type CurrentWeather = {
  temperatureC: number
  windKph: number
  code: number
  isDay: boolean
}

export type WeatherReading = {
  city: City
  current: CurrentWeather
}

type OpenMeteoCurrent = {
  temperature_2m?: number
  weather_code?: number
  wind_speed_10m?: number
  is_day?: number
}

type OpenMeteoLocation = {
  latitude?: number
  longitude?: number
  current?: OpenMeteoCurrent
}

export function buildForecastUrl(cities: readonly City[]): string {
  const params = new URLSearchParams({
    latitude: cities.map((city) => city.lat).join(','),
    longitude: cities.map((city) => city.lng).join(','),
    current: CURRENT_FIELDS.join(','),
  })
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`
}

// Open-Meteo returns one object per requested coordinate, in request order,
// or a bare object when only one coordinate was asked for.
function toLocations(payload: unknown): OpenMeteoLocation[] {
  if (Array.isArray(payload)) return payload as OpenMeteoLocation[]
  if (payload !== null && typeof payload === 'object') return [payload as OpenMeteoLocation]
  return []
}

function toCurrentWeather(location: OpenMeteoLocation): CurrentWeather | null {
  const current = location.current
  if (current === undefined) return null
  const { temperature_2m, weather_code, wind_speed_10m, is_day } = current
  if (temperature_2m === undefined || weather_code === undefined) return null
  if (!Number.isFinite(temperature_2m) || !Number.isFinite(weather_code)) return null
  return {
    temperatureC: round1(temperature_2m),
    windKph: Number.isFinite(wind_speed_10m) ? round1(wind_speed_10m ?? 0) : 0,
    code: weather_code,
    isDay: is_day === 1,
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export async function fetchCurrentWeather(
  cities: readonly City[],
  signal?: AbortSignal,
): Promise<WeatherReading[]> {
  const response = await fetch(buildForecastUrl(cities), { signal })
  if (!response.ok) {
    throw new Error(`Open-Meteo responded ${response.status} ${response.statusText}`)
  }
  const locations = toLocations(await response.json())
  if (locations.length !== cities.length) {
    throw new Error(
      `Open-Meteo returned ${locations.length} locations for ${cities.length} coordinates`,
    )
  }
  const readings: WeatherReading[] = []
  for (const [index, city] of cities.entries()) {
    const current = toCurrentWeather(locations[index])
    if (current === null) continue
    readings.push({ city, current })
  }
  if (readings.length === 0) {
    throw new Error('Open-Meteo returned no current conditions for any city')
  }
  return readings
}
