import type { FrameMonitorOptions, FrameStats, NowFunction } from './types.js'

const DEFAULT_SAMPLE_SIZE = 120

function defaultNow(): NowFunction {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return () => performance.now()
  }
  return () => Date.now()
}

/**
 * FPS and frame-time tracker backed by a preallocated ring buffer.
 *
 * Call {@link FrameMonitor.tick} once per rendered frame (from your game
 * loop's `render` callback, for example) and read `fps`, `frameTime` or a
 * full {@link FrameStats} snapshot for an on-screen overlay.
 *
 * The window is a fixed `Float64Array` ring: steady-state ticks allocate
 * nothing, and the oldest sample is overwritten once the window is full.
 *
 * @example
 * ```typescript
 * const monitor = new FrameMonitor({ sampleSize: 60 })
 *
 * function render() {
 *   monitor.tick()
 *   overlay.setText(`${monitor.fps.toFixed(0)} fps`)
 * }
 * ```
 */
export class FrameMonitor {
  readonly #durations: Float64Array
  readonly #now: NowFunction
  #cursor = 0
  #count = 0
  #sum = 0
  #last = -1
  #lastFrameTime = 0

  constructor(options: FrameMonitorOptions = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('FrameMonitor options must be an object')
    }
    const sampleSize = options.sampleSize ?? DEFAULT_SAMPLE_SIZE
    if (!Number.isInteger(sampleSize) || sampleSize <= 0) {
      throw new RangeError('sampleSize must be a positive integer')
    }
    if (options.now !== undefined && typeof options.now !== 'function') {
      throw new TypeError('now must be a function')
    }
    this.#durations = new Float64Array(sampleSize)
    this.#now = options.now ?? defaultNow()
  }

  /** Window capacity, in frames. */
  get sampleSize(): number {
    return this.#durations.length
  }

  /** Frames recorded so far (caps at {@link sampleSize}). */
  get samples(): number {
    return this.#count
  }

  /** Duration of the most recent frame, in ms. `0` before the second tick. */
  get lastFrameTime(): number {
    return this.#lastFrameTime
  }

  /** Average frame time over the window, in ms. */
  get avgFrameTime(): number {
    return this.#count === 0 ? 0 : this.#sum / this.#count
  }

  /** Average frames per second over the window. `0` with no samples. */
  get fps(): number {
    const average = this.avgFrameTime
    return average > 0 ? 1000 / average : 0
  }

  /** Shortest frame in the window, in ms. `0` with no samples. */
  get minFrameTime(): number {
    if (this.#count === 0) return 0
    let min = Infinity
    for (let i = 0; i < this.#count; i++) {
      const value = this.#durations[i]
      if (value < min) min = value
    }
    return min
  }

  /** Longest frame in the window, in ms. `0` with no samples. */
  get maxFrameTime(): number {
    let max = 0
    for (let i = 0; i < this.#count; i++) {
      const value = this.#durations[i]
      if (value > max) max = value
    }
    return max
  }

  /** Full snapshot of the window (allocates — for HUD dumps, not per frame). */
  get stats(): FrameStats {
    return {
      samples: this.#count,
      fps: this.fps,
      lastFrameTime: this.#lastFrameTime,
      avgFrameTime: this.avgFrameTime,
      minFrameTime: this.minFrameTime,
      maxFrameTime: this.maxFrameTime,
    }
  }

  /**
   * Record a frame ending at `now` and return the current average FPS.
   *
   * The first call only establishes the origin and returns `0`; negative
   * durations (a backwards clock) are recorded as `0`.
   *
   * @param now Timestamp in milliseconds; defaults to the injected time source.
   * @throws TypeError when `now` is not finite.
   */
  tick(now: number = this.#now()): number {
    if (!Number.isFinite(now)) throw new TypeError('tick requires a finite timestamp')
    if (this.#last < 0) {
      this.#last = now
      this.#lastFrameTime = 0
      return 0
    }
    let duration = now - this.#last
    this.#last = now
    if (!(duration > 0)) duration = 0
    this.#lastFrameTime = duration

    const slot = this.#cursor
    if (this.#count === this.#durations.length) {
      // Window full: `slot` points at the oldest sample, drop it from the sum.
      this.#sum -= this.#durations[slot]
    } else {
      this.#count++
    }
    this.#durations[slot] = duration
    this.#sum += duration
    this.#cursor = (slot + 1) % this.#durations.length
    return this.fps
  }

  /**
   * Count frames in the window at least `thresholdMs` long — the raw material
   * for a "jank" metric (e.g. frames slower than 33 ms ≈ dropped below 30 fps).
   */
  longFrames(thresholdMs: number): number {
    if (!Number.isFinite(thresholdMs) || thresholdMs < 0) {
      throw new RangeError('thresholdMs must be a finite number >= 0')
    }
    let count = 0
    for (let i = 0; i < this.#count; i++) {
      if (this.#durations[i] >= thresholdMs) count++
    }
    return count
  }

  /** Empty the window and forget the origin timestamp. */
  reset(): void {
    this.#durations.fill(0)
    this.#cursor = 0
    this.#count = 0
    this.#sum = 0
    this.#last = -1
    this.#lastFrameTime = 0
  }
}
