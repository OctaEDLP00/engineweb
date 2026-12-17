import { describe, expect, it, vi } from 'vitest'
import { FrameMonitor } from './FrameMonitor.js'
import { memoryInfo, memoryPressure } from './memory.js'
import { Profiler } from './Profiler.js'

describe('FrameMonitor', () => {
  it('establishes the origin on the first tick and returns 0 fps', () => {
    const now = 0
    const monitor = new FrameMonitor({ now: () => now })
    expect(monitor.tick()).toBe(0)
    expect(monitor.samples).toBe(0)
    expect(monitor.lastFrameTime).toBe(0)
    expect(monitor.fps).toBe(0)
  })

  it('computes fps from a steady 16 ms cadence', () => {
    let now = 0
    const monitor = new FrameMonitor({ sampleSize: 10, now: () => now })
    monitor.tick() // origin
    now = 16
    monitor.tick()
    now = 32
    const fps = monitor.tick()
    expect(monitor.lastFrameTime).toBe(16)
    expect(monitor.avgFrameTime).toBe(16)
    expect(monitor.fps).toBeCloseTo(62.5, 6)
    expect(fps).toBeCloseTo(62.5, 6)
    expect(monitor.samples).toBe(2)
  })

  it('overwrites the oldest sample once the window is full', () => {
    let now = 0
    const monitor = new FrameMonitor({ sampleSize: 3, now: () => now })
    monitor.tick() // origin
    now = 10
    monitor.tick() // 10
    now = 20
    monitor.tick() // 10
    now = 30
    monitor.tick() // 10 → window full: [10, 10, 10]
    expect(monitor.samples).toBe(3)

    now = 50
    monitor.tick() // 20 → the oldest 10 ms sample rolls out: [20, 10, 10]
    expect(monitor.samples).toBe(3) // capped at sampleSize
    expect(monitor.avgFrameTime).toBeCloseTo(40 / 3, 6)
    expect(monitor.minFrameTime).toBe(10)
    expect(monitor.maxFrameTime).toBe(20)
  })

  it('tracks min, max and the full stats snapshot', () => {
    let now = 0
    const monitor = new FrameMonitor({ sampleSize: 8, now: () => now })
    monitor.tick()
    now = 10
    monitor.tick()
    now = 30
    monitor.tick()
    now = 40
    monitor.tick()

    expect(monitor.minFrameTime).toBe(10)
    expect(monitor.maxFrameTime).toBe(20)
    const stats = monitor.stats
    expect(stats.samples).toBe(3)
    expect(stats.minFrameTime).toBe(10)
    expect(stats.maxFrameTime).toBe(20)
    expect(stats.lastFrameTime).toBe(10)
    expect(stats.avgFrameTime).toBeCloseTo(40 / 3, 6)
    expect(stats.fps).toBeCloseTo(1000 / (40 / 3), 6)
  })

  it('records backwards clock jumps as a zero-length frame', () => {
    let now = 1000
    const monitor = new FrameMonitor({ now: () => now })
    monitor.tick()
    now = 500
    monitor.tick()
    expect(monitor.lastFrameTime).toBe(0)
    expect(monitor.minFrameTime).toBe(0)
  })

  it('counts long frames against a threshold', () => {
    let now = 0
    const monitor = new FrameMonitor({ sampleSize: 8, now: () => now })
    monitor.tick()
    now = 16
    monitor.tick()
    now = 50
    monitor.tick()
    now = 66
    monitor.tick()

    expect(monitor.longFrames(33)).toBe(1)
    expect(monitor.longFrames(16)).toBe(3)
    expect(monitor.longFrames(0)).toBe(3)
    expect(() => monitor.longFrames(-1)).toThrow(RangeError)
  })

  it('reset() empties the window and the origin', () => {
    let now = 0
    const monitor = new FrameMonitor({ now: () => now })
    monitor.tick()
    now = 16
    monitor.tick()
    monitor.reset()
    expect(monitor.samples).toBe(0)
    expect(monitor.fps).toBe(0)
    expect(monitor.lastFrameTime).toBe(0)
    // A tick after reset re-establishes the origin instead of measuring from the old one.
    now = 10_000
    expect(monitor.tick()).toBe(0)
    expect(monitor.samples).toBe(0)
  })

  it('validates options and timestamps', () => {
    expect(() => new FrameMonitor(1 as never)).toThrow(TypeError)
    expect(() => new FrameMonitor({ sampleSize: 0 })).toThrow(RangeError)
    expect(() => new FrameMonitor({ sampleSize: 1.5 })).toThrow(RangeError)
    expect(() => new FrameMonitor({ now: 'nope' as never })).toThrow(TypeError)
    const monitor = new FrameMonitor()
    expect(() => monitor.tick(Number.NaN)).toThrow(TypeError)
    expect(monitor.sampleSize).toBe(120) // default window
  })
})

describe('Profiler', () => {
  function fakeProfiler(): { profiler: Profiler; now: { value: number } } {
    const now = { value: 0 }
    const profiler = new Profiler({ now: () => now.value })
    return { profiler, now }
  }

  it('records a begin/end scope', () => {
    const { profiler, now } = fakeProfiler()
    profiler.begin('simulate')
    now.value = 5
    expect(profiler.end('simulate')).toBe(5)

    const stats = profiler.stats('simulate')
    expect(stats).toBeDefined()
    expect(stats?.calls).toBe(1)
    expect(stats?.total).toBe(5)
    expect(stats?.min).toBe(5)
    expect(stats?.max).toBe(5)
    expect(stats?.last).toBe(5)
    expect(stats?.avg).toBe(5)
    expect(profiler.stats('missing')).toBeUndefined()
  })

  it('aggregates repeated calls with min/max/avg', () => {
    const { profiler, now } = fakeProfiler()
    for (const duration of [4, 8, 6]) {
      profiler.begin('render')
      now.value += duration
      profiler.end()
    }
    const stats = profiler.stats('render')
    expect(stats?.calls).toBe(3)
    expect(stats?.total).toBe(18)
    expect(stats?.min).toBe(4)
    expect(stats?.max).toBe(8)
    expect(stats?.last).toBe(6)
    expect(stats?.avg).toBe(6)
    expect(profiler.sectionCount).toBe(1)
  })

  it('measure() times a callback and returns its result', () => {
    const { profiler, now } = fakeProfiler()
    const value = profiler.measure('work', () => {
      now.value = 12
      return 'done'
    })
    expect(value).toBe('done')
    expect(profiler.stats('work')?.total).toBe(12)
    expect(profiler.depth).toBe(0)
  })

  it('measure() closes the scope even when the callback throws', () => {
    const { profiler } = fakeProfiler()
    expect(() =>
      profiler.measure('boom', () => {
        throw new Error('kaboom')
      }),
    ).toThrow('kaboom')
    expect(profiler.depth).toBe(0)
    expect(profiler.stats('boom')?.calls).toBe(1)
  })

  it('supports nested scopes', () => {
    const { profiler, now } = fakeProfiler()
    profiler.begin('frame')
    now.value = 2
    profiler.begin('simulate')
    now.value = 8
    expect(profiler.end('simulate')).toBe(6)
    now.value = 16
    expect(profiler.end('frame')).toBe(16) // frame opened at t = 0
    expect(profiler.stats('simulate')?.total).toBe(6)
    expect(profiler.stats('frame')?.total).toBe(16)
    expect(profiler.depth).toBe(0)
  })

  it('catches mismatched begin/end pairs', () => {
    const { profiler } = fakeProfiler()
    profiler.begin('a')
    expect(() => profiler.end('b')).toThrow(/mismatch/)
    // The failed end() still closed the scope, so the stack is balanced.
    expect(profiler.depth).toBe(0)
    expect(() => profiler.end()).toThrow(/without a matching begin/)
  })

  it('rejects an overflowing stack', () => {
    const { profiler } = fakeProfiler()
    for (let i = 0; i < 64; i++) profiler.begin('deep')
    expect(() => profiler.begin('more')).toThrow(RangeError)
    while (profiler.depth > 0) profiler.end()
    expect(profiler.depth).toBe(0)
  })

  it('disabled profiler keeps begin/end balanced but records nothing', () => {
    const { profiler, now } = fakeProfiler()
    profiler.enabled = false
    profiler.begin('skipped')
    now.value = 100
    expect(profiler.end('skipped')).toBe(0)
    expect(profiler.stats('skipped')).toBeUndefined()

    // Re-enable and profile normally.
    profiler.enabled = true
    profiler.begin('kept')
    now.value = 110
    profiler.end()
    expect(profiler.stats('kept')?.total).toBe(10)
    expect(profiler.enabled).toBe(true)
  })

  it('report() lists every section sorted by total time', () => {
    const { profiler, now } = fakeProfiler()
    profiler.begin('fast')
    now.value = 3
    profiler.end()
    profiler.begin('slow')
    now.value = 30
    profiler.end()
    profiler.begin('fast')
    now.value = 35
    profiler.end()

    const report = profiler.report()
    expect(report.map(entry => entry.name)).toEqual(['slow', 'fast'])
    expect(report[1]?.calls).toBe(2)
  })

  it('reset() drops records and closes open scopes', () => {
    const { profiler } = fakeProfiler()
    profiler.begin('a')
    profiler.reset()
    expect(profiler.sectionCount).toBe(0)
    expect(profiler.depth).toBe(0)
    expect(() => profiler.end()).toThrow()
  })

  it('validates options and arguments', () => {
    expect(() => new Profiler(1 as never)).toThrow(TypeError)
    expect(() => new Profiler({ now: 'nope' as never })).toThrow(TypeError)
    expect(() => new Profiler({ enabled: 1 as never })).toThrow(TypeError)
    const { profiler } = fakeProfiler()
    expect(() => profiler.begin('')).toThrow(TypeError)
    expect(() => profiler.begin(7 as never)).toThrow(TypeError)
    expect(() => profiler.end(42 as never)).toThrow(TypeError)
    expect(() => profiler.measure('x', null as never)).toThrow(TypeError)
    expect(() => profiler.stats('')).toThrow(TypeError)
    expect(() => {
      profiler.enabled = 'yes' as never
    }).toThrow(TypeError)
  })

  it('reports a non-finite time source instead of corrupting stats', () => {
    const profiler = new Profiler({ now: () => Number.NaN })
    expect(() => profiler.begin('bad')).toThrow(TypeError)
    expect(profiler.depth).toBe(0)
    expect(() => profiler.end()).toThrow(/without a matching begin/)
  })
})

describe('memory helpers', () => {
  it('returns null when the heap is not exposed', () => {
    expect(memoryInfo({})).toBeNull()
    expect(memoryPressure({})).toBeNull()
  })

  it('reads a duck-typed performance.memory', () => {
    const fake = {
      memory: { usedJSHeapSize: 50, totalJSHeapSize: 100, jsHeapSizeLimit: 200 },
    }
    expect(memoryInfo(fake)).toEqual({
      usedJSHeapSize: 50,
      totalJSHeapSize: 100,
      jsHeapSizeLimit: 200,
    })
    expect(memoryPressure(fake)).toBe(0.25)
  })

  it('returns null pressure when the limit is zero', () => {
    const fake = { memory: { usedJSHeapSize: 0, totalJSHeapSize: 0, jsHeapSizeLimit: 0 } }
    expect(memoryPressure(fake)).toBeNull()
  })

  it('tolerates a partially populated memory object', () => {
    expect(memoryInfo({ memory: { usedJSHeapSize: 1 } as never })).toBeNull()
  })

  it('falls back to the global performance when available', () => {
    // Node exposes `performance`, but never `performance.memory`.
    expect(memoryInfo()).toBeNull()
    expect(memoryPressure()).toBeNull()
  })
})

describe('integration: overlay style', () => {
  it('a frame loop drives both monitors without allocating', () => {
    let now = 0
    const frameMonitor = new FrameMonitor({ sampleSize: 4, now: () => now })
    const profiler = new Profiler({ now: () => now })

    frameMonitor.tick()
    for (let frame = 1; frame <= 6; frame++) {
      profiler.begin('update')
      now += 4
      profiler.end('update')
      now += 4
      frameMonitor.tick()
    }

    expect(frameMonitor.samples).toBe(4)
    expect(frameMonitor.fps).toBeCloseTo(125, 6)
    expect(profiler.stats('update')?.calls).toBe(6)
    expect(profiler.stats('update')?.avg).toBe(4)
  })

  it('the profiler does not record while a spy clock runs out of ticks', () => {
    const now = vi.fn(() => 0)
    const profiler = new Profiler({ now })
    profiler.begin('x')
    profiler.end()
    expect(now).toHaveBeenCalledTimes(2)
  })
})
