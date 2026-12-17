import { InputMap } from './InputMap.js'
import type { InputBinding } from './types/index.js'

/**
 * A named layer of bindings. Contexts are pushed onto an {@link InputManager}
 * so a menu, a vehicle or a cutscene can override actions without touching the
 * base map. The most recently pushed context wins; actions it does not define
 * fall back to lower contexts and finally to the base map.
 *
 * @example
 * ```typescript
 * const gameplay = new InputContext('gameplay')
 * gameplay.bind('jump', keyboard('Space'))
 *
 * const menu = new InputContext('menu')
 * menu.bind('accept', keyboard('Enter'))
 *
 * input.pushContext(menu) // gameplay bindings still resolve as fallback
 * input.popContext()
 * ```
 */
export class InputContext {
  /** Human-readable context name. */
  readonly name: string
  /** Bindings owned by this context. */
  readonly map: InputMap

  constructor(name: string, map?: InputMap) {
    if (typeof name !== 'string' || name.length === 0) {
      throw new TypeError('context name must be a non-empty string')
    }
    this.name = name
    this.map = map ?? new InputMap(name)
  }

  /** Registers (or replaces) the bindings of an action in this context. */
  bind(action: string, ...bindings: Array<InputBinding | readonly InputBinding[]>): this {
    this.map.bind(action, ...bindings)
    return this
  }

  /** Removes an action from this context. */
  unbind(action: string): boolean {
    return this.map.unbind(action)
  }

  /** Whether this context defines an action. */
  has(action: string): boolean {
    return this.map.has(action)
  }
}
