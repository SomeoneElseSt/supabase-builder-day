import { useEffect, useMemo, useRef } from 'react';
import { geoDistance, geoOrthographic, geoPath } from 'd3-geo';
import { mesh } from 'topojson-client';
import world from 'world-atlas/countries-110m.json';
import { subsolarPoint, type LngLat } from './solar';
import { loadEarthImages } from './textures';
import { createEarthRenderer, type EarthRenderer } from './webgl';
import { createDetailManager } from './detail';
import { drawStarfield } from './stars';
import { buildClusters, drawLayers, hitTest, zoomBucket, type Cluster, type GlobeLayer, type HitTarget } from './layers';
import './globe.css';

export type GlobePin = {
  id: string;
  lat: number;
  lng: number;
  coverUrl?: string;
  label?: string;
  /** CSS color for the ring. Defaults to the globe accent. */
  accent?: string;
};

export type EarthGlobeProps = {
  pins?: GlobePin[];
  onPinClick?: (pin: GlobePin) => void;
  /** Fires with the ids of pins on the visible hemisphere whenever that set changes. */
  onVisiblePinsChange?: (ids: string[]) => void;
  /** Initial view centre [lng, lat]. */
  initialCenter?: LngLat;
  /** Degrees per second when idle. 0 disables auto-rotation. */
  autoRotateSpeed?: number;
  /** Override "now" for the terminator (e.g. for scrubbing). */
  date?: Date;
  className?: string;
  /** Live data layers, drawn as zoom-aware clustered dots under the pins. */
  layers?: GlobeLayer[];
  onFeatureClick?: (layerId: string, featureId: string) => void;
};

const MIN_ZOOM = 0.7;
const MAX_ZOOM = 10;
const WHEEL_ZOOM_SENSITIVITY = 0.0007;
const IDLE_RESUME_MS = 2500;
const HALF_PI = Math.PI / 2;
const ATMOSPHERE_PX = 34;
// Sphere diameter as a fraction of the smaller viewport side at zoom 1.
const GLOBE_FILL = 0.86;
const DRAG_CLICK_TOLERANCE_PX = 4;
const ACCENT = '#f2b45a';

type Topo = Parameters<typeof mesh>[0];
type TopoObject = Parameters<typeof mesh>[1] & { type: 'GeometryCollection' };
const topology = world as unknown as Topo;
const BORDERS = mesh(topology, topology.objects.countries as TopoObject, (a, b) => a !== b);

const EMPTY_LAYERS: GlobeLayer[] = [];

let warnedNoWebgl = false;
function warnNoWebgl() {
  if (warnedNoWebgl) return;
  warnedNoWebgl = true;
  console.warn('[globe] WebGL2 unavailable or shader failed; sphere not rendered');
}

type ViewState = {
  rotate: [number, number];
  zoom: number;
  velocity: [number, number];
  lastInteraction: number;
  dragging: boolean;
  /** Eased fly-to target (set by cluster clicks, cleared by any drag). */
  target: { rotate: [number, number]; zoom: number } | null;
};

export function EarthGlobe({
  pins = [],
  onPinClick,
  layers = EMPTY_LAYERS,
  onFeatureClick,
  onVisiblePinsChange,
  initialCenter = [-30, 20],
  autoRotateSpeed = 4,
  date,
  className,
}: EarthGlobeProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const starsRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sphereRef = useRef<HTMLCanvasElement>(null);
  const pinEls = useRef(new Map<string, HTMLButtonElement>());
  const view = useRef<ViewState>({
    rotate: [-initialCenter[0], -initialCenter[1]],
    zoom: 1,
    velocity: [0, 0],
    lastInteraction: 0,
    dragging: false,
    target: null,
  });

  const live = useRef({ pins, onVisiblePinsChange, autoRotateSpeed, date, layers, onFeatureClick });
  live.current = { pins, onVisiblePinsChange, autoRotateSpeed, date, layers, onFeatureClick };

  const projection = useMemo(() => geoOrthographic().clipAngle(90).precision(0.5), []);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const stars = starsRef.current;
    const sphere = sphereRef.current;
    const ctx = canvas?.getContext('2d');
    const starsCtx = stars?.getContext('2d');
    if (!wrap || !canvas || !stars || !sphere || !ctx || !starsCtx) return;
    const renderer: EarthRenderer | null = createEarthRenderer(sphere);
    const detail = createDetailManager((frame) => renderer?.setDetail(frame.day, frame.night, frame.box));


    let width = 0;
    let height = 0;
    let dpr = 1;
    let frame = 0;
    let lastTime = performance.now();
    let lastVisibleKey = '';
    let clusters: Cluster[] = [];
    let clusterKey = '';
    let clusteredLayers: GlobeLayer[] | null = null;
    const hits: HitTarget[] = [];

    // Re-cluster only when data, viewport, or the quantised zoom changes — never per rotation frame.
    const refreshClusters = () => {
      const bucket = zoomBucket(view.current.zoom);
      const key = `${bucket}|${Math.min(width, height)}`;
      if (key === clusterKey && clusteredLayers === live.current.layers) return;
      clusters = buildClusters(live.current.layers, Math.min(width, height) * GLOBE_FILL * 0.5 * bucket);
      clusterKey = key;
      clusteredLayers = live.current.layers;
    };
    let disposed = false;
    let sun: LngLat = subsolarPoint(new Date());
    let sunComputedAt = 0;

    loadEarthImages(renderer?.maxTextureSize ?? 0).then((loaded) => {
      if (disposed) return;
      if (loaded && renderer) renderer.setImages(loaded);
    });

    const path = geoPath(projection, ctx);

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const target of [canvas, stars, sphere]) {
        target.width = Math.round(width * dpr);
        target.height = Math.round(height * dpr);
      }
      starsCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStarfield(starsCtx, width, height);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();

    const refreshSun = (now: number) => {
      if (now - sunComputedAt < 10_000 && !live.current.date) return;
      sun = subsolarPoint(live.current.date ?? new Date());
      sunComputedAt = now;
    };

    const draw = (radius: number) => {
      const cx = width / 2;
      const cy = height / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (renderer?.hasImages()) {
        const [lambda, phi] = view.current.rotate;
        detail.update({ center: [-lambda, -phi], radiusPx: radius, halfDiagonalPx: Math.hypot(width, height) / 2, dpr });
        renderer.setDetailMix(detail.mix(1 / 60));
        renderer.render({ width, height, dpr, cx, cy, radius, atmosphere: ATMOSPHERE_PX, center: [-lambda, -phi], sun });
      } else if (!renderer) {
        warnNoWebgl();
      }

      // Hairline borders, barely there, for geographic orientation.
      ctx.beginPath();
      path(BORDERS);
      ctx.strokeStyle = 'rgba(235,242,255,0.13)';
      ctx.lineWidth = 0.5;
      ctx.stroke();

      // Thin rim highlight at the limb.
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 0.25, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(190,225,255,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const [lambda, phi] = view.current.rotate;
      refreshClusters();
      drawLayers({ ctx, projection, clusters, zoom: view.current.zoom, center: [-lambda, -phi], hits });
    };

    const placePins = () => {
      const [lambda, phi] = view.current.rotate;
      const center: LngLat = [-lambda, -phi];
      const visible: string[] = [];
      for (const pin of live.current.pins) {
        const el = pinEls.current.get(pin.id);
        if (!el) continue;
        const distance = geoDistance([pin.lng, pin.lat], center);
        const point = projection([pin.lng, pin.lat]);
        if (distance >= HALF_PI || !point) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const facing = Math.cos(distance);
        el.style.opacity = String(Math.min(1, facing * 3));
        el.style.pointerEvents = facing > 0.15 ? 'auto' : 'none';
        el.style.transform = `translate3d(${point[0]}px, ${point[1]}px, 0) scale(${0.6 + 0.4 * facing})`;
        el.style.zIndex = String(Math.round(facing * 1000));
        visible.push(pin.id);
      }
      const key = visible.join('|');
      if (key === lastVisibleKey) return;
      lastVisibleKey = key;
      live.current.onVisiblePinsChange?.(visible);
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const state = view.current;

      if (!state.dragging) {
        state.rotate[0] += state.velocity[0] * dt;
        state.rotate[1] = clampLat(state.rotate[1] + state.velocity[1] * dt);
        const decay = Math.pow(0.04, dt);
        state.velocity = [state.velocity[0] * decay, state.velocity[1] * decay];
        if (Math.hypot(...state.velocity) < 0.05) state.velocity = [0, 0];
      }
      if (state.target && !state.dragging) {
        const ease = 1 - Math.pow(0.002, dt);
        state.rotate[0] += shortestDelta(state.rotate[0], state.target.rotate[0]) * ease;
        state.rotate[1] += (state.target.rotate[1] - state.rotate[1]) * ease;
        state.zoom += (state.target.zoom - state.zoom) * ease;
        state.lastInteraction = now;
        if (Math.abs(state.target.zoom - state.zoom) < 0.01) state.target = null;
      }
      const idleFor = now - state.lastInteraction;
      if (!state.dragging && idleFor > IDLE_RESUME_MS) {
        const ease = Math.min(1, (idleFor - IDLE_RESUME_MS) / 2000);
        state.rotate[0] += live.current.autoRotateSpeed * ease * dt;
      }

      const radius = Math.min(width, height) * GLOBE_FILL * 0.5 * state.zoom;
      projection.scale(radius).translate([width / 2, height / 2]).rotate([state.rotate[0], state.rotate[1], 0]);

      refreshSun(now);
      draw(radius);
      placePins();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    // --- Interaction ---
    let lastPointer: [number, number, number] | null = null;
    let downAt: [number, number] | null = null;

    const handleClick = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const hit = hitTest(hits, clientX - rect.left, clientY - rect.top);
      if (!hit) return;
      const { cluster } = hit;
      if (cluster.count === 1) {
        live.current.onFeatureClick?.(cluster.layerId, cluster.lead.id);
        return;
      }
      // Cluster: fly in so it splits apart.
      view.current.target = {
        rotate: [-cluster.lng, clampLat(-cluster.lat)],
        zoom: Math.min(MAX_ZOOM, view.current.zoom * 2),
      };
    };

    const onPointerDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      view.current.dragging = true;
      view.current.target = null;
      view.current.velocity = [0, 0];
      downAt = [event.clientX, event.clientY];
      view.current.lastInteraction = performance.now();
      lastPointer = [event.clientX, event.clientY, performance.now()];
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!view.current.dragging || !lastPointer) return;
      const now = performance.now();
      const k = 90 / projection.scale();
      const dLng = (event.clientX - lastPointer[0]) * k;
      const dLat = -(event.clientY - lastPointer[1]) * k;
      const state = view.current;
      state.rotate[0] += dLng;
      state.rotate[1] = clampLat(state.rotate[1] + dLat);
      const elapsed = Math.max(1, now - lastPointer[2]) / 1000;
      state.velocity = [dLng / elapsed, dLat / elapsed];
      state.lastInteraction = now;
      lastPointer = [event.clientX, event.clientY, now];
    };
    const onPointerUp = (event: PointerEvent) => {
      const isClick = downAt && Math.hypot(event.clientX - downAt[0], event.clientY - downAt[1]) < DRAG_CLICK_TOLERANCE_PX;
      downAt = null;
      if (isClick) handleClick(event.clientX, event.clientY);
      view.current.dragging = false;
      view.current.lastInteraction = performance.now();
      if (lastPointer && performance.now() - lastPointer[2] > 80) view.current.velocity = [0, 0];
      lastPointer = null;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const state = view.current;
      state.target = null;
      state.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, state.zoom * Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY)));
      state.lastInteraction = performance.now();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    wrap.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer?.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      wrap.removeEventListener('wheel', onWheel);
    };
  }, [projection]);

  return (
    <div ref={wrapRef} className={`earth-globe ${className ?? ''}`}>
      <canvas ref={starsRef} className="earth-globe__canvas earth-globe__stars" aria-hidden />
      <canvas ref={sphereRef} className="earth-globe__canvas earth-globe__sphere" aria-hidden />
      <canvas ref={canvasRef} className="earth-globe__canvas" aria-label="Interactive globe" />
      <div className="earth-globe__pins">
        {pins.map((pin) => (
          <button
            key={pin.id}
            type="button"
            className="earth-globe__pin"
            style={{ ['--pin-accent' as string]: pin.accent ?? ACCENT, opacity: 0 }}
            title={pin.label}
            aria-label={pin.label ?? pin.id}
            onClick={() => onPinClick?.(pin)}
            ref={(el) => {
              if (el) pinEls.current.set(pin.id, el);
              else pinEls.current.delete(pin.id);
            }}
          >
            {pin.coverUrl ? (
              <img src={pin.coverUrl} alt="" draggable={false} loading="lazy" />
            ) : (
              <span className="earth-globe__pin-dot" />
            )}
            {pin.label && <span className="earth-globe__pin-label">{pin.label}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function shortestDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

function clampLat(value: number): number {
  return Math.max(-80, Math.min(80, value));
}

/** Kept for API compatibility; the time badge was removed by request and renders nothing. */
export function DayNightLegend(_props: { date?: Date }) {
  return null;
}
