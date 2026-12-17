import { describe, expect, it } from 'vitest'
import { InputPlayback } from './InputPlayback.js'
import { InputRecorder } from './InputRecorder.js'
import { REPLAY_FORMAT_VERSION } from './const.js'
import { parseReplay, serializeReplay } from './serialize.js'
import { validateReplay } from './validate.js'
import type { Replay } from './types.js'

describe('InputRecorder', () => {
  it('records frames and reports tick bounds', () => {
    const recorder = new InputRecorder<number>({ meta: { name: 'run' } })
    expect(recorder.length).toBe(0)
    expect(recorder.firstTick).toBe(-1)
    expect(recorder.lastTick).toBe(-1)
    expect(recorder.capacity).toBe(Number.POSITIVE_INFINITY)

    recorder.record(10, 1)
    recorder.record(11, 2)
    recorder.record(30, 3)

    expect(recorder.length).toBe(3)
    expect(recorder.firstTick).toBe(10)
    expect(recorder.lastTick).toBe(30)
    expect(recorder.dropped).toBe(0)
    expect(recorder.frame(1)).toEqual({ tick: 11, data: 2 })
  })

  it('rejects invalid and non-increasing ticks', () => {
    const recorder = new InputRecorder<number>()
    recorder.record(5, 0)
    expect(() => recorder.record(-1, 0)).toThrow(RangeError)
    expect(() => recorder.record(1.5, 0)).toThrow(RangeError)
    expect(() => recorder.record(Number.NaN, 0)).toThrow(RangeError)
    expect(() => recorder.record(5, 0)).toThrow(RangeError) // must strictly increase
    expect(() => recorder.record(4, 0)).toThrow(RangeError)
    expect(recorder.length).toBe(1) // failed records never append
  })

  it('materializes frames on demand with bounds checking', () => {
    const recorder = new InputRecorder<string>()
    recorder.record(0, 'a')
    expect(recorder.frame(0)).toEqual({ tick: 0, data: 'a' })
    expect(recorder.frame(-1)).toBeUndefined()
    expect(recorder.frame(1)).toBeUndefined()
    expect(recorder.frame(1.5)).toBeUndefined()
  })

  it('throws at capacity with the default overflow mode', () => {
    const recorder = new InputRecorder<number>({ capacity: 3 })
    for (let tick = 0; tick < 3; tick++) recorder.record(tick, tick)
    expect(() => recorder.record(3, 3)).toThrow(RangeError)
    expect(recorder.length).toBe(3)
    expect(recorder.capacity).toBe(3)
    expect(recorder.dropped).toBe(0)
  })

  it('keeps the most recent frames with overflow: drop-oldest', () => {
    const recorder = new InputRecorder<number>({ capacity: 3, overflow: 'drop-oldest' })
    for (let tick = 0; tick < 10; tick++) recorder.record(tick, tick * 10)

    expect(recorder.length).toBe(3) // exactly the most recent capacity frames
    expect(recorder.dropped).toBe(7)
    expect(recorder.firstTick).toBe(7)
    expect(recorder.lastTick).toBe(9)
    expect(recorder.frame(0)).toEqual({ tick: 7, data: 70 })
    expect(recorder.frame(2)).toEqual({ tick: 9, data: 90 })
  })

  it('clear() drops frames but keeps metadata and the dropped counter', () => {
    const recorder = new InputRecorder<number>({
      capacity: 2,
      overflow: 'drop-oldest',
      meta: { name: 'x' },
    })
    recorder.record(0, 1)
    recorder.record(1, 2)
    recorder.record(2, 3) // drops one
    expect(recorder.dropped).toBe(1)

    recorder.clear()
    expect(recorder.length).toBe(0)
    expect(recorder.firstTick).toBe(-1)
    expect(recorder.dropped).toBe(0)
    expect(recorder.meta.name).toBe('x')

    // Recording restarts cleanly from any tick.
    recorder.record(0, 9)
    expect(recorder.length).toBe(1)
  })

  it('stores references by default and copies with the clone option', () => {
    const shared = { hp: 100 }
    const plain = new InputRecorder<{ hp: number }>()
    plain.record(0, shared)
    shared.hp = 0 // mutating after recording…
    expect(plain.frame(0)?.data.hp).toBe(0) // …is visible: references are stored

    const copying = new InputRecorder<{ hp: number }>({ clone: data => ({ ...data }) })
    const fresh = { hp: 100 }
    copying.record(0, fresh)
    fresh.hp = 0
    expect(copying.frame(0)?.data.hp).toBe(100) // the clone insulated the recording
  })

  it('snapshot() is independent of later records', () => {
    const recorder = new InputRecorder<number>({ meta: { name: 'run' } })
    recorder.record(0, 1)
    const frozen = recorder.snapshot()

    recorder.record(1, 2)
    recorder.meta.name = 'renamed' // live meta does not leak into the snapshot

    expect(frozen.frames).toHaveLength(1)
    expect(frozen.frames[0]).toEqual({ tick: 0, data: 1 })
    expect(frozen.version).toBe(REPLAY_FORMAT_VERSION)
    expect(frozen.meta).toEqual({ name: 'run' })
    expect(recorder.snapshot().meta.name).toBe('renamed')
  })

  it('validates its options', () => {
    expect(() => new InputRecorder(1 as never)).toThrow(TypeError)
    expect(() => new InputRecorder({ capacity: 0 })).toThrow(RangeError)
    expect(() => new InputRecorder({ capacity: 2.5 })).toThrow(RangeError)
    expect(() => new InputRecorder({ overflow: 'nope' as never })).toThrow(TypeError)
    expect(() => new InputRecorder({ meta: [] as never })).toThrow(TypeError)
    expect(() => new InputRecorder({ meta: null as never })).toThrow(TypeError)
    expect(() => new InputRecorder({ clone: 7 as never })).toThrow(TypeError)
  })
})

describe('InputPlayback', () => {
  it('rejects malformed replays at construction', () => {
    expect(() => new InputPlayback(null as never)).toThrow(TypeError)
    expect(() => new InputPlayback([] as never)).toThrow(TypeError)
    expect(() => new InputPlayback({ version: 0, meta: {}, frames: [] })).toThrow(TypeError)
    expect(() => new InputPlayback({ version: 1.5, meta: {}, frames: [] })).toThrow(TypeError)
    expect(
      () => new InputPlayback({ version: REPLAY_FORMAT_VERSION, frames: [] } as never),
    ).toThrow(
      TypeError, // missing meta
    )
    expect(() => new InputPlayback({ version: REPLAY_FORMAT_VERSION, meta: [] } as never)).toThrow(
      TypeError,
    )
    expect(
      () => new InputPlayback({ version: REPLAY_FORMAT_VERSION, meta: {}, frames: {} } as never),
    ).toThrow(TypeError)
  })

  it('refuses a replay from a newer format version', () => {
    expect(
      () => new InputPlayback({ version: REPLAY_FORMAT_VERSION + 1, meta: {}, frames: [] }),
    ).toThrow(RangeError)
  })

  it('rejects malformed frames', () => {
    const base = { version: REPLAY_FORMAT_VERSION, meta: {} }
    expect(() => new InputPlayback({ ...base, frames: [null] } as never)).toThrow(TypeError)
    expect(() => new InputPlayback({ ...base, frames: [{ tick: 0 }] } as never)).toThrow(TypeError) // no data
    expect(() => new InputPlayback({ ...base, frames: [{ tick: -1, data: 1 }] })).toThrow(TypeError)
    expect(() => new InputPlayback({ ...base, frames: [{ tick: 0.5, data: 1 }] })).toThrow(
      TypeError,
    )
    // Strictly increasing: a repeated tick hides an ordering bug.
    expect(
      () =>
        new InputPlayback({
          ...base,
          frames: [
            { tick: 3, data: 1 },
            { tick: 3, data: 2 },
          ],
        }),
    ).toThrow(RangeError)
    expect(
      () =>
        new InputPlayback({
          ...base,
          frames: [
            { tick: 3, data: 1 },
            { tick: 2, data: 2 },
          ],
        }),
    ).toThrow(RangeError)
  })

  it('stateAt returns the latest frame at or before the tick', () => {
    const replay: Replay<string> = {
      version: REPLAY_FORMAT_VERSION,
      meta: {},
      frames: [
        { tick: 10, data: 'a' },
        { tick: 20, data: 'b' },
        { tick: 40, data: 'c' },
      ],
    }
    const playback = new InputPlayback(replay)

    expect(playback.stateAt(0)).toBeUndefined() // before the first frame
    expect(playback.stateAt(9)).toBeUndefined()
    expect(playback.stateAt(10)).toBe('a') // exact hit
    expect(playback.stateAt(19)).toBe('a') // holds until the next frame
    expect(playback.stateAt(20)).toBe('b')
    expect(playback.stateAt(39)).toBe('b')
    expect(playback.stateAt(40)).toBe('c')
    expect(playback.stateAt(999)).toBe('c') // after the last frame
    expect(playback.index).toBe(0) // pure lookup: the cursor never moved
  })

  it('stateAt and seekTick validate their ticks', () => {
    const playback = new InputPlayback({ version: 1, meta: {}, frames: [] })
    expect(() => playback.stateAt(-1)).toThrow(RangeError)
    expect(() => playback.stateAt(1.5)).toThrow(RangeError)
    expect(() => playback.seekTick(Number.NaN)).toThrow(RangeError)
  })

  it('next() steps through frames in order and then reports done', () => {
    const playback = new InputPlayback({
      version: 1,
      meta: {},
      frames: [
        { tick: 0, data: 'x' },
        { tick: 1, data: 'y' },
        { tick: 2, data: 'z' },
      ],
    })

    expect(playback.done).toBe(false)
    expect(playback.next()).toEqual({ tick: 0, data: 'x' })
    expect(playback.index).toBe(1)
    expect(playback.next()).toEqual({ tick: 1, data: 'y' })
    expect(playback.next()).toEqual({ tick: 2, data: 'z' })
    expect(playback.done).toBe(true)
    expect(playback.next()).toBeUndefined()
    expect(playback.next()).toBeUndefined() // stays done
  })

  it('seek() positions the cursor, including the boundaries', () => {
    const playback = new InputPlayback({
      version: 1,
      meta: {},
      frames: [
        { tick: 0, data: 0 },
        { tick: 1, data: 1 },
        { tick: 2, data: 2 },
      ],
    })

    playback.seek(1)
    expect(playback.next()?.data).toBe(1)
    playback.seek(0)
    expect(playback.next()?.data).toBe(0)
    playback.seek(3) // == frameCount: straight to done
    expect(playback.done).toBe(true)
    expect(() => playback.seek(4)).toThrow(RangeError)
    expect(() => playback.seek(-1)).toThrow(RangeError)
    expect(() => playback.seek(1.5)).toThrow(RangeError)

    playback.reset()
    expect(playback.index).toBe(0)
  })

  it('seekTick() resumes just after every frame at or before the tick', () => {
    const playback = new InputPlayback({
      version: 1,
      meta: {},
      frames: [
        { tick: 5, data: 'a' },
        { tick: 10, data: 'b' },
        { tick: 15, data: 'c' },
      ],
    })

    playback.seekTick(4) // before everything
    expect(playback.index).toBe(0)
    playback.seekTick(10) // exactly at b → next frame after it
    expect(playback.next()?.data).toBe('c')
    playback.seekTick(999) // past the end
    expect(playback.done).toBe(true)
  })

  it('handles an empty replay safely', () => {
    const playback = new InputPlayback({ version: 1, meta: {}, frames: [] })
    expect(playback.frameCount).toBe(0)
    expect(playback.firstTick).toBe(-1)
    expect(playback.lastTick).toBe(-1)
    expect(playback.done).toBe(true)
    expect(playback.next()).toBeUndefined()
    expect(playback.stateAt(0)).toBeUndefined()
    playback.seekTick(100)
    playback.seek(0)
    playback.reset()
    expect(playback.index).toBe(0)
  })

  it('exposes bounds and the underlying replay', () => {
    const replay: Replay<number> = {
      version: 1,
      meta: { name: 'bounds' },
      frames: [
        { tick: 7, data: 1 },
        { tick: 9, data: 2 },
      ],
    }
    const playback = new InputPlayback(replay)
    expect(playback.replay).toBe(replay)
    expect(playback.frameCount).toBe(2)
    expect(playback.firstTick).toBe(7)
    expect(playback.lastTick).toBe(9)
    expect(playback.replay.meta.name).toBe('bounds')
  })
})

describe('validateReplay', () => {
  it('accepts a well-formed replay', () => {
    expect(() =>
      validateReplay({ version: 1, meta: {}, frames: [{ tick: 0, data: null }] }),
    ).not.toThrow()
  })

  it('rejects non-objects and bad shapes', () => {
    expect(() => validateReplay(undefined)).toThrow(TypeError)
    expect(() => validateReplay('x')).toThrow(TypeError)
    expect(() => validateReplay([])).toThrow(TypeError)
    expect(() => validateReplay({ version: 1, meta: {}, frames: 'x' })).toThrow(TypeError)
    expect(() => validateReplay({ version: -1, meta: {}, frames: [] })).toThrow(TypeError)
  })

  it('refuses newer format versions', () => {
    expect(() => validateReplay({ version: 99, meta: {}, frames: [] })).toThrow(RangeError)
  })
})

describe('serializeReplay / parseReplay', () => {
  const replay: Replay<Record<string, number>> = {
    version: REPLAY_FORMAT_VERSION,
    meta: { name: 'boss', tickRate: 60, seed: 42 },
    frames: [
      { tick: 0, data: { jump: 0 } },
      { tick: 3, data: { jump: 1 } },
      { tick: 9, data: { jump: 0 } },
    ],
  }

  it('roundtrips a replay through JSON', () => {
    const json = serializeReplay(replay)
    expect(typeof json).toBe('string')

    const parsed = parseReplay<Record<string, number>>(json)
    expect(parsed).toEqual(replay)
    expect(parsed.meta.seed).toBe(42)

    const playback = new InputPlayback(parsed)
    expect(playback.stateAt(3)).toEqual({ jump: 1 })
    expect(playback.stateAt(8)).toEqual({ jump: 1 }) // holds until the next frame
    expect(playback.stateAt(9)).toEqual({ jump: 0 })
  })

  it('roundtrips unicode strings and null data', () => {
    const odd: Replay<unknown> = {
      version: 1,
      meta: { name: 'ñé 中文' },
      frames: [
        { tick: 0, data: null },
        { tick: 1, data: 'héllo 👾' },
        { tick: 2, data: [1, 2, 3] },
      ],
    }
    expect(parseReplay(serializeReplay(odd))).toEqual(odd)
  })

  it('serialize validates and surfaces stringify failures', () => {
    expect(() => serializeReplay({ version: 1, frames: [] } as never)).toThrow(TypeError) // no meta
    const cyclic: Record<string, unknown> = { version: 1, meta: {}, frames: [] }
    cyclic.self = cyclic
    expect(() => serializeReplay(cyclic as never)).toThrow() // JSON.stringify rejects cycles
  })

  it('parse rejects non-strings and invalid JSON', () => {
    expect(() => parseReplay(42 as never)).toThrow(TypeError)
    expect(() => parseReplay('{oops')).toThrow(TypeError)
    try {
      parseReplay('{oops')
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError)
      expect((error as { cause?: unknown }).cause).toBeInstanceOf(SyntaxError)
    }
  })

  it('parse rejects malformed payloads with the shared validation', () => {
    expect(() => parseReplay('null')).toThrow(TypeError)
    expect(() =>
      parseReplay('{"version":1,"meta":{},"frames":[{"tick":1,"data":1},{"tick":1,"data":2}]}'),
    ).toThrow(RangeError)
    expect(() => parseReplay('{"version":5,"meta":{},"frames":[]}')).toThrow(RangeError)
    expect(() => parseReplay('{"meta":{},"frames":[]}')).toThrow(TypeError)
  })

  it('survives a full record → snapshot → serialize → parse → playback flow', () => {
    const recorder = new InputRecorder<number>({ meta: { name: 'integration', tickRate: 60 } })
    for (let tick = 0; tick < 100; tick++) {
      recorder.record(tick, tick % 2 === 0 ? 1 : 0)
    }

    const playback = new InputPlayback(parseReplay<number>(serializeReplay(recorder.snapshot())))
    expect(playback.frameCount).toBe(100)
    expect(playback.firstTick).toBe(0)
    expect(playback.lastTick).toBe(99)

    for (let tick = 0; tick < 100; tick++) {
      expect(playback.stateAt(tick)).toBe(tick % 2 === 0 ? 1 : 0)
    }
    expect(playback.stateAt(1_000)).toBe(0) // holds the last input
  })
})
