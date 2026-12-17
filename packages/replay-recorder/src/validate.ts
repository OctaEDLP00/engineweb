import { REPLAY_FORMAT_VERSION } from './const.js'
import type { Replay } from './types.js'

/**
 * Runtime check that `value` is a well-formed {@link Replay}: an object with
 * a positive integer `version` this build understands, an object `meta` and
 * `frames` whose ticks are non-negative integers in strictly increasing
 * order.
 *
 * Used by {@link parseReplay} and the {@link InputPlayback} constructor —
 * call it yourself when a replay arrives from a worker or the network.
 *
 * @throws TypeError when the shape is wrong; RangeError when the format
 *   version is newer than this build supports (refusing instead of silently
 *   dropping frames written by a future version).
 */
export function validateReplay(value: unknown): asserts value is Replay<unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('replay must be an object')
  }
  const candidate = value as { version?: unknown; meta?: unknown; frames?: unknown }

  if (!Number.isInteger(candidate.version) || (candidate.version as number) < 1) {
    throw new TypeError('malformed replay: "version" must be a positive integer')
  }
  if ((candidate.version as number) > REPLAY_FORMAT_VERSION) {
    throw new RangeError(
      `replay was written by format version ${candidate.version}, but only version ${REPLAY_FORMAT_VERSION} is supported`,
    )
  }

  if (
    typeof candidate.meta !== 'object' ||
    candidate.meta === null ||
    Array.isArray(candidate.meta)
  ) {
    throw new TypeError('malformed replay: "meta" must be an object')
  }
  if (!Array.isArray(candidate.frames)) {
    throw new TypeError('malformed replay: "frames" must be an array')
  }

  let previous = -1
  for (let i = 0; i < candidate.frames.length; i++) {
    const frame = candidate.frames[i] as { tick?: unknown; data?: unknown } | null | undefined
    if (typeof frame !== 'object' || frame === null || !('data' in frame)) {
      throw new TypeError(`malformed replay: frame ${i} must be an object with tick and data`)
    }
    if (!Number.isInteger(frame.tick) || (frame.tick as number) < 0) {
      throw new TypeError(`malformed replay: frame ${i} tick must be a non-negative integer`)
    }
    if ((frame.tick as number) <= previous) {
      throw new RangeError(`malformed replay: frame ${i} tick must strictly increase`)
    }
    previous = frame.tick as number
  }
}
