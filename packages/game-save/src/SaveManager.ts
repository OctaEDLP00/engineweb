import type {
  LoadResult,
  Migrations,
  SaveBackend,
  SaveCodec,
  SaveEnvelope,
  SaveInfo,
  SaveManagerOptions,
} from './types.js'

const CLONE_CODEC: SaveCodec<unknown> = {
  encode: envelope => envelope,
  decode: raw => raw,
}

const JSON_CODEC: SaveCodec<unknown> = {
  encode: envelope => JSON.stringify(envelope),
  decode: raw => {
    if (typeof raw !== 'string')
      throw new TypeError('json codec expects the backend to store a string')
    return JSON.parse(raw)
  },
}

function assertKey(key: string): void {
  if (typeof key !== 'string' || key.length === 0) {
    throw new TypeError('save key must be a non-empty string')
  }
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value))
}

function isEnvelope(value: unknown): value is SaveEnvelope<unknown> {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { version?: unknown; savedAt?: unknown }
  return (
    Number.isInteger(candidate.version) && (candidate.version as number) >= 1 && 'data' in value
  )
}

/**
 * Versioned save manager: writes every payload inside a
 * {@link SaveEnvelope} that records the schema version it was written with,
 * and on load upgrades older saves through a chain of migration functions.
 *
 * The backend is any object with `get`/`set`/`delete` — structurally, a
 * `storage.namespace('saves')` from `@engineweb/browser-storage` fits with
 * no dependency in between.
 *
 * Failure model: {@link SaveManager.save} **rejects** on bad input or a
 * failing backend (a save is a write — never half-apply it);
 * {@link SaveManager.load} **never rejects** — corrupt files, broken
 * migrations and failed validation all come back as
 * `{ status: 'error' }`, so one bad slot cannot crash the load menu.
 *
 * @example
 * ```typescript
 * const saves = new SaveManager<GameSave>({
 *   backend: storage.namespace('saves'),
 *   version: 3,
 *   migrations: {
 *     1: data => ({ ...(data as SaveV1), difficulty: 'normal' }), // v1 → v2
 *     2: data => ({ ...(data as SaveV2), playtime: 0 }),          // v2 → v3
 *   },
 * })
 *
 * await saves.save('slot-1', { level: 3, hp: 12, difficulty: 'normal', playtime: 0 })
 *
 * const result = await saves.load('slot-1')
 * if (result.status === 'ok') {
 *   resume(result.data)
 *   // Persist the upgraded schema once, so the next load skips the chain.
 *   if (result.migrated) await saves.save('slot-1', result.data)
 * }
 * ```
 */
export class SaveManager<D> {
  readonly #backend: SaveBackend
  readonly #version: number
  readonly #migrations: Migrations
  readonly #codec: SaveCodec<D>
  readonly #validate: ((data: unknown) => boolean) | undefined
  readonly #now: () => number

  /**
   * @param options See {@link SaveManagerOptions}.
   * @throws TypeError for a malformed backend, codec, `validate` or `now`.
   * @throws RangeError for a non-positive-integer `version` or migration
   *   keys outside `[1, version)`.
   */
  constructor(options: SaveManagerOptions<D>) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('SaveManager expects an options object')
    }
    const { backend, version, migrations, codec, validate, now } = options
    if (backend === null || typeof backend !== 'object') {
      throw new TypeError('backend must be an object')
    }
    if (
      typeof backend.get !== 'function' ||
      typeof backend.set !== 'function' ||
      typeof backend.delete !== 'function'
    ) {
      throw new TypeError('backend must implement get(), set() and delete()')
    }
    if (!Number.isInteger(version) || version < 1) {
      throw new RangeError('version must be a positive integer')
    }

    let migrationsCopy: Migrations = {}
    if (migrations !== undefined) {
      if (migrations === null || typeof migrations !== 'object' || Array.isArray(migrations)) {
        throw new TypeError('migrations must be an object')
      }
      migrationsCopy = {}
      for (const [key, step] of Object.entries(migrations)) {
        const from = Number(key)
        if (!Number.isInteger(from) || from < 1 || from >= version) {
          throw new RangeError(`migration key "${key}" must be an integer in [1, ${version})`)
        }
        if (typeof step !== 'function') {
          throw new TypeError(`migration from version ${from} must be a function`)
        }
        migrationsCopy[from] = step
      }
    }

    let resolvedCodec: SaveCodec<D>
    if (codec === undefined || codec === 'clone') {
      resolvedCodec = CLONE_CODEC as SaveCodec<D>
    } else if (codec === 'json') {
      resolvedCodec = JSON_CODEC as SaveCodec<D>
    } else if (
      codec !== null &&
      typeof codec === 'object' &&
      typeof codec.encode === 'function' &&
      typeof codec.decode === 'function'
    ) {
      resolvedCodec = codec
    } else {
      throw new TypeError("codec must be 'clone', 'json' or an object with encode() and decode()")
    }

    if (validate !== undefined && typeof validate !== 'function') {
      throw new TypeError('validate must be a function')
    }
    if (now !== undefined && typeof now !== 'function') {
      throw new TypeError('now must be a function')
    }

    this.#backend = backend
    this.#version = version
    this.#migrations = migrationsCopy
    this.#codec = resolvedCodec
    this.#validate = validate
    this.#now = now ?? (() => Date.now())
  }

  /** Schema version this build writes. */
  get version(): number {
    return this.#version
  }

  /**
   * Write `data` under `key` as a v{@link version} envelope.
   *
   * @throws TypeError on an invalid key or a payload rejected by `validate`;
   *   propagates codec and backend failures. Never half-applies a write.
   */
  async save(key: string, data: D): Promise<void> {
    assertKey(key)
    if (this.#validate !== undefined && !this.#validate(data)) {
      throw new TypeError('save data failed validation')
    }
    const savedAt = this.#now()
    if (!Number.isFinite(savedAt)) {
      throw new TypeError('now() must return a finite number')
    }
    const encoded = this.#codec.encode({ version: this.#version, savedAt, data })
    await this.#backend.set(key, encoded)
  }

  /**
   * Read the save under `key`, running the migration chain when it is
   * older than this build. Never rejects — see {@link LoadResult} for the
   * statuses.
   */
  async load(key: string): Promise<LoadResult<D>> {
    assertKey(key)
    let raw: unknown
    try {
      raw = await this.#backend.get(key)
    } catch (error) {
      return { status: 'error', error: toError(error) }
    }
    if (raw === undefined) return { status: 'missing' }
    return this.#evaluate(raw)
  }

  /**
   * Version and timestamp of the stored save **without loading or
   * migrating it** — for a slot picker showing dates. Returns `null` when
   * the save is missing or unreadable; rejects only when the backend
   * itself fails.
   */
  async info(key: string): Promise<SaveInfo | null> {
    assertKey(key)
    const raw = await this.#backend.get(key)
    if (raw === undefined) return null
    try {
      const envelope = this.#codec.decode(raw)
      if (!isEnvelope(envelope)) return null
      return {
        version: envelope.version,
        savedAt: Number.isFinite(envelope.savedAt) ? envelope.savedAt : 0,
      }
    } catch {
      return null
    }
  }

  /**
   * Whether a save exists under `key`. Uses the backend's `has()` when
   * available, otherwise falls back to `get()`.
   */
  async exists(key: string): Promise<boolean> {
    assertKey(key)
    if (typeof this.#backend.has === 'function') return this.#backend.has(key)
    return (await this.#backend.get(key)) !== undefined
  }

  /**
   * Delete the save under `key`.
   * @returns Whether an entry was actually deleted.
   */
  async delete(key: string): Promise<boolean> {
    assertKey(key)
    return this.#backend.delete(key)
  }

  /**
   * Every key the backend holds — for a load-game menu.
   *
   * @throws Error when the backend does not implement `keys()`. Note the
   *   list covers the *whole* backend: use a namespaced or dedicated
   *   backend so unrelated keys never show up.
   */
  async list(): Promise<Array<string>> {
    if (typeof this.#backend.keys !== 'function') {
      throw new Error('backend does not support keys()')
    }
    return this.#backend.keys()
  }

  #evaluate(raw: unknown): LoadResult<D> {
    let decoded: unknown
    try {
      decoded = this.#codec.decode(raw)
    } catch (error) {
      return { status: 'error', error: toError(error) }
    }
    if (!isEnvelope(decoded)) {
      return { status: 'error', error: new Error('malformed save: expected a versioned envelope') }
    }

    const fromVersion = decoded.version
    const savedAt = Number.isFinite(decoded.savedAt) ? decoded.savedAt : 0
    if (fromVersion > this.#version) {
      return { status: 'future', version: fromVersion, savedAt }
    }

    let data = decoded.data
    let migrated = false
    if (fromVersion < this.#version) {
      try {
        let cursor = fromVersion
        while (cursor < this.#version) {
          const step = this.#migrations[cursor]
          if (step === undefined) {
            throw new Error(`missing migration from version ${cursor} to ${cursor + 1}`)
          }
          data = step(data)
          cursor++
        }
        migrated = true
      } catch (error) {
        return { status: 'error', error: toError(error), version: fromVersion }
      }
    }

    if (this.#validate !== undefined && !this.#validate(data)) {
      return {
        status: 'error',
        error: new Error('save data failed validation'),
        version: fromVersion,
      }
    }

    return {
      status: 'ok',
      data: data as D,
      version: this.#version,
      fromVersion,
      savedAt,
      migrated,
    }
  }
}
