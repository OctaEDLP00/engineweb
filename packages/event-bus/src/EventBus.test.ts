import { describe, expect, it, vi } from 'vitest'
import { EventBus } from './EventBus.js'

interface GameEvents {
  'player-died': { reason: string }
  respawn: void
  score: number
  'net/latency': { ms: number }
}

function makeBus(onError?: (error: unknown, type: string, listener: unknown) => void) {
  return new EventBus<GameEvents>(onError ? { onError } : {})
}

describe('EventBus subscribe/emit', () => {
  it('delivers payloads to typed listeners', () => {
    const bus = makeBus()
    const seen: Array<{ reason: string }> = []
    bus.on('player-died', event => seen.push(event))

    bus.emit('player-died', { reason: 'lava' })
    expect(seen).toEqual([{ reason: 'lava' }])
  })

  it('emits void and scalar events without ceremony', () => {
    const bus = makeBus()
    let respawns = 0
    let score = 0
    bus.on('respawn', () => respawns++)
    bus.on('score', value => {
      score = value
    })

    bus.emit('respawn')
    bus.emit('score', 42)
    expect(respawns).toBe(1)
    expect(score).toBe(42)
  })

  it('calls listeners in registration order and returns the count', () => {
    const bus = makeBus()
    const order: Array<string> = []
    bus.on('respawn', () => order.push('a'))
    bus.on('respawn', () => order.push('b'))
    bus.on('respawn', () => order.push('c'))

    expect(bus.emit('respawn')).toBe(3)
    expect(order).toEqual(['a', 'b', 'c'])
    expect(bus.emit('player-died', { reason: 'x' })).toBe(0)
  })

  it('keeps other event types isolated', () => {
    const bus = makeBus()
    let deaths = 0
    let scores = 0
    bus.on('player-died', () => deaths++)
    bus.on('score', () => scores++)

    bus.emit('score', 1)
    expect(deaths).toBe(0)
    expect(scores).toBe(1)
  })
})

describe('EventBus unsubscription', () => {
  it('returns an idempotent unsubscribe function', () => {
    const bus = makeBus()
    let calls = 0
    const off = bus.on('respawn', () => calls++)

    bus.emit('respawn')
    off()
    off() // second call is a no-op
    bus.emit('respawn')
    expect(calls).toBe(1)
    expect(bus.listenerCount('respawn')).toBe(0)
  })

  it('off() removes a listener and reports whether it existed', () => {
    const bus = makeBus()
    const listener = (): void => {}
    bus.on('respawn', listener)

    expect(bus.off('respawn', listener)).toBe(true)
    expect(bus.off('respawn', listener)).toBe(false)
    expect(bus.has('respawn', listener)).toBe(false)
  })

  it('once() fires exactly once, even when re-emitted by itself', () => {
    const bus = makeBus()
    let calls = 0
    bus.once('respawn', () => {
      calls++
      if (calls < 5) bus.emit('respawn') // re-entrant emit
    })

    bus.emit('respawn')
    bus.emit('respawn')
    expect(calls).toBe(1)
    expect(bus.listenerCount('respawn')).toBe(0)
  })

  it('off() accepts the original listener of a once() registration', () => {
    const bus = makeBus()
    let calls = 0
    const listener = (): void => calls++
    bus.once('respawn', listener)
    expect(bus.has('respawn', listener)).toBe(true)

    expect(bus.off('respawn', listener)).toBe(true)
    bus.emit('respawn')
    expect(calls).toBe(0)
  })
})

describe('EventBus wildcards', () => {
  it('onAny sees every event after the specific listeners', () => {
    const bus = makeBus()
    const seen: Array<string> = []
    bus.onAny(type => seen.push(type))
    bus.on('respawn', () => seen.push('specific'))

    bus.emit('respawn')
    bus.emit('score', 1)
    expect(seen).toEqual(['specific', 'respawn', 'score'])
  })

  it('wildcard listeners receive name and payload together', () => {
    const bus = makeBus()
    const seen: Array<{ type: string; payload: unknown }> = []
    bus.onAny((type, payload) => seen.push({ type, payload }))

    bus.emit('player-died', { reason: 'fall' })
    expect(seen).toEqual([{ type: 'player-died', payload: { reason: 'fall' } }])
    expect(bus.emit('respawn')).toBe(1)
  })

  it('unsubscribes wildcards through the returned function and offAny', () => {
    const bus = makeBus()
    let calls = 0
    const off = bus.onAny(() => calls++)
    bus.emit('respawn')
    off()
    bus.emit('respawn')
    expect(calls).toBe(1)

    const second = (): void => calls++
    bus.onAny(second)
    expect(bus.offAny(second)).toBe(true)
    expect(bus.offAny(second)).toBe(false)
  })
})

describe('EventBus error isolation', () => {
  it('keeps emitting when a listener throws and reports through onError', () => {
    const onError = vi.fn()
    const bus = makeBus(onError)
    const order: Array<string> = []
    bus.on('respawn', () => {
      order.push('first')
      throw new Error('boom')
    })
    bus.on('respawn', () => order.push('second'))

    expect(() => bus.emit('respawn')).not.toThrow()
    expect(order).toEqual(['first', 'second'])
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[1]).toBe('respawn')
  })

  it('isolates wildcard listener failures too', () => {
    const onError = vi.fn()
    const bus = makeBus(onError)
    bus.onAny(() => {
      throw new Error('wildcard boom')
    })
    let specific = 0
    bus.on('respawn', () => specific++)

    bus.emit('respawn')
    expect(specific).toBe(1)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('falls back to console.error without onError', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bus = new EventBus()
    bus.on('any', () => {
      throw new Error('no handler')
    })

    expect(() => bus.emit('any', 1)).not.toThrow()
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('an onError that throws does not corrupt the bus state', () => {
    const bus = new EventBus({
      onError: () => {
        throw new Error('onError itself blew up')
      },
    })
    bus.on('any', () => {
      throw new Error('listener blew up')
    })

    expect(() => bus.emit('any', 1)).toThrow('onError itself blew up')
    // The depth counters unwound through `finally`, so the bus still works.
    expect(bus.listenerCount('any')).toBe(1)
    expect(() => bus.emit('any', 2)).toThrow('onError itself blew up')
  })
})

describe('EventBus mutation during emit', () => {
  it('a listener added mid-emit first fires on the next event', () => {
    const bus = makeBus()
    const seen: Array<string> = []
    bus.on('respawn', () => {
      seen.push('first')
      if (seen.length === 1) {
        bus.on('respawn', () => seen.push('late'))
      }
    })

    bus.emit('respawn')
    expect(seen).toEqual(['first'])
    bus.emit('respawn')
    expect(seen).toEqual(['first', 'first', 'late'])
  })

  it('a listener removed mid-emit does not run in that emit', () => {
    const bus = makeBus()
    const second = vi.fn()
    const off = (): void => bus.off('respawn', second)
    bus.on('respawn', off)
    bus.on('respawn', second)

    bus.emit('respawn')
    expect(second).not.toHaveBeenCalled()
    expect(bus.listenerCount('respawn')).toBe(1) // tombstones compacted

    bus.emit('respawn')
    expect(second).not.toHaveBeenCalled()
  })

  it('a listener unsubscribing itself does not disturb the iteration', () => {
    const bus = makeBus()
    const calls: Array<string> = []
    const off = bus.on('respawn', () => {
      calls.push('self')
      off()
    })
    bus.on('respawn', () => calls.push('other'))

    bus.emit('respawn')
    bus.emit('respawn')
    expect(calls).toEqual(['self', 'other', 'other'])
  })

  it('nested emits of the same event keep the counters consistent', () => {
    const bus = makeBus()
    let inner = 0
    let outer = 0
    bus.on('respawn', () => {
      if (outer === 0) {
        outer++
        bus.emit('respawn') // nested dispatch of the same bucket
      } else {
        inner++
      }
    })

    bus.emit('respawn')
    expect(inner).toBe(1)
    expect(bus.listenerCount('respawn')).toBe(1)
    // A later emit still dispatches normally.
    bus.emit('respawn')
    expect(inner).toBe(2)
  })
})

describe('EventBus bookkeeping', () => {
  it('counts listeners per type and in total', () => {
    const bus = makeBus()
    bus.on('respawn', () => {})
    bus.on('respawn', () => {})
    bus.on('score', () => {})
    bus.onAny(() => {})

    expect(bus.listenerCount('respawn')).toBe(2)
    expect(bus.listenerCount('score')).toBe(1)
    expect(bus.listenerCount('player-died')).toBe(0)
    expect(bus.listenerCount()).toBe(4)
  })

  it('clear() removes one type or everything', () => {
    const bus = makeBus()
    bus.on('respawn', () => {})
    bus.on('score', () => {})
    bus.onAny(() => {})

    bus.clear('respawn')
    expect(bus.listenerCount()).toBe(2)

    bus.clear()
    expect(bus.listenerCount()).toBe(0)
    expect(bus.emit('score', 1)).toBe(0)
  })

  it('clear() during an emit leaves the bus consistent', () => {
    const bus = makeBus()
    const after = vi.fn()
    bus.on('respawn', () => {
      bus.clear()
    })
    bus.on('respawn', after)

    bus.emit('respawn')
    expect(after).not.toHaveBeenCalled()
    expect(bus.listenerCount()).toBe(0)
    bus.emit('respawn')
    expect(after).not.toHaveBeenCalled()
  })
})

describe('EventBus validation', () => {
  it('rejects bad types and listeners', () => {
    const bus = makeBus()
    const listener = (): void => {}

    expect(() => bus.on('', listener)).toThrow(TypeError)
    expect(() => bus.on(7 as never, listener)).toThrow(TypeError)
    expect(() => bus.on('respawn', null as never)).toThrow(TypeError)
    expect(() => bus.emit('')).toThrow(TypeError)
    expect(() => bus.off('respawn', 'nope' as never)).toThrow(TypeError)
    expect(() => bus.onAny(null as never)).toThrow(TypeError)
    expect(() => bus.has('respawn', 1 as never)).toThrow(TypeError)
    expect(() => bus.listenerCount('' as never)).toThrow(TypeError)
    expect(() => bus.clear('' as never)).toThrow(TypeError)
    expect(() => new EventBus(1 as never)).toThrow(TypeError)
    expect(() => new EventBus({ onError: 'nope' as never })).toThrow(TypeError)
  })

  it('reports unknown listener removals as false, not throws', () => {
    const bus = makeBus()
    expect(bus.off('respawn', () => {})).toBe(false)
    expect(bus.off('missing-type' as never, () => {})).toBe(false)
    expect(bus.has('respawn', () => {})).toBe(false)
  })
})
