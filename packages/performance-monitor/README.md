# `@engineweb/performance-monitor`

Performance measurement for games — FPS and frame-time ring buffers, a zero-GC section profiler and JS heap snapshots.

No dependency on any other package. Everything in the hot path is preallocated: ticking the frame monitor and opening/closing profiler scopes allocate nothing.

## Features

- **`FrameMonitor`** — a fixed-size ring buffer of frame durations with `fps`, `lastFrameTime`, `avgFrameTime`, `minFrameTime`, `maxFrameTime` and a `longFrames(threshold)` jank counter.
- **`Profiler`** — named sections with `begin`/`end`/`measure`, nesting support, per-section stats (calls, total, min, max, last, avg) and a runtime `enabled` toggle for debug overlays.
- **Heap snapshots** — `memoryInfo()` and `memoryPressure()` read Chromium's `performance.memory` and return `null` elsewhere, so overlay code runs on every browser.
- **Injectable clock** — pass your own `now()` for deterministic tests.
- **Validated** — bad options, non-finite timestamps and mismatched `begin`/`end` pairs throw instead of corrupting stats.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/performance-monitor
```

## Usage

### FPS overlay

```typescript
import { FrameMonitor } from '@engineweb/performance-monitor'

const monitor = new FrameMonitor({ sampleSize: 60 })

function render() {
  monitor.tick()
  overlay.setText(`${monitor.fps.toFixed(0)} fps · ${monitor.lastFrameTime.toFixed(1)} ms`)
}
```

### Profiling a frame

```typescript
import { Profiler } from '@engineweb/performance-monitor'

const profiler = new Profiler()

profiler.begin('simulate')
world.step(dt)
profiler.end('simulate')

profiler.measure('render', () => renderer.draw(scene))

// Debug overlay, once per second — not per frame
for (const section of profiler.report()) {
  console.log(`${section.name}: ${section.avg.toFixed(2)} ms avg over ${section.calls} calls`)
}
```

### Memory pressure

```typescript
import { memoryInfo, memoryPressure } from '@engineweb/performance-monitor'

const info = memoryInfo()
if (info) console.log(`${(info.usedJSHeapSize / 1048576).toFixed(1)} MB heap`)

const pressure = memoryPressure()
if (pressure !== null && pressure > 0.9) unloadIdleAssets()
```

## API

### `new FrameMonitor(options?)`

| Option       | Description                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------- |
| `sampleSize` | Frames kept in the ring buffer. Positive integer. Defaults to `120` (two seconds at 60 Hz).     |
| `now`        | Time source returning milliseconds. Defaults to `performance.now()`.                           |

| Member                  | Description                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `tick(now?)`            | Record a frame and return the current average FPS. First call sets the origin, returns 0.|
| `fps`                   | Average FPS over the window.                                                             |
| `lastFrameTime`         | Duration of the most recent frame, in ms.                                                |
| `avgFrameTime` / `minFrameTime` / `maxFrameTime` | Window statistics, in ms.                                          |
| `samples` / `sampleSize` | Recorded frames and window capacity.                                                    |
| `longFrames(threshold)` | Frames in the window at least `thresholdMs` long (a jank counter).                       |
| `stats`                 | Full `FrameStats` snapshot (allocates — for HUD dumps).                                  |
| `reset()`               | Empty the window and forget the origin.                                                  |

### `new Profiler(options?)`

| Option    | Description                                                                                 |
| --------- | ------------------------------------------------------------------------------------------- |
| `now`     | Time source returning milliseconds. Defaults to `performance.now()`.                       |
| `enabled` | When `false`, scopes are no-ops. Defaults to `true`. Settable at runtime.                  |

| Member                 | Description                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `begin(name)`          | Open a scope. Throws `RangeError` past the 64-deep stack limit.                                                |
| `end(name?)`           | Close the innermost scope and return its duration in ms. An optional name must match the `begin` it closes.     |
| `measure(name, fn)`    | Time a callback and return its result; the scope closes even if `fn` throws.                                   |
| `stats(name)`          | `SectionStats` (`calls`, `total`, `min`, `max`, `last`, `avg`) or `undefined`.                                 |
| `report()`             | Stats for every section, sorted by total time (allocates — debug dumps only).                                  |
| `reset()`              | Drop all records and close open scopes.                                                                        |
| `enabled` / `depth` / `sectionCount` | Runtime toggle and bookkeeping.                                                     |

```typescript
interface SectionStats {
  name: string
  calls: number
  total: number
  min: number
  max: number
  last: number
  avg: number
}
```

### Memory helpers

```typescript
memoryInfo(performanceLike?): MemoryInfo | null // { usedJSHeapSize, totalJSHeapSize, jsHeapSizeLimit }
memoryPressure(performanceLike?): number | null // used / limit, in (0, 1]
```

Both accept a duck-typed `performance` for tests and return `null` where the heap is not exposed (Firefox, Safari, Node).

## Notes

- **`performance.memory` is Chromium-only** and quantized to ~10 MB buckets — good enough for pressure thresholds, not for leak tracking. For the standard API use `performance.measureUserAgentSpecificMemory()` (requires cross-origin isolation and returns a promise).
- **Zero-GC scope.** `tick()`, `begin()`, `end()` and `measure()` allocate nothing after construction: the frame window is a `Float64Array`, the profiler stack is preallocated, and section records are created once per name. Only `stats`/`report` build objects.
- **`tick()` from render, not update.** Frame time measures how long the display pipeline takes; if you tick per simulation step instead, the FPS number reflects your update rate, not the display's.
- **`sampleSize` trades latency for smoothness.** 120 frames smooths a jittery 60 Hz number but takes two seconds to react; use 30–60 for a snappier overlay.
- **Mismatched profiler pairs throw.** `end('name')` with a name that does not match the open `begin` raises an error immediately — catching instrumentation bugs in dev instead of silently skewing stats.
- **`enabled: false` keeps pairing balanced.** Disabled scopes are pushed as markers so `begin`/`end` counts stay consistent when you toggle profiling at runtime.
