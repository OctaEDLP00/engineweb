import { describe, expect, it, vi } from 'vitest'
import { GameLoop } from './GameLoop.js'

interface Harness {
  loop: GameLoop
  updates: Array<number>
  renders: Array<number>
}

function makeLoop(options: Partial<ConstructorParameters<typeof GameLoop>[0]> = {}): Harness {
  const updates: Array<number> = []
  const renders: Array<number> = []
  const loop = new GameLoop({
    update: dt => updates.push(dt),
    render: alpha => renders.push(alpha),
    // Manual driving only: no scheduler is ever engaged in these tests.
    raf: () => 0,
    caf: () => {},
    now: () => 0,
    ...options,
  })
  return { loop, updates, renders }
}

describe('GameLoop fixed timestep', () => {
  it('defaults to 60 Hz and exposes its configuration', () => {
    const { loop } = makeLoop()
    expect(loop.fixedStep).toBeCloseTo(1 / 60, 6)
    expect(loop.running).toBe(false)
    expect(loop.isRunning).toBe(false)
    expect(loop.alpha).toBe(0)
  })

  it('runs one update per fixed step and reports alpha', () => {
    const { loop, updates, renders } = makeLoop({ fixedStep: 0.01 })
    loop.advance(0) // origin
    loop.advance(10) // exactly one step
    expect(updates).toEqual([0.01])
    expect(loop.updates).toBe(1)
    expect(loop.alpha).toBe(0)
    expect(renders).toEqual([0, 0]) // origin frame + this frame (no leftover)

    loop.advance(15) // half a step left over
    expect(updates).toHaveLength(1)
    expect(loop.alpha).toBeCloseTo(0.5)
    expect(renders[2]).toBeCloseTo(0.5)
    expect(renders).toHaveLength(3) // one render per frame
  })

  it('catches up over several frames without overshooting', () => {
    const { loop, updates } = makeLoop({ fixedStep: 0.01 })
    loop.advance(0)
    loop.advance(35) // 3.5 steps → 3 updates, 0.5 left over
    expect(updates).toHaveLength(3)
    expect(loop.alpha).toBeCloseTo(0.5)
    expect(loop.frames).toBe(2)
  })

  it('caps the backlog at maxSubSteps and counts the drop', () => {
    const { loop, updates } = makeLoop({ fixedStep: 0.01, maxSubSteps: 4 })
    loop.advance(0)
    loop.advance(10_000) // a 10 s stall
    expect(updates).toHaveLength(4)
    expect(loop.droppedUpdates).toBeGreaterThan(0)
    expect(loop.alpha).toBeLessThan(1)
    // And the loop keeps running normally afterwards (10 ms = one step).
    const before = updates.length
    loop.advance(10_000 + 10)
    expect(updates.length).toBe(before + 1)
  })

  it('ignores zero and backwards deltas', () => {
    const { loop, updates } = makeLoop({ fixedStep: 0.01 })
    loop.advance(1000)
    loop.advance(1000)
    expect(updates).toHaveLength(0)
    loop.advance(500)
    expect(updates).toHaveLength(0)
    expect(loop.alpha).toBe(0)
  })

  it('is deterministic: the same timestamps give the same update count', () => {
    const a = makeLoop({ fixedStep: 1 / 60 })
    const b = makeLoop({ fixedStep: 1 / 60 })
    const stamps = [0, 8, 20, 33, 50, 75, 90]
    for (const stamp of stamps) {
      a.loop.advance(stamp)
      b.loop.advance(stamp)
    }
    expect(a.loop.updates).toBe(b.loop.updates)
    expect(a.loop.frames).toBe(b.loop.frames)
    expect(a.updates).toEqual(b.updates)
  })

  it('reset() zeroes counters and re-origins', () => {
    const { loop } = makeLoop({ fixedStep: 0.01 })
    loop.advance(0)
    loop.advance(60)
    expect(loop.updates).toBe(5)
    loop.reset(1000)
    expect(loop.updates).toBe(0)
    expect(loop.frames).toBe(0)
    expect(loop.droppedUpdates).toBe(0)
    expect(loop.alpha).toBe(0)
    loop.advance(1010)
    expect(loop.updates).toBe(1)
  })

  it('renders once per frame even with zero updates', () => {
    const { loop, renders } = makeLoop({ fixedStep: 1 })
    loop.advance(0)
    loop.advance(5)
    loop.advance(10)
    expect(renders).toHaveLength(3)
    expect(loop.frames).toBe(3)
  })

  it('tolerates a missing render callback', () => {
    const loop = new GameLoop({ update: () => {}, raf: () => 0, caf: () => {} })
    loop.advance(0)
    expect(() => loop.advance(40)).not.toThrow()
    expect(loop.updates).toBe(2)
  })
})

describe('GameLoop scheduling', () => {
  it('start() schedules frames and stop() cancels them', () => {
    const raf = vi.fn(() => 7)
    const caf = vi.fn()
    const loop = new GameLoop({ update: () => {}, raf, caf, now: () => 0 })

    loop.start()
    expect(loop.running).toBe(true)
    expect(raf).toHaveBeenCalledTimes(1)

    loop.start() // idempotent
    expect(raf).toHaveBeenCalledTimes(1)

    loop.stop()
    expect(loop.running).toBe(false)
    expect(caf).toHaveBeenCalledWith(7)

    loop.stop() // idempotent
    expect(caf).toHaveBeenCalledTimes(1)
  })

  it('keeps scheduling frames while running', () => {
    let handle = 0
    const pending: Array<(now: number) => void> = []
    const loop = new GameLoop({
      update: () => {},
      raf: callback => {
        pending.push(callback)
        return ++handle
      },
      caf: () => {},
      now: () => 0,
    })

    loop.start()
    expect(pending).toHaveLength(1)
    pending[0]!(0)
    expect(pending).toHaveLength(2)
    pending[0]!(16)
    expect(pending).toHaveLength(3)
    expect(loop.frames).toBe(2)

    loop.stop()
    // A callback delivered after stop() must not reschedule.
    pending[0]!(32)
    expect(pending).toHaveLength(3)
    expect(loop.frames).toBe(2)
  })
})

describe('GameLoop validation', () => {
  it('rejects malformed options', () => {
    expect(() => new GameLoop(1 as never)).toThrow(TypeError)
    expect(() => new GameLoop({} as never)).toThrow(TypeError)
    expect(() => new GameLoop({ update: 'nope' as never })).toThrow(TypeError)
    expect(() => new GameLoop({ update: () => {}, render: 'nope' as never })).toThrow(TypeError)
    expect(() => new GameLoop({ update: () => {}, fixedStep: 0 })).toThrow(RangeError)
    expect(() => new GameLoop({ update: () => {}, fixedStep: -1 })).toThrow(RangeError)
    expect(() => new GameLoop({ update: () => {}, maxFrameTime: 0 })).toThrow(RangeError)
    expect(() => new GameLoop({ update: () => {}, maxFrameTime: -1 })).toThrow(RangeError)
    expect(() => new GameLoop({ update: () => {}, maxSubSteps: 0 })).toThrow(RangeError)
    expect(() => new GameLoop({ update: () => {}, maxSubSteps: 1.5 })).toThrow(RangeError)
    expect(() => new GameLoop({ update: () => {}, raf: 5 as never })).toThrow(TypeError)
    expect(() => new GameLoop({ update: () => {}, caf: 5 as never })).toThrow(TypeError)
    expect(() => new GameLoop({ update: () => {}, now: 5 as never })).toThrow(TypeError)
  })

  it('rejects non-finite timestamps', () => {
    const { loop } = makeLoop()
    expect(() => loop.advance(Number.NaN)).toThrow(TypeError)
    expect(() => loop.reset(Number.POSITIVE_INFINITY)).toThrow(TypeError)
  })
})
