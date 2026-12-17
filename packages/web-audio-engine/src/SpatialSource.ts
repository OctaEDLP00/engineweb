import type { SpatialOptions } from './types/index.js'
import { assertAudioNode, assertFinite, assertSpatialOptions } from './utils/validation.js'

/**
 * Spatialized output chain: `PannerNode → GainNode`.
 *
 * Connect a source into {@link panner} (`source.connect(spatial.panner)`) and
 * {@link connect} the spatial source to a bus or destination. {@link gain}
 * is a convenience output level; position updates go through the panner's
 * `AudioParam`s (with legacy `setPosition`/`setOrientation` fallbacks).
 */
export class SpatialSource {
  /** Native panner applying distance and cone attenuation. */
  readonly panner: PannerNode
  /** Output gain after the panner. */
  readonly gain: GainNode

  private readonly context: AudioContext

  /**
   * @internal Prefer `AudioBus.createSpatialSource` or `AudioBus.play` with
   * `spatial` options so the source is routed and tracked by the bus.
   */
  constructor(context: AudioContext, options?: SpatialOptions) {
    const resolved = assertSpatialOptions(options)
    this.context = context

    const panner = context.createPanner()
    panner.panningModel = resolved.panningModel
    panner.distanceModel = resolved.distanceModel
    panner.refDistance = resolved.refDistance
    panner.maxDistance = resolved.maxDistance
    panner.rolloffFactor = resolved.rolloffFactor
    panner.coneInnerAngle = resolved.coneInnerAngle
    panner.coneOuterAngle = resolved.coneOuterAngle
    panner.coneOuterGain = resolved.coneOuterGain

    const gain = context.createGain()
    panner.connect(gain)

    this.panner = panner
    this.gain = gain
    this.setPosition(resolved.position.x, resolved.position.y, resolved.position.z)
    this.setOrientation(resolved.orientation.x, resolved.orientation.y, resolved.orientation.z)
  }

  /**
   * Moves the source in world units.
   *
   * @throws {RangeError} On non-finite coordinates.
   */
  setPosition(x: number, y: number, z: number): void {
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    assertFinite(z, 'z')
    const panner = this.panner as PannerNode & {
      setPosition?: (x: number, y: number, z: number) => void
    }
    if (panner.positionX && typeof panner.positionX.setValueAtTime === 'function') {
      const now = this.context.currentTime
      panner.positionX.setValueAtTime(x, now)
      panner.positionY.setValueAtTime(y, now)
      panner.positionZ.setValueAtTime(z, now)
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(x, y, z)
    }
  }

  /**
   * Sets the direction the source faces (used for cone attenuation).
   *
   * @throws {RangeError} On non-finite components.
   */
  setOrientation(x: number, y: number, z: number): void {
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    assertFinite(z, 'z')
    const panner = this.panner as PannerNode & {
      setOrientation?: (x: number, y: number, z: number) => void
    }
    if (panner.orientationX && typeof panner.orientationX.setValueAtTime === 'function') {
      const now = this.context.currentTime
      panner.orientationX.setValueAtTime(x, now)
      panner.orientationY.setValueAtTime(y, now)
      panner.orientationZ.setValueAtTime(z, now)
    } else if (typeof panner.setOrientation === 'function') {
      panner.setOrientation(x, y, z)
    }
  }

  /**
   * Connects the spatial output (after the panner) to a destination.
   *
   * @throws {TypeError} When `destination` is not an AudioNode-like object.
   */
  connect(destination: AudioNode): void {
    this.gain.connect(assertAudioNode(destination, 'destination'))
  }

  /** Detaches the spatial output. The panner chain itself is preserved. */
  disconnect(): void {
    this.gain.disconnect()
  }
}
