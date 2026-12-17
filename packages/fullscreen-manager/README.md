# `@engineweb/fullscreen-manager`

Fullscreen API management for browser games — request, exit and toggle fullscreen with a single source of truth for state, exactly-once transition callbacks and normalised errors.

The raw Fullscreen API is inconsistent: some browsers return a promise, some return `undefined`, older WebKit builds only expose `webkitRequestFullscreen` / `webkitExitFullscreen`, `exitFullscreen()` rejects when nothing is fullscreen, and state changes arrive as `fullscreenchange` events at unpredictable times. This package wraps all of that in one tiny, zero-dependency class.

## Features

- **State you can trust** — `isFullscreen` and `element` always mirror `document.fullscreenElement`, updated from `fullscreenchange` and re-synced after every successful request.
- **Promise-based API** — `request()`, `exit()` and `toggle()` resolve `true` / `false`; they never throw for unsupported environments or rejected requests.
- **Exactly one callback per transition** — `onChange(isFullscreen, element)` fires only when the state actually changes, even if the browser both dispatches an event and resolves the request promise.
- **Errors with context** — `onError` receives the rejection reason, the thrown value or the `fullscreenerror` event.
- **WebKit fallbacks** — `webkitRequestFullscreen`, `webkitExitFullscreen` and `webkitFullscreenElement` are supported transparently.
- **SSR safe** — with no `document`, `isSupported` is `false` and every method resolves `false`; nothing throws a `ReferenceError`.
- **Injectable** — pass a `document`, `target` and `element` to drive the manager from tests or a non-standard host.
- **Zero dependencies**, ESM-only, tree-shakable.

## Installation

```bash
pnpm add @engineweb/fullscreen-manager
```

## Usage

```typescript
import { FullscreenManager } from '@engineweb/fullscreen-manager'

const fullscreen = new FullscreenManager({
  onChange: (active, element) => {
    document.body.classList.toggle('is-fullscreen', active)
    console.log(active ? `${element?.tagName} is fullscreen` : 'windowed')
  },
  onError: error => console.warn('fullscreen failed', error),
})

button.addEventListener('click', () => {
  fullscreen.toggle(gameCanvas)
})

// Later, e.g. on teardown:
fullscreen.dispose()
```

Explicit control:

```typescript
await fullscreen.request(gameCanvas) // true when accepted
await fullscreen.exit() // true when no longer fullscreen
```

Frameworks and SSR:

```typescript
const fullscreen = new FullscreenManager() // no document: safe no-op

if (fullscreen.isSupported) {
  // render the fullscreen button
}
```

## API

### `new FullscreenManager(options?)`

| Option       | Type                                                        | Description                                                                     |
| ------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `document`   | `Document`                                                  | Document to drive. Defaults to the global `document`, or `null` on the server.  |
| `target`     | `EventTarget`                                               | Receives `fullscreenchange` / `fullscreenerror`. Defaults to the document.      |
| `element`    | `Element`                                                   | Default element for `request()` when no argument is given.                      |
| `autoAttach` | `boolean`                                                   | Attach listeners in the constructor. Defaults to `true`.                        |
| `onChange`   | `(isFullscreen: boolean, element: Element \| null) => void` | Called once per fullscreen transition.                                          |
| `onError`    | `(error: unknown) => void`                                  | Called with rejection reasons, thrown values and `fullscreenerror` events.      |

The constructor throws `TypeError` when `document` / `target` are not event targets, when `element` is not an object, when a callback is not a function or when `autoAttach` is not a boolean.

### Members

| Member         | Type             | Description                                                         |
| -------------- | ---------------- | ------------------------------------------------------------------- |
| `isSupported`  | `boolean`        | Whether the document exposes the Fullscreen API.                    |
| `isFullscreen` | `boolean`        | Whether an element is currently fullscreen.                         |
| `element`      | `Element \| null` | Element currently displayed fullscreen (not the configured default). |

### Methods

| Method                  | Returns             | Description                                                                 |
| ----------------------- | ------------------- | --------------------------------------------------------------------------- |
| `request(element?)`     | `Promise<boolean>`  | Requests fullscreen. Resolves `false` when unsupported or rejected.         |
| `exit()`                | `Promise<boolean>`  | Exits fullscreen. Resolves `true` when already windowed (no-op).            |
| `toggle(element?)`      | `Promise<boolean>`  | Exits when fullscreen, otherwise requests.                                   |
| `attach(target?)`       | `void`              | Starts listening; idempotent for the same target.                           |
| `detach()`              | `void`              | Stops listening; safe to call repeatedly.                                   |
| `dispose()`             | `void`              | Detaches and makes the manager inert; later requests resolve `false`.       |

## Notes

- **Requests need a user gesture.** Browsers reject `requestFullscreen()` outside a click / key handler; the rejection is reported through `onError`.
- **`request()` resolves when the browser accepts**, which can be before `fullscreenchange` fires. The manager re-reads `document.fullscreenElement` after the promise settles, so the state (and `onChange`) is still correct and never duplicated.
- **`exit()` while windowed resolves `true`** without calling the browser, because several engines reject `exitFullscreen()` in that situation.
- **`onError` may fire twice** in browsers that both reject the request promise and dispatch `fullscreenerror` for the same failure — the two signals are independent.
- **Unsupported environments are not errors.** `request()` / `exit()` resolve `false` and `onError` is not called; check `isSupported` to hide UI.
- **iOS Safari is special.** `isSupported` reflects API presence, not per-element support: older iOS versions only allow fullscreen on `<video>` elements.
- **`element` is state, not configuration.** It is the element currently in fullscreen; the configured default lives in the `element` option and is only used by `request()`.

## License

MIT
