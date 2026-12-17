import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssetCache } from './AssetCache.js'

function toKey(request: RequestInfo | URL): string {
  if (typeof request === 'string') return request
  if (request instanceof URL) return request.toString()
  return request.url
}

class FakeCache {
  readonly entries = new Map<string, Response>()

  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    return this.entries.get(toKey(request))
  }

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    this.entries.set(toKey(request), response)
  }

  async delete(request: RequestInfo | URL): Promise<boolean> {
    return this.entries.delete(toKey(request))
  }

  async keys(): Promise<Array<Request>> {
    return [...this.entries.keys()].map(url => ({ url }) as unknown as Request)
  }
}

class FakeCacheStorage {
  readonly opened: Array<string> = []
  readonly buckets = new Map<string, FakeCache>()

  async open(name: string): Promise<FakeCache> {
    this.opened.push(name)
    let cache = this.buckets.get(name)
    if (!cache) {
      cache = new FakeCache()
      this.buckets.set(name, cache)
    }
    return cache
  }
}

function createFakeCacheStorage(): { cacheStorage: CacheStorage; fake: FakeCacheStorage } {
  const fake = new FakeCacheStorage()
  return { cacheStorage: fake as unknown as CacheStorage, fake }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AssetCache', () => {
  it('rejects empty names', () => {
    expect(() => new AssetCache('')).toThrow(TypeError)
    expect(() => new AssetCache('   ')).toThrow(TypeError)
    expect(() => new AssetCache(42 as unknown as string)).toThrow(TypeError)
  })

  it('opens the named bucket lazily', async () => {
    const { cacheStorage, fake } = createFakeCacheStorage()
    const cache = new AssetCache('my-game-v1', { cacheStorage })

    expect(cache.name).toBe('my-game-v1')
    expect(fake.opened).toEqual([])

    await cache.keys()
    expect(fake.opened).toEqual(['my-game-v1'])
  })

  it('puts and matches responses', async () => {
    const { cacheStorage } = createFakeCacheStorage()
    const cache = new AssetCache('assets', { cacheStorage })
    const response = new Response('hero', { status: 200 })

    await cache.put('/sprites/hero.png', response)

    const matched = await cache.match('/sprites/hero.png')
    expect(matched?.status).toBe(200)
    expect(await matched?.text()).toBe('hero')
    expect(await cache.match('/sprites/missing.png')).toBeUndefined()
  })

  it('accepts Request and URL inputs', async () => {
    const { cacheStorage } = createFakeCacheStorage()
    const cache = new AssetCache('assets', { cacheStorage })

    await cache.put(new Request('https://game.test/audio/theme.ogg'), new Response('audio'))

    expect(await cache.match(new URL('https://game.test/audio/theme.ogg'))).toBeDefined()
    expect(await cache.match(new Request('https://game.test/audio/theme.ogg'))).toBeDefined()
  })

  it('deletes single entries', async () => {
    const { cacheStorage } = createFakeCacheStorage()
    const cache = new AssetCache('assets', { cacheStorage })
    await cache.put('/a', new Response('a'))

    expect(await cache.delete('/a')).toBe(true)
    expect(await cache.delete('/a')).toBe(false)
  })

  it('lists keys and clears the bucket', async () => {
    const { cacheStorage, fake } = createFakeCacheStorage()
    const cache = new AssetCache('assets', { cacheStorage })
    await cache.put('/a', new Response('a'))
    await cache.put('/b', new Response('b'))

    expect((await cache.keys()).map(request => request.url)).toEqual(['/a', '/b'])

    await cache.clear()
    expect(await cache.keys()).toEqual([])
    expect(fake.buckets.get('assets')?.entries.size).toBe(0)
  })

  it('only clears its own bucket', async () => {
    const { cacheStorage } = createFakeCacheStorage()
    const first = new AssetCache('first', { cacheStorage })
    const second = new AssetCache('second', { cacheStorage })
    await first.put('/a', new Response('a'))
    await second.put('/b', new Response('b'))

    await first.clear()

    expect(await first.keys()).toEqual([])
    expect(await second.keys()).toHaveLength(1)
  })

  it('rejects with a clear error when the Cache API is unavailable', async () => {
    vi.stubGlobal('caches', undefined)
    const cache = new AssetCache('assets')

    await expect(cache.match('/a')).rejects.toThrow(/Cache API is unavailable/)
    await expect(cache.put('/a', new Response('a'))).rejects.toThrow(/Cache API is unavailable/)
    await expect(cache.keys()).rejects.toThrow(/Cache API is unavailable/)
    await expect(cache.clear()).rejects.toThrow(/Cache API is unavailable/)
  })
})
