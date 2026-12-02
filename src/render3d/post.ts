/**
 * The picture's look, per scene, built on Three.js `RenderPipeline` + TSL (WebGPU + WebGL2 fallback).
 *
 * One scene render (`pass()`, HDR + depth, optional MSAA) feeds everything:
 * - half-resolution GTAO (`ao` + `denoise`) from depth (High preset + `wantsAO` only);
 * - separable depth-of-field / tilt-shift blur + AO composite + bit-level `finite3` NaN guard;
 * - half-resolution 5-mip bloom (`BloomNode` with NaN-sanitized high-pass);
 * - film pass (luminance-clamped sharpen, exposure, Neutral or ACES Filmic tone curve, sRGB transfer,
 *   era grade, S-curve contrast, vignette, dithering grain, stage fade);
 * - FXAA on medium/low (when MSAA is off and `look.fxaa !== false`).
 */
import * as THREE from 'three/webgpu';
import type {
  Node,
  NodeBuilder,
  NodeFrame,
  PassNode,
  RTTNode,
  TextureNode,
  UniformNode,
} from 'three/webgpu';
import {
  abs,
  acesFilmicToneMapping,
  clamp,
  context,
  convertToTexture,
  dot,
  exp,
  float,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  luminance,
  max,
  min,
  mix,
  neutralToneMapping,
  pass,
  passTexture,
  perspectiveDepthToViewZ,
  screenCoordinate,
  select,
  sin,
  smoothstep,
  sRGBTransferOETF,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import GTAONode from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import BloomNode from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { quality } from './quality';
import { finite3, finite4, finiteFloat } from './tsl/math';

/** What a scene wants from the post pipeline (it may change these every frame). */
export interface Look {
  /** Ambient occlusion (campuses). */
  ao: boolean;
  /** Tilt-shift blur strength (0 = off): a sharp band across the screen. Scenes with `dof` don't use it. */
  tilt: number;
  /** Where the sharp band sits (0 = bottom of the screen, 1 = top). */
  focus: number;
  bloom: number;
  bloomThreshold: number;
  vignette: number;
  /**
   * FXAA when there's no MSAA (default on). A scene that anti-aliases its own edges can turn it off: FXAA's
   * per-frame edge guesses flicker on thin lines as the camera moves, and it softens fine texture.
   */
  fxaa?: boolean;
  /** The tone curve: 'neutral' (the default: colours as lit) or 'filmic' (ACES: deeper shadows, highlights roll off). */
  tone?: 'neutral' | 'filmic';
  /** Exposure before the tone curve (default 1). */
  exposure?: number;
  /**
   * Depth of field from the depth buffer: `focus` = the distance from the camera that's sharp (world units),
   * `range` = how far either side stays sharp, as a share of it, `max` = the most blur (pixels on a 1080p screen).
   */
  dof?: { focus: number; range: number; max: number };
  /** An S-curve on the finished picture (0 = none, the default). */
  contrast?: number;
  /** Sharpening of the finished picture (0 = none, the default). */
  sharpen?: number;
  /** Saturation on top of the era's own (1 = as is, the default). */
  saturation?: number;
}

export const defaultLook = (): Look => ({ ao: false, tilt: 0, focus: 0.45, bloom: 0.2, bloomThreshold: 1.4, vignette: 0.3 });

/**
 * The eras' grades (the pixel game re-tints its palette per era): Smog & Silicon a little grey and
 * hazy, Grid Rush neutral, Solarpunk Bloom lush and warm, Orbital Dawn clean and cool, Swarmlight gold.
 */
export const ERA_GRADES: { tint: [number, number, number]; sat: number; lift: number }[] = [
  { tint: [1.025, 1.0, 0.955], sat: 1.0, lift: 0.006 },
  { tint: [1, 1, 1], sat: 1.0, lift: 0 },
  { tint: [1.02, 1.03, 0.95], sat: 1.12, lift: 0 },
  { tint: [0.97, 1.0, 1.05], sat: 1.04, lift: 0 },
  { tint: [1.06, 1.01, 0.92], sat: 1.08, lift: 0.01 },
];

const _size = new THREE.Vector2();
const _quadMesh = new THREE.QuadMesh(new THREE.NodeMaterial());
let _rendererState: THREE.RendererUtils.RendererState | null = null;
const _lastPostFrameId = new WeakMap<THREE.WebGPURenderer, number>();

type RendererInternals = {
  _nodes?: { nodeFrame?: { frameId: number } };
  info?: { frame: number };
};

type NodeBuilderInternal = NodeBuilder & {
  getNodeProperties(node: Node): Record<string, unknown>;
  getSharedContext(): Record<string, unknown>;
};

/** 1x1 white placeholder texture so AO texture bindings are never null. */
const WHITE_1X1_TEX = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.userData.shared = true;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();

/**
 * Sample a `TextureNode` at mip level 0 without losing `uvNode`: Three 0.187's `PassTextureNode.clone()`
 * does not copy `uvNode`, so chaining `.sample(u).level(0)` on a `PassTextureNode` drops `u`.
 */
function sampleLevel0(tex: TextureNode, sampleUv: Node<'vec2'>): TextureNode {
  const s = tex.sample(sampleUv);
  s.levelNode = float(0);
  return s;
}

/**
 * GTAONode with two hardening additions:
 * 1. `enabled` gate so scenes with `look.ao === false` skip the AO pass at zero GPU cost.
 * 2. Bit-level `finiteFloat(..., 1.0)` guard on the AO fragment output because Three 0.187's
 *    `GTAONode` calls `acos(cosHorizons)` without clamping `cosHorizons` to `[-1, 1]`, which can
 *    emit NaN at grazing silhouettes and spread into dark blots through the denoiser.
 */
class GatedGTAONode extends GTAONode {
  enabled = true;

  constructor(depthNode: Node, camera: THREE.Camera) {
    // Runtime GTAONode explicitly supports `normalNode === null` (reconstructs normals via getNormalFromDepth);
    // `@types/three` omits `| null` on the parameter type.
    super(depthNode, null as unknown as Node, camera);
  }

  override setup(builder: NodeBuilder): Node | null | undefined {
    const properties = (builder as NodeBuilderInternal).getNodeProperties(this);
    properties.depthNode = this.depthNode;
    const out = super.setup(builder);
    const internal = this as unknown as {
      _ao?: () => Node;
      _material?: THREE.NodeMaterial;
    };
    if (internal._ao) {
      const rawAo = internal._ao;
      internal._ao = () => finiteFloat(rawAo() as unknown as Node<'float'>, 1.0);
      if (internal._material) {
        internal._material.fragmentNode = internal._ao();
        internal._material.needsUpdate = true;
      }
    }
    return out;
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    if (!this.enabled) return undefined;
    super.updateBefore(frame);
    return undefined;
  }
}

/**
 * BloomNode that:
 * 1. Short-circuits all 12 render passes when `strength <= 0.01` (zero cost when disabled).
 * 2. Uses a NaN/Inf-sanitized high-pass filter (`finite4`) so a single non-finite pixel never
 *    blooms into a flashing square across the 5 blur mips.
 */
class GatedBloomNode extends BloomNode {
  constructor(inputNode: Node<'vec4'>, strength: number, radius: number, threshold: number) {
    super(inputNode, strength, radius, threshold);
    this.highPassFn = Fn(
      ({ input, threshold: th, smoothWidth }: { input: Node<'vec4'>; threshold: UniformNode<'float'>; smoothWidth: UniformNode<'float'> }) => {
        const clean = finite4(input, vec4(0, 0, 0, 0));
        const v = luminance(clean.rgb);
        const alpha = smoothstep(th, th.add(smoothWidth), v);
        return mix(vec4(0), clean, alpha);
      },
    ) as unknown as BloomNode['highPassFn'];
  }

  override setup(builder: NodeBuilder): Node | null | undefined {
    const properties = (builder as NodeBuilderInternal).getNodeProperties(this);
    properties.inputNode = this.inputNode;
    return super.setup(builder);
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    if (this.strength.value <= 0.01) return undefined;
    super.updateBefore(frame);
    return undefined;
  }
}

/**
 * Separable 2-pass blur (horizontal, then vertical) matching legacy `BLUR_FS` 1:1:
 * - Depth-of-field from the scene's depth buffer (`perspectiveDepthToViewZ`), keeping the sky crisp
 *   (`z > far * 0.9`), with optional foreground edge guard on High (`TAPS = 6, GUARD = 1`) and fast
 *   4-tap blur below (`TAPS = 4, GUARD = 0`).
 * - Screen-space tilt-shift blur band when `dof` is off and `tilt > 0.01`.
 * - Composites denoised half-res ambient occlusion on the first pass (`aoK`).
 * - Sanitizes every color tap and AO read with bit-level `finite4`/`finiteFloat`.
 * - Bypasses both passes completely (zero GPU work) when neither AO nor blur is active.
 */
class SeparableBlurNode extends THREE.Node {
  // Public node references ensure NodeBuilder executes scenePass and aoTextureNode before this node.
  readonly sceneColorNode: TextureNode;
  readonly sceneDepthNode: TextureNode;
  readonly aoTextureNode: TextureNode;

  readonly uAoK: UniformNode<'float'> = uniform(0);
  readonly uDir: UniformNode<'vec2'> = uniform(new THREE.Vector2(1, 0));
  readonly uRes: UniformNode<'vec2'> = uniform(new THREE.Vector2(1, 1));
  readonly uClip: UniformNode<'vec2'> = uniform(new THREE.Vector2(1, 1000));
  readonly uDof: UniformNode<'vec4'> = uniform(new THREE.Vector4(0, 0, 0, 0));
  readonly uTilt: UniformNode<'vec2'> = uniform(new THREE.Vector2(0, 0.45));

  aoActive = false;
  blurry = false;

  private readonly taps: number;
  private readonly guard: boolean;
  private readonly rtA: THREE.RenderTarget;
  private readonly rtB: THREE.RenderTarget;
  private readonly tColor: TextureNode;
  private readonly _material: THREE.NodeMaterial;
  private readonly _outputTextureNode: TextureNode;

  constructor(sceneColorNode: TextureNode, sceneDepthNode: TextureNode, aoTextureNode: TextureNode, highQuality: boolean) {
    super('vec4');
    this.sceneColorNode = sceneColorNode;
    this.sceneDepthNode = sceneDepthNode;
    this.aoTextureNode = aoTextureNode;
    this.taps = highQuality ? 6 : 4;
    this.guard = highQuality;
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;

    const hdr = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: false,
    };
    this.rtA = new THREE.RenderTarget(1, 1, hdr);
    this.rtA.texture.name = 'Post.BlurA';
    this.rtB = new THREE.RenderTarget(1, 1, hdr);
    this.rtB.texture.name = 'Post.BlurB';

    // Seed tColor with a valid non-null HalfFloat texture (sceneColorNode.value is null until setup()).
    this.tColor = texture(this.rtA.texture);
    this._material = new THREE.NodeMaterial();
    this._material.name = 'Post.SeparableBlur';
    this._material.depthTest = false;
    this._material.depthWrite = false;

    this._outputTextureNode = passTexture(this as unknown as PassNode, this.rtA.texture);
  }

  getTextureNode(): TextureNode {
    return this._outputTextureNode;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.rtA.setSize(w, h);
    this.rtB.setSize(w, h);
    this.uRes.value.set(w, h);
  }

  override setup(builder: NodeBuilder): Node {
    const uvNode = uv();
    const { tColor, sceneDepthNode, aoTextureNode, uAoK, uDir, uRes, uClip, uDof, uTilt, taps, guard } = this;

    const tap = (sampleUv: Node<'vec2'>): Node<'vec4'> =>
      finite4(sampleLevel0(tColor, sampleUv) as unknown as Node<'vec4'>);

    const viewDist = (sampleUv: Node<'vec2'>): Node<'float'> => {
      const d = sceneDepthNode.sample(sampleUv).r;
      return perspectiveDepthToViewZ(d, uClip.x, uClip.y).negate();
    };

    const coc = (z: Node<'float'>): Node<'float'> =>
      z.greaterThan(uClip.y.mul(0.9)).select(
        float(0.0),
        smoothstep(1.0, 3.4, abs(z.sub(uDof.x)).mul(uDof.y)).mul(uDof.z),
      );

    const invTaps = 1 / taps;
    const gaussDenom = taps * taps * 0.25;

    const blurFn = Fn(() => {
      const c = tap(uvNode).toVar();

      If(uDof.w.greaterThan(0.5), () => {
        const z0 = viewDist(uvNode).toConst();
        const r0 = coc(z0).toConst();
        If(r0.greaterThan(0.4), () => {
          const sum = c.rgb.toVar();
          const ws = float(1.0).toVar();
          const safeR0 = max(r0, 1e-4);

          Loop({ start: int(1), end: int(taps), type: 'int', condition: '<=' }, ({ i }) => {
            const fi = float(i);
            const w0 = exp(fi.mul(fi).negate().div(gaussDenom)).toConst();
            const stepOffset = uDir.mul(fi.mul(r0).mul(invTaps)).div(uRes).toConst();

            // +side
            const uvPos = uvNode.add(stepOffset);
            let wPos: Node<'float'> = w0;
            if (guard) {
              const zs = viewDist(uvPos);
              wPos = w0.mul(zs.lessThan(z0).select(clamp(coc(zs).div(safeR0), 0.0, 1.0), float(1.0)));
            }
            sum.addAssign(tap(uvPos).rgb.mul(wPos));
            ws.addAssign(wPos);

            // -side
            const uvNeg = uvNode.sub(stepOffset);
            let wNeg: Node<'float'> = w0;
            if (guard) {
              const zs = viewDist(uvNeg);
              wNeg = w0.mul(zs.lessThan(z0).select(clamp(coc(zs).div(safeR0), 0.0, 1.0), float(1.0)));
            }
            sum.addAssign(tap(uvNeg).rgb.mul(wNeg));
            ws.addAssign(wNeg);
          });

          c.rgb.assign(sum.div(ws));
        });
      }).ElseIf(uTilt.x.greaterThan(0.01), () => {
        const k = smoothstep(0.16, 0.56, abs(uvNode.y.sub(uTilt.y))).mul(uTilt.x).toConst();
        If(k.greaterThan(0.01), () => {
          const sum = vec4(0.0).toVar();
          const ws = float(0.0).toVar();
          Loop({ start: int(-6), end: int(6), type: 'int', condition: '<=' }, ({ i }) => {
            const fi = float(i);
            const w = exp(fi.mul(fi).negate().div(16.0));
            const sampleUv = uvNode.add(uDir.mul(fi).mul(k).div(uRes));
            sum.addAssign(tap(sampleUv).mul(w));
            ws.addAssign(w);
          });
          c.assign(sum.div(ws));
        });
      });

      If(uAoK.greaterThan(0.0), () => {
        const ao = finiteFloat(sampleLevel0(aoTextureNode, uvNode).r, 1.0);
        c.rgb.mulAssign(mix(1.0, ao, uAoK));
      });

      return c;
    });

    // Register sceneColorNode and aoTextureNode as node properties so RenderPipeline's NodeBuilder
    // initializes sceneColorNode.value and schedules scenePass (and aoDenoisedRTT) in updateBeforeNodes
    // BEFORE SeparableBlurNode.updateBefore — even when Frame 1 takes the bypass fast path.
    const nb = builder as NodeBuilderInternal;
    const properties = nb.getNodeProperties(this);
    properties.sceneColorNode = this.sceneColorNode;
    properties.aoTextureNode = this.aoTextureNode;

    const sharedCtx = nb.getSharedContext();
    this._material.contextNode = context(sharedCtx);
    this._material.fragmentNode = blurFn();
    this._material.needsUpdate = true;

    return this._outputTextureNode;
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    const renderer = frame.renderer!;
    const size = renderer.getDrawingBufferSize(_size);
    this.setSize(size.width, size.height);

    if (!this.aoActive && !this.blurry) {
      this._outputTextureNode.value = this.sceneColorNode.value;
      return undefined;
    }

    _rendererState = THREE.RendererUtils.resetRendererState(
      renderer,
      _rendererState ?? THREE.RendererUtils.saveRendererState(renderer),
    );
    _quadMesh.material = this._material;

    // Horizontal pass (+ AO composite when active)
    this.tColor.value = this.sceneColorNode.value;
    this.uAoK.value = this.aoActive ? 0.85 : 0;
    this.uDir.value.set(1, 0);
    renderer.setRenderTarget(this.rtA);
    _quadMesh.name = 'Post.BlurH';
    _quadMesh.render(renderer);

    if (this.blurry) {
      // Vertical pass (AO already applied)
      this.tColor.value = this.rtA.texture;
      this.uAoK.value = 0;
      this.uDir.value.set(0, 1);
      renderer.setRenderTarget(this.rtB);
      _quadMesh.name = 'Post.BlurV';
      _quadMesh.render(renderer);
      this._outputTextureNode.value = this.rtB.texture;
    } else {
      this._outputTextureNode.value = this.rtA.texture;
    }

    THREE.RendererUtils.restoreRendererState(renderer, _rendererState);
    return undefined;
  }

  override dispose(): void {
    super.dispose();
    this.rtA.dispose();
    this.rtB.dispose();
    this._material.dispose();
  }
}

export class Post {
  private readonly pipeline: THREE.RenderPipeline;
  private readonly scenePass: PassNode;
  private readonly aoNode: GatedGTAONode | null = null;
  private readonly aoDenoiseNode: Node | null = null;
  private readonly aoDenoisedRTT: RTTNode | null = null;
  private readonly blurNode: SeparableBlurNode;
  private readonly bloomNode: GatedBloomNode;
  private readonly filmNode: Node<'vec4'>;
  private readonly filmRTT: RTTNode | null = null;
  private readonly fxaaNode: Node | null = null;
  private usingFxaa = false;

  // Film pass uniforms
  private readonly uRes = uniform(new THREE.Vector2(1, 1));
  private readonly uExposure = uniform(1);
  private readonly uTone = uniform(0);
  private readonly uSharpen = uniform(0);
  private readonly uContrast = uniform(0);
  private readonly uVignette = uniform(0.3);
  private readonly uFade = uniform(0);
  private readonly uFadeColor = uniform(new THREE.Color(0x05050c));
  private readonly uTint = uniform(new THREE.Vector3(1, 1, 1));
  private readonly uSat = uniform(1);
  private readonly uLift = uniform(0);

  constructor(
    private renderer: THREE.WebGPURenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    aoEnabled: boolean,
    private samples = 4,
  ) {
    this.scenePass = pass(this.scene, this.camera, { samples: this.samples });
    const sceneColor = this.scenePass.getTextureNode('output');
    const sceneDepth = this.scenePass.getTextureNode('depth');

    let aoTex: TextureNode = texture(WHITE_1X1_TEX);
    if (aoEnabled) {
      // Half-resolution GTAO from depth (normals reconstructed via getNormalFromDepth: no second scene pass).
      const gtao = new GatedGTAONode(sceneDepth, this.camera);
      gtao.resolutionScale = 0.5;
      gtao.radius.value = 1.6;
      gtao.thickness.value = 1.5;
      gtao.scale.value = 1.0;
      gtao.samples.value = 12;
      this.aoNode = gtao;

      const denoised = denoise(gtao.getTextureNode(), sceneDepth, null as unknown as Node, this.camera);
      denoised.lumaPhi.value = 10;
      denoised.depthPhi.value = 2;
      denoised.normalPhi.value = 3;
      denoised.radius.value = 6;
      this.aoDenoiseNode = denoised;

      // Render denoise into a half-resolution target so it runs at 1/4 pixel count (matching legacy GTAOPass).
      this.aoDenoisedRTT = convertToTexture(denoised, null, null, {
        resolutionScale: 0.5,
        type: THREE.UnsignedByteType,
        depthBuffer: false,
      });
      aoTex = this.aoDenoisedRTT;
    }

    this.blurNode = new SeparableBlurNode(sceneColor, sceneDepth, aoTex, quality.level === 'high');
    const blurOut = this.blurNode.getTextureNode();

    this.bloomNode = new GatedBloomNode(blurOut, 0.2, 0.55, 1.4);
    this.bloomNode.setResolutionScale(0.5);

    const bloomTex = (this.bloomNode as unknown as { getTextureNode(): TextureNode }).getTextureNode();
    const uBloomOn = this.bloomNode.strength;
    const {
      uRes,
      uExposure,
      uTone,
      uSharpen,
      uContrast,
      uVignette,
      uFade,
      uFadeColor,
      uTint,
      uSat,
      uLift,
    } = this;

    // Combine base HDR + optional bloom, then sharpen + tone map + sRGB + era grade + vignette + dither + fade.
    const filmFn = Fn(() => {
      const uvNode = uv();
      const readHdr = (sampleUv: Node<'vec2'>): Node<'vec3'> => {
        const base = finite3(sampleLevel0(blurOut, sampleUv).rgb);
        const glow = finite3(sampleLevel0(bloomTex, sampleUv).rgb);
        return uBloomOn.greaterThan(0.01).select(base.add(glow), base);
      };

      const hdr = readHdr(uvNode).toVar();
      If(uSharpen.greaterThan(0.0), () => {
        // Sharpen luminance before tone mapping, clamped to the 4-neighbour range (crisp edges, no halos).
        const px = vec2(1.0).div(uRes);
        const W = vec3(0.299, 0.587, 0.114);
        const l0 = dot(hdr, W);
        const a = dot(readHdr(uvNode.add(vec2(px.x, 0.0))), W);
        const b = dot(readHdr(uvNode.sub(vec2(px.x, 0.0))), W);
        const u = dot(readHdr(uvNode.add(vec2(0.0, px.y))), W);
        const d = dot(readHdr(uvNode.sub(vec2(0.0, px.y))), W);
        const lo = min(l0, min(min(a, b), min(u, d)));
        const hi = max(l0, max(max(a, b), max(u, d)));
        const sharpenedL = clamp(
          l0.add(l0.sub(a.add(b).add(u).add(d).mul(0.25)).mul(uSharpen).mul(1.6)),
          lo,
          hi,
        );
        hdr.mulAssign(sharpenedL.div(max(l0, 1e-4)));
      });

      const posHdr = max(hdr, 0.0);
      const toneMapped = (
        select(
          uTone.greaterThan(0.5),
          acesFilmicToneMapping(posHdr, uExposure),
          neutralToneMapping(posHdr, uExposure),
        ) as unknown as Node<'vec3'>
      ).clamp(0.0, 1.0);
      const c = (sRGBTransferOETF(toneMapped) as unknown as Node<'vec3'>).toVar();

      const luma = dot(c, vec3(0.299, 0.587, 0.114));
      c.assign(mix(vec3(luma), c, uSat).mul(uTint).add(uLift));
      c.assign(mix(c, c.mul(c).mul(float(3.0).sub(c.mul(2.0))), uContrast));

      const p = uvNode.sub(0.5);
      const pv = vec2(p.x.mul(1.2), p.y);
      c.mulAssign(float(1.0).sub(uVignette.mul(smoothstep(0.25, 0.85, length(pv)))));

      const grain = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453))
        .sub(0.5)
        .div(160.0);
      c.addAssign(grain);
      c.assign(mix(c, uFadeColor.rgb, uFade));

      return vec4(c, 1.0);
    });

    this.filmNode = filmFn() as unknown as Node<'vec4'>;

    // No MSAA (medium and low presets): run FXAA on the developed sRGB image when enabled.
    if (!this.samples) {
      this.filmRTT = convertToTexture(this.filmNode, null, null, {
        type: THREE.UnsignedByteType,
        depthBuffer: false,
      });
      this.fxaaNode = fxaa(this.filmRTT);
      this.usingFxaa = true;
    }

    this.pipeline = new THREE.RenderPipeline(
      this.renderer,
      this.usingFxaa && this.fxaaNode ? this.fxaaNode : this.filmNode,
    );
    // Film pass already applies exposure, Neutral/ACES tone curve, and sRGB OETF.
    this.pipeline.outputColorTransform = false;
    this.resize();
  }

  resize() {
    const size = this.renderer.getDrawingBufferSize(_size);
    const w = Math.max(1, Math.round(size.width));
    const h = Math.max(1, Math.round(size.height));
    this.scenePass.setSize(w, h);
    this.aoNode?.setSize(w, h);
    this.blurNode.setSize(w, h);
    // Note: BloomNode resizes itself inside updateBefore() after setup() allocates _separableBlurMaterials;
    // calling bloomNode.setSize() before the first render throws on empty _separableBlurMaterials.
    this.uRes.value.set(w, h);
  }

  render(_dt: number, look: Look, fade: number, era = 1) {
    const size = this.renderer.getDrawingBufferSize(_size);
    const w = Math.max(1, Math.round(size.width));
    const h = Math.max(1, Math.round(size.height));
    this.uRes.value.set(w, h);

    const aoActive = !!this.aoNode && look.ao;
    if (this.aoNode) this.aoNode.enabled = aoActive;
    if (this.aoDenoisedRTT) {
      this.aoDenoisedRTT.autoUpdate = aoActive;
      this.aoDenoisedRTT.textureNeedsUpdate = aoActive;
    }

    const dof = look.dof && look.dof.max > 0.01 ? look.dof : null;
    // The low preset skips the blur and sharpen: two full-screen passes fewer.
    const blurry = quality.level !== 'low' && (!!dof || look.tilt > 0.01);
    this.blurNode.aoActive = aoActive;
    this.blurNode.blurry = blurry;
    this.blurNode.uClip.value.set(this.camera.near, this.camera.far);
    if (dof) {
      this.blurNode.uDof.value.set(
        dof.focus,
        1 / Math.max(0.01, dof.range * dof.focus),
        (dof.max * h) / 1080,
        1,
      );
    } else {
      this.blurNode.uDof.value.set(0, 0, 0, 0);
    }
    this.blurNode.uTilt.value.set(look.tilt, look.focus);

    this.bloomNode.strength.value = look.bloom > 0.01 ? look.bloom : 0;
    this.bloomNode.threshold.value = look.bloomThreshold;

    const gr = ERA_GRADES[Math.max(0, Math.min(4, era))];
    this.uExposure.value = look.exposure ?? 1;
    this.uTone.value = look.tone === 'filmic' ? 1 : 0;
    this.uSharpen.value = quality.level === 'low' ? 0 : (look.sharpen ?? 0);
    this.uContrast.value = look.contrast ?? 0;
    this.uTint.value.set(...gr.tint);
    this.uSat.value = gr.sat * (look.saturation ?? 1);
    this.uLift.value = gr.lift;
    this.uVignette.value = look.vignette;
    this.uFade.value = Math.max(0, Math.min(1, fade));

    const wantFxaa = !!this.fxaaNode && look.fxaa !== false;
    if (wantFxaa !== this.usingFxaa) {
      this.usingFxaa = wantFxaa;
      this.pipeline.outputNode = wantFxaa && this.fxaaNode ? this.fxaaNode : this.filmNode;
      this.pipeline.needsUpdate = true;
    }

    // Three.js WebGPURenderer only increments `nodeFrame.frameId` once per browser rAF tick (via its
    // internal `Animation` loop), while every post node (`PassNode`, `GTAONode`, `DenoiseNode`,
    // `RTTNode`, `SeparableBlurNode`, `BloomNode`, `FXAANode`) uses `NodeUpdateType.FRAME` so nested
    // sub-passes don't re-trigger upstream passes within the same render. When `Post.render()` runs
    // more than once in the same rAF tick (e.g. `Stage3D.capture()` right after `Stage3D.frame()`, or
    // the frame right after `capture()` restores viewport/size), advancing `frameId` ensures every
    // active pass executes once at the current resolution and camera pose.
    const rendererInternals = this.renderer as unknown as RendererInternals;
    const nodeFrame = rendererInternals._nodes?.nodeFrame;
    if (nodeFrame && _lastPostFrameId.get(this.renderer) === nodeFrame.frameId) {
      nodeFrame.frameId++;
      if (rendererInternals.info) rendererInternals.info.frame = nodeFrame.frameId;
    }

    try {
      this.pipeline.render();
    } finally {
      // Record after `pipeline.render()` because the very first `renderer.render()` synchronously
      // starts Three's internal `Animation` loop, bumping `frameId` from 0 to 1 inside the call.
      if (nodeFrame) _lastPostFrameId.set(this.renderer, nodeFrame.frameId);
    }
  }

  dispose() {
    this.pipeline.dispose();
    this.scenePass.dispose();
    this.aoNode?.dispose();
    this.aoDenoiseNode?.dispose();
    this.aoDenoisedRTT?.dispose();
    this.blurNode.dispose();
    this.bloomNode.dispose();
    this.filmRTT?.dispose();
    this.fxaaNode?.dispose();
  }
}
