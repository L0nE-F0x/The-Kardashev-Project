/**
 * Lines of light for the space views, all drawn as camera-facing ribbons with feathered edges (crisp
 * at any zoom, with or without MSAA): orbit lines that are brightest just behind their planet, soft
 * power beams with pulses running down them, and trails behind things that move on circles.
 * Widths are worked out in view space, so a line passing behind the camera is clipped cleanly.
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
  If,
  instancedBufferAttribute,
  length,
  max,
  min,
  mix,
  modelViewMatrix,
  positionGeometry,
  pow,
  sign,
  sin,
  smoothstep,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

/** Shared by every ribbon: world units per CSS pixel at unit distance (set from the camera each frame). */
export const ribbonUniforms = { uPx: uniform(0.001) };

/** Call once a frame: ribbons are sized in screen pixels. */
export function sizeRibbons(camera: THREE.PerspectiveCamera, heightPx: number) {
  ribbonUniforms.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, heightPx);
}

/** View-space ribbon side vector: perpendicular to both the centre line (`vc`) and tangent (`vt`). */
export const ribbonSide = Fn(
  ([vc, vt]: [Node<'vec3'>, Node<'vec3'>]): Node<'vec3'> => {
    const s = cross(vt, vc).toVar();
    const l = length(s).toVar();
    return l.greaterThan(1e-6).select(s.div(max(l, 1e-6)), vec3(0.0, 1.0, 0.0));
  },
  {
    name: 'kpRibbonSide',
    type: 'vec3',
    inputs: [
      { name: 'vc', type: 'vec3' },
      { name: 'vt', type: 'vec3' },
    ],
  },
);

export interface OrbitLineOpts {
  color: THREE.ColorRepresentation;
  /** Width in pixels. */
  width?: number;
  opacity?: number;
  /** The faint part's share of the brightness (the rest is the trail behind the body). */
  base?: number;
  /** Dashes round the circle (0 = solid). */
  dash?: number;
}

export interface OrbitLineUniforms {
  readonly uRadius: UniformNode<'float'>;
  readonly uWidth: UniformNode<'float'>;
  readonly uColor: UniformNode<'color'>;
  readonly uOpacity: UniformNode<'float'>;
  readonly uHead: UniformNode<'float'>;
  readonly uBase: UniformNode<'float'>;
  readonly uDash: UniformNode<'float'>;
  readonly uFade: UniformNode<'vec2'>;
}
export type OrbitLineMaterial = THREE.MeshBasicNodeMaterial & { readonly u: OrbitLineUniforms };

/** A circle in the object's XZ plane; `u.uHead` is the angle of the body that rides it. */
export function orbitLine(radius: number, o: OrbitLineOpts): THREE.Mesh<THREE.BufferGeometry, OrbitLineMaterial> {
  const segs = 256;
  const ang = new Float32Array((segs + 1) * 2), side = new Float32Array((segs + 1) * 2), idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    ang[i * 2] = ang[i * 2 + 1] = (i / segs) * Math.PI * 2;
    side[i * 2] = -1; side[i * 2 + 1] = 1;
    if (i < segs) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segs + 1) * 6), 3));
  g.setAttribute('aAng', new THREE.BufferAttribute(ang, 1));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  g.setIndex(idx);

  const u: OrbitLineUniforms = {
    uRadius: uniform(radius),
    uWidth: uniform(o.width ?? 1.4),
    uColor: uniform(new THREE.Color(o.color)),
    uOpacity: uniform(o.opacity ?? 0.5),
    uHead: uniform(0),
    uBase: uniform(o.base ?? 0.22),
    uDash: uniform(o.dash ?? 0),
    uFade: uniform(new THREE.Vector2(400, 2400)),
  };

  const vEdge = varyingProperty('float', 'vOrbEdge');
  const vAng = varyingProperty('float', 'vOrbAng');
  const vDist = varyingProperty('float', 'vOrbDist');

  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  m.vertexNode = Fn(() => {
    const aAng = attribute('aAng', 'float') as unknown as Node<'float'>;
    const aSide = attribute('aSide', 'float') as unknown as Node<'float'>;
    const cA = cos(aAng);
    const sA = sin(aAng);
    const vc = modelViewMatrix.mul(vec4(cA.mul(u.uRadius), float(0.0), sA.mul(u.uRadius), 1.0)).xyz.toVar();
    const vt = modelViewMatrix.mul(vec4(sA.negate(), float(0.0), cA, 0.0)).xyz;
    const halfW = u.uWidth.mul(0.5).add(1.0).toVar();
    vc.addAssign(ribbonSide(vc, vt).mul(aSide).mul(halfW).mul(max(vc.z.negate(), 0.01)).mul(ribbonUniforms.uPx));
    vEdge.assign(aSide.mul(halfW));
    vAng.assign(aAng);
    vDist.assign(vc.z.negate());
    return cameraProjectionMatrix.mul(vec4(vc, 1.0));
  })();

  m.colorNode = Fn(() => {
    const a = clamp(u.uWidth.mul(0.5).add(0.5).sub(abs(vEdge)), 0.0, 1.0).toVar();
    // bodies move towards +angle: the line is brightest just behind them and fades round the lap
    const back = fract(u.uHead.sub(vAng).div(Math.PI * 2));
    a.mulAssign(u.uBase.add(float(1.0).sub(u.uBase).mul(pow(max(float(1.0).sub(back), 0.0), 5.0))));
    If(u.uDash.greaterThan(0.0), () => {
      a.mulAssign(smoothstep(0.2, 0.28, abs(fract(vAng.mul(u.uDash).div(Math.PI * 2)).sub(0.5))));
    });
    // the far side of an orbit sits back
    a.mulAssign(u.uOpacity.mul(mix(float(1.0), float(0.45), smoothstep(u.uFade.x, u.uFade.y, vDist))));
    return u.uColor.mul(a);
  })();

  const mat = Object.assign(m, { u });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Power beams: up to `cap` soft shafts between two moving points, in one draw call. A shaft has a
 * bright thread, a wide glow, and pulses travelling from its start to its end.
 */
export class Beams {
  readonly object: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshBasicNodeMaterial>;
  private readonly uTime: UniformNode<'float'>;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private par: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private n = 0;

  /**
   * `maxPx`: the widest a shaft's half-width may get on screen. Widths are in world units, right from far out;
   * flown close to one end (the solar-system view's camera on the Earth), a shaft swelled into a searchlight
   * across the frame.
   */
  constructor(readonly cap: number, maxPx = 1e6) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.par = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aA', this.a);
    g.setAttribute('aB', this.b);
    g.setAttribute('aPar', this.par);
    g.setAttribute('aCol', this.col);
    g.instanceCount = 0;

    const uTime = uniform(0);
    const uMaxPx = uniform(maxPx);
    this.uTime = uTime;

    const vUv = varyingProperty('vec2', 'vBeamUv');
    const vCol = varyingProperty('vec3', 'vBeamCol');
    const vLen = varyingProperty('float', 'vBeamLen');
    const vPhase = varyingProperty('float', 'vBeamPhase');

    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });

    m.vertexNode = Fn(() => {
      const aA = instancedBufferAttribute(this.a) as unknown as Node<'vec3'>;
      const aB = instancedBufferAttribute(this.b) as unknown as Node<'vec3'>;
      const aPar = instancedBufferAttribute(this.par) as unknown as Node<'vec4'>;
      const aCol = instancedBufferAttribute(this.col) as unknown as Node<'vec3'>;
      const va = modelViewMatrix.mul(vec4(aA, 1.0)).xyz.toVar();
      const vb = modelViewMatrix.mul(vec4(aB, 1.0)).xyz.toVar();
      const vc = mix(va, vb, positionGeometry.x).toVar();
      // aPar: width at the start and at the end (world units), brightness, a phase for the pulses
      const px = max(vc.z.negate(), 0.01).mul(ribbonUniforms.uPx).toVar();
      const wRaw = mix(aPar.x, aPar.y, positionGeometry.x).toVar();
      const w = min(max(wRaw, px.mul(1.6)), px.mul(uMaxPx));
      const diff = vb.sub(va).toVar();
      vc.addAssign(ribbonSide(vc, diff).mul(positionGeometry.y).mul(w));
      vUv.assign(positionGeometry.xy);
      vCol.assign(aCol.mul(aPar.z).mul(min(float(1.0), wRaw.div(max(px.mul(1.6), 1e-6)).add(0.35))));
      vLen.assign(length(diff));
      vPhase.assign(aPar.w);
      return cameraProjectionMatrix.mul(vec4(vc, 1.0));
    })();

    m.colorNode = Fn(() => {
      const x = vUv.y.mul(vUv.y).toVar();
      const I = exp(x.mul(-5.0)).mul(0.5).add(exp(x.mul(-42.0)).mul(0.8)).toVar();
      // pulses running down the shaft, and soft ends
      const along = vUv.x.mul(vLen).toVar();
      I.mulAssign(
        float(0.72).add(
          sin(along.mul(0.5).sub(uTime.mul(5.0)).add(vPhase))
            .mul(sin(along.mul(0.13).sub(uTime.mul(1.7)).add(vPhase.mul(2.0))))
            .mul(0.28),
        ),
      );
      I.mulAssign(smoothstep(0.0, 0.03, vUv.x).mul(float(1.0).sub(smoothstep(0.985, 1.0, vUv.x))).mul(float(1.0).sub(x)));
      return vCol.mul(I);
    })();

    this.object = new THREE.Mesh(g, m);
    this.object.frustumCulled = false;
    this.object.renderOrder = 5;
    this.object.visible = false;
  }

  /** Start a frame's beams; then `add` each one. */
  begin(time: number) {
    this.n = 0;
    this.uTime.value = time;
  }

  add(a: THREE.Vector3, b: THREE.Vector3, w0: number, w1: number, color: THREE.Color, gain: number) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.a.setXYZ(i, a.x, a.y, a.z);
    this.b.setXYZ(i, b.x, b.y, b.z);
    this.par.setXYZW(i, w0, w1, gain, i * 2.4);
    this.col.setXYZ(i, color.r, color.g, color.b);
  }

  end() {
    this.object.geometry.instanceCount = this.n;
    this.object.visible = this.n > 0;
    this.a.needsUpdate = this.b.needsUpdate = this.par.needsUpdate = this.col.needsUpdate = true;
  }
}

export interface TrailsUniforms {
  readonly uTime: UniformNode<'float'>;
  readonly uWidth: UniformNode<'float'>;
  readonly uShadow: UniformNode<'vec3'>;
  readonly uPlanet: UniformNode<'float'>;
  readonly uGain: UniformNode<'float'>;
}
export type TrailsMaterial = THREE.MeshBasicNodeMaterial & { readonly u: TrailsUniforms };

/**
 * Things going round on circles with a fading trail behind each (satellites, tugs): every one is a
 * short ribbon bent along its own orbit in the vertex shader, so thousands cost nothing on the CPU.
 * Orbit = radius, inclination, node; `phase` + time × `rate` is where it is. `u.uShadow` (a direction
 * to the Sun, 0 length = off) puts out the ones inside the planet's shadow.
 */
export function trails(
  items: { r: number; inc: number; node: number; phase: number; rate: number; len: number; color: THREE.Color; gain: number }[],
  opts: { width?: number; planet?: number } = {},
): THREE.Mesh<THREE.InstancedBufferGeometry, TrailsMaterial> {
  const SEG = 10;
  const pos = new Float32Array((SEG + 1) * 6), idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    pos.set([i / SEG, -1, 0, i / SEG, 1, 0], i * 6);
    if (i < SEG) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const n = items.length;
  const orb = new Float32Array(n * 4), mov = new Float32Array(n * 4), col = new Float32Array(n * 3);
  items.forEach((it, i) => {
    orb.set([it.r, it.inc, it.node, it.phase], i * 4);
    mov.set([it.rate, it.len, it.gain, 0], i * 4);
    col.set([it.color.r, it.color.g, it.color.b], i * 3);
  });
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const orbAttr = new THREE.InstancedBufferAttribute(orb, 4);
  const movAttr = new THREE.InstancedBufferAttribute(mov, 4);
  const colAttr = new THREE.InstancedBufferAttribute(col, 3);
  g.setAttribute('aOrb', orbAttr);
  g.setAttribute('aMov', movAttr);
  g.setAttribute('aCol', colAttr);
  g.instanceCount = n;

  const u: TrailsUniforms = {
    uTime: uniform(0),
    uWidth: uniform(opts.width ?? 1.6),
    uShadow: uniform(new THREE.Vector3()),
    uPlanet: uniform(opts.planet ?? 0),
    uGain: uniform(1),
  };

  const vUv = varyingProperty('vec2', 'vTrailUv');
  const vCol = varyingProperty('vec3', 'vTrailCol');

  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  m.vertexNode = Fn(() => {
    const aOrb = instancedBufferAttribute(orbAttr) as unknown as Node<'vec4'>;
    const aMov = instancedBufferAttribute(movAttr) as unknown as Node<'vec4'>;
    const aCol = instancedBufferAttribute(colAttr) as unknown as Node<'vec3'>;

    const ci = cos(aOrb.y).toVar();
    const si = sin(aOrb.y).toVar();
    const cn = cos(aOrb.z).toVar();
    const sn = sin(aOrb.z).toVar();
    const onOrbit = (th: Node<'float'>): Node<'vec3'> => {
      const px = cos(th);
      const py = sin(th).mul(si);
      const pz = sin(th).mul(ci);
      return vec3(px.mul(cn).sub(pz.mul(sn)), py, px.mul(sn).add(pz.mul(cn))).mul(aOrb.x);
    };

    // position.x: 0 at the head, 1 at the tail's end (aMov.y radians behind)
    const headTh = aOrb.w.add(u.uTime.mul(aMov.x)).toVar();
    const th = headTh.sub(positionGeometry.x.mul(aMov.y).mul(sign(aMov.x))).toVar();
    const p = onOrbit(th).toVar();
    const q = onOrbit(th.add(0.01));
    const vc = modelViewMatrix.mul(vec4(p, 1.0)).xyz.toVar();
    const vt = modelViewMatrix.mul(vec4(q.sub(p), 0.0)).xyz;
    const halfW = u.uWidth.mul(0.5).add(1.0).toVar();
    vc.addAssign(
      ribbonSide(vc, vt)
        .mul(positionGeometry.y)
        .mul(halfW)
        .mul(max(vc.z.negate(), 0.01))
        .mul(ribbonUniforms.uPx)
        .mul(float(1.0).sub(positionGeometry.x.mul(0.6))),
    );
    vUv.assign(vec2(positionGeometry.x, positionGeometry.y.mul(halfW)));
    // in the planet's shadow nothing glints
    const head = onOrbit(headTh).toVar();
    const lit = float(1.0).toVar();
    If(u.uPlanet.greaterThan(0.0), () => {
      const along = dot(head, u.uShadow).toVar();
      lit.assign(
        along
          .greaterThan(0.0)
          .select(float(1.0), smoothstep(u.uPlanet.mul(0.97), u.uPlanet.mul(1.03), length(head.sub(u.uShadow.mul(along))))),
      );
    });
    vCol.assign(aCol.mul(aMov.z).mul(u.uGain).mul(lit.mul(0.88).add(0.12)));
    return cameraProjectionMatrix.mul(vec4(vc, 1.0));
  })();

  m.colorNode = Fn(() => {
    const a = clamp(u.uWidth.mul(0.5).add(0.5).sub(abs(vUv.y)), 0.0, 1.0);
    // a bright head, a tail that thins away
    const t = float(1.0).sub(vUv.x).toVar();
    return vCol.mul(a).mul(t.mul(t).mul(t).mul(0.55).add(smoothstep(0.93, 1.0, t).mul(2.2)));
  })();

  const mat = Object.assign(m, { u });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}
