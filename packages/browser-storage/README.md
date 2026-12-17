# `@engineweb/browser-storage`

Persistence for browser games — **saves**, **settings** and **assets** — with one tiny API over IndexedDB, the Cache API and an in-memory backend for tests and SSR.

`localStorage` is synchronous, string-only and capped at a few megabytes; it blocks the main thread and cannot hold `Blob`s. This package gives you asynchronous, structured-clone storage with namespacing, plus a typed Cache API wrapper for large binary assets.

## Features

- **One interface, three backends** — `StorageBackend` is implemented by `IndexedDbStorage`, `MemoryStorage` and the `BrowserStorage` facade.
- **IndexedDB by default** — values are stored as structured clones (`Map`, `Set`, `Date`, `Blob`, `ArrayBuffer`, nested objects…), not JSON strings.
- **Lazy connections** — constructing a backend never touches the database; the store is created on the first operation.
- **Automatic fallback** — `BrowserStorage` uses IndexedDB when available and memory otherwise, so the same code runs in the browser, a worker and during SSR.
- **Namespaces** — `storage.namespace('saves')` transparently prefixes keys (`saves:slot-1`) and isolates `keys()` / `clear()`.
- **Cache API assets** — `AssetCache` wraps `caches.open(name)` with `match`, `put`, `delete`, `keys` and `clear`.
- **No reference leaks** — `MemoryStorage` deep-clones on read and write.
- **Zero runtime dependencies**, fully typed, SSR safe.

## Installation

```bash
pnpm add @engineweb/browser-storage
```

## Usage

### Saves and settings

```typescript
import { BrowserStorage } from '@engineweb/browser-storage'

// Opens IndexedDB eagerly; falls back to memory during SSR / tests.
const storage = await BrowserStorage.open({ database: 'my-game' })

const saves = storage.namespace('saves')
const settings = storage.namespace('settings')

await saves.set('slot-1', { level: 3, hp: 12, inventory: ['sword', 'potion'] })
await settings.set('volume', 0.8)

const save = await saves.get<{ level: number }>('slot-1')
const volume = (await settings.get<number>('volume')) ?? 1

console.log(storage.isPersistent) // true in a browser with IndexedDB
```

Keys are physically written as `saves:slot-1` and `settings:volume`, but `saves.keys()` returns `['slot-1']` and `saves.clear()` never touches other namespaces.

### Explicit backends

```typescript
import { IndexedDbStorage, MemoryStorage } from '@engineweb/browser-storage'

const persistent = new IndexedDbStorage({
  database: 'my-game',
  store: 'saves',
  version: 2, // bump when adding object stores
})

const ephemeral = new MemoryStorage()
await ephemeral.set('draft', { level: 1 })
```

`IndexedDbStorage` creates the object store during `upgradeneeded`, so no manual schema setup is required.

### Caching assets

```typescript
import { AssetCache } from '@engineweb/browser-storage'

const assets = new AssetCache('my-game-v1')

async function loadSprite(url: string): Promise<Response> {
  const cached = await assets.match(url)
  if (cached) return cached

  const response = await fetch(url)
  if (response.ok) await assets.put(url, response.clone())
  return response
}

// Later: prune everything when shipping a new build
await assets.clear()
```

The Cache API stores `Response` bodies on disk, so large textures, audio and WASM payloads never pass through IndexedDB.

### Testing and SSR

```typescript
import { BrowserStorage, MemoryStorage } from '@engineweb/browser-storage'

const storage = new BrowserStorage({ backend: new MemoryStorage() })
```

Pass `factory` to `IndexedDbStorage` or `cacheStorage` to `AssetCache` to inject a fake implementation in tests. No DOM is required.

## API reference

### `StorageBackend`

```typescript
interface StorageBackend {
  get<T>(key: string): Promise<T | undefined>
  set<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<boolean>
  clear(): Promise<void>
  keys(): Promise<Array<string>>
  has(key: string): Promise<boolean>
}
```

Every method rejects with a `TypeError` for empty or non-string keys.

### `MemoryStorage`

Implements `StorageBackend` on top of a `Map`. Values are deep-cloned with `structuredClone` when available, otherwise with a JSON round-trip. The `size` getter reports the number of entries.

### `IndexedDbStorage`

```typescript
new IndexedDbStorage(options?: {
  database?: string // 'engineweb'
  store?: string // 'keyval'
  version?: number // 1
  factory?: IDBFactory // globalThis.indexedDB
})
```

| Member            | Description                                                              |
| ----------------- | ------------------------------------------------------------------------ |
| `ready()`         | Opens the connection eagerly; useful to surface failures at boot.        |
| `get/set/...`     | Full `StorageBackend` contract.                                          |
| `keys()`          | Returns string keys via `getAllKeys()`.                                  |
| `delete(key)`     | Checks existence first, then deletes; resolves `true` when it existed.   |
| `close()`         | Closes the connection; the next operation reopens it.                    |
| `database/store`  | The configured names.                                                    |

When `indexedDB` is missing and no `factory` is provided, every operation rejects with an explanatory error instead of a `ReferenceError`.

### `AssetCache`

```typescript
new AssetCache(name: string, options?: { cacheStorage?: CacheStorage })
```

| Method                   | Description                                                       |
| ------------------------ | ----------------------------------------------------------------- |
| `match(request)`         | Cached `Response`, or `undefined` on a miss.                      |
| `put(request, response)` | Stores or replaces a response.                                    |
| `delete(request)`        | Removes one entry; resolves `true` when it existed.               |
| `keys()`                 | Every cached `Request`.                                           |
| `clear()`                | Deletes every entry (the Cache API has no native `clear`).        |

An empty name throws `TypeError`. Without the Cache API (and without an injected `cacheStorage`), operations reject with a clear error.

### `BrowserStorage`

```typescript
new BrowserStorage(options?: {
  database?: string
  store?: string
  version?: number
  backend?: StorageBackend
})

static open(options?): Promise<BrowserStorage>
```

- `backend` — the backend in use (`IndexedDbStorage`, `MemoryStorage` or the injected one).
- `isPersistent` — `true` when backed by IndexedDB.
- `namespace(name)` — a `StorageNamespace` view over the same backend.
- `open()` — constructs the facade and awaits `IndexedDbStorage.ready()` so upgrade errors surface immediately.

### `StorageNamespace`

Implements `StorageBackend` with a `name:` prefix. `keys()` strips the prefix and `clear()` only removes entries inside the namespace. Exposes `name`, `prefix` and `backend`.

## Notes

- IndexedDB values must be structured-cloneable; functions, DOM nodes and symbols are rejected by the browser.
- `AssetCache.put` follows Cache API rules: only `GET` requests over `http(s)` can be stored, and opaque/`206` responses are rejected by the platform.
- Browsers may evict IndexedDB or Cache API data under storage pressure. Treat both as caches, not as durable backups.
- In private browsing modes IndexedDB may exist but reject writes; use `BrowserStorage.open()` and fall back to `MemoryStorage` on failure.
