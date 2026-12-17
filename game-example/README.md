# EngineWeb Arena — game example

A playable 2D arena demo (Vite + TypeScript) integrating the `@engineweb/*` packages:

| System           | Package                 | How it shows up                                                                          |
| ---------------- | ----------------------- | ---------------------------------------------------------------------------------------- |
| Level loading    | `effect-asset-pipeline` | `level.json` arrives through the resilient loader                                        |
| Backdrop         | `worker-terrain`        | Heightmap chunk tinted once onto an offscreen canvas                                     |
| Entities + score | `signal-ecs`            | SoA `Position`/`Score` stores; score syncs to the DOM via `watch`                        |
| Pickups and hits | `typed-spatial-hash`    | Grid rebuilt per frame, radius query around the player                                   |
| Chaser AI        | `async-pathfinder`      | One A\* slice per chaser per frame, staggered repaths                                    |
| Player ghost     | `net-interpolator`      | 250 ms of recorded positions sampled with render delay                                   |
| Sound effects    | `audio-synthesis`       | FM blips for pickups (880 Hz) and hits (140 Hz)                                          |
| Meteors          | `wasm-physics-binding`  | JS-fallback gravity integration over shared memory (no `.wasm` ships with the demo)      |
| Input            | `input-manager`         | `move-x` / `move-y` / `pause` actions over keyboard, gamepad stick and d-pad             |
| Settings         | `browser-storage`       | `settings:config` in IndexedDB, namespaced; in-memory fallback when storage is blocked   |
| Ambient audio    | `web-audio-engine`      | `ambient` bus + seamless spatial drone pinned to the arena centre                        |
| Pause lifecycle  | `screen-lifecycle`      | Hidden / frozen tabs suspend the simulation and the audio graph; `P` pauses manually    |
| Screen awake     | `wake-lock`             | Requested on play, released on game over, re-acquired after tab switches                 |
| Fullscreen       | `fullscreen-manager`    | ⛶ toggles the stage fullscreen, scaled to the largest undistorted fit                   |
| Mouse drive      | `pointer-lock`          | Optional mode: relative pointer movement steers the player                               |
| Feedback         | `haptics`               | Mobile vibration on pickups/hits plus `dual-rumble` on connected controllers             |

`skeletal-gpu` is intentionally left out: it targets WebGPU-skinned 3D characters, out of scope for a 2D canvas demo.

## Run it

```bash
pnpm install
pnpm example:dev     # Vite dev server with HMR
pnpm example:build   # production build into game-example/dist
```

## Controls

Move with <kbd>WASD</kbd>, the <kbd>arrow keys</kbd> or a gamepad (left stick / d-pad). Collect every orb to win; chaser touches cost a life (3 lives, brief invulnerability). Click **Enable sound & play** first — browsers require a gesture for `AudioContext`.

<kbd>Esc</kbd> is deliberately **not** bound: the browser keeps it for exiting fullscreen and pointer lock, and `preventDefault` on it can trap the player. Pause with <kbd>P</kbd> or the gamepad <kbd>Start</kbd> button instead.

## Customization (⚙ panel, persisted to IndexedDB via `browser-storage`)

| Setting      | What it drives                                                                       |
| ------------ | ------------------------------------------------------------------------------------ |
| Volume + mute| `SynthEngine.setMasterVolume` and the `web-audio-engine` ambient bus volume (`0`–`1`) |
| Difficulty   | Chaser speed: Easy 70 · Normal 95 · Hard 130 px/s                                     |
| Ghost trail  | `NetInterpolator` history recording and rendering on/off                              |
| Meteors      | `WasmPhysicsBinding` integration and rendering on/off                                 |
| Mouse drive  | `PointerLock`: click the arena to capture the pointer and steer with relative motion  |
| Terrain seed | Repaints the `worker-terrain` heightmap backdrop live                                 |

Settings are written through `BrowserStorage` (namespaced as `settings:config`) instead of `localStorage`, so they survive reloads in IndexedDB and still work — as plain in-memory state — when persistent storage is unavailable.

## Audio graph

`audio-synthesis` renders the one-shot FM blips; `web-audio-engine` owns the graph around them. A seamless 2 s pad (110 / 165 / 220 Hz, whole cycles over the loop) plays on the `ambient` bus through a `PannerNode` pinned to the arena centre. The listener follows the player every frame, so walking away attenuates the drone and strafing pans it across the stereo field — read straight from the SoA store, with no per-frame allocation.
