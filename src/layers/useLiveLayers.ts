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

// One independent fetch loop per layer: a slow or failing source never blocks the others.
function refreshLayer(layer: LayerDefinition, signal: AbortSignal, update: (state: LayerState) => void) {
  update({ status: 'loading' })
  layer
    .fetchSnapshot(signal)
    .then((snapshot) => update({ status: 'ready', snapshot }))
    .catch((error: unknown) => {
      if (signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      setStates((current) => ({
        ...current,
        [layer.id]: { ...current[layer.id], status: 'error', error: message },
      }))
    })
}

export function useLiveLayers(layers: LayerDefinition[], enabled: Record<string, boolean>): LayerStates {
  const [states, setStates] = useState<LayerStates>(() =>
    Object.fromEntries(layers.map((layer) => [layer.id, INITIAL])),
  )
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  useEffect(() => {
    const controller = new AbortController()
    const timers: number[] = []

    for (const layer of layers) {
      const update = (state: LayerState) =>
        setStates((current) => ({ ...current, [layer.id]: state }))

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
