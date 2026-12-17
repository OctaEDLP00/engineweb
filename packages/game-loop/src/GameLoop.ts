import type { CafFunction, GameLoopOptions, NowFunction, RafFunction } from './types.js'

const DEFAULT_FIXED_STEP = 1 / 60
const DEFAULT_MAX_SUB_STEPS = 5
const DEFAULT_MAX_FRAME_TIME = 0.25

function assertStep(value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError('fixedStep must be a finite number > 0')
  }
}

function assertFrameTime(value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError('maxFrameTime must be a finite number > 0')
  }
}

function assertSubSteps(value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError('maxSubSteps must be a positive integer')
  }
}

function defaultRaf(): RafFunction {
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame.bind(globalThis)
  }
  // Headless / Node fallback: 60 Hz timer.
  return callback => setTimeout(() => callback(Date.now()), 16) as unknown as number
}

function defaultCaf(): CafFunction {
  if (typeof cancelAnimationFrame === 'function') {
    return cancelAnimationFrame.bind(globalThis)
  }
  return handle => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>)
}

function defaultNow(): NowFunction {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return () => performance.now()
  }
  return () => Date.now()
}

/**
 * Fixed-timestep game loop with render interpolation.
 *
 * The simulation advances in exact `fixedStep` increments — physics stays
 * deterministic at 30, 60 or 144 Hz — while `render(alpha)` runs once per
 * displayed frame with the interpolation factor between the last two fixed
 * states. Frame deltas are clamped and the sub-step backlog is capped, so a
 * backgrounded tab resumes without a spiral of death.
 *
 * The scheduler, clock and callbacks are all injected, which makes the loop
 * trivially testable: call {@link GameLoop.advance} with your own timestamps
 * and no browser is required.
 *
 * @example
 * ```typescript
 * const loop = new GameLoop({
 *   update: dt => world.step(dt),
 *   render: alpha => renderer.draw(world.interpolate(alpha)),
 * })
 * loop.start()
 * ```
 */
export class GameLoop {
  readonly #update: (dt: number) => void
  readonly #render: ((alpha: number) => void) | undefined
  readonly #raf: RafFunction
  readonly #caf: CafFunction
  readonly #now: NowFunction
  readonly #fixedStep: number
  readonly #maxSubSteps: number
  readonly #maxFrameTime: number
  #accumulator = 0
  #last = -1
  #handle: number | null = null
  #running = false
  #frames = 0
  #updates = 0
  #dropped = 0

  constructor(options: GameLoopOptions) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('GameLoop options must be an object')
    }
    if (typeof options.update !== 'function') {
      throw new TypeError('update must be a function')
    }
    if (options.render !== undefined && typeof options.render !== 'function') {
      throw new TypeError('render must be a function when provided')
    }
    const fixedStep = options.fixedStep ?? DEFAULT_FIXED_STEP
    assertStep(fixedStep)
    const maxSubSteps = options.maxSubSteps ?? DEFAULT_MAX_SUB_STEPS
    assertSubSteps(maxSubSteps)
    const maxFrameTime = options.maxFrameTime ?? DEFAULT_MAX_FRAME_TIME
    assertFrameTime(maxFrameTime)
    if (options.raf !== undefined && typeof options.raf !== 'function') {
      throw new TypeError('raf must be a function')
    }
    if (options.caf !== undefined && typeof options.caf !== 'function') {
      throw new TypeError('caf must be a function')
    }
    if (options.now !== undefined && typeof options.now !== 'function') {
      throw new TypeError('now must be a function')
    }

    this.#update = options.update
    this.#render = options.render
    this.#raf = options.raf ?? defaultRaf()
    this.#caf = options.caf ?? defaultCaf()
    this.#now = options.now ?? defaultNow()
    this.#fixedStep = fixedStep
    this.#maxSubSteps = maxSubSteps
    this.#maxFrameTime = maxFrameTime
  }

  /** Whether the loop is scheduled. */
  get running(): boolean {
    return this.#running
  }

  /** Configured fixed simulation step, in seconds. */
  get fixedStep(): number {
    return this.#fixedStep
  }

  /** Interpolation factor of the most recent frame, in `[0, 1)`. */
  get alpha(): number {
    return this.#accumulator / this.#fixedStep
  }

  /** Rendered frames since the last {@link reset}. */
  get frames(): number {
    return this.#frames
  }

  /** Fixed updates run since the last {@link reset}. */
  get updates(): number {
    return this.#updates
  }

  /**
   * Fixed updates skipped because the backlog exceeded `maxSubSteps`. A
   * non-zero value means the simulation could not keep up (or the tab was
   * backgrounded) and time was intentionally dropped.
   */
  get droppedUpdates(): number {
    return this.#dropped
  }

  /** Whether the loop is scheduled. Alias of {@link running} for readability. */
  get isRunning(): boolean {
    return this.#running
  }

  /**
   * Schedule the first frame. Idempotent — calling it while running does
   * nothing.
   */
  start(): void {
    if (this.#running) return
    this.#running = true
    this.#last = -1
    this.#handle = this.#raf(now => this.#frame(now))
  }

  /** Unschedules the loop. Idempotent. */
  stop(): void {
    if (!this.#running) return
    this.#running = false
    if (this.#handle !== null) {
      this.#caf(this.#handle)
      this.#handle = null
    }
  }

  /**
   * Advance the loop by one frame with an explicit timestamp — the manual
   * equivalent of a scheduler callback. Drives `update`/`render` exactly as a
   * real frame would, so tests and headless servers can run the same code.
   *
   * @param now Timestamp in milliseconds; defaults to the injected time source.
   */
  advance(now: number = this.#now()): void {
    if (!Number.isFinite(now)) throw new TypeError('advance requires a finite timestamp')
    if (this.#last < 0) {
      // First frame only establishes the origin.
      this.#last = now
      this.#render?.(this.alpha)
      this.#frames++
      return
    }

    let delta = (now - this.#last) / 1000
    this.#last = now
    if (!(delta > 0)) delta = 0
    // Clamp the frame: a backgrounded tab contributes at most `maxFrameTime`.
    if (delta > this.#maxFrameTime) delta = this.#maxFrameTime

    this.#accumulator += delta
    let steps = 0
    while (this.#accumulator >= this.#fixedStep && steps < this.#maxSubSteps) {
      this.#accumulator -= this.#fixedStep
      this.#updates++
      steps++
      this.#update(this.#fixedStep)
    }
    if (this.#accumulator >= this.#fixedStep) {
      // Backlog still too big: drop the excess rather than fall behind.
      const excess = Math.floor(this.#accumulator / this.#fixedStep)
      this.#accumulator -= excess * this.#fixedStep
      this.#dropped += excess
    }

    this.#render?.(this.#accumulator / this.#fixedStep)
    this.#frames++
  }

  /**
   * Zero the counters and the accumulator, and restart the origin from the
   * current timestamp. Does not start or stop the loop.
   */
  reset(now: number = this.#now()): void {
    if (!Number.isFinite(now)) throw new TypeError('reset requires a finite timestamp')
    this.#accumulator = 0
    this.#last = now
    this.#frames = 0
    this.#updates = 0
    this.#dropped = 0
  }

  readonly #frame = (now: number): void => {
    if (!this.#running) return
    this.advance(now)
    if (this.#running) this.#handle = this.#raf(this.#frame)
  }
}
