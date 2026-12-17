# `@engineweb/wake-lock`

Keep the screen awake during play with the **Screen Wake Lock API**, with automatic re-acquisition after the browser releases the lock on visibility changes.

Browsers release wake locks when the page is hidden, on low battery, or when the OS decides to. This wrapper holds a sentinel, tracks the user's intent, and transparently requests a new lock when the page becomes visible again — unless you explicitly released it.

## Features

- **One-line lifecycle**: `request()`, `release()`, `dispose()`.
- **Auto re-acquisition** on `visibilitychange` (default `true`), skipped after an explicit release.
- **Lifecycle hooks**: `onRelease` when the sentinel is released, `onError` with the rejection reason.
- **Idempotent** `request()`, `attach()` and `detach()`.
- **SSR-safe** and injectable: pass a fake `navigator` and `document` in tests.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/wake-lock
```

## Usage

```typescript
import { WakeLock } from '@engineweb/wake-lock'

const wakeLock = new WakeLock({
  onRelease: () => console.log('screen may sleep again'),
  onError: error => console.warn('wake lock failed', error),
})

if (wakeLock.isSupported) {
  await wakeLock.request()
}

// Later: allow the screen to sleep
await wakeLock.release()

// Or release and remove listeners in one step
wakeLock.dispose()
```

### Game loop integration

```typescript
const wakeLock = new WakeLock()

// Request from a user gesture — most browsers require it
startButton.addEventListener('click', async () => {
  await wakeLock.request()
  startGame()
})

pauseButton.addEventListener('click', async () => {
  await wakeLock.release()
  pauseGame()
})
```

`autoReacquire` is on by default, so a player switching tabs and coming back keeps the screen awake without extra code. If you want to manage visibility yourself:

```typescript
const wakeLock = new WakeLock({ autoReacquire: false })
await wakeLock.request()

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !wakeLock.isActive) {
    void wakeLock.request()
  }
})
```

### Pausing re-acquisition

```typescript
wakeLock.detach() // stop listening to visibilitychange, keep the current lock
wakeLock.attach() // listen again (idempotent)
```

## API

### `new WakeLock(options?: WakeLockOptions)`

| Option          | Default | Description                                                                                   |
| --------------- | ------- | --------------------------------------------------------------------------------------------- |
| `navigator`     | global  | Navigator-like object used to read `wakeLock`.                                                |
| `document`      | global  | Document-like object used for `visibilitychange` / `visibilityState`.                         |
| `autoReacquire` | `true`  | Re-request the lock when the page becomes visible after a system release.                     |
| `onRelease`     | —       | Called whenever the sentinel is released, explicitly or by the browser.                        |
| `onError`       | —       | Called with the rejection reason when `request()` or `release()` fails.                       |

Throws `TypeError` when `options` is not an object or a field has an invalid shape.

With `autoReacquire: true`, the constructor calls `attach()` immediately.

### Properties

| Property     | Description                                                         |
| ------------ | ------------------------------------------------------------------- |
| `isSupported`| Whether `navigator.wakeLock.request` is available.                  |
| `isActive`   | Whether a sentinel is currently held and not released.              |
| `type`       | Always `'screen'`.                                                  |

### Methods

| Method                       | Description                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `request(type?): Promise<boolean>` | Acquires a sentinel. Resolves `true` when active (including already active), `false` when unsupported or rejected. |
| `release(): Promise<boolean>`      | Releases the sentinel and disables re-acquisition. `false` when nothing was active or the release failed.          |
| `attach(): void`                   | Starts listening for `visibilitychange`. Idempotent.                                                                |
| `detach(): void`                   | Stops listening for `visibilitychange`. Keeps the current lock. Idempotent.                                         |
| `dispose(): void`                  | Detaches and releases without awaiting.                                                                             |

### Types

```typescript
type WakeLockType = 'screen'

interface WakeLockOptions {
  navigator?: Navigator
  document?: Document
  autoReacquire?: boolean
  onRelease?: () => void
  onError?: (error: unknown) => void
}
```

## Browser notes

- The Screen Wake Lock API requires a **secure context** (`https://` or `localhost`).
- Browsers may reject `request()` without a user gesture, when the page is hidden, or when battery saver is on — handle the `false` result and `onError`.
- Locks are automatically released when the page is hidden. `autoReacquire` re-requests only when the page becomes visible again and the user had requested a lock.
- `release()` is explicit intent: it disables re-acquisition until the next `request()`.
- Unsupported browsers (Firefox without the flag, older Safari) simply report `isSupported === false`; the rest of your game keeps working.
