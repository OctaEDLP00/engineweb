/**
 * Easing curves: pure `t ∈ [0, 1] → [0, 1]` functions, ready to feed into
 * {@link lerp} or drive UI/animation timelines.
 *
 * The `in` variants accelerate, the `out` variants decelerate, and the
 * `inOut` variants do both — the standard naming from Robert Penner's set.
 */
export const ease = {
  linear: (t: number): number => t,

  easeInQuad: (t: number): number => t * t,
  easeOutQuad: (t: number): number => t * (2 - t),
  easeInOutQuad: (t: number): number => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),

  easeInCubic: (t: number): number => t * t * t,
  easeOutCubic: (t: number): number => 1 + --t * t * t,
  easeInOutCubic: (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 + 4 * --t * t * t),

  easeInSine: (t: number): number => 1 - Math.cos((t * Math.PI) / 2),
  easeOutSine: (t: number): number => Math.sin((t * Math.PI) / 2),
  easeInOutSine: (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2,

  easeInExpo: (t: number): number => (t === 0 ? 0 : 2 ** (10 * t - 10)),
  easeOutExpo: (t: number): number => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),

  /** Overshoots slightly on the way out (back-out), good for pops. */
  easeOutBack: (t: number): number => {
    const c1 = 1.70158
    const c3 = c1 + 1
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
  },
} as const

/** Union of the available easing names. */
export type EaseName = keyof typeof ease

/**
 * Sample a named easing curve at `t`. The input is **not** clamped, so
 * overshoot curves (`easeOutBack`) keep working outside `[0, 1]`.
 */
export function applyEase(name: EaseName, t: number): number {
  return ease[name](t)
}
