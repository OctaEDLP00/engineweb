# `@engineweb/replay-recorder`

Input recording and playback for replays and debugging — tick-stamped frames, deterministic state queries and a validated JSON format.

No dependency on any other package. The recorder is source-agnostic: feed it whatever your fixed-step simulation consumes — an [`@engineweb/input-manager`](../input-manager) action snapshot, a packed bitmask, an AI decision — and replay it deterministically later.

## Features

- **Tick-stamped frames** — `record(tick, data)` once per fixed simulation tick; ticks must *strictly increase*, so an ordering bug fails at the recording site instead of corrupting playback later.
- **Deterministic `stateAt(tick)`** — binary search returning the input in effect at any tick (frames hold their predecessor's state between recordings), plus a cursor (`seek`, `seekTick`, `next`) for frame-by-frame stepping.
- **Validated JSON format** — `serializeReplay` / `parseReplay` share one validator with the `InputPlayback` constructor: malformed frames, unordered ticks and non-positive versions are rejected, and a **newer** format version is refused instead of silently dropping data.
- **Bounded recordings** — optional `capacity` with `overflow: 'throw'` (default: never lose input silently) or `'drop-oldest'` (rolling window with a `dropped` counter).
- **Allocation-light recording** — steady-state `record` only pushes into arrays; frame objects are materialized on read. Record primitives (a bitmask) and the whole path is allocation-free.
- **Reference or clone storage** — frames hold references by default (documented, fast); pass `clone` when you record a reused mutable object.
- **Metadata for free** — `meta: { name, createdAt, tickRate, seed, … }` rides along in every snapshot and survives serialization.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/replay-recorder
```

## Usage

### Record

```typescript
import { InputRecorder } from '@engineweb/replay-recorder'

const recorder = new InputRecorder<number>({
  capacity: 60 * 60 * 5, // 5 minutes at 60 Hz
  overflow: 'drop-oldest',
  meta: { name: 'boss-fight', tickRate: 60, seed: 42 },
})

function fixedUpdate(tick: number): void {
  const bits = (input.isPressed('jump') ? 1 : 0) | (input.isPressed('fire') ? 2 : 0)
  recorder.record(tick, bits) // primitive → zero allocation
  simulate(bits)
}
```

### Play back

```typescript
import { InputPlayback, parseReplay } from '@engineweb/replay-recorder'

const playback = new InputPlayback(parseReplay<number>(savedJson))

// Re-simulate deterministically: the cursor is irrelevant here
for (let tick = 0; tick <= playback.lastTick; tick++) {
  simulate(playback.stateAt(tick)) // undefined before the first frame
}

// Or step frame by frame in a debug overlay
playback.seekTick(300) // resume just after tick 300
while (!playback.done) {
  const frame = playback.next()
  draw(frame)
}
```

### Serialize for bug reports

```typescript
import { serializeReplay } from '@engineweb/replay-recorder'

const json = serializeReplay(recorder.snapshot()) // validates before writing
await navigator.clipboard.writeText(json) // paste into the issue
```

## API

### `new InputRecorder<T>(options?)`

| Option     | Description                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| `capacity` | Maximum frames. Positive integer; omit for unbounded.                                                                    |
| `overflow` | `'throw'` (default at `capacity`) refuses the record; `'drop-oldest'` evicts the oldest and counts it in `dropped`.      |
| `meta`     | `ReplayMeta` written into every `snapshot()`.                                                                            |
| `clone`    | `(data) => data` copy applied per record. Default: store the reference.                                                  |

| Member                  | Description                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `record(tick, data)`    | Append one frame. Ticks are non-negative integers and must strictly increase.                      |
| `frame(index)`          | Materialize `{ tick, data }`, or `undefined` out of range (allocates).                             |
| `snapshot()`            | Independent `Replay<T>` — later records do not affect it (allocates, end of recording).            |
| `clear()`               | Drop frames; metadata and `dropped` are kept.                                                      |
| `length` / `capacity` / `dropped` | Bookkeeping (`capacity` is `Infinity` when unbounded).                                   |
| `firstTick` / `lastTick` | Tick bounds, `-1` when empty.                                                                     |
| `meta`                  | Live metadata object — set `createdAt`/`name` before snapshotting.                                 |

### `new InputPlayback<T>(replay)`

Validates the replay at construction (same rules as `parseReplay`).

| Member                 | Description                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `stateAt(tick)`        | Data of the latest frame with `tick <= t`; `undefined` before the first. Pure O(log n) lookup — the cursor never moves. |
| `next()`               | Frame under the cursor, then advance; `undefined` when done. Borrowed — do not mutate.                                 |
| `seek(index)`          | Position the cursor at `index` (`[0, frameCount]`; `frameCount` = done).                                               |
| `seekTick(tick)`       | Position the cursor just after every frame at or before `tick` — resume mid-replay.                                    |
| `reset()`              | Rewind the cursor to the first frame.                                                                                  |
| `index` / `done`       | Cursor state.                                                                                                          |
| `frameCount` / `firstTick` / `lastTick` / `replay` | Replay bounds and the underlying object.                                        |

### Serialization and validation

```typescript
serializeReplay(replay): string            // validates, then JSON.stringify
parseReplay<T>(json): Replay<T>            // JSON.parse + full validation
validateReplay(value): asserts value is Replay<unknown> // for worker/network payloads
```

```typescript
interface Replay<T> {
  version: number // REPLAY_FORMAT_VERSION (1) when written by this package
  meta: ReplayMeta // { name?, createdAt?, tickRate?, … }
  frames: Array<ReplayFrame<T>> // strictly increasing tick order
}
```

## Notes

- **Record from the fixed-step tick, not `requestAnimationFrame`.** Deterministic playback needs a stable clock; a render-rate recorder would bake frame jitter into the replay. `meta.tickRate` documents the conversion to wall time.
- **Strictly increasing ticks are the whole contract.** A duplicate or backwards tick throws `RangeError` at `record` — catching the bug where it happens, not during a bisect over a corrupt file.
- **Frames hold references by default.** Record fresh values (or primitives — a packed bitmask is the classic zero-allocation choice) and never mutate them afterwards; pass `clone` (e.g. `data => ({ ...data })`) for reused mutable state. This is the same trade-off network snapshot code makes.
- **`stateAt` interpolates by holding.** Between two recorded ticks the previous input stays in effect — input is sampled per tick, so "what was held at tick 17" is well-defined even if you only recorded every other tick.
- **`'throw'` is the default overflow because silent loss ruins bug reports** — a replay missing its crucial frames is worse than an error. Use `'drop-oldest'` for always-on rolling captures and watch `dropped`.
- **Format versions are refused, not guessed.** `parseReplay` on a version-2 file throws `RangeError` telling you the file is from a newer build — the same policy as `game-save`'s future-version refusals.
- **`snapshot()` decouples.** The returned `Replay` copies the frame list (metadata is shallow-copied), so continuing to record never mutates a replay you already saved or serialized.
- **JSON is the interchange format, not the hot path.** `serializeReplay` allocates and validates on purpose — call it when the recording ends, and keep `record` in the tick loop.
