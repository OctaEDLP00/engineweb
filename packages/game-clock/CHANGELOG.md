# @engineweb/game-clock

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/game-clock`: delta-time clocks and timers for games. `GameClock` with clamped `maxDelta` ticks, scalable simulation time, pause/resume with separate unscaled totals and frame counting; `Timers` with a fixed-capacity preallocated pool, generation-tagged handles, one-shot `after()` and repeating `every()` callbacks (optionally on unscaled time), missed-beat skipping and full-pool validation.

## 0.0.1

Initial release.
