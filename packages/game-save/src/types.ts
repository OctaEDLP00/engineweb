/**
 * Versioned save envelopes, backends, codecs and migration maps.
 */

/**
 * The wrapper written for every save: records the schema version the data
 * was written with, a timestamp, and the payload itself.
 */
export interface SaveEnvelope<D> {
  /** Schema version the payload was written with. Positive integer. */
  version: number
  /** Write time in milliseconds (`Date.now()` by default). */
  savedAt: number
  /** The payload itself. */
  data: D
}

/**
 * Minimal asynchronous key/value contract a save can be stored through.
 *
 * Structurally compatible with `@engineweb/browser-storage`: its
 * `IndexedDbStorage`, `MemoryStorage`, `BrowserStorage` facade and — most
 * commonly — a `storage.namespace('saves')` all satisfy it without this
 * package depending on anything.
 *
 * `has` and `keys` are optional: `exists()` falls back to `get()` when
 * `has` is missing, and `list()` requires `keys`.
 */
export interface SaveBackend {
  /** Reads a value, or `undefined` when the key does not exist. */
  get(key: string): Promise<unknown | undefined>
  /** Writes a value, overwriting any previous entry. */
  set(key: string, value: unknown): Promise<void>
  /** Removes a key. Resolves `true` when an entry was actually deleted. */
  delete(key: string): Promise<boolean>
  /** Whether the key currently exists. Optional. */
  has?(key: string): Promise<boolean>
  /** Every stored key. Optional — required by `list()`. */
  keys?(): Promise<Array<string>>
}

/** Metadata about a save, readable without loading or migrating it. */
export interface SaveInfo {
  /** Schema version currently stored on disk. */
  version: number
  /** Write time in milliseconds. */
  savedAt: number
}

/**
 * Outcome of {@link SaveManager.load} — `load` never rejects; every
 * problem with the stored file itself is reported as a status.
 *
 * - `missing` — no save under this key.
 * - `ok` — data ready to use; `migrated` tells whether the migration chain
 *   ran (and `fromVersion` which version it started from).
 * - `future` — the save was written by a newer schema than this build
 *   understands; loading it would silently discard data, so it is refused.
 * - `error` — the file is corrupt, a migration threw or is missing, or
 *   `validate` rejected the result. `version` is present when readable.
 */
export type LoadResult<D> =
  | { status: 'missing' }
  | {
      status: 'ok'
      data: D
      /** Schema version of this build (post-migration). */
      version: number
      /** Schema version the save was stored with. */
      fromVersion: number
      savedAt: number
      migrated: boolean
    }
  | { status: 'future'; version: number; savedAt: number }
  | { status: 'error'; error: Error; version?: number }

/**
 * Migration functions keyed by the version they **accept** (the source
 * version): `{ 1: data => … }` turns a v1 save into v2. Applying the chain
 * `fromVersion → fromVersion + 1 → … → current` is how old saves upgrade.
 *
 * Inputs are `unknown` because the chain crosses schema boundaries — cast
 * inside each step.
 */
export type Migrations = Record<number, (data: unknown) => unknown>

/**
 * Converts an envelope to the value handed to the backend, and back.
 * `decode` may throw — `load` reports it as `{ status: 'error' }`.
 *
 * Use `'clone'` (default; structured-clone backends such as IndexedDB or
 * memory) or `'json'` (string backends) instead of writing your own
 * unless you need a custom format.
 */
export interface SaveCodec<D> {
  encode(envelope: SaveEnvelope<D>): unknown
  decode(raw: unknown): unknown
}

export interface SaveManagerOptions<D> {
  /** Where saves are stored. Any object with `get`/`set`/`delete`. */
  backend: SaveBackend
  /** Current schema version of this build. Positive integer, starting at 1. */
  version: number
  /** Step-by-step migrations keyed by their source version. */
  migrations?: Migrations
  /**
   * `'clone'` (default) stores the envelope as a structured clone — for
   * IndexedDB/memory backends. `'json'` stores a JSON string — for
   * string-only backends. Or supply a custom {@link SaveCodec}.
   */
  codec?: 'clone' | 'json' | SaveCodec<D>
  /**
   * Sanity check run on every payload — on save, and on load *after*
   * migrations. Return `false` to reject the data (save throws, load
   * returns `{ status: 'error' }`).
   */
  validate?: (data: unknown) => boolean
  /** Time source in milliseconds. Defaults to `Date.now`. */
  now?: () => number
}
