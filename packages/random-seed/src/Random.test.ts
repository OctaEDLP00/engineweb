import { describe, expect, it } from 'vitest'
import { Random } from './Random.js'
import { hashSeed, hashString } from './utils/prng.js'

describe('Random determinism', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = new Random('world')
    const b = new Random('world')
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next())
  })

  it('produces different sequences for different seeds', () => {
    const a = new Random('world')
    const b = new Random('world-2')
    const first = Array.from({ length: 8 }, () => a.next())
    const second = Array.from({ length: 8 }, () => b.next())
    expect(first).not.toEqual(second)
  })

  it('supports numeric seeds', () => {
    const a = new Random(42)
    const b = new Random(42)
    expect(a.int(0, 1000)).toBe(b.int(0, 1000))
    expect(a.seed).toBe(42)
  })

  it('reset() replays the stream from the start', () => {
    const rng = new Random(7)
    const first = [rng.next(), rng.next(), rng.next()]
    rng.reset()
    expect([rng.next(), rng.next(), rng.next()]).toEqual(first)
    rng.reset('other')
    expect(rng.seed).toBe('other')
    expect(rng.next()).not.toBe(first[0])
  })

  it('nearby seeds do not open in correlated states', () => {
    const draws = [0, 1, 2, 3].map(seed => new Random(seed).next())
    expect(new Set(draws).size).toBe(draws.length)
  })
})

describe('Random draws', () => {
  it('next() stays in [0, 1)', () => {
    const rng = new Random('range')
    for (let i = 0; i < 2000; i++) {
      const value = rng.next()
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it('int() covers both inclusive bounds', () => {
    const rng = new Random('bounds')
    const seen = new Set<number>()
    for (let i = 0; i < 500; i++) seen.add(rng.int(1, 6))
    expect([...seen].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6])
    expect(rng.int(5, 5)).toBe(5)
  })

  it('int() is roughly uniform', () => {
    const rng = new Random('uniform')
    const counts = [0, 0, 0, 0]
    for (let i = 0; i < 20_000; i++) counts[rng.int(0, 3)]++
    for (const count of counts) {
      expect(count).toBeGreaterThan(4000)
      expect(count).toBeLessThan(6000)
    }
  })

  it('float() stays inside the range', () => {
    const rng = new Random('float')
    for (let i = 0; i < 500; i++) {
      const value = rng.float(-2, 5)
      expect(value).toBeGreaterThanOrEqual(-2)
      expect(value).toBeLessThan(5)
    }
    expect(rng.float(3, 3)).toBe(3)
  })

  it('bool() honors the probability edge cases', () => {
    const rng = new Random('bool')
    expect(rng.bool(0)).toBe(false)
    expect(rng.bool(1)).toBe(true)
    let heads = 0
    for (let i = 0; i < 1000; i++) if (rng.bool()) heads++
    expect(heads).toBeGreaterThan(400)
    expect(heads).toBeLessThan(600)
  })

  it('pick() returns elements of the array and rejects empty input', () => {
    const rng = new Random('pick')
    const items = ['a', 'b', 'c']
    const seen = new Set<string>()
    for (let i = 0; i < 100; i++) seen.add(rng.pick(items))
    expect([...seen].sort()).toEqual(['a', 'b', 'c'])
    expect(() => rng.pick([])).toThrow(RangeError)
  })

  it('shuffle() permutes in place and returns the same array', () => {
    const rng = new Random('shuffle')
    const items = [1, 2, 3, 4, 5, 6, 7, 8]
    const result = rng.shuffle(items)
    expect(result).toBe(items)
    expect([...items].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(items).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('shuffle() is reproducible', () => {
    const a = new Random('deck')
    const b = new Random('deck')
    expect(a.shuffle([0, 1, 2, 3, 4, 5, 6, 7])).toEqual(b.shuffle([0, 1, 2, 3, 4, 5, 6, 7]))
  })
})

describe('Random algorithms', () => {
  it('defaults to sfc32 and exposes the algorithm', () => {
    expect(new Random(1).algorithm).toBe('sfc32')
    expect(new Random(1, { algorithm: 'mulberry32' }).algorithm).toBe('mulberry32')
  })

  it('keeps mulberry32 deterministic too', () => {
    const a = new Random('m', { algorithm: 'mulberry32' })
    const b = new Random('m', { algorithm: 'mulberry32' })
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next())
  })

  it('algorithms diverge for the same seed', () => {
    const sfc = new Random('same').next()
    const mul = new Random('same', { algorithm: 'mulberry32' }).next()
    expect(sfc).not.toBe(mul)
  })
})

describe('Random forks and state', () => {
  it('fork() derives an independent, reproducible child stream', () => {
    const parent = new Random('save')
    const terrain = parent.fork('terrain')
    const loot = parent.fork('loot')
    expect(terrain.seed).toBe('save:terrain')
    const terrainFirst = terrain.next()
    expect(terrainFirst).not.toBe(loot.next())

    // A fresh parent forks to the exact same sequence.
    const again = new Random('save').fork('terrain')
    expect(again.next()).toBe(terrainFirst)
    expect(again.seed).toBe('save:terrain')
  })

  it('fork() does not consume the parent stream', () => {
    const parent = new Random('save')
    const expected = parent.next()
    const fresh = new Random('save')
    fresh.fork('terrain')
    expect(fresh.next()).toBe(expected)
  })

  it('saveState/restoreState resume the stream exactly', () => {
    const rng = new Random('resume')
    for (let i = 0; i < 10; i++) rng.next()
    const state = rng.saveState()
    const expected = [rng.next(), rng.next(), rng.next()]

    rng.restoreState(state)
    expect([rng.next(), rng.next(), rng.next()]).toEqual(expected)
  })

  it('saveState() reuses a caller-provided buffer', () => {
    const rng = new Random('buffer')
    const buffer = new Uint32Array(4)
    expect(rng.saveState(buffer)).toBe(buffer)
  })

  it('rejects undersized state buffers', () => {
    const rng = new Random('small')
    expect(() => rng.saveState(new Uint32Array(2))).toThrow(RangeError)
    expect(() => rng.restoreState(new Uint32Array(2))).toThrow(RangeError)
  })
})

describe('Random validation', () => {
  it('rejects invalid seeds', () => {
    expect(() => new Random(Number.NaN)).toThrow(TypeError)
    expect(() => new Random(Number.POSITIVE_INFINITY)).toThrow(TypeError)
    expect(() => new Random(1 as never, 'nope' as never)).toThrow(TypeError)
    expect(() => new Random(1, { algorithm: 'xorshift' as never })).toThrow(TypeError)
    expect(() => new Random().reset(Number.NaN)).toThrow(TypeError)
  })

  it('rejects invalid draw arguments', () => {
    const rng = new Random('invalid')
    expect(() => rng.int(5, 1)).toThrow(RangeError)
    expect(() => rng.int(1.5, 4)).toThrow(RangeError)
    expect(() => rng.float(Number.NaN, 1)).toThrow(RangeError)
    expect(() => rng.float(2, 1)).toThrow(RangeError)
    expect(() => rng.bool(1.5)).toThrow(RangeError)
    expect(() => rng.fork('')).toThrow(TypeError)
    expect(() => rng.fork(7 as never)).toThrow(TypeError)
  })
})

describe('hashSeed', () => {
  it('hashes numbers with >>> 0 and strings with FNV-1a', () => {
    expect(hashSeed(1)).toBe(1)
    expect(hashSeed(-1)).toBe(0xffffffff)
    expect(hashSeed('abc')).toBe(hashString('abc'))
    expect(hashSeed('abc')).not.toBe(hashSeed('abd'))
  })

  it('rejects non-finite numbers and non-strings', () => {
    expect(() => hashSeed(Number.NaN)).toThrow(TypeError)
    expect(() => hashSeed(null as never)).toThrow(TypeError)
  })
})
