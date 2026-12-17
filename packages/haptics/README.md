# `@engineweb/haptics`

Vibration and haptic feedback for browser games — `navigator.vibrate` patterns on mobile plus dual-rumble Gamepad actuators.

No dependency on `input-manager` or any other package. Both backends are duck-typed and optional: outside a browser (SSR, Node, unit tests) the class reports no support and every method resolves to `false` instead of throwing.

## Features

- **Mobile vibration** via `navigator.vibrate`, with validation of finite non-negative durations.
- **Gamepad rumble** via `Gamepad.vibrationActuator.playEffect('dual-rumble', …)`, with magnitudes clamped to `[0, 1]`.
- **Stop helpers**: `cancel()` for vibration and `stopRumble(pad)` for actuators that expose `reset()`.
- **SSR-safe** and injectable: pass a fake `navigator` or a custom `vibrate` function in tests.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/haptics
```

## Usage

```typescript
import { Haptics } from '@engineweb/haptics'

const haptics = new Haptics()

// Mobile: short-short-long buzz
if (haptics.isVibrationSupported) {
  haptics.vibrate([40, 30, 40, 30, 120])
  haptics.cancel()
}

// Gamepad: pick the first connected pad and rumble it
const pad = navigator.getGamepads().find((candidate): candidate is Gamepad => candidate !== null)

if (pad && haptics.isGamepadHapticsSupported(pad)) {
  await haptics.rumble(pad, {
    duration: 180,
    startDelay: 0,
    strongMagnitude: 0.8,
    weakMagnitude: 0.4,
  })

  await haptics.stopRumble(pad)
}
```

### Injecting a backend

```typescript
// Tests / non-DOM hosts
const haptics = new Haptics({
  vibrate: pattern => {
    console.log('vibrate', pattern)
    return true
  },
})
```

### In a game loop

Haptics are fire-and-forget. Do not `await` them in a frame callback unless the effect timing matters — `playEffect` resolves when the effect finishes, and a new call replaces the previous one.

```typescript
function onPlayerHit() {
  haptics.vibrate(60)
  const pad = navigator.getGamepads()[0]
  if (pad) void haptics.rumble(pad, { duration: 120, strongMagnitude: 1, weakMagnitude: 0.5 })
}
```

## API

### `new Haptics(options?: HapticsOptions)`

| Option      | Description                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `navigator` | Navigator-like object used to read `vibrate`. Defaults to `globalThis.navigator` when available.     |
| `vibrate`   | Explicit `(pattern) => boolean` implementation. Takes precedence over `navigator.vibrate`.           |

Throws `TypeError` when `options` is not an object, `navigator` is not an object, or `vibrate` is not a function.

### Properties

| Property                | Description                                                              |
| ----------------------- | ------------------------------------------------------------------------ |
| `isVibrationSupported`  | `true` when a vibration backend was resolved at construction time.       |

### Methods

| Method                                   | Description                                                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `vibrate(pattern): boolean`              | Plays a duration or `[on, off, …]` pattern. Throws `TypeError`/`RangeError` on malformed values; `false` if unsupported. |
| `cancel(): boolean`                      | Calls `vibrate(0)` to stop an active vibration.                                                                     |
| `isGamepadHapticsSupported(pad): boolean`| Whether the pad exposes `vibrationActuator.playEffect`.                                                             |
| `rumble(pad, options): Promise<boolean>` | Plays a `dual-rumble` effect. Throws `RangeError` when `duration` is not positive; `false` on rejection.             |
| `stopRumble(pad): Promise<boolean>`      | Calls `vibrationActuator.reset()`. `false` when missing or rejected.                                                |

### Types

```typescript
interface HapticsOptions {
  navigator?: Navigator
  vibrate?: (pattern: number | Array<number>) => boolean
}

interface RumbleOptions {
  duration: number
  startDelay?: number
  strongMagnitude?: number
  weakMagnitude?: number
}
```

## Browser notes

- `navigator.vibrate` is unavailable on iOS Safari and most desktop browsers; always check `isVibrationSupported`.
- Browsers may ignore vibration without a prior user gesture, and some require the page to be visible.
- Gamepad actuators vary: `dual-rumble` is the most widely implemented effect. Pads without `vibrationActuator` return `false`.
- `rumble` resolves `true` when the browser accepted the effect, not when the hardware finished playing it.
- In Node 20+, `globalThis.navigator` exists but has no `vibrate`, so the default instance is simply unsupported.
