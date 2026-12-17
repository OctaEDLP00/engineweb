import { describe, expect, it } from 'vitest'
import { AudioEngine } from './AudioEngine.js'
import { FakeContext, FakeGain, FakeNode } from './testing/fakeContext.js'

function setup(options?: { masterVolume?: number }) {
  const fake = new FakeContext()
  const engine = new AudioEngine(fake as unknown as AudioContext, options)
  return { fake, engine }
}

function makeBuffer(fake: FakeContext, seconds = 1): AudioBuffer {
  const length = Math.max(1, Math.floor(fake.sampleRate * seconds))
  return fake.createBuffer(1, length, fake.sampleRate) as unknown as AudioBuffer
}

function asNode(node: FakeNode): AudioNode {
  return node as unknown as AudioNode
}

describe('AudioEngine construction', () => {
  it('requires an AudioContext-like object', () => {
    expect(() => new AudioEngine(null as never)).toThrow(TypeError)
    expect(() => new AudioEngine({} as never)).toThrow(TypeError)
    expect(
      () =>
        new AudioEngine({
          createGain: () => new FakeGain(),
          destination: new FakeNode(),
          listener: {},
        } as never),
    ).toThrow(TypeError)
  })

  it('creates and wires a master gain at full volume by default', () => {
    const { fake, engine } = setup()
    expect(engine.master).toBe(fake.gains[0])
    expect(fake.gains[0].gain.value).toBe(1)
    expect(fake.gains[0].connects).toContain(fake.destination)
    expect(engine.busCount).toBe(0)
    expect(engine.isDisposed).toBe(false)
  })

  it('applies the masterVolume option and rejects invalid values', () => {
    const { fake } = setup({ masterVolume: 0.35 })
    expect(fake.gains[0].gain.value).toBe(0.35)

    const fake2 = new FakeContext()
    const context = fake2 as unknown as AudioContext
    expect(() => new AudioEngine(context, { masterVolume: -0.1 })).toThrow(RangeError)
    expect(() => new AudioEngine(context, { masterVolume: 1.1 })).toThrow(RangeError)
    expect(() => new AudioEngine(context, { masterVolume: NaN })).toThrow(RangeError)
    expect(() => new AudioEngine(context, null as never)).toThrow(TypeError)
  })
})

describe('AudioEngine transport', () => {
  it('delegates resume and suspend to the context', async () => {
    const { fake, engine } = setup()
    await engine.resume()
    await engine.suspend()
    expect(fake.resumeCalls).toBe(1)
    expect(fake.suspendCalls).toBe(1)
  })
})

describe('AudioEngine buses', () => {
  it('creates, looks up and counts buses', () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')

    expect(bus.name).toBe('sfx')
    expect(bus.volume).toBe(1)
    expect(bus.muted).toBe(false)
    expect(engine.busCount).toBe(1)
    expect(engine.getBus('sfx')).toBe(bus)
    expect(engine.getBus('missing')).toBeNull()

    const gain = bus.gain as unknown as FakeGain
    expect(gain.connects).toContain(engine.master)
    expect((bus.input as unknown as FakeGain).connects).toContain(bus.gain)
    expect(fake.gains).toHaveLength(3) // master + bus input + bus gain
  })

  it('honours volume, mute and a custom destination', () => {
    const { fake, engine } = setup()
    const destination = new FakeNode()
    const bus = engine.createBus('voice', {
      volume: 0.4,
      muted: true,
      destination: asNode(destination),
    })
    const gain = bus.gain as unknown as FakeGain

    expect(bus.volume).toBe(0.4)
    expect(bus.muted).toBe(true)
    expect(gain.gain.value).toBe(0)
    expect(gain.connects).toContain(destination)
    expect(fake.gains[0].connects).not.toContain(destination)
  })

  it('validates names, options and duplicates without registering failures', () => {
    const { engine } = setup()
    expect(() => engine.createBus('')).toThrow(TypeError)
    expect(() => engine.createBus('   ')).toThrow(TypeError)
    expect(() => engine.createBus(42 as never)).toThrow(TypeError)
    expect(() => engine.createBus('bad', { volume: 2 })).toThrow(RangeError)
    expect(() => engine.createBus('bad', { muted: 'yes' as never })).toThrow(TypeError)
    expect(() => engine.createBus('bad', { destination: {} as never })).toThrow(TypeError)
    expect(engine.busCount).toBe(0)

    engine.createBus('sfx')
    expect(() => engine.createBus('sfx')).toThrow(Error)
    expect(engine.busCount).toBe(1)
  })

  it('updates volume and mute state on the gain node', () => {
    const { engine } = setup()
    const bus = engine.createBus('sfx')
    const gain = bus.gain as unknown as FakeGain

    bus.setVolume(0.25)
    expect(bus.volume).toBe(0.25)
    expect(gain.gain.value).toBe(0.25)

    bus.muted = true
    expect(gain.gain.value).toBe(0)
    expect(bus.volume).toBe(0.25)

    bus.setMuted(false)
    expect(gain.gain.value).toBe(0.25)

    bus.volume = 0.75
    expect(bus.volume).toBe(0.75)

    expect(() => bus.setVolume(-0.1)).toThrow(RangeError)
    expect(() => bus.setVolume(1.1)).toThrow(RangeError)
    expect(() => bus.setVolume(NaN)).toThrow(RangeError)
    expect(() => bus.setMuted('yes' as never)).toThrow(TypeError)
    expect(bus.volume).toBe(0.75)
  })

  it('connects and disconnects the bus output', () => {
    const { engine } = setup()
    const bus = engine.createBus('sfx')
    const gain = bus.gain as unknown as FakeGain
    const destination = new FakeNode()

    bus.connect(asNode(destination))
    expect(gain.connects).toContain(destination)

    bus.disconnect()
    expect(gain.disconnectCount).toBeGreaterThan(0)
    expect(gain.connects).toHaveLength(0)

    expect(() => bus.connect({} as never)).toThrow(TypeError)
  })

  it('removes buses and stops their playbacks', () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    bus.play(makeBuffer(fake))

    expect(engine.removeBus('sfx')).toBe(true)
    expect(fake.sources[0].stopCalls).toBe(1)
    expect(engine.busCount).toBe(0)
    expect(engine.getBus('sfx')).toBeNull()
    expect(engine.removeBus('sfx')).toBe(false)
    expect(() => bus.play(makeBuffer(fake))).toThrow(Error)
  })
})

describe('AudioBus playback', () => {
  it('starts a buffer with defaults and routes it into the bus', async () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const buffer = makeBuffer(fake)

    const playback = bus.play(buffer)
    const source = fake.sources[0]
    const gain = playback.gain as unknown as FakeGain

    expect(source.buffer).toBe(buffer)
    expect(source.loop).toBe(false)
    expect(source.playbackRate.value).toBe(1)
    expect(source.started).toEqual([{ when: 0, offset: 0, duration: undefined }])
    expect(gain.gain.value).toBe(1)
    expect(source.connects).toContain(playback.gain)
    expect(gain.connects).toContain(bus.input)
    expect(fake.panners).toHaveLength(0)
    source.triggerEnded()
    await expect(playback.ended).resolves.toBeUndefined()
  })

  it('applies loop, volume, rate, scheduling and duration options', () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const buffer = makeBuffer(fake, 2)
    fake.currentTime = 2

    const playback = bus.play(buffer, {
      loop: true,
      volume: 0.5,
      playbackRate: 1.5,
      when: 3,
      offset: 0.25,
      duration: 0.5,
    })
    const source = fake.sources[0]

    expect(source.loop).toBe(true)
    expect(source.playbackRate.value).toBe(1.5)
    expect(source.started).toEqual([{ when: 3, offset: 0.25, duration: 0.5 }])
    expect((playback.gain as unknown as FakeGain).gain.value).toBe(0.5)
  })

  it('resolves ended and releases nodes on natural end', async () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const playback = bus.play(makeBuffer(fake))

    fake.sources[0].triggerEnded()
    await expect(playback.ended).resolves.toBeUndefined()
    expect(fake.sources[0].disconnectCount).toBe(1)
    expect((playback.gain as unknown as FakeGain).disconnectCount).toBe(1)
  })

  it('stops once and resolves ended', async () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const playback = bus.play(makeBuffer(fake))

    playback.stop()
    expect(fake.sources[0].stopCalls).toBe(1)
    await expect(playback.ended).resolves.toBeUndefined()

    playback.stop()
    expect(fake.sources[0].stopCalls).toBe(1)
  })

  it('validates buffer and playback options before creating nodes', () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const buffer = makeBuffer(fake, 2)

    expect(() => bus.play(null as never)).toThrow(TypeError)
    expect(() => bus.play({} as never)).toThrow(TypeError)
    expect(() => bus.play(buffer, null as never)).toThrow(TypeError)
    expect(() => bus.play(buffer, { loop: 'yes' as never })).toThrow(TypeError)
    expect(() => bus.play(buffer, { volume: 2 })).toThrow(RangeError)
    expect(() => bus.play(buffer, { volume: NaN })).toThrow(RangeError)
    expect(() => bus.play(buffer, { playbackRate: 0 })).toThrow(RangeError)
    expect(() => bus.play(buffer, { when: -1 })).toThrow(RangeError)
    expect(() => bus.play(buffer, { offset: -1 })).toThrow(RangeError)
    expect(() => bus.play(buffer, { offset: 2.5 })).toThrow(RangeError)
    expect(() => bus.play(buffer, { duration: 0 })).toThrow(RangeError)
    expect(() => bus.play(buffer, { spatial: { panningModel: 'bogus' as never } })).toThrow(
      TypeError,
    )
    expect(() => bus.play(buffer, { spatial: { maxDistance: 1, refDistance: 2 } })).toThrow(
      RangeError,
    )
    expect(fake.sources).toHaveLength(0)
  })

  it('routes spatial playback through a panner', () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const playback = bus.play(makeBuffer(fake), {
      spatial: {
        position: { x: 1, y: 2, z: 3 },
        orientation: { x: 0, y: 0, z: 1 },
        refDistance: 2,
        maxDistance: 50,
        rolloffFactor: 0.5,
        coneInnerAngle: 90,
        coneOuterAngle: 180,
        coneOuterGain: 0.2,
        panningModel: 'HRTF',
        distanceModel: 'linear',
      },
    })
    const panner = fake.panners[0]
    const playbackGain = playback.gain as unknown as FakeGain

    expect(panner.panningModel).toBe('HRTF')
    expect(panner.distanceModel).toBe('linear')
    expect(panner.refDistance).toBe(2)
    expect(panner.maxDistance).toBe(50)
    expect(panner.rolloffFactor).toBe(0.5)
    expect(panner.coneInnerAngle).toBe(90)
    expect(panner.coneOuterAngle).toBe(180)
    expect(panner.coneOuterGain).toBe(0.2)
    expect(panner.positionX.value).toBe(1)
    expect(panner.positionY.value).toBe(2)
    expect(panner.positionZ.value).toBe(3)
    expect(panner.orientationZ.value).toBe(1)
    expect(playbackGain.connects).toContain(panner)

    const spatialGain = panner.connects[0] as FakeGain
    expect(spatialGain.connects).toContain(bus.input)
  })

  it('stops every playback on the bus', async () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const first = bus.play(makeBuffer(fake))
    const second = bus.play(makeBuffer(fake))

    bus.stopAll()
    expect(fake.sources[0].stopCalls).toBe(1)
    expect(fake.sources[1].stopCalls).toBe(1)
    await Promise.all([first.ended, second.ended])
  })
})

describe('SpatialSource', () => {
  it('creates a panner routed into the bus and updates its transform', () => {
    const { fake, engine } = setup()
    const bus = engine.createBus('sfx')
    const spatial = bus.createSpatialSource({
      position: { x: 4, y: 5, z: 6 },
      orientation: { x: 0, y: 0, z: 1 },
    })
    const panner = fake.panners[0]
    const gain = spatial.gain as unknown as FakeGain

    expect(spatial.panner).toBe(panner)
    expect(gain.connects).toContain(bus.input)
    expect(panner.positionX.value).toBe(4)
    expect(panner.positionY.value).toBe(5)
    expect(panner.positionZ.value).toBe(6)
    expect(panner.orientationZ.value).toBe(1)

    spatial.setPosition(7, 8, 9)
    spatial.setOrientation(0, 1, 0)
    expect(panner.positionX.value).toBe(7)
    expect(panner.positionY.value).toBe(8)
    expect(panner.positionZ.value).toBe(9)
    expect(panner.orientationY.value).toBe(1)

    const destination = new FakeNode()
    spatial.connect(asNode(destination))
    expect(gain.connects).toContain(destination)
    spatial.disconnect()
    expect(gain.disconnectCount).toBeGreaterThan(0)

    expect(() => spatial.setPosition(NaN, 0, 0)).toThrow(RangeError)
    expect(() => spatial.setOrientation(0, Infinity, 0)).toThrow(RangeError)
    expect(() => spatial.connect({} as never)).toThrow(TypeError)
  })

  it('validates spatial options', () => {
    const { engine } = setup()
    const bus = engine.createBus('sfx')

    expect(() => bus.createSpatialSource({ refDistance: 0 })).toThrow(RangeError)
    expect(() => bus.createSpatialSource({ maxDistance: 1, refDistance: 2 })).toThrow(RangeError)
    expect(() => bus.createSpatialSource({ rolloffFactor: -1 })).toThrow(RangeError)
    expect(() => bus.createSpatialSource({ coneInnerAngle: 400 })).toThrow(RangeError)
    expect(() => bus.createSpatialSource({ coneOuterGain: 2 })).toThrow(RangeError)
    expect(() => bus.createSpatialSource({ panningModel: 'bogus' as never })).toThrow(TypeError)
    expect(() => bus.createSpatialSource({ distanceModel: 'bogus' as never })).toThrow(TypeError)
    expect(() => bus.createSpatialSource({ position: { x: 0, y: 0, z: NaN } })).toThrow(RangeError)
    expect(() => bus.createSpatialSource(null as never)).toThrow(TypeError)
  })
})

describe('AudioEngine listener', () => {
  it('updates listener position and orientation parameters', () => {
    const { fake, engine } = setup()
    fake.currentTime = 1.5

    engine.setListenerPosition(1, 2, 3)
    expect(fake.listener.positionX.value).toBe(1)
    expect(fake.listener.positionY.value).toBe(2)
    expect(fake.listener.positionZ.value).toBe(3)
    expect(fake.listener.positionX.calls[0]).toEqual({ value: 1, time: 1.5 })

    engine.setListenerOrientation(0, 0, -1, 0, 1, 0)
    expect(fake.listener.forwardZ.value).toBe(-1)
    expect(fake.listener.upY.value).toBe(1)

    expect(() => engine.setListenerPosition(NaN, 0, 0)).toThrow(RangeError)
    expect(() => engine.setListenerOrientation(0, 0, 0, 0, Infinity, 0)).toThrow(RangeError)
  })
})

describe('AudioEngine disposal', () => {
  it('stops playbacks, disconnects buses and is idempotent', async () => {
    const { fake, engine } = setup()
    const first = engine.createBus('sfx')
    const second = engine.createBus('music')
    const playback = first.play(makeBuffer(fake))
    second.play(makeBuffer(fake))

    engine.dispose()
    expect(fake.sources[0].stopCalls).toBe(1)
    expect(fake.sources[1].stopCalls).toBe(1)
    expect((engine.master as unknown as FakeGain).disconnectCount).toBe(1)
    expect(engine.busCount).toBe(0)
    expect(engine.isDisposed).toBe(true)
    await expect(playback.ended).resolves.toBeUndefined()

    engine.dispose()
    expect((engine.master as unknown as FakeGain).disconnectCount).toBe(1)

    expect(() => engine.createBus('later')).toThrow(Error)
    await expect(engine.resume()).rejects.toThrow(Error)
    await expect(engine.suspend()).rejects.toThrow(Error)
    expect(() => first.play(makeBuffer(fake))).toThrow(Error)
    expect(() => first.stopAll()).toThrow(Error)
  })
})
