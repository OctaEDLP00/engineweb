import type { NowFunction, ProfilerOptions, SectionStats } from './types.js'

const DEFAULT_STACK_DEPTH = 64

interface Section {
  name: string
  calls: number
  total: number
  min: number
  max: number
  last: number
  startedAt: number
}

function defaultNow(): NowFunction {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return () => performance.now()
  }
  return () => Date.now()
}

function assertName(name: unknown): asserts name is string {
  if (typeof name !== 'string' || name.length === 0) {
    throw new TypeError('section name must be a non-empty string')
  }
}

/**
 * Zero-GC section profiler: measure how long named blocks of code take.
 *
 * Wrap a hot path in {@link Profiler.begin}/{@link Profiler.end} (or
 * {@link Profiler.measure}) and read aggregated stats — call count, total,
 * min, max, last and average — per section. Nesting is supported to any
 * depth up to the fixed stack limit.
 *
 * `begin`/`end` allocate nothing in steady state: the stack is preallocated
 * and section records live in a `Map` created on first use of a name. Only
 * {@link Profiler.report} builds objects, and that is meant for a debug
 * overlay, not a frame callback.
 *
 * @example
 * ```typescript
 * const profiler = new Profiler()
 *
 * profiler.begin('simulate')
 * world.step(dt)
 * profiler.end('simulate')
 *
 * const stats = profiler.stats('simulate')
 * // { name: 'simulate', calls: 60, total: 412.5, min: 5.1, max: 9.8, … }
 * ```
 */
export class Profiler {
  readonly #now: NowFunction
  readonly #sections = new Map<string, Section>()
  readonly #stackSections: Array<Section | undefined>
  readonly #stackTimes: Float64Array
  #depth = 0
  #enabled: boolean

  constructor(options: ProfilerOptions = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('Profiler options must be an object')
    }
    if (options.now !== undefined && typeof options.now !== 'function') {
      throw new TypeError('now must be a function')
    }
    if (options.enabled !== undefined && typeof options.enabled !== 'boolean') {
      throw new TypeError('enabled must be a boolean')
    }
    this.#now = options.now ?? defaultNow()
    this.#enabled = options.enabled ?? true
    this.#stackSections = new Array<Section | undefined>(DEFAULT_STACK_DEPTH)
    this.#stackTimes = new Float64Array(DEFAULT_STACK_DEPTH)
  }

  /** Whether scopes are recorded. Toggle at runtime (e.g. with the debug overlay). */
  get enabled(): boolean {
    return this.#enabled
  }

  set enabled(value: boolean) {
    if (typeof value !== 'boolean') throw new TypeError('enabled must be a boolean')
    this.#enabled = value
  }

  /** Currently open (unfinished) scopes. */
  get depth(): number {
    return this.#depth
  }

  /** Number of distinct sections seen since the last {@link reset}. */
  get sectionCount(): number {
    return this.#sections.size
  }

  /**
   * Open a scope for `name`.
   *
   * When the profiler is disabled the scope is still pushed (as a marker) so
   * that `begin`/`end` pairing stays balanced, but nothing is timed.
   *
   * @throws TypeError for an empty name; RangeError when the stack overflows.
   */
  begin(name: string): void {
    assertName(name)
    if (this.#depth === this.#stackSections.length) {
      throw new RangeError(`profiler stack overflow (depth ${this.#depth})`)
    }
    if (!this.#enabled) {
      this.#stackSections[this.#depth] = undefined
      this.#depth++
      return
    }
    const now = this.#now()
    if (!Number.isFinite(now))
      throw new TypeError('profiler time source returned a non-finite value')
    let section = this.#sections.get(name)
    if (section === undefined) {
      section = { name, calls: 0, total: 0, min: 0, max: 0, last: 0, startedAt: 0 }
      this.#sections.set(name, section)
    }
    section.startedAt = now
    this.#stackSections[this.#depth] = section
    this.#stackTimes[this.#depth] = now
    this.#depth++
  }

  /**
   * Close the innermost scope and return its duration in milliseconds.
   *
   * @param name Optional name; when given it must match the scope opened by
   *   `begin`, catching mismatched pairs at runtime.
   * @throws Error when there is no open scope or the names do not match.
   */
  end(name?: string): number {
    if (name !== undefined) assertName(name)
    if (this.#depth === 0) throw new Error('end() called without a matching begin()')
    this.#depth--
    const section = this.#stackSections[this.#depth]
    const startedAt = this.#stackTimes[this.#depth]
    this.#stackSections[this.#depth] = undefined
    if (section === undefined) return 0 // scope opened while disabled
    if (name !== undefined && section.name !== name) {
      throw new Error(`profiler mismatch: end("${name}") closed begin("${section.name}")`)
    }
    const duration = this.#now() - startedAt
    section.calls++
    section.total += duration
    section.last = duration
    if (section.calls === 1 || duration < section.min) section.min = duration
    if (duration > section.max) section.max = duration
    return duration
  }

  /**
   * Time `fn` with a balanced begin/end pair and return its result — the
   * exception-safe form (the scope closes even when `fn` throws).
   */
  measure<T>(name: string, fn: () => T): T {
    if (typeof fn !== 'function') throw new TypeError('measure requires a function')
    this.begin(name)
    try {
      return fn()
    } finally {
      this.end(name)
    }
  }

  /** Aggregated stats for one section, or `undefined` if it never ran. */
  stats(name: string): SectionStats | undefined {
    assertName(name)
    const section = this.#sections.get(name)
    if (section === undefined) return undefined
    return {
      name: section.name,
      calls: section.calls,
      total: section.total,
      min: section.calls === 0 ? 0 : section.min,
      max: section.max,
      last: section.last,
      avg: section.calls === 0 ? 0 : section.total / section.calls,
    }
  }

  /**
   * Stats for every section, sorted by total time descending. Allocates —
   * call it for a debug dump, not from a frame callback.
   */
  report(): Array<SectionStats> {
    const result: Array<SectionStats> = []
    for (const section of this.#sections.values()) {
      result.push({
        name: section.name,
        calls: section.calls,
        total: section.total,
        min: section.calls === 0 ? 0 : section.min,
        max: section.max,
        last: section.last,
        avg: section.calls === 0 ? 0 : section.total / section.calls,
      })
    }
    result.sort((a, b) => b.total - a.total)
    return result
  }

  /** Drop all section records and close any open scopes. */
  reset(): void {
    this.#sections.clear()
    for (let i = 0; i < this.#stackSections.length; i++) this.#stackSections[i] = undefined
    this.#depth = 0
  }
}
