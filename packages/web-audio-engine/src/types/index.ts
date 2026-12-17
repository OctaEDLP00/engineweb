/** A 3D vector in world units. */
export interface Vec3 {
  x: number
  y: number
  z: number
}

/**
 * Options for a spatial source or a spatial playback.
 *
 * All fields are optional. Coordinates are in world units; the engine never
 * scales them, so use the same unit system as your game (metres recommended
 * for `HRTF` panning).
 */
export interface SpatialOptions {
  /** Initial source position. Defaults to `{ x: 0, y: 0, z: 0 }`. */
  position?: Vec3
  /** Initial source orientation. Defaults to `{ x: 1, y: 0, z: 0 }` (facing +X). */
  orientation?: Vec3
  /** Distance at which the source is unattenuated. Must be `> 0`. Defaults to `1`. */
  refDistance?: number
  /** Maximum attenuation distance. Must be `>= refDistance`. Defaults to `10000`. */
  maxDistance?: number
  /** How fast the source attenuates with distance. Must be `>= 0`. Defaults to `1`. */
  rolloffFactor?: number
  /** Inner cone angle in degrees (`[0, 360]`) with no extra attenuation. Defaults to `360`. */
  coneInnerAngle?: number
  /** Outer cone angle in degrees (`[0, 360]`). Defaults to `360`. */
  coneOuterAngle?: number
  /** Gain outside the outer cone, in `[0, 1]`. Defaults to `0`. */
  coneOuterGain?: number
  /** Panning algorithm. Defaults to `'equalpower'` (`'HRTF'` costs more CPU). */
  panningModel?: PanningModelType
  /** Distance attenuation curve. Defaults to `'inverse'`. */
  distanceModel?: DistanceModelType
}

/** Options for {@link AudioBus.play}. */
export interface PlayOptions {
  /** Loop the buffer until `stop()` is called. Defaults to `false`. */
  loop?: boolean
  /** Per-playback linear gain in `[0, 1]`. Defaults to `1`. */
  volume?: number
  /** Playback rate multiplier. Must be `> 0`. Defaults to `1`. */
  playbackRate?: number
  /** Context time (seconds) to start at. Must be finite and `>= 0`. Defaults to now. */
  when?: number
  /** Offset into the buffer in seconds. Must be finite and `>= 0`. Defaults to `0`. */
  offset?: number
  /** Seconds to play before stopping. Must be finite and `> 0` when provided. */
  duration?: number
  /** Route the playback through a `PannerNode` instead of straight into the bus. */
  spatial?: SpatialOptions
}

/** Options for `new AudioEngine(context, options)`. */
export interface AudioEngineOptions {
  /** Master output gain in `[0, 1]`. Defaults to `1`. */
  masterVolume?: number
}

/** Options for {@link AudioEngine.createBus}. */
export interface AudioBusOptions {
  /** Initial bus volume in `[0, 1]`. Defaults to `1`. */
  volume?: number
  /** Start muted. Defaults to `false`. */
  muted?: boolean
  /** Node the bus output feeds. Defaults to the engine master gain. */
  destination?: AudioNode
}

/** Built-in insert effect kinds supported by `createEffect`. */
export type EffectKind = 'delay' | 'filter' | 'compressor' | 'distortion' | 'reverb'

/**
 * Options accepted by `createEffect`. Only the fields relevant to the chosen
 * {@link EffectKind} are read; unknown fields are ignored.
 */
export interface EffectOptions {
  /** `delay`: delay time in seconds, `[0, maxDelayTime]`. Defaults to `0.25`. */
  delayTime?: number
  /** `delay`: maximum delay time in seconds, `(0, 60]`. Defaults to `1`. */
  maxDelayTime?: number
  /** `delay`: feedback amount in `[0, 1)`. Defaults to `0.3`. */
  feedback?: number
  /** `filter`: biquad type. Defaults to `'lowpass'`. */
  filterType?: BiquadFilterType
  /** `filter`: cutoff/centre frequency in Hz, `[10, sampleRate / 2]`. Defaults to `1000`. */
  frequency?: number
  /** `filter`: quality factor, `>= 0`. Defaults to `1`. */
  q?: number
  /** `filter`: shelf/peak gain in dB, `[-40, 40]`. Defaults to `0`. */
  filterGain?: number
  /** `compressor`: threshold in dB, `[-100, 0]`. Defaults to `-24`. */
  threshold?: number
  /** `compressor`: knee in dB, `[0, 40]`. Defaults to `30`. */
  knee?: number
  /** `compressor`: compression ratio, `[1, 20]`. Defaults to `12`. */
  ratio?: number
  /** `compressor`: attack in seconds, `[0, 1]`. Defaults to `0.003`. */
  attack?: number
  /** `compressor`: release in seconds, `[0, 1]`. Defaults to `0.25`. */
  release?: number
  /** `distortion`: drive amount in `[0, 1]`. Defaults to `0.5`. */
  amount?: number
  /** `distortion`: oversampling mode. Defaults to `'4x'`. */
  oversample?: OverSampleType
  /** `reverb`: impulse length in seconds, `[0.05, 10]`. Defaults to `2`. */
  duration?: number
  /** `reverb`: exponential decay rate, `[0.1, 10]` (higher = shorter tail). Defaults to `2`. */
  decay?: number
  /** `reverb`: reverse the impulse envelope. Defaults to `false`. */
  reverse?: boolean
  /** `reverb`: apply the convolver's built-in impulse normalisation. Defaults to `true`. */
  normalize?: boolean
}
