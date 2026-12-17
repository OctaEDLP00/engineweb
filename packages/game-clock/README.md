# `@engineweb/game-clock`

Game clocks for browser games — clamped delta-time ticks, scalable simulation time, pause/resume, and a fixed-capacity timer pool.

No dependency on any other package. Everything is preallocated: ticking and firing timers allocate nothing per frame.

## Features

- **Clamped ticks** — `tick(now)` returns the scaled delta in seconds, capped by `maxDelta`, so a backgrounded tab can never teleport your simulation.
- **Time scale** — slow motion, hit-stop and fast-forward via `timeScale`; `0` freezes simulation time while real time keeps running.
- **Pause/resume** — `pause()` stops simulation time only; `unscaledTime` (UI timers, animations) keeps counting.
- **Fixed-capacity `Timers`** — one-shot `after()` and repeating `every()` callbacks in a preallocated pool, with generation-tagged handles so stale handles can never fire.
- **Missed beats skipped, not queued** — a 1 s timer meeting a 3.5 s stall fires once and reschedules to the next boundary: no spiral of death.
- **Validated** — bad options, negative delays and full pools throw instead of silently misbehaving.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/game-clock
```

## Usage

```typescript
import { GameClock } from '@engineweb/game-clock'

const clock = new GameClock({ maxDelta: 0.1 })

function frame(now: number) {
  const dt = clock.tick(now) // scaled, clamped — feed it straight to update()
  update(dt)
  requestAnimationFrame(frame)
}

// Slow motion for 2 seconds of real time
clock.timeScale = 0.25
```

### Pause that leaves the UI running

```typescript
clock.pause() // simulation frozen…
clock.tick(performance.now()) // …returns 0
clock.unscaledTime // …but still counting

clock.resume()
```

### Timers

```typescript
import { Timers } from '@engineweb/game-clock'

const timers = new Timers()

timers.after(2, () => showTip('Collect the orbs!'))
const shield = timers.every(0.5, () => regenShield())
timers.cancel(shield)

// UI timers keep counting while the simulation is slowed down
timers.every(1, () => updateClockLabel(), { unscaled: true })

function frame(dt: number, realDt: number) {
  timers.update(dt, realDt)
}
```

## API

### `new GameClock(options?)`

| Option      | Description                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------- |
| `maxDelta`  | Upper bound for one tick's raw delta, in seconds. Must be `> 0`. Defaults to `0.1`.         |
| `timeScale` | Initial time scale. Finite and `>= 0`. Defaults to `1`.                                     |
| `now`       | Time source returning milliseconds. Defaults to `performance.now()` (or `Date.now()`).      |

Throws `TypeError`/`RangeError` on invalid options.

### Properties

| Property          | Description                                                                |
| ----------------- | -------------------------------------------------------------------------- |
| `time`            | Accumulated **simulation** time in seconds (scaled, excludes paused time). |
| `unscaledTime`    | Accumulated real time — ignores pause and time scale.                      |
| `delta`           | Scaled delta returned by the last `tick()`.                                |
| `unscaledDelta`   | Raw delta of the last `tick()`.                                            |
| `timeScale`       | Get/set the time scale (`0` frozen, `2` double speed).                    |
| `paused`          | Whether the clock is paused.                                               |
| `frame`           | Number of `tick()` calls so far.                                           |
| `maxDelta`        | The configured clamp, in seconds.                                          |

### Methods

| Method                | Description                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| `tick(now?)`          | Advance and return the scaled delta in seconds. First call returns `0` and sets the origin.                      |
| `pause()` / `resume()`| Freeze/restore simulation time. Idempotent.                                                                      |
| `togglePause()`       | Flip the paused state and return it.                                                                             |
| `reset(now?)`         | Zero totals, deltas and the frame counter, restarting the origin. Keeps `timeScale` and paused state.            |

### `new Timers(capacity?)`

| Method                                            | Description                                                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `after(delay, callback, options?)`                | Run once after `delay` seconds (`0` fires on the next update). Throws when the pool is full.                    |
| `every(interval, callback, options?)`             | Run every `interval` seconds until cancelled. `interval` must be `> 0`.                                         |
| `cancel(handle)`                                  | Cancel a live timer; returns `false` for stale handles.                                                         |
| `has(handle)`                                     | Whether the handle points at a live timer.                                                                      |
| `update(delta, unscaledDelta?)`                   | Advance and fire due timers; returns how many fired.                                                             |
| `clear()`                                         | Drop every timer and reset the elapsed accumulators.                                                             |
| `capacity` / `size`                               | Pool size and currently scheduled timers.                                                                       |

`options.unscaled: true` runs the timer on real time instead of simulation time — the right choice for UI feedback that must survive slow motion or pause.

```typescript
interface ClockOptions {
  maxDelta?: number
  timeScale?: number
  now?: () => number
}

interface TimerOptions {
  unscaled?: boolean
}

type TimerHandle = number
```

## Notes

- **Clamping is not optional.** `maxDelta` defaults to `0.1` s: a 30-second tab switch contributes 0.1 s, not 30 s. Lower it for tighter physics, raise it for turn-based games.
- **Backwards time returns `0`.** A tick whose timestamp went backwards yields a zero delta instead of rewinding the simulation.
- **Paused ≠ unscaled.** Pause freezes `time` but not `unscaledTime`; `timeScale: 0` does the same for scaling. Use `{ unscaled: true }` timers when UI must keep counting.
- **Handle safety.** Handles encode a generation counter, so a cancelled timer's handle can never fire a recycled slot.
- **Full pool throws.** `after`/`every` raise `RangeError` at capacity instead of dropping timers silently — size the pool for your worst case (default `64`).
- **Missed beats are skipped.** Repeating timers reschedule to the next future boundary; long stalls never queue up a burst of callbacks.
- **Zero-GC scope.** `tick()`, `update()`, `after()` and `every()` allocate nothing after construction; the pool storage is typed arrays and a pre-filled callback array.

## License

MIT
