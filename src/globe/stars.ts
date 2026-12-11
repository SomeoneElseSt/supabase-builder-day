const STARS_PER_MEGAPIXEL = 900;
const BRIGHT_STAR_RATIO = 0.015;

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Slight stellar temperature spread: cool blue-white to warm.
const STAR_TINTS = ['220,230,255', '255,255,255', '255,244,228', '255,226,196', '200,215,255'];

/** Deep-space backdrop with a static, deterministic starfield. Call on resize only. */
export function drawStarfield(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const space = ctx.createRadialGradient(width * 0.5, height * 0.5, 0, width * 0.5, height * 0.5, Math.hypot(width, height) * 0.6);
  space.addColorStop(0, '#060a14');
  space.addColorStop(1, '#010206');
  ctx.fillStyle = space;
  ctx.fillRect(0, 0, width, height);

  const random = seededRandom(20261210);
  const count = Math.round((width * height * STARS_PER_MEGAPIXEL) / 1_000_000);
  for (let n = 0; n < count; n++) {
    const x = random() * width;
    const y = random() * height;
    // Power curve: most stars faint, a few bright.
    const magnitude = Math.pow(random(), 3.2);
    const tint = STAR_TINTS[Math.floor(random() * STAR_TINTS.length)];
    const size = 0.35 + magnitude * 1.1;
    ctx.fillStyle = `rgba(${tint},${0.18 + magnitude * 0.75})`;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();

    if (random() > BRIGHT_STAR_RATIO * 4 || magnitude < 0.35) continue;
    const halo = ctx.createRadialGradient(x, y, 0, x, y, size * 7);
    halo.addColorStop(0, `rgba(${tint},0.22)`);
    halo.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, size * 7, 0, Math.PI * 2);
    ctx.fill();
  }
}
