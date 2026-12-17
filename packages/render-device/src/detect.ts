import type { BackendAvailability, DetectEnv, RenderBackend } from './types.js'

function defaultGpuAvailable(): boolean {
  if (typeof navigator === 'undefined') return false
  const gpu = (navigator as { gpu?: unknown }).gpu
  return gpu !== undefined && gpu !== null
}

/**
 * Feature-detect which graphics backends the current environment offers —
 * without touching a canvas or requesting an adapter.
 *
 * SSR- and Node-safe: every check is guarded, so an environment with no
 * browser APIs reports all-`false` instead of throwing. Pass {@link DetectEnv}
 * to probe a fake environment (tests).
 *
 * Detection means "the API exists", not "a device can be acquired" — a
 * `navigator.gpu` may still return a `null` adapter. For acquisition use
 * {@link RenderDevice.create}, which falls through on failure.
 *
 * @example
 * ```typescript
 * const { webgpu, webgl2 } = detectBackends()
 * const label = webgpu ? 'WebGPU' : webgl2 ? 'WebGL 2' : 'WebGL 1'
 * ```
 */
export function detectBackends(env: DetectEnv = {}): BackendAvailability {
  if (env === null || typeof env !== 'object') {
    throw new TypeError('detectBackends expects an options object')
  }
  const gpu =
    env.navigator !== undefined ?
      env.navigator.gpu !== undefined && env.navigator.gpu !== null
    : defaultGpuAvailable()
  const webgl2 =
    env.webgl2Constructor !== undefined ?
      env.webgl2Constructor !== null
    : typeof WebGL2RenderingContext !== 'undefined'
  const webgl =
    env.webglConstructor !== undefined ?
      env.webglConstructor !== null
    : typeof WebGLRenderingContext !== 'undefined'
  return { webgpu: gpu, webgl2, webgl }
}

/**
 * Whether a single backend passes feature detection in this environment.
 * Unknown backend names return `false`.
 */
export function isBackendAvailable(backend: RenderBackend, env: DetectEnv = {}): boolean {
  const availability = detectBackends(env)
  return availability[backend] ?? false
}
