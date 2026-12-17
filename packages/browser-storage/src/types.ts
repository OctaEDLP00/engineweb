/** Persistence backends and their option shapes. */

/**
 * Minimal asynchronous key/value contract shared by every backend.
 *
 * Implementations are expected to be safe to call concurrently and to reject
 * with a clear `Error` when the underlying platform API is unavailable.
 */
export interface StorageBackend {
  /** Reads a value, or `undefined` when the key does not exist. */
  get<T>(key: string): Promise<T | undefined>
  /** Writes a value, overwriting any previous entry. */
  set<T>(key: string, value: T): Promise<void>
  /** Removes a key. Resolves `true` when an entry was actually deleted. */
  delete(key: string): Promise<boolean>
  /** Removes every entry in this backend. */
  clear(): Promise<void>
  /** Every stored key, in implementation-defined order. */
  keys(): Promise<Array<string>>
  /** Whether the key currently exists. */
  has(key: string): Promise<boolean>
}

/** Options accepted by {@link IndexedDbStorage}. */
export interface IndexedDbStorageOptions {
  /** Database name. Defaults to `engineweb`. */
  database?: string
  /** Object store name. Defaults to `keyval`. */
  store?: string
  /** Schema version. Defaults to `1`. Bump it when adding stores. */
  version?: number
  /** Injection point for tests or non-global IndexedDB implementations. */
  factory?: IDBFactory
}

/** Options accepted by {@link AssetCache}. */
export interface AssetCacheOptions {
  /** Injection point for tests or non-global Cache API implementations. */
  cacheStorage?: CacheStorage
}

/** Options accepted by {@link BrowserStorage}. */
export interface BrowserStorageOptions {
  /** Forwarded to {@link IndexedDbStorage}. */
  database?: string
  /** Forwarded to {@link IndexedDbStorage}. */
  store?: string
  /** Forwarded to {@link IndexedDbStorage}. */
  version?: number
  /** Forces a concrete backend, bypassing feature detection. */
  backend?: StorageBackend
}
