import type { RandomAlgorithm, RandomOptions } from './types.js'
import { expandSeed, mulberry32, sfc32 } from './utils/prng.js'

const STATE_WORDS = 4
const SFC32_WARMUP = 12

function assertSeed(seed: string | number): void {
  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) throw new TypeError('seed must be a finite number or a string')
    return
  }
  if (typeof seed !== 'string') throw new TypeError('seed must be a finite number or a string')
}

function assertInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer`)
  }
}

/**
 * Reproducible pseudo-random stream.
 *
 * The same seed always produces the same sequence, on every engine and every
 * run — which is what makes procedural worlds, shuffled loot tables and
 * simulation replays debuggable. Construction is O(1); steady-state draws
 * allocate nothing.
 *
 * @example
 * ```typescript
 * const loot = new Random('chest-42')
 * loot.next() // deterministic [0, 1)
 * loot.int(1, 6)
 * loot.pick(['sword', 'shield', 'potion'])
 * ```
 */
export class Random {
  readonly #state = new Uint32Array(STATE_WORDS)
  readonly #algorithm: RandomAlgorithm
  #seed: string | number
  #next: (state: Uint32Array) => number

  constructor(seed: string | number = 0, options: RandomOptions = {}) {
    assertSeed(seed)
    if (options === null || typeof options !== 'object') {
      throw new TypeError('Random options must be an object')
    }
    const algorithm = options.algorithm ?? 'sfc32'
    if (algorithm !== 'mulberry32' && algorithm !== 'sfc32') {
      throw new TypeError(`unknown random algorithm: ${String(algorithm)}`)
    }
    this.#algorithm = algorithm
    this.#next = algorithm === 'mulberry32' ? mulberry32 : sfc32
    this.#seed = seed
    this.#seedState(seed)
  }

  /** The seed this stream was created with. */
  get seed(): string | number {
    return this.#seed
  }

  /** Algorithm backing the stream: `'sfc32'` or `'mulberry32'`. */
  get algorithm(): RandomAlgorithm {
    return this.#algorithm
  }

  /**
   * Restarts the stream from its original seed, so the next draw repeats the
   * very first one.
   */
  reset(seed: string | number = this.#seed): void {
    assertSeed(seed)
    this.#seed = seed
    this.#seedState(seed)
  }

  /** Next uniform draw in `[0, 1)`. */
  next(): number {
    return this.#next(this.#state) / 4294967296
  }

  /**
   * Uniform integer in `[min, max]` (both ends inclusive), without modulo
   * bias — rejection sampling on the raw 32-bit output.
   *
   * @throws RangeError when `min > max` or the bounds are not safe integers.
   */
  int(min: number, max: number): number {
    assertInteger(min, 'min')
    assertInteger(max, 'max')
    if (min > max) throw new RangeError('min must be <= max')
    const range = max - min + 1
    if (range > 0x1_0000_0000) {
      // Range wider than 32 bits: fall back to the float draw.
      return min + Math.floor(this.next() * range)
    }
    // Largest multiple of `range` that fits in 32 bits; values above it are
    // discarded so every bucket keeps the same probability.
    const limit = 0x1_0000_0000 - (0x1_0000_0000 % range)
    let value = this.#next(this.#state)
    while (value >= limit) value = this.#next(this.#state)
    return min + (value % range)
  }

  /** Uniform float in `[min, max)`. */
  float(min: number, max: number): number {
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      throw new RangeError('min and max must be finite')
    }
    if (min > max) throw new RangeError('min must be <= max')
    return min + this.next() * (max - min)
  }

  /** `true` with the given probability (default `0.5`). */
  bool(probability = 0.5): boolean {
    if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
      throw new RangeError('probability must be in [0, 1]')
    }
    return this.next() < probability
  }

  /**
   * Uniform element of a non-empty array.
   *
   * @throws RangeError when the array is empty.
   */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('cannot pick from an empty array')
    return items[this.int(0, items.length - 1)]
  }

  /**
   * Fisher–Yates shuffle **in place** (no allocation) and returns the same
   * array, so it chains: `rng.shuffle(loot).slice(0, 3)`.
   */
  shuffle<T>(items: Array<T>): Array<T> {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i)
      const swap = items[i]
      items[i] = items[j]
      items[j] = swap
    }
    return items
  }

  /**
   * Derive an independent child stream from this seed plus a label, without
   * consuming any draw from the parent — spawn one generator per subsystem
   * (`'terrain'`, `'loot'`, `'weather'`) that all stay reproducible.
   */
  fork(label: string): Random {
    if (typeof label !== 'string' || label.length === 0) {
      throw new TypeError('label must be a non-empty string')
    }
    const child = new Random(`${String(this.#seed)}:${label}`, { algorithm: this.#algorithm })
    return child
  }

  /**
   * Copy the generator state into `out` (a fresh `Uint32Array(4)` when
   * omitted) so a stream can be saved and restored exactly — the backbone of
   * deterministic replays.
   */
  saveState(out?: Uint32Array): Uint32Array {
    const target = out ?? new Uint32Array(STATE_WORDS)
    if (target.length < STATE_WORDS) {
      throw new RangeError(`state requires at least ${STATE_WORDS} words`)
    }
    target.set(this.#state)
    return target
  }

  /** Restore a stream from {@link saveState}. */
  restoreState(state: ArrayLike<number>): void {
    if (state.length < STATE_WORDS) {
      throw new RangeError(`state requires at least ${STATE_WORDS} words`)
    }
    for (let i = 0; i < STATE_WORDS; i++) this.#state[i] = state[i] >>> 0
    this.#next = this.#algorithm === 'mulberry32' ? mulberry32 : sfc32
  }

  #seedState(seed: string | number): void {
    this.#state.set(expandSeed(seed))
    if (this.#algorithm === 'sfc32') {
      // Warm up so nearby seeds (0, 1, 2 …) do not start in correlated states.
      for (let i = 0; i < SFC32_WARMUP; i++) this.#next(this.#state)
    }
  }
}
