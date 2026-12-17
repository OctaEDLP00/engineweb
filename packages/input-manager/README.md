# `@engineweb/input-manager`

Device-independent input for browser games — keyboard, pointer and Xbox / PlayStation / Switch gamepads — mapped to named actions with **zero allocations on the polling path**.

Define `jump` once, bind it to `Space`, a gamepad button and a pointer click, and the gameplay code never needs to know which device the player is using. Gamepad details (family detection, radial deadzones, edge masks, haptics) are handled by the built-in `GamepadManager`.

## Features

- **Actions, not devices** — `isPressed('jump')`, `getAxis('move-x')`, `getVector('move-x', 'move-y')`.
- **Bindings for keyboard, pointer and gamepad** — `keyboard('Space')`, `pointerButton(0)`, `gamepadButton(Button.South)`, `gamepadAxis('leftX')`.
- **Stackable contexts** — push a menu/vehicle/cutscene context; undefined actions fall back to lower layers and the base map.
- **Rebinding** — `bind()` replaces an action's bindings, so remapping is a one-liner.
- **Multiple players** — every gamepad binding can target a native `Gamepad.index`.
- **Radial stick deadzones**, trigger deadzones, per-binding deadzone/scale, button edge detection.
- **Family-aware labels** — `buttonLabel()` returns `A`, `Cross`, `B`, `L1`, `RT`, `Options`…
- **Haptics** — `input.gamepads.rumble(index, …)` / `stopRumble(index)`.
- **SSR safe** — no DOM or Gamepad API means a no-op, never a `ReferenceError`.
- **Zero-GC polling** — `update()` reuses preallocated state; `getVector()` reuses one vector unless you pass an output object.

## Installation

```bash
pnpm add @engineweb/input-manager
```

## Quick start

```typescript
import { Button, InputManager, gamepadAxis, gamepadButton, keyboard, pointerButton } from '@engineweb/input-manager'

const input = new InputManager({ gamepads: { deadzone: 0.2 } })

input.bind('move-x', keyboard('KeyA', { scale: -1 }), keyboard('KeyD'), gamepadAxis('leftX'))
input.bind('move-y', keyboard('KeyW', { scale: -1 }), keyboard('KeyS'), gamepadAxis('leftY'))
input.bind('jump', keyboard('Space'), gamepadButton(Button.South))
input.bind('shoot', pointerButton(0), gamepadButton(Button.RightTrigger))

function frame(now: number): void {
  input.update(now)

  const move = input.getVector('move-x', 'move-y') // reused object
  player.move(move.x, move.y)

  if (input.isJustPressed('jump')) player.jump()
  if (input.isPressed('shoot')) player.shoot()

  requestAnimationFrame(frame)
}
```

`InputManager` auto-attaches to `globalThis` in browsers. In tests or custom environments pass an explicit `target` or `autoAttach: false`.

## Gamepad options

The manager owns a `GamepadManager`. Pass its options under `gamepads`:

```typescript
const input = new InputManager({
  gamepads: {
    deadzone: 0.2,
    triggerDeadzone: 0.1,
    maxPads: 4,
  },
})
```

Direct access is always available:

```typescript
const pad = input.gamepads.get(0) // native Gamepad.index
if (pad?.isJustPressed(Button.Start)) togglePause()
```

## Contexts

```typescript
import { InputContext, keyboard } from '@engineweb/input-manager'

const gameplay = new InputContext('gameplay')
gameplay.bind('jump', keyboard('Space'))
input.pushContext(gameplay)

const menu = new InputContext('menu')
menu.bind('jump', keyboard('Enter'))
input.pushContext(menu) // Enter now jumps; actions not defined here fall back to gameplay

input.popContext() // back to gameplay
input.setContext(null) // base map only
```

The topmost context that defines an action wins. Contexts are plain data and can be created once and reused.

## Rebinding

```typescript
input.bind('jump', keyboard('KeyJ')) // replaces previous bindings
input.unbind('jump')
input.clearBindings()
```

## Pointer

Pointer coordinates are normalized to `[-1, 1]` inside `pointerTarget` (defaults to the event target). Pass a canvas to get meaningful axes:

```typescript
const input = new InputManager({ target: window, pointerTarget: canvas })

input.bind('aim-x', pointerAxis('x'))
input.bind('aim-y', pointerAxis('y', { scale: -1 }))
input.bind('fire', pointerButton(0))

input.update()
console.log(input.pointer.deltaX, input.pointer.deltaY, input.pointer.wheel)
```

## API

### `new InputManager(options?)`

| Option           | Default                 | Description                                                          |
| ---------------- | ----------------------- | -------------------------------------------------------------------- |
| `target`         | `globalThis`            | Event target for keyboard, pointer and gamepad events. `null` disables listeners. |
| `pointerTarget`  | `target`                | Element used to normalize pointer coordinates (usually a canvas).    |
| `autoAttach`     | `true`                  | Attach listeners in the constructor when a target exists.            |
| `preventDefault` | `false`                 | Prevent default on keydown for keys used by a binding.               |
| `gamepads`       | `{}`                    | A `GamepadManager` instance or its options.                          |
| `keyboard`       | `new KeyboardState()`   | Custom keyboard state (tests).                                       |
| `pointer`        | `new PointerState()`    | Custom pointer state (tests).                                        |

### `InputManager`

| Member | Description |
| --- | --- |
| `update(now?)` / `poll(now?)` | Samples gamepads and commits keyboard/pointer edges. Call once per frame. |
| `bind(action, ...bindings)` | Registers or replaces an action in the base map. |
| `unbind(action)` | Removes a base action. |
| `clearBindings()` | Removes every base action. |
| `isPressed(action)` | Whether any binding is held. |
| `isJustPressed(action)` | Whether any binding went down since the previous update. |
| `isJustReleased(action)` | Whether any binding went up since the previous update. |
| `getAxis(action)` | Sum of bindings, clamped to `[-1, 1]`. |
| `getVector(xAction, yAction, out?)` | Reads two actions; reuses `input.vector` by default. |
| `pushContext(ctx)` / `popContext()` / `setContext(ctx)` | Manage the context stack. |
| `attach(target?)` / `detach()` | Manage event listeners. |
| `reset()` | Clears keyboard, pointer and axis history. |
| `gamepads` | Underlying `GamepadManager`. |
| `keyboard` / `pointer` | Low-level state objects. |
| `baseMap` | Base `InputMap`. |
| `context` / `contextCount` / `activeContexts` | Context stack access. |
| `gamepadCount` / `isSupported` | Capability helpers. |

### Binding helpers

```typescript
keyboard(code: CodeKeys, { scale? })
pointerButton(button, { scale? })
pointerAxis('x' | 'y', { scale? })
gamepadButton(button, { pad?, scale? })
gamepadAxis(axis, { pad?, scale?, deadzone? })
```

`code` is a `KeyboardEvent.code` from `CodeKeys` — the union of every key in `KEYBOARD_MAP` (`'KeyA'`, `'ArrowLeft'`, `'Space'`, `'F5'`, `'NumpadAdd'`, …), so your editor autocompletes valid keys and typos fail at compile time. `axis` is one of `leftX`, `leftY`, `rightX`, `rightY`, `leftTrigger`, `rightTrigger`. `pad` is a native `Gamepad.index`; omit it to use the first connected pad.

### `InputMap` / `InputContext`

| Member | Description |
| --- | --- |
| `new InputMap(name?)` | Standalone action → bindings map. |
| `bind(action, ...bindings)` | Registers or replaces an action. Accepts an array or variadic bindings. |
| `rebind(action, ...bindings)` | Alias of `bind`. |
| `unbind(action)` / `clear()` | Remove one or every action. |
| `get(action)` / `has(action)` / `size` | Inspection. |
| `forEach(cb)` / `forEachBinding(cb)` | Iteration without allocating an iterator array. |
| `new InputContext(name, map?)` | Named layer; `bind`, `unbind`, `has`. |

### Low-level gamepad API

`GamepadManager`, `PadState`, `Button`, `buttonMask`, `buttonLabel`, `detectFamily` and `deadzoneScale` are exported unchanged. See the previous gamepad docs section below.

#### `PadState`

Preallocated and reused across frames. Treat fields as read-only.

| Field | Description |
| --- | --- |
| `index` / `id` | Native gamepad identity. |
| `family` | `'xbox' \| 'playstation' \| 'nintendo' \| 'generic'`. |
| `mapping` | `'standard'` or `'raw'`. |
| `connected` / `timestamp` | Connection state and last poll time. |
| `buttons` / `justPressed` / `justReleased` | Button bitmasks. |
| `leftX`, `leftY`, `rightX`, `rightY` | Deadzoned sticks in `[-1, 1]`. |
| `leftTrigger`, `rightTrigger` | Deadzoned triggers in `[0, 1]`. |
| `dpadX`, `dpadY` | D-pad axes: `-1`, `0` or `1`. |
| `isPressed` / `isJustPressed` / `isJustReleased` / `buttonValue` | Button queries. |

#### `GamepadManager`

| Member | Description |
| --- | --- |
| `poll(now?)` | Samples `navigator.getGamepads()` (or the injected source). |
| `get(index)` / `getSlot(slot)` / `forEach(cb)` | Access connected pads. |
| `attach(target?)` / `detach()` | Hot-plug listeners. |
| `rumble(index, options)` / `stopRumble(index)` | Haptics. |
| `count` / `isSupported` | Capability helpers. |

### Utilities

```typescript
detectFamily(id: string): GamepadFamily
deadzoneScale(x: number, y: number, deadzone: number): number
buttonLabel(button: Button, family: GamepadFamily): string
keyLabel(code: string): string
```

`keyLabel` renders the on-screen prompt for a key (`keyLabel('KeyA')` → `'A'`, `keyLabel('ArrowLeft')` → `'←'`); unknown codes fall back to the raw code.

## Notes

- **`InputManager` options are not gamepad options.** Gamepad deadzones, `maxPads`, etc. go under `gamepads`.
- **Standard mapping required for analog triggers.** On `mapping: 'raw'` pads the abstract indices are applied best-effort.
- **Chrome requires user interaction** before gamepads appear; keep polling and the pad shows up after the first button press.
- **Reused objects.** `get()` / `getSlot()` return the same `PadState`, and `getVector()` reuses `input.vector`. Copy fields out if you need history.
- **Zero-GC scope.** `update()` allocates nothing in steady state; `navigator.getGamepads()` itself may allocate a small array per call in some browsers.
- **Pointer axes are not edge-detected.** Use `pointerButton()` for edges; `pointerAxis()` is continuous.

## License

MIT
