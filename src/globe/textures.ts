export type EarthImages = {
  day: HTMLImageElement;
  night: HTMLImageElement;
  topology: HTMLImageElement;
};

const BASE = import.meta.env.BASE_URL;
const DAY_URL = `${BASE}textures/earth-blue-marble.jpg`;
const NIGHT_URL = `${BASE}textures/earth-night.jpg`;
const TOPOLOGY_URL = `${BASE}textures/earth-topology.png`;

let cache: Promise<EarthImages | null> | null = null;

/** Loads and decodes the three equirectangular textures once per page. */
export function loadEarthImages(): Promise<EarthImages | null> {
  cache ??= loadAll();
  return cache;
}

async function loadAll(): Promise<EarthImages | null> {
  const [day, night, topology] = await Promise.all([loadImage(DAY_URL), loadImage(NIGHT_URL), loadImage(TOPOLOGY_URL)]);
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
