import type { AssetCacheOptions } from './types.js'

/**
 * Typed wrapper around a named Cache API bucket for game assets.
 *
 * Responses are streamed to disk by the browser, so large textures, audio and
 * WASM payloads can be cached without copying them into IndexedDB. The cache is
 * opened lazily and can be injected for tests.
 *
 * @example
 * ```typescript
 * const assets = new AssetCache('my-game-v1')
 * const cached = await assets.match('/sprites/hero.png')
 * if (!cached) {
 *   const response = await fetch('/sprites/hero.png')
 *   await assets.put('/sprites/hero.png', response)
 * }
 * ```
 */
export class AssetCache {
  readonly #name: string
  readonly #cacheStorage: CacheStorage | undefined
  #cache: Promise<Cache> | null = null

  /**
   * @throws {TypeError} When `name` is not a non-empty string.
   */
  constructor(name: string, options: AssetCacheOptions = {}) {
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new TypeError('AssetCache name must be a non-empty string.')
    }
    this.#name = name
    this.#cacheStorage = options.cacheStorage ?? globalCacheStorage()
  }

  /** Cache bucket name. */
  get name(): string {
    return this.#name
  }

  /** Looks up a cached response. Resolves `undefined` on a miss. */
  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const cache = await this.#open()
    return (await cache.match(request)) ?? undefined
  }

  /** Stores (or replaces) a response for the given request. */
  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    const cache = await this.#open()
    await cache.put(request, response)
  }

  /** Removes a cached response. Resolves `true` when an entry was deleted. */
  async delete(request: RequestInfo | URL): Promise<boolean> {
    const cache = await this.#open()
    return cache.delete(request)
  }

  /** Every cached request in insertion order. */
  async keys(): Promise<Array<Request>> {
    const cache = await this.#open()
    return cache.keys()
  }

  /** Deletes every entry. The Cache API has no native `clear`. */
  async clear(): Promise<void> {
    const cache = await this.#open()
    const requests = await cache.keys()
    await Promise.all(requests.map(request => cache.delete(request)))
  }

  async #open(): Promise<Cache> {
    const cacheStorage = this.#cacheStorage
    if (!cacheStorage) {
      throw new Error(
        'The Cache API is unavailable in this environment. Pass a `cacheStorage` option or use `MemoryStorage` for data.',
      )
    }
    if (!this.#cache) {
      this.#cache = cacheStorage.open(this.#name).catch(error => {
        this.#cache = null
        throw error
      })
    }
    return this.#cache
  }
}

function globalCacheStorage(): CacheStorage | undefined {
  return typeof caches === 'undefined' ? undefined : caches
}
