# `@engineweb/render-device`

Graphics device detection and lifecycle: WebGPU/WebGL capability probing, unified context-loss handling and deterministic teardown.

No dependency on any other package. The acquired `GPUDevice`, `GPUCanvasContext` and WebGL context are handed through **unwrapped** — this package manages acquisition, capabilities and loss, it does not wrap the rendering API itself.

## Features

- **Capability detection without side effects** — `detectBackends()` feature-detects WebGPU and WebGL 1/2 without touching a canvas or requesting an adapter. SSR- and Node-safe: a bare environment reports all-`false` instead of throwing.
- **Ordered acquisition with safe fallback** — `RenderDevice.create()` walks `preference` (default `['webgpu', 'webgl2', 'webgl']`) until something sticks. A `null` adapter or missing context is normal fallback; the canvas is probed back-to-front so a successful `getContext('webgpu')` never poisons the WebGL fallback.
- **One `onLost` channel** — WebGPU's `device.lost`, WebGL's `webglcontextlost` and `destroy()` all arrive at the same listeners, with a unified `DeviceLost` shape (`reason: 'destroyed' | 'unknown' | 'context-lost'`). Subscribers added *after* the loss are called immediately; the first loss wins.
- **`onRestored` for WebGL** — the signal to recreate GPU resources after `webglcontextrestored`. Never fires for WebGPU (its device loss is permanent) or after `destroy()`.
- **Deterministic teardown** — `destroy()` is idempotent: it destroys the WebGPU device, calls `WEBGL_lose_context.loseContext()` for WebGL, detaches only this package's internal listeners and reports `reason: 'destroyed'`.
- **Capability readers** — `readWebglCapabilities()` (limits, extensions, unmasked vendor/renderer via `WEBGL_debug_renderer_info`, viewport dims) and `readGpuCapabilities()` (adapter info, portable limit subset, sorted features; tolerates both `adapter.info` and legacy `requestAdapterInfo()`).
- **Structural WebGPU types** — the DOM lib has no WebGPU types, so `GpuDeviceLike`/`GpuAdapterLike`/`GpuCanvasContextLike` are structural views. Cast them to the real types in your app (or install `@webgpu/types`).
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/render-device
```

## Usage

### Detect what is available

```typescript
import { detectBackends } from '@engineweb/render-device'

const { webgpu, webgl2 } = detectBackends()
const label = webgpu ? 'WebGPU' : webgl2 ? 'WebGL 2' : 'WebGL 1'
```

### Acquire a device

```typescript
import { RenderDevice } from '@engineweb/render-device'

const device = await RenderDevice.create({
  canvas,
  preference: ['webgpu', 'webgl2', 'webgl'],
  powerPreference: 'high-performance',
})

if (device.kind === 'webgpu') {
  device.gpuContext?.configure({
    device: device.gpu,
    format: device.preferredCanvasFormat,
    alphaMode: 'premultiplied',
  })
}

console.log(device.capabilities) // limits, info, extensions/features
```

### Handle loss uniformly

```typescript
const stop = device.onLost(info => {
  // 'unknown' = GPU crash, 'context-lost' = eviction, 'destroyed' = our teardown
  showReloadPrompt(info.reason)
})

if (device.kind !== 'webgpu') {
  device.onRestored(() => recreateGpuResources()) // WebGL only
}

// …later
stop()
device.destroy() // idempotent
```

### Read capabilities directly

```typescript
import { readWebglCapabilities, readGpuCapabilities } from '@engineweb/render-device'

const glCaps = readWebglCapabilities(webglContext)
console.log(glCaps.renderer, glCaps.unmasked, glCaps.maxTextureSize)

const gpuCaps = await readGpuCapabilities(adapter)
console.log(gpuCaps.info.vendor, gpuCaps.limits.maxTextureDimension2D, gpuCaps.features)
```

## API reference

### `detectBackends(env?)` / `isBackendAvailable(backend, env?)`

| Function | Description |
| -------- | ----------- |
| `detectBackends(env?)` | `{ webgpu, webgl2, webgl }` — feature detection with no side effects. Pass `env` to probe a fake environment; defaults read the globals safely. |
| `isBackendAvailable(backend, env?)` | Whether a single backend passes detection. Unknown names return `false`. |

### `RenderDevice.create(options)`

| Option | Description |
| ------ | ----------- |
| `canvas` | The canvas that will present frames. Required. |
| `preference` | Backends to try, in order. Defaults to `['webgpu', 'webgl2', 'webgl']`. |
| `powerPreference` | WebGPU adapter + WebGL context power preference. Defaults to `'default'`. |
| `forceFallbackAdapter` | WebGPU only: allow a software adapter. Defaults to `false`. |
| `contextAttributes` | WebGL only: extra context attributes merged over `powerPreference`. |
| `env` | Test injection points (`navigatorGpu`, `getContext`) — no browser needed. |

| Member | Description |
| ------ | ----------- |
| `kind` | The backend that was actually acquired. |
| `capabilities` | `GpuCapabilities` or `WebGLCapabilities` for the acquired backend. |
| `gpu` / `gl` / `gpuContext` | Raw handles (`null` where not applicable). Pass-through, unwrapped. |
| `preferredCanvasFormat` | `navigator.gpu.getPreferredCanvasFormat()`, or `null`. |
| `canvas` | The canvas this device presents through. |
| `lost` | The `DeviceLost` that ended the device, or `null` while healthy. |
| `onLost(listener)` | Subscribe to device loss; late subscribers are called immediately. Returns an idempotent unsubscribe. |
| `onRestored(listener)` | Subscribe to WebGL context restoration. Returns an idempotent unsubscribe. |
| `destroy()` | Deterministic, idempotent teardown; reports `reason: 'destroyed'`. |

### Capability readers

```typescript
readWebglCapabilities(ctx): WebGLCapabilities // throws TypeError on a non-context
readGpuCapabilities(adapter): Promise<GpuCapabilities> // throws TypeError on a non-adapter
GPU_LIMIT_KEYS: Array<string> // the portable limit subset copied into capabilities.limits
```

### Constants

```typescript
type RenderBackend = 'webgpu' | 'webgl2' | 'webgl'
interface DeviceLost { backend: RenderBackend; reason: 'destroyed' | 'unknown' | 'context-lost'; message: string }
```

GL enum values used by the reader (`GL_VENDOR`, `GL_VERSION`, `GL_MAX_TEXTURE_SIZE`, `LOSE_CONTEXT`, `DEBUG_RENDERER_INFO`, …) are exported too.

## Notes

- **Detection ≠ acquisition.** `detectBackends()` means "the API exists"; `RenderDevice.create()` means "a device works here". A `navigator.gpu` can still yield a `null` adapter — `create` falls through instead of failing.
- **The canvas is probed last, on purpose.** `getContext('webgpu')` only runs after an adapter and device are secured, because a successful probe binds the canvas and would block the WebGL fallback. Likewise a WebGPU device whose context never appears is destroyed immediately instead of leaking.
- **All failures are collected.** When every backend is exhausted, `create` throws an `Error` naming the attempted backends with the first *thrown* failure as `cause` (absent when everything merely reported unavailable).
- **The first loss wins.** `destroy()` after a context loss keeps the original `context-lost` info; a late `onLost` subscriber always receives exactly one `DeviceLost`.
- **`destroy()` only detaches this package's listeners.** Your own canvas listeners keep working; only the internal `webglcontextlost`/`webglcontextrestored` pair is removed.
- **WebGPU loss is permanent, WebGL loss may restore.** Use `onRestored` to recreate WebGL resources; for WebGPU, re-run `RenderDevice.create()` after a loss.
- **WebGPU types are structural.** `gpu`, `gpuContext` and the adapter/device interfaces mirror the spec without depending on `@webgpu/types` — cast at the boundary or add the types package to your app.
