# `@engineweb/web-audio-engine`

Web Audio graph engine for games: named buses, routing, insert effects, spatial sources and a deterministic disposal lifecycle on top of the native `AudioContext`.

Procedural synthesis itself lives in [`@engineweb/audio-synthesis`](../audio-synthesis) (FM voices, noise, ADSR). This package owns the graph around it — how voices, decoded buffers and effects reach the speakers.

## Features

- **Named buses** with independent volume, mute and output routing.
- **Buffer playback handles** with loop, volume, playback rate, scheduling, offset, duration and an `ended` promise.
- **Insert effects** — delay with feedback, biquad filter, compressor, waveshaper distortion and convolution reverb with a procedurally generated impulse response (no network, no assets).
- **Spatialization** — `PannerNode` chains with position/orientation, distance models, rolloff and cone attenuation, plus listener transforms.
- **Deterministic lifecycle** — `stopAll()`, `removeBus()` and an idempotent `dispose()` that stops sources and detaches the whole graph.
- **Zero runtime dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/web-audio-engine
```

## Usage

```typescript
import { AudioEngine, createEffect } from '@engineweb/web-audio-engine'

const context = new AudioContext()
const engine = new AudioEngine(context, { masterVolume: 0.9 })

// Browsers start suspended until a user gesture.
await engine.resume()

const sfx = engine.createBus('sfx', { volume: 0.8 })
const music = engine.createBus('music', { volume: 0.4 })

// Optional insert chain on the music bus.
const reverb = createEffect(context, 'reverb', { duration: 2.5, decay: 3 })
music.gain.connect(reverb)
reverb.connect(engine.master)

// Fire-and-forget playback with a handle.
const playback = sfx.play(explosionBuffer, { volume: 0.9, playbackRate: 1.1 })
await playback.ended
```

### Spatial playback

```typescript
engine.setListenerPosition(player.x, player.y, player.z)
engine.setListenerOrientation(forwardX, forwardY, forwardZ, 0, 1, 0)

sfx.play(engineBuffer, {
  loop: true,
  spatial: {
    position: { x: 12, y: 0, z: -4 },
    refDistance: 2,
    maxDistance: 80,
    rolloffFactor: 1.2,
    panningModel: 'HRTF',
    distanceModel: 'inverse',
  },
})
```

For long-lived sources, create the spatial chain once and feed it yourself:

```typescript
const spatial = sfx.createSpatialSource({ position: { x: 0, y: 0, z: 0 } })
const source = context.createBufferSource()
source.buffer = engineBuffer
source.loop = true
source.connect(spatial.panner)
source.start()

// Later
spatial.setPosition(npc.x, npc.y, npc.z)
```

### Lifecycle

```typescript
sfx.stopAll() // stops every playback on the bus
engine.removeBus('sfx') // stops + detaches + unregisters
engine.dispose() // stops everything, disconnects buses and master (idempotent)
```

`dispose()` does **not** close the `AudioContext`; close it yourself if you own it.

## API

### `new AudioEngine(context, options?)`

| Parameter            | Description                                                                 |
| -------------------- | --------------------------------------------------------------------------- |
| `context`            | Live `AudioContext` (duck-typed, so test doubles work).                     |
| `options.masterVolume` | Master gain in `[0, 1]`. Defaults to `1`.                                 |

Throws `TypeError` when the context lacks `createGain`, `createBufferSource`, `createPanner`, `createBuffer`, `destination` or `listener`; `RangeError` for an invalid master volume.

#### Properties

| Member        | Description                                            |
| ------------- | ------------------------------------------------------ |
| `context`     | The supplied `AudioContext`.                           |
| `master`      | Master `GainNode`, already connected to `destination`. |
| `busCount`    | Number of registered buses.                            |
| `isDisposed`  | Whether `dispose()` has run.                           |

#### Methods

| Method                                        | Description                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `resume(): Promise<void>`                     | Resumes the context. Throws `Error` after disposal.                                               |
| `suspend(): Promise<void>`                    | Suspends the context, preserving the graph.                                                       |
| `createBus(name, options?): AudioBus`         | Creates a bus routed to `master` (or `options.destination`). Duplicate names throw `Error`.       |
| `getBus(name): AudioBus \| null`              | Looks up a bus; `null` when absent.                                                               |
| `removeBus(name): boolean`                    | Stops and disposes a bus. `true` when removed.                                                    |
| `setListenerPosition(x, y, z)`                | Updates `listener.positionX/Y/Z` (legacy `setPosition` fallback).                                 |
| `setListenerOrientation(fx, fy, fz, ux, uy, uz)` | Updates `listener.forwardX/Y/Z` and `upX/Y/Z` (legacy `setOrientation` fallback).              |
| `dispose()`                                   | Stops all playbacks, disconnects buses and master. Idempotent; does not close the context.        |

### `AudioBus`

Created by `engine.createBus`. Graph: `input → gain → destination`.

| Member                                | Description                                                              |
| ------------------------------------- | ------------------------------------------------------------------------ |
| `name`                                | Registered bus name.                                                     |
| `input`                               | Unity-gain `GainNode` entry point.                                       |
| `gain`                                | Volume/mute `GainNode`.                                                  |
| `volume`                              | Linear volume in `[0, 1]` (get/set).                                     |
| `muted`                               | Mute state (get/set); muting preserves `volume`.                         |
| `setVolume(value)`                    | Sets volume; `RangeError` outside `[0, 1]`.                              |
| `setMuted(muted)`                     | Sets mute; `TypeError` on non-booleans.                                  |
| `connect(destination)`                | Replaces the bus output destination.                                     |
| `disconnect()`                        | Detaches the output while keeping `input → gain` intact.                 |
| `play(buffer, options?): AudioPlayback` | Starts a buffer on the bus.                                            |
| `stopAll()`                           | Stops every playback started on the bus.                                 |
| `createSpatialSource(options?): SpatialSource` | Creates a panner chain routed into the bus.                    |

#### `PlayOptions`

| Option         | Default | Description                                                                 |
| -------------- | ------- | --------------------------------------------------------------------------- |
| `loop`         | `false` | Loop until `stop()`.                                                        |
| `volume`       | `1`     | Per-playback gain in `[0, 1]`.                                              |
| `playbackRate` | `1`     | Rate multiplier, must be `> 0`.                                             |
| `when`         | now     | Context start time in seconds, `>= 0`.                                      |
| `offset`       | `0`     | Offset into the buffer in seconds, `>= 0` and `<= buffer.duration`.         |
| `duration`     | —       | Seconds to play, `> 0`.                                                     |
| `spatial`      | —       | Route through a `PannerNode`; see `SpatialOptions`.                         |

Routing: `source → playback gain → bus.input`, or with `spatial`, `source → playback gain → panner → spatial gain → bus.input`.

### `AudioPlayback`

| Member    | Description                                                                   |
| --------- | ----------------------------------------------------------------------------- |
| `source`  | Native `AudioBufferSourceNode`.                                               |
| `gain`    | Per-playback `GainNode`.                                                      |
| `ended`   | Promise that resolves when the source ends or `stop()` is called (never rejects). |
| `stop()`  | Stops and releases the playback. Idempotent.                                  |

### `SpatialSource`

| Member                       | Description                                                        |
| ---------------------------- | ------------------------------------------------------------------ |
| `panner`                     | Native `PannerNode`; connect sources into it.                      |
| `gain`                       | Output `GainNode` after the panner.                                |
| `setPosition(x, y, z)`       | Moves the source. `RangeError` on non-finite values.               |
| `setOrientation(x, y, z)`    | Sets the facing direction used by cone attenuation.                |
| `connect(destination)`       | Connects the output gain.                                          |
| `disconnect()`               | Detaches the output gain; the panner chain is preserved.           |

#### `SpatialOptions`

| Option           | Default        | Range / values                                      |
| ---------------- | -------------- | --------------------------------------------------- |
| `position`       | `{0, 0, 0}`    | Finite `{ x, y, z }`.                               |
| `orientation`    | `{1, 0, 0}`    | Finite `{ x, y, z }`.                               |
| `refDistance`    | `1`            | `> 0`.                                              |
| `maxDistance`    | `10000`        | `>= refDistance`.                                   |
| `rolloffFactor`  | `1`            | `>= 0`.                                             |
| `coneInnerAngle` | `360`          | `[0, 360]` degrees.                                 |
| `coneOuterAngle` | `360`          | `[0, 360]` degrees.                                 |
| `coneOuterGain`  | `0`            | `[0, 1]`.                                           |
| `panningModel`   | `'equalpower'` | `'equalpower' \| 'HRTF'`.                           |
| `distanceModel`  | `'inverse'`    | `'linear' \| 'inverse' \| 'exponential'`.           |

### `createEffect(context, kind, options?)`

Returns a single unconnected insert node. Connect a source or bus into it, then connect its output onward. Unknown kinds throw `TypeError` before the context is touched.

| Kind         | Node                     | Options (defaults)                                                                                  |
| ------------ | ------------------------ | --------------------------------------------------------------------------------------------------- |
| `'delay'`    | `DelayNode`              | `maxDelayTime` `1` `(0, 60]`, `delayTime` `0.25` `[0, maxDelayTime]`, `feedback` `0.3` `[0, 1)`.     |
| `'filter'`   | `BiquadFilterNode`       | `filterType` `'lowpass'`, `frequency` `1000` `[10, sampleRate / 2]`, `q` `1` `>= 0`, `filterGain` `0` `[-40, 40]` dB. |
| `'compressor'` | `DynamicsCompressorNode` | `threshold` `-24` `[-100, 0]` dB, `knee` `30` `[0, 40]` dB, `ratio` `12` `[1, 20]`, `attack` `0.003` `[0, 1]` s, `release` `0.25` `[0, 1]` s. |
| `'distortion'` | `WaveShaperNode`       | `amount` `0.5` `[0, 1]`, `oversample` `'4x'` (`'none' \| '2x' \| '4x'`).                             |
| `'reverb'`   | `ConvolverNode`          | `duration` `2` `[0.05, 10]` s, `decay` `2` `[0.1, 10]`, `reverse` `false`, `normalize` `true`.       |

The delay effect includes an internal feedback loop. The reverb impulse is a stereo noise buffer shaped by an exponential envelope, generated with `Math.random()` into a real `AudioBuffer` at the context sample rate.

## Validation

- Non-object options, unknown effect kinds, invalid filter/oversampling/panning/distance models and non-boolean flags throw `TypeError`.
- Non-finite numbers and out-of-range volumes, rates, times, distances, angles and effect parameters throw `RangeError`.
- Validation runs before nodes are created, so failed calls leave the graph untouched.

## Performance notes

- Web Audio node creation is inherently allocating: `play()` creates a source, a gain and optionally a panner; `createEffect` allocates its node (plus a feedback gain for delay). These are per-event operations, not per-frame.
- The engine itself keeps `Map`/`Set` registries only; there is no per-frame work or polling. Position updates write `AudioParam`s directly with `setValueAtTime` at `context.currentTime`.
- Each `play()` allocates a promise and a small cleanup closure for the `ended` handle. If you need allocation-free one-shots at very high rates, reuse an `AudioBufferSourceNode` through `createSpatialSource`/manual graph wiring instead.
- Reverb impulse generation allocates `2 × sampleRate × duration` floats once per effect; cache the node instead of recreating it per sound.

## Browser notes

- `AudioContext` usually requires a user gesture. Construct the engine inside a click/key handler and call `resume()`.
- `HRTF` panning is significantly more expensive than `equalpower`; reserve it for a few important sources.
- `AudioListener` orientation APIs differ across older browsers; the engine falls back to `setPosition`/`setOrientation` when `AudioParam` variants are missing.
