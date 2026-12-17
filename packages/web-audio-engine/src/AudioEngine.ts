import { AudioBus } from './AudioBus.js'
import type { AudioBusOptions, AudioEngineOptions } from './types/index.js'
import { assertFinite, assertName, assertVolume } from './utils/validation.js'

/**
 * Root of the Web Audio graph: owns the master gain, a registry of named
 * buses and the listener transform.
 *
 * ```typescript
 * const engine = new AudioEngine(new AudioContext())
 * const sfx = engine.createBus('sfx', { volume: 0.8 })
 * const music = engine.createBus('music', { volume: 0.4 })
 * sfx.play(explosionBuffer)
 * ```
 *
 * Construction validates the context before touching it, so Node and test
 * doubles get a `TypeError` instead of a bare `ReferenceError`.
 */
export class AudioEngine {
  /** Live context supplied to the constructor. */
  readonly context: AudioContext
  /** Master gain feeding `context.destination`. */
  readonly master: GainNode

  private readonly buses = new Map<string, AudioBus>()
  private disposed = false

  /**
   * @param context Live `AudioContext` (or a compatible duck-typed object).
   * @param options Master volume; defaults to `1` (no attenuation).
   * @throws {TypeError} When the context lacks the required factory methods,
   * `destination` or `listener`, or when options are not an object.
   * @throws {RangeError} When `masterVolume` is outside `[0, 1]`.
   */
  constructor(context: AudioContext, options: AudioEngineOptions = {}) {
    if (
      !context ||
      typeof context.createGain !== 'function' ||
      typeof context.createBufferSource !== 'function' ||
      typeof context.createPanner !== 'function' ||
      typeof context.createBuffer !== 'function' ||
      !context.destination ||
      !context.listener
    ) {
      throw new TypeError('AudioEngine requires an AudioContext')
    }
    if (options === null || typeof options !== 'object') {
      throw new TypeError('AudioEngine options must be an object')
    }
    const masterVolume = assertVolume(options.masterVolume ?? 1, 'masterVolume')

    this.context = context
    this.master = context.createGain()
    this.master.gain.value = masterVolume
    this.master.connect(context.destination)
  }

  /** Whether {@link dispose} has run. */
  get isDisposed(): boolean {
    return this.disposed
  }

  /** Number of registered buses. */
  get busCount(): number {
    return this.buses.size
  }

  /**
   * Resumes the underlying context (browsers start suspended until a user
   * gesture).
   *
   * @throws {Error} When the engine has been disposed.
   */
  async resume(): Promise<void> {
    this.assertActive()
    await this.context.resume()
  }

  /**
   * Suspends the underlying context. The graph is preserved.
   *
   * @throws {Error} When the engine has been disposed.
   */
  async suspend(): Promise<void> {
    this.assertActive()
    await this.context.suspend()
  }

  /**
   * Creates and registers a named bus routed to the master gain (or to
   * `options.destination`).
   *
   * @param name Unique, non-empty bus name.
   * @param options Volume, mute state and output destination.
   * @throws {TypeError} On blank names, non-object options, non-boolean mute
   * or non-node destinations.
   * @throws {RangeError} On volumes outside `[0, 1]`.
   * @throws {Error} On duplicate names or after disposal.
   */
  createBus(name: string, options?: AudioBusOptions): AudioBus {
    assertName(name)
    this.assertActive()
    if (this.buses.has(name)) {
      throw new Error(`AudioBus "${name}" already exists`)
    }
    const bus = new AudioBus(this.context, name, options, this.master)
    this.buses.set(name, bus)
    return bus
  }

  /**
   * Looks up a bus by name.
   *
   * @returns The bus, or `null` when absent (including after disposal).
   */
  getBus(name: string): AudioBus | null {
    return this.buses.get(name) ?? null
  }

  /**
   * Stops and detaches a bus, removing it from the registry.
   *
   * @returns `true` when a bus was removed, `false` when the name was unknown.
   */
  removeBus(name: string): boolean {
    const bus = this.buses.get(name)
    if (!bus) return false
    this.buses.delete(name)
    bus.dispose()
    return true
  }

  /**
   * Sets the listener position used by every `PannerNode`.
   *
   * @throws {RangeError} On non-finite coordinates.
   * @throws {Error} When the engine has been disposed.
   */
  setListenerPosition(x: number, y: number, z: number): void {
    this.assertActive()
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    assertFinite(z, 'z')
    const listener = this.context.listener as AudioListener & {
      setPosition?: (x: number, y: number, z: number) => void
    }
    if (listener.positionX && typeof listener.positionX.setValueAtTime === 'function') {
      const now = this.context.currentTime
      listener.positionX.setValueAtTime(x, now)
      listener.positionY.setValueAtTime(y, now)
      listener.positionZ.setValueAtTime(z, now)
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(x, y, z)
    }
  }

  /**
   * Sets the listener forward and up vectors used by every `PannerNode`.
   *
   * @throws {RangeError} On non-finite components.
   * @throws {Error} When the engine has been disposed.
   */
  setListenerOrientation(
    forwardX: number,
    forwardY: number,
    forwardZ: number,
    upX: number,
    upY: number,
    upZ: number,
  ): void {
    this.assertActive()
    assertFinite(forwardX, 'forwardX')
    assertFinite(forwardY, 'forwardY')
    assertFinite(forwardZ, 'forwardZ')
    assertFinite(upX, 'upX')
    assertFinite(upY, 'upY')
    assertFinite(upZ, 'upZ')
    const listener = this.context.listener as AudioListener & {
      setOrientation?: (
        forwardX: number,
        forwardY: number,
        forwardZ: number,
        upX: number,
        upY: number,
        upZ: number,
      ) => void
    }
    if (listener.forwardX && typeof listener.forwardX.setValueAtTime === 'function') {
      const now = this.context.currentTime
      listener.forwardX.setValueAtTime(forwardX, now)
      listener.forwardY.setValueAtTime(forwardY, now)
      listener.forwardZ.setValueAtTime(forwardZ, now)
      listener.upX.setValueAtTime(upX, now)
      listener.upY.setValueAtTime(upY, now)
      listener.upZ.setValueAtTime(upZ, now)
    } else if (typeof listener.setOrientation === 'function') {
      listener.setOrientation(forwardX, forwardY, forwardZ, upX, upY, upZ)
    }
  }

  /**
   * Stops every playback, disconnects every bus and the master gain.
   * Idempotent. The underlying `AudioContext` is left open — close it
   * yourself when you own it.
   */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const bus of this.buses.values()) {
      bus.dispose()
    }
    this.buses.clear()
    try {
      this.master.disconnect()
    } catch {
      // Already disconnected.
    }
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new Error('AudioEngine has been disposed')
    }
  }
}
