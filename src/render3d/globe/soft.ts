/**
 * The globe's lines: cables, fiber, power links, shipping routes. Each is a crisp core whose last pixel fades
 * (without MSAA a fat line's edges are drawn all-or-nothing per pixel and crawl as the globe turns), a soft glow
 * beside it, and, on the ones that carry something, comets of light running along it. All in one draw per line.
 */
import * as THREE from 'three/webgpu';
import type { Node, NodeBuilder, UniformNode } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraProjectionMatrix,
  clamp,
  diffuseColor,
  Discard,
  exp,
  float,
  Fn,
  fract,
  fwidth,
  If,
  instancedBufferAttribute,
  length,
  materialLineWidth,
  max,
  mix,
  mod,
  modelViewMatrix,
  positionGeometry,
  screenDPR,
  smoothstep,
  uniform,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  viewport,
} from 'three/tsl';
import { Line2 } from 'three/addons/lines/webgpu/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { quality } from '../quality';
import { createSpriteField, pointSizeToSpriteScale } from '../tsl/sprites';

/** Seconds, for the light running along the lines: the globe ticks it once a frame. */
export const lineClock = uniform(0);
/** The view's size in CSS px, shared by every line (their widths are in those pixels): the globe sets it on resize. */
export const lineRes = uniform(new THREE.Vector2(1280, 720));

/** Lines, halos and markers are drawn after the clouds and the air (they're the map, not the planet). */
export const OVER_CLOUDS = 5;

export interface LineLook {
  color: THREE.ColorRepresentation;
  /** The core's width in CSS px. */
  width: number;
  opacity?: number;
  dashed?: boolean;
  dashSize?: number;
  gapSize?: number;
  /** How strong the glow beside the core is (0 = none; default a whisper). */
  glow?: number;
  /** Light running along it: world units between comets, units per second (negative runs it backwards). */
  pulse?: { gap: number; speed: number };
}

/** Shared varying for accumulated line distance (written in vertex stage, read in fragment stage). */
const vSoftLineDist = varyingProperty('float', 'vSoftLineDist');

/**
 * WebGPU/TSL wide-line material on `Line2NodeMaterial`: true normal-blended alpha over clouds/atmosphere
 * (avoiding `Line2NodeMaterial`'s `NoBlending` + `viewportOpaqueMipTexture` path), anti-aliased core + outer
 * glow halo, anti-aliased dash edges, and animated travelling comet pulses.
 */
export class SoftLineNodeMaterial extends THREE.Line2NodeMaterial {
  readonly softVec: UniformNode<'vec2'>;
  readonly pulseVec: UniformNode<'vec4'>;
  private hasDist: boolean;
  private hasGap: boolean;
  private softDashSize: number;
  private softGapSize: number;

  constructor(p: LineLook) {
    // the low detail level keeps the bare line (fewer pixels to blend)
    const glow = quality.level === 'low' ? 0 : p.glow ?? 0.28;
    const core = p.width + 0.9; // a pixel wider than asked: the outermost one fades, so the line looks as wide as before
    const halo = glow > 0 ? 2.2 + p.width * 0.9 : 0;
    const total = core + halo * 2;
    const hasDist = !!p.dashed || !!p.pulse;
    const dashSize = p.dashSize ?? 0.8;
    const gapSize = p.dashed ? p.gapSize ?? 0.6 : 0;

    super({
      color: new THREE.Color(p.color).getHex(),
      linewidth: total,
      transparent: true,
      opacity: p.opacity ?? 1,
      dashed: hasDist,
      dashSize,
      gapSize,
      worldUnits: false,
      depthWrite: false,
      fog: false,
    });

    // Override Line2NodeMaterial's defaults (NoBlending + alphaToCoverage=true) so lines alpha-blend
    // cleanly over clouds & atmosphere without 4× MSAA alphaToCoverage clipping soft glow halos.
    this.blending = THREE.NormalBlending;
    this.alphaToCoverage = false;
    this.fog = false;

    this.hasDist = hasDist;
    this.hasGap = gapSize > 0;
    this.softDashSize = dashSize;
    this.softGapSize = gapSize;
    this.softVec = uniform(new THREE.Vector2(core / total, glow));
    // gap, speed, a phase of its own (so neighbouring lines don't beat together), how far past white the head burns
    this.pulseVec = uniform(new THREE.Vector4(p.pulse?.gap ?? 0, p.pulse?.speed ?? 0, Math.random(), 1.8));
  }

  override customProgramCacheKey(): string {
    return `soft-line:${this.hasDist ? 1 : 0}:${this.hasGap ? 1 : 0}:${this.softDashSize}:${this.softGapSize}`;
  }

  override setupVertex(_builder: NodeBuilder): Node {
    const hasDist = this.hasDist;
    return Fn(() => {
      const instanceStart = attribute('instanceStart', 'vec3');
      const instanceEnd = attribute('instanceEnd', 'vec3');

      const start = vec4(modelViewMatrix.mul(vec4(instanceStart, 1.0))).toVar();
      const end = vec4(modelViewMatrix.mul(vec4(instanceEnd, 1.0))).toVar();

      const distStart = hasDist ? float(attribute('instanceDistanceStart', 'float')).toVar() : float(0.0).toVar();
      const distEnd = hasDist ? float(attribute('instanceDistanceEnd', 'float')).toVar() : float(0.0).toVar();

      const proj = cameraProjectionMatrix as unknown as {
        element(col: number): { element(row: number): Node<'float'> };
      };
      const perspective = proj.element(2).element(3).equal(-1);
      const p22 = proj.element(2).element(2);
      const p32 = proj.element(3).element(2);
      const nearEst = p22.greaterThan(0).select(p32.negate().div(p22.add(1)), p32.mul(-0.5).div(p22));

      If(perspective, () => {
        If(start.z.lessThan(0.0).and(end.z.greaterThan(0.0)), () => {
          const a = nearEst.sub(start.z).div(end.z.sub(start.z));
          end.assign(vec4(mix(start.xyz, end.xyz, a), end.w));
          if (hasDist) distEnd.assign(mix(distStart, distEnd, a));
        }).ElseIf(end.z.lessThan(0.0).and(start.z.greaterThanEqual(0.0)), () => {
          const a = nearEst.sub(end.z).div(start.z.sub(end.z));
          start.assign(vec4(mix(end.xyz, start.xyz, a), start.w));
          if (hasDist) distStart.assign(mix(distEnd, distStart, a));
        });
      });

      if (hasDist) {
        vSoftLineDist.assign(positionGeometry.y.lessThan(0.5).select(distStart, distEnd));
      }

      const aspect = viewport.z.div(max(viewport.w, 1.0));
      const clipStart = cameraProjectionMatrix.mul(start);
      const clipEnd = cameraProjectionMatrix.mul(end);
      const ndcStart = clipStart.xyz.div(clipStart.w);
      const ndcEnd = clipEnd.xyz.div(clipEnd.w);

      const segDir = ndcEnd.xy.sub(ndcStart.xy).toVar();
      segDir.x.mulAssign(aspect);
      const segLen = length(segDir);
      segDir.assign(segLen.greaterThan(1e-6).select(segDir.div(max(segLen, 1e-6)), vec2(1.0, 0.0)));

      const offset = vec2(segDir.y, segDir.x.negate()).toVar();
      segDir.x.divAssign(aspect);
      offset.x.divAssign(aspect);

      offset.assign(positionGeometry.x.lessThan(0.0).select(offset.negate(), offset));
      If(positionGeometry.y.lessThan(0.0), () => {
        offset.subAssign(segDir);
      }).ElseIf(positionGeometry.y.greaterThan(1.0), () => {
        offset.addAssign(segDir);
      });

      // materialLineWidth is in CSS px; viewport.w / screenDPR is viewport height in CSS px
      const cssH = max(viewport.w.div(max(screenDPR, 1e-4)), 1.0);
      offset.mulAssign(materialLineWidth.div(cssH));

      const clip = positionGeometry.y.lessThan(0.5).select(clipStart, clipEnd).toVar();
      offset.mulAssign(clip.w);
      clip.addAssign(vec4(offset, 0.0, 0.0));
      return clip;
    })();
  }

  override setupDiffuseColor(builder: NodeBuilder): void {
    // Run base NodeMaterial diffuse setup (materialColor + materialOpacity) without Line2NodeMaterial's
    // hard-discard alphaLine or viewportOpaqueMipTexture hack.
    THREE.NodeMaterial.prototype.setupDiffuseColor.call(this, builder);

    const vUv = uv();
    // Hoist all screen-space derivatives BEFORE discarding endcaps (WGSL uniformity requirement).
    const acrossW = max(fwidth(vUv.x), 1e-5).toVar();
    const dashW = this.hasDist ? max(fwidth(vSoftLineDist), 1e-5).toVar() : float(1e-5);

    // No round caps: consecutive globe segments are nearly straight and overlapping caps create bright beads.
    If(abs(vUv.y).greaterThan(1.0), () => {
      Discard();
    });

    if (this.hasDist) {
      if (this.hasGap) {
        const period = float(this.softDashSize + this.softGapSize);
        const dashM = mod(vSoftLineDist, period);
        const fadeEnd = clamp(float(this.softDashSize).sub(dashM).div(dashW).add(0.5), 0.0, 1.0);
        const fadeStart = clamp(dashM.div(dashW).add(0.5), 0.0, 1.0);
        diffuseColor.a.mulAssign(fadeEnd.mul(fadeStart));
      }
      // Comets of light: bright at the head, a tail fading behind it
      If(this.pulseVec.x.greaterThan(0.0), () => {
        const phRaw = fract(vSoftLineDist.sub(lineClock.mul(this.pulseVec.y)).div(max(this.pulseVec.x, 1e-4)).add(this.pulseVec.z));
        const ph = this.pulseVec.y.lessThan(0.0).select(phRaw.oneMinus(), phRaw);
        const behind = ph.oneMinus().mul(this.pulseVec.x);
        const comet = exp(behind.mul(-1.6))
          .mul(0.7)
          .add(exp(behind.mul(-0.4)).mul(0.3))
          .mul(clamp(behind.div(dashW), 0.0, 1.0));
        diffuseColor.rgb.assign(mix(diffuseColor.rgb, vec3(1.0), comet.mul(0.5)).mul(float(1.0).add(comet.mul(this.pulseVec.w))));
      });
    }

    // Sides: an anti-aliased core whose outermost pixel fades, and the glow beyond it
    const across = abs(vUv.x);
    const core = clamp(this.softVec.x.sub(across).div(acrossW).add(0.5), 0.0, 1.0);
    const halo = smoothstep(this.softVec.x.mul(0.6), 1.0, across).oneMinus();
    diffuseColor.a.mulAssign(max(core, halo.mul(halo).mul(this.softVec.y)));
  }
}

/** A screen-space line material: anti-aliased core and dash ends, a glow, optional running light. */
export function softLineMaterial(p: LineLook): SoftLineNodeMaterial {
  return new SoftLineNodeMaterial(p);
}

/** A soft line along points on the globe. */
export function softLine(pts: THREE.Vector3[], p: LineLook): Line2 {
  const g = new LineGeometry();
  g.setPositions(pts.flatMap((v) => [v.x, v.y, v.z]));
  const l = new Line2(g, softLineMaterial(p));
  if (p.dashed || p.pulse) l.computeLineDistances();
  l.renderOrder = OVER_CLOUDS;
  return l;
}

/** The 3D picture's pixels per CSS px (the globe sets it each frame): node dots keep their size on screen. */
export const linePixelRatio = uniform(1);

/**
 * The ends of the long power lines (HVDC links, the supergrid): a small ringed dot in the line's colour at each, a
 * converter station on the map. The routes run between regions, not sites: without them a line stopped in the
 * middle of a country, at nothing. One draw for a line's two ends; the same size on screen at any zoom.
 */
export function lineNodes(ends: THREE.Vector3[], colors: THREE.ColorRepresentation[], px = 9): THREE.Mesh {
  const n = ends.length;
  const positions = new Float32Array(ends.flatMap((v) => [v.x, v.y, v.z]));
  const colorData = new Float32Array(colors.flatMap((c) => new THREE.Color(c).toArray()));
  const colorAttr = new THREE.InstancedBufferAttribute(colorData, 3);
  const vC = varying(instancedBufferAttribute(colorAttr) as unknown as Node<'vec3'>, 'vNodeC');
  const sizePx = float(px).mul(linePixelRatio);

  const nodeColor = Fn(() => {
    const d = length(uv().sub(0.5)).mul(2.0);
    const w = float(2.0).div(max(sizePx, 1.0));
    const a = smoothstep(float(1.0).sub(w), 1.0, d).oneMinus();
    If(a.lessThan(0.01), () => {
      Discard();
    });
    // a dark heart in a bright ring
    const col = mix(vC.mul(0.12), vC.mul(1.25), smoothstep(0.38, float(0.38).add(w.mul(1.5)), d));
    return vec4(col, a);
  });

  const field = createSpriteField({
    count: n,
    positions,
    sizeAttenuation: false,
    scaleNode: pointSizeToSpriteScale(sizePx as unknown as Node<'float'>),
    colorNode: nodeColor() as unknown as Node<'vec4'>,
    opacityNode: float(1.0),
    depthWrite: false,
    fog: false,
  });
  field.geometry.setAttribute('aNodeColor', colorAttr);

  const mesh = field.mesh;
  mesh.frustumCulled = false;
  mesh.renderOrder = OVER_CLOUDS + 1;
  return mesh;
}
