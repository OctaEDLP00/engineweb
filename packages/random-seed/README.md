# `@engineweb/random-seed`

Reproducible seeded randomness for games — deterministic PRNG streams with integer/float/pick/shuffle helpers, derived forks and exact state snapshots for replays.

No dependency on any other package. Same seed, same sequence: on every engine, every run, forever.

## Features

- **Deterministic streams** — `sfc32` (128-bit state, the default) and `mulberry32` (32-bit, lighter) behind one API.
- **Seed anything** — numeric seeds (`42`) or strings (`'world'`, hashed with FNV-1a); nearby seeds do not open in correlated states.
- **Game-shaped draws** — `next()`, `int(min, max)` (inclusive, no modulo bias), `float(min, max)`, `bool(p)`, `pick(array)` and an in-place Fisher–Yates `shuffle()`.
- **`fork(label)`** — derive independent child streams (`'terrain'`, `'loot'`, `'weather'`) that stay reproducible without consuming the parent.
- **`saveState()` / `restoreState()`** — resume a stream exactly, the backbone of deterministic replays. `saveState(out?)` reuses a caller buffer (zero-GC).
- **Validated** — bad seeds, bounds and probabilities throw `TypeError`/`RangeError` instead of silently returning garbage.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/random-seed
```

## Usage

```typescript
import { Random } from '@engineweb/random-seed'

// Same seed → same world, on every machine
const terrain = new Random('island-7')
const height = terrain.float(0, 1)
const trees = terrain.int(4, 12)

// Independent subsystems from one seed
const world = new Random('island-7')
const loot = world.fork('loot')
const weather = world.fork('weather')

loot.pick(['sword', 'shield', 'potion'])
weather.bool(0.3) // rain today?
```

### In-place shuffle (no allocation)

```typescript
const rng = new Random('deck')
const deck = [1, 2, 3, 4, 5, 6, 7, 8]
rng.shuffle(deck) // permutes `deck` itself and returns it
```

### Saving and resuming a stream

```typescript
const rng = new Random('run-12')
rng.int(1, 6)

const checkpoint = rng.saveState() // Uint32Array(4), or fill your own buffer

// …later, after loading a save
rng.restoreState(checkpoint)
rng.int(1, 6) // continues exactly where it left off
```

## API

### `new Random(seed?, options?)`

| Option      | Description                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------- |
| `seed`      | `number` or `string`. Defaults to `0`. Numbers must be finite; strings are hashed with FNV-1a.    |
| `algorithm` | `'sfc32'` (default) or `'mulberry32'`.                                                            |

Throws `TypeError` for a non-finite/non-string seed, non-object options or an unknown algorithm.

### Properties

| Property   | Description                                   |
| ---------- | --------------------------------------------- |
| `seed`     | Seed the stream was created (or `reset`) with. |
| `algorithm`| `'sfc32'` or `'mulberry32'`.                   |

### Methods

| Method | Description |
| --- | --- |
| `reset(seed?)` | Restart the stream from its seed; the next draw repeats the first. |
| `next(): number` | Uniform draw in `[0, 1)`. |
| `int(min, max): number` | Uniform integer in `[min, max]` — **both ends inclusive**, rejection-sampled (no modulo bias). Throws `RangeError` when `min > max` or bounds are not safe integers. |
| `float(min, max): number` | Uniform float in `[min, max)`. |
| `bool(probability?): boolean` | `true` with the given probability (default `0.5`). |
| `pick(items): T` | Uniform element of a non-empty array; throws `RangeError` on empty input. |
| `shuffle(items): Array<T>` | Fisher–Yates **in place**; returns the same array so it chains. |
| `fork(label): Random` | Independent child stream seeded from `"<seed>:<label>"`. Does not consume the parent. |
| `saveState(out?): Uint32Array` | Snapshot of the generator state (reuses `out` when given). |
| `restoreState(state)` | Resume exactly from a snapshot. |

### Standalone helpers

```typescript
hashSeed(seed: string | number): number // FNV-1a / >>> 0 → uint32
hashString(value: string): number // FNV-1a 32-bit
expandSeed(seed: string | number): Uint32Array // splitmix32 → 4 state words
mulberry32(state: Uint32Array): number // raw generator, uint32 output
sfc32(state: Uint32Array): number // raw generator, uint32 output
```

## Notes

- **Why not `Math.random`?** It cannot be seeded, so a bug in procedural generation is unreproducible. Use `Math.random` only where determinism does not matter.
- **`int()` is unbiased.** Values above the largest multiple of the range are discarded (rejection sampling), so every bucket is equally likely.
- **Wide ranges** (`max - min + 1 > 2^32`) fall back to the float draw — still deterministic, just not rejection-sampled.
- **`fork()` derives from the seed, not the current position**, so forking is stable regardless of how many draws the parent has made.
- **Zero-GC scope.** `next`, `int`, `float`, `bool`, `pick` and `shuffle` allocate nothing; `saveState()` allocates only when you do not pass a buffer.
- **Not a CSPRNG.** `sfc32`/`mulberry32` are fast, non-cryptographic generators — never use them for tokens, passwords or anything security-sensitive.

## License

MIT
