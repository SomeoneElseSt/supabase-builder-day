import { useEffect, useMemo, useState } from 'react'
import { DayNightLegend, EarthGlobe } from './globe'
import { LAYERS } from './layers'
import { useLiveLayers } from './layers/useLiveLayers'
import './App.css'

type ViewMode = 'hold' | 'cycle'

const MODE_STORAGE_KEY = 'now.mode'
const CYCLE_INTERVAL_MS = 20_000

function readStoredMode(): ViewMode {
  const stored = window.localStorage.getItem(MODE_STORAGE_KEY)
  return stored === 'cycle' ? 'cycle' : 'hold'
}

export default function App() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(LAYERS.map((layer) => [layer.id, true])),
  )
  const [chromeHidden, setChromeHidden] = useState(false)
  const [mode, setMode] = useState<ViewMode>(readStoredMode)
  const [spotlight, setSpotlight] = useState(0)
  const states = useLiveLayers(LAYERS, enabled)

  useEffect(() => {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode)
  }, [mode])

  useEffect(() => {
    if (mode !== 'cycle' || LAYERS.length === 0) return
    const timer = window.setInterval(() => {
      setSpotlight((current) => (current + 1) % LAYERS.length)
    }, CYCLE_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [mode])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return
      if (event.key === 'h' || event.key === 'H') setChromeHidden((hidden) => !hidden)
      if (event.key === ' ') {
        event.preventDefault()
        setMode((current) => (current === 'hold' ? 'cycle' : 'hold'))
      }
      const index = Number(event.key) - 1
      const layer = LAYERS[index]
      if (layer) {
        setEnabled((current) => ({ ...current, [layer.id]: !current[layer.id] }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const activeLayer = LAYERS[spotlight]
  const activeState = activeLayer ? states[activeLayer.id] : undefined
  const activeCount = activeState?.snapshot?.features.length ?? 0
  const totalCount = useMemo(
    () => Object.values(states).reduce((sum, state) => sum + (state.snapshot?.features.length ?? 0), 0),
    [states],
  )

  return (
    <main className="stage">
      <EarthGlobe
        initialCenter={[-30, 20]}
        autoRotateSpeed={mode === 'cycle' ? 4 : 0}
        pins={[]}
      />

      <div className={chromeHidden ? 'chrome chrome--hidden' : 'chrome'}>
        <header className="masthead">
          <h1 className="masthead__title">Now</h1>
          <p className="masthead__sub">Everything happening on Earth right now.</p>
        </header>

        <div className="stage-legend">
          <DayNightLegend />
        </div>

        <nav className="rail" aria-label="Live layers">
          <ol className="rail__list">
            {LAYERS.map((layer, index) => {
              const state = states[layer.id]
              const count = state?.snapshot?.features.length ?? 0
              const isOn = enabled[layer.id]
              return (
                <li key={layer.id}>
                  <button
                    type="button"
                    className={`rail__item${isOn ? ' rail__item--on' : ''}${spotlight === index ? ' rail__item--spot' : ''}`}
                    onClick={() => setEnabled((current) => ({ ...current, [layer.id]: !current[layer.id] }))}
                    title={layer.description}
                  >
                    <span className="rail__dot" style={{ background: layer.color }} />
                    <span className="rail__name">{layer.name}</span>
                    <span className="rail__count">
                      {state?.status === 'error' ? 'offline' : count}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
          <p className="rail__total">
            {totalCount} live points
            {activeLayer ? ` · ${activeLayer.name} ${activeCount}` : ''}
          </p>
        </nav>

        <div className="controls">
          <button
            type="button"
            className="control"
            onClick={() => setMode((current) => (current === 'hold' ? 'cycle' : 'hold'))}
            aria-pressed={mode === 'cycle'}
          >
            <span className="control__label">Globe</span>
            <span className="control__value">{mode === 'hold' ? 'hold' : 'cycle'}</span>
          </button>
          <button type="button" className="control" onClick={() => setChromeHidden(true)}>
            <span className="control__label">TV mode</span>
            <span className="control__value">H</span>
          </button>
        </div>
      </div>

      {chromeHidden ? (
        <button
          type="button"
          className="chrome-hint"
          onClick={() => setChromeHidden(false)}
          aria-label="Show interface"
        >
          H
        </button>
      ) : null}
    </main>
  )
}
