import type { PlayOptions, SpatialOptions, Vec3 } from '../types/index.js'

/** Default source orientation: facing +X, matching the Web Audio default. */
const DEFAULT_ORIENTATION: Vec3 = { x: 1, y: 0, z: 0 }
/** Default source position: the origin. */
const DEFAULT_POSITION: Vec3 = { x: 0, y: 0, z: 0 }

const PANNING_MODELS = new Set<string>(['equalpower', 'HRTF'])
const DISTANCE_MODELS = new Set<string>(['linear', 'inverse', 'exponential'])

/** Resolved, validated spatial configuration used by `SpatialSource`. */
export interface NormalizedSpatialOptions {
  position: Vec3
  orientation: Vec3
  refDistance: number
  maxDistance: number
  rolloffFactor: number
  coneInnerAngle: number
  coneOuterAngle: number
  coneOuterGain: number
  panningModel: PanningModelType
  distanceModel: DistanceModelType
}

/** Resolved, validated playback configuration used by `AudioBus.play`. */
export interface NormalizedPlayOptions {
  loop: boolean
  volume: number
  playbackRate: number
  when: number | undefined
  offset: number
  duration: number | undefined
  spatial: SpatialOptions | undefined
}

/**
 * Ensures a numeric value is finite.
 *
 * @throws {RangeError} On `NaN`, `±Infinity` or non-numbers.
 */
export function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`)
  }
  return value
}

/**
 * Ensures a numeric value lies in an inclusive range.
 *
 * @throws {RangeError} When non-finite or outside `[min, max]`.
 */
export function assertInRange(value: number, min: number, max: number, label: string): number {
  assertFinite(value, label)
  if (value < min || value > max) {
    throw new RangeError(`${label} must be within [${min}, ${max}]`)
  }
  return value
}

/**
 * Ensures a numeric value is strictly positive.
 *
 * @throws {RangeError} When non-finite or `<= 0`.
 */
export function assertPositive(value: number, label: string): number {
  assertFinite(value, label)
  if (value <= 0) {
    throw new RangeError(`${label} must be > 0`)
  }
  return value
}

/**
 * Ensures a numeric value is non-negative.
 *
 * @throws {RangeError} When non-finite or `< 0`.
 */
export function assertNonNegative(value: number, label: string): number {
  assertFinite(value, label)
  if (value < 0) {
    throw new RangeError(`${label} must be >= 0`)
  }
  return value
}

/**
 * Ensures a linear gain is inside `[0, 1]`.
 *
 * @throws {RangeError} When non-finite or outside `[0, 1]`.
 */
export function assertVolume(value: number, label: string): number {
  return assertInRange(value, 0, 1, label)
}

/**
 * Ensures a bus name is a non-empty, non-whitespace string.
 *
 * @throws {TypeError} On non-strings or blank names.
 */
export function assertName(name: string): string {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new TypeError('bus name must be a non-empty string')
  }
  return name
}

/**
 * Ensures a value looks like an `AudioNode` (duck-typed so test doubles and
 * cross-realm nodes work).
 *
 * @throws {TypeError} Without `connect` and `disconnect` methods.
 */
export function assertAudioNode(value: AudioNode, label: string): AudioNode {
  if (
    !value ||
    typeof (value as AudioNode).connect !== 'function' ||
    typeof (value as AudioNode).disconnect !== 'function'
  ) {
    throw new TypeError(`${label} must be an AudioNode`)
  }
  return value
}

/**
 * Validates a `{ x, y, z }` object with finite components.
 *
 * @throws {TypeError} When the value is not an object.
 * @throws {RangeError} When any component is non-finite.
 */
export function assertVec3(value: Vec3, label: string): Vec3 {
  if (!value || typeof value !== 'object') {
    throw new TypeError(`${label} must be a { x, y, z } object`)
  }
  assertFinite(value.x, `${label}.x`)
  assertFinite(value.y, `${label}.y`)
  assertFinite(value.z, `${label}.z`)
  return value
}

/**
 * Validates spatial options and applies documented defaults.
 *
 * @throws {TypeError} On non-object options or unknown panning/distance models.
 * @throws {RangeError} On out-of-range distances, rolloff, cones or vectors.
 */
export function assertSpatialOptions(options?: SpatialOptions): NormalizedSpatialOptions {
  if (options === undefined) options = {}
  if (options === null || typeof options !== 'object') {
    throw new TypeError('spatial options must be an object')
  }

  const position =
    options.position === undefined ?
      { ...DEFAULT_POSITION }
    : { ...assertVec3(options.position, 'position') }
  const orientation =
    options.orientation === undefined ?
      { ...DEFAULT_ORIENTATION }
    : { ...assertVec3(options.orientation, 'orientation') }

  const refDistance = assertPositive(options.refDistance ?? 1, 'refDistance')
  const maxDistance = assertPositive(options.maxDistance ?? 10000, 'maxDistance')
  if (maxDistance < refDistance) {
    throw new RangeError('maxDistance must be >= refDistance')
  }
  const rolloffFactor = assertNonNegative(options.rolloffFactor ?? 1, 'rolloffFactor')
  const coneInnerAngle = assertInRange(options.coneInnerAngle ?? 360, 0, 360, 'coneInnerAngle')
  const coneOuterAngle = assertInRange(options.coneOuterAngle ?? 360, 0, 360, 'coneOuterAngle')
  const coneOuterGain = assertVolume(options.coneOuterGain ?? 0, 'coneOuterGain')

  const panningModel = options.panningModel ?? 'equalpower'
  if (!PANNING_MODELS.has(panningModel)) {
    throw new TypeError("panningModel must be 'equalpower' or 'HRTF'")
  }
  const distanceModel = options.distanceModel ?? 'inverse'
  if (!DISTANCE_MODELS.has(distanceModel)) {
    throw new TypeError("distanceModel must be 'linear', 'inverse' or 'exponential'")
  }

  return {
    position,
    orientation,
    refDistance,
    maxDistance,
    rolloffFactor,
    coneInnerAngle,
    coneOuterAngle,
    coneOuterGain,
    panningModel: panningModel as PanningModelType,
    distanceModel: distanceModel as DistanceModelType,
  }
}

/**
 * Validates playback options and applies documented defaults. `when` stays
 * `undefined` so the caller can resolve it against `context.currentTime`.
 *
 * @param options Candidate options (`undefined` is accepted).
 * @param bufferDuration Duration of the buffer, used to bound `offset`.
 * @throws {TypeError} On non-object options or non-boolean `loop`.
 * @throws {RangeError} On invalid volume, rate, timing, offset or duration.
 */
export function assertPlayOptions(
  options: PlayOptions | undefined,
  bufferDuration: number,
): NormalizedPlayOptions {
  if (options === undefined) options = {}
  if (options === null || typeof options !== 'object') {
    throw new TypeError('play options must be an object')
  }

  const loop = options.loop ?? false
  if (typeof loop !== 'boolean') {
    throw new TypeError('loop must be a boolean')
  }
  const volume = assertVolume(options.volume ?? 1, 'volume')
  const playbackRate = assertPositive(options.playbackRate ?? 1, 'playbackRate')
  const when = options.when === undefined ? undefined : assertNonNegative(options.when, 'when')
  const offset = assertNonNegative(options.offset ?? 0, 'offset')
  if (Number.isFinite(bufferDuration) && offset > bufferDuration) {
    throw new RangeError('offset must be <= buffer.duration')
  }
  let duration: number | undefined
  if (options.duration !== undefined) {
    duration = assertPositive(options.duration, 'duration')
  }
  const spatial = options.spatial
  if (spatial !== undefined) assertSpatialOptions(spatial)

  return { loop, volume, playbackRate, when, offset, duration, spatial }
}
