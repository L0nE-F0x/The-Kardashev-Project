/**
 * The sky behind the space views: the Milky Way (a warped band with star clouds, dust lanes, a warm
 * core and a little nebular colour) and a few thousand stars by magnitude and temperature. It sits
 * at infinity (drawn from directions only, at the far plane), dim enough that the UI's text and the
 * scene's own lights always win.
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  acos,
  cameraProjectionMatrix,
  clamp,
  cubeTexture,
  exp,
  float,
  Fn,
  instancedBufferAttribute,
  length,
  max,
  mix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  screenSize,
  smoothstep,
  uniform,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { rng } from '../kit';
import { quality } from '../quality';
import { createInstancedQuadGeometry } from '../tsl/sprites';
import { fbm } from './glsl';

/** Star tints from hot to cool (most stars you can see are white to yellow). */
const TINTS: [number, number, number, number][] = [
  [0.68, 0.78, 1.0, 0.16], [0.86, 0.91, 1.0, 0.22], [1.0, 0.98, 0.94, 0.26], [1.0, 0.91, 0.72, 0.2], [1.0, 0.76, 0.52, 0.11], [1.0, 0.58, 0.42, 0.05],
];

/** The galaxy, painted from noise (costly: it is baked once into a CubeRenderTarget, see Backdrop.bake). */
function milkyWay(gain: number): THREE.MeshBasicNodeMaterial {
  const oct = 5;
  const uGain = uniform(gain);
  const vDir = varyingProperty('vec3', 'vMwDir');

  const mat = new THREE.MeshBasicNodeMaterial({
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  });

  mat.vertexNode = Fn(() => {
    vDir.assign(positionGeometry);
    // a direction, not a place: the camera's position never moves the sky
    const mv = modelViewMatrix.mul(vec4(positionGeometry, 0.0)).xyz;
    const clip = cameraProjectionMatrix.mul(vec4(mv, 1.0));
    return vec4(clip.xy, clip.w.mul(0.99999), clip.w);
  })();

  mat.colorNode = Fn(() => {
    // the galaxy's own frame: its plane is y = 0, its core lies along +x
    const d = normalize(vDir).toVar();
    const ang = acos(clamp(d.x, -1.0, 1.0)).div(0.8);
    const core = exp(ang.mul(ang).negate()).toVar();
    const w1 = fbm(d.mul(2.3).add(3.1), 3).sub(0.5).toVar();
    const y = d.y.add(w1.mul(0.17)).toVar();
    const width = mix(float(0.06), float(0.135), core).toVar();
    const y2 = y.mul(y);
    const w2 = width.mul(width);
    const band = exp(y2.negate().div(w2)).toVar();
    const wide = exp(y2.negate().div(w2.mul(7.0)));
    // star clouds along the band, dark dust lanes threading its middle
    const clouds = fbm(d.mul(vec3(7.0, 11.0, 7.0)).add(w1.mul(1.5)).add(9.0), oct).toVar();
    const lanes = fbm(d.mul(vec3(9.0, 26.0, 9.0)).add(w1.mul(3.0)).add(4.0), oct);
    const dust = smoothstep(0.47, 0.7, lanes).mul(exp(y2.negate().div(w2.mul(0.4)))).toVar();
    const I = band
      .mul(clouds.mul(clouds).mul(1.8).add(0.2))
      .mul(core.mul(1.5).add(0.42))
      .add(wide.mul(0.07).mul(core.add(0.5)))
      .mul(float(1.0).sub(dust.mul(0.86)));
    const col0 = mix(
      vec3(0.44, 0.55, 0.88),
      vec3(1.0, 0.79, 0.55),
      clamp(core.mul(1.15).add(clouds.sub(0.5).mul(0.35)), 0.0, 1.0),
    );
    const col = mix(col0, vec3(0.78, 0.36, 0.2), dust.mul(0.55));
    // nebulae: rose emission knots in the band, a cold teal haze off it
    const k1 = pow(max(fbm(d.mul(6.0).add(21.0), 3), 0.0), 5.0).mul(band).mul(9.0);
    const k2 = pow(max(fbm(d.mul(1.9).add(37.0), 3), 0.0), 3.0).mul(float(1.0).sub(band));
    const c = col
      .mul(I)
      .add(vec3(0.9, 0.2, 0.36).mul(k1).mul(0.4))
      .add(vec3(0.08, 0.3, 0.42).mul(k2).mul(0.42))
      .mul(uGain);
    // (never quite black: a deep blue floor reads as space, pure black as a missing picture)
    return c.add(vec3(0.0035, 0.0045, 0.011));
  })();

  return mat;
}

function stars(count: number, gain: number): { mesh: THREE.Mesh; uPx: UniformNode<'float'> } {
  const r = rng(4242);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), mag = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // two populations: the whole sky, and the crowd along the galactic plane (thicker towards the core)
    let x: number, y: number, z: number;
    if (r() < 0.5) {
      y = r() * 2 - 1;
      const a = r() * Math.PI * 2, k = Math.sqrt(1 - y * y);
      x = Math.cos(a) * k; z = Math.sin(a) * k;
    } else {
      const a = (r() - 0.5) * Math.PI * 2 * (r() < 0.5 ? 0.45 : 1);
      const lat = (r() + r() + r() - 1.5) * (0.16 + 0.14 * Math.exp(-a * a));
      x = Math.cos(a) * Math.cos(lat); y = Math.sin(lat); z = Math.sin(a) * Math.cos(lat);
    }
    pos.set([x, y, z], i * 3);
    // magnitudes: a handful of bright ones, a crowd of faint ones
    const m = Math.pow(r(), 7) * 0.9 + r() * 0.1;
    mag[i] = m;
    let pick = r(), t = TINTS[0];
    for (const c of TINTS) { t = c; if ((pick -= c[3]) <= 0) break; }
    // faint stars lose their colour to the eye
    const sat = 0.35 + 0.65 * m;
    col.set([1 + (t[0] - 1) * sat, 1 + (t[1] - 1) * sat, 1 + (t[2] - 1) * sat], i * 3);
  }

  const geo = createInstancedQuadGeometry(count);
  const dirAttr = new THREE.InstancedBufferAttribute(pos, 3);
  const colAttr = new THREE.InstancedBufferAttribute(col, 3);
  const magAttr = new THREE.InstancedBufferAttribute(mag, 1);
  geo.setAttribute('aDir', dirAttr);
  geo.setAttribute('aCol', colAttr);
  geo.setAttribute('aMag', magAttr);

  const uPx = uniform(1);
  const uGain = uniform(gain);
  const vUv = varyingProperty('vec2', 'vStarUv');
  const vCol = varyingProperty('vec3', 'vStarCol');
  const vSoft = varyingProperty('float', 'vStarSoft');

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  mat.vertexNode = Fn(() => {
    const dirNode = instancedBufferAttribute(dirAttr) as unknown as Node<'vec3'>;
    const colNode = instancedBufferAttribute(colAttr) as unknown as Node<'vec3'>;
    const magNode = instancedBufferAttribute(magAttr) as unknown as Node<'float'>;
    // a direction, not a place: camera translation never moves the stars
    const mv = modelViewMatrix.mul(vec4(dirNode, 0.0)).xyz;
    const clip = cameraProjectionMatrix.mul(vec4(mv, 1.0)).toVar();
    // bright stars are bigger discs with a soft skirt; faint ones a couple of pixels
    const s = magNode.mul(magNode).mul(5.0).add(1.7).toVar();
    const sizePx = s.mul(uPx);
    const ndcOff = positionGeometry.xy.mul(sizePx).mul(2.0).div(max(screenSize, vec2(1.0)));
    vUv.assign(uv());
    vSoft.assign(s);
    vCol.assign(colNode.mul(pow(max(magNode, 0.0), 1.7).mul(2.8).add(0.2)).mul(uGain));
    return clip.w.greaterThan(0.01).select(
      vec4(clip.xy.add(ndcOff.mul(clip.w)), clip.w.mul(0.99999), clip.w),
      vec4(2.0, 2.0, 2.0, 1.0),
    );
  })();

  mat.colorNode = Fn(() => {
    const d = length(vUv.sub(0.5)).mul(2.0).toVar();
    const a = exp(d.mul(d).negate().mul(float(14.0).div(vSoft).add(2.2)))
      .mul(float(1.0).sub(smoothstep(0.7, 1.0, d)));
    return vCol.mul(a);
  })();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, uPx };
}

/**
 * How the galaxy should lie for a view looking along `forward`: its band crossing a little above the middle of the
 * frame on a slope, its bright core off to the left along it.
 */
export function galaxyFor(forward: THREE.Vector3, slope = 0.45, lift = 0.1, core = 0.5) {
  const f = forward.clone().normalize(), r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(r, f);
  const through = f.clone().addScaledVector(u, lift).normalize();
  const pole = new THREE.Vector3().crossVectors(through, r.multiplyScalar(Math.cos(slope)).addScaledVector(u, Math.sin(slope))).normalize();
  const along = new THREE.Vector3().crossVectors(pole, through);
  const heart = through.multiplyScalar(Math.cos(core)).addScaledVector(along, -Math.sin(core));
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(heart, pole, new THREE.Vector3().crossVectors(heart, pole)));
}

export class Backdrop {
  readonly object = new THREE.Group();
  private readonly ball = new THREE.IcosahedronGeometry(1, 3);
  private readonly gain: number;
  private readonly uPx: UniformNode<'float'>;
  private painted = false;
  /** The galaxy as painted, once: every frame after the first only looks it up. */
  private sky = new THREE.CubeRenderTarget(quality.level === 'low' ? 256 : 512, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

  /** `lie`: how the galaxy lies across this view's sky (see `galaxyFor`). `gain`: 1 = the default brightness. */
  constructor(lie: THREE.Quaternion, gain = 1) {
    this.gain = gain;
    const vDir = varyingProperty('vec3', 'vSkyDir');
    const domeMat = new THREE.MeshBasicNodeMaterial({
      depthWrite: false,
      side: THREE.BackSide,
      fog: false,
    });
    domeMat.vertexNode = Fn(() => {
      vDir.assign(positionGeometry);
      const mv = modelViewMatrix.mul(vec4(positionGeometry, 0.0)).xyz;
      const clip = cameraProjectionMatrix.mul(vec4(mv, 1.0));
      return vec4(clip.xy, clip.w.mul(0.99999), clip.w);
    })();
    domeMat.colorNode = cubeTexture(this.sky.texture, vDir).rgb;

    const dome = new THREE.Mesh(this.ball, domeMat);
    dome.frustumCulled = false;
    dome.renderOrder = -1000;

    const count = quality.level === 'high' ? 7500 : quality.level === 'medium' ? 5000 : 3200;
    const st = stars(count, gain);
    this.uPx = st.uPx;
    this.object.add(dome, st.mesh);
    this.object.quaternion.copy(lie);
  }

  /**
   * Paint the procedural Milky Way once into the CubeRenderTarget. Must be called outside an active
   * render pass (e.g. from the scene's `update()` before `post.render()`). Safe to call every frame.
   */
  bake(renderer: THREE.WebGPURenderer) {
    if (this.painted) return;
    this.painted = true;
    const paint = milkyWay(0.062 * this.gain);
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(this.ball, paint));
    const shadowsEnabled = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    try {
      new THREE.CubeCamera(0.1, 10, this.sky).update(renderer, scene);
    } finally {
      renderer.shadowMap.enabled = shadowsEnabled;
      paint.dispose();
    }
  }

  /** Star discs are sized in screen pixels. */
  resize(pixelRatio: number) {
    this.uPx.value = pixelRatio;
  }

  /** Free the painted sky (the scene's own dispose frees the rest). */
  dispose() {
    this.sky.dispose();
  }
}
