/**
 * Roads on a 3D campus: each one a continuous ribbon laid on the ground mesh (so it never floats, sinks or
 * breaks into tiles on a slope), painted by a shader: asphalt with wear, tyre tracks and patches, crisp
 * anti-aliased markings (they fade with distance instead of shimmering), gravel for a service lane, concrete
 * with joints for the pavements. Junctions get rounded corners, markings stop where a road joins, and a stop
 * line and a zebra crossing sit where people and cars meet.
 */
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  diffuseColor,
  distance,
  float,
  floor,
  fwidth,
  max,
  mix,
  positionWorld,
  smoothstep,
  texture,
  vec3,
} from 'three/tsl';
import { CampusStandardNodeMaterial } from '../atmosphere';
import { withClouds } from '../kit';

export type RoadKind = 'highway' | 'street' | 'lane' | 'pavement';

export interface RoadRun {
  kind: RoadKind;
  a: [number, number];
  b: [number, number];
  w: number;
  /** Stretches (metres from a) where an edge line or the centre line breaks for a junction: [from, to, which]. */
  breaks?: [number, number, 'l' | 'r' | 'c' | 'all'][];
  /** Raised kerb height (pavements). */
  kerb?: number;
}

type H = (x: number, z: number) => number;

// ── the paint ─────────────────────────────────────────────────────────────────────────────────
interface Paint { base: string; edge: number; edgeW: number; centre: 0 | 1 | 2; dash: [number, number]; lineCol: string; edgeCol: string; gravel?: boolean; joints?: number }
const PAINT: Record<RoadKind, Paint> = {
  // two lanes and gravel-edged shoulders: white edge lines, a dashed yellow centre line
  highway: { base: '#4a484f', edge: 3.85, edgeW: 0.16, centre: 1, dash: [3, 9], lineCol: '#f2c14e', edgeCol: '#e9e4da' },
  // the campus roads: a dashed white centre line, thin edge lines
  street: { base: '#55525a', edge: 2.6, edgeW: 0.12, centre: 2, dash: [2, 4], lineCol: '#ece7de', edgeCol: '#d9d3c8' },
  lane: { base: '#b9a27c', edge: 99, edgeW: 0, centre: 0, dash: [1, 1], lineCol: '#000000', edgeCol: '#000000', gravel: true },
  pavement: { base: '#b7b0a6', edge: 99, edgeW: 0, centre: 0, dash: [1, 1], lineCol: '#000000', edgeCol: '#000000', joints: 1.5 },
};

let noiseTex: THREE.DataTexture | null = null;
/** A tiling value-noise texture (r: fine, g: coarse) for asphalt grit, patches and gravel. */
function roadNoise() {
  if (noiseTex) return noiseTex;
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  const hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const vnoise = (x: number, y: number, period: number, s: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const c = (dx: number, dy: number) => hash(((xi + dx) % period + period) % period, ((yi + dy) % period + period) % period, s);
    return (c(0, 0) * (1 - u) + c(1, 0) * u) * (1 - v) + (c(0, 1) * (1 - u) + c(1, 1) * u) * v;
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const fine = hash(x, y, 3) * 0.55 + vnoise(x / 2, y / 2, N / 2, 4) * 0.45;
      let coarse = 0, amp = 0.5, tot = 0;
      for (let o = 0; o < 4; o++) { const f = 8 * (1 << o); coarse += vnoise((x / N) * f, (y / N) * f, f, 9 + o) * amp; tot += amp; amp *= 0.5; }
      const k = (y * N + x) * 4;
      data[k] = fine * 255; data[k + 1] = (coarse / tot) * 255; data[k + 2] = hash(x, y, 11) * 255; data[k + 3] = 255;
    }
  noiseTex = new THREE.DataTexture(data, N, N);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.anisotropy = 8;
  noiseTex.needsUpdate = true;
  noiseTex.userData.shared = true;
  return noiseTex;
}

/** Half the ribbon's width for a kind (where its gravel rim lies). */
const half = (p: Paint) => (p.edge > 3 ? 5 : 3);
const mats = new Map<RoadKind, CampusStandardNodeMaterial>();

/** A line |x| < w, anti-aliased by its own screen footprint, faded out as it gets thinner than a pixel. */
function roadLine(x: Node<'float'>, w: number): Node<'float'> {
  const fw = max(fwidth(x), 1e-4);
  const a = float(1.0).sub(smoothstep(float(w).sub(fw), float(w).add(fw), abs(x)));
  return a.mul(clamp(float(w).div(fw), 0.0, 1.0));
}

function roadDash(v: Node<'float'>, on: number, period: number): Node<'float'> {
  const ph = v.sub(floor(v.div(period)).mul(period));
  const fw = max(fwidth(v), 1e-4);
  return smoothstep(0.0, fw, ph)
    .mul(float(1.0).sub(smoothstep(float(on).sub(fw), float(on), ph)))
    .mul(clamp(float(on).div(fw.mul(2.0)), 0.0, 1.0));
}

function roadMaterial(kind: RoadKind): CampusStandardNodeMaterial {
  const m0 = mats.get(kind);
  if (m0) return m0;
  const p = PAINT[kind];
  const m = withClouds(
    new CampusStandardNodeMaterial({
      color: p.base,
      roughness: kind === 'pavement' ? 0.85 : 0.92,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: kind === 'pavement' ? -6 : -4,
      side: kind === 'pavement' ? THREE.DoubleSide : THREE.FrontSide,
    }),
  );
  const noiseNode = texture(roadNoise());
  const vRoad = attribute('road', 'vec2').toVarying('vRoad');
  const vMarks = attribute('marks', 'vec3').toVarying('vMarks');
  const edgeColor = new THREE.Color(p.edgeCol);
  const lineColor = new THREE.Color(p.lineCol);

  const prevDiffuseHook = m.diffuseColorHook;
  m.diffuseColorHook = (builder) => {
    prevDiffuseHook?.(builder);
    const u = vRoad.x;
    const v = vRoad.y;
    const vRoadW = positionWorld.xz;
    const nz = noiseNode.sample(vRoadW.mul(0.35));
    const nc = noiseNode.sample(vRoadW.mul(0.021).add(0.31));
    const dist = distance(cameraPosition.xz, vRoadW);
    const far = smoothstep(60.0, 380.0, dist);
    let col: Node<'vec3'> = diffuseColor.rgb;

    if (p.gravel) {
      // gravel: grit, two worn ruts, grass creeping in at the edges
      col = col.mul(float(0.86).add(nz.r.mul(0.28).mul(float(1.0).sub(far.mul(0.6)))));
      col = col.mul(float(1.0).sub(roadLine(abs(u).sub(0.75), 0.32).mul(0.1)));
      col = mix(
        col,
        vec3(0.43, 0.48, 0.25),
        smoothstep(1.1, 1.75, abs(u).add(nc.g.sub(0.5).mul(0.6))).mul(0.7),
      );
    } else if (p.joints) {
      // concrete slabs: joints across every p.joints m, a kerb edge line, faint staining
      col = col.mul(float(0.94).add(nz.r.mul(0.1)).add(nc.g.sub(0.5).mul(0.12)));
      const halfJ = p.joints / 2;
      const vj = v.add(halfJ);
      const jx = vj.sub(floor(vj.div(p.joints)).mul(p.joints)).sub(halfJ);
      col = col.mul(float(1.0).sub(roadLine(jx, 0.025).mul(0.28).mul(float(1.0).sub(far))));
    } else {
      // asphalt: grit, darker tyre tracks down each lane, lighter sealed patches, dust towards the edges
      col = col.mul(float(0.9).add(nz.r.mul(0.16).mul(float(1.0).sub(far.mul(0.7)))));
      const lane = p.edge * 0.5;
      const tracks = roadLine(abs(abs(u).sub(lane)).sub(0.55), 0.28);
      col = col.mul(float(1.0).sub(tracks.mul(0.09)));
      col = mix(col, col.mul(1.18), smoothstep(0.66, 0.74, nc.g).mul(0.8));
      col = mix(col, col.mul(vec3(1.18, 1.12, 1.0)), smoothstep(p.edge - 0.4, p.edge + 0.6, abs(u)).mul(0.5));
      // sealed cracks: thin dark lines wandering across the lanes (near the camera only)
      const crk = noiseNode.sample(vRoadW.mul(0.047).add(0.63)).g;
      const crkW = max(fwidth(crk), 1e-5);
      // (in stretches, not rings: only where a second field is high)
      const crkMask = float(1.0).sub(smoothstep(0.5, 1.5, abs(crk.sub(0.5)).div(crkW)));
      const crkFade = float(1.0).sub(smoothstep(18.0, 55.0, dist));
      col = col.mul(
        float(1.0).sub(crkMask.mul(0.17).mul(smoothstep(0.5, 0.62, nc.b.add(nc.r.mul(0.5)))).mul(crkFade)),
      );
      // the ragged edge: loose gravel where the asphalt meets the verge
      const rim = smoothstep(
        half(p) - 0.42,
        half(p) - 0.1,
        abs(u).add(nz.r.sub(0.5).mul(0.3)).add(nc.r.sub(0.5).mul(0.2)),
      );
      col = mix(col, vec3(0.42, 0.39, 0.34).mul(float(0.75).add(nz.b.mul(0.5))), rim.mul(0.85));
      const worn = float(0.78).add(nz.g.mul(0.3));
      const edgeL = roadLine(u.add(p.edge), p.edgeW).mul(vMarks.x);
      const edgeR = roadLine(u.sub(p.edge), p.edgeW).mul(vMarks.z);
      col = mix(col, vec3(edgeColor.r, edgeColor.g, edgeColor.b).mul(worn), clamp(edgeL.add(edgeR), 0.0, 1.0));
      if (p.centre) {
        const cl = roadLine(u, 0.08).mul(roadDash(v, p.dash[0], p.dash[0] + p.dash[1])).mul(vMarks.y);
        col = mix(col, vec3(lineColor.r, lineColor.g, lineColor.b).mul(worn), cl);
      }
    }
    diffuseColor.rgb.assign(col);
  };

  m.userData.shared = true;
  mats.set(kind, m);
  return m;
}

// ── geometry ──────────────────────────────────────────────────────────────────────────────────
/** One road as a ribbon on the ground (`h` = the ground mesh's height), raised `lift`; pavements get a kerb. */
export function roadMesh(run: RoadRun, h: H): THREE.Mesh {
  const [ax, az] = run.a, [bx, bz] = run.b;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / (len || 1), uz = (bz - az) / (len || 1);
  // left-hand normal (looking from a to b)
  const nx = -uz, nz = ux;
  const half = run.w / 2;
  const kerb = run.kerb ?? 0;
  const lift = kerb ? kerb : 0.035;
  const across = kerb ? [-half, half] : [-half, -half * 0.5, 0, half * 0.5, half];
  const steps = Math.max(1, Math.ceil(len / 2));
  const pos: number[] = [], road: number[] = [], marks: number[] = [], idx: number[] = [];
  const markAt = (t: number): [number, number, number] => {
    let l = 1, c = 1, r = 1;
    for (const [t0, t1, which] of run.breaks ?? []) {
      if (t < t0 - 0.5 || t > t1 + 0.5) continue;
      if (which === 'l' || which === 'all') l = 0;
      if (which === 'r' || which === 'all') r = 0;
      if (which === 'c' || which === 'all') c = 0;
    }
    return [l, c, r];
  };
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * len;
    const m = markAt(t);
    for (const off of across) {
      const x = ax + ux * t + nx * off, z = az + uz * t + nz * off;
      pos.push(x, h(x, z) + lift, z);
      road.push(off, t);
      marks.push(...m);
    }
  }
  const W = across.length;
  for (let i = 0; i < steps; i++)
    for (let j = 0; j + 1 < W; j++) {
      const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  if (kerb) {
    // the kerb faces down to the ground on both sides
    for (const side of [0, W - 1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= steps; i++) {
        const k = (i * W + side) * 3;
        pos.push(pos[k], pos[k + 1], pos[k + 2], pos[k], pos[k + 1] - kerb - 0.06, pos[k + 2]);
        road.push(across[side], (i / steps) * len, across[side], (i / steps) * len);
        marks.push(1, 1, 1, 1, 1, 1);
      }
      for (let i = 0; i < steps; i++) {
        const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
        if (side === 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 2));
  g.setAttribute('marks', new THREE.Float32BufferAttribute(marks, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, roadMaterial(run.kind));
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'road:' + run.kind;
  return mesh;
}

/**
 * A rounded corner where two roads meet at right angles: the patch between corner `c`, the two road edges running
 * away from it (unit directions `da`, `db`) and a quarter circle of radius `r`.
 */
export function cornerMesh(kind: RoadKind, c: [number, number], da: [number, number], db: [number, number], r: number, h: H): THREE.Mesh {
  const cx = c[0] + (da[0] + db[0]) * r, cz = c[1] + (da[1] + db[1]) * r;
  const pos: number[] = [c[0], h(c[0], c[1]) + 0.035, c[1]];
  const road: number[] = [0, 0], marks: number[] = [0, 0, 0];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    // from the point r along da round to the point r along db, bulging towards the corner
    const a = (i / n) * Math.PI / 2;
    const x = cx - db[0] * r * Math.cos(a) - da[0] * r * Math.sin(a);
    const z = cz - db[1] * r * Math.cos(a) - da[1] * r * Math.sin(a);
    pos.push(x, h(x, z) + 0.035, z);
    road.push(0, 0);
    marks.push(0, 0, 0);
  }
  return fan(kind, pos, road, marks, n);
}

/**
 * The turning circle at the end of a street: the road flares out through two fillets into a round head, as a real
 * cul-de-sac is laid. `throat` = where the straight road stops and the flare begins.
 */
export interface Bulb { cx: number; cz: number; r: number; throat: number; half: number; fillet: number }
export function bulbAt(throat: number, z: number, half = 3, r = 8, fillet = 5): Bulb {
  return { cx: throat + Math.sqrt((r + fillet) ** 2 - (half + fillet) ** 2), cz: z, r, throat, half, fillet };
}
/** Half the asphalt's width at x along a bulb (0 beyond its head). */
export function bulbHalf(b: Bulb, x: number) {
  if (x <= b.throat) return b.half;
  if (x >= b.cx + b.r) return 0;
  // where the fillet hands over to the head
  const px = b.cx + (b.throat - b.cx) * (b.r / (b.r + b.fillet));
  if (x < px) return b.half + b.fillet - Math.sqrt(Math.max(0, b.fillet ** 2 - (x - b.throat) ** 2));
  return Math.sqrt(Math.max(0, b.r ** 2 - (x - b.cx) ** 2));
}

/**
 * The bulb's asphalt: rings laid in from its outline, so the street's own paint carries round it (the edge line
 * follows the kerb line all the way round, the tyre tracks circle the island, the dust gathers at the rim).
 */
export function bulbMesh(kind: RoadKind, b: Bulb, h: H): THREE.Mesh {
  const edge = PAINT[kind].edge;
  // one side's outline from the throat to the tip, each point with its inward normal
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  const F = { x: b.throat, z: b.half + b.fillet };
  const a1 = Math.atan2(-(b.half + b.fillet), b.cx - b.throat);
  const nf = 10;
  for (let i = 0; i <= nf; i++) {
    const a = -Math.PI / 2 + ((a1 + Math.PI / 2) * i) / nf;
    out.push({ x: F.x + Math.cos(a) * b.fillet, z: F.z + Math.sin(a) * b.fillet, nx: Math.cos(a), nz: Math.sin(a) });
  }
  const a2 = Math.atan2(b.half + b.fillet, b.throat - b.cx);
  const nc = 30;
  for (let i = 1; i <= nc; i++) {
    const a = a2 * (1 - i / nc);
    out.push({ x: b.cx + Math.cos(a) * b.r, z: Math.sin(a) * b.r, nx: -Math.cos(a), nz: -Math.sin(a) });
  }
  const rings = [0, 0.25, 0.55, 1.2, 2.4];
  const pos: number[] = [], road: number[] = [], marks: number[] = [], idx: number[] = [];
  const W = rings.length + 1;
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    let v = 0;
    out.forEach((p, i) => {
      if (i) v += Math.hypot(p.x - out[i - 1].x, p.z - out[i - 1].z);
      for (const d of rings) {
        const x = p.x + p.nx * d, z = b.cz + side * (p.z + p.nz * d);
        pos.push(x, h(x, z) + 0.035, z);
        // the street's own cross-section: its edge is `edge + 0.4` from the middle
        road.push(edge + 0.4 - d, v);
        marks.push(0, 0, 1);
      }
      // the middle: straight in to the axis, or the head's centre
      const ax = Math.min(b.cx, p.x + p.nx * rings[rings.length - 1]);
      pos.push(ax, h(ax, b.cz) + 0.035, b.cz);
      road.push(0, v);
      marks.push(0, 0, 1);
    });
    for (let i = 0; i + 1 < out.length; i++)
      for (let k = 0; k + 1 < W; k++) {
        const a = base + i * W + k, c = a + W;
        // (wound to face up: the two sides run opposite ways round)
        if (side > 0) idx.push(a, c, a + 1, a + 1, c, c + 1); else idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 2));
  g.setAttribute('marks', new THREE.Float32BufferAttribute(marks, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, roadMaterial(kind));
  mesh.receiveShadow = true;
  mesh.name = 'road:bulb';
  return mesh;
}

function fan(kind: RoadKind, pos: number[], road: number[], marks: number[], n: number) {
  const idx: number[] = [];
  // wound to face up (fans can go either way round)
  const cross = (pos[3] - pos[0]) * (pos[8] - pos[2]) - (pos[5] - pos[2]) * (pos[6] - pos[0]);
  for (let i = 1; i <= n; i++) { if (cross < 0) idx.push(0, i, i + 1); else idx.push(0, i + 1, i); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 2));
  g.setAttribute('marks', new THREE.Float32BufferAttribute(marks, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, roadMaterial(kind));
  mesh.receiveShadow = true;
  return mesh;
}

/** White paint laid on a road: a stop line or a zebra crossing (stripes across a road running along `dir`). */
let paintMat: CampusStandardNodeMaterial | null = null;
export function paintMesh(h: H, at: [number, number], dir: [number, number], kind: 'stop' | 'zebra', roadW: number): THREE.Mesh {
  if (!paintMat) {
    paintMat = withClouds(new CampusStandardNodeMaterial({ color: '#ebe6dc', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }));
    paintMat.userData.shared = true;
  }
  const m = paintMat;
  const pos: number[] = [], idx: number[] = [];
  const nx = -dir[1], nz = dir[0];
  const quad = (along0: number, along1: number, across0: number, across1: number) => {
    const b = pos.length / 3;
    for (const [al, ac] of [[along0, across0], [along1, across0], [along0, across1], [along1, across1]]) {
      const x = at[0] + dir[0] * al + nx * ac, z = at[1] + dir[1] * al + nz * ac;
      pos.push(x, h(x, z) + 0.05, z);
    }
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  };
  if (kind === 'stop') quad(-0.25, 0.25, -roadW / 2 + 0.3, 0);
  else for (let a = -roadW / 2 + 0.4; a < roadW / 2 - 0.4; a += 1.0) quad(-1.5, 1.5, a, a + 0.5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  if (nrm.getY(0) < 0) { g.setIndex(idx.map((_, i) => idx[i - (i % 3) + (2 - (i % 3))])); g.computeVertexNormals(); }
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  return mesh;
}
