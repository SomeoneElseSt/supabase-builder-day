import type { LayerDefinition, LayerFeature } from '../types'
import { cachedRoute, requestRoutes } from './routes'

/** adsb.lol point query: the API caps the radius at 250 nautical miles. */
const RADIUS_NM = 250
/** adsb.lol burst-buckets requests: fewer calls per poll keeps us out of 429 territory. */
const CADENCE_MS = 60_000
const MAX_FEATURES = 400
/** Positions older than this are dropped so the globe shows current traffic. */
const MAX_POSITION_AGE_S = 45
/** Rotate through the regions so each poll only spends two upstream requests. */
const REGIONS_PER_POLL = 2
/** Space out the region requests so a poll does not arrive as a burst. */
const STAGGER_MS = 800
/** Exponential backoff after failures: 30 s, 1 min, 2 min, capped at 5 min. */
const BASE_BACKOFF_MS = 30_000
const MAX_BACKOFF_MS = 300_000
// Browser requests go through the now-proxy Edge Function: adsb.lol sends no CORS headers.
const ENDPOINT =
  'https://savnfommsrafniqowvrq.supabase.co/functions/v1/now-proxy?path=/v2/point'

/**
 * Busiest airspace on the planet, one point query each, fetched in parallel.
 * Eight 250 nm discs cover most of the traffic in Europe, North America and Asia.
 */
const REGIONS: { lat: number; lon: number }[] = [
  { lat: 40.7, lon: -74.0 }, // New York
  { lat: 34.0, lon: -118.2 }, // Los Angeles
  { lat: 51.5, lon: -0.5 }, // London
  { lat: 35.7, lon: 139.7 }, // Tokyo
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

type RegionError = Error & { status?: number; retryAfterMs?: number }

function regionError(status: number, region: { lat: number; lon: number }, retryAfter: string | null): RegionError {
  const error: RegionError = new Error(
    `adsb.lol responded ${status} for ${region.lat},${region.lon}`,
  )
  error.status = status
  const seconds = Number(retryAfter)
  if (Number.isFinite(seconds) && seconds > 0) error.retryAfterMs = seconds * 1000
  return error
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
  if (!response.ok) throw regionError(response.status, region, response.headers.get('retry-after'))
  const body = (await response.json()) as PointResponse
  return body.ac ?? []
}

/**
 * Fan out over the regions of this poll. Partial failures are tolerated as long
 * as at least one region answered; a total failure surfaces the real upstream error.
 */
async function fetchRegions(
  regions: { lat: number; lon: number }[],
  signal?: AbortSignal,
): Promise<Aircraft[]> {
  const results = await Promise.allSettled(
    regions.map((region, index) => fetchRegion(region, index, signal)),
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
    const first = errors[0] as RegionError
    const failure: RegionError = new Error(
      `adsb.lol returned no data (${first instanceof Error ? first.message : String(first)})`,
    )
    failure.status = first?.status
    failure.retryAfterMs = first?.retryAfterMs
    throw failure
  }
  return aircraft
}

/** Round-robin cursor over REGIONS, so consecutive polls cover different airspace. */
let regionCursor = 0
/** Consecutive failed polls; drives the backoff window. */
let consecutiveFailures = 0
/** Epoch ms before which no upstream request is attempted. */
let backoffUntil = 0
/** Last snapshot that actually came from adsb.lol, replayed while rate limited. */
let lastGood: { features: LayerFeature[]; fetchedAt: number } | null = null

function nextRegions(): { lat: number; lon: number }[] {
  const picked: { lat: number; lon: number }[] = []
  for (let offset = 0; offset < REGIONS_PER_POLL; offset++) {
    picked.push(REGIONS[(regionCursor + offset) % REGIONS.length])
  }
  regionCursor = (regionCursor + REGIONS_PER_POLL) % REGIONS.length
  return picked
}

function nextBackoffMs(error: RegionError): number {
  const exponential = BASE_BACKOFF_MS * 2 ** Math.max(0, consecutiveFailures - 1)
  const capped = Math.min(exponential, MAX_BACKOFF_MS)
  // A Retry-After from the upstream always wins when it asks for longer.
  return Math.max(capped, error.retryAfterMs ?? 0)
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
    if (lastGood && Date.now() < backoffUntil) {
      return { ...lastGood, source: 'adsb.lol (rate limited, last known positions)' }
    }

    let aircraft: Aircraft[]
    try {
      aircraft = await fetchRegions(nextRegions(), signal)
    } catch (error) {
      if (signal?.aborted) throw error
      consecutiveFailures++
      backoffUntil = Date.now() + nextBackoffMs(error as RegionError)
      // A cached snapshot is real data: serve it instead of blanking the layer.
      if (lastGood) return { ...lastGood, source: 'adsb.lol (rate limited, last known positions)' }
      throw error
    }

    consecutiveFailures = 0
    backoffUntil = 0
    const merged = mergeByHex(aircraft)
    const features = merged
      .filter(isRenderable)
      .sort(compareInterest)
      .slice(0, MAX_FEATURES)
      .map(toFeature)
    if (features.length > 0) lastGood = { features, fetchedAt: Date.now() }
    requestRoutes(features.map((feature) => feature.meta?.callsign as string | null))
    return {
      features,
      fetchedAt: Date.now(),
      source: 'adsb.lol',
    }
  },
}
