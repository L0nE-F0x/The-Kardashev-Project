/**
 * Shared clipping helpers for WebGPURenderer + TSL (WebGPU & WebGL2 fallback).
 *
 * `WebGPURenderer` ignores legacy `renderer.localClippingEnabled` and `material.clippingPlanes`.
 * Instead, use:
 * - `createClipGroup` (`THREE.ClippingGroup`) for whole subtrees;
 * - `withClipPlanes` (`maskNode` + `maskShadowNode`) for single-material cutaways;
 * - `withCutPlane` for rising-construction wall caps (`pieces.ts` `clipAbove`: 0.35 m thick cap
 *   with hoisted `dFdx/dFdy` before discard so WGSL uniformity rules are strictly satisfied, and
 *   plain `maskShadowNode` for shadows).
 */
import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
  abs,
  bool,
  cameraPosition,
  cameraViewMatrix,
  cross,
  diffuseColor,
  dot,
  float,
  Fn,
  frontFacing,
  length,
  materialEmissive,
  materialMetalness,
  materialNormal,
  materialRoughness,
  max,
  mix,
  positionWorld,
  property,
  select,
  sqrt,
  vec3,
} from 'three/tsl';
import { CampusStandardNodeMaterial, toCampusMaterial } from '../atmosphere';

/** Pack a `THREE.Plane` into a `Vector4(nx, ny, nz, constant)` for uniform upload. */
export function planeToVec4(plane: THREE.Plane, target = new THREE.Vector4()): THREE.Vector4 {
  return target.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
}

/**
 * Create a `THREE.ClippingGroup` affecting all descendant objects in the scene graph.
 * Works natively with `WebGPURenderer` (including hardware clip-distances when available).
 */
export function createClipGroup(planes: THREE.Plane[], clipShadows = true): THREE.ClippingGroup {
  const group = new THREE.ClippingGroup();
  group.clippingPlanes = planes;
  group.clipShadows = clipShadows;
  group.enabled = true;
  return group;
}

/** Convert any supported Three.js material to a `NodeMaterial` suitable for `maskNode` clipping. */
function ensureNodeMaterial(mat: THREE.Material): THREE.NodeMaterial {
  if ('isNodeMaterial' in mat && (mat as THREE.NodeMaterial).isNodeMaterial) {
    return mat as THREE.NodeMaterial;
  }
  if (mat instanceof THREE.MeshStandardMaterial) {
    return toCampusMaterial(mat);
  }
  if (mat instanceof THREE.MeshBasicMaterial) {
    const nm = new THREE.MeshBasicNodeMaterial();
    nm.copy(mat);
    return nm;
  }
  if (mat instanceof THREE.LineBasicMaterial) {
    const nm = new THREE.LineBasicNodeMaterial();
    nm.copy(mat);
    return nm;
  }
  const nm = new THREE.NodeMaterial();
  nm.copy(mat);
  return nm;
}

/**
 * Apply one or more world-space clipping plane uniforms (`vec4(nx, ny, nz, constant)`, keeping
 * `dot(n, positionWorld) + constant >= 0`) directly via TSL `maskNode` / `maskShadowNode`.
 * Returns the upgraded `NodeMaterial` (preserving `CampusStandardNodeMaterial` features).
 */
export function withClipPlanes<M extends THREE.Material>(
  mat: M,
  planeUniforms: readonly UniformNode<'vec4'>[],
  clipShadows = true,
): THREE.NodeMaterial {
  const nm = ensureNodeMaterial(mat);
  if (planeUniforms.length === 0) return nm;

  let keep: Node<'bool'> = dot(positionWorld, planeUniforms[0].xyz)
    .add(planeUniforms[0].w)
    .greaterThanEqual(0.0);
  for (let i = 1; i < planeUniforms.length; i++) {
    const p = planeUniforms[i];
    keep = keep.and(dot(positionWorld, p.xyz).add(p.w).greaterThanEqual(0.0));
  }

  nm.maskNode = nm.maskNode ? bool(nm.maskNode as Node<'bool'>).and(keep) : keep;
  if (!clipShadows) {
    nm.maskShadowNode = bool(true);
  }
  nm.needsUpdate = true;
  return nm;
}

/**
 * Apply the rising-construction cutaway shader (`pieces.ts` `clipAbove`) to a material:
 * - World-space `planeUniform = vec4(nx, ny, nz, constant)` keeps `dot(n, P) + constant >= 0`.
 * - Surfaces near the cut get a 0.35 m flat-lit wall cap (`cutCap`); exposed interiors render as
 *   matte dark bare structure (`cutBare`); shadows use the plain `dot(n, P) + constant >= 0` clip.
 * - Derivatives `dFdx(positionWorld)` / `dFdy(positionWorld)` are hoisted inside `maskNode` BEFORE
 *   any fragment discard, and `cutCap`/`cutBare` are passed to color/roughness/metalness/normal/emissive
 *   via per-material TSL `property('bool')` nodes so WGSL uniform control flow is never violated.
 */
export function withCutPlane(
  mat: THREE.Material,
  planeUniform: UniformNode<'vec4'>,
  wallThickness = 0.35,
): CampusStandardNodeMaterial {
  const cm: CampusStandardNodeMaterial =
    mat instanceof THREE.MeshStandardMaterial ||
    ('isMeshStandardNodeMaterial' in mat && (mat as THREE.MeshStandardNodeMaterial).isMeshStandardNodeMaterial)
      ? toCampusMaterial(mat as THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial)
      : (() => {
          const fallback = new CampusStandardNodeMaterial();
          fallback.copy(mat);
          return fallback;
        })();

  const cutCapProp = property('bool', 'kpCutCap') as unknown as Node<'bool'>;
  const cutBareProp = property('bool', 'kpCutBare') as unknown as Node<'bool'>;
  const prevMask = cm.maskNode as Node<'bool'> | null;

  // Evaluate derivatives and cut classification inside maskNode (runs first in setupDiffuseColor,
  // strictly before any Discard()).
  const cutMask = Fn(() => {
    const cutP = positionWorld;
    const rawN = cross(cutP.dFdx(), cutP.dFdy());
    const cutL = length(rawN);
    const safeL = cutL.greaterThan(1e-12).select(cutL, float(1.0));
    const cutN = cutL.greaterThan(1e-12).select(rawN.div(safeL), vec3(0.0, 0.0, 1.0));

    const cutD = dot(planeUniform.xyz, cutP).add(planeUniform.w);
    const viewVec = cutP.sub(cameraPosition);
    const cutRay = viewVec.div(max(length(viewVec), 1e-6));

    const rawDen = dot(planeUniform.xyz, cutRay);
    const cutDen = abs(rawDen).greaterThan(1e-4).select(rawDen, float(1e-4));

    const faceSign = select(frontFacing, float(1.0), float(-1.0));
    const cutDepth = faceSign.mul(dot(cutRay, cutN)).mul(cutD).div(cutDen);
    const cutAlong = abs(cutD.div(cutDen)).mul(sqrt(max(float(1.0).sub(cutDen.mul(cutDen)), 0.0)));

    // Eye is on the cut-away side of the plane (equivalent to view-space plane.w < 0)
    const cutEye = dot(planeUniform.xyz, cameraPosition).add(planeUniform.w).lessThan(0.0);
    const cutTilt = abs(dot(cutN, planeUniform.xyz));
    const cutTop = cutEye
      .and(cutTilt.lessThan(0.6))
      .and(cutDepth.greaterThan(0.0))
      .and(cutDepth.lessThan(wallThickness))
      .and(cutAlong.lessThan(wallThickness * 1.6));

    const belowCut = cutD.lessThan(0.0);
    const keepCap = frontFacing.and(cutTop).and(cutTilt.lessThan(0.25));
    const keep = belowCut.not().or(keepCap);

    const isCap = belowCut.and(keepCap).or(belowCut.not().and(frontFacing.not()).and(cutTop));
    const isBare = belowCut.not().and(frontFacing.not()).and(cutTop.not());

    cutCapProp.assign(isCap);
    cutBareProp.assign(isBare);

    return prevMask ? bool(prevMask).and(keep) : keep;
  })() as unknown as Node<'bool'>;

  cm.maskNode = cutMask;
  // Shadows keep the plain clip without the cap overhang (matches original pieces.ts comment).
  const shadowClip = dot(positionWorld, planeUniform.xyz).add(planeUniform.w).greaterThanEqual(0.0);
  const prevMaskShadow = cm.maskShadowNode as Node<'bool'> | null;
  cm.maskShadowNode = prevMaskShadow ? bool(prevMaskShadow).and(shadowClip) : shadowClip;

  // Apply cut cap & bare interior mix AFTER `vertexColors` / `instanceColor` in `setupDiffuseColor`,
  // matching legacy `#include <color_fragment>` so vertex-coloured buildings mix toward neutral concrete.
  const prevDiffuseHook = cm.diffuseColorHook;
  cm.diffuseColorHook = (builder) => {
    prevDiffuseHook?.(builder);
    const capColor = mix(diffuseColor.rgb, vec3(0.4, 0.39, 0.36), 0.55);
    const bareColor = mix(diffuseColor.rgb, vec3(0.22, 0.215, 0.21), 0.82);
    diffuseColor.rgb.assign(select(cutCapProp, capColor, select(cutBareProp, bareColor, diffuseColor.rgb)));
  };

  const isCut = cutCapProp.or(cutBareProp);
  const baseRough = cm.roughnessNode ? float(cm.roughnessNode as Node<'float'>) : materialRoughness;
  cm.roughnessNode = select(isCut, float(0.92), baseRough);

  const baseMetal = cm.metalnessNode ? float(cm.metalnessNode as Node<'float'>) : materialMetalness;
  cm.metalnessNode = select(isCut, float(0.0), baseMetal);

  const baseEmissive = cm.emissiveNode ? vec3(cm.emissiveNode as Node<'vec3'>) : materialEmissive;
  cm.emissiveNode = select(isCut, vec3(0.0), baseEmissive);

  // Cap is lit as a flat surface facing the cut-away side (-planeNormal in view space).
  const baseNormal = cm.normalNode ? vec3(cm.normalNode as Node<'vec3'>) : materialNormal;
  const capNormalView = planeUniform.xyz.negate().transformDirection(cameraViewMatrix).normalize();
  cm.normalNode = select(cutCapProp, capNormalView, baseNormal);

  cm.side = THREE.DoubleSide;
  cm.needsUpdate = true;
  return cm;
}
