import type { Vec2 } from './types.js'
import { vec2 } from './vec2.js'

/**
 * Evaluate a cubic Bézier at `t` (scalar control values — use it for curves
 * such as damage falloff or camera shake envelopes).
 */
export function cubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3
}

/**
 * Evaluate a cubic Bézier path at `t`, writing into `out` (a fresh `{x, y}`
 * when omitted).
 */
export function cubicBezierPoint(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
  out?: Vec2,
): Vec2 {
  const mt = 1 - t
  const a = mt * mt * mt
  const b = 3 * mt * mt * t
  const c = 3 * mt * t * t
  const d = t * t * t
  return vec2(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    out,
  )
}

/**
 * Catmull-Rom spline through `p1` and `p2`, pulled toward `p0`/`p3`.
 * The classic "smooth path through waypoints" curve — position at `t = 0`
 * is exactly `p1`, at `t = 1` exactly `p2`.
 */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return (
    0.5 *
    (2 * p1 +
      (p2 - p0) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (3 * p1 - p0 - 3 * p2 + p3) * t3)
  )
}

/** Catmull-Rom spline through two 2D points, writing into `out`. */
export function catmullRomPoint(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
  out?: Vec2,
): Vec2 {
  return vec2(catmullRom(p0.x, p1.x, p2.x, p3.x, t), catmullRom(p0.y, p1.y, p2.y, p3.y, t), out)
}

/**
 * Walk a polyline of `count` points at parameter `t ∈ [0, 1]`, linearly
 * interpolated between neighbouring segments — useful for camera rails and
 * scripted paths where a spline is overkill.
 *
 * @param points Flat array `[x0, y0, x1, y1, …]`; must hold `count * 2` numbers.
 * @param count Number of points.
 * @param t Parameter across the whole path.
 * @param out Reused output vector.
 * @throws RangeError when `points` is too short or `count < 2`.
 */
export function samplePolyline(
  points: ArrayLike<number>,
  count: number,
  t: number,
  out?: Vec2,
): Vec2 {
  if (count < 2) throw new RangeError('samplePolyline requires at least 2 points')
  if (points.length < count * 2) throw new RangeError('points array is shorter than count * 2')
  const clamped =
    t < 0 ? 0
    : t > 1 ? 1
    : t
  const position = clamped * (count - 1)
  const index = Math.min(Math.floor(position), count - 2)
  const local = position - index
  const ax = points[index * 2]
  const ay = points[index * 2 + 1]
  const bx = points[index * 2 + 2]
  const by = points[index * 2 + 3]
  return vec2(ax + (bx - ax) * local, ay + (by - ay) * local, out)
}
