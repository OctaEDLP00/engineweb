import { afterEach, describe, expect, it, vi } from 'vitest'
import { IndexedDbStorage } from './IndexedDbStorage.js'
import { createFakeIndexedDb } from './testing/fakeIndexedDb.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('IndexedDbStorage', () => {
  it('exposes its configuration and defaults', () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    expect(storage.database).toBe('engineweb')
    expect(storage.store).toBe('keyval')

    const custom = new IndexedDbStorage({
      database: 'my-game',
      store: 'saves',
      version: 3,
      factory: fake.factory,
    })
    expect(custom.database).toBe('my-game')
    expect(custom.store).toBe('saves')
  })

  it('opens the database lazily', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    expect(fake.databases.size).toBe(0)

    await storage.set('a', 1)
    expect(fake.databases.has('engineweb')).toBe(true)
  })

  it('creates the object store on upgrade', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory, store: 'saves' })

    await storage.ready()

    const db = fake.databases.get('engineweb')
    expect(db?.version).toBe(1)
    expect(db?.stores.has('saves')).toBe(true)
  })

  it('round-trips values', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    await storage.set('save', { level: 4, inventory: ['axe'] })

    expect(await storage.get<{ level: number }>('save')).toEqual({
      level: 4,
      inventory: ['axe'],
    })
    expect(await storage.has('save')).toBe(true)
    expect(await storage.get('missing')).toBeUndefined()
  })

  it('stores structured clones, not live references', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })
    const save = { level: 1, inventory: ['sword'] }

    await storage.set('save', save)
    save.inventory.push('shield')

    const loaded = await storage.get<typeof save>('save')
    expect(loaded).toEqual({ level: 1, inventory: ['sword'] })
  })

  it('deletes keys and reports whether they existed', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    await storage.set('a', 1)
    expect(await storage.delete('a')).toBe(true)
    expect(await storage.delete('a')).toBe(false)
    expect(await storage.has('a')).toBe(false)
  })

  it('lists and clears keys', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    await storage.set('a', 1)
    await storage.set('b', 2)
    expect(await storage.keys()).toEqual(['a', 'b'])

    await storage.clear()
    expect(await storage.keys()).toEqual([])
  })

  it('adds new stores on version upgrades without dropping data', async () => {
    const fake = createFakeIndexedDb()
    const saves = new IndexedDbStorage({ factory: fake.factory, store: 'saves' })
    await saves.set('slot-1', { level: 2 })

    const settings = new IndexedDbStorage({
      factory: fake.factory,
      store: 'settings',
      version: 2,
    })
    await settings.set('volume', 0.5)

    const db = fake.databases.get('engineweb')
    expect(db?.version).toBe(2)
    expect(db?.stores.has('saves')).toBe(true)
    expect(db?.stores.has('settings')).toBe(true)
    expect(await saves.get('slot-1')).toEqual({ level: 2 })
    expect(await settings.get('volume')).toBe(0.5)
  })

  it('reopens after close', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    await storage.set('a', 1)
    await storage.close()
    await storage.set('b', 2)

    expect(await storage.keys()).toEqual(['a', 'b'])
  })

  it('rejects with a clear error when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const storage = new IndexedDbStorage()

    await expect(storage.get('a')).rejects.toThrow(/IndexedDB is not available/)
    await expect(storage.set('a', 1)).rejects.toThrow(/IndexedDB is not available/)
  })

  it('propagates synchronous open failures', async () => {
    const factory = {
      open: () => {
        throw new Error('blocked by policy')
      },
    } as unknown as IDBFactory
    const storage = new IndexedDbStorage({ factory })

    await expect(storage.ready()).rejects.toThrow('blocked by policy')
  })

  it('propagates request failures for missing stores', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })
    await storage.ready()

    fake.databases.get('engineweb')?.stores.delete('keyval')

    await expect(storage.get('a')).rejects.toThrow(/was not found/)
  })

  it('rejects invalid keys', async () => {
    const fake = createFakeIndexedDb()
    const storage = new IndexedDbStorage({ factory: fake.factory })

    await expect(storage.get('')).rejects.toThrow(TypeError)
    await expect(storage.set('', 1)).rejects.toThrow(TypeError)
    await expect(storage.delete('')).rejects.toThrow(TypeError)
    await expect(storage.has('')).rejects.toThrow(TypeError)
  })
})
