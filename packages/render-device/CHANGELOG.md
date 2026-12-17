# @engineweb/render-device

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/render-device`: graphics device detection and lifecycle. `detectBackends()`/`isBackendAvailable()` feature-detect WebGPU and WebGL 1/2 side-effect-free and SSR/Node-safe; `RenderDevice.create()` acquires the first working backend from an ordered `preference` (default WebGPU → WebGL 2 → WebGL) with canvas-safe probing (the `webgpu` context is requested only after adapter + device are secured) and falls through on `null` adapters/contexts, throwing an error naming the attempted backends with the first failure as `cause`. Unified loss handling via `onLost` (WebGPU `device.lost`, WebGL `webglcontextlost` and `destroy()` share one channel; late subscribers fire immediately; first loss wins) plus `onRestored` for WebGL and an idempotent `destroy()` that tears down deterministically. Capability readers `readWebglCapabilities()` (limits, extensions, unmasked vendor/renderer, viewport dims) and `readGpuCapabilities()` (adapter info, portable limit subset, sorted features, both `adapter.info` and legacy `requestAdapterInfo()`), with structural WebGPU types so no extra type package is required.

## 0.0.1

Initial release.
