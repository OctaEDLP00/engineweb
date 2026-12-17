import { LOSE_CONTEXT } from './const.js'
import { readGpuCapabilities } from './gpuCaps.js'
import type {
  DeviceLost,
  GpuAdapterLike,
  GpuCanvasContextLike,
  GpuDeviceLike,
  NavigatorGpuLike,
  RenderBackend,
  RenderCapabilities,
  RenderDeviceOptions,
  WebglContextLike,
} from './types.js'
import { readWebglCapabilities } from './webglCaps.js'

const DEFAULT_PREFERENCE: Array<RenderBackend> = ['webgpu', 'webgl2', 'webgl']

function defaultNavigatorGpu(): NavigatorGpuLike | undefined {
  if (typeof navigator === 'undefined') return undefined
  const gpu = (navigator as { gpu?: unknown }).gpu
  if (gpu === null || typeof gpu !== 'object') return undefined
  const candidate = gpu as NavigatorGpuLike
  return typeof candidate.requestAdapter === 'function' ? candidate : undefined
}

function defaultGetContext(attrs: WebGLContextAttributes) {
  return (canvas: HTMLCanvasElement, kind: RenderBackend): unknown => {
    if (kind === 'webgpu') {
      // The DOM lib has no 'webgpu' context id — probe it dynamically.
      const probe = canvas.getContext as unknown as (kind: string, attributes?: unknown) => unknown
      return probe.call(canvas, 'webgpu')
    }
    return canvas.getContext(kind as 'webgl2', attrs)
  }
}

function assertPowerPreference(
  value: unknown,
): asserts value is 'default' | 'low-power' | 'high-performance' {
  if (value !== 'default' && value !== 'low-power' && value !== 'high-performance') {
    throw new TypeError("powerPreference must be 'default', 'low-power' or 'high-performance'")
  }
}

/**
 * A acquired graphics device with unified lifecycle handling: capability
 * probing, a single `onLost` channel across WebGPU device loss and WebGL
 * context loss, and deterministic {@link RenderDevice.destroy | destroy}.
 *
 * The raw `GPUDevice`, `GPUCanvasContext` and WebGL context are handed
 * through **unwrapped** — this package manages acquisition, capabilities and
 * loss, it does not wrap the rendering API itself. The WebGPU members are
 * structural views (`GpuDeviceLike`); cast them to the real types in your app
 * (or install `@webgpu/types`).
 *
 * @example
 * ```typescript
 * const device = await RenderDevice.create({ canvas })
 *
 * if (device.kind === 'webgpu') {
 *   device.gpuContext?.configure({
 *     device: device.gpu,
 *     format: device.preferredCanvasFormat,
 *     alphaMode: 'premultiplied',
 *   })
 * }
 *
 * const stop = device.onLost(info => {
 *   // 'unknown' = GPU crash, 'context-lost' = eviction, 'destroyed' = our teardown
 *   showReloadPrompt(info.reason)
 * })
 *
 * // …later
 * stop()
 * device.destroy()
 * ```
 */
export class RenderDevice {
  /** The backend that was actually acquired. */
  readonly kind: RenderBackend
  /** Limits, info and extension/feature lists for the acquired backend. */
  readonly capabilities: RenderCapabilities
  /** Raw WebGPU device (`null` unless `kind === 'webgpu'`). */
  readonly gpu: GpuDeviceLike | null
  /** Raw WebGL context (`null` for WebGPU). */
  readonly gl: WebGL2RenderingContext | WebGLRenderingContext | null
  /** The canvas' WebGPU context for `configure()` (`null` unless WebGPU). */
  readonly gpuContext: GpuCanvasContextLike | null
  /** `navigator.gpu.getPreferredCanvasFormat()` result, or `null`. */
  readonly preferredCanvasFormat: string | null
  /** The canvas this device presents through. */
  readonly canvas: HTMLCanvasElement

  #lost: DeviceLost | null = null
  readonly #lostListeners = new Set<(lost: DeviceLost) => void>()
  readonly #restoredListeners = new Set<() => void>()
  #detach: (() => void) | null = null
  #destroyed = false

  private constructor(init: {
    kind: RenderBackend
    capabilities: RenderCapabilities
    gpu: GpuDeviceLike | null
    gl: WebGL2RenderingContext | WebGLRenderingContext | null
    gpuContext: GpuCanvasContextLike | null
    preferredCanvasFormat: string | null
    canvas: HTMLCanvasElement
  }) {
    this.kind = init.kind
    this.capabilities = init.capabilities
    this.gpu = init.gpu
    this.gl = init.gl
    this.gpuContext = init.gpuContext
    this.preferredCanvasFormat = init.preferredCanvasFormat
    this.canvas = init.canvas
  }

  /**
   * Acquire the first backend from `preference` that works on this canvas.
   *
   * A `null` adapter or a missing context is normal fallback, not an error:
   * WebGPU → WebGL 2 → WebGL until something sticks. The first *thrown*
   * failure is attached as `cause` when every backend is exhausted.
   *
   * The canvas is probed back-to-front for safety: `getContext('webgpu')`
   * only runs after a device is secured, because a successful context binds
   * the canvas and would block the WebGL fallback.
   *
   * @throws TypeError for malformed options.
   * @throws Error when no backend could be acquired.
   */
  static async create(options: RenderDeviceOptions): Promise<RenderDevice> {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('RenderDevice.create expects an options object')
    }
    const { canvas, contextAttributes, forceFallbackAdapter, env } = options

    if (canvas === null || typeof canvas !== 'object') {
      throw new TypeError('options.canvas is required')
    }
    const preference = options.preference ?? DEFAULT_PREFERENCE
    if (!Array.isArray(preference) || preference.length === 0) {
      throw new TypeError('preference must be a non-empty array of backends')
    }
    for (const backend of preference) {
      if (backend !== 'webgpu' && backend !== 'webgl2' && backend !== 'webgl') {
        throw new TypeError(`unknown render backend: ${String(backend)}`)
      }
    }
    const powerPreference = options.powerPreference ?? 'default'
    assertPowerPreference(powerPreference)
    if (forceFallbackAdapter !== undefined && typeof forceFallbackAdapter !== 'boolean') {
      throw new TypeError('forceFallbackAdapter must be a boolean')
    }
    if (
      contextAttributes !== undefined &&
      (contextAttributes === null || typeof contextAttributes !== 'object')
    ) {
      throw new TypeError('contextAttributes must be an object')
    }
    if (env !== undefined && (env === null || typeof env !== 'object')) {
      throw new TypeError('env must be an object')
    }

    const attrs: WebGLContextAttributes = { powerPreference, ...contextAttributes }
    const usesDefaultProbe = env === undefined || env.getContext === undefined
    if (usesDefaultProbe && typeof (canvas as { getContext?: unknown }).getContext !== 'function') {
      throw new TypeError('options.canvas must provide getContext()')
    }
    const getContext = (env?.getContext ?? defaultGetContext(attrs)) as (
      canvas: HTMLCanvasElement,
      kind: RenderBackend,
    ) => unknown
    if (typeof getContext !== 'function') {
      throw new TypeError('env.getContext must be a function')
    }

    let navigatorGpu: NavigatorGpuLike | undefined
    if (env !== undefined && env.navigatorGpu !== undefined) {
      const injected = env.navigatorGpu
      if (
        typeof injected !== 'object' ||
        injected === null ||
        typeof injected.requestAdapter !== 'function'
      ) {
        throw new TypeError('env.navigatorGpu must implement requestAdapter()')
      }
      navigatorGpu = injected
    } else {
      navigatorGpu = defaultNavigatorGpu()
    }

    let firstError: unknown = null
    for (const backend of preference) {
      try {
        if (backend === 'webgpu') {
          if (navigatorGpu === undefined) continue
          const device = await acquireWebgpu(navigatorGpu, {
            powerPreference,
            forceFallbackAdapter: forceFallbackAdapter ?? false,
            getContext: () => getContext(canvas, 'webgpu'),
          })
          if (device === null) continue
          const capabilities = await readGpuCapabilities(device.adapter)
          const format =
            typeof navigatorGpu.getPreferredCanvasFormat === 'function' ?
              navigatorGpu.getPreferredCanvasFormat()
            : null
          const instance = new RenderDevice({
            kind: 'webgpu',
            capabilities,
            gpu: device.gpu,
            gl: null,
            gpuContext: device.context,
            preferredCanvasFormat: typeof format === 'string' ? format : null,
            canvas,
          })
          instance.#attachGpuLoss(device.gpu)
          return instance
        }

        const context = getContext(canvas, backend)
        if (context === null || context === undefined) continue
        if (typeof (context as { getParameter?: unknown }).getParameter !== 'function') {
          throw new TypeError(`getContext('${backend}') did not return a WebGL context`)
        }
        const gl = context as WebGL2RenderingContext | WebGLRenderingContext
        const capabilities = readWebglCapabilities(context as WebglContextLike)
        const instance = new RenderDevice({
          kind: backend,
          capabilities,
          gpu: null,
          gl,
          gpuContext: null,
          preferredCanvasFormat: null,
          canvas,
        })
        instance.#attachWebglLoss(canvas, backend)
        return instance
      } catch (error) {
        firstError ??= error
      }
    }

    const attempted = preference.join(', ')
    throw new Error(
      `no render backend available (tried: ${attempted})`,
      firstError !== null ? { cause: firstError } : undefined,
    )
  }

  /** The loss that ended this device, or `null` while it is healthy. */
  get lost(): DeviceLost | null {
    return this.#lost
  }

  /**
   * Subscribe to device loss — WebGPU's `device.lost`, WebGL's
   * `webglcontextlost` and {@link destroy} all arrive here. A listener
   * registered *after* the loss is called immediately.
   *
   * @returns An idempotent unsubscribe function.
   * @throws TypeError when `listener` is not a function.
   */
  onLost(listener: (lost: DeviceLost) => void): () => void {
    if (typeof listener !== 'function') throw new TypeError('onLost requires a function')
    if (this.#lost !== null) {
      listener(this.#lost)
      return () => {}
    }
    this.#lostListeners.add(listener)
    return () => {
      this.#lostListeners.delete(listener)
    }
  }

  /**
   * Subscribe to WebGL context restoration (`webglcontextrestored`) — the
   * signal to recreate GPU resources. Never fires for WebGPU (its device
   * loss is permanent) or after {@link destroy}.
   *
   * @returns An idempotent unsubscribe function.
   * @throws TypeError when `listener` is not a function.
   */
  onRestored(listener: () => void): () => void {
    if (typeof listener !== 'function') throw new TypeError('onRestored requires a function')
    this.#restoredListeners.add(listener)
    return () => {
      this.#restoredListeners.delete(listener)
    }
  }

  /**
   * Release the device deterministically: destroys the WebGPU device, calls
   * `WEBGL_lose_context.loseContext()` for WebGL, detaches internal listeners
   * and reports `reason: 'destroyed'` through `onLost`. Idempotent.
   *
   * The app's own canvas listeners keep working — only this package's
   * internal ones are removed.
   */
  destroy(): void {
    if (this.#destroyed) return
    this.#destroyed = true
    this.#detach?.()
    this.#detach = null

    if (this.gpu !== null) this.gpu.destroy?.()
    if (this.gl !== null) {
      const lose = this.gl.getExtension(LOSE_CONTEXT) as { loseContext?: () => void } | null
      if (lose !== null && typeof lose.loseContext === 'function') lose.loseContext()
    }

    this.#notifyLost({
      backend: this.kind,
      reason: 'destroyed',
      message: 'render device destroyed',
    })
  }

  #attachGpuLoss(device: GpuDeviceLike): void {
    const report = (info: { reason?: string; message?: string } | undefined): void => {
      this.#notifyLost({
        backend: 'webgpu',
        reason: info?.reason === 'destroyed' ? 'destroyed' : 'unknown',
        message: typeof info?.message === 'string' ? info.message : '',
      })
    }
    // The spec promises `lost` never rejects; the second handler is defense.
    device.lost.then(report, () => report(undefined))
  }

  #attachWebglLoss(canvas: HTMLCanvasElement, backend: RenderBackend): void {
    const onLost = (event: Event): void => {
      // Restoration is only possible when the loss event is preventDefault'ed.
      event.preventDefault()
      const message = (event as WebGLContextEvent).statusMessage
      this.#notifyLost({
        backend,
        reason: 'context-lost',
        message: typeof message === 'string' ? message : '',
      })
    }
    const onRestored = (): void => {
      if (this.#destroyed) return
      for (const listener of [...this.#restoredListeners]) listener()
    }
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    this.#detach = () => {
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
    }
  }

  #notifyLost(info: DeviceLost): void {
    if (this.#lost !== null) return // first loss wins
    this.#lost = info
    // Snapshot: listeners may (un)subscribe during notification, and a
    // listener added mid-notify must not be called twice.
    for (const listener of [...this.#lostListeners]) listener(info)
  }
}

interface WebgpuAcquisition {
  adapter: GpuAdapterLike
  gpu: GpuDeviceLike
  context: GpuCanvasContextLike
}

/**
 * WebGPU acquisition, in canvas-safe order: adapter → device → context.
 * Returns `null` for a normal "not available" (no adapter), throws for
 * broken implementations (the caller records the cause and falls through).
 */
async function acquireWebgpu(
  navigatorGpu: NavigatorGpuLike,
  options: {
    powerPreference: 'default' | 'low-power' | 'high-performance'
    forceFallbackAdapter: boolean
    getContext: () => unknown
  },
): Promise<WebgpuAcquisition | null> {
  const adapter = await navigatorGpu.requestAdapter({
    powerPreference: options.powerPreference,
    forceFallbackAdapter: options.forceFallbackAdapter,
  })
  if (adapter === null || adapter === undefined) return null
  if (typeof adapter.requestDevice !== 'function') {
    throw new TypeError('adapter.requestDevice is not a function')
  }

  const gpu = await adapter.requestDevice()
  if (gpu === null || typeof gpu !== 'object' || typeof gpu.lost?.then !== 'function') {
    throw new TypeError('requestDevice() did not return a device with a lost promise')
  }

  // Only now probe the canvas: a successful getContext('webgpu') binds it,
  // so probing earlier would poison the WebGL fallback.
  const context = options.getContext()
  if (context === null || context === undefined) {
    gpu.destroy?.() // nothing to present through — release immediately
    return null
  }
  if (typeof (context as { configure?: unknown }).configure !== 'function') {
    gpu.destroy?.()
    throw new TypeError("getContext('webgpu') did not return a GPUCanvasContext")
  }

  return { adapter, gpu, context: context as GpuCanvasContextLike }
}
