import { describe, expect, it } from 'vitest'
import { createEffect } from './effects.js'
import type { EffectOptions } from './types/index.js'
import { FakeContext } from './testing/fakeContext.js'

function setup() {
  const fake = new FakeContext()
  return { fake, context: fake as unknown as AudioContext }
}

function averageAbs(data: Float32Array, start: number, end: number): number {
  let sum = 0
  for (let i = start; i < end; i++) sum += Math.abs(data[i])
  return sum / Math.max(1, end - start)
}

describe('createEffect validation', () => {
  it('rejects unknown kinds before touching the context', () => {
    const { fake, context } = setup()
    expect(() => createEffect(context, 'chorus' as never)).toThrow(TypeError)
    expect(() => createEffect(null as never, 'delay')).toThrow(TypeError)
    expect(() => createEffect({} as never, 'delay')).toThrow(TypeError)
    expect(() => createEffect(context, 'delay', null as never)).toThrow(TypeError)
    expect(fake.delays).toHaveLength(0)
  })
})

describe('delay effect', () => {
  it('creates a delay with a feedback loop', () => {
    const { fake, context } = setup()
    const effect = createEffect(context, 'delay')
    const delay = fake.delays[0]

    expect(effect).toBe(delay)
    expect(delay.maxDelayTime).toBe(1)
    expect(delay.delayTime.value).toBe(0.25)
    expect(fake.gains).toHaveLength(1)
    expect(delay.connects).toContain(fake.gains[0])
    expect(fake.gains[0].gain.value).toBe(0.3)
    expect(fake.gains[0].connects).toContain(delay)
  })

  it('applies custom options and skips a zero feedback loop', () => {
    const { fake, context } = setup()
    const effect = createEffect(context, 'delay', {
      maxDelayTime: 2,
      delayTime: 1,
      feedback: 0,
    })
    const delay = fake.delays[0]

    expect(effect).toBe(delay)
    expect(delay.maxDelayTime).toBe(2)
    expect(delay.delayTime.value).toBe(1)
    expect(fake.gains).toHaveLength(0)
  })

  it('rejects out-of-range options', () => {
    const { context } = setup()
    expect(() => createEffect(context, 'delay', { maxDelayTime: 0 })).toThrow(RangeError)
    expect(() => createEffect(context, 'delay', { maxDelayTime: 61 })).toThrow(RangeError)
    expect(() => createEffect(context, 'delay', { delayTime: -1 })).toThrow(RangeError)
    expect(() => createEffect(context, 'delay', { delayTime: 2, maxDelayTime: 1 })).toThrow(
      RangeError,
    )
    expect(() => createEffect(context, 'delay', { feedback: 1 })).toThrow(RangeError)
    expect(() => createEffect(context, 'delay', { feedback: -0.1 })).toThrow(RangeError)
  })
})

describe('filter effect', () => {
  it('creates a lowpass biquad by default', () => {
    const { fake, context } = setup()
    const effect = createEffect(context, 'filter')
    const filter = fake.filters[0]

    expect(effect).toBe(filter)
    expect(filter.type).toBe('lowpass')
    expect(filter.frequency.value).toBe(1000)
    expect(filter.Q.value).toBe(1)
    expect(filter.gain.value).toBe(0)
  })

  it('applies custom filter settings', () => {
    const { fake, context } = setup()
    createEffect(context, 'filter', {
      filterType: 'highpass',
      frequency: 200,
      q: 2,
      filterGain: -6,
    })
    const filter = fake.filters[0]

    expect(filter.type).toBe('highpass')
    expect(filter.frequency.value).toBe(200)
    expect(filter.Q.value).toBe(2)
    expect(filter.gain.value).toBe(-6)
  })

  it('rejects invalid filter settings', () => {
    const { context } = setup()
    expect(() => createEffect(context, 'filter', { filterType: 'bogus' as never })).toThrow(
      TypeError,
    )
    expect(() => createEffect(context, 'filter', { frequency: 5 })).toThrow(RangeError)
    expect(() => createEffect(context, 'filter', { frequency: 30000 })).toThrow(RangeError)
    expect(() => createEffect(context, 'filter', { q: -1 })).toThrow(RangeError)
    expect(() => createEffect(context, 'filter', { filterGain: 41 })).toThrow(RangeError)
  })
})

describe('compressor effect', () => {
  it('creates a compressor with documented defaults', () => {
    const { fake, context } = setup()
    const effect = createEffect(context, 'compressor')
    const compressor = fake.compressors[0]

    expect(effect).toBe(compressor)
    expect(compressor.threshold.value).toBe(-24)
    expect(compressor.knee.value).toBe(30)
    expect(compressor.ratio.value).toBe(12)
    expect(compressor.attack.value).toBe(0.003)
    expect(compressor.release.value).toBe(0.25)
  })

  it('applies custom compressor settings and validates ranges', () => {
    const { fake, context } = setup()
    const options: EffectOptions = {
      threshold: -12,
      knee: 10,
      ratio: 4,
      attack: 0.01,
      release: 0.5,
    }
    createEffect(context, 'compressor', options)
    const compressor = fake.compressors[0]

    expect(compressor.threshold.value).toBe(-12)
    expect(compressor.knee.value).toBe(10)
    expect(compressor.ratio.value).toBe(4)
    expect(compressor.attack.value).toBe(0.01)
    expect(compressor.release.value).toBe(0.5)

    expect(() => createEffect(context, 'compressor', { threshold: 1 })).toThrow(RangeError)
    expect(() => createEffect(context, 'compressor', { knee: 41 })).toThrow(RangeError)
    expect(() => createEffect(context, 'compressor', { ratio: 0.5 })).toThrow(RangeError)
    expect(() => createEffect(context, 'compressor', { attack: 2 })).toThrow(RangeError)
    expect(() => createEffect(context, 'compressor', { release: -1 })).toThrow(RangeError)
  })
})

describe('distortion effect', () => {
  it('generates a clamped soft-clip curve', () => {
    const { fake, context } = setup()
    const effect = createEffect(context, 'distortion')
    const shaper = fake.shapers[0]
    const curve = shaper.curve as Float32Array

    expect(effect).toBe(shaper)
    expect(curve).toBeInstanceOf(Float32Array)
    expect(curve).toHaveLength(2048)
    expect(shaper.oversample).toBe('4x')
    expect(curve[0]).toBeGreaterThanOrEqual(-1)
    expect(curve[curve.length - 1]).toBeLessThanOrEqual(1)
    for (let i = 0; i < curve.length; i++) {
      expect(Number.isFinite(curve[i])).toBe(true)
      expect(Math.abs(curve[i])).toBeLessThanOrEqual(1)
    }
  })

  it('accepts custom amount and oversampling', () => {
    const { fake, context } = setup()
    createEffect(context, 'distortion', { amount: 0, oversample: 'none' })
    expect(fake.shapers[0].oversample).toBe('none')

    expect(() => createEffect(context, 'distortion', { amount: 2 })).toThrow(RangeError)
    expect(() => createEffect(context, 'distortion', { oversample: '8x' as never })).toThrow(
      TypeError,
    )
  })
})

describe('reverb effect', () => {
  it('generates a stereo impulse with a decaying envelope', () => {
    const { fake, context } = setup()
    const effect = createEffect(context, 'reverb')
    const convolver = fake.convolvers[0]
    const impulse = convolver.buffer as unknown as {
      numberOfChannels: number
      length: number
      sampleRate: number
      getChannelData: (channel: number) => Float32Array
    }

    expect(effect).toBe(convolver)
    expect(impulse.numberOfChannels).toBe(2)
    expect(impulse.length).toBe(96000)
    expect(impulse.sampleRate).toBe(48000)
    expect(convolver.normalize).toBe(true)

    const data = impulse.getChannelData(0)
    const head = averageAbs(data, 0, 2000)
    const tail = averageAbs(data, data.length - 2000, data.length)
    expect(head).toBeGreaterThan(tail * 5)
  })

  it('supports reverse impulses, custom length and disabled normalisation', () => {
    const { fake, context } = setup()
    createEffect(context, 'reverb', {
      duration: 0.5,
      decay: 1,
      reverse: true,
      normalize: false,
    })
    const convolver = fake.convolvers[0]
    const impulse = convolver.buffer as unknown as {
      length: number
      getChannelData: (channel: number) => Float32Array
    }

    expect(impulse.length).toBe(24000)
    expect(convolver.normalize).toBe(false)

    const data = impulse.getChannelData(1)
    const head = averageAbs(data, 0, 1000)
    const tail = averageAbs(data, data.length - 1000, data.length)
    expect(tail).toBeGreaterThan(head * 5)
  })

  it('rejects invalid reverb settings', () => {
    const { context } = setup()
    expect(() => createEffect(context, 'reverb', { duration: 0.01 })).toThrow(RangeError)
    expect(() => createEffect(context, 'reverb', { duration: 11 })).toThrow(RangeError)
    expect(() => createEffect(context, 'reverb', { decay: 0 })).toThrow(RangeError)
    expect(() => createEffect(context, 'reverb', { reverse: 'yes' as never })).toThrow(TypeError)
    expect(() => createEffect(context, 'reverb', { normalize: 1 as never })).toThrow(TypeError)
  })
})
