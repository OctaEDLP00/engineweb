const TAU = Math.PI * 2

/** Degrees → radians. */
export function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/** Radians → degrees. */
export function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI
}

/** Normalize an angle into `[0, 2π)`. */
export function normalizeAngle(radians: number): number {
  return ((radians % TAU) + TAU) % TAU
}

/**
 * Shortest signed angular difference from `from` to `to`, in
 * `(-π, π]` — what you want when turning a sprite toward a target.
 */
export function angleDelta(from: number, to: number): number {
  return ((((to - from) % TAU) + TAU + Math.PI) % TAU) - Math.PI
}

/**
 * Interpolate along the shortest arc from `from` to `to`.
 * `t` is not clamped, so it can extrapolate past the target.
 */
export function lerpAngle(from: number, to: number, t: number): number {
  return from + angleDelta(from, to) * t
}

/** Rotate `radians` toward `target` by at most `maxDelta`, never overshooting. */
export function moveTowardsAngle(radians: number, target: number, maxDelta: number): number {
  if (!(maxDelta >= 0)) throw new RangeError('maxDelta must be >= 0')
  const delta = angleDelta(radians, target)
  if (Math.abs(delta) <= maxDelta) return normalizeAngle(target)
  return normalizeAngle(radians + Math.sign(delta) * maxDelta)
}

/** Unit direction from `radians`, as `(x, y)`. */
export function angleToVector(radians: number): { x: number; y: number } {
  return { x: Math.cos(radians), y: Math.sin(radians) }
}
