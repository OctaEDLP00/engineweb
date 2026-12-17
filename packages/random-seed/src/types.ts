/** PRNG algorithm backing a {@link Random} stream. */
export type RandomAlgorithm = 'mulberry32' | 'sfc32'

export interface RandomOptions {
  /**
   * Pseudo-random algorithm. Defaults to `'sfc32'` (128-bit state, passes
   * BigCrush); `'mulberry32'` is a lighter 32-bit alternative.
   */
  algorithm?: RandomAlgorithm
}
