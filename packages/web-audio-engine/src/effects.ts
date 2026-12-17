import type { EffectKind, EffectOptions } from './types/index.js'
import {
  assertInRange,
  assertNonNegative,
  assertPositive,
  assertVolume,
} from './utils/validation.js'

/** Curve resolution used by the distortion waveshaper. */
const DISTORTION_CURVE_SIZE = 2048
/** Number of channels generated for reverb impulses (stereo). */
const REVERB_CHANNELS = 2

const EFFECT_KINDS = new Set<string>(['delay', 'filter', 'compressor', 'distortion', 'reverb'])
const FILTER_TYPES = new Set<string>([
  'lowpass',
  'highpass',
  'bandpass',
  'lowshelf',
  'highshelf',
  'peaking',
  'notch',
  'allpass',
])
const OVERSAMPLE_TYPES = new Set<string>(['none', '2x', '4x'])

/**
 * Creates a single insert effect node for the given context.
 *
 * - `delay`: `DelayNode` with an internal feedback loop.
 * - `filter`: `BiquadFilterNode` (any native filter type).
 * - `compressor`: `DynamicsCompressorNode`.
 * - `distortion`: `WaveShaperNode` with a generated soft-clip curve.
 * - `reverb`: `ConvolverNode` with a procedurally generated stereo impulse
 *   (no network fetch, no assets).
 *
 * The returned node has no input connected yet: route a bus or source into
 * it, then connect its output onward.
 *
 * @param context Live `AudioContext`.
 * @param kind Effect family; anything else throws `TypeError`.
 * @param options Per-kind settings; unknown fields are ignored.
 * @throws {TypeError} On unknown kinds, bad option objects, filter types,
 * oversampling modes or a context missing the required factory method.
 * @throws {RangeError} On out-of-range numeric options.
 */
export function createEffect(
  context: AudioContext,
  kind: EffectKind,
  options: EffectOptions = {},
): AudioNode {
  if (!EFFECT_KINDS.has(kind)) {
    throw new TypeError(
      "createEffect: kind must be one of 'delay', 'filter', 'compressor', 'distortion' or 'reverb'",
    )
  }
  if (!context || typeof context !== 'object') {
    throw new TypeError('createEffect requires an AudioContext')
  }
  if (options === null || typeof options !== 'object') {
    throw new TypeError('createEffect: options must be an object')
  }

  switch (kind) {
    case 'delay':
      return createDelay(context, options)
    case 'filter':
      return createFilter(context, options)
    case 'compressor':
      return createCompressor(context, options)
    case 'distortion':
      return createDistortion(context, options)
    case 'reverb':
      return createReverb(context, options)
  }
}

function createDelay(context: AudioContext, options: EffectOptions): DelayNode {
  if (typeof context.createDelay !== 'function' || typeof context.createGain !== 'function') {
    throw new TypeError('createEffect: context cannot create delay nodes')
  }
  const maxDelayTime = assertPositive(options.maxDelayTime ?? 1, 'maxDelayTime')
  if (maxDelayTime > 60) {
    throw new RangeError('maxDelayTime must be <= 60')
  }
  const delayTime = assertInRange(options.delayTime ?? 0.25, 0, maxDelayTime, 'delayTime')
  const feedback = assertInRange(options.feedback ?? 0.3, 0, 1, 'feedback')
  if (feedback >= 1) {
    throw new RangeError('feedback must be < 1')
  }

  const delay = context.createDelay(maxDelayTime)
  delay.delayTime.value = delayTime
  if (feedback > 0) {
    const loop = context.createGain()
    loop.gain.value = feedback
    delay.connect(loop)
    loop.connect(delay)
  }
  return delay
}

function createFilter(context: AudioContext, options: EffectOptions): BiquadFilterNode {
  if (typeof context.createBiquadFilter !== 'function') {
    throw new TypeError('createEffect: context cannot create biquad filters')
  }
  const filterType = options.filterType ?? 'lowpass'
  if (!FILTER_TYPES.has(filterType)) {
    throw new TypeError('filterType must be a valid BiquadFilterType')
  }
  const nyquist = context.sampleRate / 2
  const frequency = assertInRange(options.frequency ?? 1000, 10, nyquist, 'frequency')
  const q = assertNonNegative(options.q ?? 1, 'q')
  const filterGain = assertInRange(options.filterGain ?? 0, -40, 40, 'filterGain')

  const filter = context.createBiquadFilter()
  filter.type = filterType
  filter.frequency.value = frequency
  filter.Q.value = q
  filter.gain.value = filterGain
  return filter
}

function createCompressor(context: AudioContext, options: EffectOptions): DynamicsCompressorNode {
  if (typeof context.createDynamicsCompressor !== 'function') {
    throw new TypeError('createEffect: context cannot create compressors')
  }
  const threshold = assertInRange(options.threshold ?? -24, -100, 0, 'threshold')
  const knee = assertInRange(options.knee ?? 30, 0, 40, 'knee')
  const ratio = assertInRange(options.ratio ?? 12, 1, 20, 'ratio')
  const attack = assertInRange(options.attack ?? 0.003, 0, 1, 'attack')
  const release = assertInRange(options.release ?? 0.25, 0, 1, 'release')

  const compressor = context.createDynamicsCompressor()
  compressor.threshold.value = threshold
  compressor.knee.value = knee
  compressor.ratio.value = ratio
  compressor.attack.value = attack
  compressor.release.value = release
  return compressor
}

function createDistortion(context: AudioContext, options: EffectOptions): WaveShaperNode {
  if (typeof context.createWaveShaper !== 'function') {
    throw new TypeError('createEffect: context cannot create waveshapers')
  }
  const amount = assertVolume(options.amount ?? 0.5, 'amount')
  const oversample = options.oversample ?? '4x'
  if (!OVERSAMPLE_TYPES.has(oversample)) {
    throw new TypeError("oversample must be 'none', '2x' or '4x'")
  }

  const curve = new Float32Array(DISTORTION_CURVE_SIZE)
  const drive = amount * 100
  const deg = Math.PI / 180
  for (let i = 0; i < DISTORTION_CURVE_SIZE; i++) {
    const x = (2 * i) / (DISTORTION_CURVE_SIZE - 1) - 1
    const shaped = ((3 + drive) * x * 20 * deg) / (Math.PI + drive * Math.abs(x))
    curve[i] = Math.max(-1, Math.min(1, shaped))
  }

  const shaper = context.createWaveShaper()
  shaper.curve = curve
  shaper.oversample = oversample
  return shaper
}

function createReverb(context: AudioContext, options: EffectOptions): ConvolverNode {
  if (typeof context.createConvolver !== 'function' || typeof context.createBuffer !== 'function') {
    throw new TypeError('createEffect: context cannot create convolvers')
  }
  const duration = assertInRange(options.duration ?? 2, 0.05, 10, 'duration')
  const decay = assertInRange(options.decay ?? 2, 0.1, 10, 'decay')
  const reverse = options.reverse ?? false
  if (typeof reverse !== 'boolean') {
    throw new TypeError('reverse must be a boolean')
  }
  const normalize = options.normalize ?? true
  if (typeof normalize !== 'boolean') {
    throw new TypeError('normalize must be a boolean')
  }

  const sampleRate = context.sampleRate
  const length = Math.max(1, Math.floor(sampleRate * duration))
  const impulse = context.createBuffer(REVERB_CHANNELS, length, sampleRate)
  for (let channel = 0; channel < REVERB_CHANNELS; channel++) {
    const data = impulse.getChannelData(channel)
    for (let i = 0; i < length; i++) {
      const t = i / length
      const envelope = reverse ? Math.pow(t, decay) : Math.pow(1 - t, decay)
      data[i] = (Math.random() * 2 - 1) * envelope
    }
  }

  const convolver = context.createConvolver()
  convolver.buffer = impulse
  convolver.normalize = normalize
  return convolver
}
