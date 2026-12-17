import { describe, expect, it, vi } from 'vitest'
import {
  DEBUG_RENDERER_INFO,
  GL_MAX_TEXTURE_SIZE,
  GL_MAX_VIEWPORT_DIMS,
  GL_RENDERER,
  GL_VENDOR,
  GL_VERSION,
  LOSE_CONTEXT,
} from './const.js'
import { detectBackends, isBackendAvailable } from './detect.js'
import { GPU_LIMIT_KEYS, readGpuCapabilities } from './gpuCaps.js'
import { RenderDevice } from './RenderDevice.js'
import { readWebglCapabilities } from './webglCaps.js'
import type { DeviceLost, GpuAdapterLike, GpuDeviceLike, NavigatorGpuLike } from './types.js'

type Listener = (event: Event) => void

class FakeCanvas {
  readonly listeners = new Map<string, Set<Listener>>()
  readonly contextCalls: Array<{ kind: string; attrs: unknown }> = []
  getContextImpl: ((kind: string, attrs?: unknown) => unknown) | null = null

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener)
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }

  emit(type: string, event: Event): void {
    const set = this.listeners.get(type)
    if (!set) return
    for (const listener of [...set]) listener(event)
  }

  getContext(kind: string, attrs?: unknown): unknown {
    this.contextCalls.push({ kind, attrs })
    return this.getContextImpl === null ? null : this.getContextImpl(kind, attrs)
  }

  asCanvas(): HTMLCanvasElement {
    return this as unknown as HTMLCanvasElement
  }
}

class FakeGl {
  readonly params = new Map<number, unknown>()
  readonly extensions = new Map<string, unknown>()
  supported: Array<string> | null = []
  attributes: WebGLContextAttributes | null = { alpha: true }
  loseContextCalls = 0

  constructor() {
    this.extensions.set(LOSE_CONTEXT, {
      loseContext: (): void => {
        this.loseContextCalls += 1
      },
    })
  }

  getParameter(pname: number): unknown {
    return this.params.get(pname) ?? null
  }

  getExtension(name: string): unknown {
    return this.extensions.get(name) ?? null
  }

  getSupportedExtensions(): Array<string> | null {
    return this.supported
  }

  getContextAttributes(): WebGLContextAttributes | null {
    return this.attributes
  }

  asGl(): WebGL2RenderingContext {
    return this as unknown as WebGL2RenderingContext
  }
}

interface GpuRig {
  navigatorGpu: NavigatorGpuLike
  adapter: GpuAdapterLike
  device: GpuDeviceLike & { destroyCalls: number }
  adapterOptions: Array<Record<string, unknown>>
  settleLost: (info: { reason?: string; message?: string }) => void
}

function makeGpuRig(adapterResult?: GpuAdapterLike | null, log?: Array<string>): GpuRig {
  let settle!: (info: { reason?: string; message?: string }) => void
  const lost = new Promise<{ reason?: string; message?: string }>(resolve => {
    settle = resolve
  })
  const device: GpuDeviceLike & { destroyCalls: number } = {
    lost,
    destroyCalls: 0,
    destroy(): void {
      this.destroyCalls += 1
    },
  }
  const adapter: GpuAdapterLike = {
    info: { vendor: 'Acme', architecture: 'rdna3', device: 'GPU-1', description: 'test gpu' },
    limits: { maxTextureDimension2D: 8192, maxBindGroups: 4, bogusLimit: 99 },
    features: new Set<string>(['timestamp-query', 'float32-filterable']),
    requestDevice: async () => {
      log?.push('requestDevice')
      return device
    },
  }
  const adapterOptions: Array<Record<string, unknown>> = []
  const navigatorGpu: NavigatorGpuLike = {
    requestAdapter: async options => {
      log?.push('requestAdapter')
      adapterOptions.push(options ?? {})
      return adapterResult !== undefined ? adapterResult : adapter
    },
    getPreferredCanvasFormat: () => 'bgra8unorm',
  }
  return { navigatorGpu, adapter, device, adapterOptions, settleLost: settle }
}

async function createWebgl2(): Promise<{
  canvas: FakeCanvas
  gl: FakeGl
  device: RenderDevice
}> {
  const canvas = new FakeCanvas()
  const gl = new FakeGl()
  gl.params.set(GL_VERSION, 'WebGL 2.0 (OpenGL ES 3.0 Chromium)')
  canvas.getContextImpl = kind => (kind === 'webgl2' ? gl : null)
  const device = await RenderDevice.create({
    canvas: canvas.asCanvas(),
    preference: ['webgl2'],
  })
  return { canvas, gl, device }
}

function contextLostEvent(statusMessage: string, preventDefault: () => void = () => {}): Event {
  return {
    type: 'webglcontextlost',
    statusMessage,
    preventDefault,
  } as unknown as Event
}

describe('detectBackends', () => {
  it('reports an environment with no graphics APIs as all-false', () => {
    expect(detectBackends()).toEqual({ webgpu: false, webgl2: false, webgl: false })
  })

  it('detects WebGPU through the navigator.gpu property', () => {
    expect(detectBackends({ navigator: {} }).webgpu).toBe(false)
    expect(detectBackends({ navigator: { gpu: null } }).webgpu).toBe(false)
    expect(detectBackends({ navigator: { gpu: {} } }).webgpu).toBe(true)
  })

  it('detects WebGL through its constructors', () => {
    expect(detectBackends({ webgl2Constructor: class {} }).webgl2).toBe(true)
    expect(detectBackends({ webgl2Constructor: null }).webgl2).toBe(false)
    expect(detectBackends({ webglConstructor: class {} }).webgl).toBe(true)
    expect(detectBackends({ webglConstructor: null }).webgl).toBe(false)
    // Omitted keys fall back to the globals (absent under Node).
    expect(detectBackends({}).webgl2).toBe(false)
  })

  it('answers per-backend queries and rejects unknown names', () => {
    const env = { navigator: { gpu: {} }, webgl2Constructor: class {} }
    expect(isBackendAvailable('webgpu', env)).toBe(true)
    expect(isBackendAvailable('webgl2', env)).toBe(true)
    expect(isBackendAvailable('webgl', env)).toBe(false)
    expect(isBackendAvailable('metal' as never, env)).toBe(false)
  })

  it('rejects non-object environments', () => {
    expect(() => detectBackends(null as never)).toThrow(TypeError)
    expect(() => detectBackends(42 as never)).toThrow(TypeError)
  })
})

describe('readWebglCapabilities', () => {
  it('reads limits, strings, extensions and viewport dims from a WebGL 2 context', () => {
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0 (OpenGL ES 3.0 Chromium)')
    gl.params.set(GL_VENDOR, 'Google Inc.')
    gl.params.set(GL_RENDERER, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader))')
    gl.params.set(GL_MAX_TEXTURE_SIZE, 8192)
    gl.params.set(GL_MAX_VIEWPORT_DIMS, new Int32Array([16384, 16384]))
    gl.supported = ['b_ext', 'a_ext']

    const caps = readWebglCapabilities(gl)

    expect(caps.backend).toBe('webgl2')
    expect(caps.version).toBe('WebGL 2.0 (OpenGL ES 3.0 Chromium)')
    expect(caps.vendor).toBe('Google Inc.')
    expect(caps.renderer).toBe('ANGLE (Google, Vulkan 1.3.0 (SwiftShader))')
    expect(caps.unmasked).toBe(false) // no debug extension registered
    expect(caps.maxTextureSize).toBe(8192)
    expect(caps.maxViewportDims).toEqual([16384, 16384])
    expect(caps.extensions).toEqual(['a_ext', 'b_ext'])
    expect(caps.attributes).toEqual({ alpha: true })
  })

  it('unmasks vendor and renderer through WEBGL_debug_renderer_info', () => {
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0')
    gl.params.set(GL_VENDOR, 'Masked Vendor')
    gl.params.set(GL_RENDERER, 'Masked Renderer')
    gl.extensions.set(DEBUG_RENDERER_INFO, {
      UNMASKED_VENDOR_WEBGL: 0x9245,
      UNMASKED_RENDERER_WEBGL: 0x9246,
    })
    gl.params.set(0x9245, 'AMD')
    gl.params.set(0x9246, 'Radeon RX 7900 XTX')

    const caps = readWebglCapabilities(gl)

    expect(caps.vendor).toBe('AMD')
    expect(caps.renderer).toBe('Radeon RX 7900 XTX')
    expect(caps.unmasked).toBe(true)
  })

  it('keeps the masked strings when the debug extension reports nothing', () => {
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0')
    gl.params.set(GL_VENDOR, 'Masked Vendor')
    gl.params.set(GL_RENDERER, 'Masked Renderer')
    gl.extensions.set(DEBUG_RENDERER_INFO, {
      UNMASKED_VENDOR_WEBGL: 0x9245,
      UNMASKED_RENDERER_WEBGL: 0x9246,
    })
    gl.params.set(0x9245, '')
    gl.params.set(0x9246, '')

    const caps = readWebglCapabilities(gl)

    expect(caps.vendor).toBe('Masked Vendor')
    expect(caps.renderer).toBe('Masked Renderer')
    expect(caps.unmasked).toBe(false)
  })

  it('classifies WebGL 1 contexts from the VERSION string', () => {
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 1.0 (OpenGL ES 2.0 Chromium)')

    expect(readWebglCapabilities(gl).backend).toBe('webgl')
  })

  it('tolerates absent parameters, null extension lists and null attributes', () => {
    const gl = new FakeGl()
    gl.supported = null
    gl.attributes = null

    const caps = readWebglCapabilities(gl)

    expect(caps.version).toBe('')
    expect(caps.maxTextureSize).toBe(0)
    expect(caps.maxViewportDims).toEqual([0, 0])
    expect(caps.extensions).toEqual([])
    expect(caps.attributes).toEqual({})
  })

  it('rejects objects that are not WebGL contexts', () => {
    expect(() => readWebglCapabilities(null as never)).toThrow(TypeError)
    expect(() => readWebglCapabilities({} as never)).toThrow(TypeError)
    expect(() => readWebglCapabilities({ getParameter: () => '' } as never)).toThrow(TypeError)
  })
})

describe('readGpuCapabilities', () => {
  it('reads sync adapter info, filtered limits and sorted features', async () => {
    const rig = makeGpuRig()
    const caps = await readGpuCapabilities(rig.adapter)

    expect(caps.backend).toBe('webgpu')
    expect(caps.info).toEqual({
      vendor: 'Acme',
      architecture: 'rdna3',
      device: 'GPU-1',
      description: 'test gpu',
    })
    expect(caps.limits).toEqual({ maxTextureDimension2D: 8192, maxBindGroups: 4 })
    expect(caps.features).toEqual(['float32-filterable', 'timestamp-query'])
    // The portable subset is documented and stable.
    expect(GPU_LIMIT_KEYS).toContain('maxBufferSize')
    expect(Object.keys(caps.limits)).not.toContain('bogusLimit')
  })

  it('falls back to the legacy requestAdapterInfo() shape', async () => {
    const rig = makeGpuRig()
    const legacy: GpuAdapterLike = {
      ...rig.adapter,
      info: undefined,
      requestAdapterInfo: async () => ({ vendor: 'OldSpec' }),
    }

    const caps = await readGpuCapabilities(legacy)

    expect(caps.info.vendor).toBe('OldSpec')
    expect(caps.info.device).toBe('')
  })

  it('awaits a promise-valued adapter.info', async () => {
    const rig = makeGpuRig()
    const promised: GpuAdapterLike = {
      ...rig.adapter,
      info: Promise.resolve({ vendor: 'Promised' }),
    }

    const caps = await readGpuCapabilities(promised)

    expect(caps.info.vendor).toBe('Promised')
  })

  it('returns empty info and empty feature lists when absent', async () => {
    const bare: GpuAdapterLike = { requestDevice: async () => ({ lost: Promise.resolve({}) }) }

    const caps = await readGpuCapabilities(bare)

    expect(caps.info).toEqual({ vendor: '', architecture: '', device: '', description: '' })
    expect(caps.limits).toEqual({})
    expect(caps.features).toEqual([])
  })

  it('ignores feature sets without forEach and non-object limits', async () => {
    const weird: GpuAdapterLike = {
      requestDevice: async () => ({ lost: Promise.resolve({}) }),
      limits: 'not-an-object',
      features: { size: 2 },
    } as never

    const caps = await readGpuCapabilities(weird)

    expect(caps.limits).toEqual({})
    expect(caps.features).toEqual([])
  })

  it('rejects objects that are not GPU adapters', async () => {
    await expect(readGpuCapabilities(null as never)).rejects.toThrow(TypeError)
    await expect(readGpuCapabilities({} as never)).rejects.toThrow(TypeError)
    await expect(readGpuCapabilities({ requestDevice: 5 } as never)).rejects.toThrow(TypeError)
  })
})

describe('RenderDevice.create', () => {
  it('prefers WebGPU when an adapter and context are available', async () => {
    const rig = makeGpuRig()
    const canvas = new FakeCanvas()
    const gpuContext = { configure: (): void => {} }
    canvas.getContextImpl = kind => (kind === 'webgpu' ? gpuContext : null)

    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      env: { navigatorGpu: rig.navigatorGpu },
      powerPreference: 'high-performance',
      forceFallbackAdapter: true,
    })

    expect(device.kind).toBe('webgpu')
    expect(device.gpu).toBe(rig.device)
    expect(device.gpuContext).toBe(gpuContext)
    expect(device.gl).toBeNull()
    expect(device.preferredCanvasFormat).toBe('bgra8unorm')
    expect(device.canvas).toBe(canvas.asCanvas())
    expect(device.capabilities.backend).toBe('webgpu')
    if (device.capabilities.backend === 'webgpu') {
      expect(device.capabilities.info.vendor).toBe('Acme')
      expect(device.capabilities.limits.maxTextureDimension2D).toBe(8192)
    }
    expect(rig.adapterOptions).toEqual([
      { powerPreference: 'high-performance', forceFallbackAdapter: true },
    ])
    expect(canvas.contextCalls.map(call => call.kind)).toEqual(['webgpu'])
  })

  it('probes the canvas only after the adapter and device are secured', async () => {
    const log: Array<string> = []
    const rig = makeGpuRig(undefined, log)
    const canvas = new FakeCanvas()
    canvas.getContextImpl = kind => {
      log.push(`getContext:${kind}`)
      return kind === 'webgpu' ? { configure: (): void => {} } : null
    }

    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      env: { navigatorGpu: rig.navigatorGpu },
    })

    expect(device.kind).toBe('webgpu')
    expect(log).toEqual(['requestAdapter', 'requestDevice', 'getContext:webgpu'])
  })

  it('falls back to WebGL 2 when the adapter is unavailable, without probing webgpu', async () => {
    const log: Array<string> = []
    const rig = makeGpuRig(null, log)
    const canvas = new FakeCanvas()
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0')
    canvas.getContextImpl = kind => {
      log.push(`getContext:${kind}`)
      return kind === 'webgl2' ? gl : null
    }

    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      env: { navigatorGpu: rig.navigatorGpu },
    })

    expect(device.kind).toBe('webgl2')
    expect(log).toEqual(['requestAdapter', 'getContext:webgl2'])
    expect(rig.device.destroyCalls).toBe(0)
  })

  it('skips WebGPU entirely when the environment has no navigator.gpu', async () => {
    const canvas = new FakeCanvas()
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0')
    canvas.getContextImpl = kind => (kind === 'webgl2' ? gl : null)

    const device = await RenderDevice.create({ canvas: canvas.asCanvas() })

    expect(device.kind).toBe('webgl2')
    expect(canvas.contextCalls.map(call => call.kind)).toEqual(['webgl2'])
  })

  it('walks the preference list down to WebGL 1', async () => {
    const canvas = new FakeCanvas()
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 1.0')
    canvas.getContextImpl = kind =>
      kind === 'webgl2' ? null
      : kind === 'webgl' ? gl
      : null

    const device = await RenderDevice.create({ canvas: canvas.asCanvas() })

    expect(device.kind).toBe('webgl')
    expect(device.capabilities.backend).toBe('webgl')
    expect(canvas.contextCalls.map(call => call.kind)).toEqual(['webgl2', 'webgl'])
  })

  it('honours an explicit preference order and never touches the others', async () => {
    const log: Array<string> = []
    const rig = makeGpuRig(undefined, log)
    const canvas = new FakeCanvas()
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 1.0')
    canvas.getContextImpl = kind => {
      log.push(`getContext:${kind}`)
      return kind === 'webgl' ? gl : null
    }

    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      preference: ['webgl'],
      env: { navigatorGpu: rig.navigatorGpu },
    })

    expect(device.kind).toBe('webgl')
    expect(log).toEqual(['getContext:webgl'])
  })

  it('releases a WebGPU device when the canvas refuses the context', async () => {
    const rig = makeGpuRig()
    const canvas = new FakeCanvas()
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0')
    canvas.getContextImpl = kind => (kind === 'webgl2' ? gl : null)

    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      env: { navigatorGpu: rig.navigatorGpu },
    })

    expect(device.kind).toBe('webgl2') // fell through
    expect(rig.device.destroyCalls).toBe(1) // …and released the orphan device
  })

  it('throws with the attempted backends when every backend fails', async () => {
    const canvas = new FakeCanvas()
    canvas.getContextImpl = () => ({}) // no getParameter → broken context

    const error = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      preference: ['webgl'],
    }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('tried: webgl')
    expect((error as Error).cause).toBeInstanceOf(TypeError)
  })

  it('throws without a cause when every backend reports unavailable', async () => {
    const canvas = new FakeCanvas()
    canvas.getContextImpl = () => null

    const error = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      preference: ['webgl2'],
    }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).cause).toBeUndefined()
  })

  it('merges powerPreference and contextAttributes into WebGL context creation', async () => {
    const canvas = new FakeCanvas()
    const gl = new FakeGl()
    gl.params.set(GL_VERSION, 'WebGL 2.0')
    canvas.getContextImpl = () => gl

    await RenderDevice.create({
      canvas: canvas.asCanvas(),
      preference: ['webgl2'],
      powerPreference: 'high-performance',
      contextAttributes: { alpha: false, depth: false },
    })

    expect(canvas.contextCalls).toEqual([
      {
        kind: 'webgl2',
        attrs: { powerPreference: 'high-performance', alpha: false, depth: false },
      },
    ])
  })

  it('accepts an injected getContext without a canvas.getContext method', async () => {
    const rig = makeGpuRig()
    const gpuContext = { configure: (): void => {} }

    const device = await RenderDevice.create({
      canvas: {} as HTMLCanvasElement,
      env: {
        navigatorGpu: rig.navigatorGpu,
        getContext: (canvas, kind) => (kind === 'webgpu' ? gpuContext : null),
      },
    })

    expect(device.kind).toBe('webgpu')
    expect(device.gpuContext).toBe(gpuContext)
  })

  it('rejects malformed options', async () => {
    const canvas = new FakeCanvas()

    await expect(RenderDevice.create(null as never)).rejects.toThrow(TypeError)
    await expect(RenderDevice.create({} as never)).rejects.toThrow('options.canvas is required')
    await expect(RenderDevice.create({ canvas: null as never })).rejects.toThrow(
      'options.canvas is required',
    )
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), preference: [] }),
    ).rejects.toThrow('non-empty')
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), preference: ['vulkan' as never] }),
    ).rejects.toThrow('unknown render backend')
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), powerPreference: 'ultra' as never }),
    ).rejects.toThrow(TypeError)
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), forceFallbackAdapter: 'yes' as never }),
    ).rejects.toThrow(TypeError)
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), contextAttributes: 5 as never }),
    ).rejects.toThrow(TypeError)
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), env: 'x' as never }),
    ).rejects.toThrow(TypeError)
    await expect(RenderDevice.create({ canvas: {} as HTMLCanvasElement })).rejects.toThrow(
      'must provide getContext',
    )
  })

  it('rejects broken env injection points', async () => {
    const canvas = new FakeCanvas()

    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), env: { navigatorGpu: {} as never } }),
    ).rejects.toThrow('requestAdapter')
    await expect(
      RenderDevice.create({ canvas: canvas.asCanvas(), env: { getContext: 5 as never } }),
    ).rejects.toThrow('env.getContext must be a function')
  })
})

describe('RenderDevice loss and lifecycle', () => {
  it('reports WebGL context loss and calls preventDefault for restoration', async () => {
    const { canvas, device } = await createWebgl2()
    const seen: Array<DeviceLost> = []
    device.onLost(info => seen.push(info))

    const preventDefault = vi.fn()
    const event = contextLostEvent('out of memory', preventDefault)
    canvas.emit('webglcontextlost', event)

    expect(seen).toEqual([{ backend: 'webgl2', reason: 'context-lost', message: 'out of memory' }])
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(device.lost?.reason).toBe('context-lost')
  })

  it('calls subscribers added after the loss immediately and unsubscribes cleanly', async () => {
    const { canvas, device } = await createWebgl2()
    canvas.emit('webglcontextlost', contextLostEvent('evicted'))

    const late: Array<DeviceLost> = []
    const stopLate = device.onLost(info => late.push(info))
    expect(late).toEqual([{ backend: 'webgl2', reason: 'context-lost', message: 'evicted' }])
    stopLate()

    const seen: Array<DeviceLost> = []
    const stop = device.onLost(info => seen.push(info))
    expect(seen).toHaveLength(1) // called immediately: the device is already lost
    stop()
    stop() // idempotent
    canvas.emit('webglcontextlost', contextLostEvent('again'))
    expect(seen).toHaveLength(1)
  })

  it('fires onRestored only while alive and until unsubscribed', async () => {
    const { canvas, device } = await createWebgl2()
    const restored = vi.fn()
    const stop = device.onRestored(restored)

    canvas.emit('webglcontextrestored', { type: 'webglcontextrestored' } as unknown as Event)
    expect(restored).toHaveBeenCalledTimes(1)

    stop()
    canvas.emit('webglcontextrestored', { type: 'webglcontextrestored' } as unknown as Event)
    expect(restored).toHaveBeenCalledTimes(1)
  })

  it('destroys deterministically and only once', async () => {
    const { canvas, gl, device } = await createWebgl2()
    const seen: Array<DeviceLost> = []
    device.onLost(info => seen.push(info))
    expect(canvas.listenerCount('webglcontextlost')).toBe(1)

    device.destroy()

    expect(gl.loseContextCalls).toBe(1)
    expect(seen).toEqual([
      { backend: 'webgl2', reason: 'destroyed', message: 'render device destroyed' },
    ])
    expect(canvas.listenerCount('webglcontextlost')).toBe(0)
    expect(canvas.listenerCount('webglcontextrestored')).toBe(0)

    device.destroy() // idempotent
    expect(gl.loseContextCalls).toBe(1)
    expect(seen).toHaveLength(1)
    expect(device.lost?.reason).toBe('destroyed')
  })

  it('keeps the first loss when destroy runs after a context loss', async () => {
    const { canvas, device } = await createWebgl2()
    const seen: Array<DeviceLost> = []
    device.onLost(info => seen.push(info))

    canvas.emit('webglcontextlost', contextLostEvent('evicted'))
    device.destroy()

    expect(seen).toHaveLength(1)
    expect(device.lost?.reason).toBe('context-lost')
    expect(device.lost?.message).toBe('evicted')
  })

  it('never fires onRestored after destroy', async () => {
    const { canvas, device } = await createWebgl2()
    const restored = vi.fn()
    device.onRestored(restored)

    device.destroy()
    canvas.emit('webglcontextrestored', { type: 'webglcontextrestored' } as unknown as Event)

    expect(restored).not.toHaveBeenCalled()
  })

  it('reports WebGPU device loss through the same channel', async () => {
    const rig = makeGpuRig()
    const canvas = new FakeCanvas()
    canvas.getContextImpl = kind => (kind === 'webgpu' ? { configure: (): void => {} } : null)
    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      env: { navigatorGpu: rig.navigatorGpu },
    })
    const seen: Array<DeviceLost> = []
    device.onLost(info => seen.push(info))

    rig.settleLost({ reason: 'unknown', message: 'GPU process crashed' })
    await rig.device.lost

    expect(seen).toEqual([{ backend: 'webgpu', reason: 'unknown', message: 'GPU process crashed' }])
    expect(device.lost?.backend).toBe('webgpu')
  })

  it('maps a destroyed WebGPU device and tears down exactly once', async () => {
    const rig = makeGpuRig()
    const canvas = new FakeCanvas()
    canvas.getContextImpl = kind => (kind === 'webgpu' ? { configure: (): void => {} } : null)
    const device = await RenderDevice.create({
      canvas: canvas.asCanvas(),
      env: { navigatorGpu: rig.navigatorGpu },
    })
    const seen: Array<DeviceLost> = []
    device.onLost(info => seen.push(info))

    device.destroy()
    expect(rig.device.destroyCalls).toBe(1)
    expect(seen).toEqual([
      { backend: 'webgpu', reason: 'destroyed', message: 'render device destroyed' },
    ])

    device.destroy()
    expect(rig.device.destroyCalls).toBe(1)
    expect(seen).toHaveLength(1)
  })

  it('rejects non-function listeners', async () => {
    const { device } = await createWebgl2()

    expect(() => device.onLost(null as never)).toThrow(TypeError)
    expect(() => device.onRestored(undefined as never)).toThrow(TypeError)
  })
})
