import { cloneValue } from './clone.js'
import { assertKey } from './keys.js'
import type { StorageBackend } from './types.js'

/**
 * In-memory {@link StorageBackend} for tests, server-side rendering and
 * environments without persistent storage.
 *
 * Values are deep-cloned with `structuredClone` (or a JSON fallback) on both
 * `set` and `get`, so internal references never leak to callers.
 */
export class MemoryStorage implements StorageBackend {
  readonly #values = new Map<string, unknown>()

  /** Number of stored entries. */
  get size(): number {
    return this.#values.size
  }

  async get<T>(key: string): Promise<T | undefined> {
    assertKey(key)
    if (!this.#values.has(key)) return undefined
    return cloneValue(this.#values.get(key)) as T
  }

  async set<T>(key: string, value: T): Promise<void> {
    assertKey(key)
    this.#values.set(key, cloneValue(value))
  }

  async delete(key: string): Promise<boolean> {
    assertKey(key)
    return this.#values.delete(key)
  }

  async clear(): Promise<void> {
    this.#values.clear()
  }

  async keys(): Promise<Array<string>> {
    return [...this.#values.keys()]
  }

  async has(key: string): Promise<boolean> {
    assertKey(key)
    return this.#values.has(key)
  }
}
