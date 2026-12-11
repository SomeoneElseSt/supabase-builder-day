import type { GeoProjection } from 'd3-geo';

export type GlobeLayerFeature = { id: string; lat: number; lng: number; value?: number; label?: string; glyph?: string;
  /** Degrees clockwise from north; features with a bearing draw as a heading-rotated plane. */
  bearing?: number;
  /** Feet above sea level; lifts planes off the surface in screen space. */
  altitude?: number;
};

export type GlobeLayer = {
  id: string;
  /** Hex accent for this layer. */
  color: string;
  features: GlobeLayerFeature[];
};

export type Cluster = {
  layerId: string;
  color: string;
  /** Unit vector of the centroid, for cheap hemisphere tests. */
  x: number;
  y: number;
  z: number;
  lng: number;
  lat: number;
  count: number;
  /** Highest-value feature in the cluster (its id is what a click reports). */
  lead: GlobeLayerFeature;
  /** Lead's value normalised to 0..1 within its layer. */
  weight: number;
};

export type HitTarget = { cluster: Cluster; x: number; y: number; r: number };

const RAD = Math.PI / 180;
const CLUSTER_PX = 28;
const LABEL_MIN_ZOOM = 2.5;
const LABELS_PER_LAYER = 3;
const MAX_CLUSTER_RADIUS = 13;
const GROTESK = "'Familjen Grotesk', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'IBM Plex Mono', ui-monospace, Menlo, monospace";

type Vec = { x: number; y: number; z: number };

function toVector(lng: number, lat: number): Vec {
  const cosLat = Math.cos(lat * RAD);
  return { x: cosLat * Math.cos(lng * RAD), y: cosLat * Math.sin(lng * RAD), z: Math.sin(lat * RAD) };
}

/** Zoom snapped to quarter-octaves so clusters only re-form on meaningful zoom changes. */
export function zoomBucket(zoom: number): number {
  return Math.pow(2, Math.round(Math.log2(zoom) * 4) / 4);
}

/**
 * Greedy angular clustering. Rotation-invariant (depends only on globe radius in px),
 * so it survives drag and auto-rotate and only reruns on zoom-bucket or data change.
 */
export function buildClusters(layers: GlobeLayer[], radiusPx: number): Cluster[] {
  const threshold = Math.cos(Math.min(Math.PI / 2, CLUSTER_PX / Math.max(1, radiusPx)));
  const clusters: Cluster[] = [];
  for (const layer of layers) {
    const values = layer.features.map((f) => f.value ?? 0);
    const min = Math.min(...values, 0);
    const span = Math.max(...values, 0) - min || 1;
    const sorted = [...layer.features].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const vectors = sorted.map((f) => toVector(f.lng, f.lat));
    const taken = new Uint8Array(sorted.length);
    for (let i = 0; i < sorted.length; i++) {
      if (taken[i]) continue;
      taken[i] = 1;
      const seed = vectors[i];
      let sx = seed.x;
      let sy = seed.y;
      let sz = seed.z;
      let count = 1;
      for (let j = i + 1; j < sorted.length; j++) {
        if (taken[j]) continue;
        const v = vectors[j];
        if (seed.x * v.x + seed.y * v.y + seed.z * v.z < threshold) continue;
        taken[j] = 1;
        sx += v.x;
        sy += v.y;
        sz += v.z;
        count++;
      }
      const length = Math.hypot(sx, sy, sz) || 1;
      const x = sx / length;
      const y = sy / length;
      const z = sz / length;
      clusters.push({
        layerId: layer.id,
        color: layer.color,
        x, y, z,
        lng: Math.atan2(y, x) / RAD,
        lat: Math.asin(z) / RAD,
        count,
        lead: sorted[i],
        weight: ((sorted[i].value ?? 0) - min) / span,
      });
    }
  }
  return clusters;
}

export function dotRadius(zoom: number): number {
  return Math.min(5.5, Math.max(1.4, 1.4 + 1.1 * Math.log2(zoom)));
}

function layerAlpha(zoom: number): number {
  const t = Math.min(1, Math.max(0, Math.log2(zoom) / 2));
  return 0.55 + 0.35 * t;
}

type DrawParams = {
  ctx: CanvasRenderingContext2D;
  projection: GeoProjection;
  clusters: Cluster[];
  zoom: number;
  /** View centre in degrees. */
  center: [number, number];
  hits: HitTarget[];
};

/** Draws clusters for the current frame and fills `hits` for click testing. */
export function drawLayers({ ctx, projection, clusters, zoom, center, hits }: DrawParams) {
  hits.length = 0;
  const view = toVector(center[0], center[1]);
  const baseRadius = dotRadius(zoom);
  const alpha = layerAlpha(zoom);
  const showLabels = zoom > LABEL_MIN_ZOOM;
  const labelled = new Map<string, number>();
  const labels: { name: string; value: string; color: string; x: number; y: number; r: number; opacity: number }[] = [];

  ctx.save();
  ctx.font = `500 8px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const cluster of clusters) {
    const facing = cluster.x * view.x + cluster.y * view.y + cluster.z * view.z;
    if (facing <= 0.02) continue;
    const point = projection([cluster.lng, cluster.lat]);
    if (!point) continue;
    const fade = Math.min(1, facing * 4);
    const r = cluster.count > 1
      ? Math.min(MAX_CLUSTER_RADIUS, baseRadius * Math.sqrt(cluster.count))
      : baseRadius * (0.85 + 0.3 * cluster.weight);

    // Soft halo, additive, so dense regions bloom into a glow rather than noise.
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * fade * 0.35;
    const halo = ctx.createRadialGradient(point[0], point[1], r * 0.5, point[0], point[1], r * 2.4);
    halo.addColorStop(0, cluster.color);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(point[0], point[1], r * 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha * fade;
    const isPlane = cluster.count === 1 && (cluster.layerId === 'flights' || cluster.lead.bearing !== undefined);
    const glyph = cluster.count === 1 && zoom > 1.05 ? cluster.lead.glyph : undefined;
    if (isPlane) {
      const at = drawPlane(ctx, projection, cluster, point, zoom, alpha * fade);
      hits.push({ cluster, x: at[0], y: at[1], r: Math.max(r, 7) });
      continue;
    }
    if (glyph) {
      ctx.font = `500 ${Math.round(10 + Math.min(8, (zoom - 1) * 3))}px ${GROTESK}`;
      ctx.fillStyle = cluster.color;
      ctx.fillText(glyph, point[0], point[1]);
    } else {
      ctx.fillStyle = cluster.color;
      ctx.beginPath();
      ctx.arc(point[0], point[1], r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = 'rgba(4,8,16,0.7)';
      ctx.stroke();
    }

    if (cluster.count > 3 && r >= 6) {
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#060a12';
      ctx.fillText(String(cluster.count), point[0], point[1] + 0.5);
    }

    hits.push({ cluster, x: point[0], y: point[1], r: Math.max(r, 6) });

    const used = labelled.get(cluster.layerId) ?? 0;
    // Clusters are built in descending value order per layer, so the first visible ones are the top features.
    if (!showLabels || cluster.count > 1 || used >= LABELS_PER_LAYER || facing < 0.3) continue;
    labelled.set(cluster.layerId, used + 1);
    const value = cluster.lead.value !== undefined ? formatValue(cluster.lead.value) : '';
    const name = cluster.lead.label ?? '';
    if (name || value) labels.push({ name, value, color: cluster.color, x: point[0], y: point[1], r, opacity: fade });
  }

  // Labels last, set like an instrument tag: hairline leader, uppercase grotesk name, mono value.
  ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'left';
  for (const label of labels) {
    ctx.globalAlpha = label.opacity;
    const leaderStart = label.x + label.r + 2;
    const textX = leaderStart + 9;
    ctx.strokeStyle = label.color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leaderStart, label.y + 0.5);
    ctx.lineTo(leaderStart + 6, label.y + 0.5);
    ctx.stroke();

    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(3,6,12,0.85)';
    let cursor = textX;
    if (label.name) {
      ctx.font = `600 9.5px ${GROTESK}`;
      ctx.letterSpacing = '0.45px';
      const name = label.name.toUpperCase();
      ctx.strokeText(name, cursor, label.y);
      ctx.fillStyle = '#eef1f5';
      ctx.fillText(name, cursor, label.y);
      cursor += ctx.measureText(name).width + 6;
    }
    if (label.value) {
      ctx.font = `400 9.5px ${MONO}`;
      ctx.letterSpacing = '0px';
      ctx.strokeText(label.value, cursor, label.y);
      ctx.fillStyle = 'rgba(214,222,234,0.62)';
      ctx.fillText(label.value, cursor, label.y);
    }
  }
  ctx.restore();
}

const PLANE_MAX_ALTITUDE_FT = 45000;

/** Screen-space heading: project a point a little ahead along the great-circle bearing. */
function screenAngle(projection: GeoProjection, lng: number, lat: number, bearing: number, from: [number, number]): number {
  const step = 0.2;
  const b = bearing * RAD;
  const ahead = projection([lng + (step * Math.sin(b)) / Math.max(0.05, Math.cos(lat * RAD)), lat + step * Math.cos(b)]);
  if (!ahead) return 0;
  return Math.atan2(ahead[1] - from[1], ahead[0] - from[0]);
}

/** Paper-plane silhouette pointing along +x, unit length ~1. */
function tracePlane(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(1.0 * s, 0);
  ctx.lineTo(0.05 * s, -0.16 * s);
  ctx.lineTo(-0.25 * s, -0.95 * s);
  ctx.lineTo(-0.45 * s, -0.95 * s);
  ctx.lineTo(-0.3 * s, -0.16 * s);
  ctx.lineTo(-0.72 * s, -0.12 * s);
  ctx.lineTo(-0.88 * s, -0.42 * s);
  ctx.lineTo(-1.0 * s, -0.42 * s);
  ctx.lineTo(-0.92 * s, 0);
  ctx.lineTo(-1.0 * s, 0.42 * s);
  ctx.lineTo(-0.88 * s, 0.42 * s);
  ctx.lineTo(-0.72 * s, 0.12 * s);
  ctx.lineTo(-0.3 * s, 0.16 * s);
  ctx.lineTo(-0.45 * s, 0.95 * s);
  ctx.lineTo(-0.25 * s, 0.95 * s);
  ctx.lineTo(0.05 * s, 0.16 * s);
  ctx.closePath();
}

/** Plane with shadow, trail and altitude lift. Returns the drawn (lifted) position. */
function drawPlane(
  ctx: CanvasRenderingContext2D,
  projection: GeoProjection,
  cluster: Cluster,
  ground: [number, number],
  zoom: number,
  opacity: number,
): [number, number] {
  const feature = cluster.lead;
  const size = Math.min(13, 4.5 + 2.2 * Math.log2(Math.max(1, zoom)));
  const altitude = Math.max(0, Math.min(PLANE_MAX_ALTITUDE_FT, feature.altitude ?? feature.value ?? 0));
  const liftFrac = altitude / PLANE_MAX_ALTITUDE_FT;
  const [cx, cy] = projection.translate();
  const dx = ground[0] - cx;
  const dy = ground[1] - cy;
  const dist = Math.hypot(dx, dy) || 1;
  const lift = liftFrac * size * 0.9;
  // Lift outward from the globe centre, plus a constant upward nudge so near-centre planes still separate from their shadow.
  const px = ground[0] + (dx / dist) * lift;
  const py = ground[1] + (dy / dist) * lift - lift * 0.6;
  const angle = screenAngle(projection, feature.lng, feature.lat, feature.bearing ?? 0, ground);
  const color = cluster.color;

  ctx.save();
  // Shadow on the surface.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = opacity * (0.55 - 0.3 * liftFrac);
  ctx.translate(ground[0], ground[1]);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  tracePlane(ctx, size * (0.95 - 0.15 * liftFrac));
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  // Contrail: fading line behind the tail.
  ctx.globalCompositeOperation = 'lighter';
  const trailLength = size * (2.6 + 2 * liftFrac);
  const trail = ctx.createLinearGradient(-size, 0, -size - trailLength, 0);
  trail.addColorStop(0, color);
  trail.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = opacity * 0.7;
  ctx.strokeStyle = trail;
  ctx.lineWidth = Math.max(1, size * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-size * 0.9, 0);
  ctx.lineTo(-size - trailLength, 0);
  ctx.stroke();

  // Body: accent fill, dark keyline, white highlight on the sun-facing wing for volume.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = opacity;
  tracePlane(ctx, size);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(4,6,10,0.9)';
  ctx.stroke();
  ctx.globalAlpha = opacity * 0.85;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(0.05 * size, -0.16 * size);
  ctx.lineTo(-0.25 * size, -0.95 * size);
  ctx.lineTo(-0.1 * size, -0.2 * size);
  ctx.lineTo(-0.6 * size, -0.05 * size);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return [px, py];
}

function formatValue(value: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

/** Topmost hit within the target radius, or null. */
export function hitTest(hits: HitTarget[], x: number, y: number): HitTarget | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i];
    if (Math.hypot(hit.x - x, hit.y - y) <= hit.r + 3) return hit;
  }
  return null;
}
