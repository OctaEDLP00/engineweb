# `@engineweb/event-bus`

Typed publish/subscribe event bus for games — compile-time checked event names and payloads, wildcard listeners, `once` handlers, error isolation and allocation-free dispatch.

No dependency on any other package. Decouple producers from consumers: gameplay emits `'player-died'`, the HUD and the audio system each subscribe, and neither knows about the other.

## Features

- **Typed events** — declare a map of event name → payload and every `emit`/`on` is checked at compile time; typos fail the build, not the frame.
- **`emit` never throws** — a listener that explodes is reported through `onError` (or `console.error`) and the remaining listeners still run: one broken system cannot take down the frame.
- **Mutation-safe dispatch** — listeners may subscribe or unsubscribe during an emit. Removals are tombstoned until the dispatch finishes, and listeners added mid-emit first fire on the *next* event.
- **Wildcards** — `onAny(listener)` sees every event (name + payload), after the specific listeners, in registration order.
- **`once`** — fire-and-forget handlers that remove themselves *before* running, so a `once` handler that re-emits its own event cannot fire itself twice.
- **Zero-GC dispatch** — steady-state `emit` walks pre-existing arrays with indices: no slices, no spreads, no closures.
- **Validated** — bad event names and non-function listeners throw `TypeError` instead of silently misbehaving.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/event-bus
```

## Usage

```typescript
import { EventBus } from '@engineweb/event-bus'

interface GameEvents {
  'player-died': { reason: string }
  respawn: void
  score: number
}

const bus = new EventBus<GameEvents>()

// Typed payload — a typo in the name or payload fails at compile time
const off = bus.on('player-died', event => hud.show(event.reason))

// Void events emit without ceremony
bus.once('respawn', () => audio.play('revive'))
bus.emit('respawn')

bus.emit('score', 42)
off() // idempotent unsubscribe
```

### Error isolation

```typescript
const bus = new EventBus<GameEvents>({
  onError: (error, type) => console.warn(`listener for ${type} failed`, error),
})

bus.on('score', () => {
  throw new Error('boom')
})
bus.on('score', () => hud.refresh()) // still runs

bus.emit('score', 1) // does not throw
```

### Wildcards for logging / replay

```typescript
const off = bus.onAny((type, payload) => recorder.push({ type, payload }))

bus.emit('player-died', { reason: 'lava' })
off()
```

## API

### `new EventBus(options?)`

| Option    | Description                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `onError` | `(error, type, listener) => void` called when a listener throws. Defaults to `console.error`.        |

Throws `TypeError` for non-object options or a non-function `onError`.

### Methods

| Method | Description |
| --- | --- |
| `on(type, listener)` | Subscribe. Returns an idempotent unsubscribe function. |
| `once(type, listener)` | Subscribe to the next occurrence only; removes itself before running. |
| `off(type, listener)` | Unsubscribe; accepts the original listener of a `once` registration. Returns whether it existed. |
| `has(type, listener)` | Whether the listener is currently subscribed. |
| `onAny(listener)` | Subscribe to **every** event — `(type, payload) => void`. Returns an unsubscribe function. |
| `offAny(listener)` | Unsubscribe a wildcard listener. |
| `emit(type, ...payload)` | Publish; returns how many listeners ran (specific + wildcard). |
| `listenerCount(type?)` | Live listeners for one event, or for **all** events when omitted. |
| `clear(type?)` | Remove every listener of one event, or of all events when omitted. |

```typescript
type EventMap = Record<string, unknown>
type EventKey<E> = Extract<keyof E, string>
type EventListener<E, K extends EventKey<E>> = (payload: E[K]) => void
type AnyEventListener<E> = (type: EventKey<E>, payload: E[EventKey<E>]) => void
type EmitArgs<E, K extends EventKey<E>> = undefined extends E[K] ? [payload?: E[K]] : [payload: E[K]]
```

## Notes

- **Why an event bus?** Direct calls couple systems: the HUD importing the audio engine means neither can be tested or reused alone. Events make producers and consumers independent — and the typed map keeps the safety that plain string events lose.
- **`emit` never throws.** Listener errors go to `onError` (or `console.error`) and dispatch continues. The guarantee holds unless your own `onError` handler throws.
- **Mutation-safe by design.** Unsubscribing during an emit tombstones the slot (removed listeners do not run in that emit); subscribing mid-emit defers the new listener to the next event. Both keep iteration indices stable.
- **Re-entrant emits are safe.** Nested `emit` of the same event type dispatches through depth counters and compacts tombstones only when the outermost dispatch finishes.
- **Zero-GC scope.** Steady-state `emit`, `on` and `off` allocate nothing beyond the initial listener arrays; tombstones are compacted in place.
- **`once` removes before running.** A `once` handler that re-emits its own event cannot fire itself twice, and `off(type, originalListener)` still cancels it.
- **Not an AbortController replacement.** This is an in-process pub/sub for game systems — it does not cross worker or network boundaries (see `worker-terrain` / `net-interpolator` for those).
