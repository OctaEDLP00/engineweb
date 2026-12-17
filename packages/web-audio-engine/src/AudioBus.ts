import { AudioPlayback } from './AudioPlayback.js'
import { SpatialSource } from './SpatialSource.js'
import type { AudioBusOptions, PlayOptions, SpatialOptions } from './types/index.js'
import { assertAudioNode, assertName, assertPlayOptions, assertVolume } from './utils/validation.js'

/**
 * Named mixer channel: `input → gain → destination`.
 *
 * `input` is a unity-gain entry point so multiple sources and effects can be
 * summed before the volume stage; `gain` is the volume/mute node. The bus
 * output feeds the engine master unless another destination is supplied.
 */
export class AudioBus {
  /** Unique bus name within its engine. */
  readonly name: string
  /** Unity-gain entry point; connect sources and effect chains here. */
  readonly input: GainNode
  /** Volume/mute gain stage feeding the bus destination. */
  readonly gain: GainNode

  private readonly context: AudioContext
  private readonly playbacks = new Set<AudioPlayback>()
  private readonly spatialSources = new Set<SpatialSource>()
  private volumeValue = 1
  private mutedValue = false
  private disposed = false

  /**
   * @internal Create buses through {@link AudioEngine.createBus} so names are
   * validated and tracked by the engine.
   */
  constructor(
    context: AudioContext,
    name: string,
    options: AudioBusOptions | undefined,
    defaultDestination: AudioNode,
  ) {
    this.context = context
    this.name = assertName(name)

    if (options !== undefined && (options === null || typeof options !== 'object')) {
      throw new TypeError('bus options must be an object')
    }
    const volume = options?.volume ?? 1
    const muted = options?.muted ?? false
    assertVolume(volume, 'volume')
    if (typeof muted !== 'boolean') {
      throw new TypeError('muted must be a boolean')
    }
    const destination =
      options?.destination === undefined ?
        defaultDestination
      : assertAudioNode(options.destination, 'destination')

    const input = context.createGain()
    const gain = context.createGain()
    input.connect(gain)
    gain.connect(destination)

    this.input = input
    this.gain = gain
    this.volumeValue = volume
    this.mutedValue = muted
    this.applyGain()
  }

  /** Current linear bus volume in `[0, 1]` (ignores mute). */
  get volume(): number {
    return this.volumeValue
  }

  /** Sets the bus volume. Throws `RangeError` outside `[0, 1]`. */
  set volume(value: number) {
    this.setVolume(value)
  }

  /** Whether the bus output is muted. */
  get muted(): boolean {
    return this.mutedValue
  }

  /** Mutes or unmutes the bus, preserving {@link volume}. */
  set muted(value: boolean) {
    this.setMuted(value)
  }

  /**
   * Sets the bus volume.
   *
   * @param value Linear gain in `[0, 1]` (`0` = silent).
   * @throws {RangeError} On non-finite values or values outside `[0, 1]`.
   * @throws {Error} When the bus has been disposed.
   */
  setVolume(value: number): void {
    this.assertActive()
    this.volumeValue = assertVolume(value, 'volume')
    this.applyGain()
  }

  /**
   * Mutes or unmutes the bus without losing the stored volume.
   *
   * @throws {TypeError} On non-boolean values.
   * @throws {Error} When the bus has been disposed.
   */
  setMuted(muted: boolean): void {
    this.assertActive()
    if (typeof muted !== 'boolean') {
      throw new TypeError('muted must be a boolean')
    }
    this.mutedValue = muted
    this.applyGain()
  }

  /**
   * Routes the bus output to a node, replacing any previous destination.
   *
   * @throws {TypeError} When `destination` is not an AudioNode-like object.
   * @throws {Error} When the bus has been disposed.
   */
  connect(destination: AudioNode): void {
    this.assertActive()
    this.gain.disconnect()
    this.gain.connect(assertAudioNode(destination, 'destination'))
  }

  /**
   * Detaches the bus output. The input → gain chain stays intact, so calling
   * {@link connect} later resumes output.
   *
   * @throws {Error} When the bus has been disposed.
   */
  disconnect(): void {
    this.assertActive()
    this.gain.disconnect()
  }

  /**
   * Starts a buffer on this bus and returns a handle for stopping it.
   *
   * Options are validated before any node is created. Routing is
   * `source → playback gain → bus.input` or, with `spatial`,
   * `source → playback gain → panner → spatial gain → bus.input`.
   *
   * @param buffer Decoded `AudioBuffer` to play.
   * @param options Loop, volume, rate, scheduling and spatial settings.
   * @returns Handle with `stop()` and an `ended` promise.
   * @throws {TypeError} On non-buffers, non-object options or bad booleans.
   * @throws {RangeError} On invalid volume, rate, timing, offset or duration.
   * @throws {Error} When the bus has been disposed.
   */
  play(buffer: AudioBuffer, options?: PlayOptions): AudioPlayback {
    this.assertActive()
    if (!buffer || typeof buffer.getChannelData !== 'function') {
      throw new TypeError('play expects an AudioBuffer')
    }

    const resolved = assertPlayOptions(options, buffer.duration)
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.loop = resolved.loop
    source.playbackRate.value = resolved.playbackRate

    const gain = this.context.createGain()
    gain.gain.value = resolved.volume
    source.connect(gain)

    let spatial: SpatialSource | null = null
    if (resolved.spatial !== undefined) {
      spatial = new SpatialSource(this.context, resolved.spatial)
      gain.connect(spatial.panner)
      spatial.connect(this.input)
      this.spatialSources.add(spatial)
    } else {
      gain.connect(this.input)
    }

    const playback = new AudioPlayback(source, gain, spatial, ended => {
      this.playbacks.delete(ended)
    })
    this.playbacks.add(playback)

    const when = resolved.when ?? this.context.currentTime
    try {
      if (resolved.duration === undefined) {
        source.start(when, resolved.offset)
      } else {
        source.start(when, resolved.offset, resolved.duration)
      }
    } catch (error) {
      playback.stop()
      throw error
    }
    return playback
  }

  /**
   * Stops every playback started on this bus. Spatial sources created by
   * `createSpatialSource` stay connected.
   *
   * @throws {Error} When the bus has been disposed.
   */
  stopAll(): void {
    this.assertActive()
    for (const playback of this.playbacks) {
      playback.stop()
    }
  }

  /**
   * Creates a spatial chain already routed into this bus. Connect your own
   * source to `spatial.panner`, then start it.
   *
   * @param options Panner model, distances, cones and initial transform.
   * @throws {TypeError} On unknown models or non-object options.
   * @throws {RangeError} On out-of-range distances, cones or vectors.
   * @throws {Error} When the bus has been disposed.
   */
  createSpatialSource(options?: SpatialOptions): SpatialSource {
    this.assertActive()
    const spatial = new SpatialSource(this.context, options)
    spatial.connect(this.input)
    this.spatialSources.add(spatial)
    return spatial
  }

  /** @internal Called by `AudioEngine.removeBus` and `AudioEngine.dispose`. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const playback of this.playbacks) {
      playback.stop()
    }
    this.playbacks.clear()
    for (const spatial of this.spatialSources) {
      spatial.disconnect()
    }
    this.spatialSources.clear()
    try {
      this.gain.disconnect()
    } catch {
      // Already disconnected.
    }
    try {
      this.input.disconnect()
    } catch {
      // Already disconnected.
    }
  }

  private applyGain(): void {
    this.gain.gain.value = this.mutedValue ? 0 : this.volumeValue
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new Error(`AudioBus "${this.name}" has been disposed`)
    }
  }
}
