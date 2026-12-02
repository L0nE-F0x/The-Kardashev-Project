/**
 * The land round a campus, out to the horizon: a backdrop per site (plains, desert, coast,
 * mountain, boreal, temperate, tropical, savanna, volcanic, lunar), flattened where the campus
 * stands, with far scenery (mesas, ranges, hills, sea, a volcano) and its plants.
 */
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  cameraPosition,
  cameraViewMatrix,
  clamp,
  diffuseColor,
  distance,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  max,
  mix as tslMix,
  normalize,
  normalView,
  normalWorldGeometry,
  positionWorld,
  sin,
  smoothstep,
  texture,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { CampusStandardNodeMaterial, toCampusMaterial } from '../atmosphere';
import { col, fbm, grainTexture, mix, noise, rng, smooth, withClouds, withGrain, type Paint } from '../kit';
import type { Rect } from './layout';
import { plantField, type Placement, type TreeKind } from './trees';
import { quality } from '../quality';
import { grassColours, grassMaterial, sharedClump } from './grass';
import { inField, planFields, type Field } from './fields';
import { waterGeometry, waterMaterial } from './water';

export type Backdrop = 'plains' | 'desert' | 'coast' | 'mountain' | 'boreal' | 'temperate' | 'tropical' | 'savanna' | 'volcanic' | 'lunar';

interface BackdropDef {
  /** Ground colours: base, a second patch colour, bare earth. */
  ground: [Paint, Paint, Paint];
  /** Rock on slopes and far relief; snow above snowLine (null = none). */
  rock: Paint;
  snowLine: number | null;
  /** Gentle relief near the campus. */
  relief: number;
  far: 'mesas' | 'range' | 'hills' | 'flat' | 'volcano' | 'dunes';
  /** How tall the far relief stands (1 = full; the plains keep their buttes low, so they never wall off the sky). */
  farH?: number;
  /** Sea level (null = no sea or lakes). */
  water: number | null;
  /** Where the sea is (coast): z beyond this goes under (negative = behind the campus). */
  seaZ?: number;
  plants: { kind: TreeKind; n: number; s: [number, number]; near?: boolean; cluster?: number }[];
  /** Strata colours for mesa and cliff sides (bottom → top). */
  strata?: Paint[];
}

export const BACKDROPS: Record<Backdrop, BackdropDef> = {
  plains: {
    ground: ['#c9a861', '#a9a556', '#b9784a'], rock: '#a8703f', snowLine: null, relief: 2.4, far: 'mesas', farH: 0.5, water: null,
    strata: ['#9c4f34', '#b5623c', '#e3c891', '#c08850', '#a8703f', '#d4a862'],
    plants: [{ kind: 'mesquite', n: 120, s: [0.9, 1.5], near: true, cluster: 4 }, { kind: 'sage', n: 1600, s: [0.6, 1.4] }, { kind: 'tuft', n: 1400, s: [0.8, 1.4] }, { kind: 'rock', n: 260, s: [0.4, 1.2] }, { kind: 'acacia', n: 220, s: [0.9, 1.4] }],
  },
  desert: {
    ground: ['#e0bf82', '#d8b070', '#c9925a'], rock: '#b5623c', snowLine: null, relief: 3, far: 'mesas', water: null,
    strata: ['#8c4a3a', '#b5623c', '#d9925a', '#e9c48a', '#c08850', '#e0b070'],
    plants: [{ kind: 'saguaro', n: 220, s: [0.8, 1.5] }, { kind: 'barrel', n: 260, s: [0.7, 1.3] }, { kind: 'sage', n: 500, s: [0.5, 1.0] }, { kind: 'rock', n: 500, s: [0.5, 1.6] }, { kind: 'boulder', n: 90, s: [0.6, 1.8] }],
  },
  coast: {
    ground: ['#6f8f45', '#93a052', '#a88a52'], rock: '#9a8574', snowLine: null, relief: 4, far: 'hills', water: -1.2, seaZ: -150,
    plants: [{ kind: 'oak', n: 150, s: [0.6, 1.2], near: true, cluster: 3 }, { kind: 'broadleaf', n: 500, s: [0.8, 1.4] }, { kind: 'shrub', n: 1200, s: [0.6, 1.3] }, { kind: 'tuft', n: 800, s: [0.8, 1.3] }, { kind: 'palm', n: 40, s: [1.2, 1.6] }],
  },
  mountain: {
    ground: ['#7d8f4e', '#9aa05a', '#a08870'], rock: '#8a7a72', snowLine: 70, relief: 6, far: 'range', water: null,
    plants: [{ kind: 'pine', n: 1600, s: [1.2, 2.4] }, { kind: 'rock', n: 700, s: [0.6, 1.8] }, { kind: 'boulder', n: 200, s: [0.7, 2] }, { kind: 'tuft', n: 800, s: [0.8, 1.3] }],
  },
  boreal: {
    ground: ['#5f7f4a', '#7a8a52', '#8a7a62'], rock: '#82706d', snowLine: null, relief: 5, far: 'hills', water: -1.5,
    plants: [{ kind: 'pine', n: 2600, s: [1.2, 2.2] }, { kind: 'birch', n: 700, s: [0.9, 1.4] }, { kind: 'rock', n: 400, s: [0.6, 1.5] }, { kind: 'boulder', n: 120, s: [0.6, 1.5] }],
  },
  temperate: {
    ground: ['#6f9446', '#8fa456', '#9c7a4a'], rock: '#8a7a72', snowLine: null, relief: 3.5, far: 'hills', water: -2.5,
    plants: [{ kind: 'oak', n: 140, s: [0.7, 1.2], near: true, cluster: 3 }, { kind: 'broadleaf', n: 1300, s: [0.9, 1.6], cluster: 6 }, { kind: 'birch', n: 200, s: [0.9, 1.3] }, { kind: 'shrub', n: 700, s: [0.6, 1.2] }],
  },
  tropical: {
    ground: ['#4a7d38', '#628a3e', '#8f6a42'], rock: '#7d6a5a', snowLine: null, relief: 5, far: 'hills', water: -1.8,
    plants: [{ kind: 'palm', n: 700, s: [1.0, 1.6] }, { kind: 'broadleaf', n: 1800, s: [1.0, 1.8], cluster: 5 }, { kind: 'shrub', n: 1200, s: [0.7, 1.4] }],
  },
  savanna: {
    ground: ['#c9a454', '#b0a05a', '#b9784a'], rock: '#9a7a5a', snowLine: null, relief: 2, far: 'hills', water: null,
    plants: [{ kind: 'mesquite', n: 90, s: [1.0, 1.6], near: true }, { kind: 'acacia', n: 500, s: [1.2, 2.0] }, { kind: 'tuft', n: 2400, s: [0.9, 1.6] }, { kind: 'sage', n: 500, s: [0.6, 1.2] }, { kind: 'boulder', n: 70, s: [0.8, 2.2] }],
  },
  volcanic: {
    ground: ['#7a8a50', '#5f6a4c', '#4a4244'], rock: '#4a4044', snowLine: 110, relief: 4, far: 'volcano', water: -2,
    plants: [{ kind: 'sage', n: 900, s: [0.5, 1.1] }, { kind: 'tuft', n: 900, s: [0.8, 1.2] }, { kind: 'rock', n: 900, s: [0.6, 1.8] }, { kind: 'boulder', n: 200, s: [0.6, 1.8] }],
  },
  lunar: {
    ground: ['#a19c9f', '#8d898c', '#7b7680'], rock: '#66575a', snowLine: null, relief: 3, far: 'flat', water: null,
    plants: [{ kind: 'rock', n: 900, s: [0.5, 2] }, { kind: 'boulder', n: 160, s: [0.6, 2.2] }],
  },
};

export interface Ground {
  mesh: THREE.Mesh;
  water: THREE.Mesh | null;
  plants: THREE.Object3D;
  /** The height of the ground as drawn (the mesh's own triangles), so whatever stands on it sits on it. */
  h: (x: number, z: number) => number;
  /** The ground's own colour at a point (grass takes it at the root). */
  tint: (x: number, z: number, out: THREE.Color) => THREE.Color;
  def: BackdropDef;
  /** Farmland round the campus (none unless asked for). */
  fields?: Field[];
}

/** A road the ground is graded for: a straight run from a to b, w wide. `valley`: the far relief opens out round it. */
export interface GradedRoad { a: [number, number]; b: [number, number]; w: number; valley?: boolean }

const distToRect = (x: number, z: number, r: Rect) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/** Grid coordinates: fine near the campus, coarser towards the horizon. */
function axis(extent: number) {
  const out: number[] = [0];
  let x = 0;
  while (x < extent) {
    const step = x < 110 ? 1.4 : 1.4 + (x - 110) * 0.045;
    x += step;
    out.push(x);
  }
  return [...out.slice(1).reverse().map((v) => -v), ...out];
}

export interface GroundOpts {
  backdrop: Backdrop;
  seed: number;
  /** Flat where the campus stands. */
  flat: Rect;
  /** Where nothing may grow (the campus as it is today); defaults to `flat`. */
  clear?: Rect;
  /** A desert of the Americas (saguaros, barrel cacti); elsewhere a desert grows thorn trees and scrub. Default: yes. */
  cacti?: boolean;
  /** Bring the sea in to this z (a landing station's beach). Turns any backdrop into a coast. */
  seaZ?: number;
  /** A small world: the ground falls away with this radius (an asteroid's horizon). */
  curve?: number;
  /** Where the far relief stands (1) or stands down (0): the hills ease off toward a lake's shore instead of ending in a wall. */
  open?: (x: number, z: number) => number;
  /** Pieces that reshape the ground (world coordinates): a height, or null to keep the land. */
  carve?: (x: number, z: number) => number | null;
  /** Roads: the land is graded to a smooth profile along each (cuts and embankments), in order (a later road meets an earlier one at its height). */
  roads: GradedRoad[];
  /** Lay out farmland round the campus (fields along the highway at this z). */
  farms?: { highwayZ: number };
}

/** Kinds with a Meshy model for the near ring: how many of them near the campus at most (full detail), how near. */
const NEAR_MODEL: Partial<Record<TreeKind, { cap: number; r: number }>> = {
  rock: { cap: 260, r: 170 }, boulder: { cap: 90, r: 220 },
};
/** The kinds tall enough to stand in a camera's way. */
const TALL = new Set<TreeKind>(['pine', 'broadleaf', 'oak', 'birch', 'palm', 'acacia', 'mesquite', 'blob']);
/** How far out from the campus's ground the trees are the full ones (leaf sprays and limbs); beyond, the plain ones. */
const NEAR_R = 210;

/** How far out from the campus centre plants cast shadows (the sun's shadow map covers about this much). */
const SHADOW_R = 240;

export type GroundModels = Partial<Record<TreeKind, (at: Placement[]) => THREE.Object3D | null>>;

export function buildGround(o: GroundOpts, models: GroundModels = {}): Ground {
  const def = BACKDROPS[o.backdrop];
  const s = o.seed;
  const segDist = (x: number, z: number, a: [number, number], b: [number, number]) => {
    const vx = b[0] - a[0], vz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
  };
  const flatD = (x: number, z: number) => distToRect(x, z, o.flat);
  const centre = { x: (o.flat.x0 + o.flat.x1) / 2, z: (o.flat.z0 + o.flat.z1) / 2 };
  const seaZ = o.seaZ ?? def.seaZ;
  const water = def.water ?? (o.seaZ !== undefined ? -1.2 : null);
  const valleys = o.roads.filter((r) => r.valley);
  /** The land as nature made it (the campus levelled, the far relief opening out along the highway's valley). */
  const hNat = (x: number, z: number) => {
    const fd = flatD(x, z);
    const d = Math.hypot(x - centre.x, z - centre.z);
    let y = (fbm(x * 0.012, z * 0.012, s, 4) - 0.45) * def.relief * 2 + (fbm(x * 0.05, z * 0.05, s + 5, 2) - 0.5) * def.relief * 0.3;
    y *= smooth(0, 30, fd);
    let farK = smooth(140, 420, d) * (o.open?.(x, z) ?? 1);
    for (const r of valleys) farK *= 0.12 + 0.88 * smooth(18, 240, segDist(x, z, r.a, r.b));
    switch (def.far) {
      case 'mesas': {
        const m = fbm(x * 0.004, z * 0.004, s + 11, 3);
        // flat-topped buttes with steep sides, mostly behind
        const top = smooth(0.56, 0.6, m) * (40 + fbm(x * 0.01, z * 0.01, s + 12, 2) * 30) * (def.farH ?? 1);
        y += top * farK * smooth(-60, -200, z) + top * 0.4 * farK;
        break;
      }
      case 'range': {
        const r = 1 - Math.abs(fbm(x * 0.0035, z * 0.0035, s + 13, 5) * 2 - 1);
        y += Math.pow(r, 2.2) * 210 * farK + fbm(x * 0.008, z * 0.008, s + 14, 3) * 40 * farK;
        break;
      }
      case 'hills':
        y += (fbm(x * 0.005, z * 0.005, s + 15, 4) - 0.3) * 70 * farK;
        break;
      case 'volcano': {
        const vx = x + 260, vz = z + 520;
        const vd = Math.hypot(vx, vz);
        y += Math.max(0, 190 - vd * 0.62) * (vd > 30 ? 1 : 0.8) + (fbm(x * 0.006, z * 0.006, s + 16, 3) - 0.3) * 40 * farK;
        break;
      }
      case 'dunes':
        y += (Math.sin(x * 0.02 + fbm(x * 0.004, z * 0.004, s, 2) * 6) * 0.5 + 0.5) * 12 * farK;
        break;
    }
    if (seaZ !== undefined && water !== null) {
      // the land drops to a beach and under the sea behind the campus
      const k = smooth(seaZ + 40, seaZ - 40, z + (fbm(x * 0.006, 0, s + 20, 3) - 0.5) * (o.seaZ !== undefined ? 40 : 140));
      y = Math.max(y, water + 0.9) * (1 - k) + (water - 6) * k;
    } else if (water !== null) {
      // lakes in the hollows
      const lake = smooth(0.62, 0.7, fbm(x * 0.006 + 40, z * 0.006, s + 21, 3)) * smooth(150, 280, d);
      y -= lake * 14;
    }
    return y;
  };
  // grade each road: sample the land along it, smooth that into an easy profile (above any water), then blend the
  // land to the profile across the road and its shoulders (a cut through a rise, an embankment over a dip)
  // what the pieces dig or the lake shore takes away comes first; the roads are graded over it (a causeway, not a dive)
  const hCarved = (x: number, z: number) => {
    const cv = o.carve?.(x, z);
    return cv !== undefined && cv !== null ? cv : hNat(x, z);
  };
  let hGraded = hCarved;
  for (const r of o.roads) {
    const len = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
    if (len < 1) continue;
    const ux = (r.b[0] - r.a[0]) / len, uz = (r.b[1] - r.a[1]) / len;
    const STEP = 4, n = Math.ceil(len / STEP) + 1;
    let prof = new Float32Array(n);
    const prev = hGraded;
    for (let i = 0; i < n; i++) {
      const t = Math.min(len, i * STEP);
      let y = prev(r.a[0] + ux * t, r.a[1] + uz * t);
      if (water !== null) y = Math.max(y, water + 0.8);
      prof[i] = y;
    }
    // three box blurs ≈ a gaussian ~±40 m, ends held (they meet the campus or another road at its height)
    for (let pass = 0; pass < 3; pass++) {
      const out = new Float32Array(n), R = 7;
      for (let i = 0; i < n; i++) {
        let sum = 0, cnt = 0;
        for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) { sum += prof[j]; cnt++; }
        out[i] = sum / cnt;
      }
      out[0] = prof[0]; out[n - 1] = prof[n - 1];
      prof = out;
    }
    const at = (t: number) => {
      const f = Math.max(0, Math.min(n - 1, t / STEP)), i = Math.min(n - 2, Math.floor(f)), k = f - i;
      return prof[i] * (1 - k) + prof[i + 1] * k;
    };
    const half = r.w / 2;
    hGraded = (x: number, z: number) => {
      const dx = x - r.a[0], dz = z - r.a[1];
      const t = Math.max(0, Math.min(len, dx * ux + dz * uz));
      const d = Math.hypot(dx - ux * t, dz - uz * t);
      if (d > half + 12) return prev(x, z);
      const k = 1 - smooth(half + 0.6, half + 12, d);
      const base = prev(x, z);
      return base + (at(t) - base) * k;
    };
  }
  const hExact = (x: number, z: number) => hGraded(x, z) - (o.curve ? (Math.pow(x - centre.x, 2) + Math.pow(z - centre.z, 2)) / (2 * o.curve) : 0);

  const xs = axis(1600), zs = axis(1600);
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  const cols = new Float32Array(nx * nz * 3);
  const strata = def.strata?.map((p) => col(p));
  rockStrata.forEach((c, i) => c.copy(strata ? strata[i % strata.length] : col(def.rock)).multiplyScalar(strata ? 1 : 0.86 + (i % 3) * 0.09));
  rockUniforms.uStrataStep.value = strata ? 7 : 4;
  // the bump costs six texture reads a pixel over most of the screen: the high preset only
  rockUniforms.uBump.value = quality.level === 'high' ? 1 : 0;
  const heights = new Float32Array(nx * nz);
  const h = hExact;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = xs[i], z = zs[j];
      const y = hExact(x, z);
      heights[j * nx + i] = y;
      const k = (j * nx + i) * 3;
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      // colour: patches, bare ground, slopes to rock, strata on mesa sides, snow up high, sand at the shore
      const n1 = fbm(x * 0.03, z * 0.03, s + 31, 3) * 0.6 + fbm(x * 0.11, z * 0.11, s + 32, 2) * 0.4, n2 = noise(x * 0.3, z * 0.3, s + 7);
      let c = mix(def.ground[0], def.ground[1], smooth(0.4, 0.64, n1));
      c.lerp(col(def.ground[2]), smooth(0.64, 0.84, fbm(x * 0.045, z * 0.045, s + 99, 3)) * 0.6);
      const dx = h(x + 1.5, z) - h(x - 1.5, z), dz = h(x, z + 1.5) - h(x, z - 1.5);
      const slope = Math.hypot(dx, dz) / 3;
      if (strata && y > 6) {
        const band = strata[Math.floor(((y + noise(x * 0.05, z * 0.05, s) * 3) / 6)) % strata.length];
        c.lerp(band, smooth(0.25, 0.6, slope));
      } else c.lerp(col(def.rock), smooth(0.35, 0.9, slope));
      if (def.snowLine !== null) c.lerp(col('#f1f6fb'), smooth(def.snowLine, def.snowLine + 20, y + n1 * 20) * (1 - smooth(1.2, 2, slope) * 0.4));
      if (water !== null) c.lerp(col('#e6d4a4'), smooth(water + 1.1, water + 0.25, y) * (1 - smooth(water - 1, water - 3, y)));
      c.multiplyScalar(0.92 + (n2 - 0.5) * 0.09);
      cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b;
    }
  const idx: number[] = [];
  for (let j = 0; j + 1 < nz; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i, b = a + 1, c2 = a + nx, d2 = c2 + 1;
      idx.push(a, c2, b, b, c2, d2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, groundMat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'ground';
  const surface = meshHeight(xs, zs, heights, hExact);
  const tint = meshTint(xs, zs, cols);
  const fields = o.farms ? planFields(o.backdrop, s, o.clear ?? o.flat, o.farms.highwayZ,
    (x, z) => water !== null && hExact(x, z) < water + 0.8,
    (x, z) => Math.abs(hExact(x + 3, z) - hExact(x - 3, z)) + Math.abs(hExact(x, z + 3) - hExact(x, z - 3)) > 2.6) : [];

  let waterMesh: THREE.Mesh | null = null;
  if (water !== null) {
    const warm = o.backdrop === 'tropical' || o.backdrop === 'coast' || o.backdrop === 'desert' || o.backdrop === 'savanna';
    const cold = o.backdrop === 'boreal' || o.backdrop === 'mountain';
    waterMesh = new THREE.Mesh(waterGeometry(xs, zs, heights, water), warm ? waterMaterial('#3fb6ae', '#17508c') : cold ? waterMaterial('#3f8388', '#16395e') : waterMaterial('#4a9ea2', '#1b4a7c'));
    waterMesh.position.y = water;
    waterMesh.receiveShadow = true;
  }

  // plants: Meshy trees close in (a few), code-built ones everywhere
  const plants = new THREE.Group();
  const r = rng(s + 50);
  const clear = o.clear ?? o.flat;
  const okAt = (x: number, z: number, near: boolean, tall: boolean) => {
    if (distToRect(x, z, clear) < 3) return false;
    for (const f of fields) if (inField(f, x, z, 2.5)) return false;
    for (const rd of o.roads) if (segDist(x, z, rd.a, rd.b) < rd.w / 2 + 2) return false;
    const y = surface(x, z);
    if (water !== null && y < water + 0.6) return false;
    if (def.snowLine !== null && y > def.snowLine) return false;
    if (near && Math.hypot(x - centre.x, z - centre.z) > 220) return false;
    // trees keep out of the meadow in front of the campus (south of the highway): the low views of the campus
    // are taken from there, and a trunk a few metres from the lens hides everything
    if (tall && o.roads.length && x > clear.x0 - 20 && x < clear.x1 + 20 && z > clear.z1 - 2 && z < clear.z1 + 46) return false;
    return true;
  };
  const tintR = () => 0.85 + r() * 0.3;
  const dryLand = o.backdrop === 'plains' || o.backdrop === 'savanna' || o.backdrop === 'volcanic';
  const carpet: BackdropDef['plants'] = o.backdrop === 'lunar' ? [] : o.backdrop === 'desert'
    ? [{ kind: 'sage', n: 320, s: [0.45, 0.9] }, { kind: 'rock', n: 220, s: [0.25, 0.8] }]
    : [{ kind: 'tuft', n: 4200, s: [0.7, 1.4] }, { kind: dryLand ? 'sage' : 'shrub', n: 220, s: [0.55, 1.2] }, { kind: 'rock', n: 55, s: [0.5, 1.0] }];
  // (an Old World desert: a thorn tree here and there where the saguaros would stand, scrub for the barrel cacti)
  const land: BackdropDef['plants'] = o.cacti === false
    ? def.plants.map((p) => (p.kind === 'saguaro' ? { kind: 'acacia' as const, n: Math.round(p.n / 4), s: [0.9, 1.4] as [number, number] } : p.kind === 'barrel' ? { ...p, kind: 'sage' as const } : p))
    : def.plants;
  for (const p of [...land, ...carpet.map((c) => ({ ...c, carpet: true }))] as (BackdropDef['plants'][number] & { carpet?: boolean })[]) {
    const at: Placement[] = [];
    const radius = p.carpet ? 150 : p.near ? 200 : p.kind === 'tuft' || p.kind === 'shrub' || p.kind === 'sage' ? 320 : 700;
    const centres: [number, number][] = [];
    if (p.cluster) for (let i = 0; i < p.n / p.cluster; i++) centres.push([centre.x + (r() - 0.5) * radius * 2, centre.z + (r() - 0.5) * radius * 2]);
    const want = Math.round(p.n * quality.plants);
    for (let tries = 0; at.length < want && tries < want * 12; tries++) {
      let x: number, z: number;
      if (p.cluster && centres.length) {
        const c = centres[Math.floor(r() * centres.length)];
        x = c[0] + (r() - 0.5) * 22;
        z = c[1] + (r() - 0.5) * 18;
      } else {
        // denser near the campus: square the radius sample
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * radius;
        x = centre.x + Math.cos(a) * d;
        z = centre.z + Math.sin(a) * d * 0.9;
      }
      if (!okAt(x, z, !!p.near, TALL.has(p.kind))) continue;
      at.push({ x, y: surface(x, z) - 0.05, z, s: p.s[0] + r() * (p.s[1] - p.s[0]), ry: r() * Math.PI * 2, tint: tintR() });
    }
    // rocks: the nearest few as the sculpted models, the rest code-built
    const nm = NEAR_MODEL[p.kind];
    const make = models[p.kind];
    if (nm && make && quality.plants >= 0.5) {
      const near: Placement[] = [], far: Placement[] = [];
      const cap = Math.round(nm.cap * quality.plants);
      for (const a of at) (near.length < cap && Math.hypot(a.x - centre.x, a.z - centre.z) < nm.r ? near : far).push(a);
      const obj = near.length ? make(near) : null;
      if (obj) {
        if (p.kind === 'rock') obj.traverse((c) => { c.castShadow = false; });
        plants.add(obj);
        at.length = 0;
        at.push(...far);
      }
    }
    if (p.kind === 'tuft') {
      // grass clumps: blades in the backdrop's own greens and straws, swaying
      const [ga, gb] = grassColours(def.ground);
      const im = new THREE.InstancedMesh(sharedClump(), grassMaterial('carpet'), Math.max(1, at.length));
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      at.forEach((pl, i) => {
        q.setFromEuler(new THREE.Euler(pl.rx ?? 0, pl.ry, 0));
        m.compose(new THREE.Vector3(pl.x, pl.y, pl.z), q, new THREE.Vector3(pl.s * 1.3, pl.s * 1.25, pl.s * 1.3));
        im.setMatrixAt(i, m);
        tint(pl.x, pl.z, c).lerp(r() < 0.5 ? ga : gb, 0.25).multiplyScalar(0.92 + r() * 0.16);
        im.setColorAt(i, c);
      });
      im.count = at.length;
      im.castShadow = false;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      plants.add(im);
      continue;
    }
    // the full trees near the campus (leaf sprays, limbs, a little sway), the plain ones for the far land; only
    // plants near the campus can cast into the shadow map at all (it covers the campus), and ground cover's
    // shadows are too small to see while thousands of them fill the shadow pass
    const stone = p.kind === 'rock' || p.kind === 'boulder';
    const cover = p.kind === 'shrub' || p.kind === 'sage' || p.kind === 'barrel';
    const reach = quality.plants < 0.5 || stone ? 0 : (cover ? 120 : NEAR_R) * Math.min(1, 0.6 + quality.plants * 0.4);
    const dist = (a: Placement) => distToRect(a.x, a.z, o.flat);
    at.sort((a, c) => dist(a) - dist(c));
    const capN = Math.round((cover ? (p.carpet ? 200 : 300) : 420) * quality.plants);
    const nearAt: Placement[] = [], farAt: Placement[] = [];
    for (const a of at) (nearAt.length < capN && dist(a) < reach ? nearAt : farAt).push(a);
    if (nearAt.length) plants.add(plantField(p.kind, nearAt, { shadow: !(cover && p.carpet) }));
    if (stone) {
      const sh = p.kind === 'boulder' ? farAt.filter((a) => Math.hypot(a.x - centre.x, a.z - centre.z) < SHADOW_R) : [];
      if (sh.length) plants.add(plantField(p.kind, sh));
      const rest = p.kind === 'boulder' ? farAt.filter((a) => Math.hypot(a.x - centre.x, a.z - centre.z) >= SHADOW_R) : farAt;
      if (rest.length) plants.add(plantField(p.kind, rest, { shadow: false }));
    } else if (farAt.length) plants.add(plantField(p.kind, farAt, { far: true, shadow: false }));
  }
  return { mesh, water: waterMesh, plants, h: surface, tint, def, fields };
}

/** The ground's vertex colour at (x, z), bilinear over the grid cell. */
function meshTint(xs: number[], zs: number[], cols: Float32Array) {
  const nx = xs.length;
  const find = (a: number[], v: number) => {
    let lo = 0, hi = a.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m] <= v) lo = m; else hi = m - 1; }
    return lo;
  };
  return (x: number, z: number, out: THREE.Color) => {
    const i = find(xs, Math.max(xs[0], Math.min(xs[nx - 1], x))), j = find(zs, Math.max(zs[0], Math.min(zs[zs.length - 1], z)));
    const u = Math.max(0, Math.min(1, (x - xs[i]) / (xs[i + 1] - xs[i]))), v = Math.max(0, Math.min(1, (z - zs[j]) / (zs[j + 1] - zs[j])));
    const k = (ii: number, jj: number, c: number) => cols[(jj * nx + ii) * 3 + c];
    const f = (c: number) => (k(i, j, c) * (1 - u) + k(i + 1, j, c) * u) * (1 - v) + (k(i, j + 1, c) * (1 - u) + k(i + 1, j + 1, c) * u) * v;
    return out.setRGB(f(0), f(1), f(2));
  };
}

/**
 * The height of the ground mesh itself at (x, z): the grid cell, then the triangle of it the point is in (the grid's
 * diagonals run from (i+1, j) to (i, j+1)). Out past the grid it falls back to the exact land.
 */
function meshHeight(xs: number[], zs: number[], hs: Float32Array, exact: (x: number, z: number) => number) {
  const nx = xs.length;
  const find = (a: number[], v: number) => {
    let lo = 0, hi = a.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m] <= v) lo = m; else hi = m - 1; }
    return lo;
  };
  return (x: number, z: number) => {
    if (x < xs[0] || x > xs[nx - 1] || z < zs[0] || z > zs[zs.length - 1]) return exact(x, z);
    const i = find(xs, x), j = find(zs, z);
    const u = (x - xs[i]) / (xs[i + 1] - xs[i]), v = (z - zs[j]) / (zs[j + 1] - zs[j]);
    const a = hs[j * nx + i], b = hs[j * nx + i + 1], c = hs[(j + 1) * nx + i], d = hs[(j + 1) * nx + i + 1];
    return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
  };
}

/** The cliffs' colours for the ground in view (one campus is drawn at a time): the backdrop's strata, or its rock. */
const rockStrata = Array.from({ length: 6 }, () => new THREE.Color());
const rockUniforms = {
  uStrata: uniformArray(rockStrata, 'color'),
  uStrataStep: uniform(7),
  uBump: uniform(1),
};

/**
 * Steep ground shows its rock, drawn per pixel from the height: level strata with ledges and weathering streaks
 * (mesas and canyon walls), where the mesh's own corner colours would smear down a cliff. Also a fine bump from the
 * grain, so low sun rakes across the land instead of lying flat on it (the high preset).
 */
function withRock(m: THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial): CampusStandardNodeMaterial {
  const cm = toCampusMaterial(m);
  const grainNode = texture(grainTexture());

  const prevDiffuseHook = cm.diffuseColorHook;
  cm.diffuseColorHook = (builder) => {
    prevDiffuseHook?.(builder);
    const steep = float(1.0).sub(smoothstep(0.62, 0.86, normalWorldGeometry.y));
    // Sample grain outside non-uniform branches so WGSL implicit-derivative uniformity is strictly preserved.
    const warp = grainNode.sample(positionWorld.xz.mul(0.0031)).g.mul(9.0)
      .add(grainNode.sample(positionWorld.xz.mul(0.021)).r.mul(2.0));
    const streak = grainNode.sample(vec2(positionWorld.x.add(positionWorld.z).mul(0.035), positionWorld.y.mul(0.004))).r;

    // layers of uneven thickness (a slow wobble in the step), each a shade off the cliff's mean colour
    const t0 = positionWorld.y.add(warp).div(max(rockUniforms.uStrataStep, 1e-4));
    const t = t0.add(sin(t0.mul(1.7)).mul(0.6));
    const f = fract(t);
    const fl = floor(t);
    const iF = clamp(fl.sub(floor(fl.div(6.0)).mul(6.0)), 0.0, 5.0);
    const iNextF = clamp(iF.add(1.0).sub(floor(iF.add(1.0).div(6.0)).mul(6.0)), 0.0, 5.0);
    const i0 = int(iF);
    const i1 = int(iNextF);
    const s = rockUniforms.uStrata;
    const strataAt = (idx: number | Node<'int'>) => vec3(s.element(idx) as unknown as Node<'vec3'>);
    const mean = strataAt(0).add(strataAt(1)).add(strataAt(2)).add(strataAt(3)).add(strataAt(4)).add(strataAt(5)).div(6.0);
    const bandPair = tslMix(strataAt(i0), strataAt(i1), smoothstep(0.82, 1.0, f));
    const ledge = float(1.0).sub(smoothstep(0.8, 0.97, f).mul(float(1.0).sub(smoothstep(0.97, 1.0, f))).mul(0.2));
    const band = tslMix(mean, bandPair, 0.62).mul(ledge).mul(float(0.86).add(streak.mul(0.28)));
    diffuseColor.rgb.assign(tslMix(diffuseColor.rgb, band, steep));
  };

  const baseNormal = cm.normalNode ? vec3(cm.normalNode as Node<'vec3'>) : normalView;
  cm.normalNode = Fn(() => {
    const nrm = baseNormal.toVar();
    // uBump is a uniform (0 on low/medium, 1 on high), so gating on it stays in uniform control flow for WGSL.
    If(rockUniforms.uBump.greaterThan(0.5), () => {
      const bk = float(1.0)
        .sub(smoothstep(60.0, 420.0, distance(positionWorld, cameraPosition)))
        .mul(0.55)
        .mul(rockUniforms.uBump);
      const buv = positionWorld.xz.mul(0.045);
      const e = 0.004;
      const h0 = grainNode.sample(buv).r.add(grainNode.sample(buv.mul(4.3)).b.mul(0.4));
      const hx = grainNode.sample(buv.add(vec2(e, 0.0))).r.add(grainNode.sample(buv.add(vec2(e, 0.0)).mul(4.3)).b.mul(0.4));
      const hz = grainNode.sample(buv.add(vec2(0.0, e))).r.add(grainNode.sample(buv.add(vec2(0.0, e)).mul(4.3)).b.mul(0.4));
      const bw = normalize(vec3(h0.sub(hx).mul(2.6), 1.0, h0.sub(hz).mul(2.6)));
      // tilt the surface normal by the bump's un-normalized world lean (taken to view space)
      const tiltView = cameraViewMatrix.mul(vec4(bw.x, 0.0, bw.z, 0.0)).xyz;
      nrm.assign(normalize(nrm.add(tiltView.mul(bk))));
    });
    return nrm;
  })() as unknown as Node<'vec3'>;

  return cm;
}

const groundMat = withRock(withGrain(withClouds(new CampusStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }))));
/** Bushes shade smooth (their normals are rounded off in trees.ts). */
export const plantMatSmooth = withClouds(new CampusStandardNodeMaterial({ vertexColors: true, roughness: 0.92 }));
plantMatSmooth.userData.shared = true;

