/** Signature of `navigator.vibrate`, injectable for tests and non-DOM hosts. */
export type VibrateFn = (pattern: number | Array<number>) => boolean

/** Construction options for {@link Haptics}. */
export interface HapticsOptions {
  /**
   * Navigator-like object used to read `vibrate`. Defaults to
   * `globalThis.navigator`; inject a fake in Node or tests.
   */
  navigator?: Navigator
  /**
   * Explicit vibration implementation. Takes precedence over
   * `navigator.vibrate` and marks the instance as supported.
   */
  vibrate?: VibrateFn
}

/** Dual-rumble parameters for {@link Haptics.rumble}. */
export interface RumbleOptions {
  /** Effect duration in milliseconds. Must be a positive finite number. */
  duration: number
  /** Delay before the effect starts, in milliseconds. Negative values are clamped to `0`. */
  startDelay?: number
  /** Low-frequency (left) motor intensity, clamped to `[0, 1]`. Default: `1`. */
  strongMagnitude?: number
  /** High-frequency (right) motor intensity, clamped to `[0, 1]`. Default: `1`. */
  weakMagnitude?: number
}

/** Parameters accepted by the `dual-rumble` effect. */
export interface RumbleEffectParams {
  duration: number
  startDelay: number
  strongMagnitude: number
  weakMagnitude: number
}

/**
 * Minimal shape of `Gamepad.vibrationActuator`. Duck-typed so pads from
 * older browsers and test doubles work without the full Gamepad surface.
 */
export interface VibrationActuatorLike {
  playEffect(type: 'dual-rumble', params: RumbleEffectParams): Promise<unknown>
  reset?: () => Promise<unknown>
}
