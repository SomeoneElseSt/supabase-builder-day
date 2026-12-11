// Upstream client for the radio-browser.info community API (no key required).
// Docs: https://api.radio-browser.info/ - mirrors are listed at /json/servers.

export type RadioStation = {
  stationuuid: string
  name: string
  url: string
  url_resolved: string
  homepage: string
  favicon: string
  tags: string
  country: string
  countrycode: string
  state: string
  language: string
  votes: number
  codec: string
  bitrate: number
  geo_lat: number | null
  geo_long: number | null
}

const SERVERS_URL = 'https://all.api.radio-browser.info/json/servers'

// Known public mirrors, tried after whatever /json/servers discovers.
const FALLBACK_HOSTS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
]

const STATIONS_PATH =
  '/json/stations/search?has_geo_info=true&hidebroken=true&order=votes&reverse=true&limit=500'

const JSON_ACCEPT = { Accept: 'application/json' }

/** Discover live mirrors, always followed by the known fallbacks. */
async function resolveHosts(signal?: AbortSignal): Promise<string[]> {
  const hosts: string[] = []
  try {
    const response = await fetch(SERVERS_URL, { signal, headers: JSON_ACCEPT })
    if (response.ok) {
      const servers = (await response.json()) as { name?: string }[]
      for (const server of servers) {
        if (server.name) hosts.push(`https://${server.name}`)
      }
    }
  } catch {
    // Discovery is best-effort; the fallback mirrors below still get a chance.
  }
  for (const host of FALLBACK_HOSTS) hosts.push(host)
  return [...new Set(hosts)]
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Fetch the most-voted geolocated stations, failing over between mirrors. */
export async function fetchStations(signal?: AbortSignal): Promise<RadioStation[]> {
  const hosts = await resolveHosts(signal)
  const failures: string[] = []
  for (const host of hosts) {
    try {
      const response = await fetch(`${host}${STATIONS_PATH}`, { signal, headers: JSON_ACCEPT })
      if (!response.ok) {
        failures.push(`${host}: HTTP ${response.status}`)
        continue
      }
      const data: unknown = await response.json()
      if (!Array.isArray(data) || data.length === 0) {
        failures.push(`${host}: empty response`)
        continue
      }
      return data as RadioStation[]
    } catch (error) {
      if (signal?.aborted) throw error
      failures.push(`${host}: ${errorMessage(error)}`)
    }
  }
  throw new Error(`radio-browser.info unreachable (${failures.join('; ')})`)
}
