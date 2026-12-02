/**
 * Weather that falls: rain as fine slanting streaks (moved on the GPU), snow drifting down, dust blowing along, in
 * a box that follows the camera's view of the campus. The sky (sky.ts) greys and fogs to match and wets the land.
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  attribute,
  clamp,
  float,
  floor,
  Fn,
  length,
  positionGeometry,
  positionView,
  screenSize,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import { rng } from '../kit';
import { createSpriteField, pointSizeToSpriteScale, type SpriteField } from '../tsl/sprites';
import type { Weather } from './sky';

/** Positive GLSL-style modulo `x - y * floor(x / y)` (always in `[0, y)` for `y > 0`, WGSL-safe). */
function posMod(x: Node<'float'>, period: number): Node<'float'> {
  return x.sub(floor(x.div(period)).mul(period));
}

export class Precip {
  readonly obj: THREE.Object3D;
  private pos: Float32Array;
  private vel: Float32Array;
  private n: number;
  private size = 110;
  private top = 70;
  private rainT: UniformNode<'float'> | null = null;
  private rainOpacity: UniformNode<'float'> | null = null;
  private sprites: SpriteField | null = null;

  constructor(readonly kind: Weather, seed = 1) {
    const r = rng(seed);
    if (kind === 'rain') {
      // each streak: two points at the same place; the shader lets it fall, wraps it in the box and draws the tail
      const n = 9000;
      const pos = new Float32Array(n * 6), tail = new Float32Array(n * 2), sd = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const x = (r() - 0.5) * this.size * 2, y = r() * this.top, z = (r() - 0.5) * this.size * 2, s = r();
        pos.set([x, y, z, x, y, z], i * 6);
        tail.set([0, 1], i * 2);
        sd.set([s, s], i * 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aTail', new THREE.BufferAttribute(tail, 1));
      g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));

      const aTail = attribute('aTail', 'float');
      const aSeed = attribute('aSeed', 'float');
      const uT = uniform(0);
      const uOpacity = uniform(0.3);
      this.rainT = uT;
      this.rainOpacity = uOpacity;

      const size = this.size;
      const top = this.top;
      const mat = new THREE.LineBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      mat.positionNode = Fn(() => {
        const fall = float(30.0).add(aSeed.mul(16.0));
        const len = float(0.9).add(aSeed.mul(1.1));
        const px = posMod(positionGeometry.x.add(uT.mul(4.5)).add(size), size * 2.0)
          .sub(size)
          .sub(aTail.mul(len).mul(0.15));
        const py = posMod(positionGeometry.y.sub(uT.mul(fall)), top)
          .add(aTail.mul(len));
        return vec3(px, py, positionGeometry.z);
      })() as unknown as Node<'vec3'>;
      // nearer streaks read stronger; far ones melt into the haze
      const vA = float(1.0).sub(aTail)
        .mul(float(0.35).add(aSeed.mul(0.65)))
        .mul(clamp(float(1.4).sub(positionView.z.negate().div(260.0)), 0.15, 1.0))
        .toVarying('vRainA');
      mat.colorNode = vec3(0.74, 0.8, 0.9);
      mat.opacityNode = vA.mul(uOpacity);

      this.n = n;
      this.pos = new Float32Array(0);
      this.vel = new Float32Array(0);
      this.obj = new THREE.LineSegments(g, mat);
      this.obj.frustumCulled = false;
      return;
    }
    this.n = kind === 'snow' ? 2200 : kind === 'dust' ? 1400 : 0;
    this.pos = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    if (this.n === 0) {
      this.obj = new THREE.Object3D();
      this.obj.visible = false;
      return;
    }
    for (let i = 0; i < this.n; i++) {
      const x = (r() - 0.5) * this.size * 2, y = r() * this.top, z = (r() - 0.5) * this.size * 2;
      const vy = kind === 'snow' ? -(2.2 + r() * 1.6) : (r() - 0.5) * 0.8;
      const vx = kind === 'dust' ? 9 + r() * 6 : 0.6;
      this.vel.set([vx, vy, kind === 'dust' ? (r() - 0.5) * 2 : 0], i * 3);
      this.pos.set([x, y, z], i * 3);
    }
    const worldSize = kind === 'snow' ? 0.35 : 0.5;
    this.sprites = createSpriteField({
      count: this.n,
      positions: this.pos,
      scaleNode: pointSizeToSpriteScale(screenSize.y.mul(0.5 * worldSize)),
      sizeAttenuation: true,
      color: kind === 'snow' ? 0xf4f7fb : 0xc9a878,
      opacity: kind === 'snow' ? 0.9 : 0.35,
      depthWrite: false,
      fog: true,
      maskNode: (u) => float(1.0).sub(smoothstep(0.32, 0.5, length(u.sub(0.5)))),
    });
    this.obj = this.sprites.mesh;
  }

  /** Keep the box over what the camera looks at; `night` dims it. */
  update(dt: number, centre: THREE.Vector3, night: number, t: number) {
    if (!this.n) return;
    this.obj.position.set(centre.x, 0, centre.z);
    if (this.kind === 'rain') {
      this.rainT!.value = t;
      this.rainOpacity!.value = 0.3 * (1 - night * 0.68);
      return;
    }
    const S = this.size;
    for (let i = 0; i < this.n; i++) {
      const o = i * 3;
      let x = this.pos[o], y = this.pos[o + 1], z = this.pos[o + 2];
      const vx = this.vel[i * 3], vy = this.vel[i * 3 + 1], vz = this.vel[i * 3 + 2];
      const sway = this.kind === 'snow' ? Math.sin(t * 1.3 + i) * 0.6 : 0;
      x += (vx + sway) * dt;
      y += vy * dt;
      z += vz * dt;
      if (y < 0) y += this.top;
      if (this.kind === 'dust' && (y > 12 || y < 0.2)) y = 0.5 + ((i * 7.31) % 1) * 10;
      if (x > S) x -= 2 * S;
      if (x < -S) x += 2 * S;
      if (z > S) z -= 2 * S;
      if (z < -S) z += 2 * S;
      this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    }
    if (this.sprites) {
      this.sprites.posAttr.needsUpdate = true;
      this.sprites.opacityUniform.value = (this.kind === 'snow' ? 0.9 : 0.35) * (1 - night * 0.55);
    }
  }
}
