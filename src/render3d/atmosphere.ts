/**
 * The campus atmosphere, implemented natively in TSL (no ShaderChunk or Material.prototype patching):
 * - aerial haze via `scene.fogNode` (`createCampusFogNode`): exponential height fog integrated along
 *   the view ray, tinted toward the sun;
 * - rain wetness (darker, glossy level surfaces) in `CampusStandardNodeMaterial.setupVariants`;
 * - the lamp field (campus lamps drawn from above into a HalfFloat RenderTarget) in
 *   `CampusPhysicalLightingModel.indirectDiffuse`;
 * - sky reflections under roughness 0.6 in `CampusPhysicalLightingModel.indirectSpecular`;
 * - drifting cloud shadows (`hasClouds`) in `CampusPhysicalLightingModel.indirect`.
 *
 * All campus atmosphere effects activate ONLY in scenes with `scene.fogNode` set (and `material.fog === true`);
 * the globe, orbit, system and portrait views compile them out completely.
 * Registering `installCampusMaterials(renderer)` automatically upgrades all plain `MeshStandardMaterial`s
 * (including GLTF models) via `renderer.library.materialNodes`.
 */
import * as THREE from 'three/webgpu';
import type { WebGLRenderer } from 'three';
import type {
  MeshPhysicalNodeMaterialParameters,
  MeshStandardNodeMaterialParameters,
  Node,
  NodeBuilder,
} from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  diffuseContribution,
  dot,
  exp,
  F_Schlick,
  float,
  Fn,
  If,
  length,
  max,
  min,
  mix,
  normalWorld,
  output,
  positionWorld,
  pow,
  reference,
  reflect,
  roughness,
  sin,
  smoothstep,
  specularColorBlended,
  specularF90,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

interface TypedReflectedLight {
  directDiffuse: Node<'vec3'>;
  directSpecular: Node<'vec3'>;
  indirectDiffuse: Node<'vec3'>;
  indirectSpecular: Node<'vec3'>;
}

const hasBuilderFog = (builder?: NodeBuilder): boolean =>
  !!builder && (builder as NodeBuilder & { fogNode?: Node | null }).fogNode != null;

const getReflectedLight = (builder: NodeBuilder): TypedReflectedLight =>
  (builder.context as { reflectedLight: TypedReflectedLight }).reflectedLight;

/** 1x1 placeholder texture so WebGPU texture bindings are never null. */
function makeSolidTexture(r: number, g: number, b: number, a: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.userData.shared = true;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const BLACK_1X1_TEX = makeSolidTexture(0, 0, 0, 255);
const DEFAULT_CLOUD_TEX = makeSolidTexture(0, 0, 0, 255);

/** Shared uniforms: the sky sets the haze and the sun each frame, the scene owns the lamp field. */
export const atmo = {
  /** Unit vector to the light the haze scatters (the sun, the moon at night), world space. */
  uAtmoSun: uniform(new THREE.Vector3(0, 1, 0)),
  /** The haze's colour looking toward that light (the scene's fog colour is what it is looking away). */
  uAtmoGlow: uniform(new THREE.Color(0xffffff)),
  /** x: 1 / the distance the haze takes hold at (at the base height), y: falloff with height (1/m), z: base height, w: the most it may hide. */
  uAtmoHaze: uniform(new THREE.Vector4(0, 0.01, 0, 1)),
  /** How wet the land is (rain: 1): level ground darkens and turns glossy, so it mirrors the sky. */
  uAtmoWet: uniform(0),
  /** The sky as water and glass see it: its zenith and horizon colours as lit now. */
  uAtmoSkyTop: uniform(new THREE.Color(0x3a7fd8)),
  uAtmoSkyHor: uniform(new THREE.Color(0xcfe6f6)),
  /** Lamp-field RenderTarget texture (always bound to a valid Texture; 1x1 black when no lamp field is active). */
  uLampTex: texture(BLACK_1X1_TEX),
  /** The lamp field's footprint: x0, z0, 1/width, 1/depth. */
  uLampBox: uniform(new THREE.Vector4(0, 0, 0, 0)),
  /** x: strength (0 by day), y: ground height, z: how far above it the lamps still reach. */
  uLampK: uniform(new THREE.Vector3(0, 0, 12)),
};

/** Shared by cloud-shadowed campus materials (re-exported by kit.ts). */
export const cloudUniforms = {
  uCloudTime: uniform(0),
  uCloudK: uniform(0.32),
  uCloudTex: texture(DEFAULT_CLOUD_TEX),
};

/** Lamp pools live on this layer: the main camera doesn't draw them, the lamp field's camera draws nothing else. */
export const LAMP_LAYER = 5;

/**
 * Create the campus aerial-haze `scene.fogNode`: height-integrated exponential haze tinted toward the
 * sun (`uAtmoSun`, `uAtmoGlow`). Assign to `scene.fogNode` in campus scenes; scenes without `fogNode`
 * compile out all atmosphere code automatically.
 *
 * Pass `fog` (a `THREE.Fog` / `THREE.FogExp2`) to track `fog.color` live, or omit to use `atmo.uAtmoSkyHor`.
 */
export function createCampusFogNode(fogSource?: THREE.Fog | THREE.FogExp2 | Node<'vec3'> | Node<'color'>): Node<'vec4'> {
  const fogColorNode: Node<'vec3'> = fogSource
    ? 'isNode' in fogSource && fogSource.isNode
      ? (fogSource as Node<'vec3'>).rgb
      : (reference('color', 'color', fogSource) as unknown as Node<'vec3'>)
    : atmo.uAtmoSkyHor.rgb;

  return Fn(() => {
    const hv = positionWorld.sub(cameraPosition);
    const hd = length(hv);
    const hdir = hv.div(max(hd, 1e-4));
    // density falls off with height: integrate it along the ray from the camera to the surface.
    // Guard `hk` against 0 before branchless `select` division so WGSL never evaluates 0/0.
    const hk = atmo.uAtmoHaze.y.mul(hv.y);
    const hkNonZero = abs(hk).greaterThan(1e-3);
    const safeHk = hkNonZero.select(hk, float(1.0));
    const hint = hkNonZero.select(float(1.0).sub(exp(safeHk.negate())).div(safeHk), float(1.0));
    const hod = atmo.uAtmoHaze.x
      .mul(hd)
      .mul(exp(atmo.uAtmoHaze.y.mul(max(cameraPosition.y.sub(atmo.uAtmoHaze.z), 0.0)).negate()))
      .mul(hint);
    // squared: the campus itself stays clear, the far land goes quickly (and the edge of the world is never seen)
    const hf = min(atmo.uAtmoHaze.w, float(1.0).sub(exp(hod.mul(hod).negate())));
    const hsun = max(dot(hdir, atmo.uAtmoSun), 0.0);
    // the same sum the sky dome makes at the horizon, so land and sky meet without a seam
    const hcol = fogColorNode.add(atmo.uAtmoGlow.mul(pow(hsun, 5.0).mul(0.42)));
    return vec4(mix(output.rgb, hcol, hf), output.a);
  })() as unknown as Node<'vec4'>;
}

/** Shared rain wetness modifier applied in `setupVariants` on campus scenes. */
function applyCampusWetness() {
  If(atmo.uAtmoWet.greaterThan(0.0), () => {
    const wetUp = normalWorld.y;
    const wetK = atmo.uAtmoWet.mul(smoothstep(0.8, 0.97, wetUp));
    // water only stands on what is truly level (roads, yards, roofs): rough ground and grass just darken
    const wetPatch = smoothstep(
      0.1,
      0.6,
      sin(positionWorld.x.mul(0.21).add(sin(positionWorld.z.mul(0.13)).mul(2.0))).mul(
        sin(positionWorld.z.mul(0.17).add(sin(positionWorld.x.mul(0.09)).mul(2.0))),
      ),
    );
    // and only on made surfaces: asphalt, concrete and roofs are near grey, where grass and soil have colour
    const wetHi = max(diffuseContribution.r, max(diffuseContribution.g, diffuseContribution.b));
    const wetLo = min(diffuseContribution.r, min(diffuseContribution.g, diffuseContribution.b));
    const wetMade = float(1.0).sub(smoothstep(0.14, 0.36, wetHi.sub(wetLo).div(max(wetHi, 1e-3))));
    diffuseContribution.mulAssign(float(1.0).sub(wetK.mul(0.3)));
    const glossK = atmo.uAtmoWet
      .mul(smoothstep(0.992, 0.9995, wetUp))
      .mul(float(0.25).add(wetPatch.mul(0.75)))
      .mul(wetMade);
    roughness.assign(mix(roughness, 0.16, glossK));
  });
}

/**
 * Physical PBR lighting model extended with campus cloud shadows, night lamp-field indirect diffuse,
 * and Fresnel sky reflections. Only enabled when the scene has `fogNode` (campus) or `hasClouds`.
 */
export class CampusPhysicalLightingModel extends THREE.PhysicalLightingModel {
  readonly hasAtmo: boolean;
  readonly hasClouds: boolean;

  constructor(
    hasAtmo: boolean,
    hasClouds: boolean,
    clearcoat = false,
    sheen = false,
    iridescence = false,
    anisotropy = false,
    transmission = false,
    dispersion = false,
    retroreflection = false,
    diffuseRoughness = false,
  ) {
    super(clearcoat, sheen, iridescence, anisotropy, transmission, dispersion, retroreflection, diffuseRoughness);
    this.hasAtmo = hasAtmo;
    this.hasClouds = hasClouds;
  }

  override indirect(builder: NodeBuilder): void {
    if (this.hasClouds) {
      const reflectedLight = getReflectedLight(builder);
      const cloudUV = positionWorld.xz
        .mul(0.0042)
        .add(vec2(cloudUniforms.uCloudTime.mul(0.006), cloudUniforms.uCloudTime.mul(0.0022)));
      const cl = cloudUniforms.uCloudTex.sample(cloudUV).level(float(0)).r;
      const sh2 = float(1.0).sub(cloudUniforms.uCloudK.mul(smoothstep(0.5, 0.66, cl)));
      reflectedLight.directDiffuse.mulAssign(sh2);
      reflectedLight.directSpecular.mulAssign(sh2);
    }
    super.indirect(builder);
  }

  override indirectDiffuse(builder: NodeBuilder): void {
    super.indirectDiffuse(builder);
    if (!this.hasAtmo) return;
    const reflectedLight = getReflectedLight(builder);
    If(atmo.uLampK.x.greaterThan(0.001), () => {
      const lampN = normalWorld;
      const lampUV = positionWorld.xz.sub(atmo.uLampBox.xy).mul(atmo.uLampBox.zw);
      // Explicit level(0): lamp field RT has no mipmaps and level(0) is always WGSL-uniformity safe.
      const lamp = atmo.uLampTex.sample(lampUV).level(float(0)).rgb;
      const lampH = float(1.0).sub(
        smoothstep(atmo.uLampK.z.mul(0.35), atmo.uLampK.z, positionWorld.y.sub(atmo.uLampK.y)),
      );
      // floors take it all, walls most of it, undersides none; surface colour tints it only half way
      const lampAlbedo = mix(diffuseContribution, vec3(dot(diffuseContribution, vec3(0.3333))), 0.5);
      const gain = float(1 / Math.PI)
        .mul(atmo.uLampK.x)
        .mul(lampH)
        .mul(smoothstep(-0.3, 0.15, lampN.y))
        .mul(mix(0.6, 1.0, max(lampN.y, 0.0)));
      reflectedLight.indirectDiffuse.addAssign(lamp.mul(lampAlbedo).mul(gain));
    });
  }

  override indirectSpecular(builder: NodeBuilder): void {
    super.indirectSpecular(builder);
    if (!this.hasAtmo) return;
    const reflectedLight = getReflectedLight(builder);
    // Smooth things mirror the sky (glass, solar panels, water, polished metal) along the reflected ray.
    If(roughness.lessThan(0.6), () => {
      const skyV = cameraPosition.sub(positionWorld).normalize();
      const skyN = normalWorld;
      const skyR = reflect(skyV.negate(), skyN);
      const skyT = float(1.0).sub(pow(float(1.0).sub(clamp(skyR.y, 0.0, 1.0)), 5.0));
      const sky = mix(atmo.uAtmoSkyHor, atmo.uAtmoSkyTop, skyT).mul(
        mix(0.3, 1.0, smoothstep(-0.25, 0.04, skyR.y)),
      );
      const dotNV = max(dot(skyN, skyV), 0.0);
      const fresnel = F_Schlick({
        f0: specularColorBlended,
        f90: specularF90,
        dotVH: dotNV,
      }) as unknown as Node<'vec3'>;
      const smoothFade = float(1.0).sub(roughness.div(0.6));
      reflectedLight.indirectSpecular.addAssign(sky.mul(fresnel).mul(smoothFade));
    });
  }
}

/**
 * Drop-in campus-aware `MeshStandardNodeMaterial`.
 * Automatically applies rain wetness, night lamp-field light and sky reflections when rendered in a
 * scene with `scene.fogNode` (and `fog: true`), plus optional drifting cloud shadows (`hasClouds`).
 */
export class CampusStandardNodeMaterial extends THREE.MeshStandardNodeMaterial {
  readonly isCampusStandardNodeMaterial = true;
  // Structurally satisfies legacy `THREE.MeshStandardMaterial` annotations in unmigrated piece files.
  readonly isMeshStandardMaterial = true;
  hasClouds = false;
  /**
   * Optional post-vertex-color diffuse modifier called at the end of `setupDiffuseColor(builder)`
   * (after `colorNode` * `vertexColors` * `instanceColor`, before `setupSpecular` / `setupVariants`).
   * Stored as an instance field (never in `userData`) so `NodeMaterial.copy()` stays JSON-safe.
   */
  diffuseColorHook: ((builder: NodeBuilder) => void) | null = null;

  static override get type(): string {
    return 'CampusStandardNodeMaterial';
  }

  constructor(parameters?: MeshStandardNodeMaterialParameters) {
    super(parameters);
  }

  override setupDiffuseColor(builder: NodeBuilder): void {
    super.setupDiffuseColor(builder);
    this.diffuseColorHook?.(builder);
  }

  override setupVariants(builder: NodeBuilder): void {
    super.setupVariants(builder);
    if (hasBuilderFog(builder) && this.fog === true) {
      applyCampusWetness();
    }
  }

  override setupLightingModel(builder?: NodeBuilder): THREE.PhysicalLightingModel {
    const hasAtmo = hasBuilderFog(builder) && this.fog === true;
    const hasClouds = this.hasClouds || this.userData.clouds === true;
    if (!hasAtmo && !hasClouds) return new THREE.PhysicalLightingModel();
    return new CampusPhysicalLightingModel(hasAtmo, hasClouds);
  }

  override customProgramCacheKey(): string {
    let key = super.customProgramCacheKey();
    if (this.hasClouds || this.userData.clouds === true) key += '|clouds';
    if (this.diffuseColorHook !== null) key += '|diffuseHook';
    return key;
  }

  override copy(source: THREE.Material): this {
    super.copy(source);
    if ('hasClouds' in source && typeof (source as CampusStandardNodeMaterial).hasClouds === 'boolean') {
      this.hasClouds = (source as CampusStandardNodeMaterial).hasClouds;
    }
    if ('diffuseColorHook' in source) {
      this.diffuseColorHook = (source as CampusStandardNodeMaterial).diffuseColorHook ?? null;
    }
    return this;
  }
}

/**
 * Drop-in campus-aware `MeshPhysicalNodeMaterial` (registered in `renderer.library` for any
 * `MeshPhysicalMaterial` in campus scenes).
 */
export class CampusPhysicalNodeMaterial extends THREE.MeshPhysicalNodeMaterial {
  readonly isCampusPhysicalNodeMaterial = true;
  hasClouds = false;
  /** Optional post-vertex-color diffuse modifier (mirrors `CampusStandardNodeMaterial.diffuseColorHook`). */
  diffuseColorHook: ((builder: NodeBuilder) => void) | null = null;

  static override get type(): string {
    return 'CampusPhysicalNodeMaterial';
  }

  constructor(parameters?: MeshPhysicalNodeMaterialParameters) {
    super(parameters);
  }

  override setupDiffuseColor(builder: NodeBuilder): void {
    super.setupDiffuseColor(builder);
    this.diffuseColorHook?.(builder);
  }

  override setupVariants(builder: NodeBuilder): void {
    super.setupVariants(builder);
    if (hasBuilderFog(builder) && this.fog === true) {
      applyCampusWetness();
    }
  }

  override setupLightingModel(builder?: NodeBuilder): THREE.PhysicalLightingModel {
    const hasAtmo = hasBuilderFog(builder) && this.fog === true;
    const hasClouds = this.hasClouds || this.userData.clouds === true;
    if (!hasAtmo && !hasClouds) return super.setupLightingModel();
    const hasClearcoat = this.clearcoat > 0 || this.clearcoatNode !== null;
    const hasSheen = this.sheen > 0 || this.sheenNode !== null;
    const hasIridescence = this.iridescence > 0 || this.iridescenceNode !== null;
    const hasAnisotropy = this.anisotropy > 0 || this.anisotropyNode !== null;
    const hasTransmission = this.transmission > 0 || this.transmissionNode !== null;
    const hasDispersion = this.dispersion > 0 || this.dispersionNode !== null;
    return new CampusPhysicalLightingModel(
      hasAtmo,
      hasClouds,
      hasClearcoat,
      hasSheen,
      hasIridescence,
      hasAnisotropy,
      hasTransmission,
      hasDispersion,
      false,
      false,
    );
  }

  override customProgramCacheKey(): string {
    let key = super.customProgramCacheKey();
    if (this.hasClouds || this.userData.clouds === true) key += '|clouds';
    if (this.diffuseColorHook !== null) key += '|diffuseHook';
    return key;
  }

  override copy(source: THREE.Material): this {
    super.copy(source);
    if ('hasClouds' in source && typeof (source as CampusPhysicalNodeMaterial).hasClouds === 'boolean') {
      this.hasClouds = (source as CampusPhysicalNodeMaterial).hasClouds;
    }
    if ('diffuseColorHook' in source) {
      this.diffuseColorHook = (source as CampusPhysicalNodeMaterial).diffuseColorHook ?? null;
    }
    return this;
  }
}

/**
 * Register campus node material subclasses on a `WebGPURenderer` so every plain `MeshStandardMaterial`
 * and `MeshPhysicalMaterial` (including GLTF models) automatically receives campus atmosphere in scenes
 * with `scene.fogNode` and compiles it out everywhere else.
 */
export function installCampusMaterials(renderer: THREE.WebGPURenderer): void {
  renderer.library.materialNodes.set('MeshStandardMaterial', CampusStandardNodeMaterial);
  renderer.library.materialNodes.set('MeshPhysicalMaterial', CampusPhysicalNodeMaterial);
}

/**
 * Upgrade a plain `THREE.MeshStandardMaterial` (or `MeshStandardNodeMaterial`) into a
 * `CampusStandardNodeMaterial`, preserving all standard properties and JSON-safe `userData`.
 * If `m` is already a `CampusStandardNodeMaterial`, returns it as-is.
 */
export function toCampusMaterial(m: THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial): CampusStandardNodeMaterial {
  if ('isCampusStandardNodeMaterial' in m && m.isCampusStandardNodeMaterial) {
    return m as CampusStandardNodeMaterial;
  }
  const nm = new CampusStandardNodeMaterial();
  nm.copy(m);
  return nm;
}

/**
 * The lamps of a campus as a texture: every light pool (see `lightPool` in kit.ts) drawn additively from above.
 * The scene re-draws it now and then (lamps appear as buildings finish); materials read it through `atmo`.
 */
export class LampField {
  private readonly rt: THREE.RenderTarget;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  private readonly clear = new THREE.Color(0, 0, 0);
  private readonly prev = new THREE.Color();

  constructor(size = 1024) {
    this.rt = new THREE.RenderTarget(size, size, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    this.cam.layers.set(LAMP_LAYER);
    this.cam.up.set(0, 0, -1);
  }

  /** Cover this footprint (plus a margin so no pool is cut off at the edge). */
  fit(x0: number, z0: number, x1: number, z1: number, margin = 60) {
    x0 -= margin; z0 -= margin; x1 += margin; z1 += margin;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    this.cam.position.set(cx, 1000, cz);
    this.cam.lookAt(cx, 0, cz);
    this.cam.left = -w / 2; this.cam.right = w / 2; this.cam.top = d / 2; this.cam.bottom = -d / 2;
    this.cam.updateProjectionMatrix();
    // the camera's up is −z and TSL normalizes RenderTarget UVs top-down on both WebGPU and WebGL2,
    // so v = 0 is the north edge (z0) and v = 1 is the south edge (z1)
    atmo.uLampBox.value.set(x0, z0, 1 / w, 1 / d);
    atmo.uLampTex.value = this.rt.texture;
  }

  // TODO(wave2): drop legacy WebGLRenderer union once campusScene.ts updates its stage.renderer cast
  render(renderer: THREE.WebGPURenderer | WebGLRenderer, scene: THREE.Scene) {
    const r = renderer as THREE.WebGPURenderer;
    const target = r.getRenderTarget();
    const shadowsEnabled = r.shadowMap.enabled;
    const alpha = r.getClearAlpha();
    r.getClearColor(this.prev);
    const bg = scene.background;
    const fog = scene.fog;
    const fogNode = scene.fogNode;
    scene.background = null;
    scene.fog = null;
    scene.fogNode = null;
    r.shadowMap.enabled = false;
    r.setRenderTarget(this.rt);
    r.setClearColor(this.clear, 1);
    r.clear();
    r.render(scene, this.cam);
    r.setRenderTarget(target);
    r.setClearColor(this.prev, alpha);
    r.shadowMap.enabled = shadowsEnabled;
    scene.background = bg;
    scene.fog = fog;
    scene.fogNode = fogNode;
  }

  dispose() {
    if (atmo.uLampTex.value === this.rt.texture) atmo.uLampTex.value = BLACK_1X1_TEX;
    this.rt.dispose();
  }
}
