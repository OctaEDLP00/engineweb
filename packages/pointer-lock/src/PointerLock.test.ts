import { describe, expect, it } from 'vitest'
import { PointerLock } from './PointerLock.js'
import type { PointerLockOptions } from './types.js'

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
  requestPointerLock: (() => Promise<void> | void) | undefined

  constructor(readonly name = 'element') {}

  asElement(): Element {
    return this as unknown as Element
  }
}

class FakeDocument extends FakeTarget {
  pointerLockElement: Element | null = null
  readonly root = new FakeElement('root')
  documentElement: Element
  exitCalls = 0
  exitPointerLock: (() => Promise<void> | void) | undefined

  constructor() {
    super()
    this.documentElement = this.root.asElement()
    this.exitPointerLock = () => {
      this.exitCalls++
      this.pointerLockElement = null
      this.emit('pointerlockchange')
    }
  }

  asDocument(): Document {
    return this as unknown as Document
  }
}

interface Change {
  isLocked: boolean
  element: Element | null
}

function createHarness(options: Partial<PointerLockOptions> = {}) {
  const doc = new FakeDocument()
  const changes: Array<Change> = []
  const errors: Array<unknown> = []
  const moves: Array<{ x: number; y: number }> = []
  const lock = new PointerLock({
    document: doc.asDocument(),
    onChange: (isLocked, element) => changes.push({ isLocked, element }),
    onError: error => errors.push(error),
    onMove: (x, y) => moves.push({ x, y }),
    ...options,
  })
  return { doc, lock, changes, errors, moves }
}

function makeLockable(doc: FakeDocument): FakeElement {
  const element = new FakeElement('canvas')
  element.requestPointerLock = () => {
    element.requestCalls++
    doc.pointerLockElement = element.asElement()
    doc.emit('pointerlockchange')
  }
  return element
}

function mouseMove(x: number, y: number): MouseEvent {
  return { type: 'mousemove', movementX: x, movementY: y } as MouseEvent
}

describe('PointerLock construction', () => {
  it('validates options', () => {
    expect(() => new PointerLock({ document: {} as Document })).toThrow(TypeError)
    expect(() => new PointerLock({ target: {} as EventTarget })).toThrow(TypeError)
    expect(() => new PointerLock({ element: null as unknown as Element })).toThrow(TypeError)
    expect(() => new PointerLock({ onChange: 1 as unknown as () => void })).toThrow(TypeError)
    expect(
      () => new PointerLock({ onError: 'nope' as unknown as (error: unknown) => void }),
    ).toThrow(TypeError)
    expect(
      () => new PointerLock({ onMove: 1 as unknown as (x: number, y: number) => void }),
    ).toThrow(TypeError)
    expect(() => new PointerLock({ autoAttach: 'yes' as unknown as boolean })).toThrow(TypeError)
  })

  it('auto-attaches to the document by default', () => {
    const { doc } = createHarness()
    expect(doc.listenerCount('pointerlockchange')).toBe(1)
    expect(doc.listenerCount('pointerlockerror')).toBe(1)
    expect(doc.listenerCount('mousemove')).toBe(1)
  })

  it('honours autoAttach: false and an explicit target', () => {
    const detached = createHarness({ autoAttach: false })
    expect(detached.doc.listenerCount('pointerlockchange')).toBe(0)

    const doc = new FakeDocument()
    const other = new FakeTarget()
    new PointerLock({ document: doc.asDocument(), target: other.asEventTarget() })
    expect(other.listenerCount('pointerlockchange')).toBe(1)
    expect(doc.listenerCount('pointerlockchange')).toBe(0)
  })

  it('reads the initial state without firing onChange', () => {
    const doc = new FakeDocument()
    const element = new FakeElement()
    doc.pointerLockElement = element.asElement()
    const changes: Array<Change> = []
    const lock = new PointerLock({
      document: doc.asDocument(),
      autoAttach: false,
      onChange: (isLocked, el) => changes.push({ isLocked, element: el }),
    })

    expect(lock.isSupported).toBe(true)
    expect(lock.isLocked).toBe(true)
    expect(lock.element).toBe(element.asElement())
    expect(lock.movementX).toBe(0)
    expect(lock.movementY).toBe(0)
    expect(changes).toHaveLength(0)
  })

  it('detects support', () => {
    expect(createHarness().lock.isSupported).toBe(true)

    const bare = new FakeDocument()
    bare.exitPointerLock = undefined
    expect(new PointerLock({ document: bare.asDocument() }).isSupported).toBe(false)
  })
})

describe('PointerLock without a document (SSR)', () => {
  it('is unsupported and never throws', async () => {
    const lock = new PointerLock()

    expect(lock.isSupported).toBe(false)
    expect(lock.isLocked).toBe(false)
    expect(lock.element).toBeNull()
    await expect(lock.request()).resolves.toBe(false)
    await expect(lock.exit()).resolves.toBe(false)
    expect(lock.consumeMovement()).toEqual({ x: 0, y: 0 })
    expect(() => lock.attach()).not.toThrow()
    expect(() => lock.detach()).not.toThrow()
    expect(() => lock.dispose()).not.toThrow()
  })

  it('does not report unsupported environments as errors', async () => {
    const errors: Array<unknown> = []
    const lock = new PointerLock({ onError: error => errors.push(error) })
    await lock.request()
    expect(errors).toHaveLength(0)
  })
})

describe('PointerLock request', () => {
  it('locks the pointer and tracks the element from events', async () => {
    const { doc, lock, changes, errors } = createHarness()
    const element = makeLockable(doc)

    await expect(lock.request(element.asElement())).resolves.toBe(true)

    expect(element.requestCalls).toBe(1)
    expect(lock.isLocked).toBe(true)
    expect(lock.element).toBe(element.asElement())
    expect(changes).toEqual([{ isLocked: true, element: element.asElement() }])
    expect(errors).toHaveLength(0)
  })

  it('syncs state even when the request fires no event', async () => {
    const { doc, lock, changes } = createHarness()
    const element = new FakeElement('canvas')
    element.requestPointerLock = () => {
      doc.pointerLockElement = element.asElement()
    }

    await expect(lock.request(element.asElement())).resolves.toBe(true)
    expect(lock.element).toBe(element.asElement())
    expect(changes).toEqual([{ isLocked: true, element: element.asElement() }])
  })

  it('uses the configured default element and documentElement', async () => {
    const configured = createHarness()
    const element = makeLockable(configured.doc)
    const withDefault = new PointerLock({
      document: configured.doc.asDocument(),
      element: element.asElement(),
      autoAttach: false,
    })
    await expect(withDefault.request()).resolves.toBe(true)
    expect(element.requestCalls).toBe(1)

    const fallback = createHarness()
    fallback.doc.root.requestPointerLock = () => {
      fallback.doc.pointerLockElement = fallback.doc.documentElement
    }
    await expect(fallback.lock.request()).resolves.toBe(true)
    expect(fallback.lock.element).toBe(fallback.doc.documentElement)
  })

  it('resolves false and reports rejections', async () => {
    const { doc, lock, changes, errors } = createHarness()
    const failure = new Error('denied')
    const element = new FakeElement('canvas')
    element.requestPointerLock = () => Promise.reject(failure)

    await expect(lock.request(element.asElement())).resolves.toBe(false)
    expect(errors).toEqual([failure])
    expect(changes).toHaveLength(0)
    expect(lock.isLocked).toBe(false)
    expect(doc.pointerLockElement).toBeNull()
  })

  it('resolves false when the element cannot lock the pointer', async () => {
    const { lock, errors } = createHarness()
    const element = new FakeElement('plain')

    await expect(lock.request(element.asElement())).resolves.toBe(false)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(TypeError)
  })

  it('resolves false without errors when unsupported', async () => {
    const doc = new FakeDocument()
    doc.exitPointerLock = undefined
    const errors: Array<unknown> = []
    const lock = new PointerLock({
      document: doc.asDocument(),
      onError: error => errors.push(error),
    })

    await expect(lock.request()).resolves.toBe(false)
    expect(errors).toHaveLength(0)
  })
})

describe('PointerLock exit', () => {
  it('unlocks and reports the transition once', async () => {
    const { doc, lock, changes } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())
    changes.length = 0

    await expect(lock.exit()).resolves.toBe(true)
    expect(doc.exitCalls).toBe(1)
    expect(lock.isLocked).toBe(false)
    expect(lock.element).toBeNull()
    expect(changes).toEqual([{ isLocked: false, element: null }])
  })

  it('treats exit while unlocked as a successful no-op', async () => {
    const { doc, lock } = createHarness()
    await expect(lock.exit()).resolves.toBe(true)
    expect(doc.exitCalls).toBe(0)
  })

  it('resolves false and reports exit rejections', async () => {
    const { doc, lock, errors } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())

    const failure = new Error('cannot exit')
    doc.exitPointerLock = () => Promise.reject(failure)

    await expect(lock.exit()).resolves.toBe(false)
    expect(errors).toEqual([failure])
    expect(lock.isLocked).toBe(true)
  })
})

describe('PointerLock events', () => {
  it('updates state exactly once per transition', () => {
    const { doc, lock, changes } = createHarness()
    const element = new FakeElement()

    doc.pointerLockElement = element.asElement()
    doc.emit('pointerlockchange')
    doc.emit('pointerlockchange')
    expect(changes).toEqual([{ isLocked: true, element: element.asElement() }])
    expect(lock.isLocked).toBe(true)

    doc.pointerLockElement = null
    doc.emit('pointerlockchange')
    expect(changes).toEqual([
      { isLocked: true, element: element.asElement() },
      { isLocked: false, element: null },
    ])
    expect(lock.isLocked).toBe(false)
  })

  it('forwards pointerlockerror events to onError', () => {
    const { doc, errors } = createHarness()
    const event = { type: 'pointerlockerror' } as Event
    doc.emit('pointerlockerror', event)
    expect(errors).toEqual([event])
  })

  it('attaches and detaches idempotently', () => {
    const { doc, lock } = createHarness({ autoAttach: false })

    lock.attach()
    lock.attach()
    expect(doc.listenerCount('pointerlockchange')).toBe(1)
    expect(doc.listenerCount('pointerlockerror')).toBe(1)
    expect(doc.listenerCount('mousemove')).toBe(1)

    lock.detach()
    lock.detach()
    expect(doc.listenerCount('pointerlockchange')).toBe(0)
    expect(doc.listenerCount('pointerlockerror')).toBe(0)
    expect(doc.listenerCount('mousemove')).toBe(0)

    lock.attach()
    expect(doc.listenerCount('pointerlockchange')).toBe(1)
  })

  it('moves listeners when attached to another target', () => {
    const { doc, lock } = createHarness()
    const other = new FakeTarget()

    lock.attach(other.asEventTarget())

    expect(doc.listenerCount('pointerlockchange')).toBe(0)
    expect(doc.listenerCount('mousemove')).toBe(0)
    expect(other.listenerCount('pointerlockchange')).toBe(1)
    expect(other.listenerCount('mousemove')).toBe(1)
  })

  it('rejects invalid attach targets', () => {
    const { lock } = createHarness({ autoAttach: false })
    expect(() => lock.attach({} as EventTarget)).toThrow(TypeError)
  })
})

describe('PointerLock movement', () => {
  it('accumulates movement and calls onMove while locked', async () => {
    const { doc, lock, moves } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())

    doc.emit('mousemove', mouseMove(3, -2))
    doc.emit('mousemove', mouseMove(1, 4))

    expect(moves).toEqual([
      { x: 3, y: -2 },
      { x: 1, y: 4 },
    ])
    expect(lock.movementX).toBe(4)
    expect(lock.movementY).toBe(2)
  })

  it('ignores movement while unlocked', async () => {
    const { doc, lock, moves } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())
    await lock.exit()

    doc.emit('mousemove', mouseMove(10, 10))

    expect(moves).toHaveLength(0)
    expect(lock.movementX).toBe(0)
    expect(lock.movementY).toBe(0)
  })

  it('consumes and resets movement, reusing the internal object', async () => {
    const { doc, lock } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())
    doc.emit('mousemove', mouseMove(5, -7))

    const first = lock.consumeMovement()
    expect(first).toEqual({ x: 5, y: -7 })
    expect(lock.movementX).toBe(0)
    expect(lock.movementY).toBe(0)

    const second = lock.consumeMovement()
    expect(second).toBe(first)
    expect(second).toEqual({ x: 0, y: 0 })
  })

  it('writes into a provided out object', async () => {
    const { doc, lock } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())
    doc.emit('mousemove', mouseMove(-1, 2))

    const out = { x: 0, y: 0 }
    expect(lock.consumeMovement(out)).toBe(out)
    expect(out).toEqual({ x: -1, y: 2 })
  })

  it('rejects invalid out objects', () => {
    const { lock } = createHarness()
    expect(() => lock.consumeMovement(null as unknown as { x: number; y: number })).toThrow(
      TypeError,
    )
  })

  it('resets accumulated movement on unlock', async () => {
    const { doc, lock } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())
    doc.emit('mousemove', mouseMove(8, 8))

    await lock.exit()

    expect(lock.movementX).toBe(0)
    expect(lock.movementY).toBe(0)
    expect(lock.consumeMovement()).toEqual({ x: 0, y: 0 })
  })

  it('treats non-finite deltas as zero', async () => {
    const { doc, lock, moves } = createHarness()
    const element = makeLockable(doc)
    await lock.request(element.asElement())

    doc.emit('mousemove', { type: 'mousemove' } as MouseEvent)

    expect(moves).toEqual([{ x: 0, y: 0 }])
    expect(lock.movementX).toBe(0)
    expect(lock.movementY).toBe(0)
  })
})

describe('PointerLock dispose', () => {
  it('detaches and becomes inert', async () => {
    const { doc, lock, moves } = createHarness()
    const element = makeLockable(doc)

    lock.dispose()
    lock.dispose()

    expect(doc.listenerCount('pointerlockchange')).toBe(0)
    expect(doc.listenerCount('mousemove')).toBe(0)
    await expect(lock.request(element.asElement())).resolves.toBe(false)
    await expect(lock.exit()).resolves.toBe(false)

    doc.emit('mousemove', mouseMove(1, 1))
    expect(moves).toHaveLength(0)
    expect(element.requestCalls).toBe(0)
  })
})
