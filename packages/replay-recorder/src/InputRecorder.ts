import { REPLAY_FORMAT_VERSION } from './const.js'
import type {
  InputRecorderOptions,
  OverflowMode,
  Replay,
  ReplayFrame,
  ReplayMeta,
} from './types.js'

/**
 * Records tick-stamped input samples for replays and debugging.
 *
 * Call {@link InputRecorder.record} once per **fixed simulation tick** (not
 * per rendered frame — determinism needs a stable clock) with whatever state
 * your simulation consumes: a packed input bitmask, an action snapshot, an
 * AI decision. Ticks must strictly increase, so an ordering bug fails at the
 * recording site instead of corrupting playback later.
 *
 * Steady-state `record` allocates nothing of its own: ticks and data are
 * pushed into pre-grown arrays and frame objects are materialized only when
 * you read one (`frame()`, `snapshot()`). Recording primitives — e.g. a
 * bitmask number — makes the whole path allocation-free.
 *
 * @example
 * ```typescript
 * const recorder = new InputRecorder<number>({
 *   meta: { name: 'boss-fight', tickRate: 60, seed: 42 },
 * })
 *
 * function fixedUpdate(tick: number): void {
 *   const bits = (input.isPressed('jump') ? 1 : 0) | (input.isPressed('fire') ? 2 : 0)
 *   recorder.record(tick, bits) // primitive → zero allocation
 *   simulate(bits)
 * }
 *
 * // Later: serialize for a bug report, or hand snapshot() to InputPlayback.
 * const json = serializeReplay(recorder.snapshot())
 * ```
 */
export class InputRecorder<T> {
  readonly #ticks: Array<number>
  readonly #data: Array<T>
  readonly #capacity: number | undefined
  readonly #overflow: OverflowMode
  readonly #clone: ((data: T) => T) | undefined
  readonly #meta: ReplayMeta
  #dropped = 0

  /**
   * @param options See {@link InputRecorderOptions}.
   * @throws TypeError for a malformed options object, `overflow`, `meta` or `clone`.
   * @throws RangeError for a `capacity` that is not a positive integer.
   */
  constructor(options: InputRecorderOptions<T> = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('InputRecorder expects an options object')
    }
    const { capacity, overflow, meta, clone } = options
    if (capacity !== undefined && (!Number.isInteger(capacity) || capacity < 1)) {
      throw new RangeError('capacity must be a positive integer')
    }
    if (overflow !== undefined && overflow !== 'throw' && overflow !== 'drop-oldest') {
      throw new TypeError("overflow must be 'throw' or 'drop-oldest'")
    }
    if (meta !== undefined && (typeof meta !== 'object' || meta === null || Array.isArray(meta))) {
      throw new TypeError('meta must be an object')
    }
    if (clone !== undefined && typeof clone !== 'function') {
      throw new TypeError('clone must be a function')
    }
    this.#ticks = []
    this.#data = []
    this.#capacity = capacity
    this.#overflow = overflow ?? 'throw'
    this.#clone = clone
    this.#meta = meta ?? {}
  }

  /** Frames currently recorded. */
  get length(): number {
    return this.#ticks.length
  }

  /** Configured capacity, or `Infinity` when unbounded. */
  get capacity(): number {
    return this.#capacity ?? Number.POSITIVE_INFINITY
  }

  /** Frames evicted by `overflow: 'drop-oldest'` (always `0` with `'throw'`). */
  get dropped(): number {
    return this.#dropped
  }

  /** Tick of the first frame, or `-1` when empty. */
  get firstTick(): number {
    return this.#ticks.length === 0 ? -1 : this.#ticks[0]
  }

  /** Tick of the last frame, or `-1` when empty. */
  get lastTick(): number {
    return this.#ticks.length === 0 ? -1 : this.#ticks[this.#ticks.length - 1]
  }

  /** Live metadata object — set `createdAt`/`name` before snapshotting. */
  get meta(): ReplayMeta {
    return this.#meta
  }

  /**
   * Append the input state of simulation tick `tick`.
   *
   * @param tick Non-negative integer, **strictly greater** than the previous
   *   recorded tick.
   * @param data Stored by reference unless a `clone` option was given.
   * @throws RangeError on invalid or non-increasing ticks, and when a
   *   `capacity`-bounded recorder with `overflow: 'throw'` is full.
   */
  record(tick: number, data: T): void {
    if (!Number.isInteger(tick) || tick < 0) {
      throw new RangeError('tick must be a non-negative integer')
    }
    const last = this.#ticks.length - 1
    if (last >= 0 && tick <= this.#ticks[last]) {
      throw new RangeError(`ticks must strictly increase: ${tick} follows ${this.#ticks[last]}`)
    }
    if (this.#capacity !== undefined && this.#ticks.length === this.#capacity) {
      if (this.#overflow === 'throw') {
        throw new RangeError(`replay capacity exceeded (${this.#capacity} frames)`)
      }
      this.#ticks.shift()
      this.#data.shift()
      this.#dropped++
    }
    this.#ticks.push(tick)
    this.#data.push(this.#clone !== undefined ? this.#clone(data) : data)
  }

  /**
   * Materialize frame `index` as `{ tick, data }`, or `undefined` when the
   * index is out of range. Allocates — for inspection, not per-tick use.
   */
  frame(index: number): ReplayFrame<T> | undefined {
    if (!Number.isInteger(index) || index < 0 || index >= this.#ticks.length) return undefined
    return { tick: this.#ticks[index], data: this.#data[index] }
  }

  /** Drop every recorded frame (metadata and `dropped` are kept). */
  clear(): void {
    this.#ticks.length = 0
    this.#data.length = 0
    this.#dropped = 0
  }

  /**
   * Freeze the recording into an independent {@link Replay}: later `record`
   * calls do not affect it. Allocates — call it when the recording ends, not
   * per tick.
   */
  snapshot(): Replay<T> {
    const frames: Array<ReplayFrame<T>> = new Array(this.#ticks.length)
    for (let i = 0; i < frames.length; i++) {
      frames[i] = { tick: this.#ticks[i], data: this.#data[i] }
    }
    return { version: REPLAY_FORMAT_VERSION, meta: { ...this.#meta }, frames }
  }
}
