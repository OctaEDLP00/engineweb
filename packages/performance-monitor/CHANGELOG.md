# @engineweb/performance-monitor

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/performance-monitor`: performance measurement for games. `FrameMonitor` with a preallocated frame-time ring buffer (fps, avg/min/max/last frame time, jank counter), a zero-GC `Profiler` with `begin`/`end`/`measure`, nesting, per-section stats and a runtime `enabled` toggle, plus `memoryInfo()`/`memoryPressure()` helpers over Chromium's `performance.memory` with `null` fallback elsewhere.

## 0.0.1

Initial release.
