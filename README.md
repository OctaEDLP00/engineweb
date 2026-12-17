# 🎮 WebGame Ecosystem (`@engineweb/*`)

A collection of ultra-high-performance algorithms, data structures, and utilities engineered specifically for modern browser-based video games (TypeScript / ESM). Designed with a strong focus on maintaining strict 60 FPS, zero-GC memory management, and robust concurrency.

## 📦 Monorepo Packages Structure

```
packages/
├── async-pathfinder/          # Fragmented A* / Theta* pathfinding (Yielding)
├── audio-synthesis/           # Procedural sound design and adaptive music using WebAudio & AudioWorklet
├── browser-storage/           # IndexedDB / Cache API persistence for saves, settings and assets
├── collision-query/           # Narrow-phase tests + broad-phase world on typed-spatial-hash
├── effect-asset-pipeline/     # Resilient asset loader and cache manager powered by Effect
├── event-bus/                 # Typed pub/sub with wildcards, once handlers and error isolation
├── fullscreen-manager/        # Fullscreen API state, transitions and errors
├── game-clock/                # Delta-time clocks, scaled simulation time and timer pools
├── game-loop/                 # Fixed-timestep loop with render interpolation
├── game-math/                 # Zero-GC vectors, interpolation, easing and angle helpers
├── game-save/                 # Versioned saves with schema migrations
├── haptics/                   # Vibration API and gamepad haptic feedback
├── input-manager/             # Actions, input maps and contexts over keyboard, pointer and gamepads
├── net-interpolator/          # Multiplayer snapshot sync with Effect Schema & Streams
├── performance-monitor/       # FPS ring buffers, section profiler and heap snapshots
├── pointer-lock/              # Pointer Lock API capture and relative mouse movement
├── random-seed/               # Reproducible seeded PRNG streams and replay snapshots
├── render-device/             # WebGPU/WebGL capability probing and device lifecycle
├── replay-recorder/           # Tick-stamped input recording with deterministic playback
├── screen-lifecycle/          # Page Visibility / Page Lifecycle pause and resume
├── signal-ecs/                # Reactive ECS architecture backed by Signals & SoA
├── skeletal-gpu/              # GPU-accelerated skeletal animation & skinning via WebGPU/WebGL2
├── typed-spatial-hash/        # Zero-GC spatial partitioning using TypedArrays
├── wake-lock/                 # Screen Wake Lock with automatic re-acquisition
├── wasm-physics-binding/      # Zero-copy WebAssembly physics interop layer
├── web-audio-engine/          # Audio graph: buses, effects, spatialization and lifecycle
└── worker-terrain/            # Procedural generation in Web Workers (LOD & Biomes)
```

---

## 🛠️ Detailed Package Breakdown

### 1. Core Algorithmic & Architectural Packages

#### `@engineweb/worker-terrain`
A specialized package for infinite terrain generation (voxel or 2D heightmaps) running 100% inside **Web Workers** via memory transfer (`SharedArrayBuffer` / `Transferable Objects`).
* **Core Features:** Optimized Simplex/Perlin noise, multi-layer biome blending (temperature, humidity, elevation), and Level of Detail (LOD) chunk management.
* **Web Advantage:** Eliminates stuttering/jank on the main rendering thread by offloading heavy geometry and noise math.

#### `@engineweb/typed-spatial-hash`
A high-performance spatial indexing structure (Spatial Hashing / Quadtree) built exclusively on top of **TypedArrays (`Float32Array`, `Uint32Array`)** instead of standard JavaScript heap objects.
* **Core Features:** Broad-phase collision detection, radius searches, and $k$-NN (nearest neighbor) queries.
* **Web Advantage:** Zero dynamic object allocation during runtime, completely eliminating Garbage Collection (GC) pauses while handling 5,000+ simultaneous entities.

#### `@engineweb/async-pathfinder`
A pathfinding engine (A\* and NavMesh) utilizing JavaScript generators (`async/await` / `yield`) to **slice heavy calculations across multiple frames**.
* **Core Features:** Adaptive A\*, Theta\* (for smooth line-of-sight navigation), and Bézier curve trajectory smoothing.
* **Web Advantage:** Yields execution back to the browser event loop regularly, ensuring inputs remain snappy and responsive even during heavy NPC route recalculations.

#### `@engineweb/signal-ecs`
An ultra-lightweight Entity Component System (ECS) driven by modern **Signals** and structured using **Structure of Arrays (SoA)** principles over `TypedArrays`.
* **Core Features:** Reactive component bindings, granular UI-to-Canvas synchronization without full re-renders.
* **Web Advantage:** Only updates components whose values have actually mutated, maximizing hybrid DOM + WebGL rendering loops.

---

### 2. Networking, Physics & Effect-Powered Infrastructure

#### `@engineweb/net-interpolator` *(Powered by Effect)*
A lightweight mathematical utility library combined with **Effect** for managing real-time multiplayer networking lag over WebSockets or WebRTC.
* **Core Features:** Snapshot interpolation (linear/cubic), movement extrapolation, and lag compensation routines.
* **Effect Integration:** Uses `@effect/schema` for strict packet validation and Effect Streams/PubSub for pipeline management, jitter buffers, and reconnection logic.

#### `@engineweb/wasm-physics-binding`
A zero-copy utility wrapper for compiled WebAssembly physics engines (like Rapier or Box2D).
* **Core Features:** Shared memory views where `WebAssembly.Memory` directly updates transformation matrices in WebGL/Three.js via pointers.
* **Web Advantage:** Bypasses serialization overhead and bottlenecks between the JavaScript runtime and WebAssembly boundary.

#### `@engineweb/effect-asset-pipeline` *(Powered by Effect)*
A resilient asset orchestrator (textures, 3D models, audio, sprite sheets) built completely on top of **Effect**.
* **Core Features:** Progressive download tracking with pause/resume via Effect Streams, exponential backoff retries, and LRU GPU memory cache purging.
* **Web Advantage:** Turns fragile browser network operations into a completely type-safe, robust pipeline.

---

### 3. Graphics & Audio Rendering Engines

#### `@engineweb/skeletal-gpu`
A specialized animation pipeline that offloads bone interpolation (*Skeletal Rigging* and *Blend Trees*) directly to GPU shaders or Compute Shaders.
* **Core Features:** Blend shapes, quaternions, dual quaternions for smooth skinning, uploading animation tables as Texture Data or Storage Buffers.
* **Web Advantage:** Renders hundreds of animated characters simultaneously without spiking CPU utilization.

#### `@engineweb/audio-synthesis`
A procedural sound effects and adaptive music generator utilizing Web Audio API nodes and `AudioWorklet`.
* **Core Features:** FM synthesis, noise generators (white, pink, brown), and ADSR envelope interpolation.
* **Web Advantage:** Eliminates heavy MP3/WAV network downloads by synthesizing sound effects (footsteps, laser shots, explosions) on the fly with minimal bundle impact.

#### `@engineweb/web-audio-engine`
Audio graph management on top of the Web Audio API: buses, effects, spatialization and lifecycle.
* **Core Features:** Master/bus routing, volume and mute control, delay/filter/compressor/distortion/reverb effects, `PannerNode` spatial sources, and deterministic teardown.
* **Web Advantage:** Separates sound design (`audio-synthesis`) from mixing and spatial audio, so games can build a real audio graph without boilerplate.

---

### 4. Input, Browser APIs & Persistence

#### `@engineweb/input-manager`
Device-independent input: named actions and input maps over keyboard, pointer and Xbox / PlayStation / Switch gamepads.
* **Core Features:** Stackable contexts, rebinding, multiple players, radial deadzones, edge detection, family-aware labels and haptics.
* **Web Advantage:** Gameplay code reads `isPressed('jump')` and `getAxis('move-x')` instead of branching on device APIs; gamepad polling stays zero-GC.

#### `@engineweb/browser-storage`
Persistence for saves, settings and assets using IndexedDB and the Cache API.
* **Core Features:** Pluggable `StorageBackend` (IndexedDB, memory, custom), namespaced keys, and an `AssetCache` wrapper for `Request`/`Response` pairs.
* **Web Advantage:** One async API for structured data and cached resources, with a memory backend for tests and SSR.

#### `@engineweb/fullscreen-manager`
Fullscreen API state, transitions and error handling.
* **Core Features:** `request` / `exit` / `toggle`, change/error callbacks, standard and WebKit fallbacks.
* **Web Advantage:** Normalizes a historically inconsistent browser API into promises and predictable state.

#### `@engineweb/pointer-lock`
Pointer Lock capture and relative mouse movement for FPS and 3D experiences.
* **Core Features:** Lock/unlock promises, accumulated `movementX` / `movementY`, allocation-free `consumeMovement()`.
* **Web Advantage:** Keeps camera math independent from raw `mousemove` bookkeeping.

#### `@engineweb/haptics`
Vibration and haptic feedback for mobile devices and gamepads.
* **Core Features:** `navigator.vibrate` patterns, gamepad `dual-rumble` effects, `reset()` support and capability checks.
* **Web Advantage:** Works with or without a gamepad and degrades to `false` when the hardware/API is unavailable.

#### `@engineweb/screen-lifecycle`
Pause, resume and visibility lifecycle for games.
* **Core Features:** Page Visibility, `freeze`/`resume`, `pagehide`/`pageshow`, focus/blur and explicit `pause()` / `resume()`.
* **Web Advantage:** Prevents background tabs from draining CPU and lets audio, timers and simulation pause consistently.

#### `@engineweb/wake-lock`
Screen Wake Lock management with automatic re-acquisition.
* **Core Features:** `request` / `release`, sentinel release events, visibility-driven re-acquire and error callbacks.
* **Web Advantage:** Keeps the screen on during play without leaking locks when the tab is hidden.

---

### 5. Game Systems & Simulation Infrastructure

#### `@engineweb/game-loop`
A fixed-timestep game loop with render interpolation.
* **Core Features:** Configurable fixed step, accumulator with spiral-of-death guard, interpolated `alpha` for rendering, and injectable timing sources.
* **Web Advantage:** Deterministic simulation regardless of display refresh rate, with smooth visuals between ticks.

#### `@engineweb/game-clock`
Delta-time and simulation clocks for games.
* **Core Features:** Clamped delta, time scale, pause/resume, and a fixed-capacity timer pool for zero-GC scheduling.
* **Web Advantage:** One place to pause the world, slow-motion or schedule delayed events without drifting timers.

#### `@engineweb/game-math`
Zero-GC math helpers shared by game systems.
* **Core Features:** Vector ops, interpolation, easing curves, angle wrapping and scalar utilities.
* **Web Advantage:** Allocation-free helpers on plain numbers and TypedArrays for hot loops.

#### `@engineweb/random-seed`
Reproducible seeded randomness for worlds, runs and tests.
* **Core Features:** Deterministic PRNG streams, named forks and replay snapshots.
* **Web Advantage:** The same seed reproduces the same world/run, making replays, tests and bug reports deterministic.

#### `@engineweb/event-bus`
Typed publish/subscribe communication between systems.
* **Core Features:** Typed channels, wildcard subscriptions, `once` handlers and error isolation.
* **Web Advantage:** Decouples gameplay systems without pulling in a full state framework.

#### `@engineweb/collision-query`
General-purpose spatial queries and collision tests.
* **Core Features:** Zero-allocation narrow-phase tests on raw primitives plus a broad-phase world built on `typed-spatial-hash`.
* **Web Advantage:** Reuses the zero-GC spatial hash instead of duplicating a partitioning structure.

#### `@engineweb/performance-monitor`
Timing, memory and FPS instrumentation.
* **Core Features:** FPS ring buffers, a zero-GC section profiler, and JS heap snapshots when available.
* **Web Advantage:** In-game diagnostics without a debugger attached, cheap enough to leave enabled in dev builds.

#### `@engineweb/game-save`
Versioned save serialization with schema migrations.
* **Core Features:** Step-by-step migrations, backend-agnostic `SaveManager`, and explicit `missing`/`ok`/`future`/`error` load results.
* **Web Advantage:** Saves survive schema changes and a newer-version save is refused instead of silently corrupting state.

#### `@engineweb/replay-recorder`
Tick-stamped input recording with deterministic playback.
* **Core Features:** Strictly increasing ticks, bounded recordings (`throw` / `drop-oldest`), binary-searched `stateAt(tick)` and a validated JSON format.
* **Web Advantage:** Shareable replays and reproducible bug reports without shipping a video.

#### `@engineweb/render-device`
WebGPU/WebGL capability probing and device lifecycle.
* **Core Features:** Side-effect-free backend detection, ordered acquisition with canvas-safe probing, unified `onLost`/`onRestored`, deterministic `destroy()` and capability readers.
* **Web Advantage:** One lifecycle for WebGPU and WebGL, including context-loss recovery, instead of per-backend boilerplate.

---

## 🚀 Getting Started

Clone the monorepo and install dependencies using **pnpm**:

```bash
git clone https://github.com/webgame-ecosystem/core.git
cd core
pnpm install
```

### Example Usage (`@engineweb/net-interpolator` with Effect)

```typescript
import { Effect, Stream } from "effect"
import { NetInterpolator } from "@engineweb/net-interpolator"

const networkStream = Stream.succeed({ x: 100, y: 200, timestamp: Date.now() })

const gameLoop = NetInterpolator.pipe(
  networkStream,
  // Effect-powered stream processing for smooth state interpolation
)

Effect.runPromise(gameLoop)
```

## 🛠️ Contributing

Please review the contributing guidelines inside each package directory under `packages/` before submitting a pull request.

## 📄 License

MIT License.
