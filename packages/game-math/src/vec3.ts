import type { Vec3 } from './types.js'

function out3(out?: Vec3): Vec3 {
  return out ?? { x: 0, y: 0, z: 0 }
}

/** Allocate (or fill) a vector. Passing `out` avoids allocation. */
export function vec3(x = 0, y = 0, z = 0, out?: Vec3): Vec3 {
  const target = out3(out)
  target.x = x
  target.y = y
  target.z = z
  return target
}

/** `out = a + b`. */
export function add3(a: Vec3, b: Vec3, out?: Vec3): Vec3 {
  const target = out3(out)
  target.x = a.x + b.x
  target.y = a.y + b.y
  target.z = a.z + b.z
  return target
}

/** `out = a - b`. */
export function sub3(a: Vec3, b: Vec3, out?: Vec3): Vec3 {
  const target = out3(out)
  target.x = a.x - b.x
  target.y = a.y - b.y
  target.z = a.z - b.z
  return target
}

/** `out = a * scalar`. */
export function scale3(a: Vec3, scalar: number, out?: Vec3): Vec3 {
  const target = out3(out)
  target.x = a.x * scalar
  target.y = a.y * scalar
  target.z = a.z * scalar
  return target
}

/** Dot product. */
export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

/** Cross product: `a × b` (right-handed). */
export function cross3(a: Vec3, b: Vec3, out?: Vec3): Vec3 {
  const target = out3(out)
  const x = a.y * b.z - a.z * b.y
  const y = a.z * b.x - a.x * b.z
  const z = a.x * b.y - a.y * b.x
  target.x = x
  target.y = y
  target.z = z
  return target
}

/** Squared length. */
export function lengthSq3(a: Vec3): number {
  return a.x * a.x + a.y * a.y + a.z * a.z
}

/** Euclidean length. */
export function length3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z)
}

/** Squared distance between two points. */
export function distanceSq3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return dx * dx + dy * dy + dz * dz
}

/** Distance between two points. */
export function distance3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

/**
 * Normalized copy. A zero-length vector returns `(0, 0, 0)` rather than NaN.
 */
export function normalize3(a: Vec3, out?: Vec3): Vec3 {
  const target = out3(out)
  const length = Math.hypot(a.x, a.y, a.z)
  if (length === 0) {
    target.x = 0
    target.y = 0
    target.z = 0
    return target
  }
  target.x = a.x / length
  target.y = a.y / length
  target.z = a.z / length
  return target
}

/** Linear interpolation between two points; `t` is not clamped. */
export function lerp3(a: Vec3, b: Vec3, t: number, out?: Vec3): Vec3 {
  const target = out3(out)
  target.x = a.x + (b.x - a.x) * t
  target.y = a.y + (b.y - a.y) * t
  target.z = a.z + (b.z - a.z) * t
  return target
}
