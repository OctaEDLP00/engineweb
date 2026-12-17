import type {
  AnyEventListener,
  EmitArgs,
  EventBusOptions,
  EventKey,
  EventListener,
  EventMap,
} from './types.js'

/**
 * Internal listener shape. A `never` parameter makes it a supertype of every
 * concrete listener (parameters are contravariant), so the bus can store
 * heterogeneous handlers without `any` or per-event casts.
 */
type ErasedListener = (payload: never) => void
type ErasedAnyListener = (type: never, payload: never) => void

function assertType(type: string): void {
  if (typeof type !== 'string' || type.length === 0) {
    throw new TypeError('event type must be a non-empty string')
  }
}

function assertListener(listener: unknown): void {
  if (typeof listener !== 'function') {
    throw new TypeError('listener must be a function')
  }
}

/**
 * Typed publish/subscribe bus for game systems.
 *
 * Decouple producers from consumers: gameplay emits `'player-died'`, the HUD
 * and the audio system each subscribe, and neither knows about the other.
 * Events are typed through the map you pass to the constructor, so a typo in
 * the event name or payload fails at compile time.
 *
 * Design points:
 *
 * - **`emit` never throws.** A listener that explodes is reported through
 *   `onError` (or `console.error`) and the remaining listeners still run —
 *   one broken system cannot take down the frame.
 * - **Mutation-safe iteration.** Listeners may subscribe or unsubscribe
 *   during an emit: removals are tombstoned until the dispatch finishes, and
 *   listeners added mid-emit first fire on the *next* event.
 * - **Zero-GC dispatch.** Steady-state `emit` walks pre-existing arrays with
 *   indices — no slices, no spreads, no closures.
 *
 * @example
 * ```typescript
 * interface GameEvents {
 *   'player-died': { reason: string }
 *   respawn: void
 * }
 *
 * const bus = new EventBus<GameEvents>()
 *
 * const off = bus.on('player-died', event => hud.show(event.reason))
 * bus.once('respawn', () => audio.play('revive'))
 * bus.emit('player-died', { reason: 'lava' })
 * bus.emit('respawn')
 * off()
 * ```
 */
export class EventBus<E = EventMap> {
  readonly #listeners = new Map<string, Array<ErasedListener>>()
  readonly #anyListeners: Array<ErasedAnyListener> = []
  // One permanent entry per event type (0 = idle). Never deleted, so Map
  // access stays allocation-free in the emit hot path.
  readonly #depths = new Map<string, number>()
  readonly #onceWrappers = new WeakMap<ErasedListener, ErasedListener>()
  readonly #onError: EventBusOptions['onError']
  #anyDepth = 0

  constructor(options: EventBusOptions = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('EventBus options must be an object')
    }
    if (options.onError !== undefined && typeof options.onError !== 'function') {
      throw new TypeError('onError must be a function')
    }
    this.#onError = options.onError
  }

  /**
   * Subscribe to one event.
   *
   * @returns An idempotent unsubscribe function (the idiomatic way to clean
   *   up; {@link off} is the equivalent for stored references).
   */
  on<K extends EventKey<E>>(type: K, listener: EventListener<E, K>): () => void {
    assertType(type)
    assertListener(listener)
    let bucket = this.#listeners.get(type)
    if (bucket === undefined) {
      bucket = []
      this.#listeners.set(type, bucket)
    }
    bucket.push(listener as ErasedListener)
    return () => {
      this.off(type, listener)
    }
  }

  /**
   * Subscribe to the next occurrence only. The listener removes itself
   * *before* running, so a `once` handler that re-emits its own event cannot
   * fire itself twice.
   */
  once<K extends EventKey<E>>(type: K, listener: EventListener<E, K>): () => void {
    assertType(type)
    assertListener(listener)
    const wrapper = ((payload: never): void => {
      this.off(type, wrapper as unknown as EventListener<E, K>)
      ;(listener as ErasedListener)(payload)
    }) as ErasedListener
    this.#onceWrappers.set(listener as ErasedListener, wrapper)
    return this.on(type, wrapper as unknown as EventListener<E, K>)
  }

  /**
   * Unsubscribe `listener` from `type`.
   *
   * Accepts either the original listener (for `once` registrations) or the
   * wrapper. Safe to call during an emit — the slot becomes a tombstone and
   * the remaining listeners still run.
   *
   * @returns Whether a listener was actually removed.
   */
  off<K extends EventKey<E>>(type: K, listener: EventListener<E, K>): boolean {
    assertType(type)
    assertListener(listener)
    const bucket = this.#listeners.get(type)
    if (bucket === undefined) return false
    const target =
      this.#onceWrappers.get(listener as ErasedListener) ?? (listener as ErasedListener)
    const index = bucket.indexOf(target)
    if (index < 0) return false
    if ((this.#depths.get(type) ?? 0) > 0) bucket[index] = undefined
    else bucket.splice(index, 1)
    if (target !== listener) this.#onceWrappers.delete(listener as ErasedListener)
    return true
  }

  /** Whether `listener` is currently subscribed to `type`. */
  has<K extends EventKey<E>>(type: K, listener: EventListener<E, K>): boolean {
    assertType(type)
    assertListener(listener)
    const bucket = this.#listeners.get(type)
    if (bucket === undefined) return false
    const target =
      this.#onceWrappers.get(listener as ErasedListener) ?? (listener as ErasedListener)
    return bucket.includes(target)
  }

  /**
   * Subscribe to **every** event. Wildcard listeners run after the specific
   * ones, in registration order.
   *
   * @returns An idempotent unsubscribe function.
   */
  onAny(listener: AnyEventListener<E>): () => void {
    assertListener(listener)
    this.#anyListeners.push(listener as ErasedAnyListener)
    return () => {
      this.offAny(listener)
    }
  }

  /** Unsubscribe a wildcard listener. Safe during an emit. */
  offAny(listener: AnyEventListener<E>): boolean {
    assertListener(listener)
    const index = this.#anyListeners.indexOf(listener as ErasedAnyListener)
    if (index < 0) return false
    if (this.#anyDepth > 0) this.#anyListeners[index] = undefined
    else this.#anyListeners.splice(index, 1)
    return true
  }

  /**
   * Publish an event to every subscriber.
   *
   * @returns How many listeners ran (specific + wildcard).
   * @throws `TypeError` when the type is not a non-empty string. Listener
   *   failures never reach the caller — see `onError`.
   */
  emit<K extends EventKey<E>>(type: K, ...args: EmitArgs<E, K>): number {
    assertType(type)
    const payload = args[0] as E[K]
    let count = 0

    const bucket = this.#listeners.get(type)
    if (bucket !== undefined) count += this.#dispatch(bucket, type, payload)

    if (this.#anyListeners.length > 0) count += this.#dispatchAny(type, payload)

    return count
  }

  /**
   * Live listeners for one event, or for **all** events when `type` is
   * omitted (wildcards included).
   */
  listenerCount(type?: EventKey<E>): number {
    if (type !== undefined) {
      assertType(type)
      const bucket = this.#listeners.get(type)
      if (bucket === undefined) return 0
      let count = 0
      for (let i = 0; i < bucket.length; i++) if (bucket[i] !== undefined) count++
      return count
    }
    let count = 0
    for (const bucket of this.#listeners.values()) {
      for (let i = 0; i < bucket.length; i++) if (bucket[i] !== undefined) count++
    }
    for (let i = 0; i < this.#anyListeners.length; i++) {
      if (this.#anyListeners[i] !== undefined) count++
    }
    return count
  }

  /** Remove every listener of one event, or of all events when omitted. */
  clear(type?: EventKey<E>): void {
    if (type !== undefined) {
      assertType(type)
      const bucket = this.#listeners.get(type)
      if (bucket === undefined) return
      if ((this.#depths.get(type) ?? 0) > 0) {
        // Mid-dispatch: tombstone instead of detaching the array being read.
        for (let i = 0; i < bucket.length; i++) bucket[i] = undefined
      } else {
        this.#listeners.delete(type)
      }
      return
    }
    for (const [key, bucket] of this.#listeners) {
      if ((this.#depths.get(key) ?? 0) > 0) {
        for (let i = 0; i < bucket.length; i++) bucket[i] = undefined
      } else {
        this.#listeners.delete(key)
      }
    }
    if (this.#anyDepth > 0) {
      for (let i = 0; i < this.#anyListeners.length; i++) this.#anyListeners[i] = undefined
    } else {
      this.#anyListeners.length = 0
    }
  }

  #dispatch(bucket: Array<ErasedListener>, type: string, payload: unknown): number {
    const depth = (this.#depths.get(type) ?? 0) + 1
    this.#depths.set(type, depth)
    // Listeners added during this dispatch are beyond `end`: they wait for
    // the next event.
    const end = bucket.length
    let count = 0
    try {
      for (let i = 0; i < end; i++) {
        const listener = bucket[i]
        if (listener === undefined) continue // tombstone: removed mid-emit
        count++
        try {
          listener(payload as never)
        } catch (error) {
          this.#report(error, type, listener)
        }
      }
    } finally {
      if (depth === 1) {
        this.#depths.set(type, 0)
        this.#compact(bucket)
      } else {
        this.#depths.set(type, depth - 1)
      }
    }
    return count
  }

  #dispatchAny(type: string, payload: unknown): number {
    this.#anyDepth++
    const end = this.#anyListeners.length
    let count = 0
    try {
      for (let i = 0; i < end; i++) {
        const listener = this.#anyListeners[i]
        if (listener === undefined) continue
        count++
        try {
          ;(listener as (t: string, p: unknown) => void)(type, payload)
        } catch (error) {
          this.#report(error, type, listener)
        }
      }
    } finally {
      this.#anyDepth--
      if (this.#anyDepth === 0) this.#compactAny()
    }
    return count
  }

  /** Drop tombstones in place; truncating an array does not allocate. */
  #compact(bucket: Array<ErasedListener>): void {
    let write = 0
    for (let read = 0; read < bucket.length; read++) {
      const listener = bucket[read]
      if (listener !== undefined) {
        bucket[write] = listener
        write++
      }
    }
    bucket.length = write
  }

  #compactAny(): void {
    let write = 0
    for (let read = 0; read < this.#anyListeners.length; read++) {
      const listener = this.#anyListeners[read]
      if (listener !== undefined) {
        this.#anyListeners[write] = listener
        write++
      }
    }
    this.#anyListeners.length = write
    this.#anyDepth = 0
  }

  #report(error: unknown, type: string, listener: unknown): void {
    if (this.#onError !== undefined) {
      this.#onError(error, type, listener)
      return
    }
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error(`[event-bus] listener for "${type}" threw:`, error)
    }
  }
}
