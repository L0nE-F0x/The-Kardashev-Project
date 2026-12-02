/**
 * Shared TSL math & numerical safety helpers for WebGPU (WGSL) and WebGL2 (GLSL).
 *
 * Bit-level finiteness guards prevent a single NaN/Inf pixel (from any shader or driver quirk) from
 * smearing across blur or bloom mips. Tested on IEEE-754 exponent bits (0x7f800000) so fast-math
 * shader compilers cannot fold away NaN checks.
 */
import type { Node } from 'three/webgpu';
import { float, floatBitsToUint, uint, vec3, vec4 } from 'three/tsl';

const EXP_MASK = 0x7f800000;

export type FloatInput = Node<'float'> | number;
export type Vec3Input = Node<'vec3'> | Node<'color'> | Node<'vec4'>;
export type Vec4Input = Node<'vec4'>;

const asFloat = (x: FloatInput): Node<'float'> => (typeof x === 'number' ? float(x) : x);

/** True when a scalar float is finite (neither NaN nor ±Inf). */
export function isFiniteFloat(x: FloatInput): Node<'bool'> {
  const bits = floatBitsToUint(asFloat(x)) as unknown as Node<'uint'>;
  return bits.bitAnd(uint(EXP_MASK)).notEqual(uint(EXP_MASK));
}

/** Returns `x` when finite, else `fallback` (default 0). */
export function finiteFloat(x: FloatInput, fallback: FloatInput = 0): Node<'float'> {
  const f = asFloat(x);
  return isFiniteFloat(f).select(f, asFloat(fallback));
}

/** True when all three channels of a vec3 are finite (neither NaN nor ±Inf). */
export function isFinite3(c: Vec3Input): Node<'bool'> {
  const v = vec3(c as Node<'vec3'>);
  return isFiniteFloat(v.x).and(isFiniteFloat(v.y)).and(isFiniteFloat(v.z));
}

/** Returns `c` (vec3) when all channels are finite, else `fallback` (default black). */
export function finite3(c: Vec3Input, fallback: Node<'vec3'> = vec3(0)): Node<'vec3'> {
  const v = vec3(c as Node<'vec3'>);
  return isFinite3(v).select(v, fallback);
}

/** Returns `c` (vec4) when its RGB channels are finite, else `fallback` (default opaque black). */
export function finite4(c: Vec4Input, fallback: Node<'vec4'> = vec4(0, 0, 0, 1)): Node<'vec4'> {
  const v = vec4(c);
  return isFinite3(v.rgb).select(v, fallback);
}
