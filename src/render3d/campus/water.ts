/**
 * Lakes and seas: a sheet cut from the ground's own grid, so the shore follows the land exactly. Each corner knows
 * how deep the water is under it: turquoise shallows over the sand, deep blue further out, a broken line of foam
 * where it meets the beach. Small waves ruffle the surface (the sun and the moon glint on them), and it mirrors the
 * sky more the lower you look across it (the atmosphere's own sky reflection, as on any smooth surface).
 */
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  diffuseColor,
  distance,
  exp,
  float,
  Fn,
  materialRoughness,
  max,
  mix,
  normalize,
  positionWorld,
  property,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { CampusStandardNodeMaterial } from '../atmosphere';
import { cloudUniforms, col, grainTexture, withClouds, type Paint } from '../kit';

/** The sheet runs out to here beyond the ground's edge (the haze takes it long before). */
const FAR = 6000;

/**
 * The water's geometry: every cell of the ground grid with a corner under (or nearly under) the level, plus a
 * skirt from the grid's edge to the horizon. `heights` is the ground at each grid point, row by row.
 */
export function waterGeometry(xs: number[], zs: number[], heights: Float32Array, level: number): THREE.BufferGeometry {
  const ex = [-FAR, ...xs, FAR], ez = [-FAR, ...zs, FAR];
  const nx = ex.length, nz = ez.length, gx = xs.length, gz = zs.length;
  const depthAt = (i: number, j: number) => level - heights[Math.max(0, Math.min(gz - 1, j - 1)) * gx + Math.max(0, Math.min(gx - 1, i - 1))];
  const remap = new Int32Array(nx * nz).fill(-1);
  const pos: number[] = [], depth: number[] = [], idx: number[] = [];
  const vert = (i: number, j: number) => {
    const k = j * nx + i;
    if (remap[k] < 0) {
      remap[k] = pos.length / 3;
      pos.push(ex[i], 0, ez[j]);
      depth.push(depthAt(i, j));
    }
    return remap[k];
  };
  for (let j = 0; j + 1 < nz; j++)
    for (let i = 0; i + 1 < nx; i++) {
      // a little past the waterline, so the sheet tucks under the beach
      if (Math.max(depthAt(i, j), depthAt(i + 1, j), depthAt(i, j + 1), depthAt(i + 1, j + 1)) < -0.6) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** `shallow` over the sand, `deep` further out. */
export function waterMaterial(shallow: Paint, deep: Paint): CampusStandardNodeMaterial {
  const m = withClouds(new CampusStandardNodeMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0 }));
  const uWShallow = uniform(col(shallow).clone());
  const uWDeep = uniform(col(deep).clone());
  const grainNode = texture(grainTexture());
  const uWTime = cloudUniforms.uCloudTime;
  const vWDepth = attribute('aDepth', 'float').toVarying('vWDepth');
  const wFoamProp = property('float', 'kpWaterFoam') as unknown as Node<'float'>;

  const prevDiffuseHook = m.diffuseColorHook;
  m.diffuseColorHook = (builder) => {
    prevDiffuseHook?.(builder);
    const d = max(vWDepth, 0.0);
    const base = mix(uWShallow, uWDeep, float(1.0).sub(exp(d.mul(-0.3))));
    // foam: a line that breathes in and out along the shore, broken up by the grain
    const n = grainNode.sample(positionWorld.xz.mul(0.07).add(vec2(uWTime.mul(0.021), uWTime.mul(0.013)))).r;
    const reach = float(0.42).add(
      sin(uWTime.mul(0.7).add(positionWorld.x.mul(0.11)).add(positionWorld.z.mul(0.07))).mul(0.16),
    );
    const shore = float(1.0)
      .sub(smoothstep(reach.mul(0.35), reach, vWDepth.add(n.sub(0.5).mul(0.5))))
      .mul(smoothstep(-0.5, -0.1, vWDepth));
    const open = smoothstep(0.66, 0.74, n)
      .mul(float(1.0).sub(smoothstep(0.3, 2.2, vWDepth)))
      .mul(0.45);
    const foam = max(shore, open);
    wFoamProp.assign(foam);
    diffuseColor.rgb.assign(mix(base, vec3(0.93, 0.96, 0.96), foam.mul(0.85)));
  };

  m.roughnessNode = mix(materialRoughness, float(0.9), wFoamProp);

  m.normalNode = Fn(() => {
    // three layers of ripples sliding over each other, each turned a different way so the noise's own repeat
    // never lines up; they flatten with distance (no stripes or sparkle toward the horizon)
    const wd = distance(positionWorld, cameraPosition);
    const amp = float(0.5).div(float(1.0).add(wd.mul(0.004)).add(wd.mul(wd).mul(0.00002)));
    const wx = positionWorld.x;
    const wz = positionWorld.z;
    const p1 = vec2(wx.mul(0.866).sub(wz.mul(0.5)), wx.mul(0.5).add(wz.mul(0.866)));
    const p2 = vec2(wx.mul(0.342).add(wz.mul(0.94)), wx.mul(-0.94).add(wz.mul(0.342)));
    const p3 = vec2(wx.mul(-0.643).sub(wz.mul(0.766)), wx.mul(0.766).sub(wz.mul(0.643)));
    const g = grainNode.sample(p1.mul(0.0213).add(vec2(uWTime.mul(0.011), uWTime.mul(0.006)))).rg.sub(0.5)
      .add(grainNode.sample(p2.mul(0.0871).sub(vec2(uWTime.mul(0.017), uWTime.mul(-0.012)))).rg.sub(0.5).mul(0.6))
      .add(grainNode.sample(p3.mul(0.293).add(vec2(uWTime.mul(-0.031), uWTime.mul(0.023)))).gr.sub(0.5).mul(0.3));
    const worldN = normalize(vec3(g.x.mul(amp), 1.0, g.y.mul(amp)));
    return worldN.transformDirection(cameraViewMatrix);
  })() as unknown as Node<'vec3'>;

  return m;
}
