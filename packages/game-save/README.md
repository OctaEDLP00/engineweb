# `@engineweb/game-save`

Versioned game saves — schema versioning, step-by-step data migrations, pluggable codecs and a backend-agnostic save manager.

No dependency on any other package. The backend is any object with `get`/`set`/`delete`: a `storage.namespace('saves')` from [`@engineweb/browser-storage`](../browser-storage) fits structurally, and so does a `Map` wrapper in tests.

Every save is written inside an envelope that records **which schema version produced it**. When your save format evolves, you register a migration per version step and old saves upgrade automatically on load — the story of every save file that survived a game update.

## Features

- **Versioned envelope** — `{ version, savedAt, data }` written on every save; the load path knows exactly which schema it is dealing with.
- **Step-by-step migrations** — `migrations: { 1: data => …, 2: data => … }` keyed by *source* version; the chain runs in order from the stored version to the current one. A missing or throwing step is reported, never guessed.
- **Future saves refused** — a save written by a *newer* schema returns `{ status: 'future' }` instead of silently dropping fields on downgrade.
- **`load` never rejects** — corrupt files, broken migrations and failed validation all come back as `{ status: 'error' }`, so one bad slot cannot crash the load menu. `save` *does* reject: a write either happens or it doesn't.
- **Pluggable codecs** — `'clone'` (default, structured-clone backends), `'json'` (string backends) or your own `{ encode, decode }`.
- **Validation hook** — `validate` runs on every save and on load *after* migrations: garbage never overwrites a good slot, and a migration that produces nonsense is caught.
- **Metadata without loading** — `info(key)` reads `{ version, savedAt }` for a slot picker without running migrations; `list()`, `exists()` and `delete()` cover the rest of the lifecycle.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/game-save
```

## Usage

```typescript
import { SaveManager } from '@engineweb/game-save'

interface GameSave {
  level: number
  hp: number
  difficulty: string
}

// v1: { level, hp } → v2 added difficulty
const saves = new SaveManager<GameSave>({
  backend: storage.namespace('saves'), // any { get, set, delete }
  version: 2,
  migrations: {
    1: data => ({ ...(data as { level: number; hp: number }), difficulty: 'normal' }),
  },
  validate: data => typeof (data as GameSave).level === 'number',
})

await saves.save('slot-1', { level: 3, hp: 12, difficulty: 'normal' })

const result = await saves.load('slot-1')
switch (result.status) {
  case 'ok':
    resume(result.data)
    // Persist the upgraded schema once, so the next load skips the chain.
    if (result.migrated) await saves.save('slot-1', result.data)
    break
  case 'missing':
    showNewGamePrompt()
    break
  case 'future':
    promptToUpdateTheGame()
    break
  case 'error':
    reportCorruptSave(result.error)
    break
}
```

### Slot picker metadata

```typescript
for (const key of await saves.list()) {
  const info = await saves.info(key) // { version, savedAt } — no migration
  if (info) console.log(`${key}: schema v${info.version}, saved ${new Date(info.savedAt)}`)
}
```

### JSON-only backends

```typescript
const saves = new SaveManager<GameSave>({ backend: localStorageBackend, version: 1, codec: 'json' })
// stored value is a string; structured-clone backends keep the default 'clone'
```

## API

### `new SaveManager<D>(options)`

| Option       | Description                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `backend`    | `{ get, set, delete, has?, keys? }` — structurally, any `browser-storage` backend or namespace.                  |
| `version`    | Current schema version of this build. Positive integer starting at 1.                                           |
| `migrations` | `Record<number, (data) => data>` keyed by **source** version; keys must be in `[1, version)`.                   |
| `codec`      | `'clone'` (default), `'json'`, or `{ encode, decode }`.                                                          |
| `validate`   | `(data) => boolean` run on save and on load after migrations.                                                   |
| `now`        | Time source returning milliseconds. Defaults to `Date.now`.                                                     |

Throws `TypeError`/`RangeError` at construction for malformed options; `save` rejects on invalid keys, failed validation, a non-finite clock, codec or backend errors.

### Methods

| Method                 | Description                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `save(key, data)`      | Write the current-version envelope. **Rejects** on any failure — never half-applies.                                                                                             |
| `load(key)`            | Read + migrate. **Never rejects** — see `LoadResult` below.                                                                                                                      |
| `info(key)`            | `{ version, savedAt }` without loading or migrating; `null` when missing/unreadable.                                                                                             |
| `exists(key)`          | Whether a save exists (uses `has()` when the backend has it).                                                                                                                   |
| `delete(key)`          | Remove a save; resolves whether an entry was actually deleted.                                                                                                                  |
| `list()`               | Every backend key — requires `keys()`; use a namespaced backend so unrelated keys never appear.                                                                                 |
| `version`              | The schema version this build writes.                                                                                                                                           |

### `LoadResult<D>`

```typescript
type LoadResult<D> =
  | { status: 'missing' } // no save under this key
  | { status: 'ok'; data: D; version: number; fromVersion: number; savedAt: number; migrated: boolean }
  | { status: 'future'; version: number; savedAt: number } // written by a newer schema
  | { status: 'error'; error: Error; version?: number } // corrupt, bad migration, failed validation
```

### Envelope and backend

```typescript
interface SaveEnvelope<D> {
  version: number // schema version the payload was written with
  savedAt: number // Date.now() by default
  data: D
}

interface SaveBackend {
  get(key: string): Promise<unknown | undefined>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<boolean>
  has?(key: string): Promise<boolean> // optional — exists() falls back to get()
  keys?(): Promise<Array<string>> // optional — required by list()
}
```

## Notes

- **Why versioned envelopes?** Save formats rot: fields get added, renamed and restructured. Without a recorded version you are left guessing — or worse, `try/catch`-ing field access forever. The envelope makes the schema explicit and the upgrade path testable.
- **Migrations are keyed by the version they accept**, and the chain stops exactly at the current version. Keys outside `[1, version)` are rejected at construction — a typo fails at startup, not on a player's three-hour save.
- **A failed load never rewrites the file.** Migrations run on a copy; if a step throws or `validate` rejects, the stored bytes are untouched, so the player can update the game and retry instead of losing everything.
- **Refusing future saves cuts both ways.** A v3 save on a v2 build returns `status: 'future'` rather than loading partial data — the save stays intact for when the player updates.
- **Rewrite after migration** (`if (result.migrated) await save(...)`) is a one-liner and worth doing: the next load starts from the current version and skips the chain.
- **`validate` is not a type system.** It is a runtime sanity net for the fields you care about (numbers in range, required keys); TypeScript still checks your own code at compile time.
- **Structural backend, no dependency.** `game-save` imports nothing: `browser-storage`'s namespace satisfies `SaveBackend` directly, and so does any hand-rolled wrapper (a `Map`, `localStorage`, a worker proxy).
- **`list()` sees the whole backend.** Pass a namespace (`storage.namespace('saves')`) or a dedicated store, or unrelated keys will show up in your load menu.
