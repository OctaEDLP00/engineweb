import type { Button, CodeKeys } from './const.js'
import type {
  GamepadAxis,
  GamepadAxisBinding,
  GamepadAxisOptions,
  GamepadButtonBinding,
  GamepadButtonOptions,
  KeyboardBinding,
  KeyboardOptions,
  PointerAxisBinding,
  PointerAxisOptions,
  PointerButtonBinding,
  PointerButtonOptions,
} from './types/input.js'

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

function assertCode(code: string): void {
  if (typeof code !== 'string' || code.length === 0) {
    throw new TypeError('keyboard code must be a non-empty string')
  }
}

function assertButton(button: number): void {
  if (!Number.isInteger(button) || button < 0) {
    throw new RangeError('pointer button must be a non-negative integer')
  }
}

function assertPad(pad: number | undefined): number | null {
  if (pad === undefined) return null
  if (!Number.isInteger(pad) || pad < 0) {
    throw new RangeError('pad must be a non-negative integer')
  }
  return pad
}

function assertDeadzone(deadzone: number | undefined): number {
  if (deadzone === undefined) return 0
  if (!Number.isFinite(deadzone) || deadzone < 0 || deadzone >= 1) {
    throw new RangeError('deadzone must be a finite number in [0, 1)')
  }
  return deadzone
}

/**
 * Binds a physical key (`KeyboardEvent.code`) to an action.
 *
 * @param code `KeyboardEvent.code`, e.g. `'KeyA'`, `'ArrowLeft'` or `'Space'`.
 * @param options Optional axis contribution.
 *
 * @example
 * ```typescript
 * map.bind('jump', keyboard('Space'))
 * map.bind('move-left', keyboard('KeyA'), keyboard('ArrowLeft'))
 * ```
 */
export function keyboard(code: CodeKeys, options: KeyboardOptions = {}): KeyboardBinding {
  assertCode(code)
  return {
    device: 'keyboard',
    code,
    scale: finite(options.scale ?? 1, 1),
  }
}

/**
 * Binds a pointer button (`PointerEvent.button`) to an action.
 *
 * @param button `0` primary, `1` middle, `2` secondary, …
 * @param options Optional axis contribution.
 */
export function pointerButton(
  button: number,
  options: PointerButtonOptions = {},
): PointerButtonBinding {
  assertButton(button)
  return {
    device: 'pointer',
    button,
    scale: finite(options.scale ?? 1, 1),
  }
}

/**
 * Binds a normalized pointer axis (`-1..1` inside the pointer target) to an action.
 *
 * @param axis `'x'` (left → right) or `'y'` (top → bottom).
 * @param options Optional multiplier.
 */
export function pointerAxis(axis: 'x' | 'y', options: PointerAxisOptions = {}): PointerAxisBinding {
  if (axis !== 'x' && axis !== 'y') throw new RangeError("pointer axis must be 'x' or 'y'")
  return {
    device: 'pointer',
    axis,
    scale: finite(options.scale ?? 1, 1),
  }
}

/**
 * Binds a gamepad button to an action.
 *
 * @param button Abstract button from {@link Button}.
 * @param options Native pad index and axis contribution.
 *
 * @example
 * ```typescript
 * map.bind('jump', gamepadButton(Button.South))
 * map.bind('shoot', gamepadButton(Button.RightTrigger, { pad: 1 }))
 * ```
 */
export function gamepadButton(
  button: Button,
  options: GamepadButtonOptions = {},
): GamepadButtonBinding {
  return {
    device: 'gamepad',
    button,
    pad: assertPad(options.pad),
    scale: finite(options.scale ?? 1, 1),
  }
}

/**
 * Binds a gamepad analog axis to an action.
 *
 * @param axis Axis exposed by {@link PadState}.
 * @param options Native pad index, multiplier and extra deadzone.
 *
 * @example
 * ```typescript
 * map.bind('move-x', gamepadAxis('leftX'))
 * map.bind('look-y', gamepadAxis('rightY', { scale: -1 }))
 * ```
 */
export function gamepadAxis(
  axis: GamepadAxis,
  options: GamepadAxisOptions = {},
): GamepadAxisBinding {
  if (
    axis !== 'leftX' &&
    axis !== 'leftY' &&
    axis !== 'rightX' &&
    axis !== 'rightY' &&
    axis !== 'leftTrigger' &&
    axis !== 'rightTrigger'
  ) {
    throw new RangeError('unknown gamepad axis')
  }
  return {
    device: 'gamepad',
    axis,
    pad: assertPad(options.pad),
    scale: finite(options.scale ?? 1, 1),
    deadzone: assertDeadzone(options.deadzone),
  }
}
