// Registry of live layers. Add one import per source folder as it lands.
import type { LayerDefinition } from './types'
import { flightsLayer } from './flights'
import { radioLayer } from './radio'
import { weatherLayer } from './weather'

export const LAYERS: LayerDefinition[] = [weatherLayer, radioLayer, flightsLayer]
