/** Function returning a monotonic timestamp in milliseconds. */
export type NowFunction = () => number

export interface FrameMonitorOptions {
  /**
   * Number of recent frames kept in the ring buffer. Positive integer.
   * Defaults to `120` (two seconds at 60 Hz): larger windows smooth the
   * average but react slower to changes.
   */
  sampleSize?: number
  /** Time source in milliseconds. Defaults to `performance.now()`. */
  now?: NowFunction
}

/** Snapshot of the frame-time window, in milliseconds. */
export interface FrameStats {
  /** Frames recorded in the window. */
  samples: number
  /** Average frames per second over the window. `0` with no samples. */
  fps: number
  /** Duration of the most recent frame. */
  lastFrameTime: number
  /** Average frame time over the window. */
  avgFrameTime: number
  /** Shortest frame in the window. `0` with no samples. */
  minFrameTime: number
  /** Longest frame in the window. `0` with no samples. */
  maxFrameTime: number
}

export interface ProfilerOptions {
  /** Time source in milliseconds. Defaults to `performance.now()`. */
  now?: NowFunction
  /**
   * When `false`, `begin`/`end`/`measure` become no-ops (still validated).
   * Defaults to `true`. Flip it at runtime to profile only when the debug
   * overlay is open.
   */
  enabled?: boolean
}

/** Aggregated timing for one named profiler section. */
export interface SectionStats {
  name: string
  /** Number of completed scopes. */
  calls: number
  /** Sum of all durations, in milliseconds. */
  total: number
  /** Shortest recorded duration. `0` with no calls. */
  min: number
  /** Longest recorded duration. */
  max: number
  /** Duration of the most recent call. */
  last: number
  /** `total / calls`. */
  avg: number
}

/** Snapshot of the JS heap, as exposed by Chromium's `performance.memory`. */
export interface MemoryInfo {
  usedJSHeapSize: number
  totalJSHeapSize: number
  jsHeapSizeLimit: number
}

/** Duck-typed subset of `performance` needed to read the heap snapshot. */
export interface PerformanceWithMemory {
  memory?: {
    usedJSHeapSize: number
    totalJSHeapSize: number
    jsHeapSizeLimit: number
  }
}
