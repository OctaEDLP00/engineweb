---
"@engineweb/game-clock": minor
---

Add `@engineweb/game-clock`: delta-time clocks and timers for games. `GameClock` with clamped `maxDelta` ticks, scalable simulation time, pause/resume with separate unscaled totals and frame counting; `Timers` with a fixed-capacity preallocated pool, generation-tagged handles, one-shot `after()` and repeating `every()` callbacks (optionally on unscaled time), missed-beat skipping and full-pool validation.
