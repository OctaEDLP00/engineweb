/** FNV-1a 32-bit hash of a string, used to turn word seeds into integers. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Hash a seed into a 32-bit unsigned integer.
 *
 * Numbers are coerced with `>>> 0`; strings go through FNV-1a. Useful to
 * derive independent numeric seeds from labels (`'world'`, `'dungeon-2'`).
 */
export function hashSeed(seed: string | number): number {
  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) throw new TypeError('seed must be a finite number or a string')
    return seed >>> 0
  }
  if (typeof seed !== 'string') throw new TypeError('seed must be a finite number or a string')
  return hashString(seed)
}

/**
 * Expands a seed into four 32-bit state words with a splitmix32 sequence.
 * Guarantees a non-degenerate state (an all-zero state would never leave a
 * fixed point for some generators).
 */
export function expandSeed(seed: string | number): Uint32Array {
  const words = new Uint32Array(4)
  let mixed = hashSeed(seed)
  for (let i = 0; i < 4; i++) {
    mixed = (mixed + 0x9e3779b9) | 0
    let z = mixed
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
    words[i] = (z ^ (z >>> 15)) >>> 0
  }
  if (words[0] === 0 && words[1] === 0 && words[2] === 0 && words[3] === 0) {
    words[0] = 0x9e3779b9
  }
  return words
}

/** mulberry32: one 32-bit word of state, very fast, adequate quality. */
export function mulberry32(state: Uint32Array): number {
  state[0] = (state[0] + 0x6d2b79f5) | 0
  let t = state[0]
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return (t ^ (t >>> 14)) >>> 0
}

/** sfc32: 128-bit state, excellent quality for games and simulations. */
export function sfc32(state: Uint32Array): number {
  const t = (((state[0] + state[1]) | 0) + state[3]) | 0
  state[3] = (state[3] + 1) | 0
  state[0] = state[1] ^ (state[1] >>> 9)
  state[1] = (state[2] + (state[2] << 3)) | 0
  state[2] = (state[2] << 21) | (state[2] >>> 11) | 0
  state[2] = (state[2] + t) | 0
  return t >>> 0
}
