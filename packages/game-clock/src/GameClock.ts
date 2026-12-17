import type { ClockOptions, NowFunction } from './types.js'

const DEFAULT_MAX_DELTA = 0.1

function defaultNow(): NowFunction {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return () => performance.now()
  }
  return () => Date.now()
}

function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite number > 0`)
  }
}

function assertScale(value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError('timeScale must be a finite number >= 0')
  }
}

/**
 * Delta-time clock for game loops: clamped ticks, a scalable time scale,
 * pause/resume, and separate scaled (simulation) vs unscaled (real) totals.
 *
 * Feed it a timestamp every frame with {@link tick}; it returns the scaled
 * delta in seconds, ready to hand to your simulation. A tab switch cannot
 * explode the step, and pausing stops simulation time without stopping real
 * time (so UI timers keep running).
 *
 * @example
 * ```typescript
 * const clock = new GameClock()
 *
 * function frame(now: number) {
 *   const dt = clock.tick(now)
 *   update(dt) // scaled, clamped
 *   requestAnimationFrame(frame)
 * }
 * ```
 */
export class GameClock {
  readonly #maxDelta: number
  readonly #now: NowFunction
  #last = -1
  #time = 0
  #unscaledTime = 0
  #delta = 0
  #unscaledDelta = 0
  #timeScale: number
  #paused = false
  #frame = 0

  constructor(options: ClockOptions = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('GameClock options must be an object')
    }
    const maxDelta = options.maxDelta ?? DEFAULT_MAX_DELTA
    assertPositive(maxDelta, 'maxDelta')
    const timeScale = options.timeScale ?? 1
    assertScale(timeScale)
    if (options.now !== undefined && typeof options.now !== 'function') {
      throw new TypeError('now must be a function')
    }
    this.#maxDelta = maxDelta
    this.#timeScale = timeScale
    this.#now = options.now ?? defaultNow()
  }

  /** Accumulated simulation time in seconds (scaled, excludes paused time). */
  get time(): number {
    return this.#time
  }

  /** Accumulated real time in seconds — ignores pause and time scale. */
  get unscaledTime(): number {
    return this.#unscaledTime
  }

  /** Scaled delta returned by the last {@link tick}, in seconds. */
  get delta(): number {
    return this.#delta
  }

  /** Raw (unscaled) delta of the last tick, in seconds. */
  get unscaledDelta(): number {
    return this.#unscaledDelta
  }

  /** Current time scale; `0` freezes simulation time, `2` runs at double speed. */
  get timeScale(): number {
    return this.#timeScale
  }

  set timeScale(value: number) {
    assertScale(value)
    this.#timeScale = value
  }

  /** Whether the clock is paused. */
  get paused(): boolean {
    return this.#paused
  }

  /** Number of {@link tick} calls so far. */
  get frame(): number {
    return this.#frame
  }

  /** Upper bound for one tick's raw delta, in seconds. */
  get maxDelta(): number {
    return this.#maxDelta
  }

  /**
   * Advance the clock and return the scaled delta in seconds.
   *
   * The raw delta is clamped to `[0, maxDelta]` (a backgrounded tab returns
   * `0` instead of a multi-second jump) and multiplied by `timeScale`. While
   * paused the delta is `0`, but {@link unscaledTime} keeps counting.
   *
   * @param now Timestamp in milliseconds; defaults to the injected time source.
   */
  tick(now: number = this.#now()): number {
    if (!Number.isFinite(now)) throw new TypeError('tick requires a finite timestamp')
    if (this.#last < 0) {
      // First tick only establishes the origin.
      this.#last = now
      this.#delta = 0
      this.#unscaledDelta = 0
      this.#frame++
      return 0
    }
    let raw = (now - this.#last) / 1000
    this.#last = now
    if (!(raw > 0)) raw = 0
    else if (raw > this.#maxDelta) raw = this.#maxDelta

    this.#unscaledDelta = raw
    this.#unscaledTime += raw
    this.#delta = this.#paused ? 0 : raw * this.#timeScale
    this.#time += this.#delta
    this.#frame++
    return this.#delta
  }

  /** Freeze simulation time. Idempotent; does not fire callbacks. */
  pause(): void {
    this.#paused = true
  }

  /** Resume simulation time from where it paused. Idempotent. */
  resume(): void {
    this.#paused = false
  }

  /** Flip the paused state and report the new value. */
  togglePause(): boolean {
    this.#paused = !this.#paused
    return this.#paused
  }

  /**
   * Zero both totals and the deltas, and restart the origin from the current
   * timestamp. Does not change `timeScale` or the paused state.
   */
  reset(now: number = this.#now()): void {
    if (!Number.isFinite(now)) throw new TypeError('reset requires a finite timestamp')
    this.#last = now
    this.#time = 0
    this.#unscaledTime = 0
    this.#delta = 0
    this.#unscaledDelta = 0
    this.#frame = 0
  }
}
