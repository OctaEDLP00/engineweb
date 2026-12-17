import { describe, expect, it } from 'vitest'
import { GameClock } from './GameClock.js'
import { Timers } from './Timers.js'

/** Deterministic clock: `tick(t)` in milliseconds, fully controlled by the test. */
function fakeClock(options: ConstructorParameters<typeof GameClock>[0] = {}): GameClock {
  return new GameClock({ now: () => 0, ...options })
}

describe('GameClock ticking', () => {
  it('returns 0 on the first tick and establishes the origin', () => {
    const clock = fakeClock()
    expect(clock.tick(1000)).toBe(0)
    expect(clock.time).toBe(0)
    expect(clock.frame).toBe(1)
  })

  it('accumulates scaled time from consecutive ticks', () => {
    const clock = fakeClock()
    clock.tick(0)
    expect(clock.tick(16)).toBeCloseTo(0.016)
    expect(clock.tick(32)).toBeCloseTo(0.016)
    expect(clock.time).toBeCloseTo(0.032)
    expect(clock.unscaledTime).toBeCloseTo(0.032)
    expect(clock.frame).toBe(3)
  })

  it('clamps spikes to maxDelta', () => {
    const clock = fakeClock({ maxDelta: 0.1 })
    clock.tick(0)
    expect(clock.tick(5000)).toBeCloseTo(0.1)
    expect(clock.time).toBeCloseTo(0.1)
    expect(clock.maxDelta).toBe(0.1)
  })

  it('never returns a negative delta when time jumps backwards', () => {
    const clock = fakeClock()
    clock.tick(1000)
    expect(clock.tick(500)).toBe(0)
    expect(clock.time).toBe(0)
  })

  it('scales time but keeps real time untouched', () => {
    const clock = fakeClock({ timeScale: 2 })
    clock.tick(0)
    expect(clock.tick(100)).toBeCloseTo(0.2)
    expect(clock.time).toBeCloseTo(0.2)
    expect(clock.unscaledTime).toBeCloseTo(0.1)

    clock.timeScale = 0.5
    expect(clock.timeScale).toBe(0.5)
    clock.tick(200)
    expect(clock.time).toBeCloseTo(0.25)
    expect(clock.unscaledTime).toBeCloseTo(0.2)
  })

  it('freezes simulation time while paused, real time keeps running', () => {
    const clock = fakeClock()
    clock.tick(0)
    clock.tick(100)
    clock.pause()
    expect(clock.paused).toBe(true)
    expect(clock.tick(200)).toBe(0)
    expect(clock.time).toBeCloseTo(0.1)
    expect(clock.unscaledTime).toBeCloseTo(0.2)

    clock.resume()
    expect(clock.paused).toBe(false)
    expect(clock.tick(300)).toBeCloseTo(0.1)
    expect(clock.time).toBeCloseTo(0.2)
    expect(clock.unscaledTime).toBeCloseTo(0.3)
    expect(clock.togglePause()).toBe(true)
    expect(clock.togglePause()).toBe(false)
  })

  it('reset() zeroes totals and restarts the origin', () => {
    const clock = fakeClock()
    clock.tick(0)
    clock.tick(100)
    clock.reset(5000)
    expect(clock.time).toBe(0)
    expect(clock.unscaledTime).toBe(0)
    expect(clock.delta).toBe(0)
    expect(clock.frame).toBe(0)
    expect(clock.tick(5016)).toBeCloseTo(0.016)
  })

  it('validates options and arguments', () => {
    expect(() => new GameClock({ maxDelta: 0 })).toThrow(RangeError)
    expect(() => new GameClock({ maxDelta: Number.NaN })).toThrow(RangeError)
    expect(() => new GameClock({ timeScale: -1 })).toThrow(RangeError)
    expect(() => new GameClock({ now: 'nope' as never })).toThrow(TypeError)
    expect(() => new GameClock(1 as never)).toThrow(TypeError)
    const clock = fakeClock()
    expect(() => clock.tick(Number.POSITIVE_INFINITY)).toThrow(TypeError)
    expect(() => clock.reset(Number.NaN)).toThrow(TypeError)
    expect(() => {
      clock.timeScale = -1
    }).toThrow(RangeError)
  })
})

describe('Timers', () => {
  it('fires a one-shot timer exactly once', () => {
    const timers = new Timers()
    let calls = 0
    timers.after(1, () => calls++)
    expect(timers.size).toBe(1)

    expect(timers.update(0.5)).toBe(0)
    expect(timers.update(0.6)).toBe(1)
    expect(calls).toBe(1)
    expect(timers.size).toBe(0)

    expect(timers.update(10)).toBe(0)
    expect(calls).toBe(1)
  })

  it('repeats on the interval until cancelled', () => {
    const timers = new Timers()
    let calls = 0
    const handle = timers.every(1, () => calls++)
    timers.update(1)
    timers.update(1)
    expect(calls).toBe(2)
    expect(timers.cancel(handle)).toBe(true)
    timers.update(5)
    expect(calls).toBe(2)
    expect(timers.cancel(handle)).toBe(false) // stale handle
  })

  it('skips missed beats instead of queueing them', () => {
    const timers = new Timers()
    let calls = 0
    timers.every(1, () => calls++)
    // A 3.5 s stall fires once, then reschedules to the next boundary.
    timers.update(3.5)
    expect(calls).toBe(1)
    timers.update(1)
    expect(calls).toBe(2)
  })

  it('keeps unscaled timers running while scaled time is paused', () => {
    const timers = new Timers()
    let uiTicks = 0
    timers.every(1, () => uiTicks++, { unscaled: true })

    timers.update(0, 1) // simulation frozen, real time passes
    expect(uiTicks).toBe(1)
    timers.update(0, 1)
    expect(uiTicks).toBe(2)
  })

  it('does not fire timers scheduled during the same update', () => {
    const timers = new Timers()
    let spawned = 0
    timers.after(0, () => {
      spawned++
      timers.after(0, () => spawned++)
    })
    timers.update(1)
    expect(spawned).toBe(1)
    timers.update(1)
    expect(spawned).toBe(2)
  })

  it('recycles slots without letting stale handles fire', () => {
    const timers = new Timers(2)
    let a = 0
    let b = 0
    const first = timers.after(1, () => a++)
    timers.update(0.5)
    timers.cancel(first)

    // Same slot, new generation: the old handle must stay dead.
    timers.after(0.1, () => b++)
    expect(timers.has(first)).toBe(false)
    timers.update(1)
    expect(a).toBe(0)
    expect(b).toBe(1)
  })

  it('clear() drops every timer', () => {
    const timers = new Timers()
    let calls = 0
    timers.after(1, () => calls++)
    timers.every(1, () => calls++)
    expect(timers.size).toBe(2)
    timers.clear()
    expect(timers.size).toBe(0)
    timers.update(10)
    expect(calls).toBe(0)
  })

  it('reports capacity and rejects a full pool', () => {
    const timers = new Timers(2)
    expect(timers.capacity).toBe(2)
    timers.after(1, () => {})
    timers.after(1, () => {})
    expect(() => timers.after(1, () => {})).toThrow(RangeError)
    timers.clear()
    expect(() => timers.after(1, () => {})).not.toThrow()
  })

  it('validates arguments', () => {
    const timers = new Timers()
    expect(() => new Timers(0)).toThrow(RangeError)
    expect(() => new Timers(1.5)).toThrow(RangeError)
    expect(() => timers.after(-1, () => {})).toThrow(RangeError)
    expect(() => timers.every(0, () => {})).toThrow(RangeError)
    expect(() => timers.after(1, 'nope' as never)).toThrow(TypeError)
    expect(() => timers.after(1, () => {}, 7 as never)).toThrow(TypeError)
    expect(() => timers.update(-1)).toThrow(RangeError)
    expect(() => timers.update(1, Number.NaN)).toThrow(RangeError)
    expect(timers.has(-1)).toBe(false)
    expect(timers.has(1.5)).toBe(false)
  })
})

describe('GameClock + Timers integration', () => {
  it('drives timers from clock ticks', () => {
    const clock = fakeClock()
    const timers = new Timers()
    let calls = 0
    timers.after(0.05, () => calls++)

    clock.tick(0)
    clock.tick(16)
    timers.update(clock.delta, clock.unscaledDelta)
    clock.tick(32)
    timers.update(clock.delta, clock.unscaledDelta)
    expect(calls).toBe(0)
    clock.tick(64)
    timers.update(clock.delta, clock.unscaledDelta)
    expect(calls).toBe(1)
  })
})
