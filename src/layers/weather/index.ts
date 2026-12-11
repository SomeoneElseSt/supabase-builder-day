// Weather layer: current conditions at ~45 major cities, one feature each.
// Upstream is Open-Meteo (no key, CORS enabled), one request for all coordinates.

import type { LayerDefinition, LayerFeature, LayerSnapshot } from '../types'
import { CITIES } from './cities'
import { fetchCurrentWeather, type WeatherReading } from './openMeteo'
import { conditionForCode } from './weatherCodes'

/** Keeps the globe readable; the city list is far below this today. */
const MAX_FEATURES = 300

const REFRESH_CADENCE_MS = 10 * 60 * 1000

function temperatureScore(reading: WeatherReading): number {
  return Math.abs(reading.current.temperatureC - 15)
}

// Deterministic: severe weather first, then the most extreme temperatures.
function rankForCap(readings: WeatherReading[]): WeatherReading[] {
  return [...readings].sort((a, b) => {
    const severityDelta =
      conditionForCode(b.current.code).severity - conditionForCode(a.current.code).severity
    if (severityDelta !== 0) return severityDelta
    const temperatureDelta = temperatureScore(b) - temperatureScore(a)
    if (temperatureDelta !== 0) return temperatureDelta
    return a.city.id.localeCompare(b.city.id)
  })
}

function capReadings(readings: WeatherReading[]): WeatherReading[] {
  if (readings.length <= MAX_FEATURES) return readings
  const kept = new Set(rankForCap(readings).slice(0, MAX_FEATURES).map((r) => r.city.id))
  return readings.filter((reading) => kept.has(reading.city.id))
}

function toFeature({ city, current }: WeatherReading): LayerFeature {
  const condition = conditionForCode(current.code)
  return {
    id: `weather:${city.id}`,
    lat: city.lat,
    lng: city.lng,
    label: city.name,
    sublabel: `${condition.text} · ${current.temperatureC.toFixed(1)}°C`,
    value: current.temperatureC,
    glyph: current.isDay || condition.glyph !== '☀' ? condition.glyph : '☾',
    meta: {
      temperatureC: current.temperatureC,
      windKph: current.windKph,
      code: current.code,
      isDay: current.isDay ? 1 : 0,
    },
  }
}

async function fetchSnapshot(signal?: AbortSignal): Promise<LayerSnapshot> {
  const readings = await fetchCurrentWeather(CITIES, signal)
  const features = capReadings(readings).map(toFeature)
  return {
    features,
    fetchedAt: Date.now(),
    source: 'Open-Meteo',
  }
}

export const weatherLayer: LayerDefinition = {
  id: 'weather',
  name: 'Weather',
  description: 'Live current conditions and temperature at major cities worldwide.',
  color: '#7dd3fc',
  cadenceMs: REFRESH_CADENCE_MS,
  fetchSnapshot,
}
