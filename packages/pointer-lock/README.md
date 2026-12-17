# `@engineweb/pointer-lock`

Mouse capture and relative movement for FPS / 3D games — request the Pointer Lock API, track lock state and consume accumulated `movementX` / `movementY` once per frame with **zero allocations**.

Browsers deliver relative mouse deltas as `mousemove` events while the pointer is locked, which is easy to get wrong: deltas arrive at event rate, not frame rate, the lock can be released by the user pressing `Esc`, and requests may be rejected. This package turns that into a small, predictable state machine.

## Features

- **State you can trust** — `isLocked` and `element` mirror `document.pointerLockElement`, updated from `pointerlockchange` and re-synced after every successful request.
- **Promise-based API** — `request()` and `exit()` resolve `true` / `false`; they never throw for unsupported environments or rejected requests.
- **Frame-rate independent movement** — `movementX` / `movementY` accumulate every delta, and `consumeMovement()` returns the total and resets it.
- **Zero-GC consumption** — `consumeMovement()` writes into a preallocated internal object by default, so a per-frame call allocates nothing. Pass your own `{ x, y }` to keep the result.
- **Per-event callback** — `onMove(x, y)` receives the raw deltas of each move while locked, for input smoothing or analytics.
- **Clean sessions** — accumulated movement is reset on every lock / unlock transition, so stale deltas never leak into a new capture session.
- **Exactly one callback per transition** — `onChange(isLocked, element)` fires only when the state actually changes.
- **SSR safe** — with no `document`, `isSupported` is `false` and every method resolves `false`; nothing throws a `ReferenceError`.
- **Injectable** — pass a `document`, `target` and `element` to drive the manager from tests.
- **Zero dependencies**, ESM-only, tree-shakable.

## Installation

```bash
pnpm add @engineweb/pointer-lock
```

## Usage

```typescript
import { PointerLock } from '@engineweb/pointer-lock'

const lock = new PointerLock({
  onChange: locked => {
    crosshair.hidden = !locked
    if (!locked) pauseGame() // Esc released the pointer
  },
  onError: error => console.warn('pointer lock failed', error),
})

canvas.addEventListener('click', () => {
  lock.request(canvas) // must happen inside a user gesture
})

function frame(): void {
  const { x, y } = lock.consumeMovement() // reuses the internal object
  if (x !== 0 || y !== 0) {
    yaw -= x * sensitivity
    pitch = clamp(pitch - y * sensitivity, -maxPitch, maxPitch)
  }
  requestAnimationFrame(frame)
}
```

Keeping the result:

```typescript
const delta = { x: 0, y: 0 }
lock.consumeMovement(delta) // writes into `delta` and returns it
```

Releasing the lock:

```typescript
await lock.exit()
lock.dispose() // on teardown: detaches every listener
```

## API

### `new PointerLock(options?)`

| Option       | Type                                                        | Description                                                                     |
| ------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `document`   | `Document`                                                  | Document to drive. Defaults to the global `document`, or `null` on the server.  |
| `target`     | `EventTarget`                                               | Receives `pointerlockchange`, `pointerlockerror` and `mousemove`. Defaults to the document. |
| `element`    | `Element`                                                   | Default element for `request()` when no argument is given.                      |
| `autoAttach` | `boolean`                                                   | Attach listeners in the constructor. Defaults to `true`.                        |
| `onChange`   | `(isLocked: boolean, element: Element \| null) => void`     | Called once per lock transition.                                                |
| `onError`    | `(error: unknown) => void`                                  | Called with rejection reasons, thrown values and `pointerlockerror` events.     |
| `onMove`     | `(movementX: number, movementY: number) => void`            | Called for every `mousemove` received while locked.                             |

The constructor throws `TypeError` when `document` / `target` are not event targets, when `element` is not an object, when a callback is not a function or when `autoAttach` is not a boolean.

### Members

| Member         | Type              | Description                                                        |
| -------------- | ----------------- | ------------------------------------------------------------------ |
| `isSupported`  | `boolean`         | Whether the document exposes the Pointer Lock API.                 |
| `isLocked`     | `boolean`         | Whether the pointer is currently locked.                           |
| `element`      | `Element \| null` | Element currently holding the lock (not the configured default).   |
| `movementX`    | `number`          | Horizontal movement accumulated since the last `consumeMovement`.  |
| `movementY`    | `number`          | Vertical movement accumulated since the last `consumeMovement`.    |

### Methods

| Method                    | Returns                  | Description                                                              |
| ------------------------- | ------------------------ | ------------------------------------------------------------------------ |
| `request(element?)`       | `Promise<boolean>`       | Requests the lock. Resolves `false` when unsupported or rejected.        |
| `exit()`                  | `Promise<boolean>`       | Releases the lock. Resolves `true` when already unlocked (no-op).        |
| `consumeMovement(out?)`   | `{ x: number; y: number }` | Returns accumulated movement and resets it. Reuses `out` or an internal object. |
| `attach(target?)`         | `void`                   | Starts listening; idempotent for the same target.                        |
| `detach()`                | `void`                   | Stops listening; safe to call repeatedly.                                |
| `dispose()`               | `void`                   | Detaches and makes the manager inert; later requests resolve `false`.    |

## Notes

- **Requests need a user gesture.** Browsers reject `requestPointerLock()` outside a click / key handler; the rejection is reported through `onError`.
- **`Esc` always releases the lock.** Treat `onChange(false, null)` as "pause the game" — the browser will not let you re-lock without a new gesture.
- **`consumeMovement()` returns the internal scratch object** unless you pass `out`. Do not keep the default result across frames; copy `x` / `y` or provide your own object.
- **Movement accumulates only while locked**, at event rate. Call `consumeMovement()` once per frame (or per physics step) for frame-rate independent aiming.
- **Deltas are reset on every transition** — locking and unlocking both clear the accumulator, so a long pause never produces a huge first delta.
- **`onError` may fire twice** in browsers that both reject the request promise and dispatch `pointerlockerror` for the same failure.
- **Unsupported environments are not errors.** `request()` / `exit()` resolve `false` and `onError` is not called; check `isSupported` to hide UI.
- **No `unadjustedMovement` option** is exposed: `requestPointerLock()` is called without arguments, so browsers may apply OS mouse acceleration.

## License

MIT
