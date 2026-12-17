import { IndexedDbStorage } from './IndexedDbStorage.js'
import { MemoryStorage } from './MemoryStorage.js'
import { StorageNamespace } from './StorageNamespace.js'
import type { BrowserStorageOptions, StorageBackend } from './types.js'

/**
 * Facade that picks the best available backend: IndexedDB in browsers, an
 * in-memory store during SSR, in workers without IndexedDB, or in tests.
 *
 * Feature detection happens once, in the constructor, and can be bypassed with
 * the `backend` option. Namespaces are cheap views over the same backend.
 *
 * @example
 * ```typescript
 * const storage = await BrowserStorage.open({ database: 'my-game' })
 * const saves = storage.namespace('saves')
 * const settings = storage.namespace('settings')
 *
 * await saves.set('slot-1', { level: 3 })
 * await settings.set('volume', 0.8)
 * ```
 */
export class BrowserStorage implements StorageBackend {
  readonly #backend: StorageBackend
  readonly #indexedDb: IndexedDbStorage | null

  constructor(options: BrowserStorageOptions = {}) {
    if (options.backend) {
      this.#backend = options.backend
      this.#indexedDb = null
      return
    }

    if (hasIndexedDb()) {
      const indexedDb = new IndexedDbStorage({
        database: options.database,
        store: options.store,
        version: options.version,
      })
      this.#indexedDb = indexedDb
      this.#backend = indexedDb
      return
    }

    this.#indexedDb = null
    this.#backend = new MemoryStorage()
  }

  /**
   * Creates a storage facade and eagerly opens the IndexedDB connection when
   * that backend was selected.
   *
   * Prefer this over `new BrowserStorage()` at boot: it surfaces blocked or
   * denied database upgrades immediately, so the caller can fall back to
   * `{ backend: new MemoryStorage() }`.
   */
  static async open(options: BrowserStorageOptions = {}): Promise<BrowserStorage> {
    const storage = new BrowserStorage(options)
    await storage.#indexedDb?.ready()
    return storage
  }

  /** Backend actually in use (IndexedDB, memory or an injected one). */
  get backend(): StorageBackend {
    return this.#backend
  }

  /** Whether the facade is backed by IndexedDB. */
  get isPersistent(): boolean {
    return this.#indexedDb !== null
  }

  /** Creates a key-prefixed view over this storage. */
  namespace(name: string): StorageNamespace {
    return new StorageNamespace(this.#backend, name)
  }

  async get<T>(key: string): Promise<T | undefined> {
    return this.#backend.get<T>(key)
  }

  async set<T>(key: string, value: T): Promise<void> {
    await this.#backend.set(key, value)
  }

  async delete(key: string): Promise<boolean> {
    return this.#backend.delete(key)
  }

  async clear(): Promise<void> {
    await this.#backend.clear()
  }

  async keys(): Promise<Array<string>> {
    return this.#backend.keys()
  }

  async has(key: string): Promise<boolean> {
    return this.#backend.has(key)
  }
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}
