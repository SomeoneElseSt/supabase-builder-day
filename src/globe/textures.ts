import { composeGlobe } from './detail';

export type EarthImages = {
  day: HTMLImageElement | HTMLCanvasElement;
  night: HTMLImageElement | HTMLCanvasElement;
  topology: HTMLImageElement;
};

const BASE = import.meta.env.BASE_URL;
const DAY_URL = `${BASE}textures/earth-blue-marble.webp`;
const NIGHT_URL = `${BASE}textures/earth-night.webp`;
const TOPOLOGY_URL = `${BASE}textures/earth-topology.webp`;

let cache: Promise<EarthImages | null> | null = null;

/** Loads and decodes the three equirectangular textures once per page. */
export function loadEarthImages(maxTextureSize: number): Promise<EarthImages | null> {
  cache ??= loadAll(maxTextureSize);
  return cache;
}

async function loadAll(maxTextureSize: number): Promise<EarthImages | null> {
  // Prefer the 8192px NASA tile composite; fall back to the bundled 4096px textures.
  const [tileDay, tileNight, topology] = await Promise.all([
    composeGlobe('day', maxTextureSize),
    composeGlobe('night', maxTextureSize),
    loadImage(TOPOLOGY_URL),
  ]);
  const day = tileDay ?? (await loadImage(DAY_URL));
  const night = tileNight ?? (await loadImage(NIGHT_URL));
  if (!day || !night || !topology) return null;
  return { day, night, topology };
}

async function loadImage(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  const ok = await image.decode().then(() => true, () => false);
  if (ok) return image;
  console.warn('[globe] texture failed to load', url);
  return null;
}
