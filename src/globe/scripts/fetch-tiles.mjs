// One-off: builds the equirectangular tile pyramid the globe streams when zoomed in.
// Usage (from repo root): node src/globe/scripts/fetch-tiles.mjs [maxDayLevel=4] [maxNightLevel=3]
// Level L has 2^(L+1) × 2^L tiles of TILE_PX, each covering 180/2^L degrees.
// Source: NASA GIBS WMS (public domain imagery, no key). Existing tiles are skipped, so reruns resume.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const TILE_PX = 512;
const CONCURRENCY = 8;
const OUT = join(process.cwd(), 'public/textures/tiles');
const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';
const LAYERS = {
  day: 'BlueMarble_NextGeneration',
  night: 'VIIRS_CityLights_2012',
};

const maxDay = Number(process.argv[2] ?? 4);
const maxNight = Number(process.argv[3] ?? 3);

function tileUrl(layer, level, x, y) {
  const span = 180 / 2 ** level;
  const lonMin = -180 + x * span;
  const latMax = 90 - y * span;
  // WMS 1.3.0 + EPSG:4326 uses lat,lon axis order.
  const bbox = [latMax - span, lonMin, latMax, lonMin + span].join(',');
  const params = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: layer, STYLES: '',
    FORMAT: 'image/jpeg', CRS: 'EPSG:4326', BBOX: bbox, WIDTH: String(TILE_PX), HEIGHT: String(TILE_PX),
  });
  return `${WMS}?${params}`;
}

async function exists(path) {
  return access(path).then(() => true, () => false);
}

async function fetchTile(job) {
  if (await exists(job.path)) return 'skipped';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fetch(job.url).catch(() => null);
    const type = response?.headers.get('content-type') ?? '';
    if (response?.ok && type.startsWith('image/')) {
      await mkdir(dirname(job.path), { recursive: true });
      await writeFile(job.path, Buffer.from(await response.arrayBuffer()));
      return 'fetched';
    }
    console.warn(`retry ${attempt} ${job.path} (${response?.status ?? 'network'} ${type})`);
  }
  return 'failed';
}

const jobs = [];
for (const [kind, maxLevel] of [['day', maxDay], ['night', maxNight]]) {
  for (let level = 0; level <= maxLevel; level++) {
    for (let y = 0; y < 2 ** level; y++) {
      for (let x = 0; x < 2 ** (level + 1); x++) {
        jobs.push({ url: tileUrl(LAYERS[kind], level, x, y), path: join(OUT, kind, String(level), `${x}_${y}.jpg`) });
      }
    }
  }
}

const counts = { fetched: 0, skipped: 0, failed: 0 };
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++];
    counts[await fetchTile(job)]++;
    const done = counts.fetched + counts.skipped + counts.failed;
    if (done % 50 === 0) console.log(`${done}/${jobs.length}`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
await writeFile(join(OUT, 'manifest.json'), JSON.stringify({ tilePx: TILE_PX, maxDayLevel: maxDay, maxNightLevel: maxNight }));
console.log('done', counts);
