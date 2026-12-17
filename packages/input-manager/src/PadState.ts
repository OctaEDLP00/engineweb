import { Button, MAX_BUTTONS } from './const.js'
import type { GamepadFamily, GamepadMapping } from './types/gamepad.js'
import { deadzoneScale } from './utils/deadzoneScale.js'
import { detectFamily } from './utils/detectFamily.js'

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0
}

function triggerValue(value: number, deadzone: number): number {
  if (!(value > deadzone)) return 0
  if (!(deadzone < 1)) return 1
  const normalized = (value - deadzone) / (1 - deadzone)
  return normalized > 1 ? 1 : normalized
}

/**
 * Per-controller input snapshot, updated in place by
 * {@link GamepadManager.poll}.
 *
 * The manager preallocates one instance per slot, so reading state every frame
 * never allocates. Fields are public for zero-cost access; treat them as
 * read-only — the manager owns the writes.
 *
 * @example
 * ```typescript
 * const pad = manager.get(0)
 * if (pad?.isJustPressed(Button.South)) jump()
 * if (pad) move(pad.leftX, pad.leftY)
 * ```
 */
export class PadState {
  /** Native `Gamepad.index` (matches `gamepadconnected` events). */
  index = -1
  /** Native `Gamepad.id` string. */
  id = ''
  /** Controller family inferred from {@link id}. */
  family: GamepadFamily = 'generic'
  /** Whether the browser reports the W3C standard mapping. */
  mapping: GamepadMapping = 'raw'
  /** Whether the pad is currently connected. */
  connected = false
  /** Timestamp (ms) of the last poll that observed this pad. */
  timestamp = 0

  /** Bitmask of buttons currently held (see {@link Button}). */
  buttons = 0
  /** Bitmask of buttons that went down since the previous poll. */
  justPressed = 0
  /** Bitmask of buttons that went up since the previous poll. */
  justReleased = 0

  /** Left stick X after the radial deadzone, in `[-1, 1]`. */
  leftX = 0
  /** Left stick Y after the radial deadzone, in `[-1, 1]`. */
  leftY = 0
  /** Right stick X after the radial deadzone, in `[-1, 1]`. */
  rightX = 0
  /** Right stick Y after the radial deadzone, in `[-1, 1]`. */
  rightY = 0

  /** Left analog trigger after the trigger deadzone, in `[0, 1]`. */
  leftTrigger = 0
  /** Right analog trigger after the trigger deadzone, in `[0, 1]`. */
  rightTrigger = 0

  /** D-pad horizontal axis: `-1` left, `0` neutral, `1` right. */
  dpadX = 0
  /** D-pad vertical axis: `-1` up, `0` neutral, `1` down. */
  dpadY = 0

  private readonly values = new Float32Array(MAX_BUTTONS)

  /**
   * Whether a button is currently held.
   *
   * @param button Abstract button index.
   */
  isPressed(button: Button): boolean {
    return (this.buttons & (1 << button)) !== 0
  }

  /**
   * Whether a button went down since the previous poll (rising edge).
   *
   * @param button Abstract button index.
   */
  isJustPressed(button: Button): boolean {
    return (this.justPressed & (1 << button)) !== 0
  }

  /**
   * Whether a button went up since the previous poll (falling edge).
   *
   * @param button Abstract button index.
   */
  isJustReleased(button: Button): boolean {
    return (this.justReleased & (1 << button)) !== 0
  }

  /**
   * Analog value of a button in `[0, 1]` (`1` for digital buttons while held).
   *
   * @param button Abstract button index.
   */
  buttonValue(button: Button): number {
    return this.values[button] ?? 0
  }

  /**
   * Copies a native `Gamepad` into this snapshot and recomputes edges.
   *
   * @internal Called by {@link GamepadManager}; not part of the public API.
   */
  sync(
    gamepad: Gamepad,
    timestamp: number,
    deadzone: number,
    triggerDeadzone: number,
    buttonThreshold: number,
  ): void {
    if (!this.connected || this.index !== gamepad.index || this.id !== gamepad.id) {
      this.index = gamepad.index
      this.id = gamepad.id
      this.family = detectFamily(gamepad.id)
      this.mapping = gamepad.mapping === 'standard' ? 'standard' : 'raw'
      this.buttons = 0
      this.justPressed = 0
      this.justReleased = 0
    }
    this.connected = true
    this.timestamp = timestamp

    const previous = this.buttons
    const buttons = gamepad.buttons
    let mask = 0
    if (buttons) {
      const count = buttons.length < MAX_BUTTONS ? buttons.length : MAX_BUTTONS
      for (let i = 0; i < count; i++) {
        const button = buttons[i]
        if (!button) {
          this.values[i] = 0
          continue
        }
        const raw = button.pressed ? 1 : button.value
        const value = Number.isFinite(raw) ? raw : 0
        this.values[i] = value
        if (button.pressed || value >= buttonThreshold) mask |= 1 << i
      }
      for (let i = count; i < MAX_BUTTONS; i++) this.values[i] = 0
    } else {
      this.values.fill(0)
    }
    this.buttons = mask
    this.justPressed = mask & ~previous
    this.justReleased = previous & ~mask

    const axes = gamepad.axes
    const leftRawX = finite(axes && axes.length > 0 ? axes[0] : 0)
    const leftRawY = finite(axes && axes.length > 1 ? axes[1] : 0)
    const rightRawX = finite(axes && axes.length > 2 ? axes[2] : 0)
    const rightRawY = finite(axes && axes.length > 3 ? axes[3] : 0)

    const leftScale = deadzoneScale(leftRawX, leftRawY, deadzone)
    this.leftX = leftRawX * leftScale
    this.leftY = leftRawY * leftScale
    const rightScale = deadzoneScale(rightRawX, rightRawY, deadzone)
    this.rightX = rightRawX * rightScale
    this.rightY = rightRawY * rightScale

    this.leftTrigger = triggerValue(this.values[Button.LeftTrigger] ?? 0, triggerDeadzone)
    this.rightTrigger = triggerValue(this.values[Button.RightTrigger] ?? 0, triggerDeadzone)

    this.dpadX = (mask & (1 << Button.DpadRight) ? 1 : 0) - (mask & (1 << Button.DpadLeft) ? 1 : 0)
    this.dpadY = (mask & (1 << Button.DpadDown) ? 1 : 0) - (mask & (1 << Button.DpadUp) ? 1 : 0)
  }

  /**
   * Marks the pad as disconnected and clears its input state.
   *
   * @internal Called by {@link GamepadManager}; not part of the public API.
   */
  disconnect(): void {
    this.connected = false
    this.timestamp = 0
    this.buttons = 0
    this.justPressed = 0
    this.justReleased = 0
    this.leftX = 0
    this.leftY = 0
    this.rightX = 0
    this.rightY = 0
    this.leftTrigger = 0
    this.rightTrigger = 0
    this.dpadX = 0
    this.dpadY = 0
    this.values.fill(0)
  }
}
