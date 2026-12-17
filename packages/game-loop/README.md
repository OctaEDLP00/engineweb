# `@engineweb/game-loop`

Game loop for browser games — fixed timestep, render interpolation, frame clamping and fully injectable timing sources.

No dependency on any other package. The scheduler, clock and callbacks are all injected, so the loop runs in unit tests without a browser.

## Features

- **Fixed timestep** — the simulation advances in exact `fixedStep` increments, so physics is deterministic at 30, 60 or 144 Hz.
- **Render interpolation** — `render(alpha)` runs once per displayed frame with `alpha ∈ [0, 1)`, the blend factor between the last two fixed states: no jitter at odd refresh rates.
- **Frame clamping** — `maxFrameTime` (default 0.25 s) caps what a backgrounded tab contributes; `maxSubSteps` caps catch-up work per frame and counts everything it drops in `droppedUpdates`.
- **Injectable everything** — `raf`/`caf`/`now` are options; `advance(now?)` drives the loop manually for tests and headless servers.
- **Validated** — bad options and non-finite timestamps throw instead of silently misbehaving.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/game-loop
```

## Usage

```typescript
import { GameLoop } from '@engineweb/game-loop'

const loop = new GameLoop({
  fixedStep: 1 / 60,
  update: dt => world.step(dt), // dt is always exactly `fixedStep`
  render: alpha => renderer.draw(world.interpolate(alpha)),
})

loop.start()
// later: loop.stop()
```

### Headless and in tests

```typescript
const loop = new GameLoop({ update: dt => world.step(dt) })

loop.advance(0) // origin
loop.advance(16.7) // drives update() exactly like a real frame
loop.updates // count of fixed steps run
loop.alpha // interpolation factor for rendering
```

### Tuning

```typescript
const loop = new GameLoop({
  fixedStep: 1 / 120, // 120 Hz simulation
  maxSubSteps: 8, // up to 8 catch-up steps per frame
  maxFrameTime: 0.1, // a stall contributes at most 100 ms
  update: dt => world.step(dt),
})
```

## API

### `new GameLoop(options)`

| Option         | Description                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `update`       | **Required.** Called once per fixed step with the step in seconds.                                   |
| `render`       | Called once per frame with `alpha ∈ [0, 1)`. Omit to run headless.                                   |
| `fixedStep`    | Simulation step in seconds, `> 0`. Defaults to `1 / 60`.                                             |
| `maxSubSteps`  | Maximum fixed updates per frame, positive integer. Defaults to `5`.                                  |
| `maxFrameTime` | Maximum accepted frame delta in seconds, `> 0`. Defaults to `0.25`.                                  |
| `raf` / `caf`  | Frame scheduler and its canceller. Defaults to `requestAnimationFrame` / `cancelAnimationFrame` (timers in Node). |
| `now`          | Time source in milliseconds. Defaults to `performance.now()`.                                        |

Throws `TypeError`/`RangeError` on invalid options.

### Properties

| Property          | Description                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `running` / `isRunning` | Whether the loop is scheduled.                                                                |
| `fixedStep`       | The configured simulation step, in seconds.                                                         |
| `alpha`           | Interpolation factor of the most recent frame, in `[0, 1)`.                                         |
| `frames`          | Rendered frames since the last `reset()`.                                                           |
| `updates`         | Fixed updates run since the last `reset()`.                                                         |
| `droppedUpdates`  | Fixed updates skipped because the backlog exceeded `maxSubSteps`.                                   |

### Methods

| Method          | Description                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `start()`       | Schedule the first frame. Idempotent.                                                              |
| `stop()`        | Unschedules the loop. Idempotent.                                                                  |
| `advance(now?)` | Drive one frame with an explicit timestamp — the manual equivalent of a scheduler callback.        |
| `reset(now?)`   | Zero counters and the accumulator, restarting the origin. Does not start/stop the loop.            |

```typescript
interface GameLoopOptions {
  fixedStep?: number
  maxSubSteps?: number
  maxFrameTime?: number
  update: (dt: number) => void
  render?: (alpha: number) => void
  raf?: (callback: (now: number) => void) => number
  caf?: (handle: number) => void
  now?: () => number
}
```

## Notes

- **Why fixed timestep?** A variable `dt` makes physics depend on frame rate: a 144 Hz machine and a 30 Hz machine simulate different worlds. Fixed steps make replays and bug reports reproducible; `alpha` is what keeps rendering smooth anyway.
- **The spiral of death is capped twice.** `maxFrameTime` clamps the incoming delta, then `maxSubSteps` caps the catch-up work. Anything beyond that lands in `droppedUpdates` — time is intentionally lost rather than queued forever.
- **Backwards time yields zero.** A timestamp that went backwards contributes no delta instead of rewinding the simulation.
- **The origin frame renders.** The first `advance()` establishes the timestamp and calls `render(0)` so a game can draw immediately.
- **`start()`/`stop()` are idempotent**, and a scheduler callback delivered after `stop()` does not reschedule.
- **Zero-GC scope.** Steady-state frames allocate nothing: the loop only touches its own fields and your callbacks.

## License

MIT
