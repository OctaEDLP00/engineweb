import type {
  HapticsOptions,
  RumbleOptions,
  VibrateFn,
  VibrationActuatorLike,
} from './types/index.js'
import clamp01 from './utils/clamp01.js'

function resolveNavigator(provided?: Navigator): Navigator | undefined {
  if (provided) return provided
  const scope = globalThis as { navigator?: Navigator }
  return scope.navigator
}

function readVibrate(nav: Navigator | undefined): VibrateFn | undefined {
  if (!nav || typeof nav.vibrate !== 'function') return undefined
  return nav.vibrate.bind(nav)
}

function assertPulse(value: number): void {
  if (typeof value !== 'number') {
    throw new TypeError('vibration pattern values must be numbers')
  }
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError('vibration pattern values must be finite and non-negative')
  }
}

function assertPattern(pattern: number | Array<number>): void {
  if (typeof pattern === 'number') {
    assertPulse(pattern)
    return
  }
  if (!Array.isArray(pattern)) {
    throw new TypeError('vibration pattern must be a number or an array of numbers')
  }
  for (let i = 0; i < pattern.length; i++) assertPulse(pattern[i])
}

function actuatorFor(pad: Gamepad | null | undefined): VibrationActuatorLike | undefined {
  if (!pad || typeof pad !== 'object') return undefined
  const actuator = (pad as unknown as { vibrationActuator?: VibrationActuatorLike })
    .vibrationActuator
  if (!actuator || typeof actuator.playEffect !== 'function') return undefined
  return actuator
}

function clampDelay(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0
  return value
}

/**
 * Vibration and haptic feedback for mobile browsers and gamepads, without
 * depending on `input-manager` or any other package.
 *
 * Both backends are optional and duck-typed: when `navigator.vibrate` is
 * missing (SSR, desktop browsers, iOS Safari) {@link isVibrationSupported} is
 * `false` and every method degrades to `false` instead of throwing. Gamepad
 * rumble works whenever a pad exposes a `vibrationActuator.playEffect`.
 *
 * @example
 * ```typescript
 * const haptics = new Haptics()
 * haptics.vibrate([40, 30, 40])
 *
 * const [pad] = navigator.getGamepads()
 * if (pad) await haptics.rumble(pad, { duration: 120, weakMagnitude: 0.6 })
 * ```
 */
export class Haptics {
  /** Whether a vibration backend was resolved at construction time. */
  readonly isVibrationSupported: boolean

  private readonly vibrateFn: VibrateFn | undefined

  /**
   * @param options Optional navigator or explicit vibrate implementation.
   * @throws {TypeError} When options or the supplied navigator/vibrate are not
   * of the expected shape.
   */
  constructor(options: HapticsOptions = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('Haptics options must be an object')
    }
    if (options.navigator !== undefined && typeof options.navigator !== 'object') {
      throw new TypeError('navigator must be an object')
    }
    if (options.vibrate !== undefined && typeof options.vibrate !== 'function') {
      throw new TypeError('vibrate must be a function')
    }

    const nav = resolveNavigator(options.navigator)
    this.vibrateFn = options.vibrate ?? readVibrate(nav)
    this.isVibrationSupported = this.vibrateFn !== undefined
  }

  /**
   * Plays a vibration pattern.
   *
   * @param pattern Duration in milliseconds, or an alternating
   * `[on, off, on, off, …]` sequence. Every value must be finite and
   * non-negative.
   * @returns `true` when the browser accepted the pattern, `false` when
   * vibration is unsupported or the backend threw.
   * @throws {TypeError} When the pattern is not a number or an array of
   * numbers.
   * @throws {RangeError} When a value is negative or not finite.
   */
  vibrate(pattern: number | Array<number>): boolean {
    assertPattern(pattern)
    if (!this.vibrateFn) return false
    try {
      return this.vibrateFn(pattern)
    } catch {
      return false
    }
  }

  /**
   * Stops any active vibration (`navigator.vibrate(0)`).
   *
   * @returns `true` when the browser accepted the cancellation, otherwise
   * `false`.
   */
  cancel(): boolean {
    if (!this.vibrateFn) return false
    try {
      return this.vibrateFn(0)
    } catch {
      return false
    }
  }

  /**
   * Whether a pad exposes a usable dual-rumble actuator.
   *
   * @param pad Gamepad returned by `navigator.getGamepads()`.
   */
  isGamepadHapticsSupported(pad: Gamepad): boolean {
    return actuatorFor(pad) !== undefined
  }

  /**
   * Plays a `dual-rumble` effect on a gamepad.
   *
   * Magnitudes are clamped to `[0, 1]` (default `1`), and a negative
   * `startDelay` is treated as `0`. Rejected `playEffect` promises resolve to
   * `false`; nothing is thrown by the hardware layer.
   *
   * @param pad Gamepad returned by `navigator.getGamepads()`.
   * @param options Duration (required) and motor intensities.
   * @returns `true` when the effect was accepted, `false` when the pad has no
   * actuator or the browser rejected the effect.
   * @throws {TypeError} When options is not an object.
   * @throws {RangeError} When `duration` is not a positive finite number.
   */
  async rumble(pad: Gamepad, options: RumbleOptions): Promise<boolean> {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('rumble options must be an object')
    }
    const { duration } = options
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
      throw new RangeError('rumble duration must be a positive finite number')
    }

    const actuator = actuatorFor(pad)
    if (!actuator) return false

    try {
      await actuator.playEffect('dual-rumble', {
        duration,
        startDelay: clampDelay(options.startDelay),
        strongMagnitude: clamp01(options.strongMagnitude ?? 1),
        weakMagnitude: clamp01(options.weakMagnitude ?? 1),
      })
      return true
    } catch {
      return false
    }
  }

  /**
   * Stops any active effect on a gamepad.
   *
   * @param pad Gamepad returned by `navigator.getGamepads()`.
   * @returns `true` when the actuator reset, `false` when the pad has no
   * actuator/reset or the browser rejected the reset.
   */
  async stopRumble(pad: Gamepad): Promise<boolean> {
    const actuator = actuatorFor(pad)
    if (!actuator || typeof actuator.reset !== 'function') return false
    try {
      await actuator.reset()
      return true
    } catch {
      return false
    }
  }
}
