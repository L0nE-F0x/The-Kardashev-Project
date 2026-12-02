/**
 * Reusable instanced billboard quad helper on SpriteNodeMaterial + InstancedBufferGeometry.
 *
 * WebGPU only renders 1x1 physical-pixel `point-list` primitives (`gl_PointSize` does not exist in
 * WGSL). Every >1 px particle system (plumes, dust, sparks, flames, halos, snow, stars, swarm glints)
 * uses this helper to render camera-facing quads with zero unused `instanceMatrix` overhead and full
 * parity across WebGPU and WebGL2.
 */
import * as THREE from 'three/webgpu';
import type { Node, TextureNode, UniformNode } from 'three/webgpu';
import {
  cameraProjectionMatrix,
  float,
  instancedBufferAttribute,
  screenSize,
  texture,
  uniform,
  uv,
} from 'three/tsl';

/**
 * Create a fresh 1x1 camera-facing quad InstancedBufferGeometry for `count` instances.
 * Each geometry owns its tiny 4-vertex base buffers so `disposeObject` can safely dispose it.
 */
export function createInstancedQuadGeometry(count: number): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3,
    ),
  );
  geo.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2),
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = count;
  return geo;
}

/**
 * Convert a legacy WebGL `gl_PointSize` pixel size (or `size * pixelScale` numerator for perspective
 * attenuation) into the matching SpriteNodeMaterial `scaleNode`:
 * - With `sizeAttenuation: false`, `pointSizeToSpriteScale(px)` produces a quad of exact height `px`
 *   physical pixels at any FOV/aspect/DPR.
 * - With `sizeAttenuation: true`, `pointSizeToSpriteScale(worldSize * pixelScale)` produces the exact
 *   legacy pixel height `(worldSize * pixelScale) / -mvPosition.z` at every camera distance and FOV.
 */
export function pointSizeToSpriteScale(sizePx: Node<'float'> | number): Node<'float'> {
  const mat = cameraProjectionMatrix as unknown as {
    element(col: number): { element(row: number): Node<'float'> };
  };
  const proj11 = mat.element(1).element(1);
  const px = typeof sizePx === 'number' ? float(sizePx) : sizePx;
  return px.mul(2.0).div(screenSize.y.mul(proj11).max(1e-4));
}

export interface SpriteFieldOpts {
  /** Maximum number of sprite instances. */
  count: number;
  /** Optional initial per-instance XYZ positions (length `count * 3`). */
  positions?: Float32Array;
  /** Per-instance sizes (`Float32Array`, length `count`) or constant scalar size. Default 1. */
  sizes?: Float32Array | number;
  /** Optional per-instance alpha multipliers (length `count`). */
  alphas?: Float32Array;
  /** Optional per-instance linear RGB colors (length `count * 3`). */
  colors?: Float32Array;
  /** Optional per-instance rotations in radians (length `count`). */
  rotations?: Float32Array;
  /** Whether sprite size attenuates with distance (default `true`). */
  sizeAttenuation?: boolean;
  /** Optional sprite texture map (sampled at `uv()`). */
  map?: THREE.Texture;
  /** Base tint color (default white). */
  color?: THREE.ColorRepresentation;
  /** Base opacity multiplier (default 1). */
  opacity?: number;
  /** Blending mode (default `THREE.NormalBlending`). */
  blending?: THREE.Blending;
  /** Write to depth buffer (default `false`). */
  depthWrite?: boolean;
  /** Depth test (default `true`). */
  depthTest?: boolean;
  /** Participate in `scene.fogNode` (default `true`). */
  fog?: boolean;
  /** Optional custom TSL position node (overrides `posAttr`). */
  positionNode?: Node<'vec3'>;
  /** Optional custom TSL scale node (overrides `sizeAttr` / scalar size). */
  scaleNode?: Node<'float'> | Node<'vec2'>;
  /** Optional custom TSL rotation node (overrides `rotAttr`). */
  rotationNode?: Node<'float'>;
  /** Optional custom TSL RGB/RGBA color node (overrides `colorUniform * colorAttr * map.rgb`). */
  colorNode?: Node<'vec3'> | Node<'vec4'> | Node<'color'>;
  /** Optional custom TSL alpha/opacity node (overrides `opacityUniform * alphaAttr * map.a`). */
  opacityNode?: Node<'float'>;
  /** Optional custom fragment mask/alpha multiplier applied to final opacity (e.g. procedural disc). */
  maskNode?: (uvNode: Node<'vec2'>) => Node<'float'>;
}

export interface SpriteField {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.InstancedBufferGeometry;
  readonly material: THREE.SpriteNodeMaterial;
  readonly posAttr: THREE.InstancedBufferAttribute;
  readonly sizeAttr: THREE.InstancedBufferAttribute | null;
  readonly alphaAttr: THREE.InstancedBufferAttribute | null;
  readonly colorAttr: THREE.InstancedBufferAttribute | null;
  readonly rotAttr: THREE.InstancedBufferAttribute | null;
  readonly colorUniform: UniformNode<'color'>;
  readonly opacityUniform: UniformNode<'float'>;
  readonly mapNode: TextureNode | null;
}

/**
 * Build an instanced billboard sprite field backed by `SpriteNodeMaterial` + `InstancedBufferGeometry`.
 * Works on both WebGPU (WGSL) and WebGL2 fallback (GLSL), supports `scene.fogNode`, and exposes typed
 * instance attributes + uniform nodes for per-frame animation.
 */
export function createSpriteField(opts: SpriteFieldOpts): SpriteField {
  const { count } = opts;
  const geo = createInstancedQuadGeometry(count);

  const posBuf = opts.positions ?? new Float32Array(count * 3);
  const posAttr = new THREE.InstancedBufferAttribute(posBuf, 3);
  geo.setAttribute('aSpritePos', posAttr);

  let sizeAttr: THREE.InstancedBufferAttribute | null = null;
  if (opts.sizes instanceof Float32Array) {
    sizeAttr = new THREE.InstancedBufferAttribute(opts.sizes, 1);
    geo.setAttribute('aSpriteSize', sizeAttr);
  }

  let alphaAttr: THREE.InstancedBufferAttribute | null = null;
  if (opts.alphas) {
    alphaAttr = new THREE.InstancedBufferAttribute(opts.alphas, 1);
    geo.setAttribute('aSpriteAlpha', alphaAttr);
  }

  let colorAttr: THREE.InstancedBufferAttribute | null = null;
  if (opts.colors) {
    colorAttr = new THREE.InstancedBufferAttribute(opts.colors, 3);
    geo.setAttribute('aSpriteColor', colorAttr);
  }

  let rotAttr: THREE.InstancedBufferAttribute | null = null;
  if (opts.rotations) {
    rotAttr = new THREE.InstancedBufferAttribute(opts.rotations, 1);
    geo.setAttribute('aSpriteRot', rotAttr);
  }

  const colorUniform = uniform(new THREE.Color(opts.color ?? 0xffffff));
  const opacityUniform = uniform(opts.opacity ?? 1);
  const mapNode = opts.map ? texture(opts.map) : null;

  const mat = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: opts.depthWrite ?? false,
    depthTest: opts.depthTest ?? true,
    blending: opts.blending ?? THREE.NormalBlending,
    fog: opts.fog ?? true,
  });
  mat.sizeAttenuation = opts.sizeAttenuation ?? true;

  mat.positionNode = opts.positionNode ?? instancedBufferAttribute(posAttr);

  if (opts.scaleNode) {
    mat.scaleNode = opts.scaleNode;
  } else if (sizeAttr) {
    mat.scaleNode = instancedBufferAttribute(sizeAttr);
  } else if (typeof opts.sizes === 'number') {
    mat.scaleNode = float(opts.sizes);
  }

  if (opts.rotationNode) {
    mat.rotationNode = opts.rotationNode;
  } else if (rotAttr) {
    mat.rotationNode = instancedBufferAttribute(rotAttr);
  }

  const uvNode = uv();
  const texSample = mapNode ? mapNode.sample(uvNode) : null;

  if (opts.colorNode) {
    mat.colorNode = opts.colorNode;
  } else {
    let rgb: Node<'vec3'> = colorUniform.rgb;
    if (colorAttr) rgb = rgb.mul(instancedBufferAttribute(colorAttr) as unknown as Node<'vec3'>);
    if (texSample) rgb = rgb.mul(texSample.rgb);
    mat.colorNode = rgb;
  }

  if (opts.opacityNode) {
    mat.opacityNode = opts.opacityNode;
  } else {
    let alpha: Node<'float'> = float(opacityUniform);
    if (alphaAttr) alpha = alpha.mul(instancedBufferAttribute(alphaAttr) as unknown as Node<'float'>);
    if (texSample) alpha = alpha.mul(texSample.a);
    if (opts.maskNode) alpha = alpha.mul(opts.maskNode(uvNode));
    mat.opacityNode = alpha;
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    geometry: geo,
    material: mat,
    posAttr,
    sizeAttr,
    alphaAttr,
    colorAttr,
    rotAttr,
    colorUniform,
    opacityUniform,
    mapNode,
  };
}
