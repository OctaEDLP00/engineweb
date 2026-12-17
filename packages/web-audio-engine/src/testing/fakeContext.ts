/**
 * Test-only fake Web Audio graph. Implements just enough of the `AudioContext`
 * surface to exercise the engine in Node without a browser.
 *
 * @internal
 */

export class FakeParam {
  readonly calls: Array<{ value: number; time: number }> = []

  constructor(public value = 0) {}

  setValueAtTime(value: number, time: number): this {
    this.value = value
    this.calls.push({ value, time })
    return this
  }
}

export class FakeNode {
  readonly connects: Array<unknown> = []
  disconnectCount = 0

  connect(destination: unknown): unknown {
    this.connects.push(destination)
    return destination
  }

  disconnect(): void {
    this.disconnectCount++
    this.connects.length = 0
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1)
}

export class FakeSource extends FakeNode {
  buffer: AudioBuffer | null = null
  loop = false
  readonly playbackRate = new FakeParam(1)
  onended: (() => void) | null = null
  readonly started: Array<{ when?: number; offset?: number; duration?: number }> = []
  stopCalls = 0

  start(when?: number, offset?: number, duration?: number): void {
    this.started.push({ when, offset, duration })
  }

  stop(): void {
    this.stopCalls++
    this.onended?.()
  }

  triggerEnded(): void {
    this.onended?.()
  }
}

export class FakePanner extends FakeNode {
  panningModel: PanningModelType = 'equalpower'
  distanceModel: DistanceModelType = 'inverse'
  refDistance = 1
  maxDistance = 10000
  rolloffFactor = 1
  coneInnerAngle = 360
  coneOuterAngle = 360
  coneOuterGain = 0
  readonly positionX = new FakeParam(0)
  readonly positionY = new FakeParam(0)
  readonly positionZ = new FakeParam(0)
  readonly orientationX = new FakeParam(1)
  readonly orientationY = new FakeParam(0)
  readonly orientationZ = new FakeParam(0)
  readonly positions: Array<[number, number, number]> = []
  readonly orientations: Array<[number, number, number]> = []

  setPosition(x: number, y: number, z: number): void {
    this.positions.push([x, y, z])
  }

  setOrientation(x: number, y: number, z: number): void {
    this.orientations.push([x, y, z])
  }
}

export class FakeDelay extends FakeNode {
  readonly delayTime = new FakeParam(0)
  maxDelayTime = 1

  constructor(maxDelayTime = 1) {
    super()
    this.maxDelayTime = maxDelayTime
  }
}

export class FakeFilter extends FakeNode {
  type: BiquadFilterType = 'lowpass'
  readonly frequency = new FakeParam(350)
  readonly Q = new FakeParam(1)
  readonly gain = new FakeParam(0)
  readonly detune = new FakeParam(0)
}

export class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24)
  readonly knee = new FakeParam(30)
  readonly ratio = new FakeParam(12)
  readonly attack = new FakeParam(0.003)
  readonly release = new FakeParam(0.25)
}

export class FakeWaveShaper extends FakeNode {
  curve: Float32Array | null = null
  oversample: OverSampleType = 'none'
}

export class FakeConvolver extends FakeNode {
  buffer: AudioBuffer | null = null
  normalize = true
}

export class FakeAudioBuffer {
  readonly duration: number
  private readonly channels: Array<Float32Array>

  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.duration = length / sampleRate
    this.channels = []
    for (let i = 0; i < numberOfChannels; i++) {
      this.channels.push(new Float32Array(length))
    }
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel]
  }
}

export class FakeListener {
  readonly positionX = new FakeParam(0)
  readonly positionY = new FakeParam(0)
  readonly positionZ = new FakeParam(0)
  readonly forwardX = new FakeParam(0)
  readonly forwardY = new FakeParam(0)
  readonly forwardZ = new FakeParam(-1)
  readonly upX = new FakeParam(0)
  readonly upY = new FakeParam(1)
  readonly upZ = new FakeParam(0)
  readonly positions: Array<[number, number, number]> = []
  readonly orientations: Array<[number, number, number, number, number, number]> = []

  setPosition(x: number, y: number, z: number): void {
    this.positions.push([x, y, z])
  }

  setOrientation(
    forwardX: number,
    forwardY: number,
    forwardZ: number,
    upX: number,
    upY: number,
    upZ: number,
  ): void {
    this.orientations.push([forwardX, forwardY, forwardZ, upX, upY, upZ])
  }
}

export class FakeContext {
  currentTime = 0
  sampleRate = 48000
  readonly destination = new FakeNode()
  readonly listener = new FakeListener()
  resumeCalls = 0
  suspendCalls = 0
  readonly gains: Array<FakeGain> = []
  readonly sources: Array<FakeSource> = []
  readonly panners: Array<FakePanner> = []
  readonly delays: Array<FakeDelay> = []
  readonly filters: Array<FakeFilter> = []
  readonly compressors: Array<FakeCompressor> = []
  readonly shapers: Array<FakeWaveShaper> = []
  readonly convolvers: Array<FakeConvolver> = []
  readonly buffers: Array<FakeAudioBuffer> = []

  createGain(): FakeGain {
    const node = new FakeGain()
    this.gains.push(node)
    return node
  }

  createBufferSource(): FakeSource {
    const node = new FakeSource()
    this.sources.push(node)
    return node
  }

  createPanner(): FakePanner {
    const node = new FakePanner()
    this.panners.push(node)
    return node
  }

  createDelay(maxDelayTime = 1): FakeDelay {
    const node = new FakeDelay(maxDelayTime)
    this.delays.push(node)
    return node
  }

  createBiquadFilter(): FakeFilter {
    const node = new FakeFilter()
    this.filters.push(node)
    return node
  }

  createDynamicsCompressor(): FakeCompressor {
    const node = new FakeCompressor()
    this.compressors.push(node)
    return node
  }

  createWaveShaper(): FakeWaveShaper {
    const node = new FakeWaveShaper()
    this.shapers.push(node)
    return node
  }

  createConvolver(): FakeConvolver {
    const node = new FakeConvolver()
    this.convolvers.push(node)
    return node
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeAudioBuffer {
    const buffer = new FakeAudioBuffer(numberOfChannels, length, sampleRate)
    this.buffers.push(buffer)
    return buffer
  }

  resume(): Promise<void> {
    this.resumeCalls++
    return Promise.resolve()
  }

  suspend(): Promise<void> {
    this.suspendCalls++
    return Promise.resolve()
  }
}
