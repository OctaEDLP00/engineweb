import { describe, expect, it } from 'vitest'
import { SaveManager } from './SaveManager.js'
import type { Migrations, SaveBackend, SaveManagerOptions } from './types.js'

interface TestSave {
  level: number
  hp: number
}

interface FixtureBackend {
  backend: SaveBackend
  store: Map<string, unknown>
}

function makeBackend(initial?: Record<string, unknown>, withExtras = true): FixtureBackend {
  const store = new Map<string, unknown>(Object.entries(initial ?? {}))
  const backend: SaveBackend = {
    get: async key => store.get(key),
    set: async (key, value) => {
      store.set(key, value)
    },
    delete: async key => store.delete(key),
  }
  if (withExtras) {
    backend.has = async key => store.has(key)
    backend.keys = async () => [...store.keys()]
  }
  return { backend, store }
}

function makeManager(
  overrides: Partial<SaveManagerOptions<TestSave>> = {},
  fixture: FixtureBackend = makeBackend(),
): { saves: SaveManager<TestSave>; fixture: FixtureBackend } {
  const saves = new SaveManager<TestSave>({
    backend: fixture.backend,
    version: 1,
    ...overrides,
  })
  return { saves, fixture }
}

function envelope(version: number, data: unknown, savedAt = 1_000): Record<string, unknown> {
  return { version, savedAt, data }
}

describe('SaveManager construction', () => {
  it('rejects malformed options', () => {
    expect(() => new SaveManager(null as never)).toThrow(TypeError)
    expect(() => new SaveManager(42 as never)).toThrow(TypeError)
    expect(() => new SaveManager({ backend: null, version: 1 } as never)).toThrow(TypeError)
    expect(() => new SaveManager({ backend: {}, version: 1 } as never)).toThrow(TypeError)
    expect(
      () => new SaveManager({ backend: { get: 1, set: 2, delete: 3 }, version: 1 } as never),
    ).toThrow(TypeError)
  })

  it('rejects invalid versions', () => {
    const { backend } = makeBackend()
    expect(() => new SaveManager({ backend, version: 0 })).toThrow(RangeError)
    expect(() => new SaveManager({ backend, version: -1 })).toThrow(RangeError)
    expect(() => new SaveManager({ backend, version: 1.5 })).toThrow(RangeError)
    expect(() => new SaveManager({ backend, version: Number.NaN })).toThrow(RangeError)
  })

  it('rejects malformed migrations', () => {
    const { backend } = makeBackend()
    expect(() => new SaveManager({ backend, version: 3, migrations: null as never })).toThrow(
      TypeError,
    )
    expect(() => new SaveManager({ backend, version: 3, migrations: [] as never })).toThrow(
      TypeError,
    )
    // Keys outside [1, version) — 0, the current version itself, future
    // versions and non-integers are all refused.
    expect(() => new SaveManager({ backend, version: 3, migrations: { 0: d => d } })).toThrow(
      RangeError,
    )
    expect(() => new SaveManager({ backend, version: 3, migrations: { 3: d => d } })).toThrow(
      RangeError,
    )
    expect(() => new SaveManager({ backend, version: 3, migrations: { 4: d => d } })).toThrow(
      RangeError,
    )
    expect(() => new SaveManager({ backend, version: 3, migrations: { 1.5: d => d } })).toThrow(
      RangeError,
    )
    expect(
      () => new SaveManager({ backend, version: 3, migrations: { x: (d: unknown) => d } as never }),
    ).toThrow(RangeError)
    expect(
      () => new SaveManager({ backend, version: 3, migrations: { 1: 'nope' as never } }),
    ).toThrow(TypeError)
  })

  it('rejects malformed codec, validate and now', () => {
    const { backend } = makeBackend()
    expect(() => new SaveManager({ backend, version: 1, codec: 7 as never })).toThrow(TypeError)
    expect(() => new SaveManager({ backend, version: 1, codec: { encode: 1 } as never })).toThrow(
      TypeError,
    )
    expect(() => new SaveManager({ backend, version: 1, codec: null as never })).toThrow(TypeError)
    expect(() => new SaveManager({ backend, version: 1, validate: 'x' as never })).toThrow(
      TypeError,
    )
    expect(() => new SaveManager({ backend, version: 1, now: 'x' as never })).toThrow(TypeError)
  })

  it('copies the migrations map so later mutation cannot corrupt it', async () => {
    const migrations: Migrations = {
      1: data => ({ ...(data as TestSave), hp: 999 }),
    }
    const fixture = makeBackend({ slot: envelope(1, { level: 1, hp: 1 }) })
    const saves = new SaveManager<TestSave>({ backend: fixture.backend, version: 2, migrations })

    // Tamper with the caller's map after construction…
    migrations[1] = () => {
      throw new Error('tampered')
    }

    // …the manager still runs its own copy of the original step.
    const result = await saves.load('slot')
    expect(result.status === 'ok' && result.data).toEqual({ level: 1, hp: 999 })
  })
})

describe('SaveManager save/load roundtrip', () => {
  it('writes a versioned envelope and reads it back unmigrated', async () => {
    let now = 1_700_000_000_000
    const { saves, fixture } = makeManager({ version: 2, now: () => now })

    await saves.save('slot-1', { level: 3, hp: 12 })

    const stored = fixture.store.get('slot-1') as Record<string, unknown>
    expect(stored).toEqual({ version: 2, savedAt: now, data: { level: 3, hp: 12 } })

    now = 1_700_000_009_999
    const result = await saves.load('slot-1')
    expect(result.status).toBe('ok')
    if (result.status !== 'ok') throw new Error('unreachable')
    expect(result.data).toEqual({ level: 3, hp: 12 })
    expect(result.version).toBe(2)
    expect(result.fromVersion).toBe(2)
    expect(result.savedAt).toBe(1_700_000_000_000) // write time, not read time
    expect(result.migrated).toBe(false)
  })

  it('returns missing for an absent key', async () => {
    const { saves } = makeManager()
    expect(await saves.load('nope')).toEqual({ status: 'missing' })
  })

  it('overwrites an existing save with the latest data', async () => {
    const { saves } = makeManager()
    await saves.save('slot-1', { level: 1, hp: 100 })
    await saves.save('slot-1', { level: 2, hp: 80 })
    const result = await saves.load('slot-1')
    expect(result.status === 'ok' && result.data).toEqual({ level: 2, hp: 80 })
  })

  it('keeps slots independent', async () => {
    const { saves } = makeManager()
    await saves.save('slot-1', { level: 1, hp: 1 })
    await saves.save('slot-2', { level: 9, hp: 99 })
    const a = await saves.load('slot-1')
    const b = await saves.load('slot-2')
    expect(a.status === 'ok' && a.data.hp).toBe(1)
    expect(b.status === 'ok' && b.data.hp).toBe(99)
  })

  it('rejects invalid keys everywhere', async () => {
    const { saves } = makeManager()
    await expect(saves.save('', { level: 1, hp: 1 })).rejects.toThrow(TypeError)
    await expect(saves.load('')).rejects.toThrow(TypeError)
    await expect(saves.info('')).rejects.toThrow(TypeError)
    await expect(saves.exists('')).rejects.toThrow(TypeError)
    await expect(saves.delete('')).rejects.toThrow(TypeError)
    await expect(saves.save(7 as never, { level: 1, hp: 1 })).rejects.toThrow(TypeError)
  })

  it('rejects a non-finite clock instead of writing NaN timestamps', async () => {
    const { saves } = makeManager({ now: () => Number.NaN })
    await expect(saves.save('slot-1', { level: 1, hp: 1 })).rejects.toThrow(TypeError)
  })
})

describe('SaveManager migrations', () => {
  it('runs the whole chain from an old version to the current one', async () => {
    const order: Array<number> = []
    const fixture = makeBackend({ slot: envelope(1, { level: 3, hp: 12 }) })
    const saves = new SaveManager<{
      level: number
      hp: number
      difficulty: string
      playtime: number
    }>({
      backend: fixture.backend,
      version: 3,
      migrations: {
        1: data => {
          order.push(1)
          return { ...(data as { level: number; hp: number }), difficulty: 'normal' }
        },
        2: data => {
          order.push(2)
          return { ...(data as { level: number; hp: number; difficulty: string }), playtime: 0 }
        },
      },
    })

    const result = await saves.load('slot')
    expect(result.status).toBe('ok')
    if (result.status !== 'ok') throw new Error('unreachable')
    expect(result.data).toEqual({ level: 3, hp: 12, difficulty: 'normal', playtime: 0 })
    expect(result.migrated).toBe(true)
    expect(result.fromVersion).toBe(1)
    expect(result.version).toBe(3)
    expect(order).toEqual([1, 2]) // steps run in ascending order
  })

  it('does not run migrations when the version already matches', async () => {
    let ran = false
    const fixture = makeBackend({ slot: envelope(2, { level: 1, hp: 1 }) })
    const saves = new SaveManager({
      backend: fixture.backend,
      version: 2,
      migrations: {
        1: data => {
          ran = true
          return data
        },
      },
    })
    const result = await saves.load('slot')
    expect(result.status === 'ok' && result.migrated).toBe(false)
    expect(ran).toBe(false)
  })

  it('reports a missing migration step instead of corrupting data', async () => {
    const fixture = makeBackend({ slot: envelope(1, { level: 3, hp: 12 }) })
    const saves = new SaveManager({
      backend: fixture.backend,
      version: 3,
      migrations: { 1: data => data }, // 2 → 3 is missing
    })

    const result = await saves.load('slot')
    expect(result.status).toBe('error')
    if (result.status !== 'error') throw new Error('unreachable')
    expect(result.error.message).toMatch(/missing migration from version 2 to 3/)
    expect(result.version).toBe(1)
    // The stored save is untouched — a failed load never rewrites the file.
    expect(fixture.store.get('slot')).toEqual(envelope(1, { level: 3, hp: 12 }))
  })

  it('reports a throwing migration as an error status', async () => {
    const fixture = makeBackend({ slot: envelope(1, { level: 3, hp: 12 }) })
    const saves = new SaveManager({
      backend: fixture.backend,
      version: 2,
      migrations: {
        1: () => {
          throw new Error('boom')
        },
      },
    })
    const result = await saves.load('slot')
    expect(result.status).toBe('error')
    if (result.status !== 'error') throw new Error('unreachable')
    expect(result.error.message).toBe('boom')
    expect(result.version).toBe(1)
  })

  it('refuses a save from a future schema', async () => {
    const fixture = makeBackend({ slot: envelope(9, { secret: true }, 55) })
    const saves = new SaveManager({ backend: fixture.backend, version: 3 })
    const result = await saves.load('slot')
    expect(result).toEqual({ status: 'future', version: 9, savedAt: 55 })
    // Data is not even inspected: a downgrade would silently drop fields.
    expect(fixture.store.get('slot')).toEqual(envelope(9, { secret: true }, 55))
  })

  it('supports the rewrite-after-migration pattern', async () => {
    const fixture = makeBackend({ slot: envelope(1, { level: 3, hp: 12 }) })
    const saves = new SaveManager<TestSave & { difficulty: string }>({
      backend: fixture.backend,
      version: 2,
      migrations: { 1: data => ({ ...(data as TestSave), difficulty: 'normal' }) },
    })

    const first = await saves.load('slot')
    expect(first.status === 'ok' && first.migrated).toBe(true)
    if (first.status !== 'ok') throw new Error('unreachable')
    await saves.save('slot', first.data)

    const second = await saves.load('slot')
    expect(second.status === 'ok' && second.migrated).toBe(false)
    expect(second.status === 'ok' && second.fromVersion).toBe(2)
    expect(fixture.store.get('slot')).toEqual(envelope(2, first.data, expect.any(Number)))
  })
})

describe('SaveManager corruption handling', () => {
  it('reports malformed payloads as errors', async () => {
    const garbage: Array<unknown> = [42, 'hello', null, true, {}, { version: 'x', data: 1 }, []]
    for (const value of garbage) {
      const fixture = makeBackend({ slot: value })
      const saves = new SaveManager({ backend: fixture.backend, version: 1 })
      const result = await saves.load('slot')
      expect(result.status, `value: ${JSON.stringify(value)}`).toBe('error')
      if (result.status !== 'error') throw new Error('unreachable')
      expect(result.error.message).toMatch(/malformed save/)
    }
  })

  it('treats an envelope with version 0 as malformed', async () => {
    const fixture = makeBackend({ slot: envelope(0, { level: 1 }) })
    const saves = new SaveManager({ backend: fixture.backend, version: 1 })
    const result = await saves.load('slot')
    expect(result.status).toBe('error')
  })

  it('turns a backend failure during load into an error status', async () => {
    const backend: SaveBackend = {
      get: async () => {
        throw new Error('disk on fire')
      },
      set: async () => {},
      delete: async () => false,
    }
    const saves = new SaveManager({ backend, version: 1 })
    const result = await saves.load('slot')
    expect(result.status).toBe('error')
    if (result.status !== 'error') throw new Error('unreachable')
    expect(result.error.message).toBe('disk on fire')
  })

  it('propagates backend failures from save (writes must reject)', async () => {
    const backend: SaveBackend = {
      get: async () => undefined,
      set: async () => {
        throw new Error('quota exceeded')
      },
      delete: async () => false,
    }
    const saves = new SaveManager({ backend, version: 1 })
    await expect(saves.save('slot', { level: 1, hp: 1 })).rejects.toThrow('quota exceeded')
  })
})

describe('SaveManager validation', () => {
  it('rejects a save that fails validate', async () => {
    const { saves, fixture } = makeManager({
      validate: data => (data as TestSave).hp >= 0,
    })
    await expect(saves.save('slot', { level: 1, hp: -5 })).rejects.toThrow(/validation/)
    expect(fixture.store.has('slot')).toBe(false)
    await saves.save('slot', { level: 1, hp: 5 }) // valid passes
    expect(fixture.store.has('slot')).toBe(true)
  })

  it('runs validate after migrations on load', async () => {
    const fixture = makeBackend({ slot: envelope(1, { level: 1, hp: -5 }) })
    const saves = new SaveManager<TestSave>({
      backend: fixture.backend,
      version: 2,
      migrations: { 1: data => data },
      validate: data => (data as TestSave).hp >= 0,
    })
    const result = await saves.load('slot')
    expect(result.status).toBe('error')
    if (result.status !== 'error') throw new Error('unreachable')
    expect(result.error.message).toMatch(/validation/)
    expect(result.version).toBe(1)
  })

  it('does not validate saves from a future version (they are refused first)', async () => {
    let checked = false
    const fixture = makeBackend({ slot: envelope(9, { level: 1, hp: -5 }) })
    const saves = new SaveManager({
      backend: fixture.backend,
      version: 1,
      validate: data => {
        checked = true
        return (data as TestSave).hp >= 0
      },
    })
    const result = await saves.load('slot')
    expect(result.status).toBe('future')
    expect(checked).toBe(false)
  })
})

describe('SaveManager codecs', () => {
  it('json codec stores a string and roundtrips', async () => {
    const { saves, fixture } = makeManager({ codec: 'json' })
    await saves.save('slot-1', { level: 3, hp: 12 })

    const stored = fixture.store.get('slot-1')
    expect(typeof stored).toBe('string')
    expect(JSON.parse(stored as string)).toEqual({
      version: 1,
      savedAt: expect.any(Number),
      data: { level: 3, hp: 12 },
    })

    const result = await saves.load('slot-1')
    expect(result.status === 'ok' && result.data).toEqual({ level: 3, hp: 12 })
    expect(await saves.info('slot-1')).toEqual({ version: 1, savedAt: expect.any(Number) })
  })

  it('json codec reports a non-string payload as an error', async () => {
    const fixture = makeBackend({ slot: envelope(1, { level: 1 }) })
    const saves = new SaveManager({ backend: fixture.backend, version: 1, codec: 'json' })
    const result = await saves.load('slot')
    expect(result.status).toBe('error')
    if (result.status !== 'error') throw new Error('unreachable')
    expect(result.error.message).toMatch(/json codec/)
  })

  it('json codec lets stringify failures reject the save', async () => {
    const circular: Record<string, unknown> = { level: 1, hp: 1 }
    circular.self = circular
    const { saves } = makeManager({ codec: 'json' })
    await expect(saves.save('slot', circular as never)).rejects.toThrow()
  })

  it('accepts a custom codec', async () => {
    const codec = {
      encode: (envelope: { version: number; savedAt: number; data: unknown }) => ({
        v: envelope.version,
        t: envelope.savedAt,
        d: envelope.data,
      }),
      decode: (raw: unknown) => {
        const record = raw as { v: number; t: number; d: unknown }
        return { version: record.v, savedAt: record.t, data: record.d }
      },
    }
    const { saves, fixture } = makeManager({ codec })
    await saves.save('slot-1', { level: 7, hp: 7 })
    expect(fixture.store.get('slot-1')).toEqual({
      v: 1,
      t: expect.any(Number),
      d: { level: 7, hp: 7 },
    })
    const result = await saves.load('slot-1')
    expect(result.status === 'ok' && result.data).toEqual({ level: 7, hp: 7 })
  })

  it('reports a throwing custom decode as an error status', async () => {
    const fixture = makeBackend({ slot: 'encrypted' })
    const saves = new SaveManager({
      backend: fixture.backend,
      version: 1,
      codec: {
        encode: envelope => envelope,
        decode: () => {
          throw new Error('bad key')
        },
      },
    })
    const result = await saves.load('slot')
    expect(result.status).toBe('error')
    if (result.status !== 'error') throw new Error('unreachable')
    expect(result.error.message).toBe('bad key')
  })
})

describe('SaveManager metadata and lifecycle', () => {
  it('info() reads version and timestamp without migrating', async () => {
    const fixture = makeBackend({ old: envelope(1, { level: 1 }, 42) })
    const saves = new SaveManager({
      backend: fixture.backend,
      version: 3,
      migrations: { 1: d => d, 2: d => d },
    })
    expect(await saves.info('old')).toEqual({ version: 1, savedAt: 42 })
  })

  it('info() returns null for missing or unreadable saves', async () => {
    const fixture = makeBackend({ bad: 'not a save', gone: undefined })
    fixture.store.set('gone', undefined) // stored undefined reads as missing
    const saves = new SaveManager({ backend: fixture.backend, version: 1 })
    expect(await saves.info('never')).toBeNull()
    expect(await saves.info('bad')).toBeNull()
    expect(await saves.info('gone')).toBeNull()
  })

  it('exists() uses has() when the backend provides it', async () => {
    const { saves } = makeManager()
    expect(await saves.exists('slot')).toBe(false)
    await saves.save('slot', { level: 1, hp: 1 })
    expect(await saves.exists('slot')).toBe(true)
  })

  it('exists() falls back to get() without has()', async () => {
    const { saves } = makeManager({}, makeBackend(undefined, false))
    expect(await saves.exists('slot')).toBe(false)
    await saves.save('slot', { level: 1, hp: 1 })
    expect(await saves.exists('slot')).toBe(true)
  })

  it('delete() reports whether an entry was removed', async () => {
    const { saves } = makeManager()
    expect(await saves.delete('slot')).toBe(false)
    await saves.save('slot', { level: 1, hp: 1 })
    expect(await saves.delete('slot')).toBe(true)
    expect(await saves.load('slot')).toEqual({ status: 'missing' })
  })

  it('list() returns every backend key', async () => {
    const { saves } = makeManager()
    await saves.save('a', { level: 1, hp: 1 })
    await saves.save('b', { level: 2, hp: 2 })
    expect([...(await saves.list())].sort()).toEqual(['a', 'b'])
  })

  it('list() throws when the backend cannot enumerate', async () => {
    const { saves } = makeManager({}, makeBackend(undefined, false))
    await expect(saves.list()).rejects.toThrow(/keys\(\)/)
  })
})

describe('SaveManager backend compatibility', () => {
  it('accepts a browser-storage-shaped namespace (generic get/set)', async () => {
    // Mirrors StorageNamespace from @engineweb/browser-storage: generic
    // get<T>/set<T> methods over a prefixed key space.
    const store = new Map<string, unknown>()
    const prefix = 'saves:'
    const namespace = {
      async get<T>(key: string): Promise<T | undefined> {
        return store.get(prefix + key) as T | undefined
      },
      async set<T>(key: string, value: T): Promise<void> {
        store.set(prefix + key, value)
      },
      async delete(key: string): Promise<boolean> {
        return store.delete(prefix + key)
      },
      async has(key: string): Promise<boolean> {
        return store.has(prefix + key)
      },
      async keys(): Promise<Array<string>> {
        return [...store.keys()]
          .filter(key => key.startsWith(prefix))
          .map(key => key.slice(prefix.length))
      },
    }

    const saves = new SaveManager<TestSave>({ backend: namespace, version: 1 })
    await saves.save('slot-1', { level: 4, hp: 20 })
    expect(store.has('saves:slot-1')).toBe(true) // physically prefixed

    const result = await saves.load('slot-1')
    expect(result.status === 'ok' && result.data).toEqual({ level: 4, hp: 20 })
    expect(await saves.list()).toEqual(['slot-1']) // only the namespace's keys
    expect(await saves.delete('slot-1')).toBe(true)
  })
})
