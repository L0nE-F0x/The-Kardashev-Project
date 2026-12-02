/**
 * Lamps: running lights, strobes, beacons and lit windows on things that fly, all drawn in one call
 * as soft instanced sprites bright enough for the bloom to find. A lamp rides an object (its place is
 * given in that object's own space) and may blink.
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  clamp,
  exp,
  float,
  Fn,
  instancedBufferAttribute,
  length,
  max,
  min,
  modelViewMatrix,
  step,
  uniform,
  uv,
  varying,
  vec4,
} from 'three/tsl';
import { createSpriteField, pointSizeToSpriteScale, type SpriteField } from '../tsl/sprites';

interface Lamp { on: THREE.Object3D; at: THREE.Vector3; color: THREE.Color; size: number; period: number; duty: number; phase: number }

export class Lamps {
  readonly object: THREE.Mesh;
  private readonly field: SpriteField;
  private readonly pos: THREE.InstancedBufferAttribute;
  private readonly col: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly uScale: UniformNode<'float'>;
  private readonly uPx: UniformNode<'float'>;
  private items: Lamp[] = [];
  private v = new THREE.Vector3();

  constructor(readonly cap: number) {
    const posBuf = new Float32Array(cap * 3);
    const colBuf = new Float32Array(cap * 3);
    const sizeBuf = new Float32Array(cap);

    const uScale = uniform(1000);
    const uPx = uniform(1);
    this.uScale = uScale;
    this.uPx = uPx;

    const posAttr = new THREE.InstancedBufferAttribute(posBuf, 3).setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.InstancedBufferAttribute(colBuf, 3).setUsage(THREE.DynamicDrawUsage);
    const sizeAttr = new THREE.InstancedBufferAttribute(sizeBuf, 1).setUsage(THREE.DynamicDrawUsage);
    this.pos = posAttr;
    this.col = colAttr;
    this.size = sizeAttr;

    const posNode = instancedBufferAttribute(posAttr) as unknown as Node<'vec3'>;
    const colNode = instancedBufferAttribute(colAttr) as unknown as Node<'vec3'>;
    const sizeNode = instancedBufferAttribute(sizeAttr) as unknown as Node<'float'>;

    // a lamp's glow has a size in the world, but never shrinks below a couple of pixels (it dims instead)
    const mv = modelViewMatrix.mul(vec4(posNode, 1.0));
    const want = sizeNode.mul(uScale).div(max(mv.z.negate(), 0.01));
    const s = clamp(want, uPx.mul(2.5), uPx.mul(26.0));
    const vCol = varying(colNode.mul(min(float(1.0), want.mul(want).div(max(s.mul(s), 1e-4)).add(0.25))), 'vLampCol');

    this.field = createSpriteField({
      count: cap,
      sizeAttenuation: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      positionNode: posNode,
      scaleNode: pointSizeToSpriteScale(s),
      colorNode: Fn(() => {
        const d = length(uv().sub(0.5)).mul(2.0).toVar();
        const falloff = max(exp(d.mul(d).negate().mul(5.0)).sub(0.007), 0.0).mul(step(d, 1.0));
        return vCol.mul(falloff);
      })(),
      opacityNode: float(1.0),
    });

    this.field.geometry.setAttribute('aLampPos', posAttr);
    this.field.geometry.setAttribute('aLampCol', colAttr);
    this.field.geometry.setAttribute('aLampSize', sizeAttr);
    this.field.geometry.instanceCount = 0;

    this.object = this.field.mesh;
    this.object.frustumCulled = false;
    this.object.renderOrder = 6;
    this.object.visible = false;
  }

  clear() { this.items = []; }

  /**
   * A lamp on `on` at (x, y, z) in its space. `period` > 0 blinks: lit for `duty` of each period (a short
   * duty is a strobe), starting `phase` of the way through.
   */
  add(on: THREE.Object3D, x: number, y: number, z: number, color: THREE.Color, size: number, period = 0, duty = 1, phase = 0) {
    if (this.items.length < this.cap) this.items.push({ on, at: new THREE.Vector3(x, y, z), color, size, period, duty, phase });
  }

  /** Call after the things the lamps ride have been moved this frame. `heightPx`: the view's height in device pixels. */
  update(time: number, camera: THREE.PerspectiveCamera, heightPx: number, pixelRatio: number, gain = 1) {
    const seen = new Set<THREE.Object3D>();
    let n = 0;
    for (const l of this.items) {
      // (a lamp on something hidden is out)
      let shown = true;
      for (let o: THREE.Object3D | null = l.on; o; o = o.parent) if (!o.visible) { shown = false; break; }
      if (!shown) continue;
      if (!seen.has(l.on)) { seen.add(l.on); l.on.updateWorldMatrix(true, false); }
      const p = this.v.copy(l.at).applyMatrix4(l.on.matrixWorld);
      // a blink has a soft edge (filaments and capacitors take a moment)
      let k = gain;
      if (l.period > 0) {
        const u = (((time / l.period + l.phase) % 1) + 1) % 1;
        k *= Math.max(0, Math.min(1, Math.min(u, l.duty - u) * 14 / Math.max(0.02, l.duty) + 0.5)) * (u < l.duty ? 1 : 0);
      }
      this.pos.setXYZ(n, p.x, p.y, p.z);
      this.col.setXYZ(n, l.color.r * k, l.color.g * k, l.color.b * k);
      this.size.setX(n, l.size);
      n++;
    }
    this.field.geometry.instanceCount = n;
    this.object.visible = n > 0;
    this.pos.needsUpdate = this.col.needsUpdate = this.size.needsUpdate = true;
    this.uScale.value = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.uPx.value = pixelRatio;
  }
}
