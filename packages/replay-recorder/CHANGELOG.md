# @engineweb/replay-recorder

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/replay-recorder`: input recording and playback for replays and debugging. `InputRecorder` records tick-stamped frames (strictly increasing ticks, optional capacity with `'throw'`/`'drop-oldest'` overflow, `clone` option, live metadata) with allocation-light steady-state recording; `InputPlayback` offers binary-searched `stateAt(tick)` lookups plus a `seek`/`seekTick`/`next` cursor for frame stepping; `serializeReplay`/`parseReplay`/`validateReplay` share one strict validator that rejects malformed frames, unordered ticks and newer format versions.

## 0.0.1

Initial release.
