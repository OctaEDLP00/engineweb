/**
 * Graphics backends this package can detect, acquire and manage.
 *
 * `webgpu` is preferred where available, then `webgl2`, then `webgl`.
 */
export type RenderBackend = 'webgpu' | 'webgl2' | 'webgl'

/** Which backends the current environment could support (feature detection). */
export interface BackendAvailability {
  webgpu: boolean
  webgl2: boolean
  webgl: boolean
}

/**
 * Inputs for {@link detectBackends}. Every field is optional; omitted ones
 * are read from the globals (safely — `undefined` when absent, so SSR and
 * Node return all-`false`).
 */
export interface DetectEnv {
  /** Object whose `gpu` property marks WebGPU support (usually `navigator`). */
  navigator?: { gpu?: unknown }
  /** Constructor marking WebGL 2 support (usually `WebGL2RenderingContext`). */
  webgl2Constructor?: unknown
  /** Constructor marking WebGL 1 support (usually `WebGLRenderingContext`). */
  webglConstructor?: unknown
}

/** Adapter/device information reported by WebGPU. Empty strings when absent. */
export interface GpuAdapterInfo {
  vendor: string
  architecture: string
  device: string
  description: string
}

/** Capabilities reported by a WebGPU adapter. */
export interface GpuCapabilities {
  backend: 'webgpu'
  info: GpuAdapterInfo
  /**
   * Adapter limits keyed by the spec names (`maxTextureDimension2D`,
   * `maxBufferSize`, `maxBindGroups`, `maxColorAttachments`, …). Only the
   * keys present on the adapter are included.
   */
  limits: Readonly<Record<string, number>>
  /** Enabled adapter features, sorted (e.g. `'timestamp-query'`). */
  features: Array<string>
}

/** Capabilities read back from a WebGL context. */
export interface WebGLCapabilities {
  /** Derived from the `VERSION` string — `"WebGL 2.0…"` selects `webgl2`. */
  backend: 'webgl2' | 'webgl'
  version: string
  /** Renderer vendor — unmasked via `WEBGL_debug_renderer_info` when present. */
  vendor: string
  /** Renderer string — unmasked via `WEBGL_debug_renderer_info` when present. */
  renderer: string
  /** Whether `WEBGL_debug_rendererInfo` provided the vendor/renderer strings. */
  unmasked: boolean
  shadingLanguageVersion: string
  maxTextureSize: number
  maxCubeMapTextureSize: number
  maxRenderbufferSize: number
  /** `[width, height]` from `MAX_VIEWPORT_DIMS`. */
  maxViewportDims: readonly [number, number]
  maxVertexAttribs: number
  maxTextureImageUnits: number
  maxVertexTextureImageUnits: number
  maxCombinedTextureImageUnits: number
  /** Every supported extension, sorted. */
  extensions: Array<string>
  /** Context attributes the context was created with. */
  attributes: WebGLContextAttributes
}

/** Discriminated union of {@link GpuCapabilities} and {@link WebGLCapabilities}. */
export type RenderCapabilities = GpuCapabilities | WebGLCapabilities

/** Minimal structural view of a WebGL context — the real context fits it. */
export interface WebglContextLike {
  getParameter(pname: number): unknown
  getExtension(name: string): unknown
  getSupportedExtensions(): Array<string> | null
  getContextAttributes?(): WebGLContextAttributes | null
}

/** Why a render device (or its context) went away. */
export interface DeviceLost {
  backend: RenderBackend
  /**
   * `'destroyed'` — {@link RenderDevice.destroy} released it;
   * `'unknown'` — the GPU process crashed (WebGPU);
   * `'context-lost'` — the browser evicted the WebGL context.
   */
  reason: 'destroyed' | 'unknown' | 'context-lost'
  message: string
}

/** Structural view of `GPUAdapterInfo` (the DOM lib has no WebGPU types). */
export interface GpuAdapterInfoLike {
  vendor?: string
  architecture?: string
  device?: string
  description?: string
}

/** Structural view of `GPUAdapter` — pass-through, no wrapping. */
export interface GpuAdapterLike {
  info?: GpuAdapterInfoLike | Promise<GpuAdapterInfoLike>
  requestAdapterInfo?(): Promise<GpuAdapterInfoLike>
  limits?: unknown
  features?: { forEach(callback: (value: string) => void): void }
  requestDevice(options?: unknown): Promise<GpuDeviceLike>
}

/** Structural view of `GPUDevice` — pass-through, no wrapping. */
export interface GpuDeviceLike {
  lost: Promise<{ reason?: string; message?: string }>
  destroy?(): void
}

/** Structural view of the canvas' `GPUCanvasContext`. */
export interface GpuCanvasContextLike {
  configure(options: unknown): void
}

/** The `navigator.gpu` object. */
export interface NavigatorGpuLike {
  requestAdapter(options?: {
    powerPreference?: PowerPreference
    forceFallbackAdapter?: boolean
  }): Promise<GpuAdapterLike | null>
  getPreferredCanvasFormat?(): string
}

export type PowerPreference = 'default' | 'low-power' | 'high-performance'

/**
 * Injection points for {@link RenderDevice.create} — pass them in tests to
 * simulate adapters, devices and contexts without a browser.
 */
export interface RenderDeviceEnv {
  /** Overrides `navigator.gpu`. */
  navigatorGpu?: NavigatorGpuLike
  /** Overrides `canvas.getContext(kind)` — return `null` to report "unsupported". */
  getContext?: (canvas: HTMLCanvasElement, kind: RenderBackend) => unknown
}

export interface RenderDeviceOptions {
  /** The canvas that will present frames. Probed according to `preference`. */
  canvas: HTMLCanvasElement
  /**
   * Backends to try, in order. Defaults to `['webgpu', 'webgl2', 'webgl']`.
   * The first one that can be acquired wins.
   */
  preference?: Array<RenderBackend>
  /** WebGPU adapter + WebGL context power preference. Defaults to `'default'`. */
  powerPreference?: PowerPreference
  /** WebGPU only: allow a software (fallback) adapter. Defaults to `false`. */
  forceFallbackAdapter?: boolean
  /** WebGL only: extra context attributes merged over `powerPreference`. */
  contextAttributes?: WebGLContextAttributes
  /** Test injection points — see {@link RenderDeviceEnv}. */
  env?: RenderDeviceEnv
}
