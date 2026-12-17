/**
 * Tiny in-memory subset of the IndexedDB API, just large enough to exercise
 * {@link IndexedDbStorage} without a browser or a new dependency.
 *
 * Requests settle asynchronously (microtasks), matching real IndexedDB, so
 * handlers assigned after the request is created are always invoked.
 */

type Handler = ((event: Event) => void) | null

class FakeRequest<T> {
  result!: T
  error: Error | null = null
  onsuccess: Handler = null
  onerror: Handler = null
  onupgradeneeded: Handler = null
}

class FakeObjectStoreNames {
  readonly #names: Set<string>

  constructor(names: Set<string>) {
    this.#names = names
  }

  contains(name: string): boolean {
    return this.#names.has(name)
  }

  get length(): number {
    return this.#names.size
  }

  item(index: number): string | null {
    return [...this.#names][index] ?? null
  }
}

class FakeObjectStore {
  readonly #values: Map<string, unknown>

  constructor(values: Map<string, unknown>) {
    this.#values = values
  }

  get(key: string): FakeRequest<unknown> {
    return this.#succeed(this.#values.has(key) ? structuredClone(this.#values.get(key)) : undefined)
  }

  put(value: unknown, key: string): FakeRequest<string> {
    this.#values.set(key, structuredClone(value))
    return this.#succeed(key)
  }

  delete(key: string): FakeRequest<undefined> {
    this.#values.delete(key)
    return this.#succeed(undefined)
  }

  clear(): FakeRequest<undefined> {
    this.#values.clear()
    return this.#succeed(undefined)
  }

  count(key?: string): FakeRequest<number> {
    const total =
      key === undefined ? this.#values.size
      : this.#values.has(key) ? 1
      : 0
    return this.#succeed(total)
  }

  getAllKeys(): FakeRequest<Array<string>> {
    return this.#succeed([...this.#values.keys()])
  }

  #succeed<T>(result: T): FakeRequest<T> {
    const request = new FakeRequest<T>()
    queueMicrotask(() => {
      request.result = result
      request.onsuccess?.(new Event('success'))
    })
    return request
  }
}

class FakeTransaction {
  oncomplete: Handler = null
  onerror: Handler = null
  onabort: Handler = null
  error: Error | null = null
  readonly #values: Map<string, unknown>

  constructor(values: Map<string, unknown>) {
    this.#values = values
  }

  objectStore(): FakeObjectStore {
    return new FakeObjectStore(this.#values)
  }

  abort(): void {
    this.onabort?.(new Event('abort'))
  }
}

/** In-memory database exposed so tests can inspect or mutate stored data. */
export class FakeDatabase {
  readonly name: string
  version: number
  readonly stores = new Map<string, Map<string, unknown>>()
  onversionchange: Handler = null

  constructor(name: string, version: number) {
    this.name = name
    this.version = version
  }

  get objectStoreNames(): FakeObjectStoreNames {
    return new FakeObjectStoreNames(new Set(this.stores.keys()))
  }

  createObjectStore(name: string): FakeObjectStore {
    if (this.stores.has(name)) throw new Error(`Object store "${name}" already exists.`)
    const values = new Map<string, unknown>()
    this.stores.set(name, values)
    return new FakeObjectStore(values)
  }

  transaction(name: string): FakeTransaction {
    const values = this.stores.get(name)
    if (!values) throw new Error(`Object store "${name}" was not found.`)
    return new FakeTransaction(values)
  }

  close(): void {}
}

/** Handle returned by {@link createFakeIndexedDb}. */
export interface FakeIndexedDb {
  /** Drop-in replacement for `globalThis.indexedDB`. */
  factory: IDBFactory
  /** Databases created through the factory, keyed by name. */
  databases: Map<string, FakeDatabase>
}

/** Creates a fresh fake IndexedDB factory with no databases. */
export function createFakeIndexedDb(): FakeIndexedDb {
  const databases = new Map<string, FakeDatabase>()

  const factory = {
    open(name: string, version?: number): FakeRequest<FakeDatabase> {
      const request = new FakeRequest<FakeDatabase>()
      queueMicrotask(() => {
        const existing = databases.get(name)
        const previousVersion = existing?.version ?? 0
        const nextVersion = version ?? Math.max(previousVersion, 1)

        if (nextVersion < previousVersion) {
          request.error = new Error(
            `VersionError: requested version ${nextVersion} is lower than ${previousVersion}.`,
          )
          request.onerror?.(new Event('error'))
          return
        }

        const isNew = !existing
        const db = existing ?? new FakeDatabase(name, nextVersion)
        if (isNew) databases.set(name, db)
        db.version = nextVersion
        request.result = db

        if ((isNew || nextVersion > previousVersion) && request.onupgradeneeded) {
          request.onupgradeneeded(new Event('upgradeneeded'))
        }
        request.onsuccess?.(new Event('success'))
      })
      return request
    },
  }

  return { factory: factory as unknown as IDBFactory, databases }
}
