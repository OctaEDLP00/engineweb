import {
  DEFAULT_BUTTON_THRESHOLD,
  DEFAULT_DEADZONE,
  DEFAULT_MAX_PADS,
  DEFAULT_TRIGGER_DEADZONE,
} from './const.js'
import { PadState } from './PadState.js'
import type { GamepadManagerOptions, GamepadSource, RumbleOptions } from './types/index.js'

interface RumbleEffectParams {
  duration: number
  startDelay: number
  strongMagnitude: number
  weakMagnitude: number
}

interface VibrationActuator {
  playEffect(type: 'dual-rumble', params: RumbleEffectParams): Promise<unknown>
  reset?: () => Promise<unknown>
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ?
      performance.now()
    : Date.now()
}

function hasGamepadApi(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
}

function readGamepads(): ArrayLike<Gamepad | null> | null {
  return hasGamepadApi() ? navigator.getGamepads() : null
}

function defaultTarget(): EventTarget | null {
  const scope = globalThis as { addEventListener?: unknown; removeEventListener?: unknown }
  if (
    typeof scope.addEventListener !== 'function' ||
    typeof scope.removeEventListener !== 'function'
  ) {
    return null
  }
  return globalThis as unknown as EventTarget
}

function clamp01(value: number): number {
  if (!(value > 0)) return 0
  return value > 1 ? 1 : value
}

/**
 * Polls the Gamepad API once per frame and exposes stable, preallocated
 * {@link PadState} objects for Xbox, PlayStation, Switch and generic
 * controllers.
 *
 * The manager never allocates during {@link poll}: slots, masks and value
 * buffers are created in the constructor. Call {@link attach} to receive
 * connection callbacks eagerly, or rely on polling alone — `poll` discovers
 * pads that were connected before the first frame.
 *
 * @example
 * ```typescript
 * import { Button, GamepadManager } from '@engineweb/gamepad-input'
 *
 * const gamepads = new GamepadManager({ deadzone: 0.2 })
 * gamepads.attach()
 *
 * function frame(now: number): void {
 *   gamepads.poll(now)
 *   const pad = gamepads.get(0)
 *   if (pad?.isJustPressed(Button.South)) jump()
 *   if (pad) move(pad.leftX, pad.leftY)
 *   requestAnimationFrame(frame)
 * }
 * ```
 */
export class GamepadManager {
  /** Maximum number of tracked controllers. */
  readonly maxPads: number
  /** Radial deadzone applied to both sticks. */
  readonly deadzone: number
  /** Deadzone applied to analog triggers. */
  readonly triggerDeadzone: number
  /** Analog value at which a button counts as pressed. */
  readonly buttonThreshold: number

  private readonly slots: Array<PadState>
  private readonly nativePads: Array<Gamepad | null>
  private readonly seen: Uint8Array
  private readonly source: GamepadSource | null
  private readonly onConnect: ((pad: PadState) => void) | null
  private readonly onDisconnect: ((pad: PadState) => void) | null
  private target: EventTarget | null = null
  private connectedCount = 0

  /**
   * @param options Sizing, deadzones, event callbacks and optional custom
   * source. Every field is optional.
   * @throws {TypeError} When an option has the wrong type.
   * @throws {RangeError} When a numeric option is out of range.
   */
  constructor(options: GamepadManagerOptions = {}) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('GamepadManager options must be an object')
    }

    const maxPads = options.maxPads ?? DEFAULT_MAX_PADS
    if (!Number.isInteger(maxPads) || maxPads <= 0) {
      throw new RangeError('maxPads must be a positive integer')
    }

    const deadzone = options.deadzone ?? DEFAULT_DEADZONE
    if (
      typeof deadzone !== 'number' ||
      !Number.isFinite(deadzone) ||
      deadzone < 0 ||
      deadzone >= 1
    ) {
      throw new RangeError('deadzone must be a finite number in [0, 1)')
    }

    const triggerDeadzone = options.triggerDeadzone ?? DEFAULT_TRIGGER_DEADZONE
    if (
      typeof triggerDeadzone !== 'number' ||
      !Number.isFinite(triggerDeadzone) ||
      triggerDeadzone < 0 ||
      triggerDeadzone >= 1
    ) {
      throw new RangeError('triggerDeadzone must be a finite number in [0, 1)')
    }

    const buttonThreshold = options.buttonThreshold ?? DEFAULT_BUTTON_THRESHOLD
    if (
      typeof buttonThreshold !== 'number' ||
      !Number.isFinite(buttonThreshold) ||
      !(buttonThreshold > 0) ||
      buttonThreshold > 1
    ) {
      throw new RangeError('buttonThreshold must be a finite number in (0, 1]')
    }

    if (options.getGamepads !== undefined && typeof options.getGamepads !== 'function') {
      throw new TypeError('getGamepads must be a function')
    }
    if (options.onConnect !== undefined && typeof options.onConnect !== 'function') {
      throw new TypeError('onConnect must be a function')
    }
    if (options.onDisconnect !== undefined && typeof options.onDisconnect !== 'function') {
      throw new TypeError('onDisconnect must be a function')
    }

    this.maxPads = maxPads
    this.deadzone = deadzone
    this.triggerDeadzone = triggerDeadzone
    this.buttonThreshold = buttonThreshold
    this.source = options.getGamepads ?? null
    this.onConnect = options.onConnect ?? null
    this.onDisconnect = options.onDisconnect ?? null

    this.slots = new Array<PadState>(maxPads)
    for (let slot = 0; slot < maxPads; slot++) this.slots[slot] = new PadState()
    this.nativePads = new Array<Gamepad | null>(maxPads).fill(null)
    this.seen = new Uint8Array(maxPads)
  }

  /** Number of controllers currently connected. */
  get count(): number {
    return this.connectedCount
  }

  /** Whether the Gamepad API (or an injected source) is available. */
  get isSupported(): boolean {
    return this.source !== null || hasGamepadApi()
  }

  /**
   * Samples every connected pad. Call once per frame.
   *
   * @param now Timestamp in milliseconds; defaults to `performance.now()`.
   */
  poll(now: number = nowMs()): void {
    const list = this.source ? this.source() : readGamepads()
    if (!list) return

    this.seen.fill(0)

    // 1. Refresh pads that are already tracked.
    for (let i = 0; i < list.length; i++) {
      const gamepad = list[i]
      if (!gamepad || gamepad.connected === false) continue
      const slot = this.findSlot(gamepad.index)
      if (slot < 0) continue
      this.slots[slot].sync(gamepad, now, this.deadzone, this.triggerDeadzone, this.buttonThreshold)
      this.nativePads[slot] = gamepad
      this.seen[slot] = 1
    }

    // 2. Drop pads that vanished between polls.
    for (let slot = 0; slot < this.maxPads; slot++) {
      if (this.slots[slot].connected && this.seen[slot] === 0) this.drop(slot)
    }

    // 3. Adopt pads that appeared since the previous poll.
    for (let i = 0; i < list.length; i++) {
      const gamepad = list[i]
      if (!gamepad || gamepad.connected === false) continue
      if (this.findSlot(gamepad.index) >= 0) continue
      this.adopt(gamepad, now)
    }
  }

  /**
   * Returns the pad with the given native `Gamepad.index`.
   *
   * @param index Native controller index (not the slot).
   * @returns The stable snapshot, or `null` when that pad is not connected.
   */
  get(index: number): PadState | null {
    const slot = this.findSlot(index)
    return slot < 0 ? null : this.slots[slot]
  }

  /**
   * Returns the connected pad stored in a manager slot, for iteration.
   *
   * @param slot Slot in `0 <= slot < maxPads`.
   */
  getSlot(slot: number): PadState | null {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.maxPads) return null
    const pad = this.slots[slot]
    return pad.connected ? pad : null
  }

  /**
   * Visits every connected pad in slot order without allocating an iterator.
   *
   * @param callback Receives the snapshot and its slot.
   * @throws {TypeError} When `callback` is not a function.
   */
  forEach(callback: (pad: PadState, slot: number) => void): void {
    if (typeof callback !== 'function') throw new TypeError('forEach expects a function')
    for (let slot = 0; slot < this.maxPads; slot++) {
      const pad = this.slots[slot]
      if (pad.connected) callback(pad, slot)
    }
  }

  /**
   * Listens for `gamepadconnected` / `gamepaddisconnected` on `target`.
   * Idempotent: attaching again first detaches from the previous target.
   *
   * @param target Event target; defaults to `globalThis` in browsers.
   */
  attach(target?: EventTarget): void {
    this.detach()
    const resolved = target ?? defaultTarget()
    if (!resolved) return
    resolved.addEventListener('gamepadconnected', this.handleConnect)
    resolved.addEventListener('gamepaddisconnected', this.handleDisconnect)
    this.target = resolved
  }

  /** Removes listeners installed by {@link attach}. */
  detach(): void {
    const target = this.target
    if (!target) return
    target.removeEventListener('gamepadconnected', this.handleConnect)
    target.removeEventListener('gamepaddisconnected', this.handleDisconnect)
    this.target = null
  }

  /**
   * Plays a dual-rumble haptic effect on a connected pad.
   *
   * @param index Native `Gamepad.index`.
   * @param options Duration and motor intensities.
   * @returns `true` when the effect was accepted, `false` when the pad is
   * missing or the browser exposes no vibration actuator.
   * @throws {RangeError} When `duration` is not positive.
   */
  async rumble(index: number, options: RumbleOptions): Promise<boolean> {
    if (!options || typeof options.duration !== 'number' || !(options.duration > 0)) {
      throw new RangeError('rumble duration must be a positive number')
    }
    const actuator = this.actuatorFor(index)
    if (!actuator) return false
    const startDelay = options.startDelay ?? 0
    try {
      await actuator.playEffect('dual-rumble', {
        duration: options.duration,
        startDelay: startDelay > 0 ? startDelay : 0,
        strongMagnitude: clamp01(options.strongMagnitude ?? 1),
        weakMagnitude: clamp01(options.weakMagnitude ?? 1),
      })
      return true
    } catch {
      return false
    }
  }

  /**
   * Stops any active haptic effect on a connected pad.
   *
   * @param index Native `Gamepad.index`.
   * @returns `true` when the actuator reset, otherwise `false`.
   */
  async stopRumble(index: number): Promise<boolean> {
    const actuator = this.actuatorFor(index)
    if (!actuator || typeof actuator.reset !== 'function') return false
    try {
      await actuator.reset()
      return true
    } catch {
      return false
    }
  }

  private actuatorFor(index: number): VibrationActuator | null {
    const slot = this.findSlot(index)
    if (slot < 0) return null
    const gamepad = this.nativePads[slot]
    if (!gamepad) return null
    const actuator = (gamepad as unknown as { vibrationActuator?: VibrationActuator })
      .vibrationActuator
    return actuator && typeof actuator.playEffect === 'function' ? actuator : null
  }

  private findSlot(nativeIndex: number): number {
    for (let slot = 0; slot < this.maxPads; slot++) {
      const pad = this.slots[slot]
      if (pad.connected && pad.index === nativeIndex) return slot
    }
    return -1
  }

  private findFreeSlot(): number {
    for (let slot = 0; slot < this.maxPads; slot++) {
      if (!this.slots[slot].connected) return slot
    }
    return -1
  }

  private adopt(gamepad: Gamepad, timestamp: number): PadState | null {
    if (this.findSlot(gamepad.index) >= 0) return null
    const slot = this.findFreeSlot()
    if (slot < 0) return null
    const pad = this.slots[slot]
    pad.sync(gamepad, timestamp, this.deadzone, this.triggerDeadzone, this.buttonThreshold)
    this.nativePads[slot] = gamepad
    this.connectedCount++
    if (this.onConnect) this.onConnect(pad)
    return pad
  }

  private drop(slot: number): void {
    const pad = this.slots[slot]
    pad.disconnect()
    this.nativePads[slot] = null
    this.connectedCount--
    if (this.onDisconnect) this.onDisconnect(pad)
  }

  private readonly handleConnect = (event: Event): void => {
    const gamepad = (event as GamepadEvent).gamepad
    if (gamepad) this.adopt(gamepad, nowMs())
  }

  private readonly handleDisconnect = (event: Event): void => {
    const gamepad = (event as GamepadEvent).gamepad
    if (!gamepad) return
    const slot = this.findSlot(gamepad.index)
    if (slot >= 0) this.drop(slot)
  }
}
