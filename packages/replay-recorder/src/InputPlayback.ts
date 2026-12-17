import type { Replay, ReplayFrame } from './types.js'
import { validateReplay } from './validate.js'

function assertTick(tick: number): void {
  if (!Number.isInteger(tick) || tick < 0) {
    throw new RangeError('tick must be a non-negative integer')
  }
}

/**
 * Deterministic playback of a {@link Replay}: binary-searched state lookups
 * per simulation tick plus a cursor for stepping through frames one by one.
 *
 * Two complementary models:
 *
 * - **Re-simulation** (the deterministic kind): query `stateAt(tick)` inside
 *   your fixed-step loop — the cursor is irrelevant, the lookup is pure and
 *   O(log n).
 * - **Stepping** (debug overlays, frame-by-frame viewers): `seek()` /
 *   `seekTick()` the cursor and pull `next()` until `done`.
 *
 * @example
 * ```typescript
 * const playback = new InputPlayback(parseReplay<Uint16Array>(savedJson))
 *
 * // Re-simulate deterministically from tick 0
 * for (let tick = 0; tick <= playback.lastTick; tick++) {
 *   simulate(playback.stateAt(tick)) // undefined before the first frame
 * }
 * ```
 */
export class InputPlayback<T> {
  readonly #replay: Replay<T>
  #index = 0

  /**
   * @param replay A well-formed {@link Replay} — validated at construction
   *   (use {@link parseReplay} for JSON coming from disk or the network).
   * @throws TypeError when the replay is malformed; RangeError when its
   *   format version is newer than this build supports.
   */
  constructor(replay: Replay<T>) {
    validateReplay(replay)
    this.#replay = replay
  }

  /** The underlying replay (borrowed — treat frames as read-only). */
  get replay(): Replay<T> {
    return this.#replay
  }

  /** Total frames in the replay. */
  get frameCount(): number {
    return this.#replay.frames.length
  }

  /** Cursor position: the index `next()` will return. */
  get index(): number {
    return this.#index
  }

  /** Whether the cursor has passed the last frame. */
  get done(): boolean {
    return this.#index >= this.#replay.frames.length
  }

  /** Tick of the first frame, or `-1` when empty. */
  get firstTick(): number {
    return this.frameCount === 0 ? -1 : this.#replay.frames[0].tick
  }

  /** Tick of the last frame, or `-1` when empty. */
  get lastTick(): number {
    return this.frameCount === 0 ? -1 : this.#replay.frames[this.frameCount - 1].tick
  }

  /** Rewind the cursor to the first frame. */
  reset(): void {
    this.#index = 0
  }

  /**
   * Place the cursor at frame `index` (so `next()` returns it next).
   *
   * @param index Integer in `[0, frameCount]` — `frameCount` means "done".
   * @throws RangeError when out of range.
   */
  seek(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index > this.frameCount) {
      throw new RangeError(`index must be an integer in [0, ${this.frameCount}]`)
    }
    this.#index = index
  }

  /**
   * Place the cursor just **after** every frame with `tick <= tick` — the
   * next `next()` returns the first frame of the following tick. Use it to
   * resume playback mid-replay.
   *
   * @throws RangeError on invalid ticks.
   */
  seekTick(tick: number): void {
    assertTick(tick)
    this.#index = this.#upperBound(tick)
  }

  /**
   * Return the frame under the cursor and advance. Borrowed — do not mutate.
   * @returns `undefined` once the cursor is done (or the replay is empty).
   */
  next(): ReplayFrame<T> | undefined {
    if (this.done) return undefined
    return this.#replay.frames[this.#index++]
  }

  /**
   * Input state in effect at simulation `tick`: the `data` of the latest
   * frame with `frame.tick <= tick` — frames between recordings hold their
   * predecessor's state (input was sampled, not streamed). Pure lookup: the
   * cursor does not move.
   *
   * @returns `undefined` before the first recorded frame.
   * @throws RangeError on invalid ticks.
   */
  stateAt(tick: number): T | undefined {
    assertTick(tick)
    const upper = this.#upperBound(tick)
    return upper === 0 ? undefined : this.#replay.frames[upper - 1].data
  }

  /** Index of the first frame with `frame.tick > tick` (binary search). */
  #upperBound(tick: number): number {
    const frames = this.#replay.frames
    let low = 0
    let high = frames.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (frames[mid].tick <= tick) low = mid + 1
      else high = mid
    }
    return low
  }
}
