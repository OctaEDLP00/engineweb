import type { Replay } from './types.js'
import { validateReplay } from './validate.js'

/**
 * Serialize a replay to a JSON string (format version
 * {@link REPLAY_FORMAT_VERSION}).
 *
 * Validates first, so a malformed replay never reaches the file. The
 * `data` payloads must be JSON-friendly — functions, `Map`s and cyclic
 * objects make `JSON.stringify` throw.
 *
 * @throws TypeError when the replay is malformed or contains
 *   non-serializable data; RangeError for a newer format version.
 */
export function serializeReplay(replay: Replay<unknown>): string {
  validateReplay(replay)
  return JSON.stringify(replay)
}

/**
 * Parse a JSON replay produced by {@link serializeReplay} — the inverse,
 * with the same validation as the {@link InputPlayback} constructor.
 *
 * @param json The replay file contents.
 * @throws TypeError when `json` is not a string, is not valid JSON (with
 *   the original error as `cause`), or describes a malformed replay;
 *   RangeError when the format version is newer than this build supports.
 */
export function parseReplay<T>(json: string): Replay<T> {
  if (typeof json !== 'string') throw new TypeError('parseReplay expects a JSON string')
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch (error) {
    throw new TypeError('replay is not valid JSON', { cause: error })
  }
  validateReplay(value)
  return value as Replay<T>
}
