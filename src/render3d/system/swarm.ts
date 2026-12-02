/**
 * The swarm: thousands of thin-film collectors on real orbits just inside the Earth's, drawn in one
 * instanced call and moved, turned and lit on the GPU. They ride a few dozen orbital planes, so the
 * ring is woven from threads: the first lies in the ecliptic, later ones tilt further until the last
 * arc over the Sun like the ribs of a shell. Each collector faces the Sun with its own slow wobble:
 * from the far side you see lit gold faces and moving glints, from the near side dark backs with
 * ember light soaking through, standing in front of the Sun.
 * The sim's twelve arcs (`segments`, each 0..1) fill in order round the ring from just behind Earth.
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  abs,
  atan,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  Fn,
  fract,
  instancedBufferAttribute,
  int,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  pow,
  reflect,
  sin,
  smoothstep,
  step,
  uniform,
  uniformArray,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { rng } from '../kit';
import { quality } from '../quality';
import { ribbonUniforms } from '../space/ribbons';

const SEGS = 12;
/** Orbital planes: the flat band first, then the tilted ribs (radians of inclination). */
const BAND = 28, RIBS = [0.34, -0.42, 0.7, -0.86];

export class Swarm {
  readonly object: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshBasicNodeMaterial>;
  private readonly fill: number[] = new Array<number>(SEGS).fill(0);
  private readonly uLon: UniformNode<'float'> = uniform(0);
  private readonly uTime: UniformNode<'float'> = uniform(0);
  private readonly uDamage: UniformNode<'float'> = uniform(0);
  private readonly uWave: UniformNode<'float'> = uniform(10);
  private readonly uRibs: UniformNode<'float'> = uniform(0);

  /** `radius`: the ring's mean distance from the Sun. `size`: a collector's half-width. */
  constructor(radius: number, size: number) {
    const count = quality.level === 'high' ? 19000 : quality.level === 'medium' ? 9500 : 3400;
    // the ribs are sparse strings; the band's threads carry the crowd
    const perBand = Math.floor(count / (BAND + RIBS.length * 0.45)), perRib = Math.floor(perBand * 0.45);
    const n = perBand * BAND + perRib * RIBS.length;
    const orb = new Float32Array(n * 4), seed = new Float32Array(n * 4);
    const r = rng(5);
    let i = 0;
    for (let k = 0; k < BAND + RIBS.length; k++) {
      const rib = k >= BAND, per = rib ? perRib : perBand;
      // the band's planes fan out a few degrees either side of the ecliptic, each at its own distance
      const inc = rib ? RIBS[k - BAND] : (k % 2 ? 1 : -1) * 0.15 * Math.pow(k / BAND, 1.5);
      const node = r() * Math.PI * 2;
      const rad = radius * (rib ? 1.0 + (k - BAND) * 0.004 : 0.965 + 0.07 * r());
      const rank = k / BAND;
      for (let j = 0; j < per; j++, i++) {
        // mean longitude behind the Earth (0 = at the Earth, growing backwards round the ring)
        const lon = ((j + r() * 0.7) / per) * Math.PI * 2;
        const seg = Math.min(SEGS - 1, Math.floor((lon / (Math.PI * 2)) * SEGS));
        const along = (lon / (Math.PI * 2)) * SEGS - seg;
        // a segment fills as a wedge: its first thread end to end, then the next threads behind it; a rib's sails
        // come in any order once the ring is nearly whole (the +16 marks them)
        const order = rib ? r() : Math.min(0.985, along * 0.2 + Math.pow(rank, 0.8) * 0.78 + r() * 0.02);
        orb.set([rad * (1 + (r() - 0.5) * 0.004), inc, node, -lon - node], i * 4);
        seed.set([seg + (rib ? 16 : 0), order, r(), r()], i * 4);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const orbAttr = new THREE.InstancedBufferAttribute(orb, 4);
    const seedAttr = new THREE.InstancedBufferAttribute(seed, 4);
    g.setAttribute('aOrb', orbAttr);
    g.setAttribute('aSeed', seedAttr);
    g.instanceCount = n;

    const uFill = uniformArray(this.fill, 'float');
    const uSize = uniform(size);
    const vCol = varyingProperty('vec3', 'vSwarmCol');
    const vUv = varyingProperty('vec2', 'vSwarmUv');

    const m = new THREE.MeshBasicNodeMaterial({
      side: THREE.DoubleSide,
      fog: false,
    });

    m.vertexNode = Fn(() => {
      const aOrb = instancedBufferAttribute(orbAttr) as unknown as Node<'vec4'>;
      const aSeed = instancedBufferAttribute(seedAttr) as unknown as Node<'vec4'>;

      const rib = step(15.5, aSeed.x).toVar();
      const segIdx = int(clamp(aSeed.x.sub(rib.mul(16.0)).add(0.5), 0.0, SEGS - 1));
      const fillVal = uFill.element(segIdx) as unknown as Node<'float'>;
      const grow = mix(
        smoothstep(aSeed.y, aSeed.y.add(0.03), fillVal),
        smoothstep(aSeed.y, aSeed.y.add(0.03), this.uRibs).mul(step(0.5, fillVal)),
        rib,
      ).toVar();

      // where it is: along its circle, the circle tipped over, the tipped circle turned to its node
      const th = aOrb.w;
      const ci = cos(aOrb.y), si = sin(aOrb.y);
      const nd = aOrb.z.add(this.uLon), cn = cos(nd), sn = sin(nd);
      const px0 = cos(th), py0 = sin(th).mul(si), pz0 = sin(th).mul(ci);
      const pos = vec3(px0.mul(cn).sub(pz0.mul(sn)), py0, px0.mul(sn).add(pz0.mul(cn))).mul(aOrb.x).toVar();

      const toCam = cameraPosition.sub(pos);
      const dist = max(length(toCam), 1e-4).toVar();
      const V = toCam.div(dist).toVar();

      // it faces the Sun, tipped a little off true and slowly coning round: the glint comes and goes
      const S = normalize(pos).negate().toVar();
      const rawT1 = cross(S, vec3(0.0, 1.0, 0.0));
      const t1 = rawT1.div(max(length(rawT1), 1e-5)).toVar();
      const t2 = cross(S, t1);
      const psi = aSeed.z.mul(Math.PI * 2).add(this.uTime.mul(float(0.22).add(aSeed.w.mul(0.8)))).toVar();
      const cone = fract(aSeed.z.mul(7.13).add(aSeed.w.mul(3.7))).mul(0.55).add(0.1);
      const nSun = normalize(S.add(t1.mul(cos(psi)).add(t2.mul(sin(psi))).mul(cone)));

      // the ending's wave: until it passes (counted in radians round the ring from the Earth) a collector lies
      // feathered, flat in its orbit and edge-on to the Sun, dark; as it passes, it swings to the Sun and flares
      const lon = aOrb.w.add(aOrb.z);
      const away = abs(atan(sin(lon), cos(lon))).toVar();
      const lit = smoothstep(away.sub(0.02), away.add(0.1), this.uWave).toVar();
      const flash = exp(max(this.uWave.sub(away), 0.0).mul(-7.0)).mul(lit);
      const n = normalize(mix(vec3(0.0, 1.0, 0.0).add(t1.mul(aSeed.z.sub(0.5).mul(0.3))), nSun, lit)).toVar();
      const rawB1 = cross(n, t1);
      const b1 = rawB1.div(max(length(rawB1), 1e-5)).toVar();
      const b2 = cross(n, b1);

      // never smaller than a pixel or so (far off they'd shimmer), never in the lens's face
      const px = dist.mul(ribbonUniforms.uPx);
      const sz = max(uSize, px.mul(0.85)).toVar();
      const k = grow.mul(smoothstep(30.0, 70.0, dist)).mul(mix(float(0.7), float(1.0), lit)).toVar();
      const wp = pos.add(b1.mul(positionGeometry.x).add(b2.mul(positionGeometry.y)).mul(sz).mul(k));
      vUv.assign(positionGeometry.xy);

      const face = dot(n, V);
      const ndl = max(dot(n, S), 0.0).toVar();
      const spec = pow(max(dot(reflect(S.negate(), n), V), 0.0), 70.0);
      const front = vec3(1.0, 0.7, 0.28).mul(ndl.mul(0.5).add(0.2)).add(vec3(1.0, 0.88, 0.66).mul(spec).mul(11.0));
      // from behind, sunlight soaks through the film: brightest looking straight through it at the Sun
      const through = max(dot(V.negate(), S), 0.0).toVar();
      const back = mix(vec3(0.2, 0.035, 0.012), vec3(0.75, 0.24, 0.07), through.mul(through).mul(through))
        .mul(ndl.mul(0.45).add(0.55))
        .mul(aSeed.z.mul(0.45).add(0.55));
      const ratio = uSize.div(max(sz, 1e-5));
      const c0 = face.greaterThan(0.0).select(front, back).mul(min(float(1.0), ratio.mul(ratio).add(0.3)));
      const c1 = mix(vec3(0.02, 0.009, 0.005), c0, lit).add(vec3(1.0, 0.82, 0.5).mul(flash).mul(4.5)).toVar();
      // knocked dark by the storm: dead, with the odd spark
      const dead = step(aSeed.w, this.uDamage);
      const spark = vec3(0.5, 0.75, 1.0).mul(step(0.965, fract(this.uTime.mul(2.3).add(aSeed.z.mul(31.0))))).mul(3.0);
      vCol.assign(mix(c1, spark.add(c1.mul(0.06)), dead));

      const clip = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(wp, 1.0)));
      return k.greaterThan(0.001).select(clip, vec4(2.0, 2.0, 2.0, 1.0));
    })();

    // a six-sided sail with a darker frame
    const hexOf = () => {
      const a = abs(vUv);
      return max(a.x.mul(0.866).add(a.y.mul(0.5)), a.y);
    };
    m.maskNode = hexOf().lessThanEqual(0.94);
    m.colorNode = Fn(() => {
      const hex = hexOf();
      return vCol.mul(hex.greaterThan(0.8).select(float(0.55), float(1.0)));
    })();

    this.object = new THREE.Mesh(g, m);
    this.object.frustumCulled = false;
  }

  /**
   * `segments`: the sim's twelve arcs. `earthAngle`: where the Earth is on its orbit (the ring keeps station with it).
   * `wave`: the ending's ignition front in radians from the Earth (≥ π: all lit). `ribs` 0..1: how much of
   * the ribs the ending lets show yet.
   */
  update(time: number, segments: number[], earthAngle: number, damage: number, wave = 10, ribs = 1) {
    let sum = 0;
    for (let i = 0; i < SEGS; i++) sum += this.fill[i] = segments[i] ?? 0;
    // the ribs string themselves over the Sun as the last arcs of the ring close
    this.uRibs.value = THREE.MathUtils.smoothstep(sum / SEGS, 0.72, 1) * ribs;
    this.uTime.value = time;
    this.uLon.value = earthAngle - 0.09;
    this.uDamage.value = damage;
    this.uWave.value = wave;
  }
}
