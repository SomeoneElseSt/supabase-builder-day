import type { LngLat } from './solar';
import type { EarthImages } from './textures';
import type { DetailBox } from './detail';

const RAD = Math.PI / 180;

const VERTEX = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

// Everything is computed in a frame aligned to the view centre's meridian:
// X = out of the screen at the equator of that meridian, Y = east, Z = north.
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uTopo;
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uAtmosphere;
uniform float uCenterLng;
uniform float uSinP;
uniform float uCosP;
uniform vec3 uSun;
uniform vec3 uHalf;
uniform vec2 uTopoTexel;
uniform vec2 uDaySize;
uniform vec2 uNightSize;
uniform sampler2D uDetailDay;
uniform sampler2D uDetailNight;
uniform vec4 uDetailBox; // lonMin, latMin, lonMax, latMax (degrees)
uniform float uDetailMix;
out vec4 outColor;

const float PI = 3.14159265359;

vec3 sampleSeamless(sampler2D tex, vec2 uv, float uAlt) {
  // Pick the u parameterisation without the 0/1 wrap so mip selection has no seam.
  vec2 dx = vec2(dFdx(uv.x), dFdx(uv.y));
  vec2 dy = vec2(dFdy(uv.x), dFdy(uv.y));
  vec2 dxAlt = vec2(dFdx(uAlt), dx.y);
  vec2 dyAlt = vec2(dFdy(uAlt), dy.y);
  bool useAlt = abs(dxAlt.x) + abs(dyAlt.x) < abs(dx.x) + abs(dy.x);
  return textureGrad(tex, uv, useAlt ? dxAlt : dx, useAlt ? dyAlt : dy).rgb;
}

// Catmull-Rom bicubic in 9 bilinear taps: sharp magnification without the bilinear texel grid.
vec3 sampleBicubic(sampler2D tex, vec2 uv, vec2 size) {
  vec2 samplePos = uv * size;
  vec2 texPos1 = floor(samplePos - 0.5) + 0.5;
  vec2 f = samplePos - texPos1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (texPos1 - 1.0) / size;
  vec2 p3 = (texPos1 + 2.0) / size;
  vec2 p12 = (texPos1 + w2 / w12) / size;
  vec3 result = vec3(0.0);
  result += textureLod(tex, vec2(p0.x, p0.y), 0.0).rgb * w0.x * w0.y;
  result += textureLod(tex, vec2(p12.x, p0.y), 0.0).rgb * w12.x * w0.y;
  result += textureLod(tex, vec2(p3.x, p0.y), 0.0).rgb * w3.x * w0.y;
  result += textureLod(tex, vec2(p0.x, p12.y), 0.0).rgb * w0.x * w12.y;
  result += textureLod(tex, vec2(p12.x, p12.y), 0.0).rgb * w12.x * w12.y;
  result += textureLod(tex, vec2(p3.x, p12.y), 0.0).rgb * w3.x * w12.y;
  result += textureLod(tex, vec2(p0.x, p3.y), 0.0).rgb * w0.x * w3.y;
  result += textureLod(tex, vec2(p12.x, p3.y), 0.0).rgb * w12.x * w3.y;
  result += textureLod(tex, vec2(p3.x, p3.y), 0.0).rgb * w3.x * w3.y;
  return max(result, vec3(0.0));
}

// Cubic B-spline in 4 bilinear taps: very smooth, used for elevation so coasts/relief never stair-step.
float sampleBSpline(sampler2D tex, vec2 uv, vec2 texel) {
  vec2 coord = uv / texel - 0.5;
  vec2 i = floor(coord);
  vec2 f = coord - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) * texel;
  vec2 h1 = (i + 1.5 + w3 / g1) * texel;
  float a = textureLod(tex, vec2(h0.x, h0.y), 0.0).r;
  float b = textureLod(tex, vec2(h1.x, h0.y), 0.0).r;
  float c = textureLod(tex, vec2(h0.x, h1.y), 0.0).r;
  float d = textureLod(tex, vec2(h1.x, h1.y), 0.0).r;
  return g0.y * (g0.x * a + g1.x * b) + g1.y * (g0.x * c + g1.x * d);
}

// Mipmapped when minified, bicubic when magnified, blended across the transition.
vec3 sampleAdaptive(sampler2D tex, vec2 uv, float uAlt, vec2 size) {
  vec3 mipped = sampleSeamless(tex, uv, uAlt);
  float footprint = min(abs(dFdx(uAlt)) + abs(dFdy(uAlt)), abs(dFdx(uv.x)) + abs(dFdy(uv.x))) * size.x;
  float magnified = 1.0 - smoothstep(0.7, 1.2, footprint);
  if (magnified <= 0.0) return mipped;
  return mix(mipped, sampleBicubic(tex, uv, size), magnified);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 d = (p - uCenter) / uRadius;
  float r2 = dot(d, d);
  float r = sqrt(r2);
  float east = d.x;
  float up = -d.y;

  // Sphere point (clamped so derivatives stay defined right up to the limb).
  float z = sqrt(max(0.0, 1.0 - min(r2, 0.9999)));
  vec3 n = vec3(z * uCosP - up * uSinP, east, z * uSinP + up * uCosP);
  n = normalize(n);
  float lat = asin(clamp(n.z, -1.0, 1.0));
  float lng = uCenterLng + atan(n.y, n.x);
  float u = fract(lng / (2.0 * PI) + 0.5);
  float uAlt = fract(u + 0.5) - 0.5;
  vec2 uv = vec2(u, 0.5 - lat / PI);

  vec3 dayTex = sampleAdaptive(uDay, uv, uAlt, uDaySize);
  vec3 nightTex = sampleAdaptive(uNight, uv, uAlt, uNightSize);

  // Streamed high-res tiles for the visible region, feathered at the box edge.
  float lngDeg = (u - 0.5) * 360.0;
  lngDeg += lngDeg < uDetailBox.x ? 360.0 : 0.0;
  float latDeg = lat * 180.0 / PI;
  vec2 detailUv = vec2((lngDeg - uDetailBox.x) / (uDetailBox.z - uDetailBox.x),
                       (uDetailBox.w - latDeg) / (uDetailBox.w - uDetailBox.y));
  float detailEdge = min(min(detailUv.x, 1.0 - detailUv.x), min(detailUv.y, 1.0 - detailUv.y));
  float detailWeight = smoothstep(0.0, 0.03, detailEdge) * uDetailMix;
  if (detailWeight > 0.0) {
    dayTex = mix(dayTex, textureLod(uDetailDay, detailUv, 0.0).rgb, detailWeight);
    nightTex = mix(nightTex, textureLod(uDetailNight, detailUv, 0.0).rgb, detailWeight);
  }

  float h = sampleBSpline(uTopo, uv, uTopoTexel);
  vec2 tx = vec2(uTopoTexel.x, 0.0);
  vec2 ty = vec2(0.0, uTopoTexel.y);
  float slope = sampleBSpline(uTopo, uv - tx, uTopoTexel) - sampleBSpline(uTopo, uv + tx, uTopoTexel)
              + sampleBSpline(uTopo, uv - ty, uTopoTexel) - sampleBSpline(uTopo, uv + ty, uTopoTexel);
  float ocean = 1.0 - smoothstep(0.004, 0.02, h);
  float shade = mix(clamp(1.0 + slope * 5.0, 0.7, 1.3), 1.0, ocean);

  float cosZenith = dot(n, uSun);
  float day = smoothstep(-0.1, 0.12, cosZenith);
  float light = day * (0.42 + 0.78 * sqrt(max(0.0, cosZenith)));

  float luma = dot(dayTex, vec3(0.3, 0.59, 0.11));
  vec3 rich = mix(vec3(luma), dayTex, vec3(1.22, 1.22, 1.3));
  // Deepen oceans a touch.
  rich = mix(rich, rich * vec3(0.82, 0.92, 1.08), ocean);
  vec3 color = rich * light * shade;

  float night = 1.0 - day;
  // Moonlit earthshine: luminance only, tinted cool blue (no green vegetation at night).
  color += (luma * vec3(0.10, 0.15, 0.28) + vec3(0.010, 0.026, 0.065) * (0.6 + 0.4 * ocean)) * night;
  // Keep only the lit pixels of the night map (its land base is teal); tint them sodium-warm.
  float lightLuma = dot(nightTex, vec3(0.3, 0.59, 0.11));
  float cityMask = smoothstep(0.06, 0.32, lightLuma);
  color += lightLuma * cityMask * night * vec3(2.6, 1.7, 0.78);

  float nh = max(0.0, dot(n, uHalf));
  float glint = (pow(nh, 400.0) * 0.45 + pow(nh, 40.0) * 0.06) * day * ocean;
  color += vec3(1.0, 0.96, 0.88) * glint;

  float fresnel = pow(1.0 - z, 2.2);
  float lit = smoothstep(-0.35, 0.3, cosZenith);
  float haze = fresnel * (0.2 + 0.8 * lit);
  color = mix(color, vec3(0.32, 0.58, 1.0), haze * 0.7);

  float discAlpha = clamp((1.0 - r) * uRadius, 0.0, 1.0);

  // Outer atmosphere: exponential falloff, brighter on the sun side.
  vec2 sunScreen = vec2(uSun.y, dot(uSun, vec3(-uSinP, 0.0, uCosP)));
  vec2 dirUp = r > 0.0 ? vec2(east, up) / r : vec2(0.0);
  float sunSide = 0.45 + 0.55 * smoothstep(-0.6, 0.8, dot(dirUp, sunScreen));
  float t = max(0.0, (r - 1.0) * uRadius / uAtmosphere);
  float glow = exp(-t * 4.0) * (1.0 - smoothstep(0.7, 1.0, t)) * sunSide * 0.85;
  vec3 glowColor = vec3(0.36, 0.62, 1.0);

  vec3 premul = color * discAlpha + glowColor * glow * (1.0 - discAlpha);
  float alpha = discAlpha + glow * (1.0 - discAlpha);
  outColor = vec4(premul, alpha);
}`;

export type SphereView = {
  width: number;
  height: number;
  dpr: number;
  cx: number;
  cy: number;
  radius: number;
  atmosphere: number;
  center: LngLat;
  sun: LngLat;
};

function createDetailTexture(gl: WebGL2RenderingContext, unit: number) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

export type EarthRenderer = {
  maxTextureSize: number;
  setDetail: (day: TexImageSource, night: TexImageSource, box: DetailBox) => void;
  setDetailMix: (mix: number) => void;
  setImages: (images: EarthImages) => void;
  hasImages: () => boolean;
  render: (view: SphereView) => void;
  dispose: () => void;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.warn('[globe] shader compile failed', gl.getShaderInfoLog(shader));
  return null;
}

function uploadTexture(gl: WebGL2RenderingContext, unit: number, image: TexImageSource) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  if (anisotropy) {
    const max = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
    gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
  }
  return texture;
}

/** GPU sphere renderer. Returns null when WebGL2 is unavailable. */
export function createEarthRenderer(canvas: HTMLCanvasElement): EarthRenderer | null {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[globe] program link failed', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const loc = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    resolution: loc('uResolution'),
    center: loc('uCenter'),
    radius: loc('uRadius'),
    atmosphere: loc('uAtmosphere'),
    centerLng: loc('uCenterLng'),
    sinP: loc('uSinP'),
    cosP: loc('uCosP'),
    sun: loc('uSun'),
    half: loc('uHalf'),
    topoTexel: loc('uTopoTexel'),
    daySize: loc('uDaySize'),
    nightSize: loc('uNightSize'),
    detailBox: loc('uDetailBox'),
    detailMix: loc('uDetailMix'),
  };
  gl.uniform1i(loc('uDay'), 0);
  gl.uniform1i(loc('uNight'), 1);
  gl.uniform1i(loc('uTopo'), 2);
  gl.uniform1i(loc('uDetailDay'), 3);
  gl.uniform1i(loc('uDetailNight'), 4);
  gl.uniform1f(uniforms.detailMix, 0);
  // 1×1 placeholders so units 3/4 are complete before any detail arrives.
  const detailTextures = [createDetailTexture(gl, 3), createDetailTexture(gl, 4)];

  let textures: (WebGLTexture | null)[] = [];

  return {
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    setImages(images) {
      textures = [
        uploadTexture(gl, 0, images.day),
        uploadTexture(gl, 1, images.night),
        uploadTexture(gl, 2, images.topology),
      ];
      gl.uniform2f(uniforms.topoTexel, 1 / images.topology.width, 1 / images.topology.height);
      gl.uniform2f(uniforms.daySize, images.day.width, images.day.height);
      gl.uniform2f(uniforms.nightSize, images.night.width, images.night.height);
    },
    hasImages: () => textures.length > 0,
    setDetail(day, night, box) {
      for (const [index, source] of [day, night].entries()) {
        gl.activeTexture(gl.TEXTURE3 + index);
        gl.bindTexture(gl.TEXTURE_2D, detailTextures[index]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      }
      gl.uniform4f(uniforms.detailBox, box.lonMin, box.latMin, box.lonMax, box.latMax);
    },
    setDetailMix(mix) {
      gl.uniform1f(uniforms.detailMix, mix);
    },
    render(view) {
      const { dpr } = view;
      const pixelWidth = Math.round(view.width * dpr);
      const pixelHeight = Math.round(view.height * dpr);
      gl.viewport(0, 0, pixelWidth, pixelHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const lat0 = view.center[1] * RAD;
      const sinP = Math.sin(lat0);
      const cosP = Math.cos(lat0);
      const delta = (view.sun[0] - view.center[0]) * RAD;
      const sunLat = view.sun[1] * RAD;
      const sun = [Math.cos(sunLat) * Math.cos(delta), Math.cos(sunLat) * Math.sin(delta), Math.sin(sunLat)];
      const half = [sun[0] + cosP, sun[1], sun[2] + sinP];
      const halfLength = Math.hypot(half[0], half[1], half[2]) || 1;

      gl.uniform2f(uniforms.resolution, pixelWidth, pixelHeight);
      gl.uniform2f(uniforms.center, view.cx * dpr, view.cy * dpr);
      gl.uniform1f(uniforms.radius, view.radius * dpr);
      gl.uniform1f(uniforms.atmosphere, view.atmosphere * dpr);
      gl.uniform1f(uniforms.centerLng, view.center[0] * RAD);
      gl.uniform1f(uniforms.sinP, sinP);
      gl.uniform1f(uniforms.cosP, cosP);
      gl.uniform3f(uniforms.sun, sun[0], sun[1], sun[2]);
      gl.uniform3f(uniforms.half, half[0] / halfLength, half[1] / halfLength, half[2] / halfLength);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      for (const texture of [...textures, ...detailTextures]) gl.deleteTexture(texture);
      gl.deleteProgram(program);
      gl.deleteBuffer(quad);
    },
  };
}
