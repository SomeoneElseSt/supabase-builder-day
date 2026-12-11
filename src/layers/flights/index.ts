import type { LayerDefinition, LayerFeature } from '../types'
import { cachedRoute, requestRoutes } from './routes'

/** adsb.lol point query: the API caps the radius at 250 nautical miles. */
const RADIUS_NM = 250
const CADENCE_MS = 60_000
const MAX_FEATURES = 400
/** Positions older than this are dropped so the globe shows current traffic. */
const MAX_POSITION_AGE_S = 45
/** Space out the region requests so a poll does not arrive as one 8-request burst. */
const STAGGER_MS = 300
// Browser requests go through the now-proxy Edge Function: adsb.lol sends no CORS headers.
const ENDPOINT =
  'https://savnfommsrafniqowvrq.supabase.co/functions/v1/now-proxy?path=/v2/point'

/**
 * Busiest airspace on the planet, one point query each, fetched in parallel.
 * Eight 250 nm discs cover most of the traffic in Europe, North America and Asia.
 */
const REGIONS: { lat: number; lon: number }[] = [
  { lat: 40.7, lon: -74.0 }, // New York
  { lat: 41.9, lon: -87.6 }, // Chicago
  { lat: 34.0, lon: -118.2 }, // Los Angeles
  { lat: 51.5, lon: -0.5 }, // London
  { lat: 50.0, lon: 8.5 }, // Frankfurt
  { lat: 25.2, lon: 55.3 }, // Dubai
  { lat: 35.7, lon: 139.7 }, // Tokyo
  { lat: 31.2, lon: 121.5 }, // Shanghai
]

type Aircraft = {
  hex: string
  flight?: string
  r?: string
  t?: string
  alt_baro?: number | 'ground'
  alt_geom?: number
  gs?: number
  track?: number
  squawk?: string
  lat?: number
  lon?: number
  seen_pos?: number
}

type PointResponse = {
  ac?: Aircraft[] | null
  now?: number
}

function regionUrl(region: { lat: number; lon: number }): string {
  return `${ENDPOINT}/${region.lat}/${region.lon}/${RADIUS_NM}`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchRegion(
  region: { lat: number; lon: number },
  index: number,
  signal?: AbortSignal,
): Promise<Aircraft[]> {
  if (index > 0) await sleep(index * STAGGER_MS)
  const response = await fetch(regionUrl(region), {
    signal,
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`adsb.lol responded ${response.status} for ${region.lat},${region.lon}`)
  }
  const body = (await response.json()) as PointResponse
  return body.ac ?? []
}

/**
 * Fan out over every region. Partial failures are tolerated as long as at least
 * one region answered; a total failure surfaces the real upstream error.
 */
async function fetchRegions(signal?: AbortSignal): Promise<Aircraft[]> {
  const results = await Promise.allSettled(
    REGIONS.map((region, index) => fetchRegion(region, index, signal)),
  )
  const aircraft: Aircraft[] = []
  const errors: unknown[] = []
  for (const result of results) {
    if (result.status === 'fulfilled') {
      aircraft.push(...result.value)
      continue
    }
    errors.push(result.reason)
  }
  if (aircraft.length === 0 && errors.length > 0) {
    const reason = errors[0] instanceof Error ? errors[0].message : String(errors[0])
    throw new Error(`adsb.lol returned no data (${reason})`)
  }
  return aircraft
}

/** Same aircraft is visible from several discs: keep the freshest position per hex. */
function mergeByHex(aircraft: Aircraft[]): Aircraft[] {
  const byHex = new Map<string, Aircraft>()
  for (const plane of aircraft) {
    if (!plane.hex) continue
    const seen = byHex.get(plane.hex)
    if (!seen || positionAge(plane) < positionAge(seen)) {
      byHex.set(plane.hex, plane)
    }
  }
  return [...byHex.values()]
}

function positionAge(plane: Aircraft): number {
  return plane.seen_pos ?? Number.POSITIVE_INFINITY
}

function altitudeFt(plane: Aircraft): number | null {
  if (plane.alt_baro === 'ground') return null
  if (typeof plane.alt_baro === 'number') return plane.alt_baro
  if (typeof plane.alt_geom === 'number') return plane.alt_geom
  return null
}

function callsign(plane: Aircraft): string | null {
  const raw = (plane.flight ?? '').trim()
  if (raw.length === 0 || /^0+$/.test(raw)) return null
  return raw
}

function isRenderable(plane: Aircraft): boolean {
  if (!Number.isFinite(plane.lat) || !Number.isFinite(plane.lon)) return false
  return positionAge(plane) <= MAX_POSITION_AGE_S
}

/** Rank airborne, identified aircraft above anonymous or parked ones. */
function interestScore(plane: Aircraft): number {
  let score = 0
  if (callsign(plane)) score += 4
  if (altitudeFt(plane) !== null) score += 2
  if (typeof plane.gs === 'number') score += 1
  if (typeof plane.track === 'number') score += 1
  return score
}

function compareInterest(a: Aircraft, b: Aircraft): number {
  const byScore = interestScore(b) - interestScore(a)
  if (byScore !== 0) return byScore
  const byFreshness = positionAge(a) - positionAge(b)
  if (byFreshness !== 0) return byFreshness
  return a.hex.localeCompare(b.hex)
}

function formatAltitude(plane: Aircraft): string {
  if (plane.alt_baro === 'ground') return 'on ground'
  const ft = altitudeFt(plane)
  if (ft === null) return 'altitude unknown'
  return `${groupThousands(Math.round(ft))} ft`
}

function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function toFeature(plane: Aircraft): LayerFeature {
  const cs = callsign(plane)
  const altitude = plane.alt_baro === 'ground' ? 0 : altitudeFt(plane)
  const route = cachedRoute(cs)
  return {
    id: plane.hex,
    lat: plane.lat as number,
    lng: plane.lon as number,
    label: cs ?? plane.r ?? plane.hex.toUpperCase(),
    sublabel: formatAltitude(plane),
    value: altitude ?? undefined,
    glyph: '✈',
    meta: {
      ...(route ? { from: route.from, to: route.to, airline: route.airline } : {}),
      callsign: cs,
      altitude: altitudeFt(plane),
      groundSpeed: typeof plane.gs === 'number' ? Math.round(plane.gs) : null,
      heading: typeof plane.track === 'number' ? Math.round(plane.track) : null,
      onGround: plane.alt_baro === 'ground' ? 'yes' : 'no',
      type: plane.t ?? null,
      registration: plane.r ?? null,
      squawk: plane.squawk ?? null,
    },
  }
}

export const flightsLayer: LayerDefinition = {
  id: 'flights',
  name: 'Flights',
  description: 'Live aircraft positions, altitude, speed and heading from the adsb.lol ADS-B network.',
  color: '#38bdf8',
  cadenceMs: CADENCE_MS,
  async fetchSnapshot(signal) {
    const merged = mergeByHex(await fetchRegions(signal))
    const features = merged
      .filter(isRenderable)
      .sort(compareInterest)
      .slice(0, MAX_FEATURES)
      .map(toFeature)
    requestRoutes(features.map((feature) => feature.meta?.callsign as string | null))
    return {
      features,
      fetchedAt: Date.now(),
      source: 'adsb.lol',
    }
  },
}
