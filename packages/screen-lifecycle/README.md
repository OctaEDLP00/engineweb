# `@engineweb/screen-lifecycle`

Pause and resume browser games on **visibility**, **focus** and **page lifecycle** transitions — Page Visibility + Page Lifecycle in one small, SSR-safe class.

Browsers throttle or suspend hidden tabs: `requestAnimationFrame` stops, timers are clamped and a backgrounded page can be frozen or discarded entirely. Games need to stop audio, pause simulations and flush saves at the right moment. This package turns those raw events into a single, edge-triggered pause state.

## Features

- **One boolean to check** — `lifecycle.isPaused` is `true` when the page is hidden, frozen or unloaded.
- **Edge-triggered callbacks** — `onPause` / `onResume` fire exactly once per transition, even if the browser emits duplicate events.
- **Full lifecycle coverage** — `visibilitychange`, `freeze` / `resume`, `pagehide` / `pageshow` (with the `persisted` flag) and `focus` / `blur`.
- **Separate visibility and focus state** — `isVisible` and `isFocused` are tracked independently, so you can mute audio on blur without pausing the simulation.
- **SSR safe** — constructing without `document` / `target` is a no-op and never throws a `ReferenceError`.
- **Injectable document and target** — drive the lifecycle from a fake `EventTarget` in tests, or from another window/iframe.
- **Manual control** — `pause()` / `resume()` for menus, cutscenes or debug tools.
- **Zero runtime dependencies.**

## Installation

```bash
pnpm add @engineweb/screen-lifecycle
```

## Usage

```typescript
import { ScreenLifecycle } from '@engineweb/screen-lifecycle'

const lifecycle = new ScreenLifecycle({
  onPause: () => {
    audio.suspend()
    saveGame()
  },
  onResume: () => {
    audio.resume()
    clock.reset()
  },
  onVisibilityChange: visible => console.log('visible:', visible),
  onPageHide: () => flushAnalytics(),
  onPageShow: persisted => {
    if (persisted) restoreFromBackForwardCache()
  },
})

function frame(now: number): void {
  if (!lifecycle.isPaused) {
    world.update(now)
    renderer.draw(world)
  }
  requestAnimationFrame(frame)
}
```

### Focus without pausing

```typescript
const lifecycle = new ScreenLifecycle()

window.addEventListener('blur', () => {
  if (!lifecycle.isFocused) muteAudio()
})
```

### Tests and SSR

```typescript
const lifecycle = new ScreenLifecycle({ document: fakeDocument, target: fakeWindow })
fakeDocument.dispatchEvent(new Event('visibilitychange'))
```

Without a `document` or `target`, the constructor attaches nothing:

```typescript
const lifecycle = new ScreenLifecycle() // server-side: no listeners, no errors
lifecycle.isPaused // false
```

### Manual pause

```typescript
lifecycle.pause() // open menu
lifecycle.resume() // close menu
```

`pause()` and `resume()` are idempotent: the callbacks only run when the state actually changes.

## API reference

### `new ScreenLifecycle(options?)`

| Option                | Description                                                                 |
| --------------------- | --------------------------------------------------------------------------- |
| `document`            | Document used for visibility state. Defaults to the global `document`.      |
| `target`              | Event target for page lifecycle and focus events. Defaults to `window`.     |
| `autoAttach`          | Attach listeners immediately. Defaults to `true`.                           |
| `onVisibilityChange`  | `(visible: boolean) => void` — fired when visibility actually changes.      |
| `onPause`             | Fired once when transitioning from running to paused.                       |
| `onResume`            | Fired once when transitioning from paused to running.                       |
| `onFreeze`            | Fired on every Page Lifecycle `freeze` event.                               |
| `onPageHide`          | Fired on every `pagehide` event.                                            |
| `onPageShow`          | `(persisted: boolean) => void` — fired on every `pageshow` event.           |

The constructor throws a `TypeError` when `document` / `target` are not event targets or a callback is not a function.

### Properties

| Property    | Description                                                      |
| ----------- | ---------------------------------------------------------------- |
| `isVisible` | Whether the document is currently visible.                       |
| `isFocused` | Whether the window currently has focus.                          |
| `isPaused`  | Whether the game loop should stop updating.                      |
| `isAttached`| Whether listeners are currently attached.                        |

### Methods

| Method                | Description                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `attach(target?)`     | Attaches listeners. Idempotent; a different target detaches from the previous one first.      |
| `detach()`            | Removes every listener. Safe to call repeatedly.                                              |
| `dispose()`           | Detaches and makes the instance inert; later `attach()` calls are ignored.                    |
| `pause()`             | Pauses manually. Fires `onPause` only on a real transition.                                   |
| `resume()`            | Resumes manually. Fires `onResume` only on a real transition.                                 |

### State transitions

| Event                              | Effect                                                         |
| ---------------------------------- | -------------------------------------------------------------- |
| `visibilitychange` (hidden)        | `isVisible = false`, `isPaused = true`                         |
| `visibilitychange` (visible)       | `isVisible = true`, `isPaused = false`                         |
| `freeze`                           | `isPaused = true` (`onFreeze` always fires)                    |
| `resume`                           | `isPaused = false`                                             |
| `pagehide`                         | `isPaused = true` (`onPageHide` always fires)                  |
| `pageshow`                         | `isPaused = false` (`onPageShow` receives `persisted`)         |
| `blur` / `focus`                   | `isFocused` only — never changes `isPaused`                    |

`attach()` reconciles `isVisible` / `isPaused` with the current document state without firing callbacks, so re-attaching after `detach()` never leaves a stale pause state.

## Notes

- `freeze` and `resume` are Chrome-only Page Lifecycle events. Other browsers still get `visibilitychange` and `pagehide`, so `isPaused` remains correct.
- `pageshow` fires after a back/forward cache restore with `persisted === true`; use it to re-arm audio and network connections.
- The package does not touch `requestAnimationFrame`: you decide whether to skip updates, rendering or both.
- All listeners are passive by default (no `preventDefault`), so the browser can still discard the page.
