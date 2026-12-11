// Shared contract for every live data layer on the globe.
// One folder per source under src/layers/<id>/, each exporting a LayerDefinition.
// The registry (src/layers/index.ts) is owned by the app shell - layers are added there,
// never inside a layer folder.

export type LayerFeature = {
  /** Stable unique id within the layer, e.g. the flight callsign or station uuid. */
  id: string
  lat: number
  lng: number
  /** Short primary text shown on hover / in the rail. */
  label?: string
  /** Secondary text, e.g. altitude or genre. */
  sublabel?: string
  /** Numeric magnitude the renderer can map to size or color. */
  value?: number
  /** Square image shown in the pin, e.g. a station favicon or album cover. */
  imageUrl?: string
  /** Short glyph drawn on the globe for this feature, e.g. a weather or plane symbol. */
  glyph?: string
  /** External link opened when a feature is activated. */
  url?: string
  meta?: Record<string, string | number | null>
}

export type LayerSnapshot = {
  features: LayerFeature[]
  /** Epoch ms when the upstream data was fetched. */
  fetchedAt: number
  /** Human-readable upstream name, e.g. "USGS earthquakes". */
  source: string
}

export type LayerDefinition = {
  /** kebab-case folder name, e.g. "flights". */
  id: string
  /** Display name, e.g. "Flights". */
  name: string
  /** One sentence for the layer rail and the TV-mode cycle. */
  description: string
  /** Single accent color (hex) used for this layer's dots. */
  color: string
  /** How often the app refetches while the layer is visible. */
  cadenceMs: number
  /** Fetch the current snapshot. Must never return fake or placeholder data. */
  fetchSnapshot(signal?: AbortSignal): Promise<LayerSnapshot>
}
