import { useEffect, useRef, useState } from 'react'
import type { LayerDefinition, LayerSnapshot } from './types'

export type LayerStatus = 'idle' | 'loading' | 'ready' | 'error'

export type LayerState = {
  status: LayerStatus
  snapshot?: LayerSnapshot
  error?: string
}

export type LayerStates = Record<string, LayerState>

const INITIAL: LayerState = { status: 'idle' }
const STORAGE_PREFIX = 'now.snapshot.'

// Paint the last snapshot instantly on load, then refresh from the network.
function storedState(layerId: string): LayerState {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + layerId)
    if (!raw) return INITIAL
    const snapshot = JSON.parse(raw) as LayerSnapshot
    return snapshot?.features ? { status: 'ready', snapshot } : INITIAL
  } catch {
    return INITIAL
  }
}

function storeSnapshot(layerId: string, snapshot: LayerSnapshot): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + layerId, JSON.stringify(snapshot))
  } catch {
    // Storage full or unavailable: caching is best-effort.
  }
}

// One independent fetch loop per layer: a slow or failing source never blocks the others.
function refreshLayer(layer: LayerDefinition, signal: AbortSignal, update: (state: LayerState) => void) {
  update({ status: 'loading' })
  layer
    .fetchSnapshot(signal)
    .then((snapshot) => {
      storeSnapshot(layer.id, snapshot)
      update({ status: 'ready', snapshot })
    })
    .catch((error: unknown) => {
      if (signal.aborted) return
      update({ status: 'error', error: error instanceof Error ? error.message : String(error) })
    })
}

export function useLiveLayers(layers: LayerDefinition[], enabled: Record<string, boolean>): LayerStates {
  const [states, setStates] = useState<LayerStates>(() =>
    Object.fromEntries(layers.map((layer) => [layer.id, storedState(layer.id)])),
  )
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  useEffect(() => {
    const controller = new AbortController()
    const timers: number[] = []

    for (const layer of layers) {
      const update = (state: LayerState) =>
        setStates((current) => ({ ...current, [layer.id]: { ...current[layer.id], ...state } }))

      const tick = () => {
        if (!enabledRef.current[layer.id]) return
        refreshLayer(layer, controller.signal, update)
      }

      tick()
      timers.push(window.setInterval(tick, layer.cadenceMs))
    }

    return () => {
      controller.abort()
      for (const timer of timers) window.clearInterval(timer)
    }
  }, [layers])

  return states
}
