/**
 * Space weather round the Earth: the auroral ovals (curtains of green rising to rose, standing on a
 * ring round each magnetic pole, brightest on the night side) and, in Solar Maximum's storm, the
 * solar wind itself: streaks pouring in from the Sun, parting round the magnetosphere and trailing
 * off down its tail, while the ovals swell towards the equator.
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  Fn,
  fract,
  instancedBufferAttribute,
  length,
  max,
  mix,
  modelViewMatrix,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  sqrt,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { rng } from '../kit';
import { quality } from '../quality';
import { vnoise } from '../space/glsl';
import { ribbonSide, ribbonUniforms } from '../space/ribbons';

const SEG = 200;

interface CurtainUniforms {
  readonly uAxis: UniformNode<'vec3'>;
  readonly uSun: UniformNode<'vec3'>;
  readonly uR: UniformNode<'float'>;
  readonly uReach: UniformNode<'float'>;
  readonly uTime: UniformNode<'float'>;
  readonly uK: UniformNode<'float'>;
  readonly uSeed: UniformNode<'float'>;
}
type CurtainMaterial = THREE.MeshBasicNodeMaterial & { readonly u: CurtainUniforms };

interface WindUniforms {
  readonly uSun: UniformNode<'vec3'>;
  readonly uTime: UniformNode<'float'>;
  readonly uK: UniformNode<'float'>;
}
type WindMaterial = THREE.MeshBasicNodeMaterial & { readonly u: WindUniforms };

/** One curtain round a magnetic pole. `reach`: how far from the pole it stands (radians). */
function curtain(radius: number, axis: THREE.Vector3, reach: number, seed: number): THREE.Mesh<THREE.BufferGeometry, CurtainMaterial> {
  const ang = new Float32Array((SEG + 1) * 2), up = new Float32Array((SEG + 1) * 2), idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    ang[i * 2] = ang[i * 2 + 1] = (i / SEG) * Math.PI * 2;
    up[i * 2 + 1] = 1;
    if (i < SEG) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
  g.setAttribute('aAng', new THREE.BufferAttribute(ang, 1));
  g.setAttribute('aUp', new THREE.BufferAttribute(up, 1));
  g.setIndex(idx);

  const u: CurtainUniforms = {
    uAxis: uniform(axis),
    uSun: uniform(new THREE.Vector3(1, 0, 0)),
    uR: uniform(radius),
    uReach: uniform(reach),
    uTime: uniform(0),
    uK: uniform(0),
    uSeed: uniform(seed),
  };

  const vAng = varyingProperty('float', 'vCurAng');
  const vUp = varyingProperty('float', 'vCurUp');
  const vNight = varyingProperty('float', 'vCurNight');

  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  m.vertexNode = Fn(() => {
    const aAng = attribute('aAng', 'float') as unknown as Node<'float'>;
    const aUp = attribute('aUp', 'float') as unknown as Node<'float'>;
    const rawE1 = cross(u.uAxis, vec3(0.3, 0.1, 0.9));
    const e1 = rawE1.div(max(length(rawE1), 1e-5)).toVar();
    const e2 = cross(u.uAxis, e1);
    // the oval wanders and ripples; its top edge flickers higher and lower
    const col = u.uReach
      .mul(
        float(1.0)
          .add(sin(aAng.mul(3.0).add(u.uTime.mul(0.21)).add(u.uSeed)).mul(0.12))
          .add(sin(aAng.mul(8.0).sub(u.uTime.mul(0.33)).add(u.uSeed.mul(2.0))).mul(0.07)),
      )
      .toVar();
    const d = u.uAxis.mul(cos(col)).add(e1.mul(cos(aAng)).add(e2.mul(sin(aAng))).mul(sin(col))).toVar();
    const top = float(0.045)
      .add(sin(aAng.mul(5.0).add(u.uTime.mul(0.4)).add(u.uSeed)).mul(0.03))
      .add(u.uReach.mul(0.06));
    vAng.assign(aAng);
    vUp.assign(aUp);
    vNight.assign(float(1.0).sub(smoothstep(-0.3, 0.25, dot(d, u.uSun))));
    return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(d.mul(u.uR).mul(top.mul(aUp).add(1.008)), 1.0)));
  })();

  m.colorNode = Fn(() => {
    // rays: thin bright folds that drift along the curtain
    const ring = vec2(cos(vAng), sin(vAng)).toVar();
    const rays = vnoise(vec3(ring.mul(34.0), u.uTime.mul(0.3).add(u.uSeed)))
      .mul(0.6)
      .add(vnoise(vec3(ring.mul(90.0), u.uTime.mul(0.7).sub(u.uSeed))).mul(0.4))
      .toVar();
    const body = smoothstep(0.0, 0.07, vUp).mul(pow(max(float(1.0).sub(vUp), 0.0), 1.5));
    const c = mix(vec3(0.16, 1.0, 0.5), vec3(0.95, 0.22, 0.55), smoothstep(0.2, 0.85, vUp));
    return c.mul(body).mul(rays.mul(rays).mul(1.5).add(0.25)).mul(u.uK).mul(vNight.mul(0.78).add(0.22));
  })();

  const mesh = new THREE.Mesh(g, Object.assign(m, { u }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/** The solar wind in a storm: streaks along the flow round the magnetosphere (`rm`: its nose, from the Earth's centre). */
function wind(radius: number): THREE.Mesh<THREE.InstancedBufferGeometry, WindMaterial> {
  const count = quality.level === 'high' ? 1100 : quality.level === 'medium' ? 600 : 300;
  const SEGS = 6, rm = radius * 2.1;
  const pos = new Float32Array((SEGS + 1) * 6), idx: number[] = [];
  for (let i = 0; i <= SEGS; i++) {
    pos.set([i / SEGS, -1, 0, i / SEGS, 1, 0], i * 6);
    if (i < SEGS) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const seed = new Float32Array(count * 4), r = rng(77);
  for (let i = 0; i < count; i++) seed.set([Math.sqrt(r()) * radius * 4.6, r() * Math.PI * 2, r(), 0.07 + r() * 0.06], i * 4);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const seedAttr = new THREE.InstancedBufferAttribute(seed, 4);
  g.setAttribute('aSeed', seedAttr);
  g.instanceCount = count;

  const u: WindUniforms = {
    uSun: uniform(new THREE.Vector3(1, 0, 0)),
    uTime: uniform(0),
    uK: uniform(0),
  };

  const vUv = varyingProperty('vec2', 'vWindUv');
  const vI = varyingProperty('float', 'vWindI');

  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  const rm2 = rm * rm;
  m.vertexNode = Fn(() => {
    const aSeed = instancedBufferAttribute(seedAttr) as unknown as Node<'vec4'>;
    const rawE1 = cross(u.uSun, vec3(0.0, 1.0, 0.2));
    const e1 = rawE1.div(max(length(rawE1), 1e-5)).toVar();
    const e2 = cross(u.uSun, e1).toVar();
    const dirPerp = e1.mul(cos(aSeed.y)).add(e2.mul(sin(aSeed.y))).toVar();

    // a point on a flow line: x along the wind (+ towards the Sun), b its distance from the Sun-Earth line far upstream;
    // the magnetosphere shoulders the flow aside, and its tail keeps it apart
    const flow = (x: Node<'float'>): Node<'vec3'> => {
      const x2 = x.mul(x);
      const aside = x
        .greaterThan(0.0)
        .select(exp(x2.negate().div(rm2 * 1.1)), float(1.0).sub(float(0.3).mul(float(1.0).sub(exp(x2.negate().div(rm2 * 12.0))))));
      const b = sqrt(max(aSeed.x.mul(aSeed.x).add(aside.mul(rm2)), 0.0));
      return u.uSun.mul(x).add(dirPerp.mul(b));
    };

    const uPhase = fract(aSeed.z.add(u.uTime.mul(aSeed.w))).toVar();
    const x = mix(float(radius * 7), float(-radius * 8), uPhase).add(positionGeometry.x.mul(radius * 0.5)).toVar();
    const p = flow(x).toVar();
    const q = flow(x.add(2.0));
    const vc = modelViewMatrix.mul(vec4(p, 1.0)).xyz.toVar();
    const vt = modelViewMatrix.mul(vec4(q.sub(p), 0.0)).xyz;
    vc.addAssign(ribbonSide(vc, vt).mul(positionGeometry.y).mul(2.2).mul(max(vc.z.negate(), 0.01)).mul(ribbonUniforms.uPx));
    vUv.assign(positionGeometry.xy);
    // brightest where the flow piles up against the nose, fading in from the Sun and out down the tail
    const off = length(p).sub(rm).div(rm * 0.35);
    const pile = exp(off.mul(off).negate()).mul(smoothstep(-rm, rm * 0.5, x));
    vI.assign(u.uK.mul(pile.mul(1.3).add(0.22)).mul(smoothstep(0.0, 0.12, uPhase)).mul(float(1.0).sub(smoothstep(0.7, 1.0, uPhase))));
    return cameraProjectionMatrix.mul(vec4(vc, 1.0));
  })();

  m.colorNode = Fn(() => {
    const t = float(1.0).sub(vUv.x);
    const a = clamp(float(1.6).sub(abs(vUv.y).mul(2.2)), 0.0, 1.0).mul(t).mul(t);
    return mix(vec3(1.0, 0.42, 0.2), vec3(1.0, 0.8, 0.62), vI.mul(0.6)).mul(a).mul(vI);
  })();

  const mesh = new THREE.Mesh(g, Object.assign(m, { u }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

export class SpaceWeather {
  readonly object = new THREE.Group();
  private curtains: THREE.Mesh<THREE.BufferGeometry, CurtainMaterial>[] = [];
  private wind: THREE.Mesh<THREE.InstancedBufferGeometry, WindMaterial>;

  /** `north`: the direction of the north magnetic pole. */
  constructor(radius: number, north: THREE.Vector3) {
    for (const pole of [1, -1]) for (const [reach, seed] of [[0.3, 1], [0.38, 5]]) {
      const c = curtain(radius, north.clone().multiplyScalar(pole), reach, seed * pole);
      c.userData.reach = reach;
      this.curtains.push(c);
      this.object.add(c);
    }
    this.wind = wind(radius);
    this.object.add(this.wind);
  }

  /** `storm`: null on a quiet day (a faint oval round each pole), else 0..1. */
  update(time: number, sun: THREE.Vector3, storm: number | null) {
    const k = storm ?? 0;
    this.curtains.forEach((c, i) => {
      const u = c.material.u, outer = i % 2 === 1;
      u.uTime.value = time * (1 + k * 1.5);
      u.uSun.value.copy(sun);
      // quiet: one thin oval; a storm lights the second and pushes both towards the equator
      u.uK.value = outer ? k * 1.5 : 0.3 + k * 1.5;
      u.uReach.value = (c.userData.reach as number) * (1 + k * 0.55);
      c.visible = u.uK.value > 0.01;
    });
    this.wind.visible = storm !== null;
    const w = this.wind.material.u;
    w.uTime.value = time;
    w.uSun.value.copy(sun);
    w.uK.value = 0.35 + k * 0.5;
  }
}
