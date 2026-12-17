import type { InputBinding } from './types/index.js'

function assertAction(action: string): void {
  if (typeof action !== 'string' || action.length === 0) {
    throw new TypeError('action must be a non-empty string')
  }
}

function assertBinding(binding: InputBinding): void {
  if (!binding || typeof binding !== 'object') {
    throw new TypeError('invalid input binding')
  }
  const device = binding.device
  if (device !== 'keyboard' && device !== 'pointer' && device !== 'gamepad') {
    throw new TypeError('invalid input binding device')
  }
}

function flatten(bindings: Array<InputBinding | readonly InputBinding[]>): Array<InputBinding> {
  const flat: Array<InputBinding> = []
  for (let i = 0; i < bindings.length; i++) {
    const item = bindings[i]
    if (Array.isArray(item)) {
      for (let j = 0; j < item.length; j++) {
        assertBinding(item[j])
        flat.push(item[j])
      }
    } else {
      assertBinding(item)
      flat.push(item)
    }
  }
  return flat
}

/**
 * A named set of action → bindings. Maps are plain data: bindings are copied
 * when registered, so mutating the source array afterwards has no effect.
 *
 * @example
 * ```typescript
 * const map = new InputMap('gameplay')
 * map.bind('jump', keyboard('Space'), gamepadButton(Button.South))
 * map.bind('move-left', [keyboard('KeyA'), keyboard('ArrowLeft')])
 * ```
 */
export class InputMap {
  /** Optional human-readable name. */
  readonly name: string

  private readonly actions = new Map<string, readonly InputBinding[]>()

  constructor(name = 'default') {
    if (typeof name !== 'string' || name.length === 0) {
      throw new TypeError('map name must be a non-empty string')
    }
    this.name = name
  }

  /** Number of actions registered in this map. */
  get size(): number {
    return this.actions.size
  }

  /**
   * Registers (or replaces) the bindings of an action. Accepts either a single
   * array or variadic bindings.
   *
   * @throws {TypeError} When the action or a binding is invalid.
   * @throws {RangeError} When no binding is provided.
   */
  bind(action: string, ...bindings: Array<InputBinding | readonly InputBinding[]>): this {
    assertAction(action)
    const flat = flatten(bindings)
    if (flat.length === 0) throw new RangeError('an action needs at least one binding')
    this.actions.set(action, flat)
    return this
  }

  /** Alias of {@link bind} with rebinding semantics. */
  rebind(action: string, ...bindings: Array<InputBinding | readonly InputBinding[]>): this {
    return this.bind(action, ...bindings)
  }

  /** Removes an action. Returns `true` when it existed. */
  unbind(action: string): boolean {
    return this.actions.delete(action)
  }

  /** Bindings of an action, or `null` when the action is not mapped. */
  get(action: string): readonly InputBinding[] | null {
    return this.actions.get(action) ?? null
  }

  /** Whether the action is mapped. */
  has(action: string): boolean {
    return this.actions.has(action)
  }

  /** Removes every action. */
  clear(): void {
    this.actions.clear()
  }

  /** Visits every action and its bindings. */
  forEach(callback: (bindings: readonly InputBinding[], action: string) => void): void {
    for (const [action, bindings] of this.actions) callback(bindings, action)
  }

  /** Visits every binding in the map, without allocating an intermediate array. */
  forEachBinding(callback: (binding: InputBinding) => void): void {
    for (const bindings of this.actions.values()) {
      for (let i = 0; i < bindings.length; i++) callback(bindings[i])
    }
  }

  /** Whether a keyboard code is used by any action. */
  hasCode(code: string): boolean {
    for (const bindings of this.actions.values()) {
      for (let i = 0; i < bindings.length; i++) {
        const binding = bindings[i]
        if (binding.device === 'keyboard' && binding.code === code) return true
      }
    }
    return false
  }
}
