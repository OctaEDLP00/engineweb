import type { TimerHandle, TimerOptions } from './types.js'

const DEFAULT_CAPACITY = 64

/**
 * Fixed-capacity timer pool: one-shot and repeating timers driven by the
 * same deltas a {@link GameClock} produces.
 *
 * Storage is preallocated (typed arrays + a pre-filled callback array), so
 * scheduling and firing allocate nothing in steady state — timers come and
 * go every frame in a game without touching the GC.
 *
 * Missed beats are **skipped**, not queued: a 1 s interval that meets a 3.5 s
 * delta fires once and reschedules to the next boundary, so a long stall can
 * never cause a spiral of death.
 *
 * @example
 * ```typescript
 * const timers = new Timers()
 *
 * timers.after(2, () => showTip('pro tip'))
 * const shield = timers.every(0.5, () => regenShield())
 *
 * function frame(dt: number, realDt: number) {
 *   timers.update(dt, realDt)
 * }
 * timers.cancel(shield)
 * ```
 */
export class Timers {
  readonly #capacity: number
  readonly #due: Float64Array
  readonly #interval: Float64Array
  readonly #active: Uint8Array
  readonly #unscaled: Uint8Array
  readonly #generation: Float64Array
  readonly #scheduledEpoch: Float64Array
  readonly #callbacks: Array<() => void>
  readonly #free: Int32Array
  #freeCount: number
  #activeCount = 0
  #epoch = 0
  #scaledTime = 0
  #unscaledTime = 0

  constructor(capacity: number = DEFAULT_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a positive integer')
    }
    this.#capacity = capacity
    this.#due = new Float64Array(capacity)
    this.#interval = new Float64Array(capacity)
    this.#active = new Uint8Array(capacity)
    this.#unscaled = new Uint8Array(capacity)
    this.#generation = new Float64Array(capacity)
    this.#scheduledEpoch = new Float64Array(capacity)
    this.#callbacks = new Array<() => void>(capacity)
    this.#free = new Int32Array(capacity)
    for (let i = 0; i < capacity; i++) this.#free[i] = capacity - 1 - i
    this.#freeCount = capacity
  }

  /** Maximum number of live timers. */
  get capacity(): number {
    return this.#capacity
  }

  /** Currently scheduled timers. */
  get size(): number {
    return this.#activeCount
  }

  /** Whether `handle` points at a live timer. */
  has(handle: TimerHandle): boolean {
    const index = this.#indexOf(handle)
    return index >= 0
  }

  /**
   * Run `callback` once after `delay` seconds.
   *
   * @param delay Seconds until the callback runs; `0` fires on the next update.
   * @throws RangeError when `delay` is negative/non-finite or the pool is full.
   */
  after(delay: number, callback: () => void, options: TimerOptions = {}): TimerHandle {
    return this.#schedule(delay, 0, callback, options, false)
  }

  /**
   * Run `callback` every `interval` seconds until cancelled.
   *
   * @param interval Seconds between runs; must be `> 0`.
   * @throws RangeError when `interval` is not positive/finite or the pool is full.
   */
  every(interval: number, callback: () => void, options: TimerOptions = {}): TimerHandle {
    return this.#schedule(interval, interval, callback, options, true)
  }

  /**
   * Cancel a live timer.
   *
   * @returns `true` when the timer existed (a stale handle returns `false`).
   */
  cancel(handle: TimerHandle): boolean {
    const index = this.#indexOf(handle)
    if (index < 0) return false
    this.#deactivate(index)
    return true
  }

  /** Cancel every timer and reset the elapsed accumulators. */
  clear(): void {
    for (let i = 0; i < this.#capacity; i++) {
      if (this.#active[i]) this.#deactivate(i)
    }
    this.#scaledTime = 0
    this.#unscaledTime = 0
  }

  /**
   * Advance the pool and fire every due timer.
   *
   * @param delta Scaled (simulation) delta in seconds — what `GameClock.tick` returns.
   * @param unscaledDelta Real-time delta in seconds; defaults to `delta`.
   * @returns Number of callbacks fired this update.
   */
  update(delta: number, unscaledDelta: number = delta): number {
    if (!Number.isFinite(delta) || delta < 0) {
      throw new RangeError('delta must be a finite number >= 0')
    }
    if (!Number.isFinite(unscaledDelta) || unscaledDelta < 0) {
      throw new RangeError('unscaledDelta must be a finite number >= 0')
    }
    this.#scaledTime += delta
    this.#unscaledTime += unscaledDelta
    this.#epoch++

    let fired = 0
    for (let index = 0; index < this.#capacity; index++) {
      if (!this.#active[index]) continue
      // Timers scheduled *during* this update wait for the next one.
      if (this.#scheduledEpoch[index] === this.#epoch) continue
      const due = this.#due[index]
      const now = this.#unscaled[index] ? this.#unscaledTime : this.#scaledTime
      if (due > now) continue

      const callback = this.#callbacks[index]
      const interval = this.#interval[index]
      if (interval > 0) {
        // Reschedule to the next future boundary; skip missed beats.
        const missed = Math.floor((now - due) / interval) + 1
        this.#due[index] = due + missed * interval
      } else {
        this.#deactivate(index)
      }
      fired++
      callback()
    }
    return fired
  }

  #schedule(
    delay: number,
    interval: number,
    callback: () => void,
    options: TimerOptions,
    repeating: boolean,
  ): TimerHandle {
    if (!Number.isFinite(delay) || delay < 0) {
      throw new RangeError('delay must be a finite number >= 0')
    }
    if (repeating && !(interval > 0)) {
      throw new RangeError('interval must be a finite number > 0')
    }
    if (typeof callback !== 'function') {
      throw new TypeError('callback must be a function')
    }
    if (options === null || typeof options !== 'object') {
      throw new TypeError('timer options must be an object')
    }
    if (this.#freeCount === 0) {
      throw new RangeError(`timer pool full (capacity ${this.#capacity})`)
    }

    const index = this.#free[--this.#freeCount]
    const generation = this.#generation[index] + 1
    this.#generation[index] = generation
    this.#active[index] = 1
    this.#unscaled[index] = options.unscaled ? 1 : 0
    this.#due[index] = (options.unscaled ? this.#unscaledTime : this.#scaledTime) + delay
    this.#interval[index] = interval
    this.#scheduledEpoch[index] = this.#epoch
    this.#callbacks[index] = callback
    this.#activeCount++
    return generation * this.#capacity + index
  }

  #deactivate(index: number): void {
    this.#active[index] = 0
    this.#callbacks[index] = undefined as unknown as () => void
    this.#free[this.#freeCount++] = index
    this.#activeCount--
  }

  /** Decode a handle back to a live slot index, or `-1` (stale/invalid). */
  #indexOf(handle: TimerHandle): number {
    if (!Number.isSafeInteger(handle) || handle < 0) return -1
    const index = handle % this.#capacity
    const generation = Math.floor(handle / this.#capacity)
    if (!this.#active[index] || this.#generation[index] !== generation) return -1
    return index
  }
}
