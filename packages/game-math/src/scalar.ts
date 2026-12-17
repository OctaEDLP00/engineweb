/**
 * Clamp `value` into `[min, max]`.
 *
 * @throws RangeError when `min > max`.
 */
export function clamp(value: number, min: number, max: number): number {
  if (!(min <= max)) throw new RangeError('clamp requires min <= max')
  return (
    value < min ? min
    : value > max ? max
    : value
  )
}

/**
 * Linear interpolation from `a` to `b` by `t`.
 * `t` is **not** clamped, so it can extrapolate past both ends.
 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * Inverse of {@link lerp}: where `value` sits between `a` and `b`, as `0..1`.
 * Returns `0` when `a === b` instead of dividing by zero.
 */
export function inverseLerp(a: number, b: number, value: number): number {
  if (a === b) return 0
  return (value - a) / (b - a)
}

/** Remap `value` from `[inMin, inMax]` onto `[outMin, outMax]`. */
export function remap(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
): number {
  return lerp(outMin, outMax, inverseLerp(inMin, inMax, value))
}

/**
 * Frame-rate independent exponential smoothing toward `target`.
 *
 * `lambda` is the smoothing rate (higher = snappier): `current` closes about
 * `1 - 1/e ≈ 63%` of the remaining distance per `1 / lambda` seconds. Safe at
 * any delta, including a long tab-switch pause.
 *
 * @example
 * ```typescript
 * camera.x = damp(camera.x, target.x, 8, dt)
 * ```
 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt))
}

/** Hermite smoothstep between two edges, clamped to `[0, 1]`. */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp(inverseLerp(edge0, edge1, value), 0, 1)
  return t * t * (3 - 2 * t)
}

/** `smoothstep` with zero first derivative at both ends (quintic). */
export function smootherstep(edge0: number, edge1: number, value: number): number {
  const t = clamp(inverseLerp(edge0, edge1, value), 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** Move `current` toward `target` by at most `maxDelta`, never overshooting. */
export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (!(maxDelta >= 0)) throw new RangeError('maxDelta must be >= 0')
  const difference = target - current
  if (Math.abs(difference) <= maxDelta) return target
  return current + Math.sign(difference) * maxDelta
}

/**
 * Wrap `value` into the half-open interval `[min, max)` — the classic
 * toroidal-world helper (`wrap(x, 0, width)` keeps you on the map).
 */
export function wrap(value: number, min: number, max: number): number {
  if (!(min < max)) throw new RangeError('wrap requires min < max')
  const range = max - min
  return ((((value - min) % range) + range) % range) + min
}

/** Whether two floats are equal within an absolute `epsilon`. */
export function approxEqual(a: number, b: number, epsilon = 1e-6): boolean {
  if (!(epsilon >= 0)) throw new RangeError('epsilon must be >= 0')
  return Math.abs(a - b) <= epsilon
}
