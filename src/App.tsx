import { useEffect, useMemo, useRef, useState } from 'react'
import { EarthGlobe } from './globe'
import { LAYERS } from './layers'
import { useLiveLayers } from './layers/useLiveLayers'
import type { LayerFeature } from './layers/types'
import { fetchRoute } from './layers/flights/routes'
import './App.css'

type ViewMode = 'hold' | 'cycle'

const MODE_STORAGE_KEY = 'now.mode'

function readStoredMode(): ViewMode {
  return window.localStorage.getItem(MODE_STORAGE_KEY) === 'hold' ? 'hold' : 'cycle'
}

function useClock(): string {
  const [time, setTime] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setTime(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`
}

export default function App() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(LAYERS.map((layer) => [layer.id, true])),
  )
  const [chromeHidden, setChromeHidden] = useState(false)
  const [mode, setMode] = useState<ViewMode>(readStoredMode)
  const modeMenu = useRef<HTMLDetailsElement>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const [selected, setSelected] = useState<LayerFeature | null>(null)

  // Resolve the route for the clicked flight immediately instead of waiting for the next refresh.
  useEffect(() => {
    const callsign = selected?.meta?.callsign
    const selectedId = selected?.id
    if (typeof callsign !== 'string' || selected?.meta?.from || !selectedId) return
    let cancelled = false
    void fetchRoute(callsign).then((route) => {
      if (cancelled || !route) return
      setSelected((current) =>
        current && current.id === selectedId
          ? { ...current, meta: { ...current.meta, from: route.from, to: route.to, airline: route.airline } }
          : current,
      )
    })
    return () => { cancelled = true }
  }, [selected])
  const [playing, setPlaying] = useState<LayerFeature | null>(null)
  const states = useLiveLayers(LAYERS, enabled)
  const clock = useClock()

  const globeLayers = useMemo(
    () =>
      LAYERS.filter((layer) => enabled[layer.id]).map((layer) => ({
        id: layer.id,
        color: layer.color,
        features: (states[layer.id]?.snapshot?.features ?? []).map((feature) => ({
          id: feature.id,
          lat: feature.lat,
          lng: feature.lng,
          value: feature.value,
          label: feature.label,
          glyph: feature.glyph,
          bearing: typeof feature.meta?.heading === 'number' ? feature.meta.heading : undefined,
          altitude: typeof feature.meta?.altitude === 'number' ? feature.meta.altitude : undefined,
        })),
      })),
    [states, enabled],
  )

  const featureIndex = useMemo(() => {
    const index = new Map<string, LayerFeature>()
    for (const layer of LAYERS) {
      for (const feature of states[layer.id]?.snapshot?.features ?? []) {
        index.set(`${layer.id}:${feature.id}`, feature)
      }
    }
    return index
  }, [states])

  const openFeature = (layerId: string, featureId: string) => {
    const feature = featureIndex.get(`${layerId}:${featureId}`)
    if (!feature) return
    if (layerId === 'radio') {
      if (!feature.url) return
      if (playing?.id === feature.id) {
        audio.current?.pause()
        setPlaying(null)
        return
      }
      audio.current?.pause()
      const player = audio.current ?? new Audio()
      audio.current = player
      player.src = feature.url
      void player.play().catch(() => setPlaying(null))
      setPlaying(feature)
      return
    }
    if (layerId === 'flights') {
      setSelected(feature)
      return
    }
    if (feature.url) window.open(feature.url, '_blank', 'noopener')
  }

  useEffect(() => {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode)
  }, [mode])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return
      if (event.key === 'h' || event.key === 'H') setChromeHidden((hidden) => !hidden)
      if (event.key === ' ') {
        event.preventDefault()
        setMode((current) => (current === 'hold' ? 'cycle' : 'hold'))
      }
      const layer = LAYERS[Number(event.key) - 1]
      if (layer) setEnabled((current) => ({ ...current, [layer.id]: !current[layer.id] }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const chooseMode = (next: ViewMode) => {
    setMode(next)
    if (modeMenu.current) modeMenu.current.open = false
  }

  return (
    <main className="stage">
      <EarthGlobe
        autoRotateSpeed={mode === 'cycle' ? 4 : 0}
        pins={[]}
        layers={globeLayers}
        onFeatureClick={openFeature}
      />

      <div className={chromeHidden ? 'chrome chrome--hidden' : 'chrome'}>
        <h1 className="mark">Now</h1>
        <div className="clock">{clock}</div>

        <ul className="layers">
          {LAYERS.map((layer) => {
            const isOn = enabled[layer.id]
            const state = states[layer.id]
            const count = state?.snapshot?.features.length ?? 0
            return (
              <li key={layer.id} className="layers__row">
                <button
                  type="button"
                  className={`layers__item${isOn ? ' layers__item--on' : ''}`}
                  onClick={() => setEnabled((current) => ({ ...current, [layer.id]: !current[layer.id] }))}
                  aria-pressed={isOn}
                  title={layer.description}
                >
                  <span className="layers__name">{layer.name}</span>
                  <span className="layers__count">
                    {state?.status === 'error' ? '--' : !state?.snapshot ? '…' : count}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        <div className="modes">
          <details className="modesel" ref={modeMenu}>
            <summary>
              Mode: {mode === 'cycle' ? 'Cycle' : 'Hold'}
              <span className="car" aria-hidden="true" />
            </summary>
            <div className="menu" role="menu">
              <button type="button" className={mode === 'cycle' ? 'opt opt--on' : 'opt'} onClick={() => chooseMode('cycle')}>
                Cycle
              </button>
              <button type="button" className={mode === 'hold' ? 'opt opt--on' : 'opt'} onClick={() => chooseMode('hold')}>
                Hold
              </button>
            </div>
          </details>
          <button type="button" className="tv" onClick={() => setChromeHidden(true)}>
            TV mode
          </button>
        </div>
      </div>

      {selected ? (
        <aside className="card">
          <div className="card__head">
            <span className="card__callsign">{selected.label ?? 'Flight'}</span>
            <button type="button" className="card__close" onClick={() => setSelected(null)} aria-label="Close">×</button>
          </div>
          <div className="card__route">
            {selected.meta?.from
              ? <>{selected.meta.from} <span className="card__arrow">→</span> {selected.meta.to}</>
              : <span className="card__arrow">Route unknown</span>}
          </div>
          <div className="card__meta">
            <span>{selected.sublabel ?? ''}</span>
            {selected.meta?.groundSpeed ? <span>{selected.meta.groundSpeed} kt</span> : null}
            {selected.meta?.heading !== undefined ? <span>hdg {selected.meta.heading}</span> : null}
            {selected.meta?.registration ? <span>{selected.meta.registration}</span> : null}
          </div>
        </aside>
      ) : null}

      {playing ? (
        <div className="nowplaying">
          <span className="nowplaying__dot" />
          {playing.label}
          <button type="button" className="nowplaying__stop" onClick={() => { audio.current?.pause(); setPlaying(null) }}>stop</button>
        </div>
      ) : null}

      {chromeHidden ? (
        <button type="button" className="chrome-hint" onClick={() => setChromeHidden(false)} aria-label="Show interface">
          H
        </button>
      ) : null}
    </main>
  )
}
