/**
 * The worlds of the space views, drawn from maths rather than pictures so they hold up at any size:
 * the Moon (the near side's real seas, rayed craters, a far side of highlands), Mercury, Mars (dark
 * basalt plains, polar caps, a dusty limb) and Venus (cloud lanes sweeping round under a thick haze).
 * Each is lit by the Sun where it really is, with a hard airless terminator or a soft one through air;
 * relief is a height field whose slope tilts the light, so craters show as they really do: hardly at
 * all under a high Sun, in long shadow near the terminator. Small detail fades out as a body gets
 * small on screen (no shimmer).
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  abs,
  acos,
  atan,
  cameraPosition,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uniformArray,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm as fbm2, rng } from '../kit';
import { quality } from '../quality';
import { fbm, hash33, vnoise } from './glsl';

export type BodyKind = 'moon' | 'mercury' | 'mars' | 'venus';

export interface BodyUniforms {
  readonly uSun: UniformNode<'vec4'>;
  readonly uLight: UniformNode<'color'>;
  readonly uFill: UniformNode<'color'>;
  readonly uFillDir: UniformNode<'vec3'>;
  readonly uTime: UniformNode<'float'>;
}
export type BodyMaterial = THREE.MeshBasicNodeMaterial & { readonly u: BodyUniforms };

export interface AirUniforms {
  readonly uSun: UniformNode<'vec4'>;
  readonly uColor: UniformNode<'color'>;
  readonly uK: UniformNode<'float'>;
  readonly uShell: UniformNode<'float'>;
}
export type AirMaterial = THREE.MeshBasicNodeMaterial & { readonly u: AirUniforms };

const RAD = Math.PI / 180;
/** A point on the Moon by selenographic longitude (east +) and latitude; the near side faces −x. */
const sel = (lon: number, lat: number) =>
  new THREE.Vector3(-Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD));
/** The lunar seas: where, and how wide (degrees). */
const MARIA: [number, number, number][] = [
  [-57, 18, 25], [-44, -5, 14], [-16, 33, 18], [17, 28, 11], [31, 8, 13], [59, 17, 8], [51, -8, 10], [35, -15, 6.5], [-17, -21, 11], [-39, -24, 7.5], [-22, 57, 8], [14, 55, 7],
];
/** Young craters with bright rays: Tycho, Copernicus, Kepler, Aristarchus, and one on the far side. */
const RAYS: [number, number, number][] = [[-11, -43, 1.0], [-20, 10, 0.7], [-38, 8, 0.45], [-47, 24, 0.5], [150, 20, 0.6]];

/** Transform a world-space vector into the body's local frame via transpose(mat3(modelWorldMatrix)). */
function toHome(v: Node<'vec3'>): Node<'vec3'> {
  const mat = modelWorldMatrix as unknown as { element(col: number): Node<'vec4'> };
  return vec3(dot(mat.element(0).xyz, v), dot(mat.element(1).xyz, v), dot(mat.element(2).xyz, v));
}

/** Impact craters scattered at one size (about `f` across a radius): shallow bowls with raised rims, in radii of the body. */
const craters = Fn(
  ([p, f, seed]: [Node<'vec3'>, Node<'float'>, Node<'float'>]): Node<'float'> => {
    const q = p.mul(f).toVar();
    const i = floor(q).toVar();
    const fr = fract(q).toVar();
    const h = float(0.0).toVar();
    Loop(
      { start: -1, end: 1, type: 'int', condition: '<=' },
      { start: -1, end: 1, type: 'int', condition: '<=' },
      ({ i: x, j: y }) => {
        const fx = float(x);
        const fy = float(y);
        for (const z of [-1, 0, 1]) {
          const g = vec3(fx, fy, float(z));
          const o = hash33(i.add(g).add(seed.mul(13.7))).toVar();
          // (most are small)
          const rad = o.z.mul(o.z).mul(o.z).mul(0.27).add(0.09).toVar();
          const d = length(g.add(0.15).add(o.mul(0.7)).sub(fr)).div(rad).toVar();
          If(d.lessThan(1.7), () => {
            const bowl = float(1.0).sub(d.mul(d)).negate().mul(step(d, 1.0)).mul(0.3);
            const dm1 = d.sub(1.0);
            const rim = exp(dm1.mul(dm1).negate().div(0.03)).mul(0.11);
            h.addAssign(rad.mul(bowl.add(rim)));
          });
        }
      },
    );
    return h.div(f);
  },
  {
    name: 'kpCraters',
    type: 'float',
    inputs: [
      { name: 'p', type: 'vec3' },
      { name: 'f', type: 'float' },
      { name: 'seed', type: 'float' },
    ],
  },
);

/** How much of a feature size is left at this many radians a pixel (1 = all of it). */
const lod = (f: number, px: Node<'float'>): Node<'float'> => clamp(float(1.6).sub(px.mul(f * 4.5)), 0.0, 1.0);

/** Per kind: how dusty the light falls off (Lommel–Seeliger share), how far the relief tilts it, the air's wrap and haze. */
const LOOK: Record<BodyKind, { dusty: number; bump: number; wrap: number; haze: [number, number, number]; hazeK: number }> = {
  moon: { dusty: 0.7, bump: 1.5, wrap: 0, haze: [0, 0, 0], hazeK: 0 },
  mercury: { dusty: 0.6, bump: 1.5, wrap: 0, haze: [0, 0, 0], hazeK: 0 },
  mars: { dusty: 0.25, bump: 1.5, wrap: 0.12, haze: [0.95, 0.66, 0.5], hazeK: 0.4 },
  venus: { dusty: 0, bump: 0, wrap: 0.42, haze: [1.0, 0.9, 0.66], hazeK: 0.9 },
};

/**
 * A world's material. Set `u.uSun` each frame: xyz = the Sun's position with w = 1, or the direction
 * to it with w = 0. `u.uFill`/`u.uFillDir` is light from a neighbour (earthshine on the Moon), in world space.
 */
export function bodyMaterial(kind: BodyKind): BodyMaterial {
  const k = LOOK[kind];
  const fine = quality.level !== 'low';

  const u: BodyUniforms = {
    uSun: uniform(new THREE.Vector4(0, 0, 0, 1)),
    uLight: uniform(new THREE.Color(1.2, 1.15, 1.08)),
    uFill: uniform(new THREE.Color(0.012, 0.014, 0.02)),
    uFillDir: uniform(new THREE.Vector3(0, 1, 0)),
    uTime: uniform(0),
  };

  const mariaVecs = kind === 'moon' ? MARIA.map(([lon, lat, w]) => new THREE.Vector4(...sel(lon, lat).toArray(), w * RAD)) : null;
  const rayVecs = kind === 'moon' ? RAYS.map(([lon, lat, w]) => new THREE.Vector4(...sel(lon, lat).toArray(), w)) : null;
  const uMaria = mariaVecs ? uniformArray(mariaVecs, 'vec4') : null;
  const uRays = rayVecs ? uniformArray(rayVecs, 'vec4') : null;

  const reliefLayout = {
    name: `kpRelief_${kind}`,
    type: 'float',
    inputs: [
      { name: 'p', type: 'vec3' },
      { name: 'px', type: 'float' },
      { name: 'aux', type: 'float' },
    ],
  };

  // Relief height field helper (reused for the surface sounding and two finite-difference bump soundings).
  const reliefFn =
    kind === 'moon'
      ? Fn(
          ([p, px, aux]: [Node<'vec3'>, Node<'float'>, Node<'float'>]): Node<'float'> => {
            const young = float(1.0).sub(aux.mul(0.8)).toVar();
            const h = craters(p, float(4.0), float(1.0)).mul(young).mul(lod(4.0, px)).toVar();
            const l2 = lod(10.0, px).toVar();
            If(l2.greaterThan(0.0), () => {
              h.addAssign(craters(p, float(10.0), float(2.0)).mul(young).mul(l2));
            });
            if (fine) {
              const l3 = lod(24.0, px).toVar();
              If(l3.greaterThan(0.0), () => {
                h.addAssign(craters(p, float(24.0), float(3.0)).mul(float(1.0).sub(aux.mul(0.5))).mul(l3));
              });
            }
            return h.add(fbm(p.mul(7.0).add(4.0), 3).sub(0.5).mul(0.012).mul(young));
          },
          reliefLayout,
        )
      : kind === 'mercury'
        ? Fn(
            ([p, px, aux]: [Node<'vec3'>, Node<'float'>, Node<'float'>]): Node<'float'> => {
              const young = float(1.0).sub(aux.mul(0.6)).toVar();
              const h = craters(p, float(3.5), float(5.0)).mul(1.2).mul(young).mul(lod(3.5, px)).toVar();
              const l2 = lod(9.0, px).toVar();
              If(l2.greaterThan(0.0), () => {
                h.addAssign(craters(p, float(9.0), float(6.0)).mul(1.1).mul(young).mul(l2));
              });
              if (fine) {
                const l3 = lod(22.0, px).toVar();
                If(l3.greaterThan(0.0), () => {
                  h.addAssign(craters(p, float(22.0), float(7.0)).mul(l3));
                });
              }
              return h.add(fbm(p.mul(6.0).add(4.0), 3).sub(0.5).mul(0.014));
            },
            reliefLayout,
          )
        : kind === 'mars'
          ? Fn(
              ([p, px, aux]: [Node<'vec3'>, Node<'float'>, Node<'float'>]): Node<'float'> => {
                const h = fbm(p.mul(5.5).add(1.0), 4)
                  .sub(0.5)
                  .mul(0.03)
                  .add(fbm(p.mul(13.0).add(6.0), 4).sub(0.5).mul(0.012))
                  .toVar();
                const l = lod(9.0, px).toVar();
                If(l.greaterThan(0.0), () => {
                  h.addAssign(craters(p, float(9.0), float(4.0)).mul(0.8).mul(l).mul(float(1.0).sub(aux)));
                });
                return h;
              },
              reliefLayout,
            )
          : null;

  // Everything is worked out in the body's own frame: light, eye and neighbour's glow are brought into it.
  const wp = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz;
  const sunVec = u.uSun.w.greaterThan(0.5).select(u.uSun.xyz.sub(wp), u.uSun.xyz);
  const vP = varying(positionGeometry, 'vBodyP');
  const vL = varying(toHome(sunVec), 'vBodyL');
  const vV = varying(toHome(cameraPosition.sub(wp)), 'vBodyV');
  const vF = varying(toHome(u.uFillDir), 'vBodyF');

  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = Fn(() => {
    const p = normalize(vP).toVar();
    const L = normalize(vL).toVar();
    const V = normalize(vV).toVar();
    const N = p.toVar();
    // Hoisted unconditionally at top of fragment shader for WGSL uniform control flow.
    const px = length(fwidth(p)).toVar();

    const alb = vec3(0.0).toVar();
    const h = float(0.0).toVar();
    const aux = float(0.0).toVar();

    if (kind === 'moon' && uMaria && uRays && reliefFn) {
      const warp = fbm(p.mul(3.0).add(2.0), 4).sub(0.5).toVar();
      const mare = float(0.0).toVar();
      Loop(MARIA.length, ({ i }) => {
        const m = uMaria.element(i) as unknown as Node<'vec4'>;
        const ang = acos(clamp(dot(p, m.xyz), -1.0, 1.0));
        mare.assign(max(mare, float(1.0).sub(smoothstep(m.w.mul(0.72), m.w.mul(1.08), ang.add(warp.mul(0.22))))));
      });
      aux.assign(mare);
      h.assign(reliefFn(p, px, aux));
      const hl = fbm(p.mul(5.0).add(9.0), 5);
      const high = mix(vec3(0.5, 0.48, 0.45), vec3(0.76, 0.74, 0.7), hl);
      const low = mix(vec3(0.19, 0.2, 0.22), vec3(0.29, 0.29, 0.3), fbm(p.mul(9.0), 3));
      alb.assign(mix(high, low, mare.mul(0.94)));
      // rayed craters: a bright splash and streaks flung across the surface
      Loop(RAYS.length, ({ i }) => {
        const r = uRays.element(i) as unknown as Node<'vec4'>;
        const c = r.xyz.toVar();
        const ang = acos(clamp(dot(p, c), -1.0, 1.0)).toVar();
        const rawE1 = cross(c, vec3(0.0, 1.0, 0.1));
        const e1 = rawE1.div(max(length(rawE1), 1e-5)).toVar();
        const e2 = cross(c, e1);
        const py = dot(p, e2);
        const pxr = dot(p, e1);
        const phi = atan(py, abs(pxr).add(abs(py)).greaterThan(1e-7).select(pxr, float(1.0)));
        const streak = pow(max(vnoise(vec3(cos(phi), sin(phi), float(i)).mul(5.0)), 0.0), 3.0);
        const reach = r.w;
        const spray = streak
          .mul(exp(ang.negate().div(reach.mul(0.42))))
          .mul(smoothstep(0.02, 0.06, ang))
          .mul(1.6)
          .add(exp(ang.mul(ang).negate().div(0.0012)).mul(0.8))
          .mul(reach);
        alb.addAssign(vec3(0.3).mul(spray));
      });
      // fresh rock on the rims
      alb.mulAssign(float(1.0).add(max(h, 0.0).mul(9.0)));
    } else if (kind === 'mercury' && reliefFn) {
      const n = fbm(p.mul(3.2).add(3.0), 5);
      aux.assign(smoothstep(0.52, 0.66, fbm(p.mul(1.7).add(20.0), 4)));
      h.assign(reliefFn(p, px, aux));
      alb.assign(mix(vec3(0.36, 0.33, 0.3), vec3(0.62, 0.57, 0.5), n));
      alb.assign(mix(alb, vec3(0.3, 0.27, 0.25), aux.mul(0.55)));
      // bright young splashes
      alb.addAssign(vec3(0.24, 0.22, 0.2).mul(pow(max(vnoise(p.mul(6.0).add(40.0)), 0.0), 7.0)).mul(3.0));
      alb.mulAssign(float(1.0).add(max(h, 0.0).mul(9.0)));
    } else if (kind === 'mars' && reliefFn) {
      const n1 = fbm(p.mul(1.9).add(5.0), 5);
      const n2 = fbm(p.mul(5.5).add(1.0), 4).toVar();
      const n3 = fbm(p.mul(13.0).add(6.0), 4);
      // dark basalt plains wind-swept out of the bright dust, pale dust basins
      const dark = smoothstep(0.48, 0.62, n1.add(n2.sub(0.5).mul(0.3)))
        .mul(float(1.0).sub(smoothstep(0.6, 0.95, abs(p.y))))
        .toVar();
      alb.assign(mix(vec3(0.66, 0.3, 0.14), vec3(0.92, 0.58, 0.33), n2.mul(0.7).add(n3.mul(0.3))));
      alb.assign(mix(alb, vec3(0.27, 0.15, 0.11), dark.mul(0.85)));
      alb.assign(
        mix(
          alb,
          vec3(0.97, 0.7, 0.45),
          smoothstep(0.6, 0.75, fbm(p.mul(1.3).add(30.0), 4)).mul(float(1.0).sub(dark)).mul(0.5),
        ),
      );
      aux.assign(smoothstep(0.87, 0.93, abs(p.y).add(n2.sub(0.5).mul(0.1))));
      alb.assign(mix(alb, vec3(0.96, 0.94, 0.92), aux));
      h.assign(reliefFn(p, px, aux));
    } else {
      // Venus: the cloud tops race round the planet, fastest at the equator: the lanes sweep back towards the poles
      const a = u.uTime.mul(0.035).add(float(1.0).sub(p.y.mul(p.y)).mul(1.7)).toVar();
      const ca = cos(a);
      const sa = sin(a);
      const q = vec3(p.x.mul(ca).sub(p.z.mul(sa)), p.y, p.x.mul(sa).add(p.z.mul(ca))).toVar();
      const lanes = fbm(vec3(q.x.mul(1.5), q.y.mul(5.5), q.z.mul(1.5)).add(2.0), 5);
      const fineN = fbm(vec3(q.x.mul(4.0), q.y.mul(15.0), q.z.mul(4.0)).add(8.0), 4);
      const v = lanes.mul(0.68).add(fineN.mul(0.32));
      alb.assign(mix(vec3(0.72, 0.56, 0.3), vec3(0.99, 0.93, 0.76), smoothstep(0.3, 0.72, v)));
      alb.assign(mix(alb, vec3(1.0, 0.96, 0.84), smoothstep(0.78, 0.95, abs(p.y)).mul(0.5)));
    }

    if (k.bump > 0 && reliefFn) {
      // the slope of the height field, from two more soundings a step along the ground, tilts the normal
      const e = max(px.mul(0.8), 0.0012).toVar();
      const tilt = lod(4.0, px).mul(k.bump).toVar();
      If(tilt.greaterThan(0.0), () => {
        const rawT1 = cross(p, vec3(0.31, 1.0, 0.17));
        const t1 = rawT1.div(max(length(rawT1), 1e-5)).toVar();
        const t2 = cross(p, t1).toVar();
        const dh1 = reliefFn(normalize(p.add(t1.mul(e))), px, aux).sub(h);
        const dh2 = reliefFn(normalize(p.add(t2.mul(e))), px, aux).sub(h);
        N.assign(normalize(p.sub(t1.mul(dh1).add(t2.mul(dh2)).div(e).mul(tilt))));
      });
    }

    const ndl = dot(N, L);
    const ndlG = dot(p, L).toVar();
    const ndv = max(dot(p, V), 0.0).toVar();
    // airless: a crisp terminator; through air: light creeps round it
    const term = smoothstep(-0.015 - k.wrap, 0.06 + k.wrap * 0.9, ndlG);
    const lam = max(mix(ndl, ndlG.mul(0.5).add(0.5), k.wrap), 0.0).toVar();
    // dust scatters back the way the light came: a full disc is evenly bright, with no dark limb
    const seel = min(lam.mul(2.0).div(lam.add(ndv).add(0.001)), 1.5);
    const diff = mix(lam, seel, k.dusty).mul(term);
    const fillTerm = u.uFill.mul(dot(p, normalize(vF)).mul(0.4).add(0.6));
    const c = alb.mul(u.uLight.mul(diff).add(fillTerm)).toVar();
    if (k.hazeK > 0) {
      // haze piling up towards the limb on the sunlit side
      c.addAssign(
        vec3(k.haze[0], k.haze[1], k.haze[2])
          .mul(pow(max(float(1.0).sub(ndv), 0.0), 3.0))
          .mul(smoothstep(-0.1, 0.35, ndlG))
          .mul(k.hazeK),
      );
    }
    return c;
  })();

  return Object.assign(mat, { u });
}

/**
 * A halo of air round a planet (a back-face shell `shell` × its radius): a thin bright rim, on the
 * lit side only. Set `u.uSun` as for the body.
 */
export function airMaterial(color: THREE.ColorRepresentation, strength: number, shell = 1.12): AirMaterial {
  const u: AirUniforms = {
    uSun: uniform(new THREE.Vector4(0, 0, 0, 1)),
    uColor: uniform(new THREE.Color(color)),
    uK: uniform(strength),
    uShell: uniform(shell),
  };

  const pr = max(length(positionGeometry).div(u.uShell), 1e-5);
  const vP = varying(positionGeometry.div(pr), 'vAirP');
  const vCam = varying(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.div(pr), 'vAirCam');
  const modelPos = (modelWorldMatrix as unknown as { element(col: number): Node<'vec4'> }).element(3).xyz;
  const sunVec = u.uSun.w.greaterThan(0.5).select(u.uSun.xyz.sub(modelPos), u.uSun.xyz);
  const vL = varying(normalize(toHome(sunVec)), 'vAirL');

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  mat.colorNode = Fn(() => {
    // how close this line of sight passes to the planet, in planet radii
    const rd = normalize(vP.sub(vCam)).toVar();
    const p = vCam.add(rd.mul(max(dot(vCam, rd).negate(), 0.0))).toVar();
    const b = length(p).toVar();
    const h = max(b.sub(1.0), 0.0).toVar();
    const shellThick = u.uShell.sub(1.0);
    const dens = exp(h.negate().div(0.025)).mul(float(1.0).sub(smoothstep(shellThick.mul(0.6), shellThick, h)));
    const lit = smoothstep(-0.25, 0.3, dot(p.div(max(b, 1e-4)), normalize(vL)));
    return u.uColor.mul(dens).mul(u.uK).mul(lit);
  })();

  return Object.assign(mat, { u });
}

/** A lumpy, cratered rock about `radius` across its middle (smooth-shaded, with its own albedo in vertex colours). */
export function asteroidGeometry(seed: number, radius: number, tone: THREE.Color, stretch: [number, number, number] = [1.3, 0.85, 1]) {
  // (welded, so the lumps shade smoothly: the polyhedron comes as loose triangles with a texture seam)
  const loose = new THREE.IcosahedronGeometry(1, quality.level === 'low' ? 4 : 7);
  loose.deleteAttribute('uv');
  loose.deleteAttribute('normal');
  const g = mergeVertices(loose);
  loose.dispose();
  const pos = g.attributes.position, r = rng(seed * 97 + 5);
  // a few dents (old impacts) and a lobe or two
  const dents = Array.from({ length: 6 }, () => ({ c: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), w: 0.25 + r() * 0.4, d: 0.08 + r() * 0.16 }));
  const col = new Float32Array(pos.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let k = 0.78 + fbm2(v.x * 1.3 + seed, v.y * 1.3 + v.z * 0.7, seed, 4) * 0.5 + fbm2(v.z * 4 + 9, v.x * 4 + v.y * 3, seed + 3, 3) * 0.1;
    for (const d of dents) { const a = v.angleTo(d.c) / d.w; if (a < 1) k -= d.d * (1 - a * a); }
    const shade = 0.7 + fbm2(v.x * 5 + 1, v.y * 5 + v.z * 5, seed + 9, 3) * 0.6;
    col.set([tone.r * shade, tone.g * shade, tone.b * shade], i * 3);
    pos.setXYZ(i, v.x * k * radius * stretch[0], v.y * k * radius * stretch[1], v.z * k * radius * stretch[2]);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
