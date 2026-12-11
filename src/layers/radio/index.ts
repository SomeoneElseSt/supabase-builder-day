import type { LayerDefinition, LayerFeature, LayerSnapshot } from '../types'
import { fetchStations, type RadioStation } from './api'

// Keep the globe readable: a few hundred pins, never the full 500-station payload.
const MAX_FEATURES = 300
const CADENCE_MS = 5 * 60 * 1000
const MAX_LABEL_LENGTH = 56
const MAX_SUBLABEL_LENGTH = 56
const LABEL_SEPARATOR = ' · '

function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 1).trimEnd()}…`
}

function firstTag(tags: string): string {
  for (const tag of cleanText(tags).split(',')) {
    const trimmed = tag.trim()
    if (trimmed) return trimmed
  }
  return ''
}

// Favicons must never produce mixed content: https is kept, http is upgraded to
// https on the same host (the renderer should hide images that fail to load).
function safeFavicon(favicon: string): string | undefined {
  const value = cleanText(favicon)
  if (value.startsWith('https://')) return value
  if (value.startsWith('http://')) return `https://${value.slice('http://'.length)}`
  return undefined
}

function safeUrl(...candidates: string[]): string | undefined {
  for (const candidate of candidates) {
    const value = cleanText(candidate)
    if (value.startsWith('https://') || value.startsWith('http://')) return value
  }
  return undefined
}

// Ordered: the first rule whose keyword appears in the station's tags wins.
const GLYPH_RULES: ReadonlyArray<{ glyph: string; keywords: string[] }> = [
  { glyph: '◉', keywords: ['news', 'talk', 'sport', 'public radio', 'information', 'noticias', 'nachrichten'] },
  { glyph: '☊', keywords: ['jazz', 'blues', 'soul', 'swing'] },
  { glyph: '♬', keywords: ['electronic', 'techno', 'house', 'trance', 'dance', 'edm', 'ambient', 'lounge', 'chill'] },
  { glyph: '◈', keywords: ['rock', 'metal', 'punk', 'alternative', 'indie', 'grunge'] },
  { glyph: '♫', keywords: ['pop', 'hits', 'top 40', 'charts', '80s', '90s'] },
]
const DEFAULT_GLYPH = '♪'

function stationGlyph(tags: string): string {
  const haystack = cleanText(tags).toLowerCase()
  for (const rule of GLYPH_RULES) {
    if (rule.keywords.some((keyword) => haystack.includes(keyword))) return rule.glyph
  }
  return DEFAULT_GLYPH
}

// Playable stream: any https candidate first (resolved before raw), then http as a last resort.
function streamUrl(station: RadioStation): string | undefined {
  const candidates = [cleanText(station.url_resolved), cleanText(station.url)]
  const secure = candidates.find((value) => value.startsWith('https://'))
  if (secure) return secure
  return candidates.find((value) => value.startsWith('http://'))
}

// Bitrate when the station reports one, otherwise its community vote count.
function stationValue(station: RadioStation): number {
  return station.bitrate > 0 ? station.bitrate : station.votes
}

function toFeature(station: RadioStation): LayerFeature | undefined {
  const lat = Number(station.geo_lat)
  const lng = Number(station.geo_long)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined

  const name = cleanText(station.name)
  if (!name) return undefined

  const stream = streamUrl(station)
  const homepage = safeUrl(station.homepage)
  const country = cleanText(station.country)
  const tag = firstTag(station.tags)
  const sublabel = truncate([country, tag].filter(Boolean).join(LABEL_SEPARATOR), MAX_SUBLABEL_LENGTH)

  return {
    id: station.stationuuid,
    lat,
    lng,
    label: truncate(name, MAX_LABEL_LENGTH),
    sublabel: sublabel || undefined,
    value: stationValue(station),
    imageUrl: safeFavicon(station.favicon),
    glyph: stationGlyph(station.tags),
    url: stream ?? homepage,
    meta: {
      country: country || null,
      countrycode: cleanText(station.countrycode) || null,
      state: cleanText(station.state) || null,
      tags: cleanText(station.tags) || null,
      codec: cleanText(station.codec) || null,
      bitrate: station.bitrate > 0 ? station.bitrate : null,
      votes: station.votes,
      language: cleanText(station.language) || null,
      stream: stream ?? null,
      homepage: homepage ?? null,
    },
  }
}

// Stations arrive sorted by votes, so the first station kept for a place is the
// most popular one there. Dedupe by id and by rounded coordinate.
function buildFeatures(stations: RadioStation[]): LayerFeature[] {
  const seenIds = new Set<string>()
  const seenPlaces = new Set<string>()
  const features: LayerFeature[] = []

  for (const station of stations) {
    if (features.length >= MAX_FEATURES) break
    const feature = toFeature(station)
    if (!feature) continue
    if (seenIds.has(feature.id)) continue
    const place = `${feature.lat.toFixed(3)},${feature.lng.toFixed(3)}`
    if (seenPlaces.has(place)) continue
    seenIds.add(feature.id)
    seenPlaces.add(place)
    features.push(feature)
  }

  return features
}

export const radioLayer: LayerDefinition = {
  id: 'radio',
  name: 'Radio stations',
  description: 'Internet radio stations pinned where they broadcast, worldwide.',
  color: '#f07a4b',
  cadenceMs: CADENCE_MS,
  async fetchSnapshot(signal?: AbortSignal): Promise<LayerSnapshot> {
    const stations = await fetchStations(signal)
    const features = buildFeatures(stations)
    if (features.length === 0) {
      throw new Error('radio-browser.info returned no geolocated stations')
    }
    return {
      features,
      fetchedAt: Date.now(),
      source: 'radio-browser.info',
    }
  },
}
