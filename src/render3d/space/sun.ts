/**
 * The Sun as a living star: a boiling photosphere (granules, sunspot belts, a reddening limb), a
 * corona of streamers and fine rays, prominences looping off the limb, and the lens it is seen
 * through (glare, a starburst, a streak, ghosts across the frame). Everything is far brighter than
 * the planets on purpose: the post pipeline's bloom does the rest.
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  dot,
  exp,
  float,
  Fn,
  If,
  int,
  length,
  max,
  mix,
  modelNormalMatrix,
  modelViewMatrix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { rng } from '../kit';
import { cells, fbm, vnoise } from './glsl';

/** How far the corona's card reaches, in solar radii. */
const CORONA = 9;

/** A loop of glowing gas standing on the photosphere (unit sun radius): `span` radians foot to foot, `height` at its top. */
function prominenceGeometry(span: number, height: number, lean: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const s = i / 28, a = (s - 0.5) * span, r = 0.985 + height * Math.pow(Math.sin(Math.PI * s), 0.7);
    pts.push(new THREE.Vector3(Math.sin(a) * r, Math.cos(a) * r, Math.sin(Math.PI * s) * lean));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.018 + height * 0.09, 7, false);
}

/** The Sun standing in the scene (the solar-system view). */
export class Sun {
  readonly object = new THREE.Group();
  private ball: THREE.Mesh;
  private readonly uTime: UniformNode<'float'> = uniform(0);
  private readonly uStorm: UniformNode<'float'> = uniform(0);
  private readonly uSurfGain: UniformNode<'float'> = uniform(3.0);
  private readonly uCoronaGain: UniformNode<'float'> = uniform(0.6);
  private readonly uMorph: UniformNode<'float'> = uniform(0);
  private readonly uTint: UniformNode<'color'> = uniform(new THREE.Color(1, 1, 1));
  private readonly uLoopGain: UniformNode<'float'> = uniform(1);
  private loops: { mesh: THREE.Mesh; phase: number; rate: number }[] = [];

  constructor(readonly radius: number) {
    // ── Photosphere surface ──────────────────────────────────────────────────────
    const vSurfP = varying(positionGeometry, 'vSunP');
    const vSurfN = varying(modelNormalMatrix.mul(normalGeometry), 'vSunN');
    const vSurfV = varying(modelViewMatrix.mul(vec4(positionGeometry, 1.0)).xyz.negate(), 'vSunV');

    const surface = new THREE.MeshBasicNodeMaterial({ fog: false });
    surface.colorNode = Fn(() => {
      const p = normalize(vSurfP).toVar();
      const mu = clamp(dot(normalize(vSurfN), normalize(vSurfV)), 0.0, 1.0);
      // granulation: bright cells with dark lanes between them, at two scales, each boiling at its own pace
      const c1 = cells(p.mul(9.0), this.uTime.mul(0.3));
      const c2 = cells(p.mul(23.0).add(5.0), this.uTime.mul(0.7));
      const gran = smoothstep(0.0, 0.42, c1.y.sub(c1.x)).mul(0.6).add(smoothstep(0.0, 0.45, c2.y.sub(c2.x)).mul(0.4)).toVar();
      const mottle = fbm(p.mul(2.6).add(vec3(0.0, this.uTime.mul(0.012), 0.0)), 4);
      // sunspots in the two active belts (a dark heart, a paler skirt), bright faculae round them; more in a storm
      const belt = smoothstep(0.06, 0.2, abs(p.y)).mul(float(1.0).sub(smoothstep(0.42, 0.64, abs(p.y)))).toVar();
      const sn = vnoise(p.mul(4.2).add(vec3(this.uTime.mul(0.004).add(11.0), 3.0, 7.0)))
        .add(fbm(p.mul(14.0), 3).sub(0.5).mul(0.08))
        .toVar();
      const spot = smoothstep(float(0.79).sub(this.uStorm.mul(0.07)), 0.83, sn).mul(belt).toVar();
      const heart = smoothstep(0.83, 0.87, sn).mul(belt);
      const fac = smoothstep(0.62, 0.78, sn).mul(belt).mul(float(1.0).sub(spot)).mul(gran);
      const heat = gran
        .mul(0.5)
        .add(0.5)
        .mul(mottle.mul(0.5).add(0.74))
        .add(fac.mul(0.22))
        .mul(float(1.0).sub(spot.mul(0.45)).sub(heart.mul(0.4)));
      // limb darkening: the edge is dimmer and redder (we see cooler, higher gas there)
      const ld = pow(max(mu, 0.0), 0.6).mul(0.7).add(0.3);
      const t = heat.mul(ld).toVar();
      const c0 = mix(vec3(1.0, 0.33, 0.05), vec3(1.0, 0.7, 0.26), smoothstep(0.22, 0.62, t));
      return mix(c0, vec3(1.0, 0.95, 0.8), smoothstep(0.66, 1.1, t)).mul(t).mul(this.uSurfGain);
    })();
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), surface);

    // ── Corona billboard card ────────────────────────────────────────────────────
    const vCoronaUv = varyingProperty('vec2', 'vCoronaUv');
    const corona = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    // a card that always faces the camera, centred on the Sun (the near half of the ball hides its middle)
    corona.vertexNode = Fn(() => {
      vCoronaUv.assign(positionGeometry.xy);
      const mv0 = modelViewMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0));
      const scale0 = length((modelWorldMatrix as unknown as { element(col: number): Node<'vec4'> }).element(0).xyz);
      const mv = vec4(mv0.xy.add(positionGeometry.xy.mul(CORONA).mul(scale0)), mv0.z, mv0.w);
      return cameraProjectionMatrix.mul(mv);
    })();
    corona.maskNode = length(vCoronaUv).mul(CORONA).greaterThanEqual(0.9);
    corona.colorNode = Fn(() => {
      const uvLen = length(vCoronaUv).toVar();
      const r = max(uvLen.mul(CORONA), 0.9).toVar();
      const a = atan(vCoronaUv.y, uvLen.greaterThan(1e-6).select(vCoronaUv.x, float(1.0)));
      const ring = vec2(cos(a), sin(a)).toVar();
      // a few broad streamers that change as the view goes round, finer ones between, and thin rays
      const s1 = vnoise(vec3(ring.mul(1.5), this.uMorph.add(this.uTime.mul(0.012)))).toVar();
      const s2 = vnoise(vec3(ring.mul(4.5), this.uMorph.mul(1.7).sub(this.uTime.mul(0.02)).add(r.mul(0.12)))).toVar();
      const rays = vnoise(vec3(ring.mul(16.0), this.uTime.mul(0.05).add(r.mul(0.22)).add(this.uMorph.mul(3.0)))).toVar();
      const streamer = s1.mul(s1).mul(1.7).add(s2.mul(s2).mul(s2).mul(1.1));
      const h = max(r.sub(1.0), 0.0).toVar();
      // spicules: a restless fringe hugging the limb
      const fringe = exp(h.mul(-16.0)).mul(vnoise(vec3(ring.mul(42.0), this.uTime.mul(0.6))).mul(0.8).add(0.6)).toVar();
      const inner = exp(h.mul(-4.6)).mul(1.25);
      const outer = pow(r, -2.5).mul(float(0.3).add(streamer.mul(smoothstep(0.0, 1.3, h)).mul(1.25)).add(rays.mul(rays).mul(0.4)));
      const I = fringe
        .mul(1.6)
        .add(inner)
        .add(outer)
        .mul(this.uStorm.mul(0.9).add(1.0))
        .mul(float(1.0).sub(smoothstep(CORONA * 0.45, CORONA, r)));
      const c0 = mix(vec3(1.0, 0.84, 0.58), vec3(1.0, 0.55, 0.24), smoothstep(0.0, 3.2, h)).mul(this.uTint);
      const c = mix(c0, vec3(1.0, 0.36, 0.2).mul(this.uTint), fringe.mul(0.5));
      return c.mul(I).mul(this.uCoronaGain);
    })();
    const card = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), corona);
    card.frustumCulled = false;
    card.renderOrder = 2;

    // ── Prominence loops ─────────────────────────────────────────────────────────
    const vLoopUv = varying(uv(), 'vLoopUv');
    const vLoopN = varying(modelNormalMatrix.mul(normalGeometry), 'vLoopN');
    const vLoopV = varying(modelViewMatrix.mul(vec4(positionGeometry, 1.0)).xyz.negate(), 'vLoopV');

    const loopMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    loopMat.colorNode = Fn(() => {
      // a tube of thin gas: brightest through its middle, feet anchored and bright, knots drifting along it
      const core = pow(max(abs(dot(normalize(vLoopN), normalize(vLoopV))), 0.0), 1.4);
      const feet = pow(abs(vLoopUv.x.sub(0.5)).mul(2.0), 2.0).mul(0.55).add(0.45);
      const knots = sin(vLoopUv.x.mul(34.0).sub(this.uTime.mul(1.4)))
        .mul(sin(vLoopUv.x.mul(13.0).add(this.uTime.mul(0.6))))
        .mul(0.35)
        .add(0.65);
      return vec3(1.0, 0.3, 0.1).mul(core).mul(feet).mul(knots).mul(this.uLoopGain).mul(2.6);
    })();

    const r = rng(31);
    for (let i = 0; i < 7; i++) {
      const mesh = new THREE.Mesh(prominenceGeometry(0.16 + r() * 0.3, 0.07 + r() * r() * 0.3, (r() - 0.5) * 0.12), loopMat);
      // stood anywhere in the active belts, turned any way round
      const lat = (r() < 0.5 ? 1 : -1) * (0.15 + r() * 0.5), lon = r() * Math.PI * 2;
      mesh.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2 - lat, lon, 0, 'YXZ')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI));
      mesh.renderOrder = 3;
      this.ball.add(mesh);
      this.loops.push({ mesh, phase: r() * 6.28, rate: 0.12 + r() * 0.2 });
    }
    this.object.add(this.ball, card);
    this.object.scale.setScalar(radius);
  }

  /**
   * `storm` 0..1 (Solar Maximum): more spots, a fiercer corona, taller loops. `tint`: the light reaching the
   * viewer (the swarm reddens it where it stands in the way). `near` 0..1: how much of the frame the disc fills;
   * like an eye, the view stops down as it does, so the surface shows its grain instead of burning out.
   */
  update(dt: number, time: number, camera: THREE.Camera, storm = 0, tint?: THREE.Color, near = 0) {
    this.ball.rotation.y += dt * 0.025;
    this.uTime.value = time;
    this.uStorm.value = storm;
    this.uSurfGain.value = 3.4 - 2.1 * near;
    this.uCoronaGain.value = 0.6 - 0.25 * near;
    // the streamers are fixed in space: going round the Sun changes which ones stand out on the limb
    const c = camera.position;
    this.uMorph.value = Math.atan2(c.z, c.x) * 1.3 + Math.atan2(c.y, Math.hypot(c.x, c.z)) * 0.9;
    if (tint) this.uTint.value.copy(tint);
    for (const l of this.loops) l.mesh.scale.setScalar(1 + Math.sin(time * l.rate + l.phase) * 0.12 + storm * 0.45);
    this.uLoopGain.value = 1 + storm * 0.8;
  }
}

/**
 * How much of the Sun's disc a viewer sees past round bodies in the way (0..1), and how close its
 * light skims the first one's limb (1 = grazing: through an atmosphere it reddens).
 */
export function sunVisibility(eye: THREE.Vector3, sun: THREE.Vector3, sunRadius: number, bodies: { at: THREE.Vector3; r: number }[]) {
  const toSun = sun.clone().sub(eye), dSun = toSun.length();
  toSun.divideScalar(dSun);
  const angSun = Math.atan2(sunRadius, dSun);
  let vis = 1, graze = 0;
  for (const b of bodies) {
    const to = b.at.clone().sub(eye), d = to.length();
    if (d >= dSun || d <= b.r) continue;
    const sep = Math.acos(Math.max(-1, Math.min(1, to.dot(toSun) / d)));
    const clear = sep - Math.asin(b.r / d);
    const k = Math.max(0, Math.min(1, (clear + angSun) / (2 * angSun)));
    vis = Math.min(vis, k * k * (3 - 2 * k));
    graze = Math.max(graze, 1 - Math.max(0, Math.min(1, clear / (angSun * 6 + 0.02))));
  }
  return { vis, graze };
}

/** One flare element: where on the line from the Sun through the middle of the frame, how big, what shape. */
type Flare = [axis: number, size: number, shape: number, gain: number, r: number, g: number, b: number];
const FLARES: Flare[] = [
  [0, 0.22, 0, 0.22, 1.0, 0.86, 0.62],  // the glare round the disc
  [0, 1.7, 5, 0.03, 1.0, 0.72, 0.46],   // a wide veil
  [0, 0.66, 2, 0.26, 1.0, 0.9, 0.72],   // the starburst
  [0, 1.5, 1, 0.15, 1.0, 0.78, 0.52],   // the streak
  [0, 0.44, 4, 0.018, 1.0, 0.8, 0.6],   // a faint halo ring
  [0.38, 0.05, 3, 0.04, 0.35, 0.85, 0.75],
  [0.6, 0.1, 3, 0.026, 1.0, 0.62, 0.3],
  [0.94, 0.035, 3, 0.05, 0.8, 0.9, 1.0],
  [1.62, 0.08, 3, 0.022, 1.0, 0.75, 0.4],
  [2.0, 0.17, 3, 0.012, 0.5, 0.8, 0.9],
];

/** The lens the Sun is seen through: one mesh of screen-space cards, lit by where the Sun stands in the frame. */
export class SunFlare {
  readonly object: THREE.Mesh;
  private readonly uSun: UniformNode<'vec2'> = uniform(new THREE.Vector2());
  private readonly uAspect: UniformNode<'float'> = uniform(1);
  private readonly uGain: UniformNode<'float'> = uniform(0);
  private readonly uTint: UniformNode<'color'> = uniform(new THREE.Color(1, 1, 1));
  private readonly uSpin: UniformNode<'float'> = uniform(0);
  private ndc = new THREE.Vector3();

  constructor() {
    const n = FLARES.length;
    const pos = new Float32Array(n * 12), par = new Float32Array(n * 16), col = new Float32Array(n * 12), idx: number[] = [];
    FLARES.forEach((f, i) => {
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], k) => {
        pos.set([x, y, 0], (i * 4 + k) * 3);
        par.set([f[0], f[1], f[2], f[3]], (i * 4 + k) * 4);
        col.set([f[4], f[5], f[6]], (i * 4 + k) * 3);
      });
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPar', new THREE.BufferAttribute(par, 4));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);

    const vUv = varyingProperty('vec2', 'vFlareUv');
    const vCol = varyingProperty('vec3', 'vFlareCol');
    const vShape = varyingProperty('float', 'vFlareShape');

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    mat.vertexNode = Fn(() => {
      const aPar = attribute('aPar', 'vec4') as unknown as Node<'vec4'>;
      const aCol = attribute('color', 'vec3') as unknown as Node<'vec3'>;
      vUv.assign(positionGeometry.xy);
      vShape.assign(aPar.z);
      // ghosts sit along the line from the Sun through the middle of the frame, and only show when it's off-centre
      const ghost = step(0.01, aPar.x);
      vCol.assign(
        aCol
          .mul(mix(vec3(1.0), this.uTint, float(1.0).sub(ghost.mul(0.5))))
          .mul(aPar.w)
          .mul(this.uGain)
          .mul(mix(float(1.0), smoothstep(0.06, 0.5, length(this.uSun)), ghost)),
      );
      const c = this.uSun.mul(float(1.0).sub(aPar.x));
      const xy = c.add(positionGeometry.xy.mul(aPar.y).mul(vec2(float(1.0).div(max(this.uAspect, 1e-4)), float(1.0))));
      return vec4(xy, float(0.0), float(1.0));
    })();

    mat.colorNode = Fn(() => {
      const d = length(vUv).toVar();
      const I = float(0.0).toVar();
      const s = int(vShape.add(0.5)).toVar();
      If(s.equal(0), () => {
        const d2 = d.mul(d);
        I.assign(exp(d2.mul(-9.0)).add(float(0.22).div(d2.mul(60.0).add(1.0)).mul(float(1.0).sub(smoothstep(0.6, 1.0, d)))));
      })
        .ElseIf(s.equal(1), () => {
          const ax = abs(vUv.x);
          const ay = abs(vUv.y);
          I.assign(exp(ay.mul(-90.0)).mul(exp(ax.mul(-3.4))).add(exp(ay.mul(-22.0)).mul(exp(ax.mul(-9.0))).mul(0.3)));
        })
        .ElseIf(s.equal(2), () => {
          const a = atan(vUv.y, d.greaterThan(1e-6).select(vUv.x, float(1.0))).add(this.uSpin).toVar();
          const rays = pow(max(abs(cos(a.mul(3.0))), 0.0), 90.0)
            .add(pow(max(abs(cos(a.mul(7.0).add(0.6))), 0.0), 40.0).mul(0.22))
            .add(pow(max(abs(sin(a.mul(11.0))), 0.0), 24.0).mul(0.1));
          I.assign(rays.mul(exp(d.mul(-4.2))));
        })
        .ElseIf(s.equal(3), () => {
          I.assign(float(1.0).sub(smoothstep(0.9, 1.0, d)).mul(smoothstep(0.4, 1.0, d).mul(0.65).add(0.35)));
        })
        .ElseIf(s.equal(4), () => {
          const dm = d.sub(0.8);
          I.assign(exp(dm.mul(dm).negate().div(0.0049)));
        })
        .Else(() => {
          const fade = float(1.0).sub(smoothstep(0.0, 1.0, d));
          I.assign(fade.mul(fade));
        });
      return vCol.mul(I);
    })();

    this.object = new THREE.Mesh(g, mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = 1000;
  }

  /** `at`: where the Sun is in the world. `vis` 0..1: how much of it shows. `tint`: its colour from here. */
  update(camera: THREE.PerspectiveCamera, at: THREE.Vector3, vis: number, gain = 1, tint?: THREE.Color) {
    const p = this.ndc.copy(at).project(camera);
    // behind the camera, or far off the frame: no flare (it lingers a little past the edge, as a real lens does)
    const off = Math.max(Math.abs(p.x), Math.abs(p.y));
    const k = p.z > 1 || p.z < -1 ? 0 : 1 - Math.max(0, Math.min(1, (off - 1) / 0.45));
    this.uGain.value = vis * gain * k * k;
    this.uSun.value.set(p.x, p.y);
    this.uAspect.value = camera.aspect;
    // the starburst turns a little as the Sun crosses the frame
    this.uSpin.value = p.x * 0.35 + p.y * 0.2;
    if (tint) this.uTint.value.copy(tint);
    this.object.visible = this.uGain.value > 0.002;
  }
}
