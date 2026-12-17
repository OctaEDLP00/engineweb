/** Function returning the current time in milliseconds. */
export type NowFunction = () => number

export interface ClockOptions {
  /**
   * Upper bound for a single tick's raw delta, in seconds. Guards the
   * simulation against tab-switch spikes. Must be `> 0`. Defaults to `0.1`
   * (100 ms).
   */
  maxDelta?: number
  /** Initial time scale. Must be finite and `>= 0`. Defaults to `1`. */
  timeScale?: number
  /** Time source in milliseconds. Defaults to `performance.now()`. */
  now?: NowFunction
}

export type TimerKind = 'once' | 'repeat'

export interface TimerOptions {
  /**
   * Run on unscaled (real) time instead of the clock's scaled simulation
   * time — use it for UI timers that must keep counting while the game is
   * slowed down or paused. Defaults to `false`.
   */
  unscaled?: boolean
}

/** Opaque handle returned by {@link Timers.after} / {@link Timers.every}. */
export type TimerHandle = number
