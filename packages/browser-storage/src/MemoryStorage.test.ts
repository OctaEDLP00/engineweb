import { describe, expect, it } from 'vitest'
import { MemoryStorage } from './MemoryStorage.js'

interface Save {
  level: number
  inventory: Array<string>
}

describe('MemoryStorage', () => {
  it('stores and reads values', async () => {
    const storage = new MemoryStorage()
    await storage.set('slot-1', { level: 3 })

    expect(await storage.get<{ level: number }>('slot-1')).toEqual({ level: 3 })
    expect(storage.size).toBe(1)
  })

  it('resolves undefined for missing keys', async () => {
    const storage = new MemoryStorage()

    expect(await storage.get('missing')).toBeUndefined()
    expect(await storage.has('missing')).toBe(false)
  })

  it('reports deletion results', async () => {
    const storage = new MemoryStorage()
    await storage.set('a', 1)

    expect(await storage.delete('a')).toBe(true)
    expect(await storage.delete('a')).toBe(false)
    expect(await storage.has('a')).toBe(false)
  })

  it('lists keys in insertion order and clears everything', async () => {
    const storage = new MemoryStorage()
    await storage.set('a', 1)
    await storage.set('b', 2)

    expect(await storage.keys()).toEqual(['a', 'b'])

    await storage.clear()
    expect(await storage.keys()).toEqual([])
    expect(storage.size).toBe(0)
  })

  it('deep-clones on write so callers cannot mutate stored state', async () => {
    const storage = new MemoryStorage()
    const save: Save = { level: 1, inventory: ['sword'] }

    await storage.set('save', save)
    save.level = 99
    save.inventory.push('shield')

    expect(await storage.get<Save>('save')).toEqual({ level: 1, inventory: ['sword'] })
  })

  it('deep-clones on read so results never leak internal references', async () => {
    const storage = new MemoryStorage()
    await storage.set('save', { level: 2, inventory: ['potion'] })

    const first = await storage.get<Save>('save')
    first?.inventory.push('bomb')

    expect(await storage.get<Save>('save')).toEqual({ level: 2, inventory: ['potion'] })
  })

  it('preserves structured-cloneable values such as Map and Date', async () => {
    const storage = new MemoryStorage()
    const value = { scores: new Map([['ada', 10]]), at: new Date(0) }

    await storage.set('stats', value)

    const loaded = await storage.get<typeof value>('stats')
    expect(loaded?.scores.get('ada')).toBe(10)
    expect(loaded?.at).toEqual(new Date(0))
  })

  it('stores undefined values without losing the key', async () => {
    const storage = new MemoryStorage()
    await storage.set('empty', undefined)

    expect(await storage.has('empty')).toBe(true)
    expect(await storage.get('empty')).toBeUndefined()
  })

  it('rejects invalid keys', async () => {
    const storage = new MemoryStorage()

    await expect(storage.get('')).rejects.toThrow(TypeError)
    await expect(storage.set('', 1)).rejects.toThrow(TypeError)
    await expect(storage.delete('')).rejects.toThrow(TypeError)
    await expect(storage.has('')).rejects.toThrow(TypeError)
  })
})
