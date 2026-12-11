// Callsign -> route lookups against adsbdb (keyless, CORS: *). Never blocks a snapshot:
// lookups run in the background and their results show up on the next refresh.

const ROUTE_ENDPOINT = 'https://api.adsbdb.com/v0/callsign/'
const MAX_LOOKUPS_PER_REFRESH = 40

export type FlightRoute = { from: string; to: string; airline: string | null }

type Airport = { iata_code?: string | null; icao_code?: string | null }
type RouteResponse = {
  response?: {
    flightroute?: {
      airline?: { name?: string | null } | null
      origin?: Airport | null
      destination?: Airport | null
    }
  } | string
}

/** null = looked up, no route known. Missing = not looked up yet. */
const routeCache = new Map<string, FlightRoute | null>()
const inFlight = new Set<string>()

function airportCode(airport: Airport | null | undefined): string | null {
  return airport?.iata_code || airport?.icao_code || null
}

function parseRoute(body: RouteResponse): FlightRoute | null {
  if (typeof body.response !== 'object') return null
  const route = body.response.flightroute
  const from = airportCode(route?.origin)
  const to = airportCode(route?.destination)
  if (!from || !to) return null
  return { from, to, airline: route?.airline?.name ?? null }
}

async function lookupRoute(callsign: string): Promise<void> {
  inFlight.add(callsign)
  const response = await fetch(ROUTE_ENDPOINT + encodeURIComponent(callsign)).catch(() => null)
  inFlight.delete(callsign)
  // 404 means adsbdb has no route: cache that. Network/5xx errors stay uncached for a retry.
  if (response?.status === 404) {
    routeCache.set(callsign, null)
    return
  }
  if (!response?.ok) return
  const body = (await response.json().catch(() => ({}))) as RouteResponse
  routeCache.set(callsign, parseRoute(body))
}

export function cachedRoute(callsign: string | null): FlightRoute | null {
  if (!callsign) return null
  return routeCache.get(callsign) ?? null
}

/** Fire-and-forget: start lookups for up to MAX_LOOKUPS_PER_REFRESH unseen callsigns. */
export function requestRoutes(callsigns: (string | null)[]): void {
  let started = 0
  for (const callsign of callsigns) {
    if (started >= MAX_LOOKUPS_PER_REFRESH) return
    if (!callsign || routeCache.has(callsign) || inFlight.has(callsign)) continue
    void lookupRoute(callsign)
    started += 1
  }
}

/** Look up one callsign now (cached), for the clicked-flight card. */
export async function fetchRoute(callsign: string | null): Promise<FlightRoute | null> {
  if (!callsign) return null
  if (!routeCache.has(callsign)) await lookupRoute(callsign)
  return routeCache.get(callsign) ?? null
}
