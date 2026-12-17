import type { GpuAdapterInfo, GpuAdapterLike, GpuCapabilities } from './types.js'

/**
 * Adapter limit keys copied into {@link GpuCapabilities.limits} — the
 * portable subset of `GPUSupportedLimits`. Keys the adapter does not expose
 * are skipped, so the reader tolerates older and newer implementations.
 */
export const GPU_LIMIT_KEYS: Array<string> = [
  'maxTextureDimension1D',
  'maxTextureDimension2D',
  'maxTextureDimension3D',
  'maxBufferSize',
  'maxStorageBufferBindingSize',
  'maxBindGroups',
  'maxBindingsPerBindGroup',
  'maxDynamicUniformBuffersPerPipelineLayout',
  'maxDynamicStorageBuffersPerPipelineLayout',
  'maxSampledTexturesPerShaderStage',
  'maxSamplersPerShaderStage',
  'maxStorageBuffersPerShaderStage',
  'maxStorageTexturesPerShaderStage',
  'maxUniformBuffersPerShaderStage',
  'maxUniformBufferBindingSize',
  'minUniformBufferOffsetAlignment',
  'minStorageBufferOffsetAlignment',
  'maxVertexBuffers',
  'maxVertexAttributes',
  'maxVertexBufferArrayStride',
  'maxInterStageShaderComponents',
  'maxInterStageShaderVariables',
  'maxColorAttachments',
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupSizeZ',
  'maxComputeWorkgroupsPerDimension',
]

function emptyInfo(): GpuAdapterInfo {
  return { vendor: '', architecture: '', device: '', description: '' }
}

function toInfo(value: unknown): GpuAdapterInfo {
  if (typeof value !== 'object' || value === null) return emptyInfo()
  const record = value as Record<string, unknown>
  return {
    vendor: typeof record.vendor === 'string' ? record.vendor : '',
    architecture: typeof record.architecture === 'string' ? record.architecture : '',
    device: typeof record.device === 'string' ? record.device : '',
    description: typeof record.description === 'string' ? record.description : '',
  }
}

async function resolveInfo(adapter: GpuAdapterLike): Promise<GpuAdapterInfo> {
  // Current spec: a synchronous `adapter.info` property.
  if (adapter.info !== undefined && adapter.info !== null) {
    return toInfo(await adapter.info) // a promise here, resolved then shaped
  }
  // Older spec: `await adapter.requestAdapterInfo()`.
  if (typeof adapter.requestAdapterInfo === 'function') {
    return toInfo(await adapter.requestAdapterInfo())
  }
  return emptyInfo()
}

function readLimits(limits: unknown): Readonly<Record<string, number>> {
  if (typeof limits !== 'object' || limits === null) return {}
  const source = limits as Record<string, unknown>
  const result: Record<string, number> = {}
  for (const key of GPU_LIMIT_KEYS) {
    const value = source[key]
    if (typeof value === 'number') result[key] = value
  }
  return result
}

function readFeatures(features: unknown): Array<string> {
  if (typeof features !== 'object' || features === null) return []
  const set = features as { forEach?: unknown }
  if (typeof set.forEach !== 'function') return []
  // Called on the original receiver: a `Set`'s forEach needs its `this`.
  const receiver = features as { forEach(callback: (value: unknown) => void): void }
  const result: Array<string> = []
  receiver.forEach(value => {
    if (typeof value === 'string') result.push(value)
  })
  return result.sort()
}

/**
 * Read a WebGPU adapter's capabilities: adapter info (vendor, architecture,
 * device, description), the portable limit subset and its feature list.
 *
 * Tolerates both info shapes in the wild — the current synchronous
 * `adapter.info` property and the older `adapter.requestAdapterInfo()` —
 * and accepts duck-typed adapters (tests).
 *
 * @throws TypeError when `adapter` does not look like a GPU adapter.
 */
export async function readGpuCapabilities(adapter: GpuAdapterLike): Promise<GpuCapabilities> {
  if (
    adapter === null ||
    typeof adapter !== 'object' ||
    typeof adapter.requestDevice !== 'function'
  ) {
    throw new TypeError('readGpuCapabilities expects a GPUAdapter')
  }
  const info = await resolveInfo(adapter)
  return {
    backend: 'webgpu',
    info,
    limits: readLimits(adapter.limits),
    features: readFeatures(adapter.features),
  }
}
