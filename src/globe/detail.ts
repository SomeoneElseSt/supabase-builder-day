import type { LngLat } from './solar';

/** Streams local pyramid tiles (public/textures/tiles) for the visible region and composes them into one detail image. */

const TILE_PX = 512;
const BASE = `${import.meta.env.BASE_URL}textures/tiles`;
/** Level the always-on base globe is composed at (8192×4096); streamed detail starts one level above. */
export const BASE_TILE_LEVEL = 3;
const MIN_DETAIL_LEVEL = BASE_TILE_LEVEL + 1;
const MAX_COMPOSE_PX = 4096;
const VIEW_PADDING = 1.2;
const DEG = 180 / Math.PI;

export type DetailBox = { lonMin: number; latMin: number; lonMax: number; latMax: number };
export type DetailFrame = { day: HTMLCanvasElement; night: HTMLCanvasElement; box: DetailBox };

type Manifest = { maxDayLevel: number; maxNightLevel: number };
export type TileRange = { level: number; x0: number; x1: number; y0: number; y1: number };

export type DetailView = {
  center: LngLat;
  radiusPx: number;
  /** Half the viewport diagonal in CSS px. */
  halfDiagonalPx: number;
  dpr: number;
};

const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadTile(kind: 'day' | 'night', level: number, x: number, y: number) {
  const url = `${BASE}/${kind}/${level}/${x}_${y}.webp`;
  let pending = images.get(url);
  if (pending) return pending;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  pending = image.decode().then(() => image, () => null);
  images.set(url, pending);
  return pending;
}

function rangeFor(view: DetailView, maxLevel: number): TileRange | null {
  const desiredDegPerPx = DEG / view.radiusPx / view.dpr;
  const wanted = Math.ceil(Math.log2(180 / TILE_PX / desiredDegPerPx));
  let level = Math.min(maxLevel, wanted);
  if (level < MIN_DETAIL_LEVEL) return null;

  const visibleDeg = view.halfDiagonalPx >= view.radiusPx ? 90 : Math.asin(view.halfDiagonalPx / view.radiusPx) * DEG;
  const reach = Math.min(90, visibleDeg * VIEW_PADDING);
  const [lon0, lat0] = view.center;
  const latMax = Math.min(90, lat0 + reach);
  const latMin = Math.max(-90, lat0 - reach);
  const widestLat = Math.min(89, Math.max(Math.abs(latMax), Math.abs(latMin)));
  const lonHalf = Math.min(180, reach / Math.cos(widestLat / DEG));

  // Step down a level until the composed image fits the texture budget.
  for (; level >= MIN_DETAIL_LEVEL; level--) {
    const span = 180 / 2 ** level;
    const x0 = Math.floor((lon0 - lonHalf + 180) / span);
    const x1 = Math.floor((lon0 + lonHalf + 180) / span);
    const y0 = Math.max(0, Math.floor((90 - latMax) / span));
    const y1 = Math.min(2 ** level - 1, Math.floor((90 - latMin) / span));
    const fits = (x1 - x0 + 1) * TILE_PX <= MAX_COMPOSE_PX && (y1 - y0 + 1) * TILE_PX <= MAX_COMPOSE_PX;
    if (fits) return { level, x0, x1, y0, y1 };
  }
  return null;
}

function rangeKey(range: TileRange) {
  return `${range.level}:${range.x0}:${range.x1}:${range.y0}:${range.y1}`;
}

function contains(outer: TileRange, inner: TileRange) {
  return outer.level === inner.level && outer.x0 <= inner.x0 && outer.x1 >= inner.x1 && outer.y0 <= inner.y0 && outer.y1 >= inner.y1;
}

export async function compose(kind: 'day' | 'night', range: TileRange, maxLevel: number) {
  const level = Math.min(range.level, maxLevel);
  const scale = 2 ** (range.level - level);
  const columns = 2 ** (level + 1);
  const canvas = document.createElement('canvas');
  canvas.width = (range.x1 - range.x0 + 1) * TILE_PX;
  canvas.height = (range.y1 - range.y0 + 1) * TILE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  const draws: Promise<void>[] = [];
  // Iterate in the source level's tiles; coarser night levels are drawn scaled up.
  const sx0 = Math.floor(range.x0 / scale);
  const sx1 = Math.floor(range.x1 / scale);
  const sy0 = Math.floor(range.y0 / scale);
  const sy1 = Math.floor(range.y1 / scale);
  const size = TILE_PX * scale;
  for (let y = sy0; y <= sy1; y++) {
    for (let x = sx0; x <= sx1; x++) {
      const wrapped = ((x % columns) + columns) % columns;
      const dx = x * size - range.x0 * TILE_PX;
      const dy = y * size - range.y0 * TILE_PX;
      draws.push(loadTile(kind, level, wrapped, y).then((image) => {
        if (image) ctx.drawImage(image, dx, dy, size, size);
      }));
    }
  }
  await Promise.all(draws);
  return canvas;
}

/** Whole-globe composite from the tile pyramid, or null if tiles are missing or exceed the GPU limit. */
export async function composeGlobe(kind: 'day' | 'night', maxTextureSize: number) {
  const manifest = await fetch(`${BASE}/manifest.json`).then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null), () => null);
  const maxLevel = kind === 'day' ? manifest?.maxDayLevel : manifest?.maxNightLevel;
  if (maxLevel === undefined || maxLevel < BASE_TILE_LEVEL) return null;
  if (2 ** (BASE_TILE_LEVEL + 1) * TILE_PX > maxTextureSize) return null;
  const range = { level: BASE_TILE_LEVEL, x0: 0, x1: 2 ** (BASE_TILE_LEVEL + 1) - 1, y0: 0, y1: 2 ** BASE_TILE_LEVEL - 1 };
  return compose(kind, range, maxLevel);
}

export type DetailManager = {
  /** Call every frame; cheap unless the needed tile range changes. */
  update: (view: DetailView) => void;
  /** 0..1, eased toward whether current detail matches the view. */
  mix: (dt: number) => number;
};

export function createDetailManager(onFrame: (frame: DetailFrame) => void): DetailManager {
  let manifest: Manifest | null = null;
  let current: TileRange | null = null;
  let pendingKey = '';
  let wanted = false;
  let mix = 0;

  fetch(`${BASE}/manifest.json`)
    .then((response) => (response.ok ? (response.json() as Promise<Manifest>) : null))
    .then((data) => { manifest = data; }, () => { manifest = null; });

  return {
    update(view) {
      if (!manifest) return;
      const range = rangeFor(view, manifest.maxDayLevel);
      // Keep showing the previous detail while a finer level streams in; the shader masks by box.
      wanted = range !== null && current !== null;
      if (!range || (current && contains(current, range))) return;
      const key = rangeKey(range);
      if (key === pendingKey) return;
      pendingKey = key;
      const nightMax = manifest.maxNightLevel;
      Promise.all([compose('day', range, manifest.maxDayLevel), compose('night', range, nightMax)]).then(([day, night]) => {
        if (pendingKey !== key || !day || !night) return;
        const span = 180 / 2 ** range.level;
        current = range;
        onFrame({
          day,
          night,
          box: {
            lonMin: range.x0 * span - 180,
            lonMax: (range.x1 + 1) * span - 180,
            latMax: 90 - range.y0 * span,
            latMin: 90 - (range.y1 + 1) * span,
          },
        });
      });
    },
    mix(dt) {
      const target = wanted ? 1 : 0;
      mix += (target - mix) * Math.min(1, dt * 6);
      return mix;
    },
  };
}
