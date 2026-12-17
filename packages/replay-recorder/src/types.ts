/** One recorded input sample at a simulation tick. */
export interface ReplayFrame<T> {
  /** Simulation tick the sample belongs to. Non-negative integer. */
  tick: number
  /** The recorded state — stored **by reference** unless the recorder clones. */
  data: T
}

/**
 * Free-form replay metadata: level name, player, build number, RNG seed…
 * Must be JSON-serializable to survive {@link serializeReplay}.
 */
export interface ReplayMeta {
  /** Human-readable replay name. */
  name?: string
  /** When the replay was recorded, in milliseconds (`Date.now()`). */
  createdAt?: number
  /** Simulation ticks per second (e.g. `60`), for wall-clock conversion. */
  tickRate?: number
  [key: string]: unknown
}

/** A complete recording: format version, metadata and strictly ordered frames. */
export interface Replay<T> {
  /** Format version — {@link REPLAY_FORMAT_VERSION} when written by this package. */
  version: number
  meta: ReplayMeta
  /** Frames in strictly increasing tick order. */
  frames: Array<ReplayFrame<T>>
}

/** What {@link InputRecorder} does when it reaches `capacity`. */
export type OverflowMode = 'throw' | 'drop-oldest'

export interface InputRecorderOptions<T> {
  /**
   * Maximum frames kept. Positive integer; omit for unbounded growth
   * (the array grows amortized). When set, pick together with `overflow`.
   */
  capacity?: number
  /**
   * Behavior at `capacity`: `'throw'` (default) refuses the record so no
   * input is lost silently; `'drop-oldest'` evicts the oldest frame and
   * counts it in {@link InputRecorder.dropped} — a rolling window for long
   * sessions.
   */
  overflow?: OverflowMode
  /** Replay metadata written into every {@link InputRecorder.snapshot}. */
  meta?: ReplayMeta
  /**
   * Copy function applied to each recorded value. Frames hold **references**
   * by default — record fresh values (or primitives, which are copied by
   * value) and never mutate them afterwards. Pass e.g. `data => ({ ...data })`
   * when you record a reused mutable object.
   */
  clone?: (data: T) => T
}
