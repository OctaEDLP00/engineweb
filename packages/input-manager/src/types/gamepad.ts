import type { PadState } from '../PadState.js'

/** Controller family inferred from the native `Gamepad.id` string. */
export type GamepadFamily = 'xbox' | 'playstation' | 'nintendo' | 'generic'

/**
 * Whether the browser exposes the W3C "standard" mapping (`'standard'`) or
 * only raw indices (`'raw'`).
 *
 * The abstract {@link Button} indices match the standard layout. On `'raw'`
 * pads they are still applied best-effort, but labels and analog triggers may
 * not correspond to the physical hardware.
 */
export type GamepadMapping = 'standard' | 'raw'

/**
 * Reads the currently connected gamepads. Defaults to
 * `navigator.getGamepads()`; inject a custom source to test without a DOM or
 * to drive pads from another backend (remote play, replays, …).
 */
export interface GamepadSource {
  (): ArrayLike<Gamepad | null>
}

/** Construction options for {@link GamepadManager}. */
export interface GamepadManagerOptions {
  /** Maximum simultaneously tracked controllers. Positive integer. Default: `4`. */
  maxPads?: number
  /** Radial deadzone for both sticks, in `[0, 1)`. Default: `0.15`. */
  deadzone?: number
  /** Deadzone for analog triggers, in `[0, 1)`. Default: `0.1`. */
  triggerDeadzone?: number
  /** Analog value at which a button counts as pressed, in `[0, 1]`. Default: `0.5`. */
  buttonThreshold?: number
  /** Custom gamepad source; defaults to `navigator.getGamepads()`. */
  getGamepads?: GamepadSource
  /** Called once when a pad is adopted (event or first poll). */
  onConnect?: (pad: PadState) => void
  /** Called once when a pad disappears. */
  onDisconnect?: (pad: PadState) => void
}

/** Haptic feedback parameters for {@link GamepadManager.rumble}. */
export interface RumbleOptions {
  /** Effect duration in milliseconds. Must be positive. */
  duration: number
  /** Delay before the effect starts, in milliseconds. Default: `0`. */
  startDelay?: number
  /** Low-frequency (left) motor intensity in `[0, 1]`. Default: `1`. */
  strongMagnitude?: number
  /** High-frequency (right) motor intensity in `[0, 1]`. Default: `1`. */
  weakMagnitude?: number
}
