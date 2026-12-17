import { describe, expect, it } from 'vitest'
import { FullscreenManager } from './FullscreenManager.js'
import type { FullscreenManagerOptions } from './types.js'

type Listener = (event: Event) => void

class FakeTarget {
  readonly listeners = new Map<string, Set<Listener>>()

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

  emit(type: string, event: Event = { type } as Event): void {
    const set = this.listeners.get(type)
    if (!set) return
    for (const listener of set) listener(event)
  }

  asEventTarget(): EventTarget {
    return this as unknown as EventTarget
  }
}

class FakeElement {
  requestCalls = 0
  requestFullscreen: (() => Promise<void> | void) | undefined
  webkitRequestFullscreen: (() => Promise<void> | void) | undefined

  constructor(readonly name = 'element') {}

  asElement(): Element {
    return this as unknown as Element
  }
}

class FakeDocument extends FakeTarget {
  fullscreenElement: Element | null = null
  webkitFullscreenElement: Element | null = null
  fullscreenEnabled = true
  readonly root = new FakeElement('root')
  documentElement: Element
  exitCalls = 0
  exitFullscreen: (() => Promise<void> | void) | undefined

  constructor() {
    super()
    this.documentElement = this.root.asElement()
    this.exitFullscreen = () => {
      this.exitCalls++
      this.fullscreenElement = null
      this.emit('fullscreenchange')
    }
  }

  asDocument(): Document {
    return this as unknown as Document
  }
}

interface Change {
  isFullscreen: boolean
  element: Element | null
}

function createHarness(options: Partial<FullscreenManagerOptions> = {}) {
  const doc = new FakeDocument()
  const changes: Array<Change> = []
  const errors: Array<unknown> = []
  const manager = new FullscreenManager({
    document: doc.asDocument(),
    onChange: (isFullscreen, element) => changes.push({ isFullscreen, element }),
    onError: error => errors.push(error),
    ...options,
  })
  return { doc, manager, changes, errors }
}

function makeLockable(doc: FakeDocument): FakeElement {
  const element = new FakeElement('canvas')
  element.requestFullscreen = () => {
    element.requestCalls++
    doc.fullscreenElement = element.asElement()
    doc.emit('fullscreenchange')
  }
  return element
}

describe('FullscreenManager construction', () => {
  it('validates options', () => {
    expect(() => new FullscreenManager({ document: {} as Document })).toThrow(TypeError)
    expect(() => new FullscreenManager({ target: {} as EventTarget })).toThrow(TypeError)
    expect(() => new FullscreenManager({ element: null as unknown as Element })).toThrow(TypeError)
    expect(() => new FullscreenManager({ onChange: 1 as unknown as () => void })).toThrow(TypeError)
    expect(
      () => new FullscreenManager({ onError: 'nope' as unknown as (error: unknown) => void }),
    ).toThrow(TypeError)
    expect(() => new FullscreenManager({ autoAttach: 'yes' as unknown as boolean })).toThrow(
      TypeError,
    )
  })

  it('auto-attaches to the document by default', () => {
    const { doc } = createHarness()
    expect(doc.listenerCount('fullscreenchange')).toBe(1)
    expect(doc.listenerCount('fullscreenerror')).toBe(1)
  })

  it('honours autoAttach: false and an explicit target', () => {
    const detached = createHarness({ autoAttach: false })
    expect(detached.doc.listenerCount('fullscreenchange')).toBe(0)

    const doc = new FakeDocument()
    const other = new FakeTarget()
    new FullscreenManager({ document: doc.asDocument(), target: other.asEventTarget() })
    expect(other.listenerCount('fullscreenchange')).toBe(1)
    expect(doc.listenerCount('fullscreenchange')).toBe(0)
  })

  it('reads the initial state without firing onChange', () => {
    const doc = new FakeDocument()
    const element = new FakeElement()
    doc.fullscreenElement = element.asElement()
    const changes: Array<Change> = []
    const manager = new FullscreenManager({
      document: doc.asDocument(),
      autoAttach: false,
      onChange: (isFullscreen, el) => changes.push({ isFullscreen, element: el }),
    })

    expect(manager.isSupported).toBe(true)
    expect(manager.isFullscreen).toBe(true)
    expect(manager.element).toBe(element.asElement())
    expect(changes).toHaveLength(0)
  })

  it('detects support and disabled fullscreen', () => {
    expect(createHarness().manager.isSupported).toBe(true)

    const disabled = new FakeDocument()
    disabled.fullscreenEnabled = false
    expect(new FullscreenManager({ document: disabled.asDocument() }).isSupported).toBe(false)

    const bare = new FakeDocument()
    bare.exitFullscreen = undefined
    expect(new FullscreenManager({ document: bare.asDocument() }).isSupported).toBe(false)
  })
})

describe('FullscreenManager without a document (SSR)', () => {
  it('is unsupported and never throws', async () => {
    const manager = new FullscreenManager()

    expect(manager.isSupported).toBe(false)
    expect(manager.isFullscreen).toBe(false)
    expect(manager.element).toBeNull()
    await expect(manager.request()).resolves.toBe(false)
    await expect(manager.exit()).resolves.toBe(false)
    await expect(manager.toggle()).resolves.toBe(false)
    expect(() => manager.attach()).not.toThrow()
    expect(() => manager.detach()).not.toThrow()
    expect(() => manager.dispose()).not.toThrow()
  })

  it('does not report unsupported environments as errors', async () => {
    const errors: Array<unknown> = []
    const manager = new FullscreenManager({ onError: error => errors.push(error) })
    await manager.request()
    expect(errors).toHaveLength(0)
  })
})

describe('FullscreenManager request', () => {
  it('requests fullscreen and tracks the element from events', async () => {
    const { doc, manager, changes, errors } = createHarness()
    const element = makeLockable(doc)

    await expect(manager.request(element.asElement())).resolves.toBe(true)

    expect(element.requestCalls).toBe(1)
    expect(manager.isFullscreen).toBe(true)
    expect(manager.element).toBe(element.asElement())
    expect(changes).toEqual([{ isFullscreen: true, element: element.asElement() }])
    expect(errors).toHaveLength(0)
  })

  it('syncs state even when the request fires no event', async () => {
    const { doc, manager, changes } = createHarness()
    const element = new FakeElement('canvas')
    element.requestFullscreen = () => {
      doc.fullscreenElement = element.asElement()
    }

    await expect(manager.request(element.asElement())).resolves.toBe(true)
    expect(manager.element).toBe(element.asElement())
    expect(changes).toEqual([{ isFullscreen: true, element: element.asElement() }])
  })

  it('uses the configured default element and documentElement', async () => {
    const configured = createHarness()
    const element = makeLockable(configured.doc)
    const withDefault = new FullscreenManager({
      document: configured.doc.asDocument(),
      element: element.asElement(),
      autoAttach: false,
    })
    await expect(withDefault.request()).resolves.toBe(true)
    expect(element.requestCalls).toBe(1)

    const fallback = createHarness()
    const root = fallback.doc.root
    root.requestFullscreen = () => {
      fallback.doc.fullscreenElement = fallback.doc.documentElement
    }
    await expect(fallback.manager.request()).resolves.toBe(true)
    expect(fallback.manager.element).toBe(fallback.doc.documentElement)
  })

  it('resolves false and reports rejections', async () => {
    const { doc, manager, changes, errors } = createHarness()
    const failure = new Error('denied by the user')
    const element = new FakeElement('canvas')
    element.requestFullscreen = () => Promise.reject(failure)

    await expect(manager.request(element.asElement())).resolves.toBe(false)
    expect(errors).toEqual([failure])
    expect(changes).toHaveLength(0)
    expect(manager.isFullscreen).toBe(false)
    expect(doc.fullscreenElement).toBeNull()
  })

  it('resolves false when the element cannot request fullscreen', async () => {
    const { manager, errors } = createHarness()
    const element = new FakeElement('plain')

    await expect(manager.request(element.asElement())).resolves.toBe(false)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(TypeError)
  })

  it('resolves false without errors when unsupported', async () => {
    const doc = new FakeDocument()
    doc.exitFullscreen = undefined
    const errors: Array<unknown> = []
    const manager = new FullscreenManager({
      document: doc.asDocument(),
      onError: error => errors.push(error),
    })

    await expect(manager.request()).resolves.toBe(false)
    expect(errors).toHaveLength(0)
  })
})

describe('FullscreenManager exit and toggle', () => {
  it('exits fullscreen and reports the transition once', async () => {
    const { doc, manager, changes } = createHarness()
    const element = makeLockable(doc)
    await manager.request(element.asElement())
    changes.length = 0

    await expect(manager.exit()).resolves.toBe(true)
    expect(doc.exitCalls).toBe(1)
    expect(manager.isFullscreen).toBe(false)
    expect(manager.element).toBeNull()
    expect(changes).toEqual([{ isFullscreen: false, element: null }])
  })

  it('treats exit while windowed as a successful no-op', async () => {
    const { doc, manager } = createHarness()
    await expect(manager.exit()).resolves.toBe(true)
    expect(doc.exitCalls).toBe(0)
  })

  it('resolves false and reports exit rejections', async () => {
    const { doc, manager, errors } = createHarness()
    const element = makeLockable(doc)
    await manager.request(element.asElement())

    const failure = new Error('cannot exit')
    doc.exitFullscreen = () => Promise.reject(failure)

    await expect(manager.exit()).resolves.toBe(false)
    expect(errors).toEqual([failure])
    expect(manager.isFullscreen).toBe(true)
  })

  it('toggles in and out', async () => {
    const { doc, manager } = createHarness()
    const element = makeLockable(doc)

    await expect(manager.toggle(element.asElement())).resolves.toBe(true)
    expect(manager.isFullscreen).toBe(true)

    await expect(manager.toggle(element.asElement())).resolves.toBe(true)
    expect(manager.isFullscreen).toBe(false)
    expect(doc.exitCalls).toBe(1)
  })
})

describe('FullscreenManager events', () => {
  it('updates state exactly once per transition', () => {
    const { doc, manager, changes } = createHarness()
    const element = new FakeElement()

    doc.fullscreenElement = element.asElement()
    doc.emit('fullscreenchange')
    doc.emit('fullscreenchange')
    expect(changes).toEqual([{ isFullscreen: true, element: element.asElement() }])

    doc.fullscreenElement = null
    doc.emit('fullscreenchange')
    expect(changes).toEqual([
      { isFullscreen: true, element: element.asElement() },
      { isFullscreen: false, element: null },
    ])
    expect(manager.isFullscreen).toBe(false)
  })

  it('forwards fullscreenerror events to onError', () => {
    const { doc, errors } = createHarness()
    const event = { type: 'fullscreenerror' } as Event
    doc.emit('fullscreenerror', event)
    expect(errors).toEqual([event])
  })

  it('attaches and detaches idempotently', () => {
    const { doc, manager } = createHarness({ autoAttach: false })

    manager.attach()
    manager.attach()
    expect(doc.listenerCount('fullscreenchange')).toBe(1)
    expect(doc.listenerCount('fullscreenerror')).toBe(1)

    manager.detach()
    manager.detach()
    expect(doc.listenerCount('fullscreenchange')).toBe(0)
    expect(doc.listenerCount('fullscreenerror')).toBe(0)

    manager.attach()
    expect(doc.listenerCount('fullscreenchange')).toBe(1)
  })

  it('moves listeners when attached to another target', () => {
    const { doc, manager } = createHarness()
    const other = new FakeTarget()

    manager.attach(other.asEventTarget())

    expect(doc.listenerCount('fullscreenchange')).toBe(0)
    expect(other.listenerCount('fullscreenchange')).toBe(1)
    expect(other.listenerCount('fullscreenerror')).toBe(1)
  })

  it('rejects invalid attach targets', () => {
    const { manager } = createHarness({ autoAttach: false })
    expect(() => manager.attach({} as EventTarget)).toThrow(TypeError)
  })
})

describe('FullscreenManager webkit fallbacks', () => {
  it('requests, tracks and exits through prefixed methods', async () => {
    const doc = new FakeDocument()
    doc.exitFullscreen = undefined
    doc.webkitExitFullscreen = () => {
      doc.webkitFullscreenElement = null
      doc.emit('fullscreenchange')
    }
    const element = new FakeElement('canvas')
    element.webkitRequestFullscreen = () => {
      doc.webkitFullscreenElement = element.asElement()
      doc.emit('fullscreenchange')
    }

    const manager = new FullscreenManager({ document: doc.asDocument() })
    expect(manager.isSupported).toBe(true)

    await expect(manager.request(element.asElement())).resolves.toBe(true)
    expect(manager.isFullscreen).toBe(true)
    expect(manager.element).toBe(element.asElement())

    await expect(manager.exit()).resolves.toBe(true)
    expect(manager.isFullscreen).toBe(false)
    expect(doc.exitCalls).toBe(0)
  })
})

describe('FullscreenManager dispose', () => {
  it('detaches and becomes inert', async () => {
    const { doc, manager } = createHarness()
    const element = makeLockable(doc)

    manager.dispose()
    manager.dispose()

    expect(doc.listenerCount('fullscreenchange')).toBe(0)
    await expect(manager.request(element.asElement())).resolves.toBe(false)
    await expect(manager.exit()).resolves.toBe(false)
    expect(element.requestCalls).toBe(0)
  })
})
