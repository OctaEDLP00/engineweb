import type { Button } from '../const.js'
import type { GamepadManager } from '../GamepadManager.js'
import type { KeyboardState } from '../KeyboardState.js'
import type { PointerState } from '../PointerState.js'
import type { GamepadManagerOptions } from './gamepad.js'

/** Input hardware a binding can read from. */
export type InputDevice = 'keyboard' | 'pointer' | 'gamepad'

/** Analog axes exposed by {@link PadState} that can drive an action. */
export type GamepadAxis = 'leftX' | 'leftY' | 'rightX' | 'rightY' | 'leftTrigger' | 'rightTrigger'

/** A physical keyboard key, identified by `KeyboardEvent.code`. */
export interface KeyboardBinding {
  readonly device: 'keyboard'
  readonly code: string
  readonly scale: number
}

/** A mouse / pen / touch button. */
export interface PointerButtonBinding {
  readonly device: 'pointer'
  readonly button: number
  readonly scale: number
}

/** A normalized pointer axis in `[-1, 1]`. */
export interface PointerAxisBinding {
  readonly device: 'pointer'
  readonly axis: 'x' | 'y'
  readonly scale: number
}

/** A gamepad button, optionally restricted to one native pad index. */
export interface GamepadButtonBinding {
  readonly device: 'gamepad'
  readonly button: Button
  /** Native `Gamepad.index`; `null` means the first connected pad. */
  readonly pad: number | null
  readonly scale: number
}

/** A gamepad analog axis, optionally restricted to one native pad index. */
export interface GamepadAxisBinding {
  readonly device: 'gamepad'
  readonly axis: GamepadAxis
  /** Native `Gamepad.index`; `null` means the first connected pad. */
  readonly pad: number | null
  readonly scale: number
  readonly deadzone: number
}

/** Any binding accepted by {@link InputMap}. */
export type InputBinding =
  | KeyboardBinding
  | PointerButtonBinding
  | PointerAxisBinding
  | GamepadButtonBinding
  | GamepadAxisBinding

/** Reusable 2D vector returned by {@link InputManager.getVector}. */
export interface Vector2 {
  x: number
  y: number
}

/** Construction options for {@link InputManager}. */
export interface InputManagerOptions {
  /**
   * Event target for keyboard, pointer and gamepad events. Defaults to
   * `globalThis` in browsers. `null` disables event listeners entirely.
   */
  target?: EventTarget | null
  /**
   * Event target used to normalize pointer coordinates (usually a canvas).
   * Defaults to `target`.
   */
  pointerTarget?: EventTarget | null
  /** Attach listeners in the constructor when a target is available. Default: `true`. */
  autoAttach?: boolean
  /** Call `preventDefault()` on keydown for keys used by a binding. Default: `false`. */
  preventDefault?: boolean
  /** Existing manager, or options used to create one. */
  gamepads?: GamepadManager | GamepadManagerOptions
  /** Custom keyboard state (mainly for tests). */
  keyboard?: KeyboardState
  /** Custom pointer state (mainly for tests). */
  pointer?: PointerState
}

/** Options for {@link keyboard}. */
export interface KeyboardOptions {
  /** Axis contribution while held. Default: `1`. */
  scale?: number
}

/** Options for {@link pointerButton}. */
export interface PointerButtonOptions {
  /** Axis contribution while held. Default: `1`. */
  scale?: number
}

/** Options for {@link pointerAxis}. */
export interface PointerAxisOptions {
  /** Multiplier applied to the normalized axis. Default: `1`. */
  scale?: number
}

/** Options for {@link gamepadButton}. */
export interface GamepadButtonOptions {
  /** Native `Gamepad.index`; omit for the first connected pad. */
  pad?: number
  /** Axis contribution. Default: `1`. */
  scale?: number
}

/** Options for {@link gamepadAxis}. */
export interface GamepadAxisOptions {
  /** Native `Gamepad.index`; omit for the first connected pad. */
  pad?: number
  /** Multiplier applied to the axis. Default: `1`. */
  scale?: number
  /** Extra per-binding deadzone in `[0, 1)`. Default: `0`. */
  deadzone?: number
}
