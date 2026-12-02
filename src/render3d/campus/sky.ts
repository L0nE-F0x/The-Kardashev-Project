/**
 * A campus sky driven by the real sun at the site: a shader dome (a gradient that brightens toward the sun, the
 * sun and moon as discs, drifting clouds lit from the sun's side, stars and the Milky Way at night), and the light
 * that goes with it: a warm key against a cool sky fill, a blue hour, a moonlit night. Colours, exposure and the
 * haze follow the sun's altitude; the shadows its true direction (the camera looks north, so a southern site's
 * noon sun stands in front of you). Weather dims the sun and greys the sky.
 */
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  cameraProjectionMatrix,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  length,
  max,
  mix as tslMix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  screenDPR,
  sin,
  smoothstep,
  step,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { cloudUniforms, col, glowMats, mix, poolMats, rng } from '../kit';
import { quality } from '../quality';
import { atmo, createCampusFogNode } from '../atmosphere';
import { createSpriteField, pointSizeToSpriteScale } from '../tsl/sprites';
import { cachedEarthTextures, cloudMaterial, earthMaterial } from '../globe/earth';

type SunHandle = THREE.Material & {
  u?: { sunDir: { value: THREE.Vector3 } };
  uniforms?: { sunDir: { value: THREE.Vector3 } };
};
const sunDirOf = (m: THREE.Material) => ((m as SunHandle).u ?? (m as SunHandle).uniforms)!.sunDir.value;

interface Key {
  alt: number;
  /** The dome: the zenith, the horizon away from the sun (the haze's own colour), how bright the whole sky is. */
  top: string; hor: string; skyI: number;
  /** Light scattered round the sun: on the dome near it, and in the haze looking toward it. */
  glow: string; glowI: number;
  /** The key light (the sun; the moon once the sun is well down). */
  sun: string; sunI: number;
  /** The fill: sky from above, bounce from the ground. */
  hemiSky: string; hemiGround: string; hemiI: number;
  /** How thick the haze is, lamps and windows (0 by day), stars, and the camera's exposure. */
  haze: number; night: number; stars: number; exposure: number;
}
// by the sun's altitude in degrees. The fill stays cool while the key warms: that contrast is the golden hour.
const KEYS: Key[] = [
  { alt: -90, top: '#03050f', hor: '#0e1630', skyI: 1, glow: '#22306a', glowI: 0.5, sun: '#8fa8ff', sunI: 1.25, hemiSky: '#3a4ca8', hemiGround: '#1c2038', hemiI: 0.55, haze: 0.75, night: 1, stars: 1, exposure: 1.5 },
  { alt: -14, top: '#040714', hor: '#111a3a', skyI: 1, glow: '#22306a', glowI: 0.5, sun: '#8fa8ff', sunI: 1.25, hemiSky: '#3a4ca8', hemiGround: '#1c2038', hemiI: 0.55, haze: 0.75, night: 1, stars: 1, exposure: 1.5 },
  { alt: -8, top: '#0a1030', hor: '#23275a', skyI: 0.9, glow: '#6a3a6a', glowI: 0.5, sun: '#8fa8ff', sunI: 0.8, hemiSky: '#4a5cc0', hemiGround: '#24223c', hemiI: 0.74, haze: 0.85, night: 1, stars: 0.75, exposure: 1.7 },
  { alt: -4, top: '#18205c', hor: '#55487e', skyI: 0.6, glow: '#e0683e', glowI: 0.85, sun: '#ff8a5a', sunI: 0.04, hemiSky: '#8d98e0', hemiGround: '#4c3a52', hemiI: 1.25, haze: 1.0, night: 0.85, stars: 0.22, exposure: 2.15 },
  { alt: -1, top: '#2a418c', hor: '#8a7aa8', skyI: 0.55, glow: '#ff8440', glowI: 1.0, sun: '#ff7a3e', sunI: 0.9, hemiSky: '#929ade', hemiGround: '#6a4038', hemiI: 0.95, haze: 1.1, night: 0.5, stars: 0, exposure: 2.1 },
  { alt: 3, top: '#3a5cb0', hor: '#b8a6c0', skyI: 0.55, glow: '#ffa058', glowI: 0.85, sun: '#ff8f48', sunI: 2.5, hemiSky: '#8494dc', hemiGround: '#7a4e3c', hemiI: 0.74, haze: 1.15, night: 0.12, stars: 0, exposure: 2.1 },
  { alt: 10, top: '#3d6cc6', hor: '#d6ccd0', skyI: 0.72, glow: '#ffc88a', glowI: 0.6, sun: '#ffb46e', sunI: 3.3, hemiSky: '#90a6e6', hemiGround: '#8a6044', hemiI: 0.82, haze: 1.05, night: 0, stars: 0, exposure: 1.65 },
  { alt: 24, top: '#3878d4', hor: '#cfe2f0', skyI: 1.05, glow: '#fff0d6', glowI: 0.5, sun: '#ffe0b4', sunI: 3.5, hemiSky: '#a4c0ee', hemiGround: '#a07a54', hemiI: 0.95, haze: 0.9, night: 0, stars: 0, exposure: 1.15 },
  { alt: 50, top: '#2f76d8', hor: '#b9dcf6', skyI: 1.2, glow: '#ffffff', glowI: 0.35, sun: '#fff2de', sunI: 3.7, hemiSky: '#aecdf4', hemiGround: '#a8845c', hemiI: 0.95, haze: 0.78, night: 0, stars: 0, exposure: 1 },
  { alt: 90, top: '#2f76d8', hor: '#b9dcf6', skyI: 1.2, glow: '#ffffff', glowI: 0.35, sun: '#fff2de', sunI: 3.7, hemiSky: '#aecdf4', hemiGround: '#a8845c', hemiI: 0.95, haze: 0.78, night: 0, stars: 0, exposure: 1 },
];

const COLOURS = ['top', 'hor', 'glow', 'sun', 'hemiSky', 'hemiGround'] as const;
const NUMBERS = ['skyI', 'glowI', 'sunI', 'hemiI', 'haze', 'night', 'stars', 'exposure'] as const;
type Sample = Record<(typeof COLOURS)[number], THREE.Color> & Record<(typeof NUMBERS)[number], number>;

function sample(alt: number): Sample {
  let i = 0;
  while (i + 1 < KEYS.length && KEYS[i + 1].alt <= alt) i++;
  const a = KEYS[i], b = KEYS[Math.min(i + 1, KEYS.length - 1)];
  const f = b.alt > a.alt ? Math.min(1, Math.max(0, (alt - a.alt) / (b.alt - a.alt))) : 0;
  const t = f * f * (3 - 2 * f);
  const out = {} as Sample;
  for (const k of COLOURS) out[k] = mix(a[k], b[k], t);
  for (const k of NUMBERS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

export type Weather = 'clear' | 'cloudy' | 'rain' | 'snow' | 'dust';

function makeSkyUniforms() {
  return {
    top: uniform(new THREE.Color()),
    hor: uniform(new THREE.Color()),
    skyI: uniform(1),
    sunDir: uniform(new THREE.Vector3(0, 1, 0)),
    sunCol: uniform(new THREE.Color()),
    glowCol: uniform(new THREE.Color()),
    sunDisc: uniform(1),
    moonDir: uniform(new THREE.Vector3(0, 1, 0)),
    moonK: uniform(0),
    stars: uniform(0),
    starFloor: uniform(-0.05),
    time: uniform(0),
    aurora: uniform(0),
    // x: cover 0..1, y: opacity, z: how dark the bases are, w: drift
    cloud: uniform(new THREE.Vector4(0.4, 1, 0.5, 0.0016)),
    cloudLit: uniform(new THREE.Color()),
    cloudDark: uniform(new THREE.Color()),
  };
}
type SkyUniforms = ReturnType<typeof makeSkyUniforms>;

function hash3(pIn: Node<'vec3'>): Node<'float'> {
  const p = fract(pIn.mul(0.3183099).add(0.1)).mul(17.0);
  return fract(p.x.mul(p.y).mul(p.z).mul(p.x.add(p.y).add(p.z)));
}

/** Sample the shared tileable cloud noise at mip 0 (always WGSL-uniformity safe inside branches). */
function noise0(uv: Node<'vec2'>) {
  return cloudUniforms.uCloudTex.sample(uv).level(float(0));
}

function cloudN(uv: Node<'vec2'>): Node<'float'> {
  return noise0(uv).r.mul(0.56)
    .add(noise0(uv.mul(2.7).add(0.31)).r.mul(0.29))
    .add(noise0(uv.mul(6.3).add(0.67)).r.mul(0.15));
}

function createSkyDomeMaterial(u: SkyUniforms): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  // Pin dome safely inside the far plane for both WebGPU [0, 1] and WebGL2 [-1, 1] clip depth.
  const clip = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionGeometry, 1.0));
  mat.vertexNode = vec4(clip.xy, clip.w.mul(0.99999), clip.w);

  const vP = normalize(positionGeometry).toVarying('vSkyDir');

  mat.colorNode = Fn(() => {
    const d = normalize(vP);
    const y = d.y;
    const up = clamp(y, 0.0, 1.0);
    // the gradient: the horizon band is thin, the zenith colour comes quickly
    const gradT = float(1.0).sub(pow(max(float(1.0).sub(up), 0.0), 5.0));
    const c = tslMix(u.hor, u.top, gradT).toVar();
    const cs = max(dot(d, u.sunDir), 0.0);
    const low = float(1.0).sub(smoothstep(0.0, 0.55, up));
    // light scattered round the sun: a wide warm wash low down, a tight bright halo
    const scatter = pow(cs, 5.0).mul(0.42).mul(low)
      .add(pow(cs, 40.0).mul(0.5))
      .add(pow(cs, 400.0).mul(1.2));
    c.assign(c.mul(u.skyI).add(u.glowCol.mul(scatter)));

    const cover = float(0.0).toVar();
    If(y.greaterThan(0.0).and(u.cloud.y.greaterThan(0.0)), () => {
      // a flat layer seen from below, curved a little so it reaches the horizon gently
      const uv = d.xz.div(y.add(0.16)).mul(0.085)
        .add(vec2(u.time.mul(u.cloud.w), u.time.mul(u.cloud.w).mul(0.37)));
      const n = cloudN(uv);
      const edge = tslMix(0.66, 0.36, u.cloud.x);
      const cov = smoothstep(edge.sub(0.03), edge.add(0.1), n);
      // thicker toward the sun = in its own shade; thin edges catch the light
      const sunXZ = u.sunDir.xz;
      const sunXZLen = length(sunXZ);
      const toSun = sunXZLen.greaterThan(1e-4).select(sunXZ.div(max(sunXZLen, 1e-4)), vec2(1.0, 0.0)).mul(0.035);
      const shade = clamp(
        cloudN(uv.add(toSun)).sub(n).mul(5.0).add(0.5).add(n.sub(edge).mul(2.2).mul(u.cloud.z)),
        0.0,
        1.0,
      );
      const cc = tslMix(u.cloudLit, u.cloudDark, shade)
        .add(u.sunCol.mul(0.02).mul(pow(cs, 12.0)).mul(float(1.0).sub(shade)))
        .toVar();
      cover.assign(cov.mul(u.cloud.y).mul(smoothstep(0.0, 0.16, y)));
      // far clouds sink into the haze
      cc.assign(tslMix(u.hor.mul(u.skyI), cc, smoothstep(0.02, 0.3, y).mul(0.85).add(0.15)));
      c.assign(tslMix(c, cc, cover));
    });

    const clear = float(1.0).sub(cover);
    If(u.stars.greaterThan(0.01).and(y.greaterThan(u.starFloor)), () => {
      // stars: one in a few cells of a fine grid on the sphere, twinkling; a faint band of the Milky Way
      const p = d.mul(190.0);
      const ip = floor(p);
      const fp = fract(p).sub(0.5);
      const h = hash3(ip);
      const mag = pow(fract(h.mul(91.7)), 6.0);
      const tw = float(0.75).add(sin(u.time.mul(float(1.5).add(h.mul(3.0))).add(h.mul(40.0))).mul(0.25));
      const jitter = vec3(fract(h.mul(7.1)), fract(h.mul(13.3)), fract(h.mul(23.7))).sub(0.5).mul(0.5);
      const starDot = float(1.0).sub(smoothstep(0.0, 0.26, length(fp.add(jitter))));
      const star = step(0.9, h).mul(starDot).mul(float(0.25).add(mag.mul(2.6))).mul(tw);
      const tint = tslMix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.86, 0.7), fract(h.mul(57.0)));
      const axis = normalize(vec3(0.35, 0.5, -0.8));
      const ba = dot(d, axis).mul(3.4);
      const band = exp(ba.mul(ba).negate());
      const mw = band
        .mul(float(0.35).add(noise0(d.xz.mul(0.9).add(d.y.mul(0.5))).r.mul(0.65)))
        .mul(noise0(d.zy.mul(2.3).add(0.2)).r);
      const horizonFade = smoothstep(u.starFloor, u.starFloor.add(0.17), y);
      c.addAssign(tint.mul(star).add(vec3(0.42, 0.5, 0.78).mul(mw).mul(0.16)).mul(u.stars).mul(clear).mul(horizonFade));
    });

    If(u.aurora.greaterThan(0.01).and(y.greaterThan(0.02)).and(d.z.lessThan(0.4)), () => {
      // the northern lights: curtains whose hems wander along the northern sky; each is a row of fine rays, bright
      // at the hem and fading far up, green below and violet above
      const safeNegZ = abs(d.x).add(abs(d.z)).greaterThan(1e-7).select(d.z.negate(), float(1.0));
      const az = atan(d.x, safeNegZ);
      const acc = vec3(0.0).toVar();
      for (let i = 0; i < 3; i++) {
        const fi = i;
        const hemNoise = noise0(vec2(az.mul(0.19 + fi * 0.05).add(u.time.mul(0.004 - fi * 0.003)), 0.37 + fi * 0.21)).r;
        const hem = float(0.07 + fi * 0.075)
          .add(hemNoise.mul(0.05))
          .add(sin(az.mul(4.0 + fi * 2.0).add(u.time.mul(0.17)).add(fi * 2.1)).mul(0.02));
        const e = y.sub(hem);
        const r1 = noise0(vec2(az.mul(2.1 + fi * 0.9).add(fi * 0.37), u.time.mul(0.012))).r;
        const r2 = noise0(vec2(az.mul(6.3 + fi).add(0.5), u.time.mul(0.02).add(fi * 0.3))).g;
        const rays = pow(clamp(r1.mul(r2).mul(2.4), 0.0, 1.0), 2.6);
        const up2 = max(e, 0.0);
        const cur = smoothstep(-0.006, 0.002, e)
          .mul(exp(up2.mul(-34.0)).mul(0.22).add(rays.mul(exp(up2.mul(float(4.0).add(float(1.0).sub(rays).mul(10.0))).negate()))))
          .mul(1.0 - fi * 0.28);
        acc.addAssign(tslMix(vec3(0.14, 1.0, 0.48), vec3(0.62, 0.26, 1.0), smoothstep(0.03, 0.3, e)).mul(cur));
      }
      const northMask = float(1.0).sub(smoothstep(-0.25, 0.4, d.z));
      c.addAssign(acc.mul(u.aurora).mul(clear).mul(northMask).mul(0.3));
    });

    If(u.moonK.greaterThan(0.01), () => {
      const cm = dot(d, u.moonDir);
      const disc = smoothstep(0.99962, 0.99974, cm);
      // a hint of maria so it isn't a flat disc
      const mare = noise0(d.xy.sub(u.moonDir.xy).mul(9.0).add(0.5)).r;
      const cmPos = max(cm, 0.0);
      const moonBody = vec3(0.9, 0.93, 1.0).mul(disc).mul(float(2.1).add(mare.sub(0.5).mul(1.6)));
      const moonGlow = vec3(0.35, 0.45, 0.8).mul(pow(cmPos, 900.0).mul(0.5).add(pow(cmPos, 60.0).mul(0.07)));
      c.addAssign(moonBody.add(moonGlow).mul(u.moonK).mul(clear));
    });

    // the sun itself: far over 1, so it blooms
    c.addAssign(u.sunCol.mul(smoothstep(0.99986, 0.99993, cs)).mul(u.sunDisc).mul(clear));

    // under the horizon: the haze the far land fades into (the same sum as the fog's)
    // (not where the sky goes all the way round: off the Moon there is no far land)
    If(y.lessThan(0.0).and(u.starFloor.greaterThan(-1.0)), () => {
      const hazeMix = float(1.0).sub(smoothstep(-0.02, 0.0, y));
      const hazeCol = u.hor.mul(u.skyI).add(u.glowCol.mul(pow(cs, 5.0).mul(0.42)));
      c.assign(tslMix(c, hazeCol, hazeMix));
    });

    return c;
  })() as unknown as Node<'vec3'>;

  return mat;
}

export class CampusSky {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x886644, 1);
  /** Kept for callers that add to it; the clouds themselves are painted on the dome. */
  readonly clouds = new THREE.Group();
  private dome: THREE.Mesh;
  private uni: SkyUniforms = makeSkyUniforms();
  night = 0;
  /** What the camera should expose for (the scene hands it to the post look). */
  exposure = 1;
  private fog: THREE.Fog;

  /** 'earth' (the default), 'lunar' (the Moon), 'space' (the yards, the ring), 'habitat' (inside Aurora), 'asteroid'. */
  private readonly lunar: boolean;
  constructor(scene: THREE.Scene, private weather: Weather = 'clear', readonly mode: 'earth' | 'lunar' | 'space' | 'habitat' | 'asteroid' | boolean = 'earth', private extra: { place?: string; swarm?: number; habitats?: number; /** Northern (southern) lights on clear nights, 0..1. */ aurora?: number; /** Clouds that hold still (Reduce motion). */ still?: boolean } = {}) {
    if (mode === true) mode = 'lunar';
    if (mode === false) mode = 'earth';
    this.mode = mode;
    this.lunar = mode === 'lunar' || mode === 'space' || mode === 'asteroid';
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(3000, 48, 24),
      createSkyDomeMaterial(this.uni),
    );
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 2.2;
    scene.add(this.sun, this.sun.target, this.hemi);
    const cover = weather === 'clear' ? 0.42 : weather === 'dust' ? 0.2 : weather === 'cloudy' ? 0.78 : 1;
    this.uni.cloud.value.set(cover, this.lunar || mode === 'habitat' ? 0 : 1, weather === 'rain' || weather === 'snow' ? 1 : 0.55, extra.still ? 0 : 0.0016);
    this.fog = new THREE.Fog(0xffffff, 380, 1900);
    scene.fog = this.fog;
    scene.fogNode = createCampusFogNode(this.fog);
    if (this.lunar && mode !== 'asteroid') {
      // the Earth hangs in the black: low over the Moon's horizon, big beside the yards
      const big = mode === 'space' && extra.place !== 'ring';
      const er = big ? 260 : 70;
      const pos = new THREE.Vector3(big ? -500 : -900, big ? -330 : 260, -2200);
      const tex = cachedEarthTextures();
      if (tex) {
        // the real Earth (the globe's textures), lit from the side so its night half shows its cities
        const mat = earthMaterial(tex, 1440, 720);
        sunDirOf(mat).set(0.8, 0.25, 0.55).normalize();
        mat.fog = false;
        const earth = new THREE.Mesh(new THREE.SphereGeometry(er, 64, 32), mat);
        earth.position.copy(pos);
        earth.rotation.set(0.3, 2.2, 0);
        const cm = cloudMaterial(tex);
        sunDirOf(cm).copy(sunDirOf(mat));
        cm.fog = false;
        const clouds = new THREE.Mesh(new THREE.SphereGeometry(er * 1.01, 64, 32), cm);
        clouds.position.copy(pos);
        clouds.rotation.copy(earth.rotation);
        scene.add(earth, clouds);
      } else {
        const earth = new THREE.Mesh(new THREE.SphereGeometry(er, 48, 28), new THREE.MeshStandardMaterial({ color: 0x5f9ad8, roughness: 0.6, emissive: 0x16304f, emissiveIntensity: 0.4, fog: false }));
        earth.position.copy(pos);
        scene.add(earth);
      }
      if (mode === 'space') {
        const moon = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), new THREE.MeshStandardMaterial({ color: 0xbfb6ac, roughness: 1, fog: false }));
        moon.position.set(1100, -60, -2500);
        scene.add(moon);
      }
    }
    if (this.lunar && (extra.swarm ?? 0) > 0) {
      // the swarm glitters in a band round the sun
      const r2 = rng(17);
      const n = Math.round(200 + (extra.swarm ?? 0) * 160);
      const pts = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = (r2() - 0.5) * 2.4 + 0.4, y = Math.sin(a * 2) * 0.08 + (r2() - 0.5) * 0.05 + 0.25;
        pts[i * 3] = Math.sin(a) * 2700;
        pts[i * 3 + 1] = y * 2700;
        pts[i * 3 + 2] = -Math.cos(a) * 2700;
      }
      const swarm = createSpriteField({
        count: n,
        positions: pts,
        scaleNode: pointSizeToSpriteScale(screenDPR.mul(2.0)),
        sizeAttenuation: false,
        color: 0xfbd46e,
        opacity: 0.85,
        fog: false,
        depthWrite: false,
      });
      scene.add(swarm.mesh);
    }
  }

  /** Point the shadow box at the campus. */
  focus(center: THREE.Vector3, radius: number) {
    this.sun.target.position.copy(center);
    const sc = this.sun.shadow.camera;
    sc.left = -radius; sc.right = radius; sc.top = radius; sc.bottom = -radius; sc.near = 1; sc.far = 900;
    sc.updateProjectionMatrix();
  }

  /** `sunLocal`: unit vector to the sun in campus space (x east, y up, z south); `alt` in degrees. */
  update(dt: number, sunLocal: THREE.Vector3, alt: number) {
    const u = this.uni;
    u.time.value += dt;
    if (this.mode === 'habitat') return this.updateHabitat(dt);
    if (this.lunar) return this.updateLunar(dt, sunLocal);
    const k = sample(alt);
    const wet = this.weather === 'rain' || this.weather === 'snow';
    const grey = this.weather === 'cloudy' ? 0.35 : wet ? 0.7 : 0;
    const dust = this.weather === 'dust' ? 0.5 : 0;
    const day = 1 - k.night;
    // weather: the sky greys (less so at night, when it's dark either way), dust turns it ochre
    const g = (c: THREE.Color, to: string) => c.lerp(col(to), grey * (0.25 + 0.75 * day)).lerp(col('#c8a070'), dust * day);
    this.night = k.night;
    this.exposure = k.exposure;
    u.top.value.copy(g(k.top, day > 0.5 ? '#8a8e9c' : '#1c2030'));
    u.hor.value.copy(g(k.hor, day > 0.5 ? '#b4b4bc' : '#2a2e40'));
    u.skyI.value = k.skyI * (1 - grey * 0.2);
    u.glowCol.value.copy(k.glow).multiplyScalar(k.glowI * (1 - grey * 0.8));
    u.sunDir.value.copy(sunLocal);
    // the disc dims and reddens as it sinks; cloud cover hides it
    u.sunCol.value.copy(k.sun).multiplyScalar(5 + 22 * THREE.MathUtils.smoothstep(alt, 0, 16));
    u.sunDisc.value = Math.max(0, 1 - grey * 1.5);
    // the moon stands roughly opposite the sun at night
    const moon = sunLocal.clone().multiplyScalar(-1);
    // (kept high: a low moon would leave the land unlit half the night)
    moon.y = Math.max(0.75, moon.y);
    moon.normalize();
    u.moonDir.value.copy(moon);
    u.moonK.value = 1 - THREE.MathUtils.smoothstep(alt, -8, -3);
    u.stars.value = k.stars * (1 - grey);
    u.aurora.value = (this.extra.aurora ?? 0) * THREE.MathUtils.smoothstep(k.stars, 0.5, 1);
    // clouds: sunlit tops in the key's colour (the sunset's glow from below at twilight), bases in the sky's shade
    const dayAmt = THREE.MathUtils.smoothstep(alt, -3, 9);
    const dusk = Math.max(0, 1 - Math.abs(alt + 1) / 6);
    u.cloudLit.value.copy(k.sun).lerp(col('#ffffff'), 0.4).multiplyScalar(0.07 + 1.25 * dayAmt * (1 - grey * 0.45)).add(k.glow.clone().multiplyScalar(dusk * 0.75));
    u.cloudDark.value.copy(k.top).lerp(k.hor, 0.55).lerp(col('#8a8e9c'), 0.3 * day).multiplyScalar((0.55 + 0.4 * dayAmt) * (1 - (wet ? 0.4 : 0)));
    // the haze takes the horizon's colour, and the glow's looking toward the light
    this.fog.color.copy(u.hor.value).multiplyScalar(u.skyI.value);
    const useMoon = alt <= -4;
    atmo.uAtmoSun.value.copy(alt > -7 ? sunLocal : moon);
    atmo.uAtmoGlow.value.copy(u.glowCol.value);
    atmo.uAtmoSkyTop.value.copy(u.top.value).multiplyScalar(u.skyI.value);
    atmo.uAtmoSkyHor.value.copy(this.fog.color);
    atmo.uAtmoHaze.value.set(k.haze / (wet ? 330 : dust ? 420 : this.weather === 'cloudy' ? 600 : 760), 0.012, 0, 1);
    const lightDir = useMoon ? moon.clone() : sunLocal.clone();
    if (lightDir.y < 0.06) lightDir.y = 0.06;
    lightDir.normalize();
    this.sun.position.copy(this.sun.target.position).addScaledVector(lightDir, 500);
    this.sun.color.copy(k.sun);
    // under cloud the light is mostly the sky's: soft shadows, an even grey fill
    this.sun.intensity = k.sunI * Math.max(0.12, 1 - grey * 1.2) * (1 - dust * 0.3);
    this.hemi.color.copy(g(k.hemiSky, '#9a9aa6'));
    this.hemi.groundColor.copy(k.hemiGround);
    this.hemi.intensity = k.hemiI * (1 + grey * 1.1);
    atmo.uAtmoWet.value = this.weather === 'rain' ? 1 : this.weather === 'snow' ? 0.3 : 0;
    cloudUniforms.uCloudTime.value += dt;
    cloudUniforms.uCloudK.value = (this.weather === 'clear' ? 0.34 : 0.45) * (1 - k.night);
    this.lamps(Math.max(0, k.night - 0.2) * 1.25);
    for (const m of glowMats) {
      if (m.userData.manual) continue;
      m.emissiveIntensity = m.userData.nightOnly ? k.night * m.userData.nightOnly : m.userData.glowBase + k.night * 2.4;
    }
  }

  /** How strongly the lamp field lights the campus (0 by day). The pools themselves keep a steady strength. */
  private lamps(k: number) {
    atmo.uLampK.value.x = k * LAMP_GAIN;
    for (const m of poolMats) m.opacity = m.userData.strength;
  }

  /** Inside the habitat: soft daylight from the sun-line overhead, green bounce from the land all round. */
  private updateHabitat(dt: number) {
    const u = this.uni;
    this.night = 0;
    this.exposure = 1;
    u.top.value.set(0xc4e0f2);
    u.hor.value.set(0xd6eaf6);
    u.skyI.value = 1;
    u.glowCol.value.set(0x000000);
    u.sunDisc.value = 0;
    u.moonK.value = 0;
    u.stars.value = 0;
    // the air of a closed world: the far end stands a couple of kilometres off in blue
    this.fog.color.set(0x9fc2ea);
    atmo.uAtmoGlow.value.set(0x000000);
    atmo.uAtmoSkyTop.value.copy(u.top.value);
    atmo.uAtmoSkyHor.value.copy(u.hor.value);
    atmo.uAtmoHaze.value.set(1 / 2100, 0, 0, 0.78);
    atmo.uAtmoWet.value = 0;
    this.sun.position.copy(this.sun.target.position).add(new THREE.Vector3(60, 500, 80));
    this.sun.color.set(0xfff0d8);
    this.sun.intensity = 3.0;
    this.hemi.color.set(0xcfe8c8);
    this.hemi.groundColor.set(0x5a8a4a);
    this.hemi.intensity = 1.15;
    cloudUniforms.uCloudTime.value += dt;
    cloudUniforms.uCloudK.value = 0.18;
    this.lamps(0);
    for (const m of glowMats) {
      if (m.userData.manual) continue;
      m.emissiveIntensity = m.userData.nightOnly ? 0 : m.userData.glowBase;
    }
  }

  /** The Moon: a black sky full of stars, a hard white sun low over the rim, earthshine for fill. */
  private updateLunar(dt: number, sunLocal: THREE.Vector3) {
    const u = this.uni;
    this.night = 0.55;
    // (in open space there is no dark regolith to lift: at the Moon's exposure a front-lit station burnt out to white
    // and a back-lit one went black, so the camera stops down and the fill comes up)
    const open = this.mode === 'space';
    this.exposure = open ? 1.55 : 2.3;
    u.top.value.set(0x010103);
    u.hor.value.set(0x020205);
    u.skyI.value = 1;
    // no air: no wash of light round the sun, only its own glare
    u.glowCol.value.set(0xfff4e0).multiplyScalar(0.03);
    u.sunDir.value.copy(sunLocal);
    u.sunCol.value.set(0xfff8ee).multiplyScalar(40);
    u.sunDisc.value = 1;
    u.moonK.value = 0;
    u.stars.value = 1.25;
    // off the Moon the sky goes all the way round: an asteroid's horizon falls away below the level, the yards
    // have none (the stars stopped at the level line, so the sky over Eros was empty)
    u.starFloor.value = this.mode === 'lunar' ? -0.05 : -2;
    this.fog.color.set(0x020205);
    atmo.uAtmoGlow.value.set(0x000000);
    atmo.uAtmoSkyTop.value.set(0x000000);
    atmo.uAtmoSkyHor.value.set(0x000000);
    atmo.uAtmoHaze.value.set(0, 0, 0, 0);
    atmo.uAtmoWet.value = 0;
    this.sun.position.copy(this.sun.target.position).addScaledVector(sunLocal, 500);
    this.sun.color.set(0xfff8ee);
    this.sun.intensity = 3.6;
    // earthshine and the ground's own bounce are all that fill the shadows
    this.hemi.color.set(0x8a90a0);
    this.hemi.groundColor.set(0x3a3840);
    this.hemi.intensity = open ? 0.42 : 0.2;
    cloudUniforms.uCloudK.value = 0;
    this.lamps(0.55);
    for (const m of glowMats) {
      if (m.userData.manual) continue;
      m.emissiveIntensity = m.userData.nightOnly ? 0.6 * m.userData.nightOnly : m.userData.glowBase + 1.2;
    }
    void dt;
  }
}

/** Lamp-field units to light: tuned so a street lamp's pool reads on asphalt and doesn't burn out on concrete. */
const LAMP_GAIN = 9;
