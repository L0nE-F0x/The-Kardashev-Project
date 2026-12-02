/**
 * What the globe hangs in: stars (round, soft, steady while the camera turns), the Milky Way, the Sun itself with
 * its glare and a lens flare when it's in view, and the aurora's curtains round the magnetic poles.
 */
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  ceil,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  Discard,
  dot,
  exp,
  float,
  Fn,
  fwidth,
  If,
  instancedBufferAttribute,
  length,
  max,
  min,
  mix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  radians,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { rng } from '../kit';
import { createSpriteField, pointSizeToSpriteScale } from '../tsl/sprites';
import { R } from './earth';

/** The Milky Way's pole (a tilted great circle) and the direction of its bright centre. */
const GALAXY_POLE = new THREE.Vector3(0.35, 0.82, -0.45).normalize();
const GALAXY_CORE = new THREE.Vector3(0.8, -0.1, 0.44).projectOnPlane(GALAXY_POLE).normalize();

export type StarFieldMesh = THREE.Mesh & { readonly pixelRatio: { value: number } };

/**
 * The starfield: round, soft stars (a small Gaussian per star, the same brightness wherever it falls between
 * pixels), mostly faint, a few bright ones in the colours stars come in, thickening along the Milky Way.
 * `pixelRatio` keeps them the same size on screen whatever the 3D resolution.
 */
export function starField(count = 14000): StarFieldMesh {
  const r = rng(42);
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  // blue-white giants to red dwarfs, roughly as often as the eye meets them
  const tints: [number, number, number, number][] = [
    [0.7, 0.8, 1, 0.14],
    [0.86, 0.9, 1, 0.3],
    [1, 0.98, 0.95, 0.26],
    [1, 0.9, 0.72, 0.18],
    [1, 0.76, 0.52, 0.09],
    [1, 0.6, 0.42, 0.03],
  ];
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const u = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const k = Math.sqrt(1 - u * u);
    v.set(Math.cos(a) * k, u, Math.sin(a) * k);
    const band = Math.exp(-((v.dot(GALAXY_POLE) / 0.2) ** 2));
    // most stars are faint; over half the field is the band's own crowd of them, fainter still
    const crowd = i >= count * 0.42;
    const mag = Math.pow(r(), crowd ? 5 : 3.4);
    if (crowd && r() > band) continue;
    pos.push(v.x * 2500, v.y * 2500, v.z * 2500);
    let pick = r();
    let t = tints[0];
    for (const c of tints) {
      t = c;
      if ((pick -= c[3]) <= 0) break;
    }
    // the brightest few burn past white (bloom gives them a little halo)
    const b = 0.16 + mag * 0.9 + (mag > 0.9 ? (mag - 0.9) * 9 : 0);
    const wash = 0.45 + mag * 0.4; // faint stars show less of their colour
    col.push(b * (1 + (t[0] - 1) * wash), b * (1 + (t[1] - 1) * wash), b * (1 + (t[2] - 1) * wash));
    size.push(0.7 + mag * 1.0);
  }

  const n = size.length;
  const uPixelRatio = uniform(1);
  const sizeAttr = new THREE.InstancedBufferAttribute(new Float32Array(size), 1);
  const colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(col), 3);

  const aSize = instancedBufferAttribute(sizeAttr) as unknown as Node<'float'>;
  const aColor = instancedBufferAttribute(colorAttr) as unknown as Node<'vec3'>;
  // a sprite five sigmas wide; sigma = size × 0.6 CSS px, never under 0.65 device px (or it would alias)
  const sig = max(aSize.mul(0.6).mul(uPixelRatio), 0.65);
  const pointPx = ceil(sig.mul(5.0)).add(1.0);
  const vK = varying(pointPx.div(sig), 'vStarK');
  const vC = varying(aColor, 'vStarC');

  const starColor = Fn(() => {
    const q = uv().sub(0.5).mul(vK);
    const g = exp(dot(q, q).mul(-0.5));
    If(g.lessThan(0.01), () => {
      Discard();
    });
    return vC.mul(g);
  });

  const field = createSpriteField({
    count: n,
    positions: new Float32Array(pos),
    sizeAttenuation: false,
    scaleNode: pointSizeToSpriteScale(pointPx as unknown as Node<'float'>),
    colorNode: starColor() as unknown as Node<'vec3'>,
    opacityNode: float(1.0),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  field.geometry.setAttribute('aStarSize', sizeAttr);
  field.geometry.setAttribute('aStarColor', colorAttr);
  field.material.toneMapped = false;

  const mesh = field.mesh;
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return Object.assign(mesh, { pixelRatio: uPixelRatio }) as StarFieldMesh;
}

/**
 * The Milky Way: a dome whose equator is the galaxy's plane. A soft band of unresolved stars, brighter and warmer
 * towards the core, with dust lanes down its middle, all from the tiling detail noise (mipmapped: it can't shimmer).
 * The starfield crowds its own faint stars along the same band.
 */
export function milkyWay(detail: THREE.Texture) {
  const coreVec = GALAXY_CORE.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(GALAXY_POLE, new THREE.Vector3(0, 1, 0)));
  const uCore = vec3(coreVec.x, coreVec.y, coreVec.z);
  const tDetail = texture(detail);
  const vD = varying(positionGeometry, 'vMwD');
  const vUv = varying(uv(), 'vMwUv');

  const mwColor = Fn(() => {
    const d = normalize(vD);
    const toCore = pow(max(dot(d, uCore), 0.0), 2.0);
    const n1 = tDetail.sample(vUv.mul(vec2(5.0, 2.5)).add(0.13));
    const n2 = tDetail.sample(vUv.mul(vec2(16.0, 8.0)).add(0.61));
    // the band swells towards the core and wanders a little
    const y = d.y.add(n1.g.sub(0.5).mul(0.07));
    const w = mix(0.085, 0.2, toCore);
    const band = exp(y.mul(y).negate().div(w.mul(w)));
    const clouds = float(0.55).add(n1.r.mul(0.55)).add(n2.g.mul(0.35));
    // dust: dark lanes down the middle, torn by the finer noise
    const dust = smoothstep(0.42, 0.68, n1.b.mul(0.6).add(n2.r.mul(0.4))).mul(exp(y.mul(y).negate().div(w.mul(w).mul(0.2))));
    const c = mix(vec3(0.52, 0.62, 0.95), vec3(0.95, 0.84, 0.70), toCore.mul(0.8))
      .mul(band)
      .mul(clouds)
      .mul(float(0.014).add(toCore.mul(0.024)))
      .mul(float(1.0).sub(dust.mul(0.75)));
    // and a breath of colour over the whole sky, so space isn't flat black
    return c.add(vec3(0.0016, 0.002, 0.0042).mul(float(0.4).add(n1.a)));
  });

  const m = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    toneMapped: false,
  });
  m.colorNode = mwColor();
  m.opacityNode = float(1.0);

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), m);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), GALAXY_POLE);
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  return mesh;
}

/**
 * The Sun where it really stands: a disc too bright to look at, its glare, and (when it's in view) a restrained
 * lens flare: a streak through it and a few faint ghosts strung along the line through the middle of the picture.
 * The Earth hides the disc by depth; `update` works out how much of it has cleared the limb.
 */
export class Sun {
  readonly group = new THREE.Group();
  private glare: THREE.Mesh;
  private flare: THREE.Mesh | null = null;
  private glareK = uniform(1);
  private flareSun = uniform(new THREE.Vector2());
  private flareAspect = uniform(1);
  private flareK = uniform(0);
  private v = new THREE.Vector3();

  constructor(flare: boolean) {
    const glareVP = varying(positionGeometry.xy, 'vSunGlareP');
    const glareMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    glareMat.vertexNode = Fn(() => {
      const mv = modelViewMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0));
      return cameraProjectionMatrix.mul(vec4(mv.xy.add(positionGeometry.xy.mul(520.0)), mv.z, mv.w));
    })();
    glareMat.colorNode = Fn(() => {
      const r = length(glareVP);
      const fwR = fwidth(r);
      // the disc (anti-aliased), a tight corona, a wide soft glare
      const disc = smoothstep(0.0, 1.0, r.sub(0.021).div(max(fwR, 1e-5)).add(0.5)).oneMinus();
      const glareVal = exp(r.mul(-34.0))
        .mul(3.0)
        .add(exp(r.mul(-9.0)).mul(0.5))
        .add(float(0.035).div(float(1.0).add(r.mul(r).mul(90.0))));
      // four fine spikes, as a lens draws them
      const spikes = exp(abs(glareVP.y).mul(-110.0))
        .mul(exp(abs(glareVP.x).mul(-3.6)))
        .add(exp(abs(glareVP.x).mul(-110.0)).mul(exp(abs(glareVP.y).mul(-6.5))).mul(0.6));
      const c = vec3(1.0, 0.95, 0.86)
        .mul(disc)
        .mul(30.0)
        .add(vec3(1.0, 0.86, 0.66).mul(glareVal.add(spikes.mul(0.6))).mul(this.glareK));
      return c.mul(smoothstep(0.7, 1.0, r).oneMinus());
    })();
    glareMat.opacityNode = float(1.0);

    this.glare = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glareMat);
    this.glare.frustumCulled = false;
    this.glare.renderOrder = -1;
    this.group.add(this.glare);

    if (flare) {
      const flareVP = varying(positionGeometry.xy, 'vSunFlareP');
      const flareMat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        toneMapped: false,
      });
      flareMat.vertexNode = vec4(positionGeometry.xy, 0.0, 1.0);
      flareMat.colorNode = Fn(() => {
        const p = vec2(flareVP.x.mul(this.flareAspect), flareVP.y);
        const s = vec2(this.flareSun.x.mul(this.flareAspect), this.flareSun.y);
        // a soft disc of light at t along the line from the sun through the centre (t = 1: the sun itself)
        const ghost = (t: number, rad: number) => smoothstep(0.55, 1.0, length(p.sub(s.mul(t))).div(rad)).oneMinus();
        const c = vec3(0.45, 0.65, 1.0)
          .mul(exp(abs(p.y.sub(s.y)).mul(-80.0)))
          .mul(exp(abs(p.x.sub(s.x)).mul(-1.6)))
          .mul(0.1)
          .add(vec3(0.30, 0.55, 1.0).mul(ghost(0.42, 0.05)).mul(0.025))
          .add(vec3(1.0, 0.62, 0.30).mul(ghost(0.18, 0.028)).mul(0.035))
          .add(vec3(0.45, 1.0, 0.70).mul(ghost(-0.26, 0.085)).mul(0.014))
          .add(vec3(1.0, 0.50, 0.55).mul(ghost(-0.52, 0.045)).mul(0.022))
          .add(vec3(1.0, 0.85, 0.60).mul(ghost(-1.25, 0.14)).mul(0.012));
        return c.mul(this.flareK);
      })();
      flareMat.opacityNode = float(1.0);

      this.flare = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flareMat);
      this.flare.frustumCulled = false;
      this.flare.renderOrder = 50;
      this.group.add(this.flare);
    }
  }

  /** `sunDir`: unit vector to the sun (the Earth sits at the origin with radius R). */
  update(sunDir: THREE.Vector3, camera: THREE.PerspectiveCamera) {
    this.glare.position.copy(sunDir).multiplyScalar(2400);
    // how much of the disc clears the limb: the angle between the sun and the Earth's centre against the Earth's size
    const cam = camera.position;
    const far = cam.length();
    const toSun = Math.acos(THREE.MathUtils.clamp(-cam.dot(sunDir) / far, -1, 1));
    const limb = Math.asin(Math.min(1, R / far));
    const clear = THREE.MathUtils.smoothstep(toSun, limb - 0.004, limb + 0.02);
    this.glareK.value = 0.25 + 0.75 * clear;
    if (!this.flare) return;
    const s = this.v.copy(this.glare.position).project(camera);
    const inView = s.z < 1 ? THREE.MathUtils.smoothstep(1.25 - Math.max(Math.abs(s.x), Math.abs(s.y)), 0, 0.3) : 0;
    this.flareK.value = clear * inView;
    this.flare.visible = this.flareK.value > 0.003;
    this.flareSun.value.set(s.x, s.y);
    this.flareAspect.value = camera.aspect;
  }
}

/**
 * The aurora: curtains of light standing on the auroral ovals (round the magnetic poles, widest at midnight) over
 * a soft band of glow, shown where it's dark. One mesh (per pole two curtains and the band), placed in the vertex
 * shader so the ovals follow the sun round and their folds wander.
 */
export class Aurora {
  readonly mesh: THREE.Mesh;
  private uSunDir = uniform(new THREE.Vector3(1, 0, 0));
  private uTime = uniform(0);
  private uStrength = uniform(1);

  constructor(detail: THREE.Texture) {
    const SEG = 240;
    // ring: angle round the oval, 0..1 across the strip, north or south, kind (0, 1 = curtains; 2 = the glow band)
    const ring: number[] = [];
    const idx: number[] = [];
    for (let q = 0; q < 6; q++) {
      const base = ring.length / 4;
      for (let i = 0; i <= SEG; i++) {
        for (let j = 0; j < 2; j++) ring.push((i / SEG) * Math.PI * 2, j, q < 3 ? 1 : -1, q % 3);
      }
      for (let i = 0; i < SEG; i++) {
        const a = base + i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('ring', new THREE.Float32BufferAttribute(ring, 4));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((ring.length / 4) * 3), 3));
    g.setIndex(idx);

    const tDetail = texture(detail);
    const poleVec = geomagneticPole();
    const uPole = vec3(poleVec.x, poleVec.y, poleVec.z);
    const ringAttr = attribute('ring', 'vec4');

    // Shared vertex calculation returning vec4(at.xyz, k) so vertex texture sampling runs once per vertex
    const vertData = Fn(() => {
      const p = uPole.mul(ringAttr.z);
      // a frame round the pole: e1 points away from the sun (midnight on the oval)
      const e1Raw = this.uSunDir.sub(p.mul(dot(this.uSunDir, p))).negate();
      const e1Len = length(e1Raw);
      const e1 = e1Len.greaterThan(1e-3).select(e1Raw.div(max(e1Len, 1e-3)), normalize(cross(p, vec3(1.0, 0.0, 0.0))));
      const e2 = cross(p, e1);
      const a = ringAttr.x;
      const u = a.div(6.2832);
      const flat = step(1.5, ringAttr.w);
      const row = ringAttr.w.mul(0.31).add(ringAttr.z.mul(0.17));
      // the oval: further from the pole at midnight than at noon; each curtain wanders about it in slow folds
      const f1 = tDetail.sample(vec2(u.mul(3.0), row.add(this.uTime.mul(0.0016)))).level(float(3.0));
      const f2 = tDetail.sample(vec2(u.mul(9.0), row.add(0.4).sub(this.uTime.mul(0.003)))).level(float(3.0));
      const colatDeg = float(18.5)
        .add(cos(a).mul(4.0))
        .add(flat.oneMinus().mul(f1.r.sub(0.5).mul(9.0).add(f2.g.sub(0.5).mul(3.0)).add(ringAttr.w.mul(2.0))))
        .add(flat.mul(f1.r.sub(0.5).mul(5.0).add(ringAttr.y.sub(0.5).mul(10.0))));
      const colat = radians(colatDeg);
      const d = p.mul(cos(colat)).add(e1.mul(cos(a)).add(e2.mul(sin(a))).mul(sin(colat)));
      // bright round midnight, gone by noon, and only where the sky is dark
      const k0 = smoothstep(-0.35, 0.7, cos(a)).mul(smoothstep(-0.26, -0.06, dot(d, this.uSunDir)).oneMinus());
      const at = d.mul(R).mul(float(1.013).add(flat.oneMinus().mul(ringAttr.y).mul(0.036)));
      // seen from straight above, a curtain is edge-on: give way to the glow band under it
      const toCam = cameraPosition.sub(at);
      const toCamN = toCam.div(max(length(toCam), 1e-5));
      const above = smoothstep(0.55, 0.93, abs(dot(toCamN, d)));
      const k = k0.mul(mix(float(1.0).sub(above.mul(0.82)), float(1.0).add(above.mul(3.0)), flat));
      return vec4(at, k);
    })();

    // Centroid interpolation keeps sliver MSAA varyings inside the triangle (prevents extrapolation NaNs),
    // and fragment clamps below guard against any residual out-of-range values.
    const vUv = varying(vec3(ringAttr.x.div(6.2832), ringAttr.y, ringAttr.w), 'vAuroraUv').setInterpolation('perspective', 'centroid');
    const vK = varying(vertData.w, 'vAuroraK').setInterpolation('perspective', 'centroid');

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    mat.positionNode = vertData.xyz;
    mat.colorNode = Fn(() => {
      // Hoist derivatives before Discard() for WGSL uniformity
      const ux = dFdx(vUv.x).toVar();
      const uy = dFdy(vUv.x).toVar();
      const k = clamp(vK, 0.0, 10.0);
      If(k.lessThan(0.004), () => {
        Discard();
      });
      const yClamped = clamp(vUv.y, 0.0, 1.0);
      const busy = smoothstep(
        0.3,
        0.75,
        tDetail
          .sample(vec2(vUv.x.mul(5.0).sub(this.uTime.mul(0.004)), float(0.71).add(vUv.z.mul(0.2))))
          .grad(vec2(ux.mul(5.0), 0.0), vec2(uy.mul(5.0), 0.0)).g,
      );
      const c = vec3(0.0).toVar();
      If(vUv.z.greaterThan(1.5), () => {
        // the band of glow under the curtains, soft across
        const x = yClamped.sub(0.5).mul(2.0);
        c.assign(
          vec3(0.10, 0.85, 0.45)
            .mul(exp(x.mul(x).mul(-7.0)))
            .mul(float(1.0).sub(x.mul(x)))
            .mul(float(0.35).add(busy))
            .mul(0.04),
        );
      }).Else(() => {
        // rays: fine upright streaks of uneven strength, drifting along the curtain
        const r1 = tDetail
          .sample(vec2(vUv.x.mul(44.0).add(this.uTime.mul(0.011)), float(0.37).add(this.uTime.mul(0.002))))
          .grad(vec2(ux.mul(44.0), 0.0), vec2(uy.mul(44.0), 0.0)).r;
        const r2 = tDetail
          .sample(vec2(vUv.x.mul(150.0).sub(this.uTime.mul(0.02)), float(0.83)))
          .grad(vec2(ux.mul(150.0), 0.0), vec2(uy.mul(150.0), 0.0)).b;
        const rays = r1.mul(r2).mul(4.0);
        // a sharp lower edge, a long fade upward (taller where a ray burns); green below, violet at the top
        const oneMinusY = float(1.0).sub(yClamped);
        const up = smoothstep(0.0, 0.06, yClamped)
          .mul(exp(yClamped.negate().mul(float(5.2).sub(min(rays, 1.6).mul(2.0)))))
          .mul(oneMinusY)
          .mul(oneMinusY);
        c.assign(
          mix(vec3(0.14, 1.0, 0.42), vec3(0.55, 0.20, 0.90), smoothstep(0.2, 0.8, yClamped))
            .mul(float(0.12).add(rays.mul(rays).mul(0.9)))
            .mul(up)
            .mul(float(0.2).add(busy))
            .mul(0.4),
        );
      });
      return c.mul(k).mul(this.uStrength);
    })();
    mat.opacityNode = float(1.0);

    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  /** `strength`: 1 close in; the globe turns it down from far out, where the curtains pile up along the limb. */
  update(sunDir: THREE.Vector3, time: number, strength = 1) {
    this.uSunDir.value.copy(sunDir);
    this.uTime.value = time;
    this.uStrength.value = strength;
  }
}

/** The north geomagnetic pole (80.7°N 72.7°W) as dir() would give it; the south one is opposite. */
function geomagneticPole() {
  const phi = ((-72.7 + 180) * Math.PI) / 180;
  const th = ((90 - 80.7) * Math.PI) / 180;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th));
}
