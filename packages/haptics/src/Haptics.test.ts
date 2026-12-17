import { describe, expect, it, vi } from 'vitest'
import { Haptics } from './Haptics.js'
import type { VibrationActuatorLike } from './types/index.js'

function fakeNavigator(vibrate?: (pattern: number | Array<number>) => boolean): Navigator {
  return { vibrate } as unknown as Navigator
}

function fakePad(actuator?: Partial<VibrationActuatorLike>): Gamepad {
  return { vibrationActuator: actuator } as unknown as Gamepad
}

describe('Haptics construction', () => {
  it('reports support when navigator.vibrate exists', () => {
    const haptics = new Haptics({ navigator: fakeNavigator(() => true) })
    expect(haptics.isVibrationSupported).toBe(true)
  })

  it('reports no support for an empty navigator or no navigator at all', () => {
    expect(new Haptics({ navigator: {} as Navigator }).isVibrationSupported).toBe(false)
    expect(new Haptics({ navigator: fakeNavigator() }).isVibrationSupported).toBe(false)
  })

  it('accepts an explicit vibrate implementation without a navigator', () => {
    const haptics = new Haptics({ vibrate: () => true })
    expect(haptics.isVibrationSupported).toBe(true)
    expect(haptics.vibrate(10)).toBe(true)
  })

  it('rejects malformed options', () => {
    expect(() => new Haptics(null as never)).toThrow(TypeError)
    expect(() => new Haptics({ navigator: 1 as never })).toThrow(TypeError)
    expect(() => new Haptics({ vibrate: 'x' as never })).toThrow(TypeError)
  })
})

describe('Haptics.vibrate', () => {
  it('forwards numeric and array patterns', () => {
    const vibrate = vi.fn(() => true)
    const haptics = new Haptics({ vibrate })

    expect(haptics.vibrate(50)).toBe(true)
    expect(haptics.vibrate([50, 25, 50])).toBe(true)
    expect(vibrate).toHaveBeenNthCalledWith(1, 50)
    expect(vibrate).toHaveBeenNthCalledWith(2, [50, 25, 50])
  })

  it('passes empty patterns through as a no-op accepted by the backend', () => {
    const vibrate = vi.fn(() => true)
    const haptics = new Haptics({ vibrate })
    expect(haptics.vibrate([])).toBe(true)
    expect(vibrate).toHaveBeenCalledWith([])
  })

  it('returns false when unsupported', () => {
    const haptics = new Haptics({ navigator: {} as Navigator })
    expect(haptics.vibrate(100)).toBe(false)
    expect(haptics.vibrate([100, 50, 100])).toBe(false)
  })

  it('validates finite non-negative values', () => {
    const haptics = new Haptics({ vibrate: () => true })
    expect(() => haptics.vibrate(-1)).toThrow(RangeError)
    expect(() => haptics.vibrate(Number.NaN)).toThrow(RangeError)
    expect(() => haptics.vibrate(Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => haptics.vibrate([10, -10])).toThrow(RangeError)
    expect(() => haptics.vibrate([10, Number.NaN])).toThrow(RangeError)
    expect(() => haptics.vibrate('100' as never)).toThrow(TypeError)
    expect(() => haptics.vibrate([10, '20'] as never)).toThrow(TypeError)
  })

  it('swallows backend exceptions and returns false', () => {
    const haptics = new Haptics({
      vibrate: () => {
        throw new Error('blocked')
      },
    })
    expect(haptics.vibrate(100)).toBe(false)
  })
})

describe('Haptics.cancel', () => {
  it('cancels with a zero duration', () => {
    const vibrate = vi.fn(() => true)
    const haptics = new Haptics({ vibrate })
    expect(haptics.cancel()).toBe(true)
    expect(vibrate).toHaveBeenCalledWith(0)
  })

  it('returns false when unsupported or when the backend throws', () => {
    expect(new Haptics({ navigator: {} as Navigator }).cancel()).toBe(false)
    const haptics = new Haptics({
      vibrate: () => {
        throw new Error('blocked')
      },
    })
    expect(haptics.cancel()).toBe(false)
  })
})

describe('Haptics gamepad support', () => {
  it('detects a usable actuator', () => {
    const haptics = new Haptics()
    expect(haptics.isGamepadHapticsSupported(fakePad({ playEffect: async () => 'complete' }))).toBe(
      true,
    )
    expect(haptics.isGamepadHapticsSupported(fakePad())).toBe(false)
    expect(haptics.isGamepadHapticsSupported(null as unknown as Gamepad)).toBe(false)
  })

  it('plays a dual-rumble effect with clamped magnitudes', async () => {
    const playEffect = vi.fn(async () => 'complete')
    const haptics = new Haptics()
    const pad = fakePad({ playEffect })

    await expect(
      haptics.rumble(pad, {
        duration: 250,
        startDelay: 40,
        strongMagnitude: -2,
        weakMagnitude: 3,
      }),
    ).resolves.toBe(true)

    expect(playEffect).toHaveBeenCalledWith('dual-rumble', {
      duration: 250,
      startDelay: 40,
      strongMagnitude: 0,
      weakMagnitude: 1,
    })
  })

  it('defaults magnitudes to 1 and clamps a negative start delay', async () => {
    const playEffect = vi.fn(async () => 'complete')
    const haptics = new Haptics()

    await haptics.rumble(fakePad({ playEffect }), { duration: 100, startDelay: -50 })

    expect(playEffect).toHaveBeenCalledWith('dual-rumble', {
      duration: 100,
      startDelay: 0,
      strongMagnitude: 1,
      weakMagnitude: 1,
    })
  })

  it('returns false without an actuator', async () => {
    const haptics = new Haptics()
    await expect(haptics.rumble(fakePad(), { duration: 100 })).resolves.toBe(false)
  })

  it('validates duration and options', async () => {
    const haptics = new Haptics()
    const pad = fakePad({ playEffect: async () => 'complete' })

    await expect(haptics.rumble(pad, { duration: 0 })).rejects.toThrow(RangeError)
    await expect(haptics.rumble(pad, { duration: -5 })).rejects.toThrow(RangeError)
    await expect(haptics.rumble(pad, { duration: Number.NaN })).rejects.toThrow(RangeError)
    await expect(haptics.rumble(pad, null as never)).rejects.toThrow(TypeError)
  })

  it('returns false when playEffect rejects', async () => {
    const haptics = new Haptics()
    const pad = fakePad({
      playEffect: async () => {
        throw new Error('not allowed')
      },
    })
    await expect(haptics.rumble(pad, { duration: 100 })).resolves.toBe(false)
  })

  it('stops a rumble when the actuator supports reset', async () => {
    const reset = vi.fn(async () => 'complete')
    const haptics = new Haptics()
    await expect(
      haptics.stopRumble(fakePad({ playEffect: async () => 'complete', reset })),
    ).resolves.toBe(true)
    expect(reset).toHaveBeenCalledOnce()
  })

  it('returns false when reset is missing or rejects', async () => {
    const haptics = new Haptics()
    await expect(haptics.stopRumble(fakePad({ playEffect: async () => 'complete' }))).resolves.toBe(
      false,
    )
    await expect(
      haptics.stopRumble(
        fakePad({
          playEffect: async () => 'complete',
          reset: async () => {
            throw new Error('reset failed')
          },
        }),
      ),
    ).resolves.toBe(false)
    await expect(haptics.stopRumble(null as unknown as Gamepad)).resolves.toBe(false)
  })
})
