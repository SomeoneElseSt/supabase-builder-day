# EarthGlobe

Satellite-textured orthographic Earth (WebGL2 fragment shader, full device resolution, mipmapped, from `public/textures/*`) with a live day/night terminator, city lights, starfield, drag/zoom/auto-rotate, and DOM pins for cover thumbnails.

## Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `pins` | `GlobePin[]` | `[]` | `{ id, lat, lng, coverUrl?, label?, accent? }` |
| `onPinClick` | `(pin) => void` | — | |
| `onVisiblePinsChange` | `(ids: string[]) => void` | — | Fires only when the visible set changes |
| `initialCenter` | `[lng, lat]` | `[-30, 20]` | |
| `autoRotateSpeed` | `number` (deg/s) | `4` | `0` disables |
| `date` | `Date` | now | Override terminator time |
| `layers` | `GlobeLayer[]` | `[]` | `{ id, color, features: { id, lat, lng, value?, label? }[] }`. Zoom-scaled dots that cluster when zoomed out; click a cluster to fly in |
| `onFeatureClick` | `(layerId, featureId) => void` | — | |
| `className` | `string` | — | Globe fills its parent; give the parent a height |

`DayNightLegend` is kept as a no-op export (the time badge was removed).

## Usage

```tsx
import { EarthGlobe, DayNightLegend, type GlobePin } from './globe';

const pins: GlobePin[] = [
  { id: 'a', lat: 51.5, lng: -0.12, coverUrl: 'https://…/cover.jpg', label: 'London' },
];

<div style={{ height: '100vh', background: '#05080e' }}>
  <EarthGlobe pins={pins} onPinClick={(p) => console.log(p)} onVisiblePinsChange={setVisible} />
</div>
<DayNightLegend />
```

Drag to rotate, wheel to zoom; auto-rotation resumes 2.5 s after the last interaction.

Type: Familjen Grotesk (names, uppercase tags) and IBM Plex Mono (counts, values), loaded from Google Fonts in `globe.css`.
