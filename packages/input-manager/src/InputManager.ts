import { GamepadManager } from './GamepadManager.js'
import { InputContext } from './InputContext.js'
import { InputMap } from './InputMap.js'
import { KeyboardState } from './KeyboardState.js'
import type { PadState } from './PadState.js'
import { PointerState } from './PointerState.js'
import type {
  GamepadAxisBinding,
  InputBinding,
  InputManagerOptions,
  Vector2,
} from './types/index.js'

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ?
      performance.now()
    : Date.now()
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

function assertTarget(target: EventTarget | null, name: string): void {
  if (target === null) return
  if (
    typeof target !== 'object' ||
    typeof (target as { addEventListener?: unknown }).addEventListener !== 'function'
  ) {
    throw new TypeError(`${name} must be an EventTarget or null`)
  }
}

function isGamepadAxis(binding: InputBinding): binding is GamepadAxisBinding {
  return binding.device === 'gamepad' && 'axis' in binding
}

/**
 * Device-independent input: maps physical keys, pointer buttons and gamepad
 * buttons/axes to named actions, with stackable contexts and rebinding.
 *
 * The manager owns a {@link GamepadManager}, so gamepad polling, deadzones,
 * family detection and haptics keep working exactly as in the lower-level API.
 * Call {@link update} once per frame before reading actions.
 *
 * @example
 * ```typescript
 * import { Button, InputManager, gamepadButton, keyboard } from '@engineweb/input-manager'
 *
 * const input = new InputManager()
 * input.bind('move-left', keyboard('KeyA'), keyboard('ArrowLeft'), gamepadButton(Button.DpadLeft))
 * input.bind('jump', keyboard('Space'), gamepadButton(Button.South))
 * input.bind('move-x', gamepadAxis('leftX'))
 *
 * function frame(now: number): void {
 *   input.update(now)
 *   if (input.isJustPressed('jump')) player.jump()
 *   player.move(input.getAxis('move-x'))
 *   requestAnimationFrame(frame)
 * }
 * ```
 */
export class InputManager {
  /** Underlying gamepad manager (polling, haptics, per-pad state). */
  readonly gamepads: GamepadManager
  /** Keyboard state fed by `keydown` / `keyup` listeners. */
  readonly keyboard: KeyboardState
  /** Pointer state fed by `pointerdown` / `pointermove` / … listeners. */
  readonly pointer: PointerState
  /** Base bindings used when no active context defines an action. */
  readonly baseMap: InputMap
  /** Reused vector returned by {@link getVector}. */
  readonly vector: Vector2 = { x: 0, y: 0 }

  private readonly contexts: Array<InputContext> = []
  private readonly previousAxis = new Map<InputBinding, number>()
  private readonly preventDefault: boolean
  private target: EventTarget | null = null
  private pointerTarget: EventTarget | null = null
  private attached = false

  /**
   * @param options Event targets, gamepad options and listener behaviour.
   * Every field is optional; in a browser the manager auto-attaches to
   * `globalThis` unless `autoAttach: false`.
   * @throws {TypeError} When an option has the wrong type.
   */
  constructor(options: InputManagerOptions = {}) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('InputManager options must be an object')
    }
    if (options.keyboard !== undefined && !(options.keyboard instanceof KeyboardState)) {
      throw new TypeError('keyboard must be a KeyboardState')
    }
    if (options.pointer !== undefined && !(options.pointer instanceof PointerState)) {
      throw new TypeError('pointer must be a PointerState')
    }
    if (options.autoAttach !== undefined && typeof options.autoAttach !== 'boolean') {
      throw new TypeError('autoAttach must be a boolean')
    }
    if (options.preventDefault !== undefined && typeof options.preventDefault !== 'boolean') {
      throw new TypeError('preventDefault must be a boolean')
    }

    const target = options.target === undefined ? defaultTarget() : options.target
    assertTarget(target, 'target')
    const pointerTarget = options.pointerTarget === undefined ? target : options.pointerTarget
    assertTarget(pointerTarget, 'pointerTarget')

    this.gamepads =
      options.gamepads instanceof GamepadManager ?
        options.gamepads
      : new GamepadManager(options.gamepads)
    this.keyboard = options.keyboard ?? new KeyboardState()
    this.pointer = options.pointer ?? new PointerState()
    this.baseMap = new InputMap('base')
    this.preventDefault = options.preventDefault ?? false
    this.target = target
    this.pointerTarget = pointerTarget

    if (options.autoAttach !== false && target) this.attach(target)
  }

  /** Number of connected gamepads. */
  get gamepadCount(): number {
    return this.gamepads.count
  }

  /** Whether keyboard/pointer listeners or the Gamepad API are available. */
  get isSupported(): boolean {
    return this.target !== null || this.gamepads.isSupported
  }

  /** Topmost active context, or `null` when only the base map is active. */
  get context(): InputContext | null {
    return this.contexts.length > 0 ? this.contexts[this.contexts.length - 1] : null
  }

  /** Number of stacked contexts. */
  get contextCount(): number {
    return this.contexts.length
  }

  /** Active contexts, bottom to top. Treat the array as read-only. */
  get activeContexts(): readonly InputContext[] {
    return this.contexts
  }

  /**
   * Starts listening for keyboard, pointer and gamepad events.
   *
   * @param target Event target; defaults to the constructor target or
   * `globalThis` in browsers.
   */
  attach(target?: EventTarget): void {
    const resolved = target ?? this.target ?? defaultTarget()
    if (!resolved) return
    assertTarget(resolved, 'target')
    this.detach()
    resolved.addEventListener('keydown', this.handleKeyDown)
    resolved.addEventListener('keyup', this.handleKeyUp)
    resolved.addEventListener('blur', this.handleBlur)
    this.target = resolved
    const pointerTarget = this.pointerTarget ?? resolved
    this.pointerTarget = pointerTarget
    if (pointerTarget) this.pointer.attach(pointerTarget)
    this.gamepads.attach(resolved)
    this.attached = true
  }

  /** Removes every listener installed by {@link attach}. */
  detach(): void {
    if (!this.attached) return
    const target = this.target
    if (target) {
      target.removeEventListener('keydown', this.handleKeyDown)
      target.removeEventListener('keyup', this.handleKeyUp)
      target.removeEventListener('blur', this.handleBlur)
    }
    this.pointer.detach()
    this.gamepads.detach()
    this.attached = false
  }

  /**
   * Samples gamepads and commits keyboard/pointer edges. Call once per frame
   * before reading actions.
   *
   * @param now Timestamp in milliseconds; defaults to `performance.now()`.
   */
  update(now: number = nowMs()): void {
    this.snapshotAxes()
    this.gamepads.poll(now)
    this.keyboard.commit()
    this.pointer.commit()
  }

  /** Alias of {@link update}. */
  poll(now: number = nowMs()): void {
    this.update(now)
  }

  /** Registers (or replaces) an action in the base map. */
  bind(action: string, ...bindings: Array<InputBinding | readonly InputBinding[]>): this {
    this.baseMap.bind(action, ...bindings)
    return this
  }

  /** Removes an action from the base map. */
  unbind(action: string): boolean {
    return this.baseMap.unbind(action)
  }

  /** Removes every base action. Contexts are left untouched. */
  clearBindings(): void {
    this.baseMap.clear()
  }

  /** Pushes a context on top of the stack. */
  pushContext(context: InputContext): this {
    if (!(context instanceof InputContext)) {
      throw new TypeError('pushContext expects an InputContext')
    }
    this.contexts.push(context)
    return this
  }

  /** Removes the topmost context and returns it, or `null` when empty. */
  popContext(): InputContext | null {
    return this.contexts.pop() ?? null
  }

  /** Replaces the whole context stack with `context` (or clears it). */
  setContext(context: InputContext | null): this {
    if (context !== null && !(context instanceof InputContext)) {
      throw new TypeError('setContext expects an InputContext or null')
    }
    this.contexts.length = 0
    if (context) this.contexts.push(context)
    return this
  }

  /** Whether any binding of an action is currently held. */
  isPressed(action: string): boolean {
    const bindings = this.resolveBindings(action)
    if (!bindings) return false
    for (let i = 0; i < bindings.length; i++) {
      if (this.bindingPressed(bindings[i])) return true
    }
    return false
  }

  /** Whether any binding of an action went down since the previous update. */
  isJustPressed(action: string): boolean {
    const bindings = this.resolveBindings(action)
    if (!bindings) return false
    for (let i = 0; i < bindings.length; i++) {
      if (this.bindingJustPressed(bindings[i])) return true
    }
    return false
  }

  /** Whether any binding of an action went up since the previous update. */
  isJustReleased(action: string): boolean {
    const bindings = this.resolveBindings(action)
    if (!bindings) return false
    for (let i = 0; i < bindings.length; i++) {
      if (this.bindingJustReleased(bindings[i])) return true
    }
    return false
  }

  /**
   * Sum of every binding of an action, clamped to `[-1, 1]`.
   *
   * Digital bindings contribute `0` or their `scale`; analog axes contribute
   * their deadzoned value. Unmapped actions return `0`.
   */
  getAxis(action: string): number {
    const bindings = this.resolveBindings(action)
    if (!bindings) return 0
    let value = 0
    for (let i = 0; i < bindings.length; i++) value += this.bindingValue(bindings[i])
    return (
      value < -1 ? -1
      : value > 1 ? 1
      : value
    )
  }

  /**
   * Reads two actions as a 2D vector. Reuses {@link vector} unless `out` is
   * provided, so calling it every frame allocates nothing.
   */
  getVector(xAction: string, yAction: string, out: Vector2 = this.vector): Vector2 {
    out.x = this.getAxis(xAction)
    out.y = this.getAxis(yAction)
    return out
  }

  /** Clears keyboard/pointer state and axis history. */
  reset(): void {
    this.keyboard.clear()
    this.pointer.reset()
    this.previousAxis.clear()
  }

  private resolveBindings(action: string): readonly InputBinding[] | null {
    for (let i = this.contexts.length - 1; i >= 0; i--) {
      const bindings = this.contexts[i].map.get(action)
      if (bindings) return bindings
    }
    return this.baseMap.get(action)
  }

  private resolvePad(index: number | null): PadState | null {
    if (index !== null) return this.gamepads.get(index)
    for (let slot = 0; slot < this.gamepads.maxPads; slot++) {
      const pad = this.gamepads.getSlot(slot)
      if (pad) return pad
    }
    return null
  }

  private gamepadAxisValue(binding: GamepadAxisBinding): number {
    const pad = this.resolvePad(binding.pad)
    if (!pad) return 0
    const raw = pad[binding.axis]
    const value = Number.isFinite(raw) ? raw : 0
    const gated = Math.abs(value) <= binding.deadzone ? 0 : value
    return gated * binding.scale
  }

  private gamepadButtonValue(binding: InputBinding): number {
    if (binding.device !== 'gamepad' || 'axis' in binding) return 0
    const pad = this.resolvePad(binding.pad)
    if (!pad) return 0
    const value = pad.buttonValue(binding.button)
    return Number.isFinite(value) ? value * binding.scale : 0
  }

  private bindingValue(binding: InputBinding): number {
    if (binding.device === 'keyboard') {
      return this.keyboard.isDown(binding.code) ? binding.scale : 0
    }
    if (binding.device === 'pointer') {
      if ('axis' in binding) return this.pointer.axis(binding.axis) * binding.scale
      return this.pointer.isDown(binding.button) ? binding.scale : 0
    }
    if (isGamepadAxis(binding)) return this.gamepadAxisValue(binding)
    return this.gamepadButtonValue(binding)
  }

  private bindingPressed(binding: InputBinding): boolean {
    if (binding.device === 'keyboard') return this.keyboard.isDown(binding.code)
    if (binding.device === 'pointer') {
      if ('axis' in binding) return Math.abs(this.pointer.axis(binding.axis)) > 0.5
      return this.pointer.isDown(binding.button)
    }
    if (isGamepadAxis(binding)) return Math.abs(this.gamepadAxisValue(binding)) > 0.5
    const pad = this.resolvePad(binding.pad)
    return pad ? pad.isPressed(binding.button) : false
  }

  private bindingJustPressed(binding: InputBinding): boolean {
    if (binding.device === 'keyboard') return this.keyboard.isJustPressed(binding.code)
    if (binding.device === 'pointer') {
      if ('axis' in binding) return false
      return this.pointer.isJustPressed(binding.button)
    }
    if (isGamepadAxis(binding)) {
      const previous = this.previousAxis.get(binding) ?? 0
      return previous <= 0.5 && this.gamepadAxisValue(binding) > 0.5
    }
    const pad = this.resolvePad(binding.pad)
    return pad ? pad.isJustPressed(binding.button) : false
  }

  private bindingJustReleased(binding: InputBinding): boolean {
    if (binding.device === 'keyboard') return this.keyboard.isJustReleased(binding.code)
    if (binding.device === 'pointer') {
      if ('axis' in binding) return false
      return this.pointer.isJustReleased(binding.button)
    }
    if (isGamepadAxis(binding)) {
      const previous = this.previousAxis.get(binding) ?? 0
      return previous > 0.5 && this.gamepadAxisValue(binding) <= 0.5
    }
    const pad = this.resolvePad(binding.pad)
    return pad ? pad.isJustReleased(binding.button) : false
  }

  private snapshotAxes(): void {
    this.snapshotMap(this.baseMap)
    for (let i = 0; i < this.contexts.length; i++) this.snapshotMap(this.contexts[i].map)
  }

  private snapshotMap(map: InputMap): void {
    map.forEachBinding(binding => {
      if (isGamepadAxis(binding)) this.previousAxis.set(binding, this.gamepadAxisValue(binding))
    })
  }

  private isBoundCode(code: string): boolean {
    if (this.baseMap.hasCode(code)) return true
    for (let i = 0; i < this.contexts.length; i++) {
      if (this.contexts[i].map.hasCode(code)) return true
    }
    return false
  }

  private readonly handleKeyDown = (event: Event): void => {
    const keyboardEvent = event as KeyboardEvent
    if (this.preventDefault && this.isBoundCode(keyboardEvent.code)) {
      if (typeof keyboardEvent.preventDefault === 'function') keyboardEvent.preventDefault()
    }
    this.keyboard.handleKeyDown(keyboardEvent)
  }

  private readonly handleKeyUp = (event: Event): void => {
    this.keyboard.handleKeyUp(event as KeyboardEvent)
  }

  private readonly handleBlur = (): void => {
    this.keyboard.clear()
    this.pointer.reset()
  }
}
