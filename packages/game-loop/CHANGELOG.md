# @engineweb/game-loop

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/game-loop`: fixed-timestep game loop with render interpolation. Exact `fixedStep` updates, `alpha` for tear-free rendering, `maxFrameTime` and `maxSubSteps` clamping with a `droppedUpdates` counter, injectable `raf`/`caf`/`now` sources, manual `advance(now)` for tests and headless runs, plus idempotent `start()`/`stop()`/`reset()`.

## 0.0.1

Initial release.
