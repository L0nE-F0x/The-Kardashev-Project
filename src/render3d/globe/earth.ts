/**
 * The 3D Earth, painted from the game's own world raster (worldmap.bin) in the pixel map's palette: biome ramps,
 * continental shelves in the sea's depth bands, ridged relief, an Arctic ice cap, city lights on the night side,
 * weather (bake.ts) and the atmosphere.
 *
 * Nothing here may shimmer while the globe turns: every edge the shader draws (coasts, the surf line, region
 * borders, the limb) is anti-aliased from its own screen-space derivative, and all fine detail comes from
 * mipmapped textures (never from procedural noise evaluated per pixel), so it fades out smoothly with distance
 * instead of aliasing.
 *
 * Three levels of shader (quality.ts): `high` adds a third octave of detail, fine relief, smooth (bicubic) coasts
 * close up, ripples in the sun's glint, lights that break into lamps and twinkle, the towns' glow under cloud,
 * detail that stays square towards the poles (DETAIL below) and clouds lit from the sun's side by a second look
 * at the weather; `low` drops the clouds' shadows on the ground. The night side skips the cloud shadows and the
 * day side the city lights, so `medium` and `low` look up no more than the old Earth did. The space views and
 * the website's hero borrow all of it.
 */
import * as THREE from 'three/webgpu';
import type { Node, TextureNode } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  int,
  inversesqrt,
  ivec2,
  length,
  log2,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  texture,
  textureSize,
  uniform,
  uniformArray,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { MapLod } from '../../world/mapData';
import { BIOME } from '../../content/mapcodes';
import { PALETTE, type ColorKey } from '../../render/palette';
import { quality, type QualityLevel } from '../quality';
import { boxBlur, cityLights, clamp01, cloudNoise, dataTex, detailMaps, fbm3, hash3, noise3, RAD, sparkleMap, sstep, WEATHER_WARP, weatherMap } from './bake';

export const R = 100;

/** Unit vector for a longitude/latitude (matches SphereGeometry's uv mapping). */
export function dir(lon: number, lat: number, out = new THREE.Vector3()) {
  const phi = (lon + 180) * RAD, th = (90 - lat) * RAD;
  return out.set(-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th));
}
export function lonLatOf(p: THREE.Vector3): { lon: number; lat: number } {
  const n = p.clone().normalize();
  const lat = 90 - Math.acos(Math.max(-1, Math.min(1, n.y))) / RAD;
  let lon = Math.atan2(n.z, -n.x) / RAD - 180;
  if (lon < -180) lon += 360;
  return { lon, lat };
}

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const P = (k: ColorKey) => hex(PALETTE[k]);
/** A palette colour as a linear-light TSL vec3 (the shaders work in linear light). */
function linVec3(k: ColorKey | string) {
  const c = new THREE.Color(k in PALETTE ? PALETTE[k as ColorKey] : k);
  return vec3(c.r, c.g, c.b);
}

/**
 * Biome ramps [shadow, base, light] from the pixel map's terrain painter (render/worldMap/terrain.ts), blended
 * smoothly here instead of dithered. The forests sit a step darker than the flat map's and the dry lands a step
 * lighter: seen from space it's that contrast (dark forest, bright desert, white ice) that reads as a planet.
 */
const RAMPS: Record<number, [ColorKey, ColorKey, ColorKey]> = {
  [BIOME.ICE]: ['ice1', 'ice2', 'ice3'],
  [BIOME.TUNDRA]: ['rck4', 'rck5', 'grn5'],
  [BIOME.BOREAL]: ['grn1', 'grn2', 'grn3'],
  [BIOME.TEMPERATE]: ['grn2', 'grn3', 'grn4'],
  [BIOME.GRASS]: ['grn5', 'snd5', 'snd6'],
  [BIOME.DESERT]: ['snd5', 'snd6', 'snd7'],
  [BIOME.SAVANNA]: ['snd4', 'grn5', 'snd6'],
  [BIOME.RAINFOREST]: ['grn1', 'grn2', 'grn3'],
  [BIOME.MOUNTAIN]: ['rck3', 'rck4', 'rck5'],
  [BIOME.ALPINE]: ['rck4', 'rck5', 'rck6'],
  [BIOME.PLATEAU]: ['rck4', 'snd4', 'rck5'],
  [BIOME.WETLAND]: ['grn2', 'cyn2', 'grn4'],
  [BIOME.FARMLAND]: ['grn3', 'grn4', 'grn6'],
  [BIOME.LAKE]: ['sea5', 'sea6', 'sea6'],
  [BIOME.RIVER]: ['sea5', 'sea6', 'sea6'],
};
/** Relief per biome (0..1), before smoothing and the ridges. */
const HEIGHT: Record<number, number> = { [BIOME.MOUNTAIN]: 0.72, [BIOME.ALPINE]: 1, [BIOME.PLATEAU]: 0.42, [BIOME.ICE]: 0.28, [BIOME.TUNDRA]: 0.16, [BIOME.BOREAL]: 0.08 };
/** How much each biome's relief is broken into ridges. */
const RIDGED: Record<number, number> = { [BIOME.MOUNTAIN]: 1, [BIOME.ALPINE]: 1, [BIOME.PLATEAU]: 0.5, [BIOME.TUNDRA]: 0.4 };

export interface EarthTextures {
  /** Land (1) vs sea (0), blurred at twice the raster's size: the shader cuts coasts out of it. */
  land: THREE.DataTexture;
  /** Land albedo (sRGB; sea pixels carry the nearest land colour so a smooth coast never shows sea on land); a = how rugged. */
  color: THREE.DataTexture;
  /** r = continental shelf (sqrt of the blurred land share), g = slow ocean variation, b/a = relief slope. */
  data: THREE.DataTexture;
  region: THREE.DataTexture;
  /** City lights: r = amber, g = white. */
  lights: THREE.DataTexture;
  /** The noise that streams through the weather (r); the shaders threshold it by the climate. */
  clouds: THREE.DataTexture;
  /** The climate, static on the globe: r = how overcast, g/b = a warp for the noise, a = how deep the cloud stands. */
  weather: THREE.DataTexture;
  /** A small tiling noise (four channels) for fine detail; mipmapped, so it fades out with distance. */
  detail: THREE.DataTexture;
  /** Its companion: a tiling ridged height field's slope (r, g) and height (b), and billows (a). */
  relief: THREE.DataTexture;
  /** A tile of pin-point lights (r) and their numbers (g): a city's glow seen close, the galaxy's dust of stars. */
  sparkle: THREE.DataTexture;
}

let cached: EarthTextures | null = null;
/** The textures if the globe has built them already (space views borrow the real Earth). */
export const cachedEarthTextures = () => cached;

/**
 * The land field at twice the raster's size, smoothed (three box blurs of the doubled field, worked out straight
 * from the raster: each doubled sample is a fixed mix of four cells per axis), so the coast cut from it is smooth.
 */
function landField(isLand: Uint8Array, W: number, H: number): Uint8Array {
  const W2 = W * 2, H2 = H * 2;
  const tmp = new Uint8Array(W2 * H);
  for (let y = 0; y < H; y++) {
    const r = y * W, o = y * W2;
    for (let k = 0; k < W; k++) {
      const a = isLand[r + (k >= 2 ? k - 2 : k - 2 + W)], b = isLand[r + (k >= 1 ? k - 1 : W - 1)], c = isLand[r + k];
      const d = isLand[r + (k + 1 < W ? k + 1 : 0)], e = isLand[r + (k + 2 < W ? k + 2 : k + 2 - W)];
      tmp[o + k * 2] = a + 9 * b + 13 * c + 4 * d;
      tmp[o + k * 2 + 1] = 4 * b + 13 * c + 9 * d + e;
    }
  }
  const out = new Uint8Array(W2 * H2);
  const s = 255 / 729;
  for (let j = 0; j < H; j++) {
    const a = Math.max(0, j - 2) * W2, b = Math.max(0, j - 1) * W2, c = j * W2, d = Math.min(H - 1, j + 1) * W2, e = Math.min(H - 1, j + 2) * W2;
    const o0 = j * 2 * W2, o1 = o0 + W2;
    for (let x = 0; x < W2; x++) {
      out[o0 + x] = (tmp[a + x] + 9 * tmp[b + x] + 13 * tmp[c + x] + 4 * tmp[d + x]) * s + 0.5;
      out[o1 + x] = (4 * tmp[b + x] + 13 * tmp[c + x] + 9 * tmp[d + x] + tmp[e + x]) * s + 0.5;
    }
  }
  return out;
}

/** Build the textures once (a second or two on a laptop). Rows run north → south. */
export function earthTextures(lod: MapLod): EarthTextures {
  if (cached) return cached;
  const { W, H } = lod;
  const N = W * H;
  // land, with the Arctic pack ice as land (the pixel map paints it too, with the same wobbly edge)
  const isLand = new Uint8Array(N);
  const ice = new Uint8Array(N);
  const iceLine = new Float32Array(W);
  for (let x = 0; x < W; x++) iceLine[x] = 80.5 + (fbm3(Math.cos(x / W * Math.PI * 2) * 3, 3.3, Math.sin(x / W * Math.PI * 2) * 3, 41, 3) - 0.5) * 8;
  for (let y = 0; y < H; y++) {
    const lat = 90 - (y + 0.5) * lod.res;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const b = lod.biome[i];
      if (b !== BIOME.OCEAN && b !== BIOME.LAKE) isLand[i] = 1;
      else if (b === BIOME.OCEAN && lat > iceLine[x]) { isLand[i] = 1; ice[i] = 1; }
    }
  }

  // relief: biome heights, smoothed into massifs, broken into ridges
  const hgt = new Float32Array(N);
  // (lakes sit at lowland height: as pits they drew a dark ring round every small lake)
  for (let i = 0; i < N; i++) hgt[i] = isLand[i] ? (ice[i] ? 0.12 : HEIGHT[lod.biome[i]] ?? 0.04) : lod.biome[i] === BIOME.LAKE ? 0.04 : 0;
  boxBlur(hgt, W, H, 2, 2);
  const ridge = new Float32Array(N);
  for (let i = 0; i < N; i++) ridge[i] = isLand[i] && !ice[i] ? RIDGED[lod.biome[i]] ?? 0 : 0;
  boxBlur(ridge, W, H, 1, 1);
  // unit vectors per cell (as dir(): trig per row and per column, not per cell)
  const unit = new Float32Array(N * 3);
  const cphi = new Float32Array(W), sphi = new Float32Array(W);
  for (let x = 0; x < W; x++) { const phi = (x + 0.5) * lod.res * RAD; cphi[x] = Math.cos(phi); sphi[x] = Math.sin(phi); }
  for (let y = 0; y < H; y++) {
    const th = (y + 0.5) * lod.res * RAD, st = Math.sin(th), ct = Math.cos(th);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      unit[o] = -cphi[x] * st; unit[o + 1] = ct; unit[o + 2] = sphi[x] * st;
    }
  }
  for (let i = 0; i < N; i++) {
    if (hgt[i] < 0.02) continue;
    const px = unit[i * 3], py = unit[i * 3 + 1], pz = unit[i * 3 + 2];
    // a gentle broad swell and low hills everywhere, ridged noise (~1.4° ridges, with finer spurs) over the ranges
    const sw = noise3(px * 9, py * 9 + 7, pz * 9, 63);
    const rk = ridge[i];
    if (rk < 0.01) { hgt[i] = hgt[i] * (0.7 + sw * 0.6) + (noise3(px * 31, py * 31, pz * 31, 52) - 0.5) * 0.035; continue; }
    const rn = 1 - Math.abs(fbm3(px * 42 + 3, py * 42, pz * 42, 61, 3) * 2 - 1);
    const spur = 1 - Math.abs(noise3(px * 104, py * 104, pz * 104, 83) * 2 - 1);
    hgt[i] *= (1 - rk) * (0.7 + sw * 0.6) + rk * (0.22 + rn * rn * 0.95 + spur * rn * 0.22);
  }
  boxBlur(hgt, W, H, 1, 1);

  // continental shelves: the land share over ~2.5° (the pixel map's shelf field), at half size (it's that smooth)
  const SW = W >> 1, SH = H >> 1;
  const shelf = new Float32Array(SW * SH);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    let s = 0;
    for (let q = 0; q < 4; q++) { const i = (y * 2 + (q >> 1)) * W + x * 2 + (q & 1); if (isLand[i] && !ice[i]) s++; }
    shelf[y * SW + x] = s / 4;
  }
  boxBlur(shelf, SW, SH, Math.max(1, Math.round(1.25 / lod.res)), 2);
  // slow variation over the open sea (deep currents), on a coarse grid
  const CW = W >> 3, CH = (H >> 3) + 1;
  const coarse = new Float32Array(CW * CH);
  const v = new THREE.Vector3();
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    dir((x / CW) * 360 - 180, 90 - (y / (CH - 1)) * 180, v);
    coarse[y * CW + x] = fbm3(v.x * 5 + 11, v.y * 5, v.z * 5, 71, 3);
  }
  /** Bilinear lookup in one of those grids (it wraps east-west); x, y in its cells. */
  const grid = (g: Float32Array, gw: number, gh: number, x: number, y: number) => {
    const x0f = Math.floor(x), y0 = Math.max(0, Math.min(gh - 2, Math.floor(y))), tx = x - x0f, ty = Math.max(0, Math.min(1, y - y0));
    const x0 = (x0f + gw) % gw, x1 = x0 + 1 === gw ? 0 : x0 + 1;
    const a = g[y0 * gw + x0], b = g[y0 * gw + x1], c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };

  const color = new Uint8Array(N * 4);
  const data = new Uint8Array(N * 4);
  const ramps: Record<number, [number, number, number][]> = {};
  for (const k of Object.keys(RAMPS)) ramps[Number(k)] = RAMPS[Number(k)].map(P);
  const fieldCols = (['grn4', 'grn5', 'grn6', 'snd5', 'grn5', 'snd6', 'grn3'] as ColorKey[]).map(P);
  const snow = P('ice3'), snowShade = P('ice1'), river = P('sea5'), rock = P('rck4');
  const olive = hex('#9a9548'), rust = hex('#b8683c'), pale = P('snd8'), pine = P('grn0');
  const GS = 6; // slope → byte
  // ── pass 1: the data texture, and each land cell's base colour from its biome's ramp
  for (let y = 0; y < H; y++) {
    const aLat = Math.abs(90 - (y + 0.5) * lod.res);
    const warm = 1 - sstep(16, 52, aLat);
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const o = i * 4;
      // the slope of the relief (east, north), baked so the shader needs one fetch and mipmaps filter it
      const xl = x === 0 ? W - 1 : x - 1, xr = x === W - 1 ? 0 : x + 1, yu = y === 0 ? 0 : y - 1, yd = y === H - 1 ? y : y + 1;
      const gx = (hgt[y * W + xr] - hgt[y * W + xl]) * 0.5, gy = (hgt[yu * W + x] - hgt[yd * W + x]) * 0.5;
      data[o] = Math.round(Math.sqrt(clamp01(grid(shelf, SW, SH, x * 0.5 - 0.25, y * 0.5 - 0.25))) * 255);
      data[o + 2] = Math.round(clamp01(0.5 + gx * GS) * 255);
      data[o + 3] = Math.round(clamp01(0.5 + gy * GS) * 255);
      if (!isLand[i]) {
        // water: alpha 0 (the colour is filled from the land nearby below)
        data[o + 1] = Math.round(clamp01(grid(coarse, CW, CH, (x / W) * CW, (y / (H - 1)) * (CH - 1))) * 255);
        continue;
      }
      data[o + 1] = 128;
      const b = lod.biome[i];
      const px = unit[i * 3], py = unit[i * 3 + 1], pz = unit[i * 3 + 2];
      const ramp = ice[i] ? ramps[BIOME.ICE] : ramps[b] ?? ramps[BIOME.TEMPERATE];
      // broad painterly patches pick the tone along the ramp
      const t = clamp01(fbm3(px * 14, py * 14, pz * 14, 3, 3) * 1.7 - 0.35);
      const lo = t < 0.5 ? 0 : 1;
      const c0 = ramp[lo], c1 = ramp[lo + 1];
      const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
      let r = c0[0] + (c1[0] - c0[0]) * k, g = c0[1] + (c1[1] - c0[1]) * k, bl = c0[2] + (c1[2] - c0[2]) * k;
      // the climate within a biome: slow drifts of hue, so no two countries share one green
      const clim = fbm3(px * 4.5 + 9, py * 4.5, pz * 4.5, 27, 2);
      let tint: [number, number, number] | null = null, tk = 0;
      if (b === BIOME.TEMPERATE || b === BIOME.FARMLAND || b === BIOME.GRASS || b === BIOME.SAVANNA) { tint = olive; tk = warm * (0.1 + clim * 0.3); } // sun-bleached towards the tropics
      else if (b === BIOME.BOREAL) { tint = pine; tk = sstep(52, 68, aLat) * 0.3 + (clim - 0.5) * 0.3; }
      else if (b === BIOME.DESERT) {
        // red deserts and pale ones
        tint = clim > 0.5 ? rust : pale;
        tk = clim > 0.5 ? sstep(0.5, 0.72, clim) * 0.6 : sstep(0.5, 0.3, clim) * 0.4;
      }
      if (tint && tk > 0) { r += (tint[0] - r) * tk; g += (tint[1] - g) * tk; bl += (tint[2] - bl) * tk; }
      color[o] = r; color[o + 1] = g; color[o + 2] = bl; color[o + 3] = 255;
    }
  }
  // ── soften the biomes' edges: two 3×3 passes over the land cells near a change of biome (water stays as it is)
  const soft: number[] = [];
  for (let y = 2; y < H - 2; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, b = lod.biome[i];
    if (!isLand[i] || b === BIOME.RIVER) continue;
    const l1 = y * W + (x >= 1 ? x - 1 : W - 1), l2 = y * W + (x >= 2 ? x - 2 : x - 2 + W), r1 = y * W + (x + 1 < W ? x + 1 : 0), r2 = y * W + (x + 2 < W ? x + 2 : x + 2 - W);
    if (lod.biome[l1] !== b || lod.biome[r1] !== b || lod.biome[i - W] !== b || lod.biome[i + W] !== b || lod.biome[l2] !== b || lod.biome[r2] !== b || lod.biome[i - 2 * W] !== b || lod.biome[i + 2 * W] !== b) soft.push(i);
  }
  const mixed = new Uint8Array(soft.length * 3);
  for (let pass = 0; pass < 2; pass++) {
    for (let q = 0; q < soft.length; q++) {
      const i = soft[q], x = i % W;
      const xl = x === 0 ? W - 1 : -1, xr = x === W - 1 ? 1 - W : 1;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -W; dy <= W; dy += W) {
        const wy = dy === 0 ? 2 : 1;
        for (let dx = 0; dx < 3; dx++) {
          const j = (i + dy + (dx === 0 ? xl : dx === 1 ? 0 : xr)) * 4;
          if (color[j + 3] < 200) continue;
          const wgt = dx === 1 ? wy * 2 : wy;
          r += color[j] * wgt; g += color[j + 1] * wgt; b += color[j + 2] * wgt; n += wgt;
        }
      }
      mixed[q * 3] = r / n; mixed[q * 3 + 1] = g / n; mixed[q * 3 + 2] = b / n;
    }
    for (let q = 0; q < soft.length; q++) { const o = soft[q] * 4; color[o] = mixed[q * 3]; color[o + 1] = mixed[q * 3 + 1]; color[o + 2] = mixed[q * 3 + 2]; }
  }
  // ── pass 2: what lies on the land (kept crisp: it goes on after the softening)
  for (let y = 0; y < H; y++) {
    const lat = 90 - (y + 0.5) * lod.res;
    const polar = sstep(48, 70, Math.abs(lat));
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!isLand[i]) continue;
      const o = i * 4;
      const b = lod.biome[i], h = hgt[i];
      const px = unit[i * 3], py = unit[i * 3 + 1], pz = unit[i * 3 + 2];
      let r = color[o], g = color[o + 1], bl = color[o + 2];
      if (b === BIOME.FARMLAND) {
        // a hint of patchwork: field colours by blocks, mixed in lightly
        const f = fieldCols[Math.floor(hash3(x >> 1, Math.floor(y / 1.5), 0, 11) * fieldCols.length)];
        r = r * 0.62 + f[0] * 0.38; g = g * 0.62 + f[1] * 0.38; bl = bl * 0.62 + f[2] * 0.38;
      } else if (b === BIOME.DESERT) {
        // dune seas: long east-west streaks
        const dn = fbm3(px * 30, py * 95, pz * 30, 21, 2);
        const lift = (sstep(0.55, 0.7, dn) - sstep(0.25, 0.4, 1 - dn) * 0.6) * 0.1;
        r *= 1 + lift; g *= 1 + lift; bl *= 1 + lift * 0.6;
      }
      // bare rock where the high ground isn't a mountain biome already
      if (h > 0.34 && !ice[i] && b !== BIOME.MOUNTAIN && b !== BIOME.ALPINE && b !== BIOME.ICE) {
        const k = sstep(0.34, 0.6, h) * 0.6;
        r += (rock[0] - r) * k; g += (rock[1] - g) * k; bl += (rock[2] - bl) * k;
      }
      // mottling: two sizes of it
      const m = (noise3(px * 70, py * 70, pz * 70, 9) - 0.5) * 0.18 + (noise3(px * 160, py * 160, pz * 160, 14) - 0.5) * 0.1;
      r *= 1 + m; g *= 1 + m; bl *= 1 + m;
      // snow on the high ranges (and more of it towards the poles)
      const snowAt = 0.9 - polar * 0.3;
      const snowK = ice[i] || h < snowAt - 0.16 ? 0 : sstep(snowAt, snowAt + 0.12, h + (fbm3(px * 60, py * 60, pz * 60, 13, 2) - 0.5) * 0.3);
      if (snowK > 0) {
        const xl = x === 0 ? W - 1 : x - 1, xr = x === W - 1 ? 0 : x + 1, yu = y === 0 ? 0 : y - 1, yd = y === H - 1 ? y : y + 1;
        const sc = hgt[y * W + xr] - hgt[y * W + xl] + hgt[yu * W + x] - hgt[yd * W + x] > 0 ? snowShade : snow;
        r += (sc[0] - r) * snowK; g += (sc[1] - g) * snowK; bl += (sc[2] - bl) * snowK;
      }
      // the valleys a touch darker, the high ground a touch lighter (reads at any distance, whatever the sun)
      const cav = 1 + (h - 0.3) * 0.14;
      color[o] = Math.max(0, Math.min(255, r * cav));
      color[o + 1] = Math.max(0, Math.min(255, g * cav));
      color[o + 2] = Math.max(0, Math.min(255, bl * cav));
      // rivers and inland water in the land layer stay the map's blue
      if (b === BIOME.RIVER) { color[o] = (color[o] + river[0]) / 2; color[o + 1] = (color[o + 1] + river[1]) / 2; color[o + 2] = (color[o + 2] + river[2]) / 2; }
    }
  }
  // spread land colours three cells out over the water (alpha stays low), so a smooth coast or lake shore never
  // shows the water's (empty) colour on land: ring by ring out from the shore
  let ring: number[] = [];
  for (let i = 0; i < N; i++) if (isLand[i]) ring.push(i);
  for (let pass = 0; pass < 3; pass++) {
    const next: number[] = [], cols: number[] = [];
    for (const i of ring) {
      const x = i % W, y = (i / W) | 0;
      for (let q = 0; q < 4; q++) {
        const j = q === 0 ? y * W + (x === W - 1 ? 0 : x + 1) : q === 1 ? y * W + (x === 0 ? W - 1 : x - 1) : q === 2 ? (y === 0 ? i : i - W) : y === H - 1 ? i : i + W;
        if (color[j * 4 + 3] !== 0) continue;
        // the mean of its coloured neighbours (land, or water coloured on an earlier ring)
        const jx = j % W, jy = (j / W) | 0;
        let r = 0, g = 0, b = 0, n = 0;
        for (let p = 0; p < 4; p++) {
          const m = (p === 0 ? jy * W + (jx === W - 1 ? 0 : jx + 1) : p === 1 ? jy * W + (jx === 0 ? W - 1 : jx - 1) : p === 2 ? (jy === 0 ? j : j - W) : jy === H - 1 ? j : j + W) * 4;
          if (color[m + 3] === 255 || color[m + 3] === 1) { r += color[m]; g += color[m + 1]; b += color[m + 2]; n++; }
        }
        color[j * 4 + 3] = 2; // claimed this ring; coloured (alpha 1) once the ring is done
        next.push(j);
        cols.push(r / n, g / n, b / n);
      }
    }
    for (let q = 0; q < next.length; q++) { const o = next[q] * 4; color[o] = cols[q * 3]; color[o + 1] = cols[q * 3 + 1]; color[o + 2] = cols[q * 3 + 2]; color[o + 3] = 1; }
    ring = next;
  }
  // alpha's job is done: it now says how rugged the land is (fine relief in the shader)
  for (let i = 0; i < N; i++) color[i * 4 + 3] = isLand[i] && !ice[i] ? Math.round(clamp01(hgt[i] * 1.2) * 255) : 0;

  // the big textures at full size for the game's map, half size for the coarse one (the website's hero)
  const big = W >= 1440;
  const { detail, relief } = detailMaps();
  cached = {
    land: dataTex(landField(isLand, W, H), W * 2, H * 2, THREE.RedFormat),
    color: dataTex(color, W, H, THREE.RGBAFormat, { srgb: true }),
    data: dataTex(data, W, H, THREE.RGBAFormat),
    region: dataTex(lod.region, W, H, THREE.RedFormat, { nearest: true }),
    lights: cityLights(lod, isLand, big),
    clouds: cloudNoise(big ? 2048 : 1024, big ? 1024 : 512),
    weather: weatherMap(lod),
    detail,
    relief,
    sparkle: sparkleMap(),
  };
  // the globe, the orbit view and space views all borrow these: never freed with a scene
  for (const t of Object.values(cached)) (t as THREE.Texture).userData.shared = true;
  return cached;
}

// ── materials ────────────────────────────────────────────────────────────────────────────────
export interface EarthUniforms {
  readonly sunDir: { value: THREE.Vector3 };
  readonly cloudShift: { value: number };
  readonly time: { value: number };
  readonly hoverCode: { value: number };
  readonly selCode: { value: number };
  readonly nightLights: { value: number };
  readonly cloudShadow: { value: number };
  readonly tintOn: { value: number };
  readonly regionTint: THREE.Vector4[];
  readonly haze: { value: THREE.Vector4 };
}

export interface CloudUniforms {
  readonly sunDir: { value: THREE.Vector3 };
  readonly cloudShift: { value: number };
  readonly opacity: { value: number };
}

export interface AtmosphereUniforms {
  readonly sunDir: { value: THREE.Vector3 };
}

export type EarthMaterial = THREE.MeshBasicNodeMaterial & { readonly u: EarthUniforms };
export type CloudMaterial = THREE.MeshBasicNodeMaterial & { readonly u: CloudUniforms };
export type AtmosphereMaterial = THREE.MeshBasicNodeMaterial & { readonly u: AtmosphereUniforms };

const AMBER = vec3(1.0, 0.56, 0.22);
const WHITE = vec3(1.0, 0.88, 0.70);

/** Unit-sphere frame for a surface normal: east (towards higher longitude). */
function eastOf(n: Node<'vec3'>): Node<'vec3'> {
  const e = vec3(n.z, 0.0, n.x.negate());
  const l = length(e);
  return l.greaterThan(1e-5).select(e.div(max(l, 1e-5)), vec3(1.0, 0.0, 0.0)) as unknown as Node<'vec3'>;
}

/** Cubic B-spline weights for 4-tap bicubic filtering. */
function bsW(v: Node<'float'>): Node<'vec4'> {
  const n = vec4(1.0, 2.0, 3.0, 4.0).sub(v);
  const s = n.mul(n).mul(n);
  const x = s.x;
  const y = s.y.sub(s.x.mul(4.0));
  const z = s.z.sub(s.y.mul(4.0)).add(s.x.mul(6.0));
  return vec4(x, y, z, float(6.0).sub(x).sub(y).sub(z)).div(6.0) as unknown as Node<'vec4'>;
}

/**
 * Smooth (B-spline) sampling of a one-channel field in four bilinear taps: contours cut from it are smooth curves,
 * not the little squares a plain bilinear lookup gives when it's magnified.
 */
function bicubicR(t: TextureNode, uvCoord: Node<'vec2'>, gx: Node<'vec2'>, gy: Node<'vec2'>): Node<'float'> {
  const size = vec2(textureSize(t, int(0)) as unknown as Node<'uvec2'>);
  const p0 = uvCoord.mul(size).sub(0.5);
  const f = fract(p0);
  const p = p0.sub(f);
  const xc = bsW(f.x);
  const yc = bsW(f.y);
  const c = vec4(p.x, p.x, p.y, p.y).add(vec4(-0.5, 1.5, -0.5, 1.5));
  const s = vec4(xc.x.add(xc.y), xc.z.add(xc.w), yc.x.add(yc.y), yc.z.add(yc.w));
  const o = c.add(vec4(xc.y, xc.w, yc.y, yc.w).div(s)).div(vec4(size.x, size.x, size.y, size.y));
  const s0 = t.sample(vec2(o.x, o.z)).grad(gx, gy).r;
  const s1 = t.sample(vec2(o.y, o.z)).grad(gx, gy).r;
  const s2 = t.sample(vec2(o.x, o.w)).grad(gx, gy).r;
  const s3 = t.sample(vec2(o.y, o.w)).grad(gx, gy).r;
  const sx = s.x.div(s.x.add(s.y));
  const sy = s.z.div(s.z.add(s.w));
  return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy) as unknown as Node<'float'>;
}

/** Sunlight reddening as the sun sinks towards the horizon. */
function sunTint(dn: Node<'float'>): Node<'vec3'> {
  return mix(vec3(1.0, 0.47, 0.21), vec3(1.0, 0.97, 0.92), smoothstep(-0.06, 0.24, dn)) as unknown as Node<'vec3'>;
}

/** Atmospheric scatter tint by sun elevation. */
function airGlow(dn: Node<'float'>): Node<'vec3'> {
  return mix(vec3(0.72, 0.30, 0.13), vec3(0.30, 0.58, 1.0), smoothstep(-0.03, 0.24, dn)).mul(
    smoothstep(-0.2, 0.04, dn),
  ) as unknown as Node<'vec3'>;
}

/** Limb halo colour by height `h` above ground (in planet radii), sun height `dn`, and forward-scatter `fwd`. */
function haloAt(h: Node<'float'>, dn: Node<'float'>, fwd: Node<'float'>): Node<'vec3'> {
  const thin = exp(h.negate().div(0.007));
  const wide = exp(h.negate().div(0.04));
  const dayK = smoothstep(-0.03, 0.24, dn);
  const lit = smoothstep(-0.2, 0.04, dn);
  const c0 = airGlow(dn)
    .mul(thin)
    .mul(0.85)
    .add(mix(vec3(0.20, 0.17, 0.40), vec3(0.26, 0.52, 1.0), dayK).mul(lit).mul(wide).mul(0.25))
    .add(vec3(0.70, 0.86, 1.0).mul(thin).mul(thin).mul(dayK).mul(0.4));
  const c = c0.mul(float(1.0).add(pow(max(fwd, 0.0), 6.0).mul(2.4)));
  const g = h.sub(0.012).div(0.009);
  return c.add(vec3(0.0025, 0.0055, 0.006).mul(exp(g.mul(g).negate())).mul(lit.oneMinus())) as unknown as Node<'vec3'>;
}

/**
 * Cloud density & depth at `uvCoord` with explicit screen-space gradients (safe inside non-uniform branches
 * and after `Discard()` in WGSL).
 */
function cloudAtG(
  tClouds: TextureNode,
  tWeather: TextureNode,
  cloudShift: Node<'float'>,
  uvCoord: Node<'vec2'>,
  gx: Node<'vec2'>,
  gy: Node<'vec2'>,
): { density: Node<'float'>; deep: Node<'float'> } {
  const w = tWeather.sample(uvCoord).grad(gx, gy);
  const warp = vec2(w.g, w.b).sub(0.5).mul(WEATHER_WARP);
  const nz = tClouds.sample(uvCoord.add(warp).sub(vec2(cloudShift, 0.0))).grad(gx, gy).r;
  const density = nz.sub(mix(1.0, 0.12, w.r)).mul(2.0).add(0.5) as unknown as Node<'float'>;
  return { density, deep: w.a as unknown as Node<'float'> };
}

/**
 * Tiling detail without polar pinch (`charts = true`): equirectangular chart up to mid-latitudes, polar chart
 * beyond, cross-faded 45°–58°, using pre-hoisted derivatives `(gx, gy)` for `uv` and `(nx, ny)` for `n.xz`.
 */
function detailAtG(
  t: TextureNode,
  n: Node<'vec3'>,
  uvCoord: Node<'vec2'>,
  fx: number,
  fy: number,
  o: number,
  gx: Node<'vec2'>,
  gy: Node<'vec2'>,
  nx: Node<'vec2'>,
  ny: Node<'vec2'>,
  charts: boolean,
): Node<'vec4'> {
  const f = vec2(fx, fy);
  if (!charts) {
    return t.sample(uvCoord.mul(f).add(o)).grad(gx.mul(f), gy.mul(f)) as unknown as Node<'vec4'>;
  }
  const k = smoothstep(0.707, 0.848, abs(n.y));
  const ue = uvCoord.mul(f).add(o);
  const pf = fy * 0.3183;
  const up = vec2(n.x, n.z).mul(pf).add(o);
  const a = vec4(0.0).toVar();
  const b = vec4(0.0).toVar();
  If(k.lessThan(1.0), () => {
    a.assign(t.sample(ue).grad(gx.mul(f), gy.mul(f)));
  });
  If(k.greaterThan(0.0), () => {
    b.assign(t.sample(up).grad(nx.mul(pf), ny.mul(pf)));
  });
  return mix(a, b, k) as unknown as Node<'vec4'>;
}

export function earthMaterial(t: EarthTextures, W: number, H: number, level: QualityLevel = quality.level): EarthMaterial {
  const hq = level === 'high';
  const charts = hq;
  const lq = level === 'low';

  const uSunDir = uniform(new THREE.Vector3(1, 0, 0));
  const uCloudShift = uniform(0);
  const uTime = uniform(0);
  const uHoverCode = uniform(-1);
  const uSelCode = uniform(-1);
  const uNightLights = uniform(1);
  const uCloudShadow = uniform(1);
  const uTintOn = uniform(0);
  const regionTint = Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, 0, 0));
  const uRegionTint = uniformArray(regionTint, 'vec4');
  const uHaze = uniform(new THREE.Vector4(1, 0.55, 0.3, 0));

  const tLand = texture(t.land);
  const tColor = texture(t.color);
  const tData = texture(t.data);
  const tRegion = texture(t.region);
  const tLights = texture(t.lights);
  const tClouds = texture(t.clouds);
  const tWeather = texture(t.weather);
  const tDetail = texture(t.detail);
  const tRelief = texture(t.relief);
  const tSparkle = texture(t.sparkle);

  const texel = vec2(1 / W, 1 / H);
  const vUv = varying(vec2(uv().x, uv().y.oneMinus()), 'vEarthUv');
  const vN = varying(normalize(positionGeometry), 'vEarthN');
  const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz;
  const vView = varying(camLocal.sub(positionGeometry), 'vEarthView');

  const sea1 = linVec3('sea1');
  const sea2 = linVec3('sea2');
  const sea3 = linVec3('sea3');
  const sea4 = linVec3('sea4');
  const sea5 = linVec3('sea5');
  const seaShallows = linVec3('#3fa9b4');
  const sea8 = linVec3('sea8');
  const snd7 = linVec3('snd7');
  const sky3 = linVec3('sky3');

  const surfaceColor = Fn(() => {
    const n = normalize(vN);
    const V = normalize(vView);
    const nv = dot(n, V);
    const nvc = max(nv, 0.0);
    const dn = dot(n, uSunDir);

    // Hoist all screen-space derivatives in uniform control flow for WGSL validity
    const gx = dFdx(vUv).toVar();
    const gy = dFdy(vUv).toVar();
    const nXZ = vec2(n.x, n.z);
    const nx = dFdx(nXZ).toVar();
    const ny = dFdy(nXZ).toVar();
    const fwNv = fwidth(nv).toVar();

    // Fine detail from the tiling noise (mipmapped: fades to grey with distance instead of aliasing)
    const d1 = detailAtG(tDetail, n, vUv, 33.0, 20.0, 0.0, gx, gy, nx, ny, charts);
    const d2 = detailAtG(tDetail, n, vUv, 124.0, 76.0, 0.37, gx, gy, nx, ny, charts);
    const d3 = hq ? detailAtG(tDetail, n, vUv, 498.0, 304.0, 0.71, gx, gy, nx, ny, charts) : vec4(0.5);

    // Organic biome edges: look the colour up through a little warp
    const warp = vec2(d1.r, d1.g)
      .sub(0.5)
      .mul(2.2)
      .add(vec2(d2.r, d2.g).sub(0.5).mul(0.6))
      .add(vec2(d3.r, d3.g).sub(0.5).mul(0.16))
      .mul(texel);
    const col = tColor.sample(vUv.add(warp));
    const dat = tData.sample(vUv.add(warp.mul(0.5)));

    // Coast: cut out of the blurred land field, wiggled by the detail, anti-aliased
    const lf = hq ? bicubicR(tLand, vUv, gx, gy) : tLand.sample(vUv).r;
    const e = lf.sub(
      float(0.5)
        .add(d1.b.sub(0.5).mul(0.3))
        .add(d2.b.sub(0.5).mul(0.24))
        .add(d3.b.sub(0.5).mul(0.1)),
    );
    const fwE = fwidth(e).toVar();
    const land = clamp(e.div(max(fwE, 1e-5)).mul(0.85).add(0.5), 0.0, 1.0);
    const eSurf = e.add(min(0.05, fwE.mul(2.0)));
    const fwESurf = fwidth(eSurf).toVar();
    const surf = clamp(eSurf.div(max(fwESurf, 1e-5)).mul(0.85).add(0.5), 0.0, 1.0).mul(land.oneMinus());

    // ── Sea: depth bands, blended
    const shelf = dat.r.mul(dat.r);
    let sea: Node<'vec3'> = sea1 as unknown as Node<'vec3'>;
    sea = mix(sea, sea2, smoothstep(0.012, 0.05, shelf)) as unknown as Node<'vec3'>;
    sea = mix(sea, sea3, smoothstep(0.07, 0.13, shelf)) as unknown as Node<'vec3'>;
    sea = mix(sea, sea4, smoothstep(0.2, 0.32, shelf).mul(0.85)) as unknown as Node<'vec3'>;
    sea = mix(sea, sea5, smoothstep(0.42, 0.6, shelf).mul(0.7)) as unknown as Node<'vec3'>;
    // Warm seas lean teal, cold ones steel; slow currents mottle both
    sea = sea.mul(mix(vec3(0.84, 1.07, 1.02), vec3(1.0, 0.98, 1.04), smoothstep(0.25, 0.75, abs(n.y)))) as unknown as Node<'vec3'>;
    sea = sea.mul(
      float(0.84)
        .add(dat.g.mul(0.32))
        .add(d2.a.sub(0.5).mul(0.07))
        .add(d3.r.sub(0.5).mul(0.06)),
    ) as unknown as Node<'vec3'>;
    // Turquoise shallows hugging the coast, and a thin line of surf along it
    const sh = smoothstep(-0.5, 0.02, e);
    sea = mix(
      sea,
      seaShallows,
      sh.mul(sh).mul(sh).mul(float(0.2).add(shelf.mul(0.5))).mul(float(0.7).add(d2.a.mul(0.6))),
    ) as unknown as Node<'vec3'>;
    sea = mix(sea, sea8, surf.mul(0.3)) as unknown as Node<'vec3'>;

    // ── Land, with a pale strand along its shores (not the ice's)
    const ground0 = col.rgb.mul(
      float(0.95)
        .add(d1.a.sub(0.5).mul(0.14))
        .add(d2.a.sub(0.5).mul(0.12))
        .add(d3.a.sub(0.5).mul(0.1)),
    );
    const lum = dot(col.rgb, vec3(0.3, 0.6, 0.1));
    const ground = mix(ground0, snd7, smoothstep(0.0, 0.05, e).oneMinus().mul(0.2).mul(smoothstep(0.3, 0.55, lum).oneMinus()));
    const alb = mix(sea, ground, land).toVar();

    // ── Regions: province tints (Acts IV–V) and hovered / selected region with smooth borders
    const regActive = uTintOn.greaterThan(0.5).or(uHoverCode.greaterThan(0.0)).or(uSelCode.greaterThan(0.0));
    If(regActive, () => {
      const sz = ivec2(textureSize(tRegion, int(0)) as unknown as Node<'uvec2'>);
      const szF = vec2(sz);
      const rp = vUv.mul(szF).sub(0.5);
      const rpFloor = floor(rp);
      const i0 = ivec2(rpFloor);
      const fr = rp.sub(rpFloor);

      const codeAt = (px: Node<'int'>, py: Node<'int'>) => {
        const wx = px.lessThan(0).select(px.add(sz.x), px.greaterThanEqual(sz.x).select(px.sub(sz.x), px));
        const wy = py.lessThan(0).select(int(0), py.greaterThanEqual(sz.y).select(sz.y.sub(1), py));
        return floor(tRegion.load(ivec2(wx, wy)).r.mul(255.0).add(0.5));
      };
      const tintOf = (code: Node<'float'>) => {
        const idx = int(clamp(code, 0.0, 15.0));
        const raw = uRegionTint.element(idx) as unknown as Node<'vec4'>;
        const rt = code.lessThan(16.0).select(raw, vec4(0.0));
        return vec4(rt.rgb.mul(rt.a), rt.a);
      };

      const c00 = codeAt(i0.x, i0.y);
      const c10 = codeAt(i0.x.add(1), i0.y);
      const c01 = codeAt(i0.x, i0.y.add(1));
      const c11 = codeAt(i0.x.add(1), i0.y.add(1));
      const w = vec4(
        fr.x.oneMinus().mul(fr.y.oneMinus()),
        fr.x.mul(fr.y.oneMinus()),
        fr.x.oneMinus().mul(fr.y),
        fr.x.mul(fr.y),
      );

      If(uTintOn.greaterThan(0.5), () => {
        const tc = tintOf(c00)
          .mul(w.x)
          .add(tintOf(c10).mul(w.y))
          .add(tintOf(c01).mul(w.z))
          .add(tintOf(c11).mul(w.w));
        If(tc.a.greaterThan(0.0), () => {
          alb.assign(mix(alb, tc.rgb.div(max(tc.a, 1e-5)).mul(float(0.85).add(d2.a.sub(0.5).mul(0.2))), tc.a.mul(land)));
        });
      });

      const applyRegionHighlight = (want: Node<'float'>, tintCol: Node<'vec3'>, fillA: number, rimA: number) => {
        const m00 = c00.equal(want).select(float(1.0), float(0.0));
        const m10 = c10.equal(want).select(float(1.0), float(0.0));
        const m01 = c01.equal(want).select(float(1.0), float(0.0));
        const m11 = c11.equal(want).select(float(1.0), float(0.0));
        const mf = dot(w, vec4(m00, m10, m01, m11));
        const fwMf = fwidth(mf);
        const inside = clamp(mf.sub(0.5).div(max(fwMf, 1e-5)).mul(0.85).add(0.5), 0.0, 1.0);
        const rim = inside.mul(smoothstep(0.5, max(fwMf.mul(2.2), 0.16).add(0.5), mf).oneMinus());
        alb.assign(mix(alb, tintCol, inside.mul(fillA).add(rim.mul(rimA)).mul(land)));
      };

      If(uHoverCode.greaterThan(0.0), () => {
        applyRegionHighlight(uHoverCode, vec3(1.0, 0.94, 0.80), 0.13, 0.6);
      });
      If(uSelCode.greaterThan(0.0), () => {
        applyRegionHighlight(uSelCode, vec3(1.0, 0.80, 0.38), 0.2, 0.85);
      });
    });

    // ── Light: relief, painted terminator, cloud shadows
    const east = eastOf(n);
    const north = cross(n, east);
    const baseSlope = vec2(dat.b, dat.a).sub(0.5).div(6.0);
    const slope = baseSlope.toVar();
    if (hq) {
      const rA = tRelief.sample(vUv.mul(vec2(124.0, 76.0)).add(0.37));
      const rB = tRelief.sample(vUv.mul(vec2(498.0, 304.0)).add(0.71));
      const fine = vec2(rA.r, rA.g)
        .sub(0.5)
        .mul(0.03)
        .add(vec2(rB.r, rB.g).sub(0.5).mul(0.014))
        .mul(float(0.1).add(col.a.mul(1.6)));
      slope.addAssign(fine);
    }
    const Nr = normalize(n.sub(east.mul(slope.x).add(north.mul(slope.y)).mul(14.0).mul(land)));
    const sT = uSunDir.sub(n.mul(dn));
    const sTl = length(sT);
    const sTDir = sTl.greaterThan(0.05).select(sT.div(max(sTl, 0.05)), normalize(north.sub(east)));
    const Lr = normalize(sTDir.mul(0.8).add(n.mul(0.6)));
    const relief = clamp(
      float(1.0)
        .add(dot(Nr, Lr).sub(dot(n, Lr)).mul(1.6))
        .add(dot(Nr, uSunDir).sub(dn).div(max(dn.add(0.25), 0.22)).mul(0.8).mul(smoothstep(-0.12, 0.08, dn))),
      0.3,
      1.8,
    );
    const day = smoothstep(-0.07, 0.26, dn).mul(float(0.8).add(clamp(dn, 0.0, 1.0).mul(0.2)));

    const shade = float(1.0).toVar();
    if (!lq) {
      If(day.mul(uCloudShadow).greaterThan(0.0), () => {
        const cosLat = max(length(nXZ), 0.08);
        const sOff = vec2(dot(sT, east).div(cosLat.mul(6.2832)), dot(sT, north).negate().div(3.1416)).mul(0.012);
        const cl = cloudAtG(tClouds, tWeather, uCloudShift, vUv.add(sOff), gx, gy);
        shade.assign(float(1.0).sub(smoothstep(0.4, 0.8, cl.density).mul(float(0.3).add(cl.deep.mul(0.25))).mul(uCloudShadow)));
      });
    }

    const sunC = sunTint(dn);
    const sky = vec3(0.07, 0.10, 0.19).mul(smoothstep(-0.2, 0.3, dn));
    const moon = vec3(0.020, 0.029, 0.064).mul(float(1.0).add(land.mul(float(0.7).add(relief.sub(1.0).mul(0.6)))));
    const c = alb.mul(day.mul(relief).mul(shade).mul(sunC).mul(1.3).add(sky).add(moon)).toVar();

    // Sea glint & Fresnel sky reflection
    const water = land.oneMinus();
    let Nw: Node<'vec3'> = n;
    if (hq) {
      const r1 = tRelief.sample(vUv.mul(vec2(246.0, 150.0)).add(vec2(uTime.mul(0.004), uTime.mul(0.002))));
      const r2 = tRelief.sample(vUv.mul(vec2(436.0, 266.0)).sub(vec2(uTime.mul(0.003), uTime.mul(-0.005))));
      const rip = vec2(r1.r, r1.g).add(vec2(r2.r, r2.g)).sub(1.0);
      Nw = normalize(n.add(east.mul(rip.x).add(north.mul(rip.y)).mul(0.13)));
    }
    const hv = uSunDir.add(V);
    const nh = max(dot(Nw, hv.mul(inversesqrt(max(dot(hv, hv), 1e-12)))), 0.0);
    const calm = float(0.55).add(dat.g.mul(0.9));
    const glint = pow(nh, 36.0).mul(0.12).add(pow(nh, calm.mul(260.0)).mul(0.55).mul(calm)).add(pow(nh, 1400.0).mul(0.5));
    c.addAssign(sunC.mul(vec3(1.0, 0.93, 0.80)).mul(glint).mul(water).mul(smoothstep(0.0, 0.2, dn)).mul(shade));
    c.addAssign(sky3.mul(pow(max(float(1.0).sub(nvc), 0.0), 4.0)).mul(water).mul(day).mul(0.35));

    // City lights on the night side
    const night = smoothstep(-0.15, 0.05, dn).oneMinus().mul(land).mul(uNightLights);
    If(night.greaterThan(0.0), () => {
      const li = tLights.sample(vUv).grad(gx, gy);
      const lightsW = vec2(textureSize(tLights, int(0)) as unknown as Node<'uvec2'>).x;
      const span = log2(max(abs(gx.x), abs(gy.x)).mul(lightsW).add(1e-5));
      const glow = AMBER.mul(li.r).add(WHITE.mul(li.g)).mul(float(1.0).add(clamp(span, 0.0, 1.5).mul(0.35))).toVar();
      if (hq) {
        const spScale = vec2(590.0, 360.0);
        const sp = tSparkle.sample(vUv.mul(spScale)).grad(gx.mul(spScale), gy.mul(spScale));
        const twinkle = float(0.8).add(sin(uTime.mul(float(1.2).add(sp.g.mul(2.6))).add(sp.g.mul(60.0))).mul(0.2));
        glow.mulAssign(mix(1.0, float(0.3).add(sp.r.mul(5.0).mul(twinkle)), clamp(span.negate().mul(0.5), 0.0, 1.0)));
      }
      c.addAssign(glow.mul(night).mul(1.35));
    });

    // Atmospheric veil & waste-heat haze
    const od = float(1.0).div(max(nvc, 0.05)).sub(1.0);
    const veil = float(1.0).sub(exp(od.negate().mul(mix(0.075, 0.16, uHaze.w))));
    const air = mix(airGlow(dn), uHaze.rgb.mul(smoothstep(-0.2, 0.2, dn)), uHaze.w.mul(0.75));
    c.assign(mix(c, c.mul(vec3(1.12, 0.96, 0.82)), uHaze.w.mul(land).mul(day).mul(0.6)));
    c.assign(c.mul(float(1.0).sub(veil.mul(0.55))).add(air.mul(veil).mul(0.75)));

    // Limb anti-aliasing blend into the outer halo
    const edge = float(1.0).sub(clamp(nvc.div(max(fwNv.mul(1.5), 1e-4)), 0.0, 1.0));
    c.assign(mix(c, haloAt(float(0.0), dn, dot(V, uSunDir).negate()), edge));
    return c;
  });

  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = surfaceColor();
  mat.userData.isEarth = true;

  const u: EarthUniforms = {
    sunDir: uSunDir,
    cloudShift: uCloudShift,
    time: uTime,
    hoverCode: uHoverCode,
    selCode: uSelCode,
    nightLights: uNightLights,
    cloudShadow: uCloudShadow,
    tintOn: uTintOn,
    regionTint,
    haze: uHaze,
  };
  return Object.assign(mat, { u }) as EarthMaterial;
}

export function cloudMaterial(t: EarthTextures, level: QualityLevel = quality.level): CloudMaterial {
  const hq = level === 'high';
  const charts = hq;

  const uSunDir = uniform(new THREE.Vector3(1, 0, 0));
  const uCloudShift = uniform(0);
  const uOpacity = uniform(0.85);

  const tClouds = texture(t.clouds);
  const tWeather = texture(t.weather);
  const tRelief = texture(t.relief);
  const tLights = texture(t.lights);

  const vUv = varying(vec2(uv().x, uv().y.oneMinus()), 'vCloudUv');
  const vN = varying(normalize(positionGeometry), 'vCloudN');
  const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz;
  const vView = varying(camLocal.sub(positionGeometry), 'vCloudView');
  const turnAngle = uCloudShift.mul(6.2832);
  const vTurn = varying(vec2(cos(turnAngle), sin(turnAngle)), 'vCloudTurn');

  const cloudColor = Fn(() => {
    const n = normalize(vN);
    const nt = vec3(n.x.mul(vTurn.x).sub(n.z.mul(vTurn.y)), n.y, n.z.mul(vTurn.x).add(n.x.mul(vTurn.y)));
    // Hoist every derivative before Discard() so WGSL uniformity is preserved
    const gx = dFdx(vUv).toVar();
    const gy = dFdy(vUv).toVar();
    const ntXZ = vec2(nt.x, nt.z);
    const nx = dFdx(ntXZ).toVar();
    const ny = dFdy(ntXZ).toVar();

    const cl0 = cloudAtG(tClouds, tWeather, uCloudShift, vUv, gx, gy);
    const d0 = cl0.density;
    const deep = cl0.deep;
    If(d0.lessThan(0.2), () => {
      Discard();
    });

    const dn = dot(n, uSunDir);
    const uvShifted = vUv.sub(vec2(uCloudShift, 0.0));
    const bA = detailAtG(tRelief, nt, uvShifted, 52.0, 32.0, 0.0, gx, gy, nx, ny, charts).a;
    const bB = detailAtG(tRelief, nt, uvShifted, 194.0, 118.0, 0.5, gx, gy, nx, ny, charts).a;
    const d = d0.add(bA.sub(0.55).mul(0.26)).add(bB.sub(0.55).mul(0.14));
    const a0 = smoothstep(0.40, 0.64, d).mul(float(0.5).add(float(0.32).add(deep.mul(0.18)).mul(smoothstep(0.55, 1.05, d))));

    const selfVar = float(0.5)
      .add(bA.sub(0.5).mul(0.3))
      .add(bB.sub(0.5).mul(0.2))
      .add(d.sub(0.55).mul(0.7))
      .toVar();
    if (hq) {
      const east = eastOf(n);
      const north = cross(n, east);
      const sT = uSunDir.sub(n.mul(dn));
      const off = vec2(dot(sT, east).div(max(length(vec2(n.x, n.z)), 0.08)), dot(sT, north).mul(-2.0)).mul(0.004);
      const cl2 = cloudAtG(tClouds, tWeather, uCloudShift, vUv.add(off), gx, gy);
      selfVar.addAssign(d0.sub(cl2.density).mul(float(1.2).add(deep.mul(2.4))));
    }
    const self = clamp(selfVar, 0.0, 1.0);
    const lit = smoothstep(-0.16, 0.34, dn.add(0.03));
    const body = mix(vec3(0.60, 0.68, 0.84).mul(float(1.0).sub(deep.mul(0.22))), vec3(1.0), self);
    const c = body.mul(sunTint(dn.add(0.05))).mul(lit).mul(0.97).add(vec3(0.020, 0.027, 0.052).mul(lit.oneMinus())).toVar();
    if (hq) {
      const li = tLights.sample(vUv).grad(gx.mul(16.0), gy.mul(16.0));
      c.addAssign(AMBER.mul(li.r).add(WHITE.mul(li.g)).mul(smoothstep(-0.15, 0.05, dn).oneMinus()).mul(0.3));
    }
    const a1 = smoothstep(float(1.0).sub(uOpacity), float(1.3).sub(uOpacity.mul(0.3)), a0).mul(min(1.0, uOpacity.mul(3.0)));
    const a2 = a1.mul(smoothstep(0.0, 0.2, dot(n, normalize(vView))));
    return vec4(c, a2.mul(mix(0.6, 1.0, lit)));
  });

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  mat.colorNode = cloudColor();

  const u: CloudUniforms = {
    sunDir: uSunDir,
    cloudShift: uCloudShift,
    opacity: uOpacity,
  };
  return Object.assign(mat, { u }) as CloudMaterial;
}

/**
 * The halo round the limb: a back-face shell. Each pixel works out how close its line of sight passes to the
 * planet (in planet radii, from the camera's position) and glows by the air it crosses there (haloAt above): a
 * bright thin line, a fainter wide blue, orange where the sun is setting, a whisper of airglow on the night side.
 */
export function atmosphereMaterial(shell = 1.1): AtmosphereMaterial {
  const uSunDir = uniform(new THREE.Vector3(1, 0, 0));

  const pr = length(positionGeometry).div(float(shell));
  const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz;
  const vP = varying(positionGeometry.div(pr), 'vAtmoP');
  const vCam = varying(camLocal.div(pr), 'vAtmoCam');

  const atmoColor = Fn(() => {
    const rd = normalize(vP.sub(vCam));
    const t = max(dot(vCam, rd).negate(), 0.0);
    const p = vCam.add(rd.mul(t));
    const b = length(p);
    const h = max(b.sub(1.0), 0.0);
    const c = haloAt(h, dot(p.div(max(b, 1e-4)), uSunDir), dot(rd, uSunDir));
    const fade = smoothstep((shell - 1.0) * 0.6, shell - 1.0, h).oneMinus();
    return c.mul(fade);
  });

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  mat.colorNode = atmoColor();
  mat.opacityNode = float(1.0);

  const u: AtmosphereUniforms = { sunDir: uSunDir };
  return Object.assign(mat, { u }) as AtmosphereMaterial;
}
