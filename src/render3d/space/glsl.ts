/**
 * Shared TSL procedural noise building blocks for the space views: 3D hashes, smooth value noise,
 * multi-octave fbm, and animated 3D Voronoi cell distances. Compiles natively to WGSL (WebGPU) and
 * GLSL (WebGL2 fallback).
 */
import type { Node } from 'three/webgpu';
import {
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  length,
  Loop,
  mix,
  sin,
  vec2,
  vec3,
} from 'three/tsl';

/** Scalar hash from a 3D lattice coordinate, in [0, 1). */
export const hash13 = Fn(
  ([pIn]: [Node<'vec3'>]): Node<'float'> => {
    const p = fract(pIn.mul(0.1031)).toVar();
    p.addAssign(dot(p, p.zyx.add(31.32)));
    return fract(p.x.add(p.y).mul(p.z));
  },
  { name: 'kpHash13', type: 'float', inputs: [{ name: 'pIn', type: 'vec3' }] },
);

/** 3-channel hash from a 3D lattice coordinate, each component in [0, 1). */
export const hash33 = Fn(
  ([pIn]: [Node<'vec3'>]): Node<'vec3'> => {
    const p = fract(pIn.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
    p.addAssign(dot(p, p.yxz.add(33.33)));
    return fract(p.xxy.add(p.yxx).mul(p.zyx));
  },
  { name: 'kpHash33', type: 'vec3', inputs: [{ name: 'pIn', type: 'vec3' }] },
);

/** Smooth 3D value noise in [0, 1]. */
export const vnoise = Fn(
  ([p]: [Node<'vec3'>]): Node<'float'> => {
    const i = floor(p).toVar();
    const fr = fract(p).toVar();
    const f = fr.mul(fr).mul(float(3.0).sub(fr.mul(2.0))).toVar();

    const n000 = hash13(i);
    const n100 = hash13(i.add(vec3(1.0, 0.0, 0.0)));
    const n010 = hash13(i.add(vec3(0.0, 1.0, 0.0)));
    const n110 = hash13(i.add(vec3(1.0, 1.0, 0.0)));
    const n001 = hash13(i.add(vec3(0.0, 0.0, 1.0)));
    const n101 = hash13(i.add(vec3(1.0, 0.0, 1.0)));
    const n011 = hash13(i.add(vec3(0.0, 1.0, 1.0)));
    const n111 = hash13(i.add(vec3(1.0, 1.0, 1.0)));

    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z,
    );
  },
  { name: 'kpVnoise', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] },
);

const fbmFns = new Map<number, (p: Node<'vec3'>) => Node<'float'>>();

/** Normalized 3D fractional Brownian motion with a fixed octave count (`oct`). */
export function fbm(p: Node<'vec3'>, oct: number): Node<'float'> {
  let fn = fbmFns.get(oct);
  if (!fn) {
    fn = Fn(
      ([pIn]: [Node<'vec3'>]): Node<'float'> => {
        const q = pIn.toVar();
        const s = float(0.0).toVar();
        const a = float(0.5).toVar();
        const n = float(0.0).toVar();
        Loop(oct, () => {
          s.addAssign(a.mul(vnoise(q)));
          n.addAssign(a);
          a.mulAssign(0.5);
          q.assign(q.mul(2.03).add(17.1));
        });
        return s.div(n);
      },
      { name: `kpFbm${oct}`, type: 'float', inputs: [{ name: 'pIn', type: 'vec3' }] },
    );
    fbmFns.set(oct, fn);
  }
  return fn(p);
}

/** Distances to the nearest and second-nearest feature point (points drift with `w`, so cells boil). */
export const cells = Fn(
  ([p, w]: [Node<'vec3'>, Node<'float'>]): Node<'vec2'> => {
    const i = floor(p).toVar();
    const f = fract(p).toVar();
    const d0 = float(8.0).toVar();
    const d1 = float(8.0).toVar();

    Loop(
      { start: -1, end: 1, type: 'int', condition: '<=' },
      { start: -1, end: 1, type: 'int', condition: '<=' },
      ({ i: x, j: y }) => {
        const fx = float(x);
        const fy = float(y);
        for (const z of [-1, 0, 1]) {
          const g = vec3(fx, fy, float(z));
          const h = hash33(i.add(g));
          const o = sin(h.mul(6.2831).add(w)).mul(0.42).add(0.5);
          const l = length(g.add(o).sub(f)).toVar();
          If(l.lessThan(d0), () => {
            d1.assign(d0);
            d0.assign(l);
          }).ElseIf(l.lessThan(d1), () => {
            d1.assign(l);
          });
        }
      },
    );

    return vec2(d0, d1);
  },
  {
    name: 'kpCells',
    type: 'vec2',
    inputs: [
      { name: 'p', type: 'vec3' },
      { name: 'w', type: 'float' },
    ],
  },
);
