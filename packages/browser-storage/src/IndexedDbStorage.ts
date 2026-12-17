import { assertKey } from './keys.js'
import type { IndexedDbStorageOptions } from './types.js'
import type { StorageBackend } from './types.js'

const DEFAULT_DATABASE = 'engineweb'
const DEFAULT_STORE = 'keyval'
const DEFAULT_VERSION = 1

/**
 * IndexedDB-backed {@link StorageBackend}.
 *
 * The connection is opened lazily on the first operation, so constructing an
 * instance never touches the database. Missing object stores are created during
 * the `upgradeneeded` phase, which keeps schema setup self-contained.
 *
 * Values must be structured-cloneable (objects, arrays, `Map`, `Set`, `Blob`,
 * `ArrayBuffer`, primitives…). Functions and DOM nodes are rejected by
 * IndexedDB itself.
 *
 * @example
 * ```typescript
 * const storage = new IndexedDbStorage({ database: 'my-game', store: 'saves' })
 * await storage.set('slot-1', { level: 3, hp: 12 })
 * ```
 */
export class IndexedDbStorage implements StorageBackend {
  readonly #database: string
  readonly #store: string
  readonly #version: number
  readonly #factory: IDBFactory | undefined
  #connection: Promise<IDBDatabase> | null = null
  #db: IDBDatabase | null = null

  constructor(options: IndexedDbStorageOptions = {}) {
    this.#database = options.database ?? DEFAULT_DATABASE
    this.#store = options.store ?? DEFAULT_STORE
    this.#version = options.version ?? DEFAULT_VERSION
    this.#factory = options.factory ?? globalIndexedDb()
  }

  /** Database name this instance is bound to. */
  get database(): string {
    return this.#database
  }

  /** Object store name this instance is bound to. */
  get store(): string {
    return this.#store
  }

  /**
   * Opens the underlying connection eagerly.
   *
   * Useful to surface quota, permission or blocked-upgrade failures at boot
   * time instead of on the first write.
   */
  async ready(): Promise<void> {
    await this.#open()
  }

  async get<T>(key: string): Promise<T | undefined> {
    assertKey(key)
    const value = await this.#run('readonly', store => store.get(key))
    return value as T | undefined
  }

  async set<T>(key: string, value: T): Promise<void> {
    assertKey(key)
    await this.#run('readwrite', store => store.put(value, key))
  }

  async delete(key: string): Promise<boolean> {
    assertKey(key)
    const count = await this.#run('readonly', store => store.count(key))
    if (count === 0) return false
    await this.#run('readwrite', store => store.delete(key))
    return true
  }

  async clear(): Promise<void> {
    await this.#run('readwrite', store => store.clear())
  }

  async keys(): Promise<Array<string>> {
    const keys = await this.#run('readonly', store => store.getAllKeys())
    return keys.map(key => String(key))
  }

  async has(key: string): Promise<boolean> {
    assertKey(key)
    const count = await this.#run('readonly', store => store.count(key))
    return count > 0
  }

  /** Closes the connection. Safe to call multiple times. */
  async close(): Promise<void> {
    const connection = this.#connection
    this.#connection = null
    this.#db = null
    if (!connection) return
    try {
      const db = await connection
      db.close()
    } catch {
      // The connection never opened; nothing to close.
    }
  }

  #open(): Promise<IDBDatabase> {
    if (this.#db) return Promise.resolve(this.#db)
    if (this.#connection) return this.#connection

    const factory = this.#factory
    if (!factory) {
      return Promise.reject(
        new Error(
          'IndexedDB is not available in this environment. Pass a `factory` option or use `MemoryStorage` instead.',
        ),
      )
    }

    const connection = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest
      try {
        request = factory.open(this.#database, this.#version)
      } catch (error) {
        reject(error)
        return
      }

      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(this.#store)) {
          db.createObjectStore(this.#store)
        }
      }

      request.onsuccess = () => {
        const db = request.result
        this.#db = db
        db.onversionchange = () => {
          db.close()
          this.#db = null
          this.#connection = null
        }
        resolve(db)
      }

      request.onerror = () => {
        reject(request.error ?? new Error(`Failed to open IndexedDB database "${this.#database}".`))
      }
    })

    this.#connection = connection.catch(error => {
      this.#connection = null
      throw error
    })
    return this.#connection
  }

  #run<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return this.#open().then(
      db =>
        new Promise<T>((resolve, reject) => {
          let request: IDBRequest<T>
          try {
            const transaction = db.transaction(this.#store, mode)
            request = run(transaction.objectStore(this.#store))
          } catch (error) {
            reject(error)
            return
          }

          request.onsuccess = () => resolve(request.result)
          request.onerror = () =>
            reject(
              request.error ?? new Error(`IndexedDB request failed on store "${this.#store}".`),
            )
        }),
    )
  }
}

function globalIndexedDb(): IDBFactory | undefined {
  return typeof indexedDB === 'undefined' ? undefined : indexedDB
}
