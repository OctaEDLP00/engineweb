import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrowserStorage } from './BrowserStorage.js'
import { IndexedDbStorage } from './IndexedDbStorage.js'
import { MemoryStorage } from './MemoryStorage.js'
import { createFakeIndexedDb } from './testing/fakeIndexedDb.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BrowserStorage', () => {
  it('falls back to memory when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const storage = new BrowserStorage()

    expect(storage.backend).toBeInstanceOf(MemoryStorage)
    expect(storage.isPersistent).toBe(false)

    await storage.set('a', 1)
    expect(await storage.get('a')).toBe(1)
  })

  it('selects IndexedDB when the global API exists', async () => {
    const fake = createFakeIndexedDb()
    vi.stubGlobal('indexedDB', fake.factory)
    const storage = new BrowserStorage({ database: 'my-game', store: 'saves' })

    expect(storage.backend).toBeInstanceOf(IndexedDbStorage)
    expect(storage.isPersistent).toBe(true)

    await storage.set('slot', { level: 2 })
    expect(await storage.get('slot')).toEqual({ level: 2 })
    expect(fake.databases.get('my-game')?.stores.has('saves')).toBe(true)
  })

  it('uses an injected backend as-is', async () => {
    const injected = new MemoryStorage()
    const storage = new BrowserStorage({ backend: injected })

    expect(storage.backend).toBe(injected)
    expect(storage.isPersistent).toBe(false)

    await storage.set('a', 1)
    expect(await injected.get('a')).toBe(1)
  })

  it('open() resolves with a ready facade', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const storage = await BrowserStorage.open()

    await storage.set('a', 1)
    expect(await storage.get('a')).toBe(1)
  })

  it('open() eagerly opens IndexedDB', async () => {
    const fake = createFakeIndexedDb()
    vi.stubGlobal('indexedDB', fake.factory)

    await BrowserStorage.open({ database: 'my-game' })

    expect(fake.databases.has('my-game')).toBe(true)
  })

  it('open() propagates database failures so callers can fall back', async () => {
    const factory = {
      open: () => {
        throw new Error('denied')
      },
    } as unknown as IDBFactory
    vi.stubGlobal('indexedDB', factory)

    await expect(BrowserStorage.open()).rejects.toThrow('denied')
  })

  it('delegates the full backend contract', async () => {
    const storage = new BrowserStorage({ backend: new MemoryStorage() })

    await storage.set('a', 1)
    await storage.set('b', 2)

    expect(await storage.has('a')).toBe(true)
    expect(await storage.keys()).toEqual(['a', 'b'])
    expect(await storage.delete('a')).toBe(true)
    expect(await storage.delete('a')).toBe(false)

    await storage.clear()
    expect(await storage.keys()).toEqual([])
  })

  describe('namespaces', () => {
    it('prefixes keys on the shared backend', async () => {
      const backend = new MemoryStorage()
      const storage = new BrowserStorage({ backend })
      const saves = storage.namespace('saves')

      await saves.set('slot-1', { level: 1 })

      expect(await backend.get('saves:slot-1')).toEqual({ level: 1 })
      expect(await backend.keys()).toEqual(['saves:slot-1'])
      expect(saves.prefix).toBe('saves:')
      expect(saves.name).toBe('saves')
    })

    it('isolates namespaces from each other', async () => {
      const storage = new BrowserStorage({ backend: new MemoryStorage() })
      const saves = storage.namespace('saves')
      const settings = storage.namespace('settings')

      await saves.set('a', 'save')
      await settings.set('a', 'setting')

      expect(await saves.get('a')).toBe('save')
      expect(await settings.get('a')).toBe('setting')
      expect(await saves.keys()).toEqual(['a'])
      expect(await settings.keys()).toEqual(['a'])
    })

    it('strips the prefix from keys()', async () => {
      const storage = new BrowserStorage({ backend: new MemoryStorage() })
      const saves = storage.namespace('saves')

      await saves.set('slot-1', 1)
      await saves.set('slot-2', 2)

      expect(await saves.keys()).toEqual(['slot-1', 'slot-2'])
    })

    it('clears only its own entries', async () => {
      const storage = new BrowserStorage({ backend: new MemoryStorage() })
      const saves = storage.namespace('saves')
      const settings = storage.namespace('settings')

      await saves.set('a', 1)
      await settings.set('a', 2)

      await saves.clear()

      expect(await saves.keys()).toEqual([])
      expect(await settings.get('a')).toBe(2)
      expect(await storage.keys()).toEqual(['settings:a'])
    })

    it('supports the rest of the backend contract', async () => {
      const storage = new BrowserStorage({ backend: new MemoryStorage() })
      const saves = storage.namespace('saves')

      await saves.set('a', 1)
      expect(await saves.has('a')).toBe(true)
      expect(await saves.delete('a')).toBe(true)
      expect(await saves.has('a')).toBe(false)
      expect(saves.backend).toBe(storage.backend)
    })

    it('rejects empty namespace names', () => {
      const storage = new BrowserStorage({ backend: new MemoryStorage() })

      expect(() => storage.namespace('')).toThrow(TypeError)
      expect(() => storage.namespace('  ')).toThrow(TypeError)
    })

    it('rejects invalid keys', async () => {
      const storage = new BrowserStorage({ backend: new MemoryStorage() })
      const saves = storage.namespace('saves')

      await expect(saves.get('')).rejects.toThrow(TypeError)
      await expect(saves.set('', 1)).rejects.toThrow(TypeError)
    })
  })
})
