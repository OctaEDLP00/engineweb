import type { Vec2 } from './types.js'

function out2(out?: Vec2): Vec2 {
  return out ?? { x: 0, y: 0 }
}

/** Allocate (or fill) a vector. Passing `out` avoids allocation. */
export function vec2(x = 0, y = 0, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = x
  target.y = y
  return target
}

/** `out = a + b`. */
export function add2(a: Vec2, b: Vec2, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = a.x + b.x
  target.y = a.y + b.y
  return target
}

/** `out = a - b`. */
export function sub2(a: Vec2, b: Vec2, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = a.x - b.x
  target.y = a.y - b.y
  return target
}

/** `out = a * scalar`. */
export function scale2(a: Vec2, scalar: number, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = a.x * scalar
  target.y = a.y * scalar
  return target
}

/** Component-wise product: `out = (a.x * b.x, a.y * b.y)`. */
export function mul2(a: Vec2, b: Vec2, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = a.x * b.x
  target.y = a.y * b.y
  return target
}

/** Dot product. */
export function dot2(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y
}

/** 2D cross product (the `z` of the 3D cross): `a.x * b.y - a.y * b.x`. */
export function cross2(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x
}

/** Squared length — cheaper than {@link length2} for comparisons. */
export function lengthSq2(a: Vec2): number {
  return a.x * a.x + a.y * a.y
}

/** Euclidean length. */
export function length2(a: Vec2): number {
  return Math.hypot(a.x, a.y)
}

/** Squared distance between two points. */
export function distanceSq2(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return dx * dx + dy * dy
}

/** Distance between two points. */
export function distance2(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Normalized copy. A zero-length vector returns `(0, 0)` rather than NaN, so
 * dividing by a stopped velocity cannot poison the caller.
 */
export function normalize2(a: Vec2, out?: Vec2): Vec2 {
  const target = out2(out)
  const length = Math.hypot(a.x, a.y)
  if (length === 0) {
    target.x = 0
    target.y = 0
    return target
  }
  target.x = a.x / length
  target.y = a.y / length
  return target
}

/** `out = -a`. */
export function negate2(a: Vec2, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = -a.x
  target.y = -a.y
  return target
}

/** Linear interpolation between two points; `t` is not clamped. */
export function lerp2(a: Vec2, b: Vec2, t: number, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = a.x + (b.x - a.x) * t
  target.y = a.y + (b.y - a.y) * t
  return target
}

/** Rotate around the origin by `radians`, counter-clockwise. */
export function rotate2(a: Vec2, radians: number, out?: Vec2): Vec2 {
  const target = out2(out)
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  target.x = a.x * cosine - a.y * sine
  target.y = a.x * sine + a.y * cosine
  return target
}

/** Perpendicular vector, 90° counter-clockwise: `(-y, x)`. */
export function perp2(a: Vec2, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = -a.y
  target.y = a.x
  return target
}

/** Signed angle of the vector from the +X axis, in radians. */
export function angle2(a: Vec2): number {
  return Math.atan2(a.y, a.x)
}

/** Unit vector at `radians` from the +X axis. */
export function fromAngle2(radians: number, out?: Vec2): Vec2 {
  const target = out2(out)
  target.x = Math.cos(radians)
  target.y = Math.sin(radians)
  return target
}

/**
 * Scale the vector to `length`, keeping its direction. A zero-length vector
 * stays `(0, 0)`.
 */
export function setLength2(a: Vec2, length: number, out?: Vec2): Vec2 {
  const current = Math.hypot(a.x, a.y)
  if (current === 0) return vec2(0, 0, out)
  return scale2(a, length / current, out)
}

/** Clamp the vector's length to at most `max` (leaves shorter vectors alone). */
export function limit2(a: Vec2, max: number, out?: Vec2): Vec2 {
  if (!(max >= 0)) throw new RangeError('max must be >= 0')
  const lengthSq = a.x * a.x + a.y * a.y
  if (lengthSq <= max * max || lengthSq === 0) return vec2(a.x, a.y, out)
  const scale = max / Math.sqrt(lengthSq)
  return scale2(a, scale, out)
}
