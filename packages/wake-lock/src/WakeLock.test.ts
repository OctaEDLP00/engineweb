import { describe, expect, it, vi } from 'vitest'
import { WakeLock } from './WakeLock.js'
import type { WakeLockType } from './types/index.js'

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'hidden'
}

class FakeSentinel extends EventTarget {
  released = false
  readonly type = 'screen' as const
  releaseCalls = 0

  async release(): Promise<void> {
    if (this.released) return
    this.released = true
    this.releaseCalls++
    this.dispatchEvent(new Event('release'))
  }

  forceRelease(): void {
    if (this.released) return
    this.released = true
    this.dispatchEvent(new Event('release'))
  }
}

interface HarnessOptions {
  autoReacquire?: boolean
  onRelease?: () => void
  onError?: (error: unknown) => void
  request?: (type?: WakeLockType) => Promise<WakeLockSentinel>
}

function makeHarness(options: HarnessOptions = {}) {
  const doc = new FakeDocument()
  const sentinels: Array<FakeSentinel> = []
  const request = vi.fn(async (type?: WakeLockType) => {
    if (options.request) return options.request(type)
    const sentinel = new FakeSentinel()
    sentinels.push(sentinel)
    return sentinel as unknown as WakeLockSentinel
  })
  const navigator = { wakeLock: { request } } as unknown as Navigator
  const wakeLock = new WakeLock({
    navigator,
    document: doc as unknown as Document,
    autoReacquire: options.autoReacquire,
    onRelease: options.onRelease,
    onError: options.onError,
  })
  return { wakeLock, doc, request, sentinels }
}

async function flush(): Promise<void> {
  await new Promise<void>(resolve => setTimeout(resolve, 0))
}

function show(doc: FakeDocument): void {
  doc.visibilityState = 'visible'
  doc.dispatchEvent(new Event('visibilitychange'))
}

describe('WakeLock construction', () => {
  it('exposes the screen type and detects support', () => {
    const { wakeLock } = makeHarness()
    expect(wakeLock.type).toBe('screen')
    expect(wakeLock.isSupported).toBe(true)
    expect(wakeLock.isActive).toBe(false)
  })

  it('reports no support without navigator.wakeLock', () => {
    const wakeLock = new WakeLock({
      navigator: {} as Navigator,
      document: new FakeDocument() as unknown as Document,
      autoReacquire: false,
    })
    expect(wakeLock.isSupported).toBe(false)
  })

  it('validates option shapes', () => {
    expect(() => new WakeLock(null as never)).toThrow(TypeError)
    expect(() => new WakeLock({ navigator: 1 as never })).toThrow(TypeError)
    expect(() => new WakeLock({ document: 'x' as never })).toThrow(TypeError)
    expect(() => new WakeLock({ autoReacquire: 'yes' as never })).toThrow(TypeError)
    expect(() => new WakeLock({ onRelease: 'x' as never })).toThrow(TypeError)
    expect(() => new WakeLock({ onError: 'x' as never })).toThrow(TypeError)
  })
})

describe('WakeLock request', () => {
  it('acquires a sentinel and reports active', async () => {
    const { wakeLock, request } = makeHarness()

    await expect(wakeLock.request()).resolves.toBe(true)

    expect(request).toHaveBeenCalledWith('screen')
    expect(wakeLock.isActive).toBe(true)
  })

  it('is idempotent while active', async () => {
    const { wakeLock, request } = makeHarness()

    await wakeLock.request()
    await expect(wakeLock.request()).resolves.toBe(true)

    expect(request).toHaveBeenCalledOnce()
  })

  it('rejects an unsupported lock type', async () => {
    const { wakeLock } = makeHarness()
    await expect(wakeLock.request('audio' as never)).rejects.toThrow(TypeError)
  })

  it('resolves false when unsupported', async () => {
    const wakeLock = new WakeLock({
      navigator: {} as Navigator,
      document: new FakeDocument() as unknown as Document,
      autoReacquire: false,
    })

    await expect(wakeLock.request()).resolves.toBe(false)
    await expect(wakeLock.release()).resolves.toBe(false)
    expect(wakeLock.isActive).toBe(false)
  })

  it('reports a rejected request through onError', async () => {
    const error = new Error('denied')
    const onError = vi.fn()
    const { wakeLock } = makeHarness({
      request: async () => {
        throw error
      },
      onError,
    })

    await expect(wakeLock.request()).resolves.toBe(false)
    expect(onError).toHaveBeenCalledWith(error)
    expect(wakeLock.isActive).toBe(false)
  })

  it('resolves false while a request is pending', async () => {
    let resolveSentinel!: (sentinel: WakeLockSentinel) => void
    const pendingSentinel = new Promise<WakeLockSentinel>(resolve => {
      resolveSentinel = resolve
    })
    const sentinel = new FakeSentinel()
    const { wakeLock } = makeHarness({ request: () => pendingSentinel })

    const first = wakeLock.request()
    await expect(wakeLock.request()).resolves.toBe(false)

    resolveSentinel(sentinel as unknown as WakeLockSentinel)
    await expect(first).resolves.toBe(true)
    expect(wakeLock.isActive).toBe(true)
  })

  it('releases a sentinel that arrives after an explicit release', async () => {
    let resolveSentinel!: (sentinel: WakeLockSentinel) => void
    const pendingSentinel = new Promise<WakeLockSentinel>(resolve => {
      resolveSentinel = resolve
    })
    const sentinel = new FakeSentinel()
    const { wakeLock } = makeHarness({ request: () => pendingSentinel })

    const first = wakeLock.request()
    await expect(wakeLock.release()).resolves.toBe(false)

    resolveSentinel(sentinel as unknown as WakeLockSentinel)
    await expect(first).resolves.toBe(false)

    expect(sentinel.released).toBe(true)
    expect(wakeLock.isActive).toBe(false)
  })

  it('treats a sentinel released before the listener was attached as inactive', async () => {
    const onRelease = vi.fn()
    const sentinel = new FakeSentinel()
    sentinel.released = true
    const { wakeLock } = makeHarness({
      request: async () => sentinel as unknown as WakeLockSentinel,
      onRelease,
    })

    await expect(wakeLock.request()).resolves.toBe(false)
    expect(wakeLock.isActive).toBe(false)
    expect(onRelease).toHaveBeenCalledOnce()
  })
})

describe('WakeLock release', () => {
  it('releases the active sentinel and clears state', async () => {
    const onRelease = vi.fn()
    const { wakeLock, sentinels } = makeHarness({ onRelease })

    await wakeLock.request()
    await expect(wakeLock.release()).resolves.toBe(true)

    expect(sentinels[0].released).toBe(true)
    expect(sentinels[0].releaseCalls).toBe(1)
    expect(wakeLock.isActive).toBe(false)
    expect(onRelease).toHaveBeenCalledOnce()
  })

  it('resolves false when nothing is active', async () => {
    const { wakeLock } = makeHarness()
    await expect(wakeLock.release()).resolves.toBe(false)
  })

  it('reports a rejected release through onError', async () => {
    const error = new Error('release failed')
    const onError = vi.fn()
    const sentinel = new FakeSentinel()
    sentinel.release = async () => {
      throw error
    }
    const { wakeLock } = makeHarness({
      request: async () => sentinel as unknown as WakeLockSentinel,
      onError,
    })

    await wakeLock.request()
    await expect(wakeLock.release()).resolves.toBe(false)

    expect(onError).toHaveBeenCalledWith(error)
    expect(wakeLock.isActive).toBe(false)
  })

  it('does not fire onRelease twice when the sentinel also emits release', async () => {
    const onRelease = vi.fn()
    const { wakeLock } = makeHarness({ onRelease })

    await wakeLock.request()
    await wakeLock.release()

    expect(onRelease).toHaveBeenCalledOnce()
  })
})

describe('WakeLock sentinel release event', () => {
  it('clears the active lock and notifies onRelease', async () => {
    const onRelease = vi.fn()
    const { wakeLock, sentinels } = makeHarness({ onRelease })

    await wakeLock.request()
    sentinels[0].forceRelease()

    expect(wakeLock.isActive).toBe(false)
    expect(onRelease).toHaveBeenCalledOnce()
  })
})

describe('WakeLock auto re-acquisition', () => {
  it('re-requests after a system release when the page becomes visible', async () => {
    const { wakeLock, doc, request, sentinels } = makeHarness()

    await wakeLock.request()
    sentinels[0].forceRelease()
    expect(wakeLock.isActive).toBe(false)

    show(doc)
    await flush()

    expect(request).toHaveBeenCalledTimes(2)
    expect(wakeLock.isActive).toBe(true)
    expect(sentinels).toHaveLength(2)
  })

  it('does not re-request while the page is hidden', async () => {
    const { wakeLock, doc, request, sentinels } = makeHarness()

    await wakeLock.request()
    sentinels[0].forceRelease()

    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    await flush()

    expect(request).toHaveBeenCalledOnce()
    expect(wakeLock.isActive).toBe(false)
  })

  it('does not re-request after an explicit release', async () => {
    const { wakeLock, doc, request } = makeHarness()

    await wakeLock.request()
    await wakeLock.release()

    show(doc)
    await flush()

    expect(request).toHaveBeenCalledOnce()
    expect(wakeLock.isActive).toBe(false)
  })

  it('does not re-request while the current sentinel is still active', async () => {
    const { wakeLock, doc, request } = makeHarness()

    await wakeLock.request()
    show(doc)
    await flush()

    expect(request).toHaveBeenCalledOnce()
    expect(wakeLock.isActive).toBe(true)
  })

  it('honours autoReacquire: false', async () => {
    const { wakeLock, doc, request, sentinels } = makeHarness({ autoReacquire: false })

    await wakeLock.request()
    sentinels[0].forceRelease()

    show(doc)
    await flush()

    expect(request).toHaveBeenCalledOnce()
    expect(wakeLock.isActive).toBe(false)
  })
})

describe('WakeLock attach / detach / dispose', () => {
  it('attach and detach are idempotent and control re-acquisition', async () => {
    const { wakeLock, doc, request, sentinels } = makeHarness()

    wakeLock.detach()
    wakeLock.detach()
    await wakeLock.request()
    sentinels[0].forceRelease()

    show(doc)
    await flush()
    expect(request).toHaveBeenCalledOnce()

    wakeLock.attach()
    wakeLock.attach()

    show(doc)
    await flush()
    expect(request).toHaveBeenCalledTimes(2)
    expect(wakeLock.isActive).toBe(true)
  })

  it('dispose detaches and releases', async () => {
    const onRelease = vi.fn()
    const { wakeLock, doc, request, sentinels } = makeHarness({ onRelease })

    await wakeLock.request()
    wakeLock.dispose()
    await flush()

    expect(sentinels[0].released).toBe(true)
    expect(wakeLock.isActive).toBe(false)
    expect(onRelease).toHaveBeenCalledOnce()

    show(doc)
    await flush()
    expect(request).toHaveBeenCalledOnce()
  })
})
