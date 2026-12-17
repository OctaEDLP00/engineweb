/** Function returning a monotonic timestamp in milliseconds. */
export type NowFunction = () => number

/** Schedules the next frame; returns a handle for {@link GameLoop.stop}. */
export type RafFunction = (callback: (now: number) => void) => number

/** Cancels a handle returned by {@link RafFunction}. */
export type CafFunction = (handle: number) => void

export interface GameLoopOptions {
  /**
   * Fixed simulation step in seconds. Must be `> 0`. Defaults to `1 / 60`.
   * The simulation always advances by exactly this amount per update, which
   * keeps physics deterministic regardless of the display refresh rate.
   */
  fixedStep?: number
  /**
   * Maximum fixed updates per frame before the backlog is dropped. Must be a
   * positive integer. Defaults to `5` — the guard against a spiral of death
   * after a long stall.
   */
  maxSubSteps?: number
  /**
   * Maximum frame delta accepted in one `advance`, in seconds. Must be `> 0`.
   * Defaults to `0.25` — a backgrounded tab contributes at most this much
   * simulated time instead of minutes.
   */
  maxFrameTime?: number
  /**
   * Called once per fixed step with the step in seconds (`fixedStep`).
   * Required.
   */
  update: (dt: number) => void
  /**
   * Called once per rendered frame with `alpha ∈ [0, 1)`: how far the
   * simulation is between the previous and the current fixed state. Feed it
   * to your interpolation for tear-free rendering.
   */
  render?: (alpha: number) => void
  /** Frame scheduler. Defaults to `requestAnimationFrame`. */
  raf?: RafFunction
  /** Cancellation for the scheduler above. Defaults to `cancelAnimationFrame`. */
  caf?: CafFunction
  /** Time source in milliseconds. Defaults to `performance.now()`. */
  now?: NowFunction
}
