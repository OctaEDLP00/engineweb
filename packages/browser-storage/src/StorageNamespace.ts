import { assertKey } from './keys.js'
import type { StorageBackend } from './types.js'

/**
 * Key-prefixed view over a {@link StorageBackend}.
 *
 * Every operation is transparently rewritten as `name:key`, which lets several
 * subsystems (saves, settings, telemetry…) share one physical store without
 * colliding. `keys()` strips the prefix, so callers only ever see their own
 * keys, and `clear()` only deletes entries inside the namespace.
 */
export class StorageNamespace implements StorageBackend {
  readonly #backend: StorageBackend
  readonly #name: string
  readonly #prefix: string

  /**
   * @throws {TypeError} When `name` is not a non-empty string.
   */
  constructor(backend: StorageBackend, name: string) {
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new TypeError('Storage namespace name must be a non-empty string.')
    }
    this.#backend = backend
    this.#name = name
    this.#prefix = `${name}:`
  }

  /** Namespace name, without the trailing colon. */
  get name(): string {
    return this.#name
  }

  /** Prefix applied to every key, including the trailing colon. */
  get prefix(): string {
    return this.#prefix
  }

  /** Underlying backend shared by every namespace. */
  get backend(): StorageBackend {
    return this.#backend
  }

  async get<T>(key: string): Promise<T | undefined> {
    assertKey(key)
    return this.#backend.get<T>(this.#prefix + key)
  }

  async set<T>(key: string, value: T): Promise<void> {
    assertKey(key)
    await this.#backend.set(this.#prefix + key, value)
  }

  async delete(key: string): Promise<boolean> {
    assertKey(key)
    return this.#backend.delete(this.#prefix + key)
  }

  /** Deletes every entry that belongs to this namespace. */
  async clear(): Promise<void> {
    const keys = await this.keys()
    await Promise.all(keys.map(key => this.#backend.delete(this.#prefix + key)))
  }

  async keys(): Promise<Array<string>> {
    const keys = await this.#backend.keys()
    return keys
      .filter(key => key.startsWith(this.#prefix))
      .map(key => key.slice(this.#prefix.length))
  }

  async has(key: string): Promise<boolean> {
    assertKey(key)
    return this.#backend.has(this.#prefix + key)
  }
}
